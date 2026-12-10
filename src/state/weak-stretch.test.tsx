/**
 * Weak stretches through the store (E8; its sixth review): a part of a review rated Forgot ("Which parts?") is a record of
 * its own in what the store plans with, held out of the rest of the day as rebuilt, kept through a relaunch, gone when
 * the entry is deleted, and read on a later day by its own timing, with no more of its section than the context rule
 * and the section's own timing allow.
 */
import { passageOfAyah, passageRange } from '@/data/quran';
import type { KnownPart } from '@/lib/parts';
import { DEFAULT_SETTINGS, isDueOn, outlookAt, passageOutlook, type PassageOutlook, type PlanSettings, type Task } from '@/lib/plan';
import { dayKey } from '@/lib/strength';
import { closeStore, type Harness, mountStore, mustSave } from '@/state/testing-store';

const at = (day: number, hour = 12) => new Date(2026, 10, 16 + day, hour).getTime();
const NO_AUTO_HEART = JSON.stringify({ items: [], settledSince: {}, declined: {}, auto: Object.fromEntries(Array.from({ length: 114 }, (_, i) => [i + 1, '2000-01-01'])) });
const idsOf = (ranges: Task['ranges']) => ranges.flatMap((r) => Array.from({ length: r.end - r.start + 1 }, (_, i) => r.start + i));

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

const rowsOf = (h: Harness, p: number): PassageOutlook[] => passageOutlook(h.store.snapshot, h.store.settings, h.store.now, h.store.agenda).filter((o) => o.passage === p);

/** Juz 29 and 30, Solid 20 days ago, kept at 20 minutes; the first section of at least four ayahs the day's run reads whole, its second ayah rated Forgot and the rest Solid. */
async function forgotPart() {
  const h = await setUp({ goal: 'keep', minutes: 20 }, [{ juz: [29, 30], confidence: 'solid', reviewedAt: at(-20) }], at(0));
  const old = h.store.plan.find((t) => t.id === 'old')!;
  const read = new Set(idsOf(old.ranges));
  const p = [...new Set(idsOf(old.ranges).map(passageOfAyah))].find((n) => {
    const r = passageRange(n);
    return r.end - r.start >= 3 && idsOf([r]).every((id) => read.has(id));
  })!;
  const before = rowsOf(h, p);
  const forgot = { start: passageRange(p).start + 1, end: passageRange(p).start + 1 };
  mustSave(await h.act((s) => s.completeTask('old', 'solid', 0, null, [{ ranges: [forgot], rating: 'weak' }])));
  return { h, p, before, forgot };
}

describe('a part rated Forgot, through the store (E8)', () => {
  test('its own repair row, the rest not repair; the same after a relaunch; deleting the entry makes the section as it was', async () => {
    const { h, p, before, forgot } = await forgotPart();
    expect(before).toHaveLength(1);
    const after = rowsOf(h, p);
    const own = outlookAt(after, forgot.start)!;
    expect([own.range, own.tier]).toEqual([forgot, 'repair']);
    for (const o of after) if (o !== own) expect(o.tier).not.toBe('repair');
    // The rest of the day as rebuilt (D-D): the review kept done as recited, and no pending task names an ayah recited
    // today, the forgotten one included (its own row brings it back on a later day).
    const old = h.store.plan.find((t) => t.id === 'old')!;
    const recited = new Set(idsOf(old.ranges));
    expect([old.done, recited.has(forgot.start)]).toEqual([true, true]);
    expect(h.store.plan.filter((t) => !t.done).flatMap((t) => idsOf(t.ranges)).filter((id) => recited.has(id))).toEqual([]);
    await h.restart();
    expect(rowsOf(h, p)).toEqual(after);
    await h.act((s) => s.deleteEntry(h.store.log[0].id!));
    expect(rowsOf(h, p)).toEqual(before);
  });

  test('on the days after, the stretch is read by its due day, with its section only as the context rule and the section’s own timing allow', async () => {
    const { h, p, forgot } = await forgotPart();
    const due = outlookAt(rowsOf(h, p), forgot.start)!.dueDay;
    const recited = h.store.snapshot.reviewedAt[forgot.start];
    let readOn: string | null = null;
    for (let day = 1; day <= 14 && !readOn; day++) {
      await h.advanceTo(at(day));
      const rows = rowsOf(h, p);
      const pending = h.store.plan.filter((t) => !t.done && t.kind !== 'new');
      const reads = pending.flatMap((t) => idsOf(t.ranges)).filter((id) => passageOfAyah(id) === p);
      if (reads.includes(forgot.start)) {
        readOn = dayKey(at(day));
        // Beside the stretch: an ayah each side, or what is owed by its own row (not resting).
        for (const id of reads) {
          const o = outlookAt(rows, id)!;
          const resting = (o.tier === 'firm' || o.tier === 'settled') && !isDueOn(o.dueDay, at(day));
          expect([id, Math.abs(id - forgot.start) <= 1 || !resting]).toEqual([id, true]);
        }
      }
      for (const t of pending) mustSave(await h.act((s) => s.completeTask(t.id, 'solid', at(day))));
    }
    expect(readOn).not.toBeNull();
    expect(readOn! <= due).toBe(true);
    expect(h.store.snapshot.reviewedAt[forgot.start]).toBeGreaterThan(recited);
  });
});
