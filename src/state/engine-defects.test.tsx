/**
 * The scheduling engine's confirmed defects reproducible only through the store (docs/quality/engine-audit/CLOSURE.md),
 * over the real StoreProvider and SQLite (`mountStore`). As in src/lib/engine-defects.test.ts, each test states the
 * behaviour AFTER the fix and is `test.failing` today; ENGINE_DEFECTS_PLAIN=1 runs them plainly to read the failure.
 * When a fix lands, its pin fails: make it a plain `test` and close the CLOSURE.md row.
 *
 * Also here, as plain tests or pins: the Phase 0 suspicions settled through the store (U1, U2, U5) and the store
 * scenarios of adv-plan.md §E5 (items 5, 6, 7, 9).
 */
import { juzRange, surahRange } from '@/data/quran';
import { readBackup, snapshotOf as backupOf } from '@/lib/backup';
import { expectedRating, forecast } from '@/lib/forecast';
import type { KnownPart } from '@/lib/parts';
import { DAY_OVER_MINUTES, DAY_OVER_SHARE, DEFAULT_SETTINGS, type PlanSettings, REPAIR_BELOW, type Task } from '@/lib/plan';
import { stopPoints } from '@/lib/stopped';
import { AyahState, CONFIDENCE_STRENGTH, type Confidence, dayKey, effectiveStrength } from '@/lib/strength';
import { closeStore, type Harness, mountStore } from '@/state/testing-store';

// No pin is open here since U2/E36 closed; kept for the next confirmed defect (see the header).
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const pinned = process.env.ENGINE_DEFECTS_PLAIN ? test : test.failing;

const DAY = 86_400_000;
const at = (day: number, hour = 12, minute = 0) => new Date(2026, 10, 16 + day, hour, minute).getTime();
const key = (day: number) => dayKey(at(day));
const NO_AUTO_HEART = JSON.stringify({ items: [], settledSince: {}, declined: {}, auto: Object.fromEntries(Array.from({ length: 114 }, (_, i) => [i + 1, '2000-01-01'])) });
const JUZ_30: KnownPart[] = [{ juz: [30], confidence: 'solid', reviewedAt: at(-3) }];
const BIG: KnownPart[] = [{ juz: [26, 27, 28, 29, 30], confidence: 'solid', reviewedAt: at(-5) }];
const OVERLOADED: KnownPart[] = [
  { juz: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], confidence: 'shaky', reviewedAt: at(-30) },
  { juz: [26, 27, 28, 29, 30], confidence: 'solid', reviewedAt: at(-5) },
];
const idsOf = (rs: readonly { start: number; end: number }[]) => rs.flatMap((r) => Array.from({ length: r.end - r.start + 1 }, (_, i) => r.start + i));
const own = (plan: readonly Task[]) => plan.filter((t) => !t.id.startsWith('extra'));
const planned = (plan: readonly Task[]) => own(plan).reduce((n, t) => n + (t.minutes ?? 0), 0);
const limitOf = (minutes: number) => minutes + Math.max(DAY_OVER_MINUTES, DAY_OVER_SHARE * minutes);
const brief = (plan: readonly Task[]) => plan.map((t) => ({ id: t.id, kind: t.kind, done: t.done, ranges: t.ranges }));

let h: Harness;
let opened: Harness[] = [];
afterEach(async () => {
  for (const each of opened) await closeStore(each);
  opened = [];
});
async function open(time = at(0), raw?: Harness['raw']) {
  h = await mountStore(time, raw);
  opened.push(h);
  return h;
}
async function setUp(settings: Partial<PlanSettings> = {}, parts: KnownPart[] = JUZ_30, time = at(0)) {
  await open(time);
  h.corrupt('by_heart', NO_AUTO_HEART);
  await h.restart();
  await h.act((s) => s.finishOnboarding({ ...DEFAULT_SETTINGS, goal: 'parts', goalJuz: [29, 30], ...settings }, parts));
  return h;
}
/** 2:1–281 memorized, Al-Baqarah pinned: today's new task is the long ayah 2:282, in parts (hunt.md H1). */
async function longAyah(minutes: number) {
  await setUp({ minutes, goal: 'all', goalJuz: [] });
  await h.act((s) => s.markRanges([{ start: 8, end: 288 }], AyahState.Memorized, 'solid'));
  await h.act((s) => s.pinNext(2));
  expect(h.store.plan.find((t) => t.id === 'new')?.part?.index).toBe(1);
}

