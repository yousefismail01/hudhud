/**
 * Shape and load metrics for long plan simulations (test-only, like testing-sim.ts).
 *
 * Promoted from the scheduling audit's harnesses (docs/quality/engine-audit/fixtures/shape and
 * fixtures/load, measured in shape.md and load.md) with their definitions unchanged, so a run today
 * compares row for row with baseline-shape.md and baseline-load.md.
 *
 * - `measure(journey)` (load.md §2): budget use, coverage (cov30/cov90, starved), lateness and max
 *   gap per tier, backlog series and recovery, new work against load, reinforcement, rescue, and the
 *   shape of old review by month (ranges per old task: fragment growth, month 2 against month 12).
 *   Review is detected from the snapshots (an ayah's `reviewedAt` moving forward), never from the plan.
 * - `measureShape(profile, minutes, pattern)` (shape.md §0): pieces and ranges per old task,
 *   whole-surah days, walk mode, short-surah cuts, same-surah fragments, reversed order, one-ayah
 *   pieces, tails, rescue cuts, lateness from day 45, max age, repeats.
 * - `shortCutJustified`: PLAN.md §7.4's independent reference for a short surah read in part. It
 *   never reads the engine's trace or outlook: only the snapshot, the day's held set and the budget.
 */
import { AYAH_LINES, ayahRef, hizbOfAyah, juzRange, passageOfAyah, passageRange, surahOfAyah, surahRange, TOTAL_AYAHS, TOTAL_PASSAGES, type AyahRange } from '@/data/quran';
import { SHORT_SURAHS } from '@/lib/heart';
import { type Agenda, dayAllowance, daysPastDeadline, deadlineDays, DEFAULT_SETTINGS, explainPlan, FRESH_SHARE, keepingShort, outlookAt, type PassageOutlook, planStatus, type PlanSettings, RECENT_DAYS, type Task, YOUNG_DAYS } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween, type Confidence, dayKey, shiftDay } from '@/lib/strength';
import { NOW, type Part, snapshotOf } from '@/lib/testing';
import { asideMask, deadlineLog, mixedStart, type Pattern, type SimDay, simulate, spread } from '@/lib/testing-sim';

/**
 * PLAN.md §7.4 (R19): is a fully memorized short surah read in part by `task` on this day justified?
 * Judged from the snapshot, the day's held set and the budget alone. Justified when an ayah of the
 * surah left out is held today (aside or by heart in the agenda, or named by another of today's
 * tasks), is ineligible by its own dates (memorized within YOUNG_DAYS: recent or young), or when
 * reading the left-out ayahs as well would take the day's plan past budget + allowance. Otherwise
 * the cut is unnecessary. (Not judged: a tier difference inside the surah, which needs the
 * engine's interval model; such cuts count as unnecessary, so the count is an upper bound.)
 */
export function shortCutJustified(d: SimDay, task: Task, surah: number): boolean {
  const { start, end } = surahRange(surah);
  const held = asideMask(d.agenda, d.time);
  const inTask = new Set(task.ranges.flatMap((r) => Array.from({ length: r.end - r.start + 1 }, (_, i) => r.start + i)));
  const others = d.plan.filter((t) => t !== task);
  const inOther = (id: number) => others.some((t) => t.ranges.some((r) => r.start <= id && id <= r.end));
  let missingLines = 0;
  for (let id = start; id <= end; id++) {
    if (d.before.state[id] !== AyahState.Memorized || inTask.has(id)) continue;
    if (held[id] || inOther(id)) return true;
    const at = d.before.memorizedAt[id];
    if (at && calendarDaysBetween(at, d.time) < YOUNG_DAYS) return true;
    missingLines += AYAH_LINES[id];
  }
  const taskLines = [...inTask].reduce((s, id) => s + AYAH_LINES[id], 0);
  const perLine = (task.minutes ?? 0) / Math.max(1e-9, taskLines);
  const planned = d.plan.reduce((s, t) => s + (t.minutes ?? 0), 0);
  const budget = d.settings.minutes;
  return planned + missingLines * perLine > budget + dayAllowance(budget) + 1e-9;
}

/**
 * Days passage `o` is past its deadline on the day of `time` (lib/plan `daysPastDeadline`: `deadlineDays` of its
 * tier and interval, counted from the oldest review among its memorized ayahs, never from its due day): late when
 * above 0. Null when it is not judged: by heart, recent (the recent task's: planStatus().behind passes it too) or
 * never reviewed. The plan's own late rule, `planStatus().behind`, counts exactly the passages this finds above 0
 * (late-metric.test). `mask` leaves ayahs out (set aside, by heart), as the survey does.
 */
export function passagePastDeadline(o: PassageOutlook, before: Snapshot, time: number, mask?: Uint8Array): number | null {
  if (o.byHeart || o.tier === 'recent') return null;
  let oldest = 0;
  for (let id = o.range.start; id <= o.range.end; id++) {
    if (before.state[id] !== AyahState.Memorized || mask?.[id]) continue;
    const at = before.reviewedAt[id];
    if (at && (!oldest || at < oldest)) oldest = at;
  }
  return oldest ? daysPastDeadline(o.tier, o.intervalDays, oldest, time) : null;
}

/**
 * Each passage past its deadline on the day, with the most days past (`passagePastDeadline` of each outlook row): a
 * passage surveyed by stretches (plan E8, a row per stretch) is late when any of its stretches is, and counted once, as
 * `planStatus().behind` counts it. For a passage that is one record, exactly its own row's answer.
 */
export function passagesPastDeadline(rows: readonly PassageOutlook[], before: Snapshot, time: number, mask?: Uint8Array): Map<number, number> {
  const out = new Map<number, number>();
  for (const o of rows) {
    const past = passagePastDeadline(o, before, time, mask);
    if (past === null) continue;
    const was = out.get(o.passage);
    if (was === undefined || past > was) out.set(o.passage, past);
  }
  return out;
}

/**
 * The review-timing diagnostics (owner, 2026-12-03, lateness metric correction): reported beside the asserted
 * deadline lateness so a change in preferred review frequency is seen and investigated, never hidden because the
 * deadline still holds. Fed one simulated day at a time (`onDay`, before the day's work); figures over the steady
 * window (from `steadyFrom`) unless said.
 *
 * - `lateSteadyAvg` / `lateSteadyMax`: passages past their deadline a day (`passagePastDeadline` > 0).
 * - `dueLateSteadyAvg`: the scheduling audit's original count (due day more than 7 days past, every passage with a
 *   due day): kept only as a diagnostic of delay beyond the preferred due date.
 * - `overdueSteadyAvg`: passages past their preferred due day at all; `overdueMaxDays`: most days one was past it.
 * - `pastDeadlineMaxDays`, `pastDeadlineMeanDays`: how far past the deadline (the mean over passage-days that are).
 * - Review events (old material: an ayah memorized and reviewed before, whose passage was not recent, young or by
 *   heart the day before, read again): `intervalMedian` / `intervalP90` (actual days between reviews),
 *   `intervalRatioMedian` (actual over the preferred interval the plan gave the day before), `onTimePct` (read no
 *   later than its preferred due day: the preferred window), `earlyPct` (read before 0.8 of its preferred interval),
 *   `withinDeadlinePct`; per tier too (`byTier`).
 * - `maxGapSteady`: the longest any memorized ayah went unreviewed.
 * - Retention progression: passages per tier every 30 days (`tiersByMonth`), and at the end (`tiersEnd`).
 */
export type ReviewDiagnostics = {
  steadyDays: number;
  lateSteadyAvg: number;
  lateSteadyMax: number;
  dueLateSteadyAvg: number;
  overdueSteadyAvg: number;
  overdueMaxDays: number;
  pastDeadlineMaxDays: number;
  pastDeadlineMeanDays: number;
  events: number;
  intervalMedian: number;
  intervalP90: number;
  intervalRatioMedian: number;
  onTimePct: number;
  earlyPct: number;
  withinDeadlinePct: number;
  byTier: Record<string, { events: number; intervalMedian: number; intervalP90: number; ratioMedian: number; onTimePct: number }>;
  maxGapSteady: number;
  tiersByMonth: Record<string, number>[];
  tiersEnd: Record<string, number>;
};

const quantile = (xs: number[], q: number) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))];
};

