/**
 * The scheduling audit's simulations (docs/SCHEDULING_AUDIT.md): reciters across
 * memorized amount, daily minutes, retention and attendance, run day by day as
 * the store runs them (`simulate`). Long: `npm run test:long` only.
 *
 * It measures what the audit reports (planned minutes against the budget, the
 * split by kind, the longest any memorized ayah goes unreviewed, passages past
 * their deadline (lib/plan `deadlineDays`, from the last review: the plan's own
 * `planStatus().behind`), new lines, relearning, recovery after a gap) and asserts only
 * what the engine already promises: the day's budget guarantee, and that every
 * memorized ayah is reviewed within the longest interval plus the slack and
 * the lap. Set SCHED_OUT to a file path to write the measured rows as JSON.
 */
import { AYAH_LINES, TOTAL_AYAHS } from '@/data/quran';
import { emptySnapshot, type Snapshot } from '@/lib/snapshot';
import { dayAllowance, DEADLINE_SLACK_DAYS, DEFAULT_SETTINGS, planStatus, type PlanSettings, type Task } from '@/lib/plan';
import { AyahState, calendarDaysBetween, type Confidence, shiftDay } from '@/lib/strength';
import { recordFigure } from '@/lib/testing-ensemble';
import { diagnosticFigures, passagePastDeadline, type ReviewDiagnostics, reviewDiagnostics } from '@/lib/testing-metrics';
import { describeLong, hash, mixedStart, simulate, type SimDay } from '@/lib/testing-sim';

type Level = 'none' | 'amma' | '5juz' | '15juz' | 'all';
type Retention = 'solid' | 'mixed' | 'forgets';
type Attendance = 'daily' | 'weekly-miss' | 'gap7' | 'gap21' | 'erratic';

const GAP_FROM = 30;

function startOf(level: Level): Snapshot {
  switch (level) {
    case 'none':
      return emptySnapshot();
    case 'amma':
      return mixedStart(30, 30);
    case '5juz':
      return mixedStart(26, 30);
    case '15juz':
      return mixedStart(16, 30);
    case 'all':
      return mixedStart(1, 30);
  }
}

/** [solid, shaky] thresholds; the rest is Forgot. New lines: Forgot at `newWeak`. */
const RETENTION: Record<Retention, { solid: number; shaky: number; newWeak: number }> = {
  solid: { solid: 0.9, shaky: 0.98, newWeak: 0 },
  mixed: { solid: 0.7, shaky: 0.9, newWeak: 0.05 },
  forgets: { solid: 0.5, shaky: 0.75, newWeak: 0.15 },
};

function attends(a: Attendance): (day: number) => boolean {
  switch (a) {
    case 'daily':
      return () => true;
    case 'weekly-miss':
      return (d) => d % 7 !== 3;
    case 'gap7':
      return (d) => d < GAP_FROM || d >= GAP_FROM + 7;
    case 'gap21':
      return (d) => d < GAP_FROM || d >= GAP_FROM + 21;
    case 'erratic':
      return (d) => hash(d * 13 + 5) >= 0.35;
  }
}

export type Row = {
  level: Level;
  minutes: number;
  retention: Retention;
  attendance: Attendance;
  days: number;
  active: number;
  avgPlanned: number;
  overBudgetDays: number;
  maxOver: number;
  share: { new: number; recent: number; old: number; rescue: number };
  maxGap: number;
  maxGapSettled: number;
  /** The same, and late passages, from day `steadyFrom` (once the starting backlog is worked through). */
  steadyFrom: number;
  maxGapSteady: number;
  lateSteadyMax: number;
  /** Passages past their deadline a day, from `steadyFrom` (the asserted lateness; owner, 2026-12-03). */
  lateSteadyAvg: number;
  /**
   * Diagnostic, never asserted: the original count (passages whose due day is more than 7 days past, every tier),
   * which measured delay beyond the preferred due date, not lateness (firm and settled due days are not their caps).
   */
  dueLateSteadyAvg: number;
  /** Review timing beside the lateness (testing-metrics `reviewDiagnostics`): reported, never asserted. */
  review: ReviewDiagnostics;
  lateEnd: number;
  lateMax: number;
  newLines: number;
  relearnLines: number;
  memorizedStart: number;
  memorizedEnd: number;
  noNewDays: number;
  noNewRun: number;
  recoverDays: number | null;
  /** Passages past their deadline on each day (the late count), for comparisons beside another run of the same cell. */
  lateByDay: number[];
  /** What the app says on day 0 and on the last day planned: minutes a day needed, and overloaded. */
  neededStart: number;
  overloadedStart: boolean;
  neededEnd: number;
  overloadedEnd: boolean;
};

