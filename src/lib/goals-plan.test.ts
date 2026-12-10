/**
 * Dated goals in the plan engine (lib/goals, lib/plan): the order new work
 * takes, when each goal lands, the one minutes figure, and the review
 * guarantees unchanged beside the same reciter without goals. Day-by-day runs
 * as the store plans them (`simulate`).
 */
import { juzRange, surahOfAyah, surahRange } from '@/data/quran';
import { addAside, setTodayOnly, settleAgenda } from '@/lib/agenda';
import { addExtra } from '@/lib/extra';
import { forecast } from '@/lib/forecast';
import { addGoal, type DatedGoal, daysUntil, goalToSay, MAX_GOALS, type NewGoal } from '@/lib/goals';
import { mergeRanges } from '@/lib/labels';
import { juzCounts } from '@/lib/outline';
import {
  type Agenda,
  allocationOf,
  buildPlan,
  dayAllowance,
  DEFAULT_SETTINGS,
  GOAL_GRACE_DAYS,
  NO_AGENDA,
  type PlanSettings,
  planStatus,
  summarizePlan,
  type Task,
} from '@/lib/plan';
import { applyRecitation } from '@/lib/recitation';
import { emptySnapshot, type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState, DAY_MS, dayKey, shiftDay } from '@/lib/strength';
import { juz, NOW, rowsFor, snapshotOf } from '@/lib/testing';
import { ENSEMBLE_SEED, recordFigure } from '@/lib/testing-ensemble';
import { describeLong, noonOf, simulate, spread } from '@/lib/testing-sim';

const S = DEFAULT_SETTINGS;
const TODAY = dayKey(NOW);
const minutesOf = (tasks: Task[]) => tasks.reduce((sum, t) => sum + (t.minutes ?? 0), 0);
const within = (task: Task | undefined, range: { start: number; end: number }) => !!task && task.ranges.every((r) => r.start >= range.start && r.end <= range.end);
const withGoals = (snapshot: Snapshot, ...wanted: [NewGoal, number][]): Agenda => {
  let goals: DatedGoal[] = [];
  for (const [target, days] of wanted) goals = addGoal(goals, target, shiftDay(TODAY, days), snapshot, TODAY)!;
  return { ...NO_AGENDA, goals };
};
const goalOf = (snapshot: Snapshot, settings: PlanSettings, agenda: Agenda, id = 'g1', now = NOW) => planStatus(snapshot, settings, now, agenda).goals.find((g) => g.goal.id === id)!;

type Run = { titles: string[]; metDay: Map<string, number>; over: string[]; behind: number; /** Mean passages past their deadline over the days sampled. */ behindMean: number; snapshot: Snapshot; agenda: Agenda; newDays: { day: number; task: Task }[] };

/** Runs the reciter day by day, checking the day's budget and counting passages past their deadline after `warmup` days. */
function run(start: Snapshot, settings: PlanSettings, agenda: Agenda, days: number, opts: { warmup?: number; pattern?: 'solid' | 'mixed' | 'expected'; stopWhenMet?: boolean } = {}): Run {
  const out: Run = { titles: [], metDay: new Map(), over: [], behind: 0, behindMean: 0, snapshot: start, agenda, newDays: [] };
  const samples: number[] = [];
  const done = simulate({
    start,
    settings,
    days,
    pattern: opts.pattern ?? 'solid',
    agenda,
    onDay: (d) => {
      for (const g of d.agenda.goals ?? []) if (g.met && !out.metDay.has(g.id)) out.metDay.set(g.id, d.day);
      const task = d.plan.find((t) => t.kind === 'new');
      out.titles.push(task?.title ?? '-');
      if (task) out.newDays.push({ day: d.day, task });
      const total = minutesOf(d.plan);
      if (total > settings.minutes + dayAllowance(settings.minutes) + 1e-6 && !d.plan.some((t) => t.longAyah)) out.over.push(`day ${d.day}: ${total.toFixed(1)}`);
      if (d.day >= (opts.warmup ?? 30) && d.day % 5 === 0) {
        const behind = planStatus(d.before, settings, d.time, d.agenda).behind;
        samples.push(behind);
        out.behind = Math.max(out.behind, behind);
      }
    },
  });
  out.behindMean = samples.length ? samples.reduce((a, b) => a + b, 0) / samples.length : 0;
  out.snapshot = done.snapshot;
  out.agenda = done.agenda;
  for (const g of done.agenda.goals ?? []) if (g.met && !out.metDay.has(g.id)) out.metDay.set(g.id, days);
  return out;
}