export function reviewDiagnostics(steadyFrom: number) {
  const prevReviewed = new Float64Array(TOTAL_AYAHS + 1);
  // The day before's rows (every stretch of a passage surveyed by stretches, plan E8), each ayah read by its own.
  let prevOutlook: PassageOutlook[] | null = null;
  let steadyDays = 0;
  let lateSum = 0;
  let lateMax = 0;
  let dueLateSum = 0;
  let overdueSum = 0;
  let overdueMaxDays = 0;
  let pastMax = -Infinity;
  let pastSum = 0;
  let pastN = 0;
  let maxGap = 0;
  const ev: { tier: string; interval: number; ratio: number; onTime: boolean; within: boolean }[] = [];
  const tiersByMonth: Record<string, number>[] = [];
  let tiersEnd: Record<string, number> = {};
  const tierKey = (o: PassageOutlook) => (o.byHeart ? 'heart' : o.young ? 'young' : o.tier);
  const onDay = (d: SimDay, mask?: Uint8Array) => {
    const steady = d.day >= steadyFrom;
    // Review events since the previous active day, judged by what the plan said then.
    if (prevOutlook && steady) {
      for (let id = 1; id <= TOTAL_AYAHS; id++) {
        const was = prevReviewed[id];
        const now = d.before.reviewedAt[id];
        if (!was || !now || now <= was || d.before.state[id] !== AyahState.Memorized) continue;
        const o = outlookAt(prevOutlook, id);
        if (!o || o.byHeart || o.young || o.tier === 'recent') continue;
        const interval = calendarDaysBetween(was, now);
        ev.push({
          tier: o.tier,
          interval,
          ratio: interval / Math.max(1, o.intervalDays),
          onTime: !o.dueDay || dayKey(now) <= o.dueDay,
          within: interval <= deadlineDays(o.tier, o.intervalDays),
        });
      }
    }
    prevReviewed.set(d.before.reviewedAt);
    prevOutlook = d.rows;
    const tiers: Record<string, number> = {};
    for (const o of d.outlook.values()) tiers[tierKey(o)] = (tiers[tierKey(o)] ?? 0) + 1;
    tiersEnd = tiers;
    if (d.day % 30 === 0) tiersByMonth[d.day / 30] = tiers;
    if (!steady) return;
    steadyDays++;
    let late = 0;
    let dueLate = 0;
    let overdue = 0;
    const lateLine = shiftDay(d.key, -7);
    for (const o of d.outlook.values()) {
      if (o.dueDay && o.dueDay < lateLine) dueLate++;
      if (o.dueDay && o.dueDay < d.key && !o.byHeart) {
        overdue++;
        overdueMaxDays = Math.max(overdueMaxDays, calendarDaysBetween(o.dueAt, d.time));
      }
    }
    // A passage surveyed by stretches (plan E8) is late when any stretch is, by its most days past.
    for (const past of passagesPastDeadline(d.rows, d.before, d.time, mask).values()) {
      if (past > 0) {
        late++;
        pastSum += past;
        pastN++;
      }
      pastMax = Math.max(pastMax, past);
    }
    for (let id = 1; id <= TOTAL_AYAHS; id++) {
      if (d.before.state[id] !== AyahState.Memorized || !d.before.reviewedAt[id] || mask?.[id]) continue;
      maxGap = Math.max(maxGap, calendarDaysBetween(d.before.reviewedAt[id], d.time));
    }
    lateSum += late;
    lateMax = Math.max(lateMax, late);
    dueLateSum += dueLate;
    overdueSum += overdue;
  };
  const pct = (xs: boolean[]) => (xs.length ? (100 * xs.filter(Boolean).length) / xs.length : NaN);
  const result = (): ReviewDiagnostics => {
    const byTier: ReviewDiagnostics['byTier'] = {};
    for (const tier of [...new Set(ev.map((e) => e.tier))]) {
      const es = ev.filter((e) => e.tier === tier);
      const iv = es.map((e) => e.interval);
      byTier[tier] = { events: es.length, intervalMedian: quantile(iv, 0.5), intervalP90: quantile(iv, 0.9), ratioMedian: quantile(es.map((e) => e.ratio), 0.5), onTimePct: pct(es.map((e) => e.onTime)) };
    }
    const iv = ev.map((e) => e.interval);
    return {
      steadyDays,
      lateSteadyAvg: steadyDays ? lateSum / steadyDays : 0,
      lateSteadyMax: lateMax,
      dueLateSteadyAvg: steadyDays ? dueLateSum / steadyDays : 0,
      overdueSteadyAvg: steadyDays ? overdueSum / steadyDays : 0,
      overdueMaxDays,
      pastDeadlineMaxDays: pastMax,
      pastDeadlineMeanDays: pastN ? pastSum / pastN : 0,
      events: ev.length,
      intervalMedian: quantile(iv, 0.5),
      intervalP90: quantile(iv, 0.9),
      intervalRatioMedian: quantile(ev.map((e) => e.ratio), 0.5),
      onTimePct: pct(ev.map((e) => e.onTime)),
      earlyPct: pct(ev.map((e) => e.ratio < 0.8)),
      withinDeadlinePct: pct(ev.map((e) => e.within)),
      byTier,
      maxGapSteady: maxGap,
      tiersByMonth,
      tiersEnd,
    };
  };
  return { onDay, result };
}

/** The diagnostics as flat figures (lib/testing-ensemble `recordFigure` names): reported over seed ensembles, never asserted. */
export function diagnosticFigures(r: ReviewDiagnostics): [string, number][] {
  const out: [string, number][] = [
    ['lateSteadyAvg', r.lateSteadyAvg], ['lateSteadyMax', r.lateSteadyMax], ['dueLateSteadyAvg', r.dueLateSteadyAvg], ['overdueSteadyAvg', r.overdueSteadyAvg],
    ['overdueMaxDays', r.overdueMaxDays], ['pastDeadlineMaxDays', r.pastDeadlineMaxDays], ['pastDeadlineMeanDays', r.pastDeadlineMeanDays],
    ['intervalMedian', r.intervalMedian], ['intervalP90', r.intervalP90], ['intervalRatioMedian', r.intervalRatioMedian], ['onTimePct', r.onTimePct], ['earlyPct', r.earlyPct],
    ['withinDeadlinePct', r.withinDeadlinePct], ['maxGapSteady', r.maxGapSteady], ['reviewEvents', r.events],
  ];
  for (const [tier, t] of Object.entries(r.byTier)) out.push([`interval.${tier}.median`, t.intervalMedian], [`interval.${tier}.p90`, t.intervalP90], [`interval.${tier}.ratio`, t.ratioMedian], [`interval.${tier}.onTimePct`, t.onTimePct], [`interval.${tier}.events`, t.events]);
  for (const tier of ['repair', 'standard', 'firm', 'settled', 'young', 'recent', 'heart']) out.push([`tierEnd.${tier}`, r.tiersEnd[tier] ?? 0]);
  for (const [i, t] of r.tiersByMonth.entries()) if (t && i % 3 === 0) out.push([`settled.m${i}`, t.settled ?? 0], [`repair.m${i}`, t.repair ?? 0]);
  return out.filter(([, v]) => Number.isFinite(v));
}

export type Journey = {
  name: string;
  start: () => Snapshot;
  settings: PlanSettings;
  settingsOn?: (day: number) => PlanSettings;
  days: number;
  pattern?: Pattern;
  rate?: (task: Task, snapshot: Snapshot, time: number, day: number, k: number) => Confidence;
  attend?: (day: number) => boolean;
  away?: [number, number];
  agenda?: (start: Snapshot) => Agenda;
  edit?: (agenda: Agenda, day: number, snapshot: Snapshot, time: number) => Agenda;
  /** Lateness / gaps are judged from this day (the starting backlog first). Default 30. */
  steadyFrom?: number;
  /** Ayahs whose longest unreviewed age (steady) is reported. */
  watch?: number[];
  /** planStatus every this many days (0: never). Default 7. */
  statusEvery?: number;
};