describe('completion (Phase 2)', () => {
  test('E1: completion is bound to the shown task: a check rebuilding the plan while Recite is open credits only what was shown, cut at its stop', async () => {
    await setUp({ goal: 'keep', minutes: 20 }, [{ juz: [28, 29, 30], confidence: 'solid', reviewedAt: at(-20) }], at(0, 8));
    const shown = h.store.plan.find((t) => t.id === 'old')!;
    const stop = stopPoints(shown)[0].upTo;
    // An auto-applied teacher check on the shown task's first passage rebuilds today's old review (ret.md C1).
    h.setTime(at(0, 9));
    await h.act((s) => s.applyCheck({ id: 'k1', range: shown.ranges[0], rating: 'weak', day: key(-1) }));
    expect(h.store.plan.find((t) => t.id === 'old')!.ranges).not.toEqual(shown.ranges);
    h.setTime(at(0, 9, 30));
    // Recite submits the task it showed (lib/completion).
    const r = await h.act((s) => s.completeTask(shown, 'solid', at(0, 8, 30), null, null, stop));
    const credited = h.rows<{ ayah_id: number }>('SELECT ayah_id FROM ayah_progress WHERE last_reviewed_at = ?', at(0, 9, 30)).map((x) => x.ayah_id);
    const shownIds = new Set(idsOf(shown.ranges));
    expect(r).not.toHaveProperty('refused');
    expect(r).not.toBeNull();
    expect(credited.length).toBeGreaterThan(0);
    expect(credited.filter((id) => !shownIds.has(id))).toEqual([]);
  });

  test('E31: undo of a skip under "Only new today" brings old review back (or leaves it skipped), never turns its minutes into new work', async () => {
    await setUp({ minutes: 30, goal: 'all', goalJuz: [] }, OVERLOADED);
    await h.act((s) => s.markRanges([{ start: 781, end: 786 }], AyahState.Memorizing));
    await h.act((s) => s.completeTask('rescue', 'solid'));
    await h.act((s) => s.skipTask('old'));
    const lid = h.store.log[h.store.log.length - 1].id!;
    await h.act((s) => s.deleteEntry(lid));
    await h.act((s) => s.setTodayOnly('new'));
    const newBefore = h.store.plan.find((t) => t.id === 'new')?.minutes ?? 0;
    expect(await h.act((s) => s.undoSkip('old'))).toBe(true);
    const where = h.store.plan.some((t) => t.id === 'old') || h.store.skippedToday.some((t) => t.id === 'old');
    expect({ oldSomewhere: where, newGrew: (h.store.plan.find((t) => t.id === 'new')?.minutes ?? 0) > newBefore + 1 }).toEqual({ oldSomewhere: true, newGrew: false });
  });

  test('E33: a pending extra over ayahs an edit unmarked is dropped or trimmed, never left beside a new task over them', async () => {
    await setUp({ minutes: 20 });
    const naba = surahRange(78);
    await h.act((s) => s.reciteNow({ kind: 'review', ranges: [naba] }));
    await h.act((s) => s.markRanges([naba], AyahState.NotStarted));
    const stale = h.store.plan.filter((t) => !t.done && t.kind !== 'new').flatMap((t) => idsOf(t.ranges)).filter((id) => h.store.snapshot.state[id] !== AyahState.Memorized);
    expect(stale).toEqual([]);
  });
});

describe('recovery (Phase 2)', () => {
  test("E22: a damaged saved plan recovers today's done tasks with their ranges from the log", async () => {
    await setUp({ minutes: 30 }, BIG);
    await h.act((s) => s.completeTask('old', 'solid'));
    await h.act((s) => s.completeTask('new', 'solid'));
    const before = h.store.plan.find((t) => t.id === 'old')!;
    h.raw.prepare('UPDATE daily_plan SET json = ? WHERE day = ?').run('{not json', key(0));
    await h.restart();
    const after = h.store.plan.find((t) => t.id === 'old')!;
    expect(after.done).toBe(true);
    expect(after.ranges).toEqual(before.ranges);
  });

  test('E23: a damaged walk position is recovered from the newest entry that moved it', async () => {
    await setUp({ minutes: 20 }, BIG);
    for (let d = 0; d < 3; d++) {
      if (d) await h.advanceTo(at(d));
      await h.act((s) => s.completeTask('old', 'solid'));
    }
    const walk = h.store.agenda.walk!;
    // A logged review stamps the walk's next passages, so a walk "found" from progress alone lands elsewhere (xf.md P1c).
    await h.act((s) => s.logSession({ ranges: [{ start: walk, end: walk + 59 }], kind: 'review', rating: 'solid' } as never));
    await h.unmount();
    const raw = h.raw;
    raw.prepare('DELETE FROM daily_plan WHERE day = ?').run(key(3));
    raw.prepare("UPDATE settings SET value = '{oops' WHERE key = 'review_walk'").run();
    await open(at(3), raw);
    expect(h.store.agenda.walk).toBe(walk);
  });
});

describe('restart identity (P3)', () => {
  // E35 (new, found by the Phase 0 state machine, seed 156; not in CLOSURE.md yet). Undoing a skip leaves an empty list
  // in `agenda.skipDays` (lib/agenda `unskip`), which `settleAgenda` drops; so the next launch sees the agenda "change",
  // sets `replan`, and rebuilds today's pending tasks from the current state. A minutes change made after a recitation
  // (correctly not applied that day) is then applied by the relaunch: here the pending new lines vanish.
  test('E35: undo a skip, recite, change the minutes: a relaunch builds the same day as the one in memory', async () => {
    await setUp({ minutes: 20 });
    expect(await h.act((s) => s.skipTask('new'))).toBeTruthy();
    expect(await h.act((s) => s.undoSkip('new'))).toBe(true);
    await h.act((s) => s.completeTask('old', 'solid'));
    await h.act((s) => s.updateSettings({ ...s.settings, minutes: 5 }));
    const before = brief(h.store.plan);
    expect(before.some((t) => t.id === 'new' && !t.done)).toBe(true);
    await h.restart();
    expect(brief(h.store.plan)).toEqual(before);
  });

  test('E35 control: without the undone skip, the same recitation and minutes change survive a relaunch', async () => {
    await setUp({ minutes: 20 });
    await h.act((s) => s.completeTask('old', 'solid'));
    await h.act((s) => s.updateSettings({ ...s.settings, minutes: 5 }));
    const before = brief(h.store.plan);
    await h.restart();
    expect(brief(h.store.plan)).toEqual(before);
  });
});