describe('a beginner from the end, "Juz 30 by +60 days"', () => {
  const settings: PlanSettings = { ...S, minutes: 30 };
  const start = emptySnapshot();
  const agenda = withGoals(start, [{ unit: 'juz', n: 30 }, 60]);

  test('the order is their own (Juz 30 is where they begin), and review is exactly as without the goal', () => {
    const plain = run(start, settings, NO_AGENDA, 45);
    const dated = run(start, settings, agenda, 45);
    expect(dated.titles).toEqual(plain.titles);
    expect(dated.over).toEqual([]);
    expect(dated.behind).toBe(plain.behind);
  });

  test('it is behind at 30 minutes, with the day it would land, and the one minutes figure meets it', () => {
    const status = planStatus(start, settings, NOW, agenda);
    const g = status.goals[0];
    expect(g).toMatchObject({ title: 'Juz 30', status: 'behind', daysLeft: 60, canMeet: true });
    expect(g.landsOn! > g.goal.by).toBe(true);
    expect(g.count).toEqual(juzCounts(start, 30).passages);
    expect(status.neededMinutes).toBeGreaterThan(30);
    // The summary's figure is the same number, and adopting it puts the goal on track and asks no more.
    const adopted = { ...settings, minutes: status.neededMinutes };
    const after = planStatus(start, adopted, NOW, agenda);
    expect(after.goals[0].status).toBe('on-track');
    expect(after.overloaded).toBe(false);
    expect(after.neededMinutes).toBeLessThanOrEqual(adopted.minutes);
  });

  test('the landing day is no more than a week earlier than a day-by-day run reaches it', () => {
    const g = goalOf(start, settings, agenda);
    const real = run(start, settings, agenda, 200);
    const met = real.metDay.get('g1')!;
    expect(met).toBeGreaterThan(0);
    expect(noonOf(g.landsOn!)).toBeGreaterThanOrEqual(noonOf(shiftDay(TODAY, met)) - 8 * DAY_MS);
    // And not absurdly late either: within a month of it.
    expect(noonOf(g.landsOn!)).toBeLessThanOrEqual(noonOf(shiftDay(TODAY, met)) + 30 * DAY_MS);
    expect(real.agenda.goals![0].met).toBe(shiftDay(TODAY, met - 1));
  });
});

describe('five juz known, learning from the end, "Al-Kahf by +30 days"', () => {
  const settings: PlanSettings = { ...S, minutes: 45, direction: 'end' };
  const start = spread(26, 30, 0.9, 6);
  const kahf = surahRange(18);
  const agenda = withGoals(start, [{ unit: 'surah', n: 18 }, 30]);
  const plain = run(start, settings, NO_AGENDA, 120);
  const dated = run(start, settings, agenda, 120);

  test('new work jumps to Al-Kahf, stays in it until it is whole, then goes back to the usual order', () => {
    expect(plain.titles[0]).toMatch(/^Al-Jathiyah/);
    expect(dated.titles[0]).toMatch(/^Al-Kahf 1–/);
    const met = dated.metDay.get('g1')!;
    expect(met).toBeGreaterThan(5);
    for (const { day, task } of dated.newDays) {
      if (day < met - 1) expect([day, within(task, kahf)]).toEqual([day, true]);
      if (day >= met) expect([day, task.ranges.some((r) => r.start >= kahf.start && r.end <= kahf.end)]).toEqual([day, false]);
    }
    // Back where the plain reciter began: the last surah before what they know.
    const after = dated.newDays.find((d) => d.day >= met)!;
    expect(surahOfAyah(after.task.ranges[after.task.ranges.length - 1].end).n).toBe(45);
  });

  test('the review guarantees are those of the same reciter without the goal', () => {
    expect(dated.over).toEqual([]);
    expect(plain.over).toEqual([]);
    expect(dated.behind).toBeLessThanOrEqual(plain.behind);
    expect(dated.behind).toBe(0);
  });

  test('the outlook, the week ahead and the day-by-day run agree', () => {
    const g = goalOf(start, settings, agenda);
    expect(g.title).toBe('Al-Kahf');
    expect(['on-track', 'behind']).toContain(g.status);
    const met = dated.metDay.get('g1')!;
    expect(noonOf(g.landsOn!)).toBeGreaterThanOrEqual(noonOf(shiftDay(TODAY, met)) - 8 * DAY_MS);
    // The week ahead plans the same new work the run recites.
    const expected = run(start, settings, agenda, 7, { pattern: 'expected' });
    const week = forecast(start, settings, NOW, buildPlan(start, settings, NOW, agenda), 7, agenda);
    expect(week.map((d) => d.tasks.find((t) => t.kind === 'new')?.title ?? '-')).toEqual(expected.titles);
    expect(week.every((d) => within(d.tasks.find((t) => t.kind === 'new'), kahf))).toBe(true);
  });

  test('the projected finish of everything does not move: the goal changes the order, not the amount', () => {
    expect(planStatus(start, settings, NOW, agenda).finishAt).toBe(planStatus(start, settings, NOW).finishAt);
  });
});

describe('a goal no sensible budget can meet', () => {
  const settings: PlanSettings = { ...S, minutes: 30 };
  const start = spread(30, 30, 0.9, 10);
  // A week: with the grace (GOAL_GRACE_DAYS) the most minutes searched would just reach two weeks.
  const agenda = withGoals(start, [{ unit: 'surah', n: 2 }, 7]);

  test('it is behind, says when it would land, and is left out of the minutes figure', () => {
    const status = planStatus(start, settings, NOW, agenda);
    expect(status.goals[0]).toMatchObject({ title: 'Al-Baqarah', status: 'behind', canMeet: false });
    expect(status.goals[0].landsOn! > status.goals[0].goal.by).toBe(true);
    // The figure is what it is without the goal: nothing asks for 300 minutes a day.
    expect(status.neededMinutes).toBe(planStatus(start, settings, NOW).neededMinutes);
    expect(summarizePlan(start, settings, NOW, agenda).neededMinutes).toBeNull();
  });

  test('past its day it stays, late and still first, until met, moved or removed', () => {
    const later = run(start, settings, agenda, 20);
    const time = noonOf(shiftDay(TODAY, 20));
    const settled = settleAgenda(later.agenda, later.snapshot, settings, time).agenda;
    expect(settled.goals).toHaveLength(1);
    const g = planStatus(later.snapshot, settings, time, settled).goals[0];
    expect(g.status).toBe('late');
    expect(g.daysLeft).toBe(-13);
    expect(g.landsOn).not.toBeNull();
    expect(within(buildPlan(later.snapshot, settings, time, settled).find((t) => t.kind === 'new'), surahRange(2))).toBe(true);
    expect(later.over).toEqual([]);
  });
});

