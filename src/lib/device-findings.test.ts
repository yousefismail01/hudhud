/**
 * Findings of an agent that drove the app on a device, each reproduced here as
 * the device met it and kept as a test. (The relearning and away findings are
 * in ux-findings.test.ts, beside the tests they changed.)
 */
import { juzRange } from '@/data/quran';
import { buildPlan, DAY_OVER_MINUTES, DEFAULT_SETTINGS, type PlanSettings, type Task } from '@/lib/plan';
import { withRows } from '@/lib/snapshot';
import { AyahState } from '@/lib/strength';
import { NOW, rowsFor, snapshotOf } from '@/lib/testing';
import { hash } from '@/lib/testing-sim';

const minutesOf = (tasks: Task[]) => tasks.reduce((sum, t) => sum + (t.minutes ?? 0), 0);
const STRENGTHS = [0.6, 0.7, 0.9, 0.95, 1];

/** Juz 30 back to 31 − `count`, each at a drawn strength, reviewed 0 to 89 days ago: much of it late. */
function lateBase(c: number, count: number) {
  const parts = [];
  for (let j = 30; j > 30 - count; j--) {
    parts.push({ ranges: [juzRange(j)], strength: STRENGTHS[Math.floor(hash(c * 101 + j) * 5)], reviewedDaysAgo: Math.floor(hash(c * 37 + j) * 90) });
  }
  return snapshotOf(parts);
}

describe('catch-up holds relearning only when late review takes the day', () => {
  // Seen on the device: `holdsNew` holding back a relearning at 15 minutes, worded "New waits".
  // Past-deadline review is paid first, up to the whole budget, and relearning is new work's
  // time, so holding it is consistent; the wording was not. The hold must also never leave
  // minutes a relearning could have used: it comes only when the day is full.
  test('held days are full, and say that what waits is relearning', () => {
    let held = 0;
    for (let c = 0; c < 80; c++) {
      const count = 1 + Math.floor(hash(c * 3 + 1) * 10);
      const forgot = juzRange(30 - count);
      const snapshot = withRows(
        lateBase(c, count),
        rowsFor([{ start: forgot.start, end: forgot.start + 20 }], { state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW }),
      );
      const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 5 + Math.floor(hash(c * 7 + 2) * 8) * 5 };
      const plan = buildPlan(snapshot, settings, NOW);
      const old = plan.find((t) => t.kind === 'old');
      if (!old?.holdsNew) {
        expect(old?.holdsRelearn).toBeUndefined();
        continue;
      }
      held++;
      expect(old.holdsRelearn).toBe(true);
      expect(plan.some((t) => t.kind === 'new')).toBe(false);
      expect(settings.minutes - minutesOf(plan)).toBeLessThan(DAY_OVER_MINUTES);
    }
    expect(held).toBeGreaterThan(40);
  });

  test('with nothing forgotten, held new lines are new lines', () => {
    const snapshot = lateBase(4, 6);
    const plan = buildPlan(snapshot, { ...DEFAULT_SETTINGS, minutes: 15 }, NOW);
    const old = plan.find((t) => t.kind === 'old')!;
    expect(old.holdsNew).toBe(true);
    expect(old.holdsRelearn).toBeUndefined();
  });
});
