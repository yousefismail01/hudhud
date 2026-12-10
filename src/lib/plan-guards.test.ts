/**
 * Q-027: direct guards on three engine rules that only long simulations touched before.
 *
 * - Overloaded (audit H1): rescue, checks, assigned review and pulled pieces share one
 *   OVERLOADED_PULL_SHARE of the day's older review, rescue alone OVERLOADED_RESCUE_SHARE, and the
 *   walk's lap is at most LAP_MAX_OVERLOADED days.
 * - Attendance (audit M2): `Agenda.attendance` absent or 1 is exactly the plain plan, and status and
 *   summary never read it.
 * - Inputs are never mutated: the engine memoises by identity and callers share results.
 */
import { forecast } from '@/lib/forecast';
import { passageOfAyah } from '@/data/quran';
import {
  assumedCost,
  buildPlan,
  DEFAULT_SETTINGS,
  explainPlan,
  LAP_MAX_OVERLOADED,
  NO_AGENDA,
  OVERLOADED_PULL_SHARE,
  OVERLOADED_RESCUE_SHARE,
  type Agenda,
  type PlanSettings,
  planStatus,
  rebuildPlan,
  summarizePlan,
  type Task,
} from '@/lib/plan';
import { applyRecitation } from '@/lib/recitation';
import { dayKey, DAY_MS } from '@/lib/strength';
import { juz, NOW, snapshotOf, type Part } from '@/lib/testing';
import { passagePastDeadline } from '@/lib/testing-metrics';
import { mixedStart, simulate } from '@/lib/testing-sim';

const EPS = 1e-9;

/** Every juz memorized, a few slipping (rescue), reviewed at spread ages: `stale` puts some past their deadline. */
function reciter(stale: boolean) {
  const parts: Part[] = [];
  for (let n = 1; n <= 30; n++) parts.push({ ranges: [juz(n)], strength: n % 7 === 0 ? 0.5 : 0.95, reviewedDaysAgo: stale ? (n * 3) % 40 : n % 9 });
  return snapshotOf(parts);
}

describe('overloaded: rescue and pulled pieces share a quarter of older review (H1)', () => {
  for (const stale of [false, true]) {
    for (const minutes of [5, 10, 15, 20]) {
      test(`${stale ? 'some late' : 'nothing late'}, ${minutes} min`, () => {
        const snapshot = reciter(stale);
        const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes };
        expect(planStatus(snapshot, settings, NOW).overloaded).toBe(true);
        const { tasks, trace } = explainPlan(snapshot, settings, NOW);
        const old = trace.old;
        expect(old).toBeDefined();
        const rescue = tasks.find((t) => t.id === 'rescue')?.minutes ?? 0;
        // Rescue alone: an eighth of older review (a rescue folded into old review is in pulledMinutes).
        expect(rescue).toBeLessThanOrEqual(old!.limit * OVERLOADED_RESCUE_SHARE + EPS);
        // Rescue, checks, assigned review and pulled pieces together: a quarter.
        expect(rescue + old!.pulledMinutes).toBeLessThanOrEqual(old!.limit * OVERLOADED_PULL_SHARE + EPS);
        // The second pull pass (E42b: minutes the run left go to late material left out) never runs on an overloaded day
        // (owner, 2026-12-08: the rotation brings the oldest material round there; reading the most late first out of order
        // left the oldest longer unread), so nothing it takes is outside the quarter.
        expect(old!.leftoverMinutes).toBe(0);
        expect(old!.minutes).toBeLessThanOrEqual(old!.limit + EPS);
        // Something is rescued or pulled, so the bounds above are tested, not met by nothing.
        if (stale || minutes < 20) expect(rescue + old!.pulledMinutes).toBeGreaterThan(0);
        expect(old!.lap).toBeGreaterThan(0);
        expect(old!.lap).toBeLessThanOrEqual(LAP_MAX_OVERLOADED);
      });
    }
  }
});