describe('two goals that overlap', () => {
  // Juz 'Amma from An-Nas (`ammaFrom: 'end'`), so An-Naba is the last surah of the wider goal in the usual
  // direction and only its nearer day brings it first.
  const settings: PlanSettings = { ...S, minutes: 30, ammaFrom: 'end' };
  const start = emptySnapshot();
  // An-Naba in three weeks, inside Juz 30 in three months.
  const agenda = withGoals(start, [{ unit: 'juz', n: 30 }, 90], [{ unit: 'surah', n: 78 }, 21]);

  test('the nearer day is learned first, then the rest of the wider goal in the usual direction, nothing twice', () => {
    const r = run(start, settings, agenda, 60);
    expect(r.titles[0]).toMatch(/^An-Naba 1–/);
    const naba = r.metDay.get('g2')!;
    expect(naba).toBeGreaterThan(1);
    expect(r.titles[naba]).toBe('An-Nas');
    const seen = new Set<number>();
    for (const { task } of r.newDays) {
      for (const range of task.ranges) {
        for (let id = range.start; id <= range.end; id++) {
          expect(seen.has(id)).toBe(false);
          seen.add(id);
        }
      }
    }
    expect(r.over).toEqual([]);
  });

  test('each lands in that order, the wider no earlier than without the nearer', () => {
    const status = planStatus(start, settings, NOW, agenda);
    expect(status.goals.map((g) => g.title)).toEqual(['An-Naba', 'Juz 30']);
    const [naba, juz30] = status.goals;
    expect(naba.landsOn! < juz30.landsOn!).toBe(true);
    const alone = goalOf(start, settings, withGoals(start, [{ unit: 'juz', n: 30 }, 90]));
    expect(juz30.landsOn).toBe(alone.landsOn);
  });
});

describe('a goal met early', () => {
  const settings: PlanSettings = { ...S, minutes: 30 };

  test('a short surah set as a goal is learned first and met the day it is recited', () => {
    const start = emptySnapshot();
    const agenda = withGoals(start, [{ unit: 'surah', n: 112 }, 30]);
    const plan = buildPlan(start, settings, NOW, agenda);
    const task = plan.find((t) => t.kind === 'new')!;
    // The goal first, whole; the day's room then goes on in the usual order.
    expect(task.ranges[0]).toEqual(surahRange(112));
    const r = run(start, settings, agenda, 3);
    expect(r.agenda.goals![0].met).toBe(TODAY);
    expect(planStatus(r.snapshot, settings, noonOf(shiftDay(TODAY, 3)), r.agenda).goals[0]).toMatchObject({ status: 'met', landsOn: null, count: { kept: 1, total: 1 } });
    // Nothing of it is asked for again.
    expect(r.newDays.slice(1).some((d) => d.task.ranges.some((x) => x.start <= surahRange(112).end && x.end >= surahRange(112).start))).toBe(false);
  });

  test('material already memorized is met when set, and an edit that completes a goal meets it at the next settlement', () => {
    const known = snapshotOf([{ ranges: [surahRange(36)], strength: 0.9, reviewedDaysAgo: 3 }]);
    expect(withGoals(known, [{ unit: 'surah', n: 36 }, 30]).goals![0].met).toBe(TODAY);
    const agenda = withGoals(emptySnapshot(), [{ unit: 'surah', n: 36 }, 30]);
    const settled = settleAgenda(agenda, known, settings, NOW);
    expect(settled.agenda.goals![0].met).toBe(TODAY);
    // Marking it met changes nothing the plan reads: a saved plan is not rebuilt for it.
    expect(settled.replan).toBe(false);
  });

  test('an amount goal is met when that many more juz are whole, and moves no order', () => {
    const start = spread(30, 30, 0.9, 10);
    const s: PlanSettings = { ...settings, minutes: 60 };
    const agenda = withGoals(start, [{ unit: 'amount', of: 'juz', count: 1 }, 120]);
    const g = goalOf(start, s, agenda);
    expect(g).toMatchObject({ title: '1 more juz', count: { kept: 0, total: 1 } });
    expect(g.landsOn).not.toBeNull();
    const plain = run(start, s, NO_AGENDA, 30);
    const dated = run(start, s, agenda, 30);
    expect(dated.titles).toEqual(plain.titles);
    const long = run(start, s, agenda, 220);
    const met = long.metDay.get('g1')!;
    expect(met).toBeGreaterThan(0);
    expect(noonOf(g.landsOn!)).toBeGreaterThanOrEqual(noonOf(shiftDay(TODAY, met)) - 8 * DAY_MS);
    let whole = true;
    for (let id = juzRange(29).start; id <= juzRange(29).end; id++) if (long.snapshot.state[id] !== AyahState.Memorized) whole = false;
    expect(whole).toBe(true);
  });
});