const fs = jest.requireActual<{ writeFileSync: (path: string, text: string) => void }>('fs');

const TOTAL_LINES = (() => { let l = 0; for (let id = 1; id <= TOTAL_AYAHS; id++) l += AYAH_LINES[id]; return l; })();

const linesOf = (ranges: readonly { start: number; end: number }[]) => ranges.reduce((s, r) => { let l = 0; for (let id = r.start; id <= r.end; id++) l += AYAH_LINES[id]; return s + l; }, 0);

function memorizedLines(s: Snapshot): number {
  let l = 0;
  for (let id = 1; id <= TOTAL_AYAHS; id++) if (s.state[id] === AyahState.Memorized) l += AYAH_LINES[id];
  return l;
}

export function run(level: Level, minutes: number, retention: Retention, attendance: Attendance, days: number, seed?: number): Row {
  const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes };
  const start = startOf(level);
  const r = RETENTION[retention];
  const attend = attends(attendance);
  const allowance = dayAllowance(minutes);
  const spent = { new: 0, recent: 0, old: 0, rescue: 0 };
  let active = 0;
  let planned = 0;
  let overBudgetDays = 0;
  let maxOver = 0;
  let maxGap = 0;
  let maxGapSettled = 0;
  const steadyFrom = days >= 365 ? 120 : 60;
  let maxGapSteady = 0;
  let lateSteadyMax = 0;
  let lateSteadySum = 0;
  let dueLateSteadySum = 0;
  let steadyDays = 0;
  const diagnostics = reviewDiagnostics(steadyFrom);
  let lateEnd = 0;
  let lateMax = 0;
  let newLines = 0;
  let relearnLines = 0;
  let noNewDays = 0;
  let noNewRun = 0;
  let run = 0;
  let lateBefore = -1;
  let recoverDays: number | null = null;
  const lateByDay: number[] = [];
  const memorizedStart = memorizedLines(start);
  let neededStart = -1;
  let overloadedStart = false;
  let neededEnd = -1;
  let overloadedEnd = false;
  const onDay = (d: SimDay) => {
    active++;
    diagnostics.onDay(d);
    // Late: past its deadline (lib/plan `deadlineDays` of its tier and interval, counted from its last review, no
    // further grace), the plan's own rule (`planStatus().behind`). Due-day delay is a diagnostic beside it.
    let late = 0;
    let dueLate = 0;
    const lateLine = shiftDay(d.key, -7);
    for (const o of d.outlook.values()) {
      if ((passagePastDeadline(o, d.before, d.time) ?? 0) > 0) late++;
      if (o.dueDay && o.dueDay < lateLine) dueLate++;
    }
    if (d.day === 0 || d.day >= days - 7) {
      const st = planStatus(d.before, settings, d.time, d.agenda);
      // The same count as the plan's (status reads the set days, so only where every set day is attended).
      if (attendance === 'daily') expect(late).toBe(st.behind);
      if (d.day === 0) {
        neededStart = st.neededMinutes;
        overloadedStart = st.overloaded;
      }
      neededEnd = st.neededMinutes;
      overloadedEnd = st.overloaded;
    }
    const total = d.plan.reduce((s, t) => s + (t.minutes ?? 0), 0);
    planned += total;
    for (const t of d.plan) spent[t.kind] += t.minutes ?? 0;
    // A long ayah's day is the one documented exception to the budget.
    if (total > minutes + allowance + 1e-6 && !d.plan.some((t) => t.longAyah)) overBudgetDays++;
    maxOver = Math.max(maxOver, total - minutes);
    // Starvation: the longest any memorized ayah has gone unreviewed (by heart: none here).
    for (let id = 1; id <= TOTAL_AYAHS; id++) {
      if (d.before.state[id] !== AyahState.Memorized || !d.before.reviewedAt[id]) continue;
      const gap = calendarDaysBetween(d.before.reviewedAt[id], d.time);
      if (gap > maxGap) maxGap = gap;
      if (d.day >= steadyFrom && gap > maxGapSteady) maxGapSteady = gap;
      if (d.before.strength[id] >= 0.99 && gap > maxGapSettled) maxGapSettled = gap;
    }
    lateByDay[d.day] = late;
    lateMax = Math.max(lateMax, late);
    lateEnd = late;
    if (d.day >= steadyFrom) {
      lateSteadyMax = Math.max(lateSteadyMax, late);
      lateSteadySum += late;
      dueLateSteadySum += dueLate;
      steadyDays++;
    }
    if (attendance.startsWith('gap') && d.day < GAP_FROM) lateBefore = Math.max(lateBefore, late);
    if (attendance.startsWith('gap') && d.day >= GAP_FROM && recoverDays === null && late <= Math.max(0, lateBefore)) recoverDays = d.day - GAP_FROM - (attendance === 'gap7' ? 7 : 21);
    const hasNew = d.plan.some((t) => t.kind === 'new');
    const remaining = memorizedLines(d.before) < 0.999 * TOTAL_LINES; // the whole-Quran goal not yet met
    if (!hasNew && remaining) {
      noNewDays++;
      run++;
      noNewRun = Math.max(noNewRun, run);
    } else run = 0;
  };
  const rate = (task: Task, _s: Snapshot, _t: number, day: number, k: number): Confidence => {
    const h = hash(day * 7 + k + 1000 * minutes);
    if (task.kind === 'new' && !task.relearn) return h < r.newWeak ? 'weak' : 'solid';
    return h < r.solid ? 'solid' : h < r.shaky ? 'shaky' : 'weak';
  };
  const recited = (task: Task) => {
    if (task.kind !== 'new') return;
    if (task.relearn) relearnLines += linesOf(task.ranges);
    else newLines += linesOf(task.ranges);
  };
  const { snapshot } = simulate({ start, settings, days, pattern: 'mixed', onDay, rate, recited, attend }, seed);
  return {
    level,
    minutes,
    retention,
    attendance,
    days,
    active,
    avgPlanned: active ? planned / active : 0,
    overBudgetDays,
    maxOver,
    share: Object.fromEntries(Object.entries(spent).map(([k, v]) => [k, planned ? v / planned : 0])) as Row['share'],
    maxGap,
    maxGapSettled,
    steadyFrom,
    maxGapSteady,
    lateSteadyMax,
    lateSteadyAvg: steadyDays ? lateSteadySum / steadyDays : 0,
    dueLateSteadyAvg: steadyDays ? dueLateSteadySum / steadyDays : 0,
    review: diagnostics.result(),
    lateEnd,
    lateMax,
    newLines,
    relearnLines,
    memorizedStart,
    memorizedEnd: memorizedLines(snapshot),
    noNewDays,
    noNewRun,
    recoverDays,
    lateByDay,
    neededStart,
    overloadedStart,
    neededEnd,
    overloadedEnd,
  };
}

