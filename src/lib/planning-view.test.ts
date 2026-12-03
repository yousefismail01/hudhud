/**
 * Phase 3 (docs/quality/engine-audit/PLAN.md §7.5): one planning instant a day, and times recorded after the planning
 * day read in their safe direction (C5); a clock set ahead and put right passes over the days in between (review R7).
 */
import { surahRange } from '@/data/quran';
import { buildPlan, DEFAULT_SETTINGS, planningView } from '@/lib/plan';
import { emptySnapshot, withRows } from '@/lib/snapshot';
import { AyahState, dayKey } from '@/lib/strength';
import { type ClockSample, skippedBySetBack } from '@/lib/travel';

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
    expect(view.reviewedAt[mulk]).toBeLessThan(at(-50));
    expect(view.memorizedAt[naba]).toBe(at(0));
    // Stored times untouched.
    expect(snapshot.reviewedAt[mulk]).toBe(ahead);
    expect(snapshot.memorizedAt[naba]).toBe(ahead);
    expect(dayKey(view.reviewedAt[mulk])).not.toBe(dayKey(ahead));
  });
});

describe('skippedBySetBack (R7)', () => {
  test('the real days before the date the phone had reached are passed over, unless recited or already excused', () => {
    const prev: ClockSample = { at: at(3), offset: -300, high: at(3) };
    const now = at(0, 10);
    const offset = -new Date(now).getTimezoneOffset();
    expect(skippedBySetBack(prev, now, offset, () => false, [])).toEqual([dayKey(at(0)), dayKey(at(1)), dayKey(at(2))]);
    expect(skippedBySetBack(prev, now, offset, (d) => d === dayKey(at(1)), [dayKey(at(2))])).toEqual([dayKey(at(0))]);
    // No set-back, or one beyond the floor's week: nothing.
    expect(skippedBySetBack({ ...prev, high: at(0, 9) }, now, offset, () => false, [])).toEqual([]);
    expect(skippedBySetBack({ ...prev, high: at(9) }, now, offset, () => false, [])).toEqual([]);
  });
});