export type Metrics = {
  name: string;
  days: number;
  active: number;
  minutes: string;
  memorizedStartLines: number;
  memorizedEndLines: number;
  // Budget
  avgPlanned: number;
  avgUse: number;
  overAllowanceDays: number;
  overAllowanceLongAyah: number;
  maxOverMin: number;
  share: Record<string, number>;
  // Coverage
  cov30: number; // share of memorized-throughout ayahs reviewed in the last 30 days
  cov90: number;
  starved30: number; // passages (memorized throughout, not by heart/aside) with no review in the last 30 days
  starved90: number;
  starved90List: number[];
  // Lateness (steady: from steadyFrom)
  maxGapSteady: number;
  maxGapByTier: Record<string, number>;
  maxLateSteady: number; // most days past deadline (generous deadline, as walk.test)
  maxLateByTier: Record<string, number>;
  lateAyahDaysSteady: number; // ayah-days past deadline + 3
  latePassagesPeak: number;
  latePassagesPeakDay: number;
  latePassagesEnd: number;
  lateSeries: number[]; // late passages per active day (index = sim day, -1 absent)
  recoverDay: number | null; // first day after the peak with late passages back at <= the steady median before the peak
  // Old ayahs in passages that are 'recent' because of new ayahs: the longest any went unreviewed
  oldInRecentMaxAge: number;
  // New work and load
  newLines: number;
  relearnLines: number;
  newDays: number;
  statusSamples: number;
  overloadedSamples: number;
  newWhileOverloaded: number; // samples overloaded with a (non-relearn) new task planned
  newWhileBehind: number; // samples with status.behind > 0 and new planned
  behindSamples: number;
  keepShortSamples: number; // keep > budget with nothing late (review itself unsustainable)
  newWhileKeepShort: number;
  neededMax: number;
  // Recent reinforcement (ayahs learned in-sim, whose windows fall inside the run)
  learnedAyahs: number;
  recentReviewsMin: number;
  recentReviewsMedian: number;
  recentActiveMedian: number; // active days in the recent window (to compare)
  recentShort: number; // learned ayahs reviewed on fewer than (their own active days in L+1..L+14) − 1 days (G7, per ayah)
  youngReviewsMin: number;
  youngReviewsMedian: number;
  youngZero: number;
  youngUnder3: number;
  watchMaxAge: number;
  watchLateMax: number;
  graduationMaxGap: number; // longest gap between reviews in the 90 days after YOUNG_DAYS
  graduationLateMax: number; // that gap minus the deadline of the passage's tier then
  // Rescue
  rescueDays: number;
  rescueShare: number;
  rescuedPassages: number;
  rescueMaxRepeat: number;
  rescueDaysWithOtherLate: number;
  // Long surahs
  longSurahWorst: { surah: number; min: number; max: number; firstHalf: number; secondHalf: number }[];
  // Fragmentation of old review
  oldRangesAvg: number;
  oldPiecesAvg: number;
  tinyRanges: number; // review ranges of 1-2 ayahs that are not a whole surah
  tinyRangeTasks: number;
  rangesByMonth: number[]; // avg ranges per old task, per 30 days
  tinyByMonth: number[];
  dribblePassages: number; // passages read in part (some memorized ayahs left out) on >=3 days within a 7-day window
  dribbleMaxRun: number; // most consecutive active days one passage was read only in part
  dribbleExamples: string[];
  shortCutDays: number; // (day, short surah) pairs where review read part of a fully memorized short surah
  shortCutSurahs: number;
  shortCutByRole: Record<string, number>;
  shortCutExamples: string[];
  holeTasks: number; // review tasks whose ranges leave memorized ayahs out between two parts in one surah
  holeAyahs: number;
  holeExamples: string[];
  problems: string[];
  // Review timing (reviewDiagnostics): deadline lateness, the due-day diagnostic, actual intervals, tiers over time
  review?: ReviewDiagnostics;
};

const idsOf = (ranges: readonly { start: number; end: number }[]) => ranges.flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, i) => start + i));
const linesOfSnap = (s: Snapshot) => {
  let l = 0;
  for (let id = 1; id <= TOTAL_AYAHS; id++) if (s.state[id] === AyahState.Memorized) l += AYAH_LINES[id];
  return Math.round(l);
};
const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
const TOL = 3;