const rows: Row[] = [];

/** Reported beside the asserted figures (seed ensembles: `recordFigure`), never asserted. */
function report(row: Row) {
  recordFigure('lateSteadyAvg', row.lateSteadyAvg);
  recordFigure('dueLateSteadyAvg', row.dueLateSteadyAvg);
  recordFigure('avgUse', row.avgPlanned / row.minutes);
  for (const [name, value] of diagnosticFigures(row.review)) if (name !== 'lateSteadyAvg') recordFigure(name, value);
}
/**
 * Too few minutes for what is memorized (audit H1): the walk's lap is sized to the budget and rescue
 * and pulled pieces share a quarter of older review, so the oldest material comes round in about a
 * plain rotation. Bounds on the steady longest gap, set from the result measured on 2026-12-01 (15
 * juz at 10 min 102 days; all 30 juz at 10 / 20 / 30 min 240 / 113 / 62) with a margin of about 5 %;
 * before the change they were 166, 354, 163 and 99.
 */
const LOW_BUDGET_GAP: Partial<Record<Level, Record<number, number>>> = {
  '15juz': { 10: 108 },
  all: { 10: 252, 20: 119, 30: 66 },
};
/**
 * About a third of set days missed (`erratic`, audit M2): the day's plan finds its cycle for the days
 * really recited (`Agenda.attendance`). Bounds on the steady late average (from day 60 of 90), set from
 * the result measured on 2026-12-01 with a margin of about 10 %; before the change they were 24.8 /
 * 9.7 / 5.4 (5 juz) and 38.9 / 36.7 / 76.0 (15 juz). 15 juz that often forgets is past what 30
 * minutes on two days in three can keep: its bound only holds it near where it was.
 */
