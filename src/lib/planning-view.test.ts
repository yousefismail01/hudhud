/**
 * Phase 3 (docs/quality/engine-audit/PLAN.md §7.5): one planning instant a day, and times recorded after the planning
 * day read in their safe direction (C5); a clock set ahead and put right passes over the days in between (review R7).
 */
import { surahRange } from '@/data/quran';
import { buildPlan, DEFAULT_SETTINGS, planningView } from '@/lib/plan';
import { emptySnapshot, withRows } from '@/lib/snapshot';
import { AyahState, dayKey } from '@/lib/strength';
import { offsetAt, skippedBySetBack } from '@/lib/travel';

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
  const NY = offsetAt(at(0));
  test('a past day recited on but credited to a later day (the clock floor) is passed over; nothing else is', () => {
    // The clock had reached the 19th, evening, and was put right: it is now the 19th, 9:00 (set back, within the window).
    const prev = { at: at(3, 20), offset: NY, high: at(3, 20) };
    const now = at(3, 9);
    const rows = [
      // Recited on the 16th and 17th (real time), credited to the 19th: the clock had reached it before being put right.
      { day: dayKey(at(3)), at: at(0, 9) },
      { day: dayKey(at(3)), at: at(1, 9) },
      // The 18th: credited to itself, nothing to excuse.
      { day: dayKey(at(2)), at: at(2, 9) },
    ];
    expect(skippedBySetBack(prev, now, NY, rows, [])).toEqual([dayKey(at(0)), dayKey(at(1))]);
    // Already excused: left alone. Nothing recited: nothing excused.
    expect(skippedBySetBack(prev, now, NY, rows, [dayKey(at(0))])).toEqual([dayKey(at(1))]);
    expect(skippedBySetBack(prev, now, NY, [], [])).toEqual([]);
    // Today (the 17th, set back further but still within the window) is never excused.
    expect(skippedBySetBack(prev, at(1, 12), NY, rows, [])).toEqual([dayKey(at(0))]);
    // No set-back seen (the clock never ahead): nothing, whatever the rows say.
    expect(skippedBySetBack(null, now, NY, rows, [])).toEqual([]);
    expect(skippedBySetBack({ at: at(3, 8), offset: NY, high: at(3, 8) }, now, NY, rows, [])).toEqual([]);
    // A row before the window (more than a week before the latest instant) is never read.
    expect(skippedBySetBack(prev, now, NY, [{ day: dayKey(at(3)), at: at(-6, 9) }], [])).toEqual([]);
  });

  test('moving west excuses no day genuinely missed', () => {
    // Recited Dec 3, nothing Dec 4, recited Dec 5 at 00:30 in New York; then the phone is in Los Angeles (Dec 5, 9:00).
    const dec = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();
    const rows = [
      { day: '2026-12-03', at: dec(3, 9) },
      { day: '2026-12-05', at: dec(5, 0, 30) },
    ];
    const prev = { at: dec(5, 0, 30), offset: offsetAt(dec(5, 0)), high: dec(5, 0, 30) };
    const west = offsetAt(dec(5, 0)) - 180;
    expect(skippedBySetBack(prev, dec(5, 9), west, rows, [])).toEqual([]);
    // Even read just after the shift (the instant before the last look's own: no set-back past the tolerance).
    expect(skippedBySetBack(prev, dec(5, 0, 31), west, rows, [])).toEqual([]);
  });
});
