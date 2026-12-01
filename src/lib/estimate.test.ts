/**
 * The estimates at real attendance (lib/attendance) and their window
 * (`finishWindow`): with every day recited they are exactly the projection as
 * it was; fewer days only move dates later; the window always holds the point;
 * and the one minutes figure, adopted, still clears what it speaks for.
 */
import { addGoal } from '@/lib/goals';
import {
  type Agenda,
  DEFAULT_SETTINGS,
  EVERY_DAY,
  finishWindow,
  NO_AGENDA,
  NO_OUTLOOK,
  type Outlook,
  type Pace,
  planStatus,
  type PlanSettings,
  projectCurve,
  summarizePlan,
} from '@/lib/plan';
import { type Snapshot } from '@/lib/snapshot';
import { dayKey, shiftDay } from '@/lib/strength';
import { NOW, snapshotOf } from '@/lib/testing';
import { spread } from '@/lib/testing-sim';

const TODAY = dayKey(NOW);
const only = (pace: Pace): Outlook => ({ point: pace, early: pace, late: pace, firm: true });
const later = (a: number | null, b: number | null) => (b === null ? true : a !== null && a <= b);

type Case = { name: string; snapshot: Snapshot; settings: PlanSettings; agenda: Agenda };
const cases: Case[] = (() => {
  const out: Case[] = [];
  const reciters: [string, Snapshot][] = [
    ['beginner', snapshotOf([])],
    ['2 juz', spread(29, 30, 0.9, 10)],
    ['10 juz', spread(21, 30, 0.85, 30)],
  ];
  for (const [name, snapshot] of reciters) {
    for (const minutes of [15, 45]) {
      for (const days of [DEFAULT_SETTINGS.days, [false, true, true, true, true, true, false]]) {
        const settings = { ...DEFAULT_SETTINGS, minutes, days };
        const goals = addGoal(undefined, { unit: 'surah', n: 67 }, shiftDay(TODAY, 120), snapshot, TODAY);
        out.push({ name: `${name}, ${minutes} min, ${days.filter(Boolean).length} days`, snapshot, settings, agenda: goals ? { ...NO_AGENDA, goals } : NO_AGENDA });
      }
    }
  }
  return out;
})();

describe('every day recited is the projection as it was', () => {
  it.each(cases.map((c) => [c.name, c] as const))('%s', (_n, c) => {
    const { snapshot, settings, agenda } = c;
    expect(planStatus(snapshot, settings, NOW, agenda, only(EVERY_DAY))).toEqual(planStatus(snapshot, settings, NOW, agenda));
    expect(planStatus(snapshot, settings, NOW, agenda, NO_OUTLOOK)).toEqual(planStatus(snapshot, settings, NOW, agenda));
    expect(summarizePlan(snapshot, settings, NOW, agenda, only(EVERY_DAY))).toEqual(summarizePlan(snapshot, settings, NOW, agenda));
    expect(projectCurve(snapshot, settings, NOW, agenda, EVERY_DAY)).toEqual(projectCurve(snapshot, settings, NOW, agenda));
  });
});

describe('fewer days recited only move dates later', () => {
  const shares = [1, 0.9, 0.75, 0.6, 0.45, 0.3, 0.2];
  it.each(cases.map((c) => [c.name, c] as const))('%s', (_n, c) => {
    let finish: number | null = null;
    let landing: string | null = null;
    shares.forEach((attendance, i) => {
      const s = planStatus(c.snapshot, c.settings, NOW, c.agenda, only({ attendance, rate: 1 }));
      const goal = s.goals.find((g) => g.status !== 'met');
      if (i > 0) {
        expect(later(finish, s.finishAt)).toBe(true);
        if (landing !== null && goal) expect(goal.landsOn === null || goal.landsOn >= landing).toBe(true);
      }
      finish = s.finishAt;
      landing = goal?.landsOn ?? null;
    });
  });

  it('and a slower rate the same way', () => {
    const c = cases[1];
    let finish: number | null = null;
    [1.3, 1.1, 1, 0.9, 0.7].forEach((rate, i) => {
      const s = planStatus(c.snapshot, c.settings, NOW, c.agenda, only({ attendance: 1, rate }));
      if (i > 0) expect(later(finish, s.finishAt)).toBe(true);
      finish = s.finishAt;
    });
  });
});

describe('the window holds the point', () => {
  const outlooks: Outlook[] = [
    { point: { attendance: 0.7, rate: 1 }, early: { attendance: 0.85, rate: 1.1 }, late: { attendance: 0.55, rate: 0.9 }, firm: true },
    { point: { attendance: 1, rate: 1 }, early: { attendance: 1, rate: 1.2 }, late: { attendance: 0.85, rate: 0.85 }, firm: false },
  ];
  it.each(cases.map((c) => [c.name, c] as const))('%s', (_n, c) => {
    for (const outlook of outlooks) {
      const w = finishWindow(c.snapshot, c.settings, NOW, c.agenda, outlook);
      const status = planStatus(c.snapshot, c.settings, NOW, c.agenda, outlook);
      // The point is the status's own finish: one estimate everywhere.
      expect(w.finish.point).toBe(status.finishAt);
      expect(later(w.finish.early, w.finish.point)).toBe(true);
      expect(later(w.finish.point, w.finish.late)).toBe(true);
      expect(later(w.finish.everyDay, w.finish.point)).toBe(true);
      for (const g of status.goals) {
        const gw = w.goals.get(g.goal.id);
        if (!gw || g.status === 'met' || g.status === 'aside') continue;
        expect(gw.point === null ? null : dayKey(gw.point)).toBe(g.landsOn);
        expect(later(gw.early, gw.point)).toBe(true);
        expect(later(gw.point, gw.late)).toBe(true);
      }
      expect(w.firm).toBe(outlook.firm);
    }
  });
});

describe('the minutes figure at real attendance', () => {
  // Adopted as the budget, it meets the target at the same attendance: it is minutes on each active day, counted at the days really recited.
  it.each([0.5, 0.75, 1])('clears a missed target at attendance %s', (attendance) => {
    const outlook = only({ attendance, rate: 1 });
    let checked = 0;
    for (const c of cases) {
      const settings = { ...c.settings, targetAt: NOW + 400 * 24 * 3600 * 1000 };
      const before = summarizePlan(c.snapshot, settings, NOW, c.agenda, outlook);
      if (!before.targetMissed || before.neededMinutes === null) continue;
      const after = planStatus(c.snapshot, { ...settings, minutes: before.neededMinutes }, NOW, c.agenda, outlook);
      expect(after.targetMissed).toBe(false);
      // Overloaded also while late material is still being paid (lib/plan `overloadedOf`): the minutes clear it, a backlog does not.
      expect(after.overloaded).toBe(after.behind > 0);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('asks for more at lower attendance, never less', () => {
    for (const c of cases) {
      const settings = { ...c.settings, targetAt: NOW + 400 * 24 * 3600 * 1000 };
      const full = summarizePlan(c.snapshot, settings, NOW, c.agenda, only(EVERY_DAY)).neededMinutes;
      const half = summarizePlan(c.snapshot, settings, NOW, c.agenda, only({ attendance: 0.5, rate: 1 })).neededMinutes;
      // Null is "no budget up to 300 meets it", which a lower attendance may well reach first.
      if (full !== null && half !== null) expect(half).toBeGreaterThanOrEqual(full);
    }
  });
});