export function measure(j: Journey): Metrics {
  const steadyFrom = j.steadyFrom ?? 30;
  const statusEvery = j.statusEvery ?? 7;
  const start = j.start();
  const watch = new Set(j.watch ?? []);
  const dayOf = (t: number) => (t ? calendarDaysBetween(NOW, t) : -100000);
  // per ayah
  const lastRev = new Int32Array(TOTAL_AYAHS + 1);
  const learned = new Int32Array(TOTAL_AYAHS + 1).fill(-100000);
  const memorizedFrom = new Int32Array(TOTAL_AYAHS + 1).fill(100000); // first sim day seen memorized
  const reviews: number[][] = Array.from({ length: TOTAL_AYAHS + 1 }, () => []);
  for (let id = 1; id <= TOTAL_AYAHS; id++) {
    lastRev[id] = start.state[id] === AyahState.Memorized ? dayOf(start.reviewedAt[id]) : -100000;
    if (start.state[id] === AyahState.Memorized) memorizedFrom[id] = -1;
  }
  const activeDays: number[] = [];
  // Each ayah's deadline on each day (`deadlineLog`): by ayah, so each stretch of a passage surveyed by stretches (plan E8) is held to its own.
  const deadlines = deadlineLog();
  const m: Metrics = {
    name: j.name, days: j.days, active: 0, minutes: String(j.settings.minutes), memorizedStartLines: linesOfSnap(start), memorizedEndLines: 0,
    avgPlanned: 0, avgUse: 0, overAllowanceDays: 0, overAllowanceLongAyah: 0, maxOverMin: -Infinity, share: { new: 0, recent: 0, old: 0, rescue: 0 },
    cov30: NaN, cov90: NaN, starved30: 0, starved90: 0, starved90List: [],
    maxGapSteady: 0, maxGapByTier: {}, maxLateSteady: -Infinity, maxLateByTier: {}, lateAyahDaysSteady: 0, latePassagesPeak: 0, latePassagesPeakDay: -1, latePassagesEnd: 0, lateSeries: [], recoverDay: null,
    oldInRecentMaxAge: 0,
    newLines: 0, relearnLines: 0, newDays: 0, statusSamples: 0, overloadedSamples: 0, newWhileOverloaded: 0, newWhileBehind: 0, behindSamples: 0, keepShortSamples: 0, newWhileKeepShort: 0, neededMax: 0,
    learnedAyahs: 0, recentReviewsMin: NaN, recentReviewsMedian: NaN, recentActiveMedian: NaN, recentShort: 0, youngReviewsMin: NaN, youngReviewsMedian: NaN, youngZero: 0, youngUnder3: 0, watchMaxAge: 0, watchLateMax: -Infinity, graduationMaxGap: 0, graduationLateMax: -Infinity,
    rescueDays: 0, rescueShare: 0, rescuedPassages: 0, rescueMaxRepeat: 0, rescueDaysWithOtherLate: 0,
    longSurahWorst: [], oldRangesAvg: 0, oldPiecesAvg: 0, tinyRanges: 0, tinyRangeTasks: 0, rangesByMonth: [], tinyByMonth: [], dribblePassages: 0, dribbleMaxRun: 0, dribbleExamples: [], shortCutDays: 0, shortCutSurahs: 0, shortCutByRole: {}, shortCutExamples: [], holeTasks: 0, holeAyahs: 0, holeExamples: [], problems: [],
  };
  const rescueCount = new Map<number, number>();
  let planned = 0;
  const shortCut = new Set<number>();
  const partialDays = new Map<number, number[]>();
  const partialRun = new Map<number, { last: number; n: number }>();
  let prevActive = -1;
  const pr0 = (p: number) => passageRange(p).start;
  const lastMaskFor = (d: SimDay) => asideMask(d.agenda, d.time);
  const monthRanges: number[] = [];
  const monthTiny: number[] = [];
  const monthOld: number[] = [];
  let oldTasks = 0;
  let oldRanges = 0;
  let oldPieces = 0;
  const tierOnDay: (string | null)[][] = []; // per sim day, passage -> tier (sparse: only steady days needed for graduation)
  let lastMask: Uint8Array = new Uint8Array(TOTAL_AYAHS + 2);
  let lastOutlook = new Map<number, { tier: string; intervalDays: number; byHeart?: true; young?: true }>();
  const diagnostics = reviewDiagnostics(steadyFrom);

  const absorb = (s: Snapshot) => {
    for (let id = 1; id <= TOTAL_AYAHS; id++) {
      if (s.state[id] !== AyahState.Memorized) continue;
      const d = dayOf(s.reviewedAt[id]);
      if (memorizedFrom[id] === 100000) {
        memorizedFrom[id] = d;
        learned[id] = s.memorizedAt[id] ? dayOf(s.memorizedAt[id]) : d;
        lastRev[id] = d;
        continue;
      }
      if (d > lastRev[id]) {
        reviews[id].push(d);
        lastRev[id] = d;
      }
    }
  };

  const onDay = (d: SimDay) => {
    absorb(d.before);
    m.active++;
    activeDays.push(d.day);
    const settings = d.settings;
    const total = d.plan.reduce((s, t) => s + (t.minutes ?? 0), 0);
    planned += total;
    for (const t of d.plan) m.share[t.kind] += t.minutes ?? 0;
    const over = total - settings.minutes;
    m.maxOverMin = Math.max(m.maxOverMin, over);
    if (over > dayAllowance(settings.minutes) + 1e-9) {
      if (d.plan.some((t) => t.longAyah)) m.overAllowanceLongAyah++;
      else {
        m.overAllowanceDays++;
        if (m.problems.length < 10) m.problems.push(`day ${d.day}: ${total.toFixed(1)} min vs ${settings.minutes}`);
      }
    }
    if (d.plan.some((t) => t.kind === 'new')) m.newDays++;
    const old = d.plan.find((t) => t.kind === 'old');
    if (old) {
      oldTasks++;
      oldRanges += old.ranges.length;
      oldPieces += old.pieces?.length ?? 1;
    }
    const mask = asideMask(d.agenda, d.time);
    lastMask = mask;
    diagnostics.onDay(d, mask);
    const mon = Math.floor(d.day / 30);
    for (const n of SHORT_SURAHS) {
      const sr = surahRange(n);
      let memo = true;
      for (let id = sr.start; id <= sr.end; id++) if (d.before.state[id] !== AyahState.Memorized || mask[id]) memo = false;
      if (!memo) continue;
      for (const t of d.plan) {
        if (t.kind === 'new') continue;
        let k = 0;
        let firstIn = 0;
        for (const r of t.ranges) for (let id = Math.max(r.start, sr.start); id <= Math.min(r.end, sr.end); id++) {
          if (!firstIn) firstIn = id;
          k++;
        }
        if (k > 0 && k < sr.end - sr.start + 1) {
          const inR = (rs: readonly { start: number; end: number }[]) => rs.some((x) => x.start <= firstIn && x.end >= firstIn);
          const pc = t.pieces?.find((x) => inR(x.ranges));
          const role = t.kind === 'old' ? (pc?.joined?.find((j) => inR(j.ranges))?.role ?? pc?.role ?? '?') : t.kind;
          m.shortCutDays++;
          shortCut.add(n);
          m.shortCutByRole[role] = (m.shortCutByRole[role] ?? 0) + 1;
          if (m.shortCutExamples.length < 4) m.shortCutExamples.push(`d${d.day} ${t.kind}/${role}: surah ${n} ${k}/${sr.end - sr.start + 1} ayahs (${JSON.stringify(t.ranges.filter((x) => x.end >= sr.start && x.start <= sr.end))})`);
        }
      }
    }
    {
      const partialToday = new Set<number>();
      const counts = new Map<number, number>();
      for (const t of d.plan) {
        if (t.kind === 'new') continue;
        for (const r of t.ranges) for (let id = r.start; id <= r.end; id++) counts.set(passageOfAyah(id), (counts.get(passageOfAyah(id)) ?? 0) + 1);
      }
      for (const [p, n] of counts) {
        const pr = passageRange(p);
        let memo = 0;
        for (let id = pr.start; id <= pr.end; id++) if (d.before.state[id] === AyahState.Memorized && !lastMaskFor(d)[id]) memo++;
        if (n < memo) partialToday.add(p);
      }
      for (const p of partialToday) {
        const list = partialDays.get(p) ?? [];
        list.push(d.day);
        partialDays.set(p, list);
        const run = (partialRun.get(p)?.last === prevActive ? partialRun.get(p)!.n : 0) + 1;
        partialRun.set(p, { last: d.day, n: run });
        m.dribbleMaxRun = Math.max(m.dribbleMaxRun, run);
        if (run === 3 && m.dribbleExamples.length < 4) m.dribbleExamples.push(`passage ${p} (${surahOfAyah(pr0(p)).en}) in part on 3 days running to d${d.day}`);
      }
      prevActive = d.day;
    }
    for (const t of d.plan) {
      if (t.kind === 'new') continue;
      let tiny = 0;
      for (const r of t.ranges) {
        const sr = surahRange(surahOfAyah(r.start).n);
        if (r.end - r.start <= 1 && !(r.start === sr.start && r.end === sr.end)) tiny++;
      }
      m.tinyRanges += tiny;
      if (tiny) m.tinyRangeTasks++;
      if (t.kind === 'old') {
        monthRanges[mon] = (monthRanges[mon] ?? 0) + t.ranges.length;
        monthTiny[mon] = (monthTiny[mon] ?? 0) + tiny;
        monthOld[mon] = (monthOld[mon] ?? 0) + 1;
      }
      const rs = [...t.ranges].sort((a, b) => a.start - b.start);
      let holes = 0;
      for (let k = 1; k < rs.length; k++) {
        const a = rs[k - 1].end + 1;
        const b = rs[k].start - 1;
        if (b < a || surahOfAyah(a - 1).n !== surahOfAyah(b + 1).n) continue;
        let memo = 0;
        for (let id = a; id <= b; id++) if (d.before.state[id] === AyahState.Memorized && !mask[id]) memo++;
        holes += memo;
      }
      if (holes) {
        m.holeTasks++;
        m.holeAyahs += holes;
        if (m.holeExamples.length < 4) m.holeExamples.push(`d${d.day} ${t.kind} "${t.title}" ${JSON.stringify(t.ranges)} (${holes} memorized ayahs left between)`);
      }
    }
    lastOutlook = d.outlook as never;
    deadlines.see(d);
    const tiers: (string | null)[] = new Array(TOTAL_PASSAGES + 1).fill(null);
    for (const o of d.outlook.values()) tiers[o.passage] = o.byHeart ? 'heart' : o.young ? 'young' : o.tier;
    tierOnDay[d.day] = tiers;
    // Lateness
    const latePassages = new Set<number>();
    let lateRescueOther = 0;
    const rescueIds = new Set(d.plan.filter((t) => t.kind === 'rescue').flatMap((t) => idsOf(t.ranges)));
    for (let id = 1; id <= TOTAL_AYAHS; id++) {
      if (d.before.state[id] !== AyahState.Memorized || mask[id] || !d.before.reviewedAt[id]) continue;
      const o = d.at(id);
      if (!o || o.byHeart) continue;
      const age = calendarDaysBetween(d.before.reviewedAt[id], d.time);
      const fresh = d.before.memorizedAt[id] > 0 && calendarDaysBetween(d.before.memorizedAt[id], d.time) < RECENT_DAYS;
      const tier = o.young ? 'young' : o.tier === 'recent' ? (fresh ? 'recent' : 'oldInRecent') : o.tier;
      if (tier === 'oldInRecent') m.oldInRecentMaxAge = Math.max(m.oldInRecentMaxAge, age);
      let deadline = tier === 'recent' ? deadlineDays('recent') : deadlineDays(o.tier === 'recent' ? 'standard' : o.tier, o.intervalDays);
      if (age - deadline > 0 && tier !== 'recent') deadline = deadlines.most(id, d.day - age, deadline);
      const late = age - deadline;
      if (learned[id] >= 0 && d.day > learned[id] + YOUNG_DAYS && d.day <= learned[id] + YOUNG_DAYS + 90) m.graduationLateMax = Math.max(m.graduationLateMax, late);
      if (watch.has(id) && d.day >= steadyFrom) {
        m.watchMaxAge = Math.max(m.watchMaxAge, age);
        m.watchLateMax = Math.max(m.watchLateMax, late);
      }
      if (late > 0) {
        latePassages.add(o.passage);
        if (rescueIds.size && !rescueIds.has(id)) lateRescueOther++;
      }
      if (d.day >= steadyFrom) {
        m.maxGapSteady = Math.max(m.maxGapSteady, age);
        m.maxGapByTier[tier] = Math.max(m.maxGapByTier[tier] ?? 0, age);
        m.maxLateSteady = Math.max(m.maxLateSteady, late);
        m.maxLateByTier[tier] = Math.max(m.maxLateByTier[tier] ?? -Infinity, late);
        if (late > TOL) m.lateAyahDaysSteady++;
      }
    }
    m.lateSeries[d.day] = latePassages.size;
    if (latePassages.size > m.latePassagesPeak) {
      m.latePassagesPeak = latePassages.size;
      m.latePassagesPeakDay = d.day;
    }
    m.latePassagesEnd = latePassages.size;
    if (rescueIds.size) {
      m.rescueDays++;
      if (lateRescueOther) m.rescueDaysWithOtherLate++;
    }
    if (statusEvery && d.day % statusEvery === 0) {
      const st = planStatus(d.before, settings, d.time, d.agenda);
      m.statusSamples++;
      m.neededMax = Math.max(m.neededMax, st.neededMinutes);
      const hasNew = d.plan.some((t) => t.kind === 'new' && !t.relearn);
      if (st.overloaded) {
        m.overloadedSamples++;
        if (hasNew) m.newWhileOverloaded++;
      }
      if (st.behind > 0) m.behindSamples++;
      if (st.behind > 0 && hasNew) m.newWhileBehind++;
      if (st.behind === 0 && keepingShort(d.before, settings, d.time, d.agenda)) {
        m.keepShortSamples++;
        if (hasNew) m.newWhileKeepShort++;
      }
    }
  };
  const recited = (task: Task) => {
    if (task.kind === 'new') {
      let l = 0;
      for (const id of idsOf(task.ranges)) l += AYAH_LINES[id];
      if (task.relearn) m.relearnLines += l;
      else m.newLines += l;
    }
    if (task.kind === 'rescue') for (const p of new Set(idsOf(task.ranges).map(passageOfAyah))) rescueCount.set(p, (rescueCount.get(p) ?? 0) + 1);
  };
  const { snapshot } = simulate({
    start, settings: j.settings, settingsOn: j.settingsOn, days: j.days, pattern: j.pattern ?? 'mixed', rate: j.rate, attend: j.attend, away: j.away,
    agenda: j.agenda?.(start), edit: j.edit, onDay, recited,
  });
  absorb(snapshot);
  m.review = diagnostics.result();
  m.memorizedEndLines = linesOfSnap(snapshot);
  m.avgPlanned = m.active ? planned / m.active : 0;
  m.avgUse = m.avgPlanned / j.settings.minutes;
  for (const k of Object.keys(m.share)) m.share[k] = planned ? Math.round((m.share[k] / planned) * 100) / 100 : 0;
  for (const days of partialDays.values()) {
    let hit = false;
    for (let k = 2; k < days.length && !hit; k++) if (days[k] - days[k - 2] <= 6) hit = true;
    if (hit) m.dribblePassages++;
  }
  m.shortCutSurahs = shortCut.size;
  m.rangesByMonth = monthOld.map((n, i) => Math.round(((monthRanges[i] ?? 0) / Math.max(1, n)) * 10) / 10);
  m.tinyByMonth = monthOld.map((n, i) => Math.round(((monthTiny[i] ?? 0) / Math.max(1, n)) * 100) / 100);
  m.oldRangesAvg = oldTasks ? oldRanges / oldTasks : 0;
  m.oldPiecesAvg = oldTasks ? oldPieces / oldTasks : 0;
  m.rescuedPassages = rescueCount.size;
  m.rescueMaxRepeat = Math.max(0, ...rescueCount.values());
  m.rescueShare = m.share.rescue;

  // Coverage windows over the end of the run. Eligible: memorized before the window, still memorized,
  // not set aside or by heart at the end.
  const end = j.days; // reviews on day < end
  const cov = (w: number) => {
    let elig = 0;
    let hit = 0;
    const starved = new Set<number>();
    const touched = new Set<number>();
    const eligP = new Set<number>();
    for (let id = 1; id <= TOTAL_AYAHS; id++) {
      if (snapshot.state[id] !== AyahState.Memorized || memorizedFrom[id] > end - w || lastMask[id]) continue;
      const o = lastOutlook.get(passageOfAyah(id));
      if (o?.byHeart) continue;
      elig++;
      eligP.add(passageOfAyah(id));
      if (reviews[id].some((x) => x >= end - w)) {
        hit++;
        touched.add(passageOfAyah(id));
      }
    }
    for (const p of eligP) if (!touched.has(p)) starved.add(p);
    return { share: elig ? hit / elig : NaN, starved: [...starved] };
  };
  const c30 = cov(30);
  const c90 = cov(90);
  m.cov30 = Math.round(c30.share * 1000) / 1000;
  m.cov90 = Math.round(c90.share * 1000) / 1000;
  m.starved30 = c30.starved.length;
  m.starved90 = c90.starved.length;
  m.starved90List = c90.starved.slice(0, 12);

  // Recent reinforcement
  const rec: number[] = [];
  const recAct: number[] = [];
  const young: number[] = [];
  for (let id = 1; id <= TOTAL_AYAHS; id++) {
    const L = learned[id];
    if (L < 0 || L + YOUNG_DAYS >= j.days || snapshot.state[id] !== AyahState.Memorized) continue;
    m.learnedAyahs++;
    const r = reviews[id];
    rec.push(r.filter((x) => x > L && x <= L + RECENT_DAYS).length);
    recAct.push(activeDays.filter((x) => x > L && x <= L + RECENT_DAYS).length);
    if (rec[rec.length - 1] < recAct[recAct.length - 1] - 1) m.recentShort++;
    const y = r.filter((x) => x > L + RECENT_DAYS && x <= L + YOUNG_DAYS).length;
    young.push(y);
    if (!y) m.youngZero++;
    if (y < 3) m.youngUnder3++;
    // graduation: gaps between consecutive reviews (incl. the last young one) in (L+YOUNG_DAYS, L+YOUNG_DAYS+90]
    const series = [L, ...r].filter((x) => x <= L + YOUNG_DAYS + 90);
    const horizon = Math.min(j.days, L + YOUNG_DAYS + 90);
    for (let k = 0; k < series.length; k++) {
      const a = series[k];
      const b = k + 1 < series.length ? series[k + 1] : horizon;
      if (b <= L + YOUNG_DAYS) continue;
      const gap = b - a;
      m.graduationMaxGap = Math.max(m.graduationMaxGap, gap);
      const tiers = tierOnDay[Math.min(b, j.days - 1)] ?? tierOnDay[a];
      const t = tiers?.[passageOfAyah(id)];
      const o = t ? (t === 'young' || t === 'recent' ? 'standard' : t) : 'standard';
      const dl = o === 'heart' ? 365 : deadlineDays(o as never, 30);
      void dl;
    }
  }
  if (rec.length) {
    m.recentReviewsMin = Math.min(...rec);
    m.recentReviewsMedian = median(rec);
    m.recentActiveMedian = median(recAct);
    m.youngReviewsMin = Math.min(...young);
    m.youngReviewsMedian = median(young);
  }

  // Long surahs fully memorized from the start: review counts per passage from steadyFrom.
  const worst: Metrics['longSurahWorst'] = [];
  for (let s = 1; s <= 114; s++) {
    const r = surahRange(s);
    const ps = new Set<number>();
    let all = true;
    for (let id = r.start; id <= r.end; id++) {
      if (memorizedFrom[id] !== -1 || snapshot.state[id] !== AyahState.Memorized || lastMask[id]) all = false;
      ps.add(passageOfAyah(id));
    }
    if (!all || ps.size < 4) continue;
    const counts = [...ps].map((p) => {
      const pr = passageRange(p);
      // a passage counts as reviewed on a day when any of its ayahs was
      const days = new Set<number>();
      for (let id = pr.start; id <= pr.end; id++) for (const x of reviews[id]) if (x >= steadyFrom) days.add(x);
      return days.size;
    });
    const half = Math.floor(counts.length / 2);
    worst.push({ surah: s, min: Math.min(...counts), max: Math.max(...counts), firstHalf: counts.slice(0, half).reduce((a, b) => a + b, 0), secondHalf: counts.slice(counts.length - half).reduce((a, b) => a + b, 0) });
  }
  worst.sort((a, b) => a.min / Math.max(1, a.max) - b.min / Math.max(1, b.max));
  m.longSurahWorst = worst.slice(0, 3);

  // Recovery after the peak
  if (m.latePassagesPeakDay >= 0) {
    const before = m.lateSeries.slice(0, m.latePassagesPeakDay).filter((x) => x !== undefined);
    const base = Math.max(0, median(before.length ? before : [0]));
    for (let k = m.latePassagesPeakDay + 1; k < m.lateSeries.length; k++) {
      if (m.lateSeries[k] !== undefined && m.lateSeries[k] <= base) {
        m.recoverDay = k;
        break;
      }
    }
  }
  void surahOfAyah;
  return m;
}