describe('time (Phase 3)', () => {
  test('E19: a setting the engine never reads (reminders) leaves the plan as it is, at any hour', async () => {
    // Juz 30 reviewed 43.1 days before 07:00 crosses the repair line during the day (ret.md C2).
    const t0 = at(0, 7);
    await setUp({ goal: 'keep', minutes: 30 }, [{ juz: [30], confidence: 'solid', reviewedAt: t0 - 43.1 * DAY }, { juz: [29], confidence: 'solid', reviewedAt: t0 - 5 * DAY }], t0);
    const morning = brief(h.store.plan);
    h.setTime(at(0, 22));
    await h.act((s) => s.updateSettings({ ...s.settings, reminders: { on: true, streak: true } } as PlanSettings));
    expect(brief(h.store.plan)).toEqual(morning);
  });

  test('E20: a set day with nothing planned counts as attended (the cycle is not stretched for days nothing was asked)', async () => {
    // Juz 30 settled and reviewed today, a keep reciter: days follow with nothing to review.
    await setUp({ goal: 'keep', minutes: 10 }, [{ juz: [30], confidence: 'solid', reviewedAt: at(0, 9) }]);
    let empty = 0;
    for (let d = 1; d <= 14; d++) {
      await h.advanceTo(at(d));
      if (!h.store.plan.some((t) => !t.done)) empty++;
      for (const t of h.store.plan.filter((x) => !x.done)) await h.act((s) => s.completeTask(t.id, 'solid'));
    }
    expect(empty).toBeGreaterThan(0);
    expect(h.store.agenda.attendance ?? 1).toBe(1);
  });
});

describe('rebuilt plans and long ayahs (Phase 4)', () => {
  test("E28: Do more during a long ayah never overwrites the long ayah's record (it offers the next part or nothing)", async () => {
    await longAyah(10);
    await h.act((s) => s.completeTask('new', 'solid'));
    const record = h.store.agenda.longAyah!;
    const id = await h.act((s) => s.doMore('new' as never));
    if (id) await h.act((s) => s.completeTask(id as unknown as string, 'solid'));
    expect(h.store.agenda.longAyah?.ayah).toBe(record.ayah);
  });

  test("E29: a rebuild after new work is done keeps the day's planned minutes within the hard limit", async () => {
    await setUp({ minutes: 20 }, [{ juz: [30], confidence: 'solid', reviewedAt: at(-3) }]);
    await h.act((s) => s.completeTask('new', 'solid'));
    // Any rebuild: an edit adds Juz 29 memorized and long unreviewed (hunt.md H2 fixture A).
    await h.act((s) => s.markRanges([juzRange(29)], AyahState.Memorized, 'shaky'));
    expect(planned(h.store.plan)).toBeLessThanOrEqual(limitOf(20) + 1e-6);
  });

  test("E30: skipping old review leaves the pending rescue as it was on any later rebuild", async () => {
    await setUp({ minutes: 30, goal: 'all', goalJuz: [] }, OVERLOADED);
    const rescue = h.store.plan.find((t) => t.id === 'rescue')!;
    await h.act((s) => s.skipTask('old'));
    await h.act((s) => s.setAssigned([{ id: 'x', kind: 'review', range: { start: 6230, end: 6236 }, due: null, from: key(0) }]));
    expect(h.store.plan.find((t) => t.id === 'rescue')?.ranges).toEqual(rescue.ranges);
  });
});