const ERRATIC_LATE: Partial<Record<Level, Record<Retention, number>>> = {
  // forgets: 1.4 until old review read whole surahs (plan.ts walkWhole, 2026-12-02), which measured 1.44.
  '5juz': { solid: 8.5, mixed: 1.6, forgets: 1.5 },
  '15juz': { solid: 5.1, mixed: 23.5, forgets: 90 },
};
/**
 * E39 (2026-12-03, the lateness metric corrected): three erratic cells' bounds above were measured on the original
 * count (due day more than 7 days past), which gave firm and settled passages interval + 7 days although their
 * deadline is their cap (40 / 60): firm passages read past 40 days were not counted. Against the deadline they
 * measure 1.94 (5 juz, forgets; bound 1.5), 5.38 (15 juz, solid; bound 5.1) and 25.06 (15 juz, mixed; bound 23.5)
 * on the single trajectory: real lateness the old count hid. Pinned at the bounds, never raised (the owner decides).
 */
const ERRATIC_PINNED = new Set(['5juz forgets', '15juz solid', '15juz mixed']);
const LEVELS: Level[] = ['none', 'amma', '5juz', '15juz', 'all'];
const MINUTES = [10, 20, 30, 60, 90];

/**
 * Recovery after a gap (E42d; contract revised 2026-12-08 after independent review).
 *
 * Original assertion (2026-12-01), on every gap cell: the late count returns to its maximum before the gap within 45
 * days of return (`recoverDays` not null and at most 45; a regression bound measured at 0 to 33 days, not a design
 * figure).
 *
 * Obsolete assumption: the count before the gap is a level the plan holds. That is so only where the budget meets the
 * needed minutes (SCHEDULING_CONTRACTS §7: feasibility-dependent bounds hold at or above the needed figure). At 15 juz
 * forgetting on 30 minutes the same reciter without the gap needs 31 to 40 minutes (overloaded, and the app says so) and
 * its late count grows on its own, so "back to the level before" may never come, gap or not (seeds 2, 3, 8 of 60).
 *
 * First replacement (2026-12-04, withdrawn): below the needed minutes, the gap's excess over the same seed without the
 * gap never grows after return and a three-week gap's is halved by day 89. Comparing two overloaded trajectories on one
 * day measured their drift, not the gap: validation seed 856 passed the original assertion and failed this one.
 *
 * Replacement contract: where the same reciter without the gap needs no more than the budget (day 0 and the last day),
 * the original assertion, unchanged. Below it: the original assertion, or the gap's excess of late passages over the
 * same-seed reciter without the gap falls to about 0, within `RECOVERY_NOISE`, on some day from the first day back to
 * `RECOVERY_WINDOW` days after it (the simulation's last day at most).
 *
 * Purpose kept: the plan pays back what the gap cost, within the same 45 days; what remains is what the reciter
 * without the gap also carries (the plan's own overload, said by the app), not the gap's.
 *
 * `RECOVERY_NOISE` was stated before any candidate's gap rows were read: the 90th percentile of |late(s) - late(s + 60)|
 * between two reciters without a gap (the A/A pairing), days 37 to 89, every dev seed (1-60) whose cell is below the
 * needed minutes, on the base engine (5dff5f2): 15 juz forgetting only, 34 seeds, 1802 seed-days; p50 6, p90 17, p95 22,
 * max 38 (the late level itself: median 6, p90 19). A three-week gap leaves an excess of 112 to 170 on return, a week's
 * 11 to 43: within the band means as close as two reciters without any gap. Boundary cases: `recoveryOf` below.
 */
