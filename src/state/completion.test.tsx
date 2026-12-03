/**
 * Completion bound to the task Recite showed (lib/completion; PLAN §7.6, invariants C1–C3; defect E1). The store is
 * driven as the screen drives it: the task object captured when Recite opened is what is submitted.
 */
import type { KnownPart } from '@/lib/parts';
import { fingerprintOf } from '@/lib/completion';
import { DEFAULT_SETTINGS, type PlanSettings, type Task } from '@/lib/plan';
import { dayKey } from '@/lib/strength';
import { closeStore, type Harness, mountStore } from '@/state/testing-store';

const at = (day: number, hour = 12, minute = 0) => new Date(2026, 10, 16 + day, hour, minute).getTime();
const key = (day: number) => dayKey(at(day));
const NO_AUTO_HEART = JSON.stringify({ items: [], settledSince: {}, declined: {}, auto: Object.fromEntries(Array.from({ length: 114 }, (_, i) => [i + 1, '2000-01-01'])) });

let h: Harness | null = null;
afterEach(async () => {
  await closeStore(h);
  h = null;
});

async function setUp(settings: Partial<PlanSettings>, parts: KnownPart[], time: number): Promise<Harness> {
  const made = await mountStore(time);
  h = made;
  made.corrupt('by_heart', NO_AUTO_HEART);
  await made.restart();
  await made.act((s) => s.finishOnboarding({ ...DEFAULT_SETTINGS, ...settings }, parts));
  return made;
}

const idsOf = (ranges: Task['ranges']) => ranges.flatMap((r) => Array.from({ length: r.end - r.start + 1 }, (_, i) => r.start + i));
const reviewedAt = (h: Harness, time: number) =>
  h.rows<{ ayah_id: number }>('SELECT ayah_id FROM ayah_progress WHERE last_reviewed_at = ?', time).map((r) => r.ayah_id);