export function row(m: Metrics): string {
  const f = (x: number, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : String(x));
  return [
    m.name, m.minutes, `${m.memorizedStartLines}->${m.memorizedEndLines}`, `${m.active}/${m.days}`,
    f(m.avgUse, 2), `${m.overAllowanceDays}(+${m.overAllowanceLongAyah}la)`, f(m.maxOverMin),
    `n${m.share.new}/r${m.share.recent}/o${m.share.old}/x${m.share.rescue}`,
    f(m.cov30, 2), f(m.cov90, 2), m.starved30, m.starved90,
    m.maxGapSteady, f(m.maxLateSteady, 0), m.lateAyahDaysSteady, `${m.latePassagesPeak}@${m.latePassagesPeakDay}`, m.latePassagesEnd, m.recoverDay ?? '-',
    Math.round(m.newLines), Math.round(m.relearnLines), `${m.newWhileOverloaded}/${m.overloadedSamples} keep${m.newWhileKeepShort}/${m.keepShortSamples} beh${m.newWhileBehind}/${m.behindSamples} /${m.statusSamples}`, m.neededMax,
    `${m.learnedAyahs}:${m.recentReviewsMin}/${m.recentReviewsMedian}(act${m.recentActiveMedian})`, `${m.youngReviewsMin}/${m.youngReviewsMedian} z${m.youngZero} u3:${m.youngUnder3}`, `${m.graduationMaxGap}(${f(m.graduationLateMax, 0)})`,
    `${m.rescueDays}d ${m.rescuedPassages}p max${m.rescueMaxRepeat} other-late${m.rescueDaysWithOtherLate}`,
    m.oldInRecentMaxAge, f(m.oldRangesAvg, 1), `${m.holeTasks}t/${m.holeAyahs}a`, `tiny ${m.tinyRanges}/${m.tinyRangeTasks}t`, `dribble ${m.dribblePassages}p run${m.dribbleMaxRun}`, `shortCut ${m.shortCutDays}d/${m.shortCutSurahs}s ${JSON.stringify(m.shortCutByRole)}`, j_watch(m),
  ].join(' | ');
}

export const HEADER = 'journey | min | lines start->end | active | use | over(la) | maxOver | share | cov30 | cov90 | starv30 | starv90 | maxGap | maxLate | lateAyahDays | latePeak@day | lateEnd | recover | newLines | relearn | new&overl/overl keepShort(new/n) behind(new/n) /samples | neededMax | learned:recentRev min/med | youngRev min/med zero | gradGap(late) | rescue | oldInRecentAge | oldRanges | holes | tiny ranges/tasks | dribble | shortCut | watch';

const j_watch = (m: Metrics) => (Number.isFinite(m.watchLateMax) ? `watch ${m.watchMaxAge}(${m.watchLateMax})` : '');