describe('beside the rest of the plan', () => {
  const start = spread(29, 30, 0.9, 4);
  const settings: PlanSettings = { ...S, minutes: 40 };
  const kahf = surahRange(18);
  const agenda = withGoals(start, [{ unit: 'surah', n: 18 }, 45]);

  test('a goal outside the overall goal is learned all the same: "keep", and "certain juz"', () => {
    for (const s of [{ ...settings, goal: 'keep' as const }, { ...settings, goal: 'parts' as const, goalJuz: [30] }]) {
      expect(buildPlan(start, s, NOW).some((t) => t.kind === 'new')).toBe(false);
      expect(within(buildPlan(start, s, NOW, agenda).find((t) => t.kind === 'new'), kahf)).toBe(true);
      const g = goalOf(start, s, agenda);
      expect(g.landsOn).not.toBeNull();
      // Once it is met there is nothing left to learn again.
      const r = run(start, s, agenda, 150);
      expect(r.metDay.has('g1')).toBe(true);
      expect(r.titles[r.titles.length - 1]).toBe('-');
      expect(r.over).toEqual([]);
    }
  });

  test('the overall finish date stays beside it: both are in the one figure', () => {
    const target = { ...settings, targetAt: NOW + 365 * DAY_MS };
    const tight = withGoals(start, [{ unit: 'surah', n: 18 }, 12]);
    const status = planStatus(start, target, NOW, tight);
    expect(status.targetMissed).toBe(true);
    expect(status.goals[0].status).toBe('behind');
    const summary = summarizePlan(start, target, NOW, tight);
    if (summary.neededMinutes !== null) expect(summary.neededMinutes).toBe(status.neededMinutes);
    const after = planStatus(start, { ...target, minutes: status.neededMinutes }, NOW, tight);
    if (status.goals[0].canMeet) expect(after.goals[0].status).toBe('on-track');
    expect(after.neededMinutes).toBeLessThanOrEqual(status.neededMinutes);
  });

  test('the focus dial moves the landing day with new work', () => {
    const lands = (focus: 'new' | 'keep') => noonOf(goalOf(start, { ...settings, focus }, agenda).landsOn!);
    expect(lands('new')).toBeLessThan(lands('keep'));
  });

  test('forgotten material is relearned before the goal, as before anything new', () => {
    const forgot = withRows(start, rowsFor([surahRange(67)], { state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW }));
    const task = buildPlan(forgot, settings, NOW, agenda).find((t) => t.kind === 'new')!;
    expect(task.relearn).toBe(true);
    expect(task.ranges[0].start).toBe(surahRange(67).start);
    // The goal lands later for it.
    expect(goalOf(forgot, settings, agenda).landsOn! >= goalOf(start, settings, agenda).landsOn!).toBe(true);
  });

  test('set aside, the goal says so and asks for nothing; new work goes on elsewhere', () => {
    const aside = addAside(agenda, { unit: 'surah', n: 18 }, 'memorize', 14, start, settings, NOW)!;
    const status = planStatus(start, settings, NOW, aside);
    expect(status.goals[0]).toMatchObject({ status: 'aside', landsOn: null, canMeet: false });
    expect(status.neededMinutes).toBe(planStatus(start, settings, NOW).neededMinutes);
    const task = buildPlan(start, settings, NOW, aside).find((t) => t.kind === 'new')!;
    // Juz 28 from its first surah, in the default order (lib/order).
    expect(task.title).toMatch(/^Al-Mujadila/);
  });

  test('"Only review today" drops the goal’s lines for the day; "Do more" continues the goal', () => {
    const plan = buildPlan(start, settings, NOW, agenda);
    const only = setTodayOnly(agenda, plan, 'review', NOW)!;
    expect(only.plan.some((t) => t.kind === 'new')).toBe(false);
    // The day recited in full, then one more: the next lines of Al-Kahf.
    let snapshot = start;
    let today = plan;
    for (const task of plan) {
      const done = applyRecitation({ snapshot, task, rating: 'solid', time: NOW, startedAt: 0, day: TODAY, settings, log: [] });
      snapshot = done.after;
      today = today.map((t) => (t.id === task.id ? done.doneTask : t));
    }
    const extra = addExtra(snapshot, settings, NOW, today, agenda, 'new')!;
    expect(within(extra.task, kahf)).toBe(true);
    expect(extra.task.ranges[0].start).toBe(plan.find((t) => t.kind === 'new')!.ranges.slice(-1)[0].end + 1);
  });

  test('late review holds the goal’s lines as it holds any new lines', () => {
    const behind = spread(26, 30, 0.9, 50);
    const plan = buildPlan(behind, settings, NOW, withGoals(behind, [{ unit: 'surah', n: 18 }, 45]));
    expect(plan.some((t) => t.kind === 'new')).toBe(false);
    expect(plan.find((t) => t.kind === 'old')!.holdsNew).toBe(true);
    expect(minutesOf(plan)).toBeLessThanOrEqual(settings.minutes + dayAllowance(settings.minutes));
  });

  test('an ayah longer than a day, inside a goal, is spread over days as anywhere', () => {
    const s: PlanSettings = { ...S, minutes: 10, goal: 'keep', direction: 'start' };
    const dayn = surahRange(2).start + 281;
    const before = snapshotOf([{ ranges: [{ start: juzRange(3).start, end: dayn - 1 }], strength: 0.9, reviewedDaysAgo: 2 }]);
    const g = withGoals(before, [{ unit: 'juz', n: 3 }, 60]);
    const task = buildPlan(before, s, NOW, g).find((t) => t.kind === 'new')!;
    expect(task.part).toMatchObject({ ayah: dayn, index: 1 });
  });
});