describe('retention (Phase 6)', () => {
  test('E32: a long-ayah part rated Forgot repeats that part next time', async () => {
    await longAyah(5);
    await h.act((s) => s.completeTask('new', 'weak'));
    await h.advanceTo(at(1));
    expect(h.store.plan.find((t) => t.id === 'new')?.part?.index).toBe(1);
  });

  test('E32 (D-K): the long ayah is memorized only after every part, at the worst of the parts\' ratings', async () => {
    await longAyah(10);
    const { ayah } = h.store.plan.find((t) => t.id === 'new')!.part!;
    let day = 0;
    // The next day with the long ayah's part planned (a day may go to review alone).
    const nextPart = async () => {
      for (let k = 0; k < 10; k++) {
        await h.advanceTo(at(++day));
        const part = h.store.plan.find((t) => t.id === 'new' && !t.done)?.part;
        if (part) return part;
      }
      throw new Error(`no part offered: ${JSON.stringify({ day, rec: h.store.agenda.longAyah, plan: h.store.plan.map((t) => [t.id, t.title, t.done]) })}`);
    };
    // The first part Shaky, a Forgot on the second (it repeats), every other Solid. The parts left may be resized
    // to a day's room (`of` can grow), so the run goes on until the ayah is memorized.
    let index = 1;
    let last = 0;
    for (let n = 0; h.store.snapshot.state[ayah] !== AyahState.Memorized; n++) {
      if (n > 40) throw new Error('never memorized');
      const part = n === 0 ? h.store.plan.find((t) => t.id === 'new')!.part! : await nextPart();
      expect(part).toMatchObject({ ayah, index });
      last = part.of;
      const rating = n === 0 ? 'shaky' : n === 1 ? 'weak' : 'solid';
      await h.act((s) => s.completeTask('new', rating));
      if (rating !== 'weak') index++;
      else expect(h.store.snapshot.state[ayah]).not.toBe(AyahState.Memorized);
    }
    // Memorized on the last part, never before it, at the first part's Shaky.
    expect(index).toBe(last + 1);
    expect(h.store.snapshot.strength[ayah]).toBeLessThan(0.8);
  });

  test('E32 (D-K, deletion): deleting a part in progress leaves the unbroken run of parts the other entries justify', async () => {
    await longAyah(5);
    const { ayah } = h.store.plan.find((t) => t.id === 'new')!.part!;
    const newest = () => Math.max(...h.store.log.map((e) => e.id!));
    let day = 0;
    const recitePart = async (rating: 'solid' | 'weak') => {
      for (let k = 0; k < 10 && !h.store.plan.find((t) => t.id === 'new' && !t.done)?.part; k++) await h.advanceTo(at(++day));
      expect(h.store.plan.find((t) => t.id === 'new' && !t.done)?.part?.ayah).toBe(ayah);
      await h.act((s) => s.completeTask('new', rating));
      return newest();
    };
    await recitePart('solid'); // part 1
    await h.advanceTo(at(++day));
    const second = await recitePart('solid'); // part 2
    await h.advanceTo(at(++day));
    await recitePart('weak'); // part 3 Forgot: repeats
    await h.advanceTo(at(++day));
    await recitePart('solid'); // part 3
    expect(h.store.agenda.longAyah).toMatchObject({ ayah, done: 3 });
    await h.act((s) => s.deleteEntry(second));
    // Part 2 has no entry left: the run stops at part 1, and part 2 is offered next.
    expect(h.store.agenda.longAyah).toMatchObject({ ayah, done: 1 });
    expect(h.store.snapshot.state[ayah]).not.toBe(AyahState.Memorized);
  });

  test('E32 (D-K, deletion): deleting the first part while later parts stand leaves no record', async () => {
    await longAyah(5);
    const { ayah } = h.store.plan.find((t) => t.id === 'new')!.part!;
    await h.act((s) => s.completeTask('new', 'solid'));
    const first = Math.max(...h.store.log.map((e) => e.id!));
    for (let d = 1; d < 10 && !h.store.plan.find((t) => t.id === 'new' && !t.done)?.part; d++) await h.advanceTo(at(d));
    await h.act((s) => s.completeTask('new', 'solid'));
    expect(h.store.agenda.longAyah).toMatchObject({ ayah, done: 2 });
    await h.act((s) => s.deleteEntry(first));
    expect(h.store.agenda.longAyah).toBeNull();
  });
});

