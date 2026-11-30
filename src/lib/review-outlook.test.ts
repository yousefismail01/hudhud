import { DEFAULT_SETTINGS, reviewOutlook, summarizePlan } from '@/lib/plan';
import { juz, NOW, snapshotOf } from '@/lib/testing';

describe('the workload forecast (reviewOutlook)', () => {
  const learner = snapshotOf([{ ranges: [juz(30), juz(29)], strength: 0.9, reviewedDaysAgo: 3 }]);

  test('its first week is today’s split, and review grows as more is memorized', () => {
    const settings = { ...DEFAULT_SETTINGS, minutes: 30 };
    const { weeks } = reviewOutlook(learner, settings, NOW);
    expect(weeks.length).toBeGreaterThan(10);
    expect(weeks.length).toBeLessThanOrEqual(52);
    expect(weeks[0]).toBeCloseTo(summarizePlan(learner, settings, NOW).reviewMinutes, 5);
    expect(weeks[weeks.length - 1]).toBeGreaterThan(weeks[0]);
  });

  test('a strain week only when review alone passes the day’s minutes', () => {
    const roomy = reviewOutlook(learner, { ...DEFAULT_SETTINGS, minutes: 120 }, NOW);
    expect(roomy.strainWeek).toBeNull();
    const tight = reviewOutlook(learner, { ...DEFAULT_SETTINGS, minutes: 10 }, NOW);
    if (tight.strainWeek !== null) expect(tight.weeks[tight.strainWeek]).toBeGreaterThan(10);
    for (let i = 0; i < (tight.strainWeek ?? tight.weeks.length); i++) expect(tight.weeks[i]).toBeLessThanOrEqual(10.5);
  });

  test('nothing to learn: nothing to forecast', () => {
    expect(reviewOutlook(learner, { ...DEFAULT_SETTINGS, goal: 'keep' }, NOW).weeks).toEqual([]);
  });
});