describe('the one minutes figure, with goals', () => {
  const reciters: [string, () => Snapshot][] = [
    ['nothing', () => emptySnapshot()],
    ['juz 30', () => spread(30, 30, 0.9, 10)],
    ['juz 26-30', () => spread(26, 30, 0.85, 25)],
    ['juz 21-30', () => spread(21, 30, 0.9, 30)],
    // Firm material, for which the walk's room is reckoned where older review may have the whole day (lib/plan NEEDED_ROOM).
    ['juz 21-30 firm', () => spread(21, 30, 0.95, 30)],
  ];
  const sets: [NewGoal, number][][] = [
    [[{ unit: 'juz', n: 30 }, 45]],
    [[{ unit: 'surah', n: 18 }, 30]],
    [[{ unit: 'surah', n: 36 }, 10], [{ unit: 'hizb', n: 58 }, 60]],
    [[{ unit: 'surah', n: 2 }, 20], [{ unit: 'amount', of: 'juz', count: 1 }, 90]],
    [[{ unit: 'amount', of: 'sections', count: 10 }, 21], [{ unit: 'juz', n: 29 }, 120], [{ unit: 'surah', n: 67 }, 14]],
  ];
  const budgets = [10, 20, 30, 45, 60, 90];
  // The default settings at every budget, and "New first" with one to three set days a week (today among them) at three:
  // few active days round each cycle's days unevenly, so a cycle the day never chooses can cost less than the longest
  // (the walk's room review, 2026-12-09: the needed figure fell below what the day plans).
  const weekday = new Date(NOW).getDay();
  const variants: [string, Partial<PlanSettings>, number[]][] = [
    ['', {}, budgets],
    ...[[], [3], [2, 4]].map((others): [string, Partial<PlanSettings>, number[]] => [
      `, New first, ${others.length + 1} days`,
      { focus: 'new', days: Array.from({ length: 7 }, (_, d) => d === weekday || others.some((o) => d === (weekday + o) % 7)) },
      [10, 30, 60],
    ]),
  ];

  test('adopting it clears every demand it speaks for, clears overload, and asks for no more', () => {
    let asked = 0;
    for (const [name, make] of reciters) {
      const snapshot = make();
      for (const [k, wanted] of sets.entries()) {
        const agenda = withGoals(snapshot, ...wanted);
        for (const [label, variant, grid] of variants) {
          for (const minutes of grid) for (const targetAt of [0, NOW + 2 * 365 * DAY_MS]) {
            const settings: PlanSettings = { ...S, ...variant, minutes, targetAt };
            const where = `${name}, goals ${k}, ${minutes} min, target ${targetAt ? 'set' : 'none'}${label}`;
            const status = planStatus(snapshot, settings, NOW, agenda);
            const summary = summarizePlan(snapshot, settings, NOW, agenda);
            // One figure: the summary's, whenever it gives one, is the status's.
            if (summary.neededMinutes !== null) expect([where, summary.neededMinutes]).toEqual([where, status.neededMinutes]);
            if (summary.minimumMinutes !== null) expect([where, summary.minimumMinutes]).toEqual([where, status.neededMinutes]);
            // A goal is behind exactly when it lands after its day; only a behind goal can be met by more minutes.
            for (const g of status.goals) {
              if (g.status === 'on-track') expect([where, g.landsOn! <= g.goal.by]).toEqual([where, true]);
              if (g.status === 'behind') expect([where, g.landsOn === null || g.landsOn > g.goal.by]).toEqual([where, true]);
              if (g.canMeet) expect([where, g.status]).toEqual([where, 'behind']);
            }
            if (status.goals.some((g) => g.canMeet)) expect([where, status.neededMinutes > minutes]).toEqual([where, true]);
            if (status.neededMinutes <= minutes) continue;
            asked++;
            const adopted: PlanSettings = { ...settings, minutes: status.neededMinutes };
            const after = planStatus(snapshot, adopted, NOW, agenda);
            // Overloaded also while late material is still being paid (lib/plan `overloadedOf`): the minutes clear it, a backlog does not.
            expect([where, after.overloaded]).toEqual([where, after.behind > 0]);
            expect([where, after.neededMinutes <= adopted.minutes]).toEqual([where, true]);
            // And the day planned there agrees: its review fits the minutes, so it is not in the overloaded rotation, and
            // no cycle there leaves the walk's room unpaid, as the figure counts it (lib/plan NEEDED_ROOM: reckoned, never
            // spent). Tolerance: allocate's 1e-9.
            const day = allocationOf(snapshot, adopted, NOW, agenda);
            expect([where, day.overloaded, day.unpaid <= 1e-9]).toEqual([where, false, true]);
            for (const g of status.goals.filter((x) => x.canMeet)) {
              expect([where, g.title, after.goals.find((x) => x.goal.id === g.goal.id)!.status]).toEqual([where, g.title, 'on-track']);
            }
          }
        }
      }
    }
    expect(asked).toBeGreaterThan(40);
  });

  test('with no goals the figure is what it was', () => {
    for (const [, make] of reciters) {
      const snapshot = make();
      for (const minutes of budgets) {
        const settings: PlanSettings = { ...S, minutes, targetAt: NOW + 365 * DAY_MS };
        const a = planStatus(snapshot, settings, NOW);
        const b = planStatus(snapshot, settings, NOW, { ...NO_AGENDA, goals: [] });
        expect(b).toEqual(a);
        expect(a.goals).toEqual([]);
      }
    }
  });
});