describe('E32: deleting a part after the long ayah graduated (PLAN §7.7, D-K)', () => {
  type Step = { id: number; index: number; rating: Confidence };
  /** Recites the long ayah's parts until it is memorized (`rate` gives each attempt's rating; the last part never Forgot). */
  async function graduate(rate: (index: number, last: boolean, n: number) => Confidence = () => 'solid') {
    await longAyah(10);
    const { ayah } = h.store.plan.find((t) => t.id === 'new')!.part!;
    const steps: Step[] = [];
    let day = 0;
    for (let n = 0; h.store.snapshot.state[ayah] !== AyahState.Memorized; n++) {
      if (n > 40) throw new Error('never memorized');
      for (let k = 0; k < 30 && !h.store.plan.find((t) => t.id === 'new' && !t.done)?.part; k++) await h.advanceTo(at(++day));
      const part = h.store.plan.find((t) => t.id === 'new' && !t.done)?.part;
      if (!part) throw new Error(`no part: ${JSON.stringify({ n, day, rec: h.store.agenda.longAyah, st: h.store.snapshot.state[ayah], plan: h.store.plan.map((t) => [t.id, t.title, t.done]) })}`);
      expect(part.ayah).toBe(ayah);
      const rating = rate(part.index, part.index >= part.of, n);
      await h.act((s) => s.completeTask('new', rating));
      steps.push({ id: Math.max(...h.store.log.map((e) => e.id!)), index: part.index, rating });
      await h.advanceTo(at(++day));
    }
    return { ayah, steps, day, parts: steps[steps.length - 1].index };
  }
  const row = (ayah: number) => ({ state: h.store.snapshot.state[ayah], strength: h.store.snapshot.strength[ayah], memorizedAt: h.store.snapshot.memorizedAt[ayah] });
  const persisted = (ayah: number) => h.rows<{ state: number }>(`SELECT state FROM ayah_progress WHERE ayah_id = ${ayah}`)[0]?.state ?? 0;

  test.each(['first', 'middle'] as const)('deleting the %s part un-graduates it; the record is the run of parts left', async (which) => {
    const { ayah, steps, parts } = await graduate();
    expect(parts).toBeGreaterThanOrEqual(3);
    const target = which === 'first' ? steps[0] : steps[1];
    await h.act((s) => s.deleteEntry(target.id));
    expect(h.store.snapshot.state[ayah]).not.toBe(AyahState.Memorized);
    expect(persisted(ayah)).not.toBe(AyahState.Memorized);
    if (which === 'first') expect(h.store.agenda.longAyah).toBeNull();
    else expect(h.store.agenda.longAyah).toMatchObject({ ayah, done: 1 });
    // Every entry but the deleted one stays (History, Noor).
    expect(h.store.log).toHaveLength(steps.length - 1);
    // Restart: storage says the same.
    const before = { row: row(ayah), rec: h.store.agenda.longAyah };
    await h.restart();
    expect({ row: row(ayah), rec: h.store.agenda.longAyah }).toEqual(before);
  });

  test('deleting the final part reverts it to the last part in progress', async () => {
    const { ayah, steps, parts } = await graduate();
    await h.act((s) => s.deleteEntry(steps[steps.length - 1].id));
    expect(h.store.snapshot.state[ayah]).not.toBe(AyahState.Memorized);
    expect(h.store.agenda.longAyah).toMatchObject({ ayah, done: parts - 1 });
  });

  test('deleting several parts, then the (inert) final entry: nothing comes back', async () => {
    const { ayah, steps } = await graduate();
    await h.act((s) => s.deleteEntry(steps[1].id));
    await h.act((s) => s.deleteEntry(steps[0].id));
    expect(h.store.agenda.longAyah).toBeNull();
    await h.act((s) => s.deleteEntry(steps[steps.length - 1].id));
    expect(h.store.snapshot.state[ayah]).not.toBe(AyahState.Memorized);
    expect(h.store.agenda.longAyah).toBeNull();
  });

  test('deleting a Forgot attempt changes nothing', async () => {
    const { ayah, steps } = await graduate((i, last, n) => (n === 1 ? 'weak' : 'solid'));
    const forgot = steps.find((x) => x.rating === 'weak')!;
    const before = row(ayah);
    await h.act((s) => s.deleteEntry(forgot.id));
    expect(row(ayah)).toEqual(before);
    expect(h.store.agenda.longAyah).toBeNull();
  });

  test('an edit marking it memorized after graduation keeps it memorized through the deletion', async () => {
    const { ayah, steps } = await graduate();
    await h.act((s) => s.markRanges([{ start: ayah, end: ayah }], AyahState.Memorized, 'shaky'));
    const before = row(ayah);
    await h.act((s) => s.deleteEntry(steps[0].id));
    expect(row(ayah)).toEqual(before);
    expect(h.store.agenda.longAyah).toBeNull();
  });

  test('later entries stay exact: a whole recitation after it, then the backup round trip', async () => {
    const { ayah, steps } = await graduate();
    // A later unrelated lesson.
    for (let k = 0; k < 10 && !h.store.plan.find((t) => t.id === 'new' && !t.done); k++) await h.advanceTo(at(40 + k));
    const later = h.store.plan.find((t) => t.id === 'new' && !t.done);
    if (later) await h.act((s) => s.completeTask('new', 'solid'));
    const other = later ? idsOf(later.ranges).filter((id) => id !== ayah) : [];
    const kept = other.map((id) => h.store.snapshot.state[id]);
    await h.act((s) => s.deleteEntry(steps[1].id));
    expect(other.map((id) => h.store.snapshot.state[id])).toEqual(kept);
    expect(h.store.snapshot.state[ayah]).not.toBe(AyahState.Memorized);
    // Backup round trip: the rewritten undo records read back and export identically.
    const dump = await h.act((s) => s.exportData());
    const doc = readBackup(JSON.stringify(backupOf(dump, { at: Date.now(), device: 'e32' })));
    expect(doc.ok).toBe(true);
    if (doc.ok) {
      await h.act((s) => s.restoreFrom(doc.backup));
      // Progress, the log with every rewritten undo, the edits and the settings come back exactly (saved plans are today's concern, E36).
      const again = await h.act((s) => s.exportData());
      expect({ ...again, plans: null }).toEqual({ ...dump, plans: null });
    }
    // A further deletion after the restore is still exact: the final entry is inert.
    await h.act((s) => s.deleteEntry(steps[steps.length - 1].id));
    expect(h.store.snapshot.state[ayah]).not.toBe(AyahState.Memorized);
  });

  // Property: random part ratings (Forgot attempts too), an optional edit after graduation, one entry deleted: the
  // ayah's row is what the remaining history gives from scratch (graduated only when every part 1..n−1 keeps a
  // non-Forgot entry and the last part stands, at the worst of the parts' latest ratings; an edit since decides).
  const RATINGS: Confidence[] = ['solid', 'shaky', 'weak'];
  test.each(Array.from({ length: Number(process.env.E32_SEEDS ?? 8) }, (_, i) => i + 1))('property: deleting a random entry ≡ the remaining history (seed %i)', async (seed) => {
    let x = seed * 2654435761;
    const rand = (n: number) => {
      x = (x * 1103515245 + 12345) & 0x7fffffff;
      return x % n;
    };
    const { ayah, steps, parts } = await graduate((_i, last) => RATINGS[rand(last ? 2 : 3)]);
    const edit = rand(3); // 0 none, 1 marked memorized, 2 marked not memorized
    if (edit) await h.act((s) => s.markRanges([{ start: ayah, end: ayah }], edit === 1 ? AyahState.Memorized : AyahState.NotStarted, 'solid'));
    const after = row(ayah);
    const target = steps[rand(steps.length)];
    await h.act((s) => s.deleteEntry(target.id));
    const left = steps.filter((s) => s !== target);
    const final = left.find((s) => s.index === parts && s.rating !== 'weak');
    const latest = new Map<number, Confidence>();
    for (const s of left) if (s.rating !== 'weak') latest.set(s.index, s.rating);
    const graduated = !!final && Array.from({ length: parts - 1 }, (_, i) => i + 1).every((i) => latest.has(i));
    if (edit) expect(row(ayah)).toEqual(after);
    else if (!graduated) expect(h.store.snapshot.state[ayah]).not.toBe(AyahState.Memorized);
    else {
      expect(h.store.snapshot.state[ayah]).toBe(AyahState.Memorized);
      const worst = [...latest.values()].includes('shaky') ? 'shaky' : 'solid';
      expect(h.store.snapshot.strength[ayah]).toBeCloseTo(CONFIDENCE_STRENGTH[worst], 5);
    }
    const before = row(ayah);
    await h.restart();
    expect(row(ayah)).toEqual(before);
  });
});

