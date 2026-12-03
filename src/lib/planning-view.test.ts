/**
 * Phase 3 (docs/quality/engine-audit/PLAN.md §7.5): one planning instant a day, and times recorded after the planning
 * day read in their safe direction (C5); a clock set ahead and put right passes over the days in between (review R7).
 */
import { surahRange } from '@/data/quran';
import { buildPlan, DEFAULT_SETTINGS, planningView } from '@/lib/plan';
import { emptySnapshot, withRows } from '@/lib/snapshot';
import { AyahState, dayKey } from '@/lib/strength';
import { skippedBySetBack } from '@/lib/travel';

const at = (day: number, hour = 12) => new Date(2026, 10, 16 + day, hour).getTime();
const rowsOf = (n: number, reviewed: number, memorized: number) => {
  const { start, end } = surahRange(n);
  return Array.from({ length: end - start + 1 }, (_, i) => ({ ayah_id: start + i, state: AyahState.Memorized, strength: 0.95, last_reviewed_at: reviewed, memorized_at: memorized, updated_at: 0 }));
};

describe('planningView', () => {
  test('the same day at any hour is one instant, and nothing changes when nothing lies ahead', () => {
    const snapshot = withRows(emptySnapshot(), rowsOf(67, at(-5), at(-200)));
    const [view, noon] = planningView(snapshot, at(0, 7));
    expect(view).toBe(snapshot);
    expect(noon).toBe(at(0, 12));
    expect(planningView(snapshot, at(0, 23))[1]).toBe(noon);
    expect(buildPlan(snapshot, DEFAULT_SETTINGS, at(0, 7))).toEqual(buildPlan(snapshot, DEFAULT_SETTINGS, at(0, 23)));
  });

  test('a review recorded a year ahead reads as due; a memorization a year ahead reads as today (never dropped from the floor)', () => {
    const ahead = at(365);
    const snapshot = withRows(emptySnapshot(), [...rowsOf(67, ahead, at(-200)), ...rowsOf(78, at(-1), ahead)]);
    const [view] = planningView(snapshot, at(0));
    const mulk = surahRange(67).start;
    const naba = surahRange(78).start;
    // Read as the planning day, its age unknown: due today (`scheduleOf`), never fresh for the year ahead.
    expect(view.reviewedAt[mulk]).toBe(at(0));
    expect(view.unknownAge?.[mulk]).toBe(1);
    expect(view.unknownAge?.[naba]).toBe(0);
    expect(view.memorizedAt[naba]).toBe(at(0));
    // Stored times untouched.
    expect(snapshot.reviewedAt[mulk]).toBe(ahead);
    expect(snapshot.memorizedAt[naba]).toBe(ahead);
  });
});

describe('skippedBySetBack (R7)', () => {
  test('a past day recited on but credited to a later day (the clock floor) is passed over; nothing else is', () => {
    const today = dayKey(at(3));
    const rows = [
      // Recited on the 16th and 17th (real time), credited to the 19th: the clock had reached it before being put right.
      { day: dayKey(at(3)), at: at(0, 9) },
      { day: dayKey(at(3)), at: at(1, 9) },
      // The 18th: credited to itself, nothing to excuse.
      { day: dayKey(at(2)), at: at(2, 9) },
    ];
    expect(skippedBySetBack(rows, today, [])).toEqual([dayKey(at(0)), dayKey(at(1))]);
    // Already excused, or not yet behind: left alone. Nothing recited: nothing excused.
    expect(skippedBySetBack(rows, today, [dayKey(at(0))])).toEqual([dayKey(at(1))]);
    expect(skippedBySetBack(rows, dayKey(at(1)), [])).toEqual([dayKey(at(0))]);
    expect(skippedBySetBack([], today, [])).toEqual([]);
  });
});