describe('ten goals at once (the cap)', () => {
  const settings: PlanSettings = { ...S, minutes: 60 };
  const start = spread(11, 30, 0.9, 12);
  // Ten open goals across what is left, due a fortnight apart, not in mushaf order.
  const wanted: [NewGoal, number][] = [
    [{ unit: 'surah', n: 8 }, 20],
    [{ unit: 'juz', n: 10 }, 160],
    [{ unit: 'surah', n: 7 }, 34],
    [{ unit: 'hizb', n: 18 }, 48],
    [{ unit: 'surah', n: 2 }, 400],
    [{ unit: 'juz', n: 7 }, 62],
    [{ unit: 'surah', n: 9 }, 76],
    [{ unit: 'amount', of: 'juz', count: 2 }, 90],
    [{ unit: 'surah', n: 6 }, 104],
    [{ unit: 'amount', of: 'sections', count: 30 }, 118],
  ];
  const agenda = withGoals(start, ...wanted);

  test('the order is the nearest day first, every goal has its outlook, and the figure is still one', () => {
    expect(agenda.goals).toHaveLength(MAX_GOALS);
    const status = planStatus(start, settings, NOW, agenda);
    expect(status.goals).toHaveLength(10);
    expect(status.goals.map((g) => g.daysLeft)).toEqual([...status.goals.map((g) => g.daysLeft)].sort((a, b) => a - b));
    // The nearest lands first; a later one may land with an earlier one that contains it, never before the first.
    const material = status.goals.filter((g) => g.goal.target.unit !== 'amount' && g.landsOn);
    expect(material).toHaveLength(8);
    for (const g of material) expect(g.landsOn! >= material[0].landsOn!).toBe(true);
    expect(within(buildPlan(start, settings, NOW, agenda).find((t) => t.kind === 'new'), surahRange(8))).toBe(true);
    expect(summarizePlan(start, settings, NOW, agenda).neededMinutes ?? status.neededMinutes).toBe(status.neededMinutes);
    if (status.neededMinutes > settings.minutes) {
      const after = planStatus(start, { ...settings, minutes: status.neededMinutes }, NOW, agenda);
      expect(after.neededMinutes).toBeLessThanOrEqual(status.neededMinutes);
      for (const g of status.goals.filter((x) => x.canMeet)) expect(after.goals.find((x) => x.goal.id === g.goal.id)!.status).toBe('on-track');
    }
    expect(goalToSay(status.goals)).not.toBeNull();
  });

  test('sixty days: the budget holds, goals are met in the order of their days, nothing learned twice', () => {
    const r = run(start, settings, agenda, 60);
    expect(r.over).toEqual([]);
    const metMaterial = (r.agenda.goals ?? []).filter((g) => g.met && g.target.unit !== 'amount');
    expect(metMaterial.length).toBeGreaterThan(0);
    const unmetSooner = (r.agenda.goals ?? []).filter((g) => !g.met && g.target.unit !== 'amount');
    for (const m of metMaterial) for (const u of unmetSooner) expect(m.by <= u.by).toBe(true);
  });

  test('ten goals cost the plan no real time: a day, a week ahead and the status beside the same reciter with none', () => {
    const time = (work: () => void) => {
      work();
      const from = performance.now();
      for (let i = 0; i < 5; i++) work();
      return (performance.now() - from) / 5;
    };
    const plan = buildPlan(start, settings, NOW, agenda);
    const figures = {
      build: [time(() => buildPlan(start, settings, NOW)), time(() => buildPlan(start, settings, NOW, agenda))],
      week: [time(() => forecast(start, settings, NOW, buildPlan(start, settings, NOW), 7)), time(() => forecast(start, settings, NOW, plan, 7, agenda))],
      status: [time(() => planStatus(start, settings, NOW)), time(() => planStatus(start, settings, NOW, agenda))],
    };
    if (process.env.SCAN) console.log(JSON.stringify(figures, (_, v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v)));
    // Generous bounds (a loaded machine): the same order of magnitude, never a re-simulation per goal.
    expect(figures.build[1]).toBeLessThan(figures.build[0] * 3 + 30);
    expect(figures.week[1]).toBeLessThan(figures.week[0] * 3 + 100);
    // The status adds the search for the minutes figure when a goal is behind: a handful of projections, not one per goal.
    expect(figures.status[1]).toBeLessThan(figures.status[0] * 4 + 250);
  });
});

/**
 * The configurations of the 180-day runs: both orders, five budgets, the same reciter (juz 27-30 known) and three dated
 * goals (Al-Kahf by +60 days, hizb 52 by +120, a juz by +150).
 */
const LONG_CASES: [number, PlanSettings['direction']][] = [];
for (const direction of ['juz', 'end'] as const) for (const minutes of [10, 20, 30, 45, 60]) LONG_CASES.push([minutes, direction]);
const longStart = () => spread(27, 30, 0.9, 25);
const longGoals = (start: Snapshot) => withGoals(start, [{ unit: 'surah', n: 18 }, 60], [{ unit: 'hizb', n: 52 }, 120], [{ unit: 'amount', of: 'juz', count: 1 }, 150]);