describe('suspicions (Phase 0)', () => {
  // U1 CONFIRMED (→ E1, closed by Phase 2): a return to the foreground later the same day rebuilds today's pending
  // tasks when an aside must come back early, so a Recite opened in the morning is credited against the rebuilt task.
  test('U1 → E1: a foreground rebuild while Recite is open (an aside comes back early) still credits only what was shown', async () => {
    // Al-Mulk to Al-Mursalat set aside for review on day 0; Juz 30 kept. On day 3 the aside's material (recorded 0.7)
    // crosses the repair line between 07:00 and 22:00, so it must come back early (lib/agenda `earlyReason`, judged on
    // `now`): the foreground that notices it rebuilds today's pending tasks, under the open Recite.
    const t3 = at(3, 7);
    const t22 = at(3, 22);
    const aside = { start: surahRange(67).start, end: surahRange(77).end };
    await setUp({ goal: 'keep', minutes: 20 }, [{ juz: [29, 30], confidence: 'solid', reviewedAt: at(-2) }]);
    await h.act((s) => s.setAside({ unit: 'juz', n: 29 }, 'review', 14));
    expect(h.store.asides).toHaveLength(1);
    const reviewedAt = t3 - 7.83 * DAY;
    expect(effectiveStrength(0.7, reviewedAt, t3)).toBeGreaterThan(REPAIR_BELOW);
    expect(effectiveStrength(0.7, reviewedAt, t22)).toBeLessThan(REPAIR_BELOW);
    h.raw.prepare('UPDATE ayah_progress SET strength = 0.7, last_reviewed_at = ? WHERE ayah_id BETWEEN ? AND ?').run(reviewedAt, aside.start, aside.end);
    await h.background();
    h.setTime(t3);
    await h.restart();
    expect(h.store.asides).toHaveLength(1);
    const morning = brief(h.store.plan.filter((t) => !t.done));
    // Recite opens on the morning's old review.
    const shown = h.store.plan.find((t) => t.id === 'old' && !t.done)!;
    const stop = stopPoints(shown)[0].upTo;
    await h.background();
    h.setTime(t22);
    await h.foreground();
    // Since Phase 3 the plan reads one instant a day (noon, PLAN §7.5): the aside's strength is judged the same at
    // 07:00 and 22:00, so it no longer comes back mid-day and the pending tasks are the morning's (S1). The binding to
    // the shown task (E1) is what the rest of this test still checks.
    expect(h.store.asides).toHaveLength(1);
    expect(brief(h.store.plan.filter((t) => !t.done))).toEqual(morning);
    // Recite submits the task it showed (lib/completion).
    const r = await h.act((s) => s.completeTask(shown, 'solid', t3 + 3_600_000, null, null, stop));
    const credited = h.rows<{ ayah_id: number }>('SELECT ayah_id FROM ayah_progress WHERE last_reviewed_at = ?', t22).map((x) => x.ayah_id);
    expect(r).not.toHaveProperty('refused');
    expect(r).not.toBeNull();
    expect(credited.length).toBeGreaterThan(0);
    expect(credited.filter((id) => !idsOf(shown.ranges).includes(id))).toEqual([]);
  });

  // U2 → E36 (resolved by recovery, not by the backup's format). The original pin asserted that today's plan travels in
  // the backup. That encoded one remedy, not the contract: with the clock set back, later days' plans are still the
  // backup's newest two (lib/backup PLAN_DAYS, unchanged), but a restore needs no saved plan for today. A day with no
  // readable saved plan and entries recited today takes the damaged-plan path (store `planNow`): the done tasks come
  // back from the log's undo records (ids, ranges, ratings: lib/rewind `recoveryOf`, plan `tasksFromLog`) and the rest
  // is rebuilt on the day's basis, so nothing recited today is asked for again.
  test("U2/E36: after the clock is set back, a same-day restore keeps today's completed work", async () => {
    await setUp({ minutes: 20 }, BIG);
    await h.advanceTo(at(1));
    await h.advanceTo(at(2));
    await h.background();
    h.setTime(at(0, 18));
    await h.foreground();
    const first = h.store.plan.find((t) => !t.done)!;
    await h.act((s) => s.completeTask(first.id, 'solid'));
    const extra = await h.act((s) => s.doMore('review'));
    if (extra) await h.act((s) => s.completeTask(extra, 'shaky'));
    const today = dayKey(Date.now());
    const done = brief(h.store.plan.filter((t) => t.done));
    const covered = h.store.plan.filter((t) => t.done).flatMap((t) => t.ranges);
    expect(done.length).toBeGreaterThan(0);
    const dump = await h.act((s) => s.exportData());
    const backup = backupOf(dump, { at: Date.now(), device: 'u2' });
    // The backup's format is unchanged: the later days' plans are its newest two, today's is not carried.
    expect(backup.plans.map(([day]) => day)).not.toContain(today);
    const read = readBackup(JSON.parse(JSON.stringify(backup)));
    if (!read.ok) throw new Error(read.reason);
    await h.act((s) => s.restoreFrom(read.backup));
    // Every done task is back with its id, kind, rating and ranges; none is offered again.
    expect(brief(h.store.plan.filter((t) => t.done))).toEqual(done);
    expect(h.store.plan.filter((t) => t.done).flatMap((t) => t.ranges)).toEqual(covered);
    const pending = h.store.plan.filter((t) => !t.done);
    for (const task of pending) for (const r of task.ranges) for (const c of covered) expect(r.end < c.start || r.start > c.end).toBe(true);
    for (const task of pending) expect(done.map((d) => d.id)).not.toContain(task.id);
    // Saved, and a relaunch reads the same plan.
    expect(h.savedPlan(today)).toEqual(JSON.parse(JSON.stringify(h.store.plan)));
    const saved = brief(h.store.plan);
    await h.restart();
    expect(brief(h.store.plan)).toEqual(saved);
  });

  // U5 settles as E1, not a new race: the check and the commit run one after the other on the plan queue (both kept,
  // memory = storage, a relaunch identical). When the check lands first it rebuilds the old review before the commit,
  // and the commit credits the rebuilt task, not the one shown: that is E1's mechanism (pinned above).
  test.each([false, true])('U5 → E1: a teacher check applied in the same instant as a recitation (check first: %s): both kept, in order, memory and storage agree', async (checkFirst) => {
    await setUp({ goal: 'keep', minutes: 20 }, [{ juz: [28, 29, 30], confidence: 'solid', reviewedAt: at(-20) }], at(0, 8));
    const shown = h.store.plan.find((t) => t.id === 'old')!;
    const range = shown.ranges[0];
    const check = { id: 'k5', range, rating: 'weak' as const, day: key(-1) };
    const recited = await h.act(async (s): Promise<unknown> => {
      if (checkFirst) return (await Promise.all([s.applyCheck(check), s.completeTask('old', 'solid')]))[1];
      return (await Promise.all([s.completeTask('old', 'solid'), s.applyCheck(check)]))[0];
    });
    expect(recited).not.toBeNull();
    expect(h.store.log).toHaveLength(1);
    // The plan queue serialises them: what is in memory is what is saved, and survives a relaunch.
    expect(h.savedPlan(key(0))).toEqual(JSON.parse(JSON.stringify(h.store.plan)));
    const old = h.store.plan.find((t) => t.id === 'old')!;
    expect(old.done).toBe(true);
    // Commit first: the credited old review is the one shown. Check first: it is the rebuilt one (E1).
    if (checkFirst) expect(old.ranges).not.toEqual(shown.ranges);
    else expect(old.ranges).toEqual(shown.ranges);
    const saved = brief(h.store.plan);
    await h.restart();
    expect(brief(h.store.plan)).toEqual(saved);
  });
});