export const RECOVERY_NOISE = 17;
export const RECOVERY_WINDOW = 45;

/** How a gap row recovered beside the same seed without the gap (see `RECOVERY_NOISE`). Pure: tested on its own. */
export function recoveryOf(row: Pick<Row, 'minutes' | 'attendance' | 'recoverDays' | 'lateByDay'>, daily: Pick<Row, 'neededStart' | 'neededEnd' | 'lateByDay'>) {
  const feasible = Math.max(daily.neededStart, daily.neededEnd) <= row.minutes;
  const original = row.recoverDays !== null && row.recoverDays <= 45;
  const back = GAP_FROM + (row.attendance === 'gap7' ? 7 : 21);
  const last = Math.min(row.lateByDay.length - 1, back + RECOVERY_WINDOW);
  let minExcess = Infinity;
  for (let d = back; d <= last; d++) minExcess = Math.min(minExcess, row.lateByDay[d] - daily.lateByDay[d]);
  return { feasible, original, minExcess, holds: feasible ? original : original || minExcess <= RECOVERY_NOISE };
}

describe('recovery after a gap: the judgment (E42d)', () => {
  const days = (n: number, at: (d: number) => number) => Array.from({ length: n }, (_, d) => at(d));
  const daily = { neededStart: 25, neededEnd: 35, lateByDay: days(90, () => 10) };
  const gap = (excess: (d: number) => number, recoverDays: number | null = null) => ({ minutes: 30, attendance: 'gap21' as Attendance, recoverDays, lateByDay: days(90, (d) => 10 + excess(d)) });
  test('below the needed minutes: within the band on some day in the window holds, just over it does not', () => {
    expect(recoveryOf(gap((d) => (d === 70 ? RECOVERY_NOISE : 100)), daily).holds).toBe(true);
    expect(recoveryOf(gap(() => RECOVERY_NOISE + 1), daily).holds).toBe(false);
  });
  test('the window: the first day back counts, a day before it does not', () => {
    expect(recoveryOf(gap((d) => (d === GAP_FROM + 21 ? 0 : 100)), daily).holds).toBe(true);
    expect(recoveryOf(gap((d) => (d === GAP_FROM + 20 ? 0 : 100)), daily).holds).toBe(false);
    // A week away: the window ends 45 days after return.
    const week = (d0: number) => ({ ...gap((d) => (d === d0 ? 0 : 100)), attendance: 'gap7' as Attendance });
    expect(recoveryOf(week(GAP_FROM + 7 + RECOVERY_WINDOW), daily).holds).toBe(true);
    expect(recoveryOf(week(GAP_FROM + 7 + RECOVERY_WINDOW + 1), daily).holds).toBe(false);
  });
  test('the original assertion alone suffices below the needed minutes; above them it is the only one', () => {
    expect(recoveryOf(gap(() => 100, 45), daily).holds).toBe(true);
    expect(recoveryOf(gap(() => 100, 46), daily).holds).toBe(false);
    const feasibleDaily = { ...daily, neededEnd: 30 };
    expect(recoveryOf(gap(() => 0, null), feasibleDaily)).toMatchObject({ feasible: true, holds: false });
    expect(recoveryOf(gap(() => 100, 45), feasibleDaily)).toMatchObject({ feasible: true, holds: true });
  });
});