describeLong('goals, long runs', () => {
  const cases = LONG_CASES;
  test.each(cases)('%i minutes, order %s, a mid-mushaf goal and one at the end, mixed ratings, 180 days: the budget and the deadlines hold as without them', (minutes, direction) => {
    // Run in the default order and in 'end', the order this was first calibrated in.
    const settings: PlanSettings = { ...S, minutes, direction };
    const start = longStart();
    const agenda = longGoals(start);
    const plain = run(start, settings, NO_AGENDA, 180, { pattern: 'mixed' });
    const dated = run(start, settings, agenda, 180, { pattern: 'mixed' });
    expect(dated.over).toEqual([]);
    // How much more is late on average with the goals than without them is reported over seed ensembles, never asserted
    // (the owner's decision, 2026-12-10): these two runs learn different surahs and diverge, while "goals never thin
    // review" is about the same state, and is asserted there (below). With mixed ratings a passage rated Forgot is late
    // at once under its new, shorter deadline, so the count on any one day is noise in both runs.
    recordFigure('behindMeanOverPlain', dated.behindMean - plain.behindMean);
    // Recited solidly there is no such noise: the goals leave no more late than the plain plan does.
    if (minutes !== 20 && minutes !== 45) return;
    const steady = run(start, settings, agenda, 120, { pattern: 'solid', warmup: 45 });
    expect(steady.over).toEqual([]);
    expect(steady.behind).toBeLessThanOrEqual(run(start, settings, NO_AGENDA, 120, { pattern: 'solid', warmup: 45 }).behind);
    // New work never leaves the nearest unmet goal for anything else.
    const kahfMet = dated.metDay.get('g1') ?? Infinity;
    for (const { day, task } of dated.newDays) if (day < kahfMet - 1 && !task.relearn) expect([day, within(task, surahRange(18))]).toEqual([day, true]);
  });
});

/**
 * "Goals never thin review", asserted on the same state (the owner's decision, 2026-12-10). Each day of the goal run of
 * every configuration of the long runs above, planned again from the same state without its goals, gives the same
 * review, task by task, ayah for ayah and minute for minute, while the new work beside it is the goals' own. A goal run
 * and a plain run learn different surahs and diverge, so their late counts are compared as a reported figure only; the
 * rule is about the same state. Seed 0, each run under a second: part of `npm test`.
 */
describe('goals never thin review, on the same state', () => {
  (ENSEMBLE_SEED ? test.skip : test).each(LONG_CASES)('%i minutes, order %s, the goals of the long runs, 180 days: each day planned again without its goals gives the same review', (minutes, direction) => {
    const settings: PlanSettings = { ...S, minutes, direction };
    const start = longStart();
    const agenda = longGoals(start);
    const review = (plan: Task[]) =>
      plan
        .filter((t) => t.kind !== 'new')
        .map((t) => `${t.kind} ${mergeRanges(t.ranges).map((r) => `${r.start}-${r.end}`).join(',')} ${(t.minutes ?? 0).toFixed(6)}`)
        .sort()
        .join('; ');
    const differ: string[] = [];
    let days = 0;
    let goalDays = 0;
    let newApart = 0;
    simulate({
      start,
      settings,
      days: 180,
      pattern: 'mixed',
      agenda,
      onDay: (d) => {
        days++;
        if (d.agenda.goals?.some((g) => !g.met)) goalDays++;
        const without = buildPlan(d.before, d.settings, d.time, { ...d.agenda, goals: [] });
        const [a, b] = [review(d.plan), review(without)];
        if (a !== b && differ.length < 3) differ.push(`day ${d.day}: with its goals ${a}; without ${b}`);
        const ranges = (plan: Task[]) => JSON.stringify(plan.find((t) => t.kind === 'new')?.ranges ?? null);
        if (ranges(d.plan) !== ranges(without)) newApart++;
      },
    }, 0);
    expect([days, differ]).toEqual([180, []]);
    // The goals were open and steered the day's new work (the plan without them was worked out afresh).
    expect(goalDays).toBeGreaterThan(0);
    expect(newApart).toBeGreaterThan(0);
  });
});

test('juz helper is the whole juz', () => {
  expect(juz(30)).toEqual(juzRange(30));
});

describe('a goal the plan is meeting is not called behind on the way (the grace)', () => {
  /** The goal's status each day until it is met, the reciter doing exactly the plan. */
  function statuses(start: Snapshot, settings: PlanSettings, agenda: Agenda, days: number): { seen: string[]; met: number | null } {
    const seen: string[] = [];
    const done = simulate({
      start,
      settings,
      days,
      pattern: 'solid',
      agenda,
      onDay: (d) => {
        const g = planStatus(d.before, d.settings, d.time, d.agenda).goals.find((x) => x.goal.id === 'g1')!;
        if (g.status !== 'met') seen.push(g.status);
      },
    });
    const met = (done.agenda.goals ?? []).find((g) => g.id === 'g1')?.met;
    return { seen, met: met ? daysUntil(TODAY, met) : null };
  }

  test('a beginner with Juz 30 set for the day the plan names: on track every day, then met by that day', () => {
    const settings: PlanSettings = { ...S, minutes: 30 };
    const empty = emptySnapshot();
    const land = daysUntil(TODAY, goalOf(empty, settings, withGoals(empty, [{ unit: 'juz', n: 30 }, 400])).landsOn!);
    const { seen, met } = statuses(empty, settings, withGoals(empty, [{ unit: 'juz', n: 30 }, land]), land + 5);
    expect(seen.filter((x) => x !== 'on-track')).toEqual([]);
    expect(met).not.toBeNull();
    expect(met!).toBeLessThanOrEqual(land);
  });

  test('five days a week, a surah set for its landing day: the rest days do not flip it', () => {
    const settings: PlanSettings = { ...S, minutes: 45, days: [false, true, true, true, true, true, false] };
    const five = spread(26, 30, 0.9, 6);
    const land = daysUntil(TODAY, goalOf(five, settings, withGoals(five, [{ unit: 'surah', n: 18 }, 400])).landsOn!);
    const { seen, met } = statuses(five, settings, withGoals(five, [{ unit: 'surah', n: 18 }, land]), land + 5);
    expect(seen.filter((x) => x !== 'on-track')).toEqual([]);
    expect(met!).toBeLessThanOrEqual(land);
  });

  test('on track never says a landing after the goal’s own day, and the grace is days, not weeks', () => {
    const settings: PlanSettings = { ...S, minutes: 30 };
    const empty = emptySnapshot();
    const land = daysUntil(TODAY, goalOf(empty, settings, withGoals(empty, [{ unit: 'juz', n: 30 }, 400])).landsOn!);
    // Set a day or two short of the landing: on track by the grace, and the landing said is the goal's day.
    const near = goalOf(empty, settings, withGoals(empty, [{ unit: 'juz', n: 30 }, land - 2]));
    expect(near.status).toBe('on-track');
    expect(near.landsOn! <= near.goal.by).toBe(true);
    // Beyond the grace it is behind, with the real landing.
    const far = goalOf(empty, settings, withGoals(empty, [{ unit: 'juz', n: 30 }, land - GOAL_GRACE_DAYS - 2]));
    expect(far.status).toBe('behind');
    expect(far.landsOn! > far.goal.by).toBe(true);
    expect(GOAL_GRACE_DAYS).toBeLessThanOrEqual(7);
  });
});