describe('a completion is bound to the task Recite showed (E1, C1)', () => {
  test('a teacher check rebuilds the plan while Recite is open: exactly what was shown is credited, nothing else', async () => {
    const h = await setUp({ goal: 'keep', minutes: 20 }, [{ juz: [28, 29, 30], confidence: 'solid', reviewedAt: at(-20) }], at(0, 8));
    const shown = h.store.plan.find((t) => t.id === 'old')!;
    // A teacher's check, applied automatically, rebuilds today's pending tasks.
    h.setTime(at(0, 9));
    const first = shown.ranges[0];
    await h.act((s) => s.applyCheck({ id: 'k1', range: { start: first.start, end: first.end }, rating: 'weak', day: key(-1) }));
    const rebuilt = h.store.plan.find((t) => t.id === 'old');
    expect(rebuilt && fingerprintOf(rebuilt, key(0))).not.toBe(fingerprintOf(shown, key(0)));

    h.setTime(at(0, 9, 30));
    const result = await h.act((s) => s.completeTask(shown, 'solid', at(0, 8, 30)));
    expect(result).not.toHaveProperty('refused');
    const credited = reviewedAt(h, at(0, 9, 30));
    const shownIds = new Set(idsOf(shown.ranges));
    expect(credited.filter((id) => !shownIds.has(id))).toEqual([]);
    expect(credited.length).toBe(shownIds.size);
    // The done record is the task as shown; the kind is closed for today; one log row.
    const done = h.store.plan.find((t) => t.id === 'old')!;
    expect(done.done).toBe(true);
    expect(done.ranges).toEqual(shown.ranges);
    expect(h.store.plan.filter((t) => t.kind === 'old' && !t.done)).toEqual([]);
    expect(h.rows('SELECT kind FROM review_log WHERE day = ?', key(0))).toEqual([{ kind: 'old' }]);

    // Submitting the same screen again writes nothing and says why (C2, C3).
    h.clearWrites();
    expect(await h.act((s) => s.completeTask(shown, 'solid', at(0, 8, 30)))).toEqual({ refused: 'already' });
    expect(h.writes).toEqual([]);
  });

  test('an extra id reused for other coverage: the stale screen is credited as a new extra, the pending one untouched', async () => {
    const h = await setUp({ goal: 'keep', minutes: 20 }, [{ juz: [29, 30], confidence: 'solid', reviewedAt: at(-20) }], at(0, 8));
    for (const t of h.store.plan.filter((x) => !x.done)) await h.act((s) => s.completeTask(t.id, 'solid'));
    const id = await h.act((s) => s.doMore('review'));
    expect(id).toBe('extra-1');
    const pending = h.store.plan.find((t) => t.id === 'extra-1')!;
    // The screen opened on an earlier extra-1 that covered something else (the id was freed and taken again).
    const other = pending.ranges[0].start > 6000 ? { start: 5673, end: 5674 } : { start: 6222, end: 6223 };
    const stale: Task = { ...pending, ranges: [other], title: 'stale' };
    const result = await h.act((s) => s.completeTask(stale, 'solid'));
    expect(result).not.toHaveProperty('refused');
    const after = h.store.plan.find((t) => t.id === 'extra-1')!;
    expect(after).toEqual(pending);
    const added = h.store.plan.find((t) => t.id === 'extra-2')!;
    expect(added).toMatchObject({ done: true, extra: true, ranges: [other] });
  });

  test('restored or started over while Recite was open: refused with its reason, nothing written', async () => {
    const h = await setUp({ goal: 'keep', minutes: 20 }, [{ juz: [30], confidence: 'solid', reviewedAt: at(-20) }], at(0, 8));
    const shown = h.store.plan.find((t) => !t.done)!;
    const generation = h.store.dataGeneration;
    await h.act((s) => s.startOver());
    await h.act((s) => s.finishOnboarding({ ...DEFAULT_SETTINGS, goal: 'keep', minutes: 20 }, [{ juz: [30], confidence: 'solid', reviewedAt: at(-20) }]));
    h.clearWrites();
    expect(await h.act((s) => s.completeTask(shown, 'solid', at(0, 8), null, null, null, generation))).toEqual({ refused: 'stale' });
    expect(h.writes).toEqual([]);
  });

  test('a planned task dropped from today (Today only) is still credited, as an extra of its kind', async () => {
    // Nothing late (late review would keep old in the day), so "Only new today" drops old review.
    const h = await setUp({ goal: 'all', minutes: 30 }, [{ juz: [29, 30], confidence: 'solid', reviewedAt: at(-6) }], at(0, 8));
    const shown = h.store.plan.find((t) => t.id === 'old')!;
    expect(shown).toBeDefined();
    expect(await h.act((s) => s.setTodayOnly('new'))).toBe(true);
    expect(h.store.plan.find((t) => t.id === 'old' && !t.done)).toBeUndefined();
    const result = await h.act((s) => s.completeTask(shown, 'solid'));
    expect(result).not.toHaveProperty('refused');
    expect(h.store.plan.find((t) => t.extra && t.kind === 'old' && t.done)?.ranges).toEqual(shown.ranges);
  });
});


describe('a completion credited as an extra is credited once (review of Phase 2)', () => {
  test('the same stale screen submitted twice, and a recited task "Today only" had skipped', async () => {
    const h = await setUp({ goal: 'all', minutes: 30 }, [{ juz: [29, 30], confidence: 'solid', reviewedAt: at(-6) }], at(0, 8));
    const shown = h.store.plan.find((t) => t.id === 'old')!;
    expect(await h.act((s) => s.setTodayOnly('new'))).toBe(true);
    expect(h.store.skippedToday.some((t) => t.id === 'old')).toBe(true);
    expect(await h.act((s) => s.completeTask(shown, 'solid'))).not.toHaveProperty('refused');
    expect(await h.act((s) => s.completeTask(shown, 'solid'))).toEqual({ refused: 'already' });
    expect(h.rows('SELECT kind FROM review_log WHERE day = ?', key(0))).toEqual([{ kind: 'old' }]);
    // Recited, so no longer counted as skipped.
    expect(h.store.skippedToday.some((t) => t.id === 'old')).toBe(false);
  });
});