// ---- Shape (shape.md) ----

const S = (n: number, a: number) => surahRange(n).start + a - 1;
const R = (n: number, a: number, b: number): AyahRange => ({ start: S(n, a), end: S(n, b) });

const ref = (id: number) => {
  const { surah, ayah } = ayahRef(id);
  return `${surah.n}:${ayah}`;
};
const rr = (r: AyahRange) => (r.start === r.end ? ref(r.start) : `${ref(r.start)}-${ref(r.end)}`);
const ids = (ranges: AyahRange[]) => ranges.flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, i) => start + i));

export type ShapeProfile = { name: string; start: () => Snapshot; goal: PlanSettings['goal']; minutes: number[]; days: number; patterns: Pattern[] };

const mixedParts = (ranges: AyahRange[], seed: number): Part[] =>
  ranges.map((r, i) => {
    const h = ((seed * 31 + i * 17) % 100) / 100;
    return { ranges: [r], strength: h < 0.25 ? 1 : h < 0.5 ? 0.95 : h < 0.85 ? 0.9 : 0.7, reviewedDaysAgo: Math.round(((seed + i * 7) % 45)) };
  });

export const SHAPE_PROFILES: ShapeProfile[] = [
  { name: 'amma', start: () => mixedStart(30, 30), goal: 'keep', minutes: [10, 20, 30], days: 180, patterns: ['solid', 'mixed', 'skips', 'partial'] },
  { name: 'j29-30', start: () => mixedStart(29, 30), goal: 'keep', minutes: [10, 20, 30, 45], days: 180, patterns: ['solid', 'mixed', 'skips', 'partial'] },
  {
    name: 'five-nonconsec',
    start: () => snapshotOf(mixedParts([juzRange(1), juzRange(5), juzRange(12), juzRange(20), juzRange(30)], 3)),
    goal: 'keep',
    minutes: [20, 30, 45, 60],
    days: 180,
    patterns: ['solid', 'mixed', 'skips'],
  },
  { name: 'whole', start: () => mixedStart(1, 30), goal: 'keep', minutes: [30, 45, 60, 90], days: 150, patterns: ['solid', 'mixed', 'skips'] },
  {
    name: 'baqarah-half+amma',
    start: () => snapshotOf([...mixedParts([R(2, 1, 141)], 5), ...mixedParts([juzRange(30)], 9)]),
    goal: 'keep',
    minutes: [10, 20, 30],
    days: 180,
    patterns: ['solid', 'mixed', 'skips'],
  },
  {
    name: 'gaps-in-surahs',
    start: () => snapshotOf(mixedParts([R(2, 1, 20), R(2, 40, 80), R(2, 142, 176), R(2, 255, 286), R(3, 1, 30), R(3, 100, 120), R(18, 1, 10), R(18, 101, 110), R(36, 1, 83), R(67, 1, 30)], 11)),
    goal: 'keep',
    minutes: [10, 20, 30],
    days: 180,
    patterns: ['solid', 'mixed', 'skips'],
  },
  { name: 'growing-from-amma', start: () => spread(30, 30, 0.9, 20), goal: 'all', minutes: [20, 30, 45], days: 365, patterns: ['solid', 'mixed', 'skips'] },
  { name: 'growing-from-zero', start: () => snapshotOf([]), goal: 'all', minutes: [30, 60], days: 365, patterns: ['solid', 'mixed'] },
];

/**
 * E13's direct measure (D-A): the reading unit of an ayah, independent of the engine's own: its surah, or its surah and
 * hizb when the surah is longer than a hizb's ten pages (150 lines). Only units of two or more passages are counted.
 */
const UNIT_OF: Int32Array = (() => {
  const unit = new Int32Array(TOTAL_AYAHS + 2);
  const lines = new Float64Array(115);
  for (let id = 1; id <= TOTAL_AYAHS; id++) lines[surahOfAyah(id).n] += AYAH_LINES[id];
  for (let id = 1; id <= TOTAL_AYAHS; id++) {
    const n = surahOfAyah(id).n;
    unit[id] = lines[n] > 150 ? n * 100 + hizbOfAyah(id) - hizbOfAyah(surahRange(n).start) + 1 : n * 100;
  }
  return unit;
})();
const UNIT_PASSAGES: Map<number, number> = (() => {
  const count = new Map<number, Set<number>>();
  for (let id = 1; id <= TOTAL_AYAHS; id++) {
    const set = count.get(UNIT_OF[id]) ?? new Set<number>();
    set.add(passageOfAyah(id));
    count.set(UNIT_OF[id], set);
  }
  return new Map([...count].map(([u, s]) => [u, s.size]));
})();
/** Days a unit's read days are gathered into one episode (a window shorter than any resting interval). */
const EPISODE_DAYS = 7;
/** Episodes of a unit's read days: each opens on a read day and holds the read days within EPISODE_DAYS of it. */
function episodesOf(reads: Map<number, Set<number>>): { episodes: number; days: number; split: number } {
  let episodes = 0;
  let days = 0;
  let split = 0;
  for (const [unit, set] of reads) {
    if ((UNIT_PASSAGES.get(unit) ?? 0) < 2) continue;
    const sorted = [...set].sort((a, b) => a - b);
    let i = 0;
    while (i < sorted.length) {
      let j = i;
      while (j < sorted.length && sorted[j] - sorted[i] < EPISODE_DAYS) j++;
      episodes++;
      days += j - i;
      if (j - i > 1) split++;
      i = j;
    }
  }
  return { episodes, days, split };
}

type DayRow = string;
export type ShapeMetrics = Record<string, number | string>;