describe('a goal waiting behind one no minutes can meet', () => {
  const settings: PlanSettings = { ...S, minutes: 45 };
  const five = spread(26, 30, 0.9, 6);
  const alone = withGoals(five, [{ unit: 'surah', n: 36 }, 60]);
  const queued = withGoals(five, [{ unit: 'surah', n: 2 }, 7], [{ unit: 'surah', n: 36 }, 60]);

  test('alone it is on track; behind Al-Baqarah in a week it waits, and says which goal it waits for', () => {
    expect(goalOf(five, settings, alone).status).toBe('on-track');
    const status = planStatus(five, settings, NOW, queued);
    const [baqara, yasin] = status.goals;
    expect(baqara).toMatchObject({ title: 'Al-Baqarah', status: 'behind', canMeet: false });
    expect(baqara.blockedBy).toBeUndefined();
    expect(yasin).toMatchObject({ title: 'Ya-Sin', status: 'behind', canMeet: false, blockedBy: baqara.goal.id });
  });

  test('more minutes are not asked for on its behalf: the figure is the one without goals', () => {
    expect(planStatus(five, settings, NOW, queued).neededMinutes).toBe(planStatus(five, settings, NOW).neededMinutes);
  });

  test('a goal past its day blocks the same way, and with the first goal gone the second is on track again', () => {
    const late: Agenda = {
      ...NO_AGENDA,
      goals: [
        { id: 'g1', target: { unit: 'surah', n: 2 }, by: shiftDay(TODAY, -3), from: shiftDay(TODAY, -30) },
        { id: 'g2', target: { unit: 'surah', n: 36 }, by: shiftDay(TODAY, 60), from: TODAY },
      ],
    };
    const yasin = planStatus(five, settings, NOW, late).goals.find((g) => g.goal.id === 'g2')!;
    expect(yasin).toMatchObject({ status: 'behind', blockedBy: 'g1' });
    const freed: Agenda = { ...NO_AGENDA, goals: late.goals!.slice(1) };
    expect(planStatus(five, settings, NOW, freed).goals[0]).toMatchObject({ status: 'on-track' });
  });
});

describe('a goal just past its day gets no grace', () => {
  const settings: PlanSettings = { ...S, minutes: 45 };
  const five = spread(26, 30, 0.9, 6);
  const past = (days: number): Agenda => ({
    ...NO_AGENDA,
    goals: [
      { id: 'g1', target: { unit: 'surah', n: 36 }, by: shiftDay(TODAY, -days), from: shiftDay(TODAY, -40) },
      { id: 'g2', target: { unit: 'surah', n: 18 }, by: shiftDay(TODAY, 90), from: TODAY },
    ],
  });

  test.each([1, 2, 3])('%i days past: late, no minutes are asked for it, and the plan is not called overloaded for it', (days) => {
    const plain = planStatus(five, settings, NOW);
    const status = planStatus(five, settings, NOW, past(days));
    expect(status.goals[0]).toMatchObject({ title: 'Ya-Sin', status: 'late', canMeet: false });
    expect(status.neededMinutes).toBe(plain.neededMinutes);
    expect(status.overloaded).toBe(plain.overloaded);
  });

  test('a goal out of reach by itself does not say it waits for another', () => {
    const queued = withGoals(five, [{ unit: 'surah', n: 2 }, 7], [{ unit: 'surah', n: 3 }, 10], [{ unit: 'surah', n: 36 }, 60]);
    const [baqara, imraan, yasin] = planStatus(five, settings, NOW, queued).goals;
    expect(baqara.blockedBy).toBeUndefined();
    // Ali 'Imran in ten days is out of reach whatever is ahead of it: its own date is the fix.
    expect(imraan).toMatchObject({ status: 'behind', canMeet: false });
    expect(imraan.blockedBy).toBeUndefined();
    expect(yasin.blockedBy).toBe(baqara.goal.id);
  });
});