describe('a settings change after only an extra (owner D-G)', () => {
  test('replans today; a change of set days made after a recitation still waits for tomorrow', async () => {
    const h = await setUp({ goal: 'all', minutes: 20 }, [{ juz: [29, 30], confidence: 'solid', reviewedAt: at(-6) }], at(0, 8));
    // Recite now a stretch of review: an extra, the plan's own tasks untouched.
    const r = await h.act((s) => s.reciteNow({ kind: 'review', ranges: [{ start: 6222, end: 6230 }] }));
    expect(r.ok).toBe(true);
    const id = (r as { ok: true; id: string }).id;
    const extra = h.store.plan.find((t) => t.id === id)!;
    expect(await h.act((s) => s.completeTask(extra, 'solid'))).not.toHaveProperty('refused');
    const before = h.store.plan.filter((t) => !t.extra).map((t) => t.minutes ?? 0).reduce((a, b) => a + b, 0);
    await h.act((s) => s.updateSettings({ ...s.settings, minutes: 45 }));
    const after = h.store.plan.filter((t) => !t.extra).map((t) => t.minutes ?? 0).reduce((a, b) => a + b, 0);
    expect(after).toBeGreaterThan(before);
    // The extra's record is kept, done.
    expect(h.store.plan.find((t) => t.id === id)).toMatchObject({ done: true });
    // Today off in the new set days: today keeps its plan (recited already: from tomorrow).
    const weekday = new Date(at(0)).getDay();
    await h.act((s) => s.updateSettings({ ...s.settings, days: s.settings.days.map((on, i) => (i === weekday ? false : on)) }));
    expect(h.store.plan.some((t) => !t.extra && !t.done)).toBe(true);
  });

  test('today turned off after a recitation: every later rebuild today still plans the day as it began', async () => {
    const h = await setUp({ goal: 'all', minutes: 20 }, [{ juz: [29, 30], confidence: 'solid', reviewedAt: at(-6) }], at(0, 8));
    const r = await h.act((s) => s.reciteNow({ kind: 'review', ranges: [{ start: 6222, end: 6230 }] }));
    expect(r.ok).toBe(true);
    const extra = h.store.plan.find((t) => t.id === (r as { ok: true; id: string }).id)!;
    expect(await h.act((s) => s.completeTask(extra, 'solid'))).not.toHaveProperty('refused');
    const pendingIds = () => h.store.plan.filter((t) => !t.extra && !t.done).map((t) => t.id).sort();
    const before = pendingIds();
    expect(before.length).toBeGreaterThan(0);
    const weekday = new Date(at(0)).getDay();
    await h.act((s) => s.updateSettings({ ...s.settings, days: s.settings.days.map((on, i) => (i === weekday ? false : on)) }));
    expect(pendingIds()).toEqual(before);
    // A rebuild for another reason (setting a surah aside): today's pending tasks are still there.
    h.setTime(at(0, 10));
    await h.act((s) => s.setAside({ unit: 'surah', n: 2 }, 'memorize', 7));
    expect(pendingIds()).toEqual(before);
    expect(h.store.settings.days[weekday]).toBe(false);
  });
});

describe('a done task submitted again (device check 2026-12-03)', () => {
  test('a screen holding the saved record, its coverage cut by a stop, is refused as already saved', async () => {
    const h = await setUp({ goal: 'keep', minutes: 20 }, [{ juz: [29, 30], confidence: 'solid', reviewedAt: at(-20) }], at(0, 8));
    const shown = h.store.plan.find((t) => t.id === 'old')!;
    expect(await h.act((s) => s.completeTask(shown, 'solid'))).not.toHaveProperty('refused');
    const record = h.store.plan.find((t) => t.id === 'old')!;
    expect(record.done).toBe(true);
    expect(await h.act((s) => s.completeTask({ ...record, ranges: record.ranges.slice(0, 1) }, 'shaky'))).toEqual({ refused: 'already' });
    expect(h.rows('SELECT kind FROM review_log WHERE day = ?', key(0))).toEqual([{ kind: 'old' }]);
  });
});