describe('adv-plan §E5 scenarios through the store', () => {
  test('E5.5a: Recite open across midnight: credited to the day it began, once, and today keeps its own plan', async () => {
    await setUp({ minutes: 30 }, BIG);
    const old0 = h.store.plan.find((t) => t.id === 'old')!;
    await h.advanceTo(at(1, 0, 10));
    const res = await h.act((s) => s.completeTask('old', 'solid', at(0, 23, 50), 900));
    expect(res).not.toBeNull();
    expect(h.savedPlan(key(0))!.find((t) => t.id === 'old')!.done).toBe(true);
    expect(h.store.log.map((r) => r.day)).toEqual([key(0)]);
    const day1 = h.store.plan.find((t) => t.id === 'old');
    if (day1) expect(day1.done).toBe(false);
    expect(h.store.agenda.walk).toBe(old0.resume ?? null);
  });

  test('E5.5b: Recite open during a restore: nothing stale is credited onto the restored data', async () => {
    await setUp({ minutes: 30 }, BIG);
    const dump = await h.act((s) => s.exportData());
    const read = readBackup(JSON.parse(JSON.stringify(backupOf(dump, { at: Date.now(), device: 'a' }))));
    if (!read.ok) throw new Error(read.reason);
    await h.act((s) => s.completeTask('old', 'solid'));
    await h.act((s) => s.restoreFrom(read.backup));
    // The restored data has nothing recited; the old review shown before the restore is pending again.
    expect(h.store.log).toHaveLength(0);
    expect(h.store.plan.find((t) => t.id === 'old')?.done).toBe(false);
  });

  /** The clock set a year forward for one old review, then corrected (ret.md D5, adv-plan B8). */
  async function clockForwardRecitation() {
    await setUp({ goal: 'keep', minutes: 20 }, BIG);
    await h.background();
    h.setTime(at(0) + 365 * DAY);
    await h.foreground();
    const old = h.store.plan.find((t) => t.id === 'old')!;
    await h.act((s) => s.completeTask('old', 'solid'));
    await h.background();
    h.setTime(at(0, 14));
    await h.foreground();
    return old;
  }

  // E3 itself (a future stamp reads as fresh) is pinned in lib/engine-defects over buildPlan. Through the store, a
  // reciter who recites every day still meets that material within days: the walk reads on into it (day 9 here),
  // so the store-level effect is bounded; this holds today and after the fix.
  test('E3 (store): with every day recited, material recited under a clock a year ahead is back in a plan within 45 days', async () => {
    const old = await clockForwardRecitation();
    const id = old.ranges[0].start;
    let planned = false;
    for (let d = 1; d <= 45 && !planned; d++) {
      await h.advanceTo(at(d));
      planned = h.store.plan.some((t) => t.ranges.some((r) => r.start <= id && id <= r.end));
      for (const t of h.store.plan.filter((x) => !x.done)) await h.act((s) => s.completeTask(t.id, 'solid'));
    }
    expect(planned).toBe(true);
  });

  test('E5.6: clock forward, recite, clock corrected, then delete the entry: progress as if never recited (the future stamp does not come back)', async () => {
    await setUp({ goal: 'keep', minutes: 20 }, BIG);
    const before = h.rows<{ ayah_id: number; strength: number; last_reviewed_at: number }>('SELECT ayah_id, strength, last_reviewed_at FROM ayah_progress ORDER BY ayah_id');
    await closeStore(h);
    opened = [];
    await clockForwardRecitation();
    const id = h.store.log[h.store.log.length - 1].id!;
    expect(await h.act((s) => s.deleteEntry(id))).toBeTruthy();
    const after = h.rows<{ ayah_id: number; strength: number; last_reviewed_at: number }>('SELECT ayah_id, strength, last_reviewed_at FROM ayah_progress ORDER BY ayah_id');
    expect(after.map((r) => [r.ayah_id, r.last_reviewed_at])).toEqual(before.map((r) => [r.ayah_id, r.last_reviewed_at]));
    // Strengths come back through the snapshot's 32-bit floats: equal to that precision.
    after.forEach((r, i) => expect(r.strength).toBeCloseTo(before[i].strength, 6));
    expect(h.store.log).toHaveLength(0);
  });

  test('E5.7: the forecast\'s next day equals the store\'s next day when every task is recited as the forecast assumes', async () => {
    await setUp({ minutes: 30 }, BIG);
    const s0 = h.store;
    const f = forecast(s0.snapshot, s0.settings, s0.now, s0.plan, 3, s0.agenda);
    for (const t of s0.plan.filter((x) => !x.done)) {
      const task = h.store.plan.find((x) => x.id === t.id && !x.done);
      if (!task) continue;
      await h.act((s) => s.completeTask(task.id, expectedRating(h.store.snapshot, task, Date.now())));
    }
    await h.advanceTo(new Date(`${f[1].day}T12:00:00`).getTime());
    const pending = (plan: readonly Task[]) => brief(plan.filter((t) => !t.done));
    expect(pending(h.store.plan)).toEqual(pending(f[1].tasks));
  });

  test('E5.9: a teacher check auto-applied while Recite is open (see U5): both kept, storage and memory agree', async () => {
    await setUp({ goal: 'keep', minutes: 20 }, [{ juz: [28, 29, 30], confidence: 'solid', reviewedAt: at(-20) }], at(0, 8));
    const shown = h.store.plan.find((t) => t.id === 'old')!;
    await h.act((s) => s.applyCheck({ id: 'k9', range: { start: juzRange(28).start, end: juzRange(28).start + 5 }, rating: 'solid', day: key(-1) }));
    const r = await h.act((s) => s.completeTask('old', 'solid'));
    expect(r).not.toBeNull();
    expect(h.savedPlan(key(0))).toEqual(JSON.parse(JSON.stringify(h.store.plan)));
    // What it credited is what the plan held when the reciter tapped Done (E1 covers the case where that differs from what was shown).
    expect(h.store.plan.find((t) => t.id === 'old')!.done).toBe(true);
    void shown;
  });
});
