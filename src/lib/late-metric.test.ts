/**
 * The lateness the long simulations assert (owner, 2026-12-03, lateness metric correction): a passage is late when it
 * is past its deadline, lib/plan `deadlineDays` of its tier and interval counted from its last review, with no grace
 * beyond it; the plan's own `planStatus().behind` counts the same passages. Boundaries per tier: the day before the
 * deadline, the deadline itself, the first day past.
 */
import { passageOfAyah, passageRange, surahRange } from '@/data/quran';
import { isLate } from '@/lib/health';
import { daysPastDeadline, deadlineDays, DEFAULT_SETTINGS, passageOutlook, type PassageOutlook, planStatus, type ReviewTier } from '@/lib/plan';
import { FIRM_STRENGTH } from '@/lib/strength';
import { NOW, snapshotOf } from '@/lib/testing';
import { passagePastDeadline } from '@/lib/testing-metrics';

const P = passageOfAyah(surahRange(67).start);
const settings = { ...DEFAULT_SETTINGS, minutes: 30 };

function at(strength: number, age: number, learnedDaysAgo?: number) {
  const snapshot = snapshotOf([{ ranges: [passageRange(P)], strength, reviewedDaysAgo: age, ...(learnedDaysAgo === undefined ? {} : { learnedDaysAgo }) }]);
  const o = passageOutlook(snapshot, settings, NOW).find((p) => p.passage === P) as PassageOutlook;
  return { snapshot, o, past: passagePastDeadline(o, snapshot, NOW), behind: planStatus(snapshot, settings, NOW).behind };
}

/** The first age at which the passage is past its deadline, and the three days around its deadline. */
function boundary(strength: number, learnedDaysAgo?: (age: number) => number) {
  for (let age = 1; age <= 120; age++) {
    const now = at(strength, age, learnedDaysAgo?.(age));
    if ((now.past ?? 0) > 0) return [at(strength, age - 2, learnedDaysAgo?.(age - 2)), at(strength, age - 1, learnedDaysAgo?.(age - 1)), now];
  }
  throw new Error('never late');
}

describe('lateness: past the deadline, from the last review', () => {
  const cases: [ReviewTier, number][] = [
    ['repair', 0.4],
    ['standard', 0.85],
    ['firm', FIRM_STRENGTH],
    ['settled', 1],
  ];
  test.each(cases)('%s: the day before the deadline, the deadline, the first day past', (tier, strength) => {
    const [before, on, past] = boundary(strength);
    for (const c of [before, on, past]) expect(c.o.tier).toBe(tier);
    const deadline = deadlineDays(tier, past.o.intervalDays);
    // Read from the plan, never restated: the deadline is the tier's (its interval and the slack, or its cap).
    expect(deadline).toBe(deadlineDays(tier, on.o.intervalDays));
    expect([before.past, on.past, past.past]).toEqual([-1, 0, 1]);
    expect([before.behind, on.behind, past.behind]).toEqual([0, 0, 1]);
    // lib/health's attention rule (from the due day) agrees where the due day is the review plus the interval.
    expect([before, on, past].map((c) => isLate(c.o, NOW))).toEqual([false, false, true]);
    expect(daysPastDeadline(tier, past.o.intervalDays, past.snapshot.reviewedAt[passageRange(P).start], NOW)).toBe(1);
  });

  test('young material: late past its own deadline as the plan counts it; lib/health leaves it to the recent task', () => {
    // Memorized 20 days before the review age it has (young: RECENT_DAYS to YOUNG_DAYS ago).
    const [before, on, past] = boundary(0.9, (age) => Math.max(age, 20));
    for (const c of [before, on, past]) expect(c.o.young).toBe(true);
    expect([before.past, on.past, past.past]).toEqual([-1, 0, 1]);
    expect([before.behind, on.behind, past.behind]).toEqual([0, 0, 1]);
    // A difference between the two rules, reported to the owner, not changed here.
    expect(isLate(past.o, NOW)).toBe(false);
  });

  test('recent material is never judged: it is the recent task’s', () => {
    for (let age = 0; age <= 5; age++) {
      const c = at(0.9, age, 5);
      expect(c.o.tier).toBe('recent');
      expect(c.past).toBeNull();
      expect(c.behind).toBe(0);
    }
  });

  test('a due day moved earlier or later never moves the deadline: it is counted from the review', () => {
    const { o, snapshot } = at(1, 61);
    const moved: PassageOutlook = { ...o, dueDay: '2027-01-01' };
    expect(passagePastDeadline(moved, snapshot, NOW)).toBe(passagePastDeadline(o, snapshot, NOW));
  });
});