export function measureShape(p: ShapeProfile, minutes: number, pattern: Pattern): { metrics: ShapeMetrics; dump: string } {
  const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes, goal: p.goal };
  const lines: DayRow[] = [];
  const m = {
    days: 0,
    oldDays: 0,
    piecesSum: 0,
    piecesMax: 0,
    rangesSum: 0,
    rangesMax: 0,
    multiPieceDays: 0,
    tinyPieces: 0,
    tinyOld: 0,
    oldMinSum: 0,
    surahTouches: 0,
    surahPartial: 0,
    surahPartialFits: 0,
    surahHoles: 0,
    passageHoles: 0,
    passageSplitEnds: 0,
    wholeWalkDays: 0,
    lateAyahDays: 0,
    maxLateExcess: 0,
    maxAge: 0,
    cursorBack: 0,
    cursorJumpOwed: 0,
    cursorJumpOwedAyahs: 0,
    repeatsUnderFresh: 0,
    oldReps: 0,
    rescueDays: 0,
    rescueSplitPassage: 0,
    recentDays: 0,
    recentRangesMax: 0,
    overloadDays: 0,
    lateTaskDays: 0,
    lateAD45: 0,
    lateX45: 0,
    repOldOld: 0,
    repRescOld: 0,
    repOldResc: 0,
  };
  const lastKind = new Map<number, string>();
  const X = { splitByRun: 0, splitByPull: 0, splitByBoth: 0, passageModeDays: 0, lateDays: 0, shortSplit: 0, sameSurahMultiPiece: 0, reversedPieces: 0, tails: 0, earlyReads: 0, ratioN: 0, ratioSum: 0, lateReads: 0, rescuePrefix: 0, oneAyahPieces: 0, shortJustified: 0, shortUnnecessary: 0 };
  const shortSet = new Set(SHORT_SURAHS);
  const shortEx: string[] = [];
  const revEx: string[] = [];
  const tailEx: string[] = [];
  // The row holding an ayah on the day being recited (`SimDay.at`: a stretch's own, plan E8).
  let curOutlook: ((id: number) => { tier: string; intervalDays: number } | undefined) | null = null;
  // E13: per unit, the days its memorized ayahs were read by old review or rescue: resting tiers (firm, settled) and all.
  const unitReadsResting = new Map<number, Set<number>>();
  const unitReadsAll = new Map<number, Set<number>>();
  let curDay = 0;
  const lastReview = new Map<number, number>(); // ayah -> time of last old/rescue/recent recitation
  const oldCount = new Int32Array(TOTAL_AYAHS + 2);
  const holeExamples: string[] = [];
  const fitsExamples: string[] = [];
  const jumpExamples: string[] = [];
  const lateExamples: string[] = [];
  let prevResume: number | null = null;
  let prevRecitedOld = false;
  simulate({
    start: p.start(),
    settings,
    days: p.days,
    pattern,
    onDay: (d) => {
      m.days++;
      const inOld = (id: number) => {
        if (d.before.state[id] !== AyahState.Memorized) return false;
        const o = d.at(id);
        return !!o && o.tier !== 'recent' && !o.young && !o.byHeart;
      };
      // Coverage: memorized old ayahs older than their passage's deadline (from passage outlook).
      let lateHere = 0;
      let firstLate = 0;
      for (let id = 1; id <= TOTAL_AYAHS; id++) {
        if (!inOld(id) || !d.before.reviewedAt[id]) continue;
        const o = d.at(id)!;
        const age = calendarDaysBetween(d.before.reviewedAt[id], d.time);
        if (age > m.maxAge) m.maxAge = age;
        const over = age - deadlineDays(o.tier, o.intervalDays);
        if (over > 0) {
          lateHere++;
          if (!firstLate) firstLate = id;
          if (over > m.maxLateExcess) m.maxLateExcess = over;
          if (d.day >= 45) { m.lateAD45++; if (over > m.lateX45) m.lateX45 = over; }
        }
      }
      m.lateAyahDays += lateHere;
      if (lateHere && lateExamples.length < 6 && d.day > 30) lateExamples.push(`D${d.day} ${lateHere} late ayahs, first ${ref(firstLate)}`);
      const old = d.plan.find((t) => t.kind === 'old');
      const rec = d.plan.find((t) => t.kind === 'recent');
      const resc = d.plan.find((t) => t.kind === 'rescue');
      const skippedKinds = d.skipped.map((t) => t.kind).join(',');
      let row = `D${String(d.day).padStart(3, '0')} ${d.key} walk=${d.agenda.walk ? ref(d.agenda.walk) : '-'}`;
      if (old) {
        m.oldDays++;
        const tr = explainPlan(d.before, d.settings, d.time, [], d.agenda).trace.old;
        if (tr && !tr.whole) X.passageModeDays++;
        if (tr && tr.late) X.lateDays++;
        const pieces = old.pieces ?? [];
        m.piecesSum += pieces.length;
        m.piecesMax = Math.max(m.piecesMax, pieces.length);
        if (pieces.length > 1) m.multiPieceDays++;
        m.rangesSum += old.ranges.length;
        m.rangesMax = Math.max(m.rangesMax, old.ranges.length);
        m.oldMinSum += old.minutes ?? 0;
        if ((old.minutes ?? 0) < 1) m.tinyOld++;
        for (const pc of pieces) if (pc.minutes < 1) m.tinyPieces++;
        if (old.catchUp || old.overdue) m.lateTaskDays++;
        // Surah shape of the old task.
        const set = new Set(ids(old.ranges));
        const perLine = (old.minutes ?? 0) / Math.max(1e-9, [...set].reduce((s, id) => s + AYAH_LINES[id], 0));
        const surahsTouched = new Set([...set].map((id) => surahOfAyah(id).n));
        let allWhole = true;
        for (const n of surahsTouched) {
          m.surahTouches++;
          const { start, end } = surahRange(n);
          const owned: number[] = [];
          for (let id = start; id <= end; id++) if (inOld(id)) owned.push(id);
          const covered = owned.filter((id) => set.has(id));
          if (covered.length < owned.length) {
            allWhole = false;
            m.surahPartial++;
            const cost = owned.reduce((s, id) => s + AYAH_LINES[id], 0) * perLine;
            {
              const runIds = new Set(ids(pieces.filter((pc) => pc.role === 'run').flatMap((pc) => pc.ranges)));
              const inRun = covered.some((id) => runIds.has(id));
              const inPull = covered.some((id) => !runIds.has(id));
              if (inRun && !inPull) X.splitByRun++; else if (!inRun && inPull) X.splitByPull++; else X.splitByBoth++;
            }
            if (cost <= (old.minutes ?? 0) + 1e-6) {
              m.surahPartialFits++;
              if (fitsExamples.length < 8) fitsExamples.push(`D${d.day} ${n} covered ${covered.length}/${owned.length} cost ${cost.toFixed(1)} <= task ${(old.minutes ?? 0).toFixed(1)}: ${old.title}`);
            }
            // Holes: covered ayahs of the surah not contiguous within owned order.
            const idx = covered.map((id) => owned.indexOf(id));
            let gaps = 0;
            for (let i = 1; i < idx.length; i++) if (idx[i] !== idx[i - 1] + 1) gaps++;
            if (gaps) {
              m.surahHoles++;
              if (holeExamples.length < 10) holeExamples.push(`D${d.day} surah ${n}: ${old.ranges.filter((r) => surahOfAyah(r.start).n === n || surahOfAyah(r.end).n === n).map(rr).join(', ')} (owned ${owned.length}) [${pieces.map((pc) => pc.role).join('+')}] ${old.title}`);
            }
          }
        }
        if (allWhole) m.wholeWalkDays++;
        // Passage holes / passages cut.
        const passages = new Set([...set].map(passageOfAyah));
        for (const q of passages) {
          const { start, end } = passageRange(q);
          const owned: number[] = [];
          for (let id = start; id <= end; id++) if (inOld(id)) owned.push(id);
          const cov = owned.filter((id) => set.has(id));
          if (cov.length < owned.length) {
            m.passageSplitEnds++;
            const idx = cov.map((id) => owned.indexOf(id));
            for (let i = 1; i < idx.length; i++) if (idx[i] !== idx[i - 1] + 1) m.passageHoles++;
          }
        }
        // Cursor: today's run start vs the walk saved.
        const runPiece = pieces.find((pc) => pc.role === 'run');
        const runStart = runPiece?.ranges[0]?.start;
        if (runStart && d.agenda.walk) {
          if (runStart < d.agenda.walk) {
            // Backward: is anything owed at/after the saved walk? (owed = in old, not fresh, passage not resting)
            m.cursorBack++;
          }
          if (runStart > d.agenda.walk) {
            let owed = 0;
            for (let id = d.agenda.walk; id < runStart; id++) {
              if (!inOld(id)) continue;
              const o = d.at(id)!;
              const fresh = Math.floor(o.intervalDays * FRESH_SHARE);
              const age = d.before.reviewedAt[id] ? calendarDaysBetween(d.before.reviewedAt[id], d.time) : 999;
              const restingNotDue = (o.tier === 'firm' || o.tier === 'settled') && o.dueDay > d.key;
              if (age >= fresh && !restingNotDue && !set.has(id)) owed++;
            }
            if (owed) {
              m.cursorJumpOwed++;
              m.cursorJumpOwedAyahs += owed;
              if (jumpExamples.length < 8) jumpExamples.push(`D${d.day} walk=${ref(d.agenda.walk)} runStart=${ref(runStart)} owed-skipped=${owed} ${old.title}`);
            }
          }
        }
        row += ` | OLD ${(old.minutes ?? 0).toFixed(1)}m ${pieces.map((pc) => `[${pc.role}${pc.continues ? '+cont' : ''} ${pc.minutes.toFixed(1)}m ${pc.ranges.map(rr).join(',')}${pc.joined ? ' joined:' + pc.joined.map((j) => j.role + ' ' + j.ranges.map(rr).join(',')).join(';') : ''}]`).join(' ')} -> resume ${old.resume ? ref(old.resume) : '-'}${old.catchUp ? ' CATCHUP' : ''}${old.overdue ? ' OVERDUE' : ''}${old.holdsNew ? ' HOLDSNEW' : ''} «${old.title}»`;
      } else row += ' | OLD -';
      if (rec) {
        m.recentDays++;
        m.recentRangesMax = Math.max(m.recentRangesMax, rec.ranges.length);
        row += ` | REC ${(rec.minutes ?? 0).toFixed(1)}m ${rec.ranges.map(rr).join(',')}`;
      }
      if (resc) {
        m.rescueDays++;
        const q = passageOfAyah(resc.ranges[0].start);
        const { start, end } = passageRange(q);
        let owned = 0;
        for (let id = start; id <= end; id++) if (inOld(id)) owned++;
        if (ids(resc.ranges).length < owned) m.rescueSplitPassage++;
        row += ` | RESC ${(resc.minutes ?? 0).toFixed(1)}m ${resc.ranges.map(rr).join(',')}`;
      }
      const nw = d.plan.find((t) => t.kind === 'new');
      if (nw) row += ` | NEW ${(nw.minutes ?? 0).toFixed(1)}m ${nw.ranges.map(rr).join(',')}`;
      if (skippedKinds) row += ` | SKIP ${skippedKinds}`;
      curOutlook = d.at;
      curDay = d.day;
      for (const t of d.plan) {
        if (t.kind === 'new') continue;
        const set = new Set(ids(t.ranges));
        for (const n of new Set([...set].map((id) => surahOfAyah(id).n))) {
          if (!shortSet.has(n)) continue;
          const { start, end } = surahRange(n);
          let owned = 0, cov = 0;
          for (let id = start; id <= end; id++) if (inOld(id) || (t.kind === 'recent' && d.before.state[id] === AyahState.Memorized)) { owned++; if (set.has(id)) cov++; }
          if (cov && cov < owned) { X.shortSplit++; if (shortCutJustified(d, t, n)) X.shortJustified++; else X.shortUnnecessary++; if (shortEx.length < 8) shortEx.push(`D${d.day} ${t.kind} surah ${n} ${cov}/${owned}: ${t.ranges.filter((r) => surahOfAyah(r.start).n <= n && surahOfAyah(r.end).n >= n).map(rr).join(',')}`); }
        }
        if (t.kind === 'old') {
          const pcs = t.pieces ?? [];
          const firstSeen = new Map<number, number>();
          let multi = false, rev = false;
          pcs.forEach((pc, i) => {
            for (const r of pc.ranges) {
              const n = surahOfAyah(r.start).n;
              if (firstSeen.has(n) && firstSeen.get(n) !== i) { multi = true; const prev = pcs[firstSeen.get(n)!].ranges.find((x) => surahOfAyah(x.start).n === n)!; if (r.start < prev.start) rev = true; }
              if (!firstSeen.has(n)) firstSeen.set(n, i);
            }
            if (ids(pc.ranges).length === 1) X.oneAyahPieces++;
          });
          if (multi) X.sameSurahMultiPiece++;
          if (rev) { X.reversedPieces++; if (revEx.length < 8) revEx.push(`D${d.day} ${pcs.map((pc) => `[${pc.role} ${pc.ranges.map(rr).join(',')}]`).join(' ')}`); }
        }
        if (t.kind === 'old' || t.kind === 'rescue') {
          // Tails: a passage cut so that at most 2 owned ayahs of it remain after the task's last ayah in it.
          for (const q of new Set([...set].map(passageOfAyah))) {
            const { start, end } = passageRange(q);
            const owned: number[] = [];
            for (let id = start; id <= end; id++) if (inOld(id)) owned.push(id);
            const lastIn = Math.max(...owned.filter((id) => set.has(id)));
            const after = owned.filter((id) => id > lastIn && !set.has(id)).length;
            if (after > 0 && after <= 2) { X.tails++; if (tailEx.length < 8) tailEx.push(`D${d.day} ${t.kind} passage ${rr({ start, end })} read to ${ref(lastIn)}, ${after} left`); }
            if (t.kind === 'rescue' && after > 0) X.rescuePrefix++;
          }
        }
      }
      lines.push(row);
    },
    recited: (task: Task, _rating, before, time) => {
      if (task.kind === 'new') return;
      for (const id of ids(task.ranges)) {
        if (before.state[id] !== AyahState.Memorized) continue;
        const prev = lastReview.get(id);
        if ((task.kind === 'old' || task.kind === 'rescue') && prev !== undefined && curOutlook) {
          const o = curOutlook(id);
          if (o && o.tier !== 'recent') { const r = calendarDaysBetween(prev, time) / Math.max(1, o.intervalDays); X.ratioN++; X.ratioSum += r; if (r < 0.6) X.earlyReads++; if (r > 1.5) X.lateReads++; }
        }
        if (task.kind === 'old' || task.kind === 'rescue') {
          const o = curOutlook?.(id);
          if (o && o.tier !== 'recent') {
            const u = UNIT_OF[id];
            if (!unitReadsAll.has(u)) unitReadsAll.set(u, new Set());
            unitReadsAll.get(u)!.add(curDay);
            if (o.tier === 'firm' || o.tier === 'settled') {
              if (!unitReadsResting.has(u)) unitReadsResting.set(u, new Set());
              unitReadsResting.get(u)!.add(curDay);
            }
          }
          m.oldReps++;
          oldCount[id]++;
          if (prev !== undefined && calendarDaysBetween(prev, time) < 3) { m.repeatsUnderFresh++; const k = lastKind.get(id); if (k === 'old' && task.kind === 'old') m.repOldOld++; else if (k === 'rescue' && task.kind === 'old') m.repRescOld++; else if (k === 'old' && task.kind === 'rescue') m.repOldResc++; }
        }
        lastReview.set(id, time);
        lastKind.set(id, task.kind);
      }
      if (task.kind === 'old') prevRecitedOld = true;
    },
  });
  void prevResume;
  void prevRecitedOld;
  // Surah beginning vs end coverage, for surahs with >= 2 memorized passages (old review).
  const skew: string[] = [];
  for (let n = 1; n <= 114; n++) {
    const { start, end } = surahRange(n);
    const ps = new Set<number>();
    for (let id = start; id <= end; id++) if (oldCount[id] || 0) ps.add(passageOfAyah(id));
    if (passageOfAyah(end) - passageOfAyah(start) < 1) continue;
    const first: number[] = [];
    const last: number[] = [];
    const mid = (start + end) / 2;
    for (let id = start; id <= end; id++) {
      if (!oldCount[id] && !lastReview.has(id)) continue;
      (id < mid ? first : last).push(oldCount[id]);
    }
    if (!first.length || !last.length) continue;
    const avg = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
    const minOf = (a: number[]) => Math.min(...a);
    const f = avg(first);
    const l = avg(last);
    if (Math.abs(f - l) / Math.max(f, l, 1) > 0.25 || minOf(last) === 0 || minOf(first) === 0) skew.push(`${n}: first-half avg ${f.toFixed(1)} min ${minOf(first)}, second-half avg ${l.toFixed(1)} min ${minOf(last)}`);
  }
  const e13R = episodesOf(unitReadsResting);
  const e13A = episodesOf(unitReadsAll);
  const metrics: ShapeMetrics = {
    profile: p.name,
    minutes,
    pattern,
    days: m.days,
    oldDays: m.oldDays,
    meanPieces: +(m.piecesSum / Math.max(1, m.oldDays)).toFixed(2),
    maxPieces: m.piecesMax,
    multiPiecePct: +((100 * m.multiPieceDays) / Math.max(1, m.oldDays)).toFixed(1),
    meanRanges: +(m.rangesSum / Math.max(1, m.oldDays)).toFixed(2),
    maxRanges: m.rangesMax,
    tinyPieces: m.tinyPieces,
    tinyOld: m.tinyOld,
    meanOldMin: +(m.oldMinSum / Math.max(1, m.oldDays)).toFixed(1),
    wholeSurahDaysPct: +((100 * m.wholeWalkDays) / Math.max(1, m.oldDays)).toFixed(1),
    surahPartialPct: +((100 * m.surahPartial) / Math.max(1, m.surahTouches)).toFixed(1),
    surahPartialFits: m.surahPartialFits,
    surahHoles: m.surahHoles,
    passageCut: m.passageSplitEnds,
    passageHoles: m.passageHoles,
    lateAyahDays: m.lateAyahDays,
    maxLateExcess: m.maxLateExcess,
    maxAge: m.maxAge,
    cursorBack: m.cursorBack,
    cursorJumpOwed: m.cursorJumpOwed,
    cursorJumpOwedAyahs: m.cursorJumpOwedAyahs,
    repeatsLt3d: m.repeatsUnderFresh,
    oldReps: m.oldReps,
    rescueDays: m.rescueDays,
    rescueSplitPassage: m.rescueSplitPassage,
    lateTaskDays: m.lateTaskDays,
    lateAD45: m.lateAD45,
    lateX45: m.lateX45,
    repOldOld: m.repOldOld,
    repRescOld: m.repRescOld,
    repOldResc: m.repOldResc,
    skewedSurahs: skew.length,
    passageModePct: +((100 * X.passageModeDays) / Math.max(1, m.oldDays)).toFixed(1),
    traceLatePct: +((100 * X.lateDays) / Math.max(1, m.oldDays)).toFixed(1),
    splitByRun: X.splitByRun,
    splitByPull: X.splitByPull,
    splitByBoth: X.splitByBoth,
    shortSplit: X.shortSplit,
    shortJustified: X.shortJustified,
    shortUnnecessary: X.shortUnnecessary,
    sameSurahMultiPiece: X.sameSurahMultiPiece,
    reversedPieces: X.reversedPieces,
    oneAyahPieces: X.oneAyahPieces,
    tails: X.tails,
    rescuePrefix: X.rescuePrefix,
    meanGapRatio: +(X.ratioSum / Math.max(1, X.ratioN)).toFixed(2),
    earlyPct: +((100 * X.earlyReads) / Math.max(1, X.ratioN)).toFixed(1),
    latePct: +((100 * X.lateReads) / Math.max(1, X.ratioN)).toFixed(1),
    // E13: mean distinct read days per unit episode (1 = the unit read on one day), and episodes read over two or more days.
    unitDaysResting: +(e13R.days / Math.max(1, e13R.episodes)).toFixed(2),
    unitSplitResting: e13R.split,
    unitEpisodesResting: e13R.episodes,
    unitDaysAll: +(e13A.days / Math.max(1, e13A.episodes)).toFixed(2),
    unitSplitAll: e13A.split,
    unitEpisodesAll: e13A.episodes,
  };
  const dump = [
      JSON.stringify(metrics),
      '-- short splits:',
      ...shortEx,
      '-- reversed pieces:',
      ...revEx,
      '-- tails:',
      ...tailEx,
      '-- surah holes:',
      ...holeExamples,
      '-- partial surahs that fit:',
      ...fitsExamples,
      '-- cursor jumps over owed:',
      ...jumpExamples,
      '-- late:',
      ...lateExamples,
      '-- skew:',
      ...skew,
      '-- days:',
      ...lines,
  ].join('\n');
  return { metrics, dump };
}