describeLong('scheduling audit simulations', () => {
  const erraticPinned: Row[] = [];
  afterAll(() => {
    if (process.env.SCHED_OUT) fs.writeFileSync(process.env.SCHED_OUT, JSON.stringify(rows, null, 1));
  });

  // Every level × budget, mixed ratings, every day, a year.
  for (const level of LEVELS) {
    it(`${level}: every budget, a year, mixed ratings`, () => {
      for (const minutes of MINUTES) {
        const row = run(level, minutes, 'mixed', 'daily', 365);
        rows.push(row);
        report(row);
        expect(row.overBudgetDays).toBe(0);
        // With at least the minutes the app says are needed, nothing starves once the
        // starting backlog is worked through: every memorized ayah comes round within the
        // longest interval (60 days) and its week's slack, and late passages stay few.
        if (minutes >= row.neededStart) {
          expect(row.maxGapSteady).toBeLessThanOrEqual(60 + DEADLINE_SLACK_DAYS);
          expect(row.lateSteadyAvg).toBeLessThan(5);
        }
        const bound = LOW_BUDGET_GAP[level]?.[minutes];
        if (bound !== undefined) expect(row.maxGapSteady).toBeLessThanOrEqual(bound);
      }
    });
  }

  const recovered = (row: Row, daily: Row) => {
    const r = recoveryOf(row, daily);
    if (r.feasible) {
      expect(row.recoverDays).not.toBeNull();
      expect(row.recoverDays!).toBeLessThanOrEqual(45);
      return;
    }
    // Below the needed minutes: the original assertion, or the gap's excess back within the noise band (0 when the
    // original holds, so the figure the ensemble records is what is judged).
    const excessLow = r.original ? 0 : r.minExcess;
    expect(excessLow).toBeLessThanOrEqual(RECOVERY_NOISE);
  };

  // Retention and attendance at two levels and one budget; 90 days (the gaps sit at day 30).
  for (const level of ['5juz', '15juz'] as Level[]) {
    it(`${level}, 30 min: retention × attendance, 90 days`, () => {
      for (const retention of ['solid', 'mixed', 'forgets'] as Retention[]) {
        let daily: Row | null = null;
        for (const attendance of ['daily', 'weekly-miss', 'gap7', 'gap21', 'erratic'] as Attendance[]) {
          const row = run(level, 30, retention, attendance, 90);
          rows.push(row);
          report(row);
          expect(row.overBudgetDays).toBe(0);
          if (attendance === 'daily') daily = row;
          if (attendance.startsWith('gap')) recovered(row, daily!);
          if (attendance === 'erratic' && ERRATIC_PINNED.has(`${level} ${retention}`)) erraticPinned.push(row);
          else if (attendance === 'erratic') expect(row.lateSteadyAvg).toBeLessThanOrEqual(ERRATIC_LATE[level]![retention]);
        }
      }
    });
  }

  // E42d boundary: the seeds where the original assertion failed (15 juz forgetting, three weeks away, below the needed
  // minutes) are held to the replacement contract; the same seeds at mixed ratings (within the needed minutes) keep the
  // original one; the classification is seen to take both branches. Seed 856 (validation-801, spent): a week away, the
  // original assertion holds where the withdrawn day-89 comparison failed (the gap's excess 12 on return, 17 on day 89).
  it('E42d: recovery after a gap on both sides of the needed minutes (seeds 2, 3, 8; 856)', () => {
    for (const seed of [2, 3, 8]) {
      for (const retention of ['forgets', 'mixed'] as Retention[]) {
        const daily = run('15juz', 30, retention, 'daily', 90, seed);
        const gap = run('15juz', 30, retention, 'gap21', 90, seed);
        const feasible = Math.max(daily.neededStart, daily.neededEnd) <= 30;
        expect([seed, retention, feasible]).toEqual([seed, retention, retention === 'mixed']);
        recovered(gap, daily);
      }
    }
    const daily = run('15juz', 30, 'forgets', 'daily', 90, 856);
    const week = run('15juz', 30, 'forgets', 'gap7', 90, 856);
    expect(recoveryOf(week, daily)).toMatchObject({ feasible: false, holds: true });
  });

  // Reads the rows measured above (tests run in order).
  test.failing('E39: erratic attendance, 5 juz forgetting and 15 juz solid or mixed, within their late bounds against the deadline', () => {
    expect(erraticPinned).toHaveLength(ERRATIC_PINNED.size);
    for (const row of erraticPinned) {
      const name = `${row.level} ${row.retention}`;
      expect([name, row.lateSteadyAvg <= ERRATIC_LATE[row.level]![row.retention]]).toEqual([name, true]);
    }
  });

  // Short horizon: what a new reciter sees in the first month.
  it('first 30 days, each level at 20 min', () => {
    for (const level of LEVELS) {
      const row = run(level, 20, 'mixed', 'daily', 30);
      rows.push(row);
      expect(row.overBudgetDays).toBe(0);
    }
  });
});
