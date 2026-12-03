/**
 * A hafiz who marks the whole Quran Solid, reviewed this week (Q-056). Everything is within the fresh share of its
 * interval (plan.ts FRESH_SHARE), so nothing is asked for about ten days, then the walk begins: true to the answers
 * given, so the engine is left as it is. What must hold is that Today says when old review returns: the empty day's
 * 8 days of forecast cannot see it, so Today reads AHEAD_FAR (22) days, and this pins that 22 is enough.
 */
import { forecast } from '@/lib/forecast';
import { buildPlan, DEFAULT_SETTINGS, NO_AGENDA } from '@/lib/plan';
import { nextLine } from '@/lib/shown';
import { CONFIDENCE_STRENGTH, dayKey } from '@/lib/strength';
import { NOW, snapshotOf } from '@/lib/testing';

test('a hafiz marked all Solid this week: empty days, and Today can say when old review returns', () => {
  const start = snapshotOf([{ ranges: [{ start: 1, end: 6236 }], strength: CONFIDENCE_STRENGTH.solid, reviewedDaysAgo: 3, learnedDaysAgo: 400 }]);
  const settings = { ...DEFAULT_SETTINGS, minutes: 30, goal: 'keep' as const };
  const plan = buildPlan(start, settings, NOW, NO_AGENDA);
  expect(plan).toEqual([]);
  // The empty day's own window sees nothing ahead.
  expect(nextLine(forecast(start, settings, NOW, plan, 8, NO_AGENDA), dayKey(NOW))).toBeNull();
  // The further read does, with the minutes it will take.
  expect(nextLine(forecast(start, settings, NOW, plan, 22, NO_AGENDA), dayKey(NOW))).toMatch(/^Old review returns .+, \d+ min$/);
});