// The second pull pass never runs on an overloaded day (owner, 2026-12-08: the rotation brings the oldest material round
// there), on days where it could have: late passages left out of the day that the minutes the run left would hold (review
// fix: the fixed reciters above never had one, so dropping the guard could not fail them).
test('overloaded: minutes the run leaves stay unused though a late passage would fit them (whole Quran at 30)', () => {
  const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30 };
  let overloaded = 0;
  let couldHave = 0;
  simulate({
    start: mixedStart(1, 30),
    settings,
    days: 40,
    pattern: 'mixed',
    onDay: (d) => {
      const { tasks, trace } = explainPlan(d.before, d.settings, d.time, [], d.agenda);
      const old = trace.old;
      const task = tasks.find((t) => t.kind === 'old');
      if (!old?.overloaded || !task) return;
      overloaded++;
      expect(old.leftoverMinutes).toBe(0);
      const unused = old.runLimit - (old.minutes - old.pulledMinutes);
      const read = new Set<number>();
      for (const t of tasks) for (const r of t.ranges) for (let id = r.start; id <= r.end; id++) read.add(passageOfAyah(id));
      // Every row: a late stretch of a passage surveyed by stretches (plan E8) is late on its own.
      for (const o of d.rows) {
        if (read.has(o.passage) || (passagePastDeadline(o, d.before, d.time) ?? 0) <= 0) continue;
        const cost = assumedCost({ ...task, ranges: [o.range], pieces: undefined }, d.before, d.time).review.minutes * settings.speed.review;
        if (cost <= unused - EPS) {
          couldHave++;
          break;
        }
      }
    },
  });
  expect(overloaded).toBeGreaterThan(30);
  expect(couldHave).toBeGreaterThan(0);
});

describe('attendance reaches the day plan only (M2)', () => {
  // Three juz kept at 30 minutes: room for new work, so a longer cycle shows in the day.
  const snapshot = snapshotOf([28, 29, 30].map((n) => ({ ranges: [juz(n)], strength: 0.9, reviewedDaysAgo: n - 26 })));
  const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30 };
  const at = (attendance: number | undefined): Agenda => (attendance === undefined ? { ...NO_AGENDA } : { ...NO_AGENDA, attendance });

  test('attendance 1 is exactly the plan with none', () => {
    expect(buildPlan(snapshot, settings, NOW, at(1))).toEqual(buildPlan(snapshot, settings, NOW, at(undefined)));
  });

  test('a lower attendance does change the day plan (the guard above is not vacuous)', () => {
    expect(buildPlan(snapshot, settings, NOW, at(0.4))).not.toEqual(buildPlan(snapshot, settings, NOW, at(1)));
  });

  test('planStatus and summarizePlan never read it', () => {
    const [full, part, none] = [at(1), at(0.6), at(undefined)];
    const status = planStatus(snapshot, settings, NOW, part);
    expect(status).toEqual(planStatus(snapshot, settings, NOW, full));
    expect(status).toEqual(planStatus(snapshot, settings, NOW, none));
    const summary = summarizePlan(snapshot, settings, NOW, part);
    expect(summary).toEqual(summarizePlan(snapshot, settings, NOW, full));
    expect(summary).toEqual(summarizePlan(snapshot, settings, NOW, none));
  });
});

describe('engine calls never mutate their inputs', () => {
  const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30 };
  const agenda: Agenda = { ...NO_AGENDA, walk: juz(28).start, attendance: 0.8 };

  /** A deep copy that keeps typed arrays as they are, for an element-by-element comparison. */
  const copy = <T,>(value: T): T => structuredClone(value);

  function unchanged(run: (snapshot: ReturnType<typeof reciter>, plan: Task[]) => unknown) {
    const snapshot = reciter(true);
    const plan = buildPlan(snapshot, settings, NOW, agenda);
    const before = { snapshot: copy(snapshot), settings: copy(settings), agenda: copy(agenda), plan: copy(plan) };
    run(snapshot, plan);
    expect(snapshot).toEqual(before.snapshot);
    expect(settings).toEqual(before.settings);
    expect(agenda).toEqual(before.agenda);
    expect(plan).toEqual(before.plan);
  }

  test('buildPlan', () => unchanged((snapshot) => buildPlan(snapshot, settings, NOW + 1, agenda)));
  test('rebuildPlan, with a task done', () =>
    unchanged((snapshot, plan) => rebuildPlan(snapshot, settings, NOW + 1, plan.map((t, i) => (i === 0 ? { ...t, done: true } : t)), agenda)));
  test('rebuildPlan, the previous plan itself', () => unchanged((snapshot, plan) => rebuildPlan(snapshot, settings, NOW + 2, plan, agenda)));
  test('planStatus', () => unchanged((snapshot) => planStatus(snapshot, settings, NOW + 3, agenda)));
  test('summarizePlan', () => unchanged((snapshot) => summarizePlan(snapshot, settings, NOW + 4, agenda)));
  test('forecast', () => unchanged((snapshot, plan) => forecast(snapshot, settings, NOW + 5, plan, 3, agenda)));
  test('explainPlan', () => unchanged((snapshot, plan) => explainPlan(snapshot, settings, NOW + 6, plan, agenda)));
  test('applyRecitation, every task of the day', () =>
    unchanged((snapshot, plan) => {
      for (const task of plan) applyRecitation({ snapshot, task, rating: 'shaky', time: NOW + DAY_MS / 24, startedAt: 0, day: dayKey(NOW), settings, log: [] });
    }));
});
