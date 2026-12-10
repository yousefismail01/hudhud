/**
 * The performance suite: the app's real pure functions over the fixture
 * reciters of lib/perf-fixtures, timed one call at a time, median kept. One
 * list, run by Jest on Node (`npm run bench`, src/lib/perf.bench.ts, which also
 * enforces `PERF_BUDGETS`) and by Hermes on a phone or simulator (/dev/perf),
 * so the two tables compare the same work. Pure: no Jest, no React Native.
 *
 * `when` says how often the function runs in the app, which is what its budget
 * is set against: `render` on a store change or a render of a mounted screen,
 * `action` once per tap that changes something, `open` when a screen opens.
 */
import { juzRange, passageOfAyah, passageRange, surahRange, TOTAL_JUZ, TOTAL_PASSAGES } from '@/data/quran';
import { mushafOf, THE_PRINT } from '@/data/mushafs';
import { reconcileHolds } from '@/emblems/tiers';
import { asideViews, settleAgenda } from '@/lib/agenda';
import { awayOf } from '@/lib/away';
import { bytesOf, hashOf, snapshotOf } from '@/lib/backup';
import { buildExport } from '@/lib/export';
import { extraChoices } from '@/lib/extra';
import { forecast, restingWell, weakSectionsByJuz, weakSpots } from '@/lib/forecast';
import { settleFreezes } from '@/lib/freeze';
import { awardsFor, longestStreak, streakFor } from '@/lib/game';
import { daysAsSet, withDays } from '@/lib/schedule';
import { guidanceOf } from '@/lib/guidance';
import { readingToday } from '@/lib/khatm';
import { labelOf, titleOfRanges } from '@/lib/labels';
import { NO_HINTS } from '@/lib/motives';
import { orderKeyOf } from '@/lib/order';
import { themeShade } from '@/lib/mushaf-shade';
import { qcfPage, qcfPageRange, qcfPagesOf } from '@/lib/qcf';
import { nearestJuz, surahToFinish } from '@/lib/shown';
import { juzCounts, juzOutline, surahCounts } from '@/lib/outline';
import { overview } from '@/lib/overview';
import { type Reciter, withUndo } from '@/lib/perf-fixtures';
import {
  buildPlan,
  explainPlan,
  finishWindow,
  focusOffered,
  passageOutlook,
  planStatus,
  projectCurve,
  type Outlook,
  rebuildPlan,
  reviewOutlook,
  sessionNew,
  summarizePlan,
} from '@/lib/plan';
import { applyRecitation } from '@/lib/recitation';
import { buildSummary } from '@/lib/social/summary';
import { withRows } from '@/lib/snapshot';
import { offersStop, stoppedTask, stopPoints } from '@/lib/stopped';
import { dayKey, shiftDay } from '@/lib/strength';
import { whyOf } from '@/lib/why';
import { retentionNow, standingsOf } from '@/lib/health';
import { filterEntries } from '@/lib/history-search';
import { weekTrend } from '@/lib/week-report';
import { passageNode } from '@/ui/nodes';

export type When = 'render' | 'action' | 'open';

/**
 * A reciter who recites about three days in five (lib/attendance): the store's status projects at this,
 * and a lower attendance projects further (more weeks) than every day, so it is timed beside it.
 */
const LATELY: Outlook = { point: { attendance: 0.6, rate: 0.9 }, early: { attendance: 0.72, rate: 1 }, late: { attendance: 0.5, rate: 0.8 }, firm: true };

/** `warm`: timed on the same inputs again and again, to show what a memo saves (every other bench is cold). */
export type Bench = { name: string; when: When; run: (r: Reciter) => unknown; warm?: boolean };

const SURAH_RANGES = Array.from({ length: 114 }, (_, i) => surahRange(i + 1));
const PASSAGE_RANGES = Array.from({ length: TOTAL_PASSAGES }, (_, i) => passageRange(i + 1));

/** A count that makes each 'backup hash (changed)' run's content new. */
let changes = 0;

export const BENCHES: Bench[] = [
  // What the store derives on every change (store.tsx's useMemos), and what Today and its cards compute.
  { name: 'planStatus', when: 'render', run: (r) => planStatus(r.snapshot, r.settings, r.now, r.agenda) },
  { name: 'planStatus (3 days in 5)', when: 'render', run: (r) => planStatus(r.snapshot, r.settings, r.now, r.agenda, LATELY) },
  { name: 'focusOffered', when: 'render', run: (r) => focusOffered(r.snapshot, r.settings, r.now, r.agenda) },
  { name: 'extraChoices (done)', when: 'render', run: (r) => extraChoices(r.snapshot, r.settings, r.now, r.done, r.agenda) },
  { name: 'asideViews', when: 'render', run: (r) => asideViews(r.agenda, r.snapshot, r.settings, r.now) },
  {
    name: 'guidanceOf',
    when: 'render',
    run: (r) => guidanceOf({ snapshot: r.snapshot, settings: r.settings, log: r.log, now: r.now, hints: NO_HINTS, offered: true, newGoing: true }),
  },
  { name: 'awayOf', when: 'render', run: (r) => awayOf(r.days, r.now, r.settings.days, r.plan) },
  // Today's glance and one line (lib/shown): the juz nearest complete and the surah being finished.
  { name: 'nearestJuz + surahToFinish', when: 'render', run: (r) => [nearestJuz(r.snapshot), surahToFinish(r.snapshot, r.plan.find((t) => t.kind === 'new') ?? null, orderKeyOf(r.settings))] },
  { name: 'streakFor + longest', when: 'render', run: (r) => streakFor(r.days, r.now, r.settings.days) + longestStreak(r.days, r.settings.days) },
  // The days as they were (lib/schedule): a history with a change, read day by day as the store passes it.
  {
    name: 'streakFor + longest (schedule)',
    when: 'render',
    run: (r) => {
      const set = daysAsSet(withDays(withDays([], r.settings.days, shiftDay(dayKey(r.now), -400)), r.settings.days.map((d, i) => (i === 5 ? !d : d)), shiftDay(dayKey(r.now), -60)), r.settings.days);
      return streakFor(r.days, r.now, set) + longestStreak(r.days, set);
    },
  },
  { name: 'awardsFor', when: 'open', run: (r) => awardsFor(r.snapshot, r.log, r.now, r.settings.days).length },
  { name: 'readingToday', when: 'render', run: (r) => readingToday(r.khatm, dayKey(r.now), r.settings.days) },
  { name: 'forecast 2 (Tomorrow)', when: 'render', run: (r) => forecast(r.snapshot, r.settings, r.now, r.plan, 2, r.agenda) },
  { name: 'forecast 8 (Today)', when: 'render', run: (r) => forecast(r.snapshot, r.settings, r.now, r.plan, 8, r.agenda) },
  { name: 'forecast 2 after 8 (warm)', when: 'render', warm: true, run: (r) => { forecast(r.snapshot, r.settings, r.now, r.plan, 8, r.agenda); return forecast(r.snapshot, r.settings, r.now, r.plan, 2, r.agenda); } },
  { name: 'whyOf × tasks', when: 'render', run: (r) => r.plan.map((task) => whyOf(task, r.snapshot, r.settings, r.now, r.plan, r.agenda)) },
  { name: 'whyOf × tasks (warm)', when: 'render', warm: true, run: (r) => r.plan.map((task) => whyOf(task, r.snapshot, r.settings, r.now, r.plan, r.agenda)) },
  // Recite's mushaf: a juz of old review's pages and their lines (qcfPage keeps each page's lines once built).
  // The Quran tab's rows: every surah's sections kept, and every juz's.
  { name: 'surahCounts × 114 + juzCounts × 30', when: 'render', run: (r) => [Array.from({ length: 114 }, (_, i) => surahCounts(r.snapshot, i + 1)), Array.from({ length: 30 }, (_, i) => juzCounts(r.snapshot, i + 1))] },
  // The mushaf's theme shading, a juz of pages (cached per page once drawn).
  { name: 'themeShade (a juz of pages)', when: 'render', run: () => qcfPagesOf([juzRange(2)]).map((p) => themeShade(qcfPageRange(p))) },
  { name: 'qcfPagesOf + qcfPage (a juz)', when: 'render', run: () => qcfPagesOf([juzRange(15)]).map(qcfPage) },
  { name: 'weakSpots', when: 'render', run: (r) => weakSpots(r.snapshot, r.settings, r.now, 3, r.agenda) },
  { name: 'weakSectionsByJuz', when: 'render', run: (r) => weakSectionsByJuz(r.snapshot, r.settings, r.now, r.agenda) },
  { name: 'summarizePlan', when: 'render', run: (r) => summarizePlan(r.snapshot, r.settings, r.now, r.agenda) },
  { name: 'buildSummary (social)', when: 'render', run: (r) => buildSummary({ snapshot: r.snapshot, now: r.now, settings: r.settings, plan: r.plan, log: r.log, streak: 5, bestStreak: 9, noor: 1000, khatm: r.khatm, reading: null }) },
  { name: 'overview', when: 'render', run: (r) => overview(r.snapshot, r.now) },
  { name: 'juzCounts × 30', when: 'render', run: (r) => { for (let j = 1; j <= TOTAL_JUZ; j++) juzCounts(r.snapshot, j); } },
  { name: 'labelOf × 556 passages', when: 'render', run: (r) => { const m = mushafOf(THE_PRINT); for (const range of PASSAGE_RANGES) labelOf(range, m); } },
  { name: 'titleOfRanges × 114 surahs', when: 'render', run: () => { for (const range of SURAH_RANGES) titleOfRanges([range]); } },
  // The recite screen's "Stopped early?": where one can stop, and the task trimmed at its middle stop.
  {
    name: 'stopPoints + stoppedTask × tasks',
    when: 'render',
    run: (r) =>
      r.plan.map((task) => {
        if (!offersStop(task)) return null;
        const points = stopPoints(task);
        return stoppedTask(task, points[Math.floor((points.length - 1) / 2)].upTo, r.snapshot);
      }),
  },
  // What one tap that changes something runs (the store's actions, inside the plan queue).
  { name: 'buildPlan', when: 'action', run: (r) => buildPlan(r.snapshot, r.settings, r.now, r.agenda) },
  { name: 'rebuildPlan', when: 'action', run: (r) => rebuildPlan(r.snapshot, r.settings, r.now, r.done.slice(0, 1).concat(r.plan.slice(1)), r.agenda) },
  { name: 'settleAgenda', when: 'action', run: (r) => settleAgenda(r.agenda, r.snapshot, r.settings, r.now) },
  {
    name: 'applyRecitation',
    when: 'action',
    run: (r) => (r.plan[0] ? applyRecitation({ snapshot: r.snapshot, task: r.plan[0], rating: 'solid', time: r.now, startedAt: 0, day: dayKey(r.now), settings: r.settings, log: r.log }) : null),
  },
  { name: 'withRows (copy)', when: 'action', run: (r) => withRows(r.snapshot, []) },
  { name: 'reconcileHolds', when: 'action', run: (r) => reconcileHolds(r.snapshot, {}, r.now) },
  { name: 'settleFreezes (a year)', when: 'action', run: (r) => settleFreezes(r.freezes, r.days, r.settings.days, dayKey(r.now)) },
  { name: 'sessionNew', when: 'action', run: (r) => sessionNew(r.snapshot, r.settings, r.now, r.agenda, r.plan) },
  { name: 'explainPlan', when: 'action', run: (r) => explainPlan(r.snapshot, r.settings, r.now, r.plan, r.agenda) },
  { name: 'backup snapshot+hash', when: 'action', run: (r) => hashOf(snapshotOf(r.dump, { at: r.now, device: 'bench' })) },
  // The same with the content changed every run, so the remembered last answer never serves it (a recitation's upload).
  {
    name: 'backup hash (changed)',
    when: 'action',
    run: (r) => {
      const b = snapshotOf(r.dump, { at: r.now, device: 'bench' });
      return hashOf({ ...b, plans: [...b.plans, ['9999-01-01', String(++changes)]] });
    },
  },
  // The document as it goes up (the log in columns), weighed against the cap.
  { name: 'backup wire+bytes', when: 'action', run: (r) => bytesOf(snapshotOf(r.dump, { at: r.now, device: 'bench' })) },
  // What opening a screen runs once.
  { name: 'forecast 7 (Week)', when: 'open', run: (r) => forecast(r.snapshot, r.settings, r.now, r.plan, 7, r.agenda) },
  // Today's week bars: read after the screen is drawn and only while Today is in front, after its render has asked for two days.
  { name: 'forecast 7 after 2 (Today’s week, deferred)', when: 'open', run: (r) => { forecast(r.snapshot, r.settings, r.now, r.plan, 2, r.agenda); return forecast(r.snapshot, r.settings, r.now, r.plan, 7, r.agenda); } },
  { name: 'projectCurve', when: 'open', run: (r) => projectCurve(r.snapshot, r.settings, r.now, r.agenda) },
  // Your plan, the focus picker, the goals: the status's projection and three more (the window's ends, every day).
  { name: 'finishWindow (3 days in 5)', when: 'open', run: (r) => finishWindow(r.snapshot, r.settings, r.now, r.agenda, LATELY) },
  { name: 'reviewOutlook (Week ahead)', when: 'open', run: (r) => reviewOutlook(r.snapshot, r.settings, r.now, r.agenda) },
  { name: 'passageOutlook', when: 'open', run: (r) => passageOutlook(r.snapshot, r.settings, r.now, r.agenda) },
  { name: 'restingWell', when: 'open', run: (r) => restingWell(r.snapshot, r.settings, r.now, 3, r.agenda) },
  // The juz path on opening (Juz 30, the most passages): each passage as one section, and its node.
  {
    name: 'standingsOf + passageNode × Juz 30',
    when: 'open',
    run: (r) => {
      const standings = standingsOf(passageOutlook(r.snapshot, r.settings, r.now, r.agenda), r.now);
      const { start, end } = juzRange(TOTAL_JUZ);
      for (let p = passageOfAyah(start); p <= passageOfAyah(end); p++) passageNode(r.snapshot, p, r.now, standings.get(p));
    },
  },
  { name: 'juzOutline × 30', when: 'open', run: () => { for (let j = 1; j <= TOTAL_JUZ; j++) juzOutline(j); } },
  { name: 'buildExport', when: 'open', run: (r) => JSON.stringify(buildExport(r.dump, r.now, 'bench')) },
  // Weekly insights on opening: the week and the nine before it from the log's undo records, ten reports, retention now.
  {
    name: 'weekTrend × 10 + retentionNow (Weekly insights)',
    when: 'open',
    run: (r) => {
      const today = dayKey(r.now);
      const rows = withUndo(r.log);
      weekTrend({ rows, day: today, today, activeDays: r.settings.days, frozenDays: new Set(), pausedDays: new Set(), began: r.log[0]?.day ?? null, memorizedNow: (id) => r.snapshot.state[id] === 2, count: 10 });
      retentionNow(passageOutlook(r.snapshot, r.settings, r.now, r.agenda), r.now);
    },
  },
  // History's search, as typed, over the whole log.
  { name: "filterEntries (History search, all)", when: 'render', run: (r) => filterEntries(r.log, 'mulk', { kinds: [], ratings: [], sort: 'newest' }) },
];

export type Cell = { bench: string; reciter: string; median: number; runs: number };

export type RunOptions = {
  /** A monotonic clock in milliseconds (`performance.now`). */
  clock: () => number;
  /** Stop timing a cell once its runs add up to this, after `minRuns`. */
  cellMs?: number;
  minRuns?: number;
  maxRuns?: number;
  /** Only the benches whose names are here. */
  only?: readonly string[];
};

/** Times one bench over one reciter: one untimed call to warm up, then runs until `cellMs` or `maxRuns`. */
export function timeCell(bench: Bench, reciter: Reciter, opts: RunOptions): Cell {
  const { clock, cellMs = 200, minRuns = 5, maxRuns = 40 } = opts;
  // Every call gets its own copy of the snapshot (made outside the timing): the engine keeps answers
  // per snapshot object (plan.ts `remembered`, the forecast), and a store change always brings a new
  // one, so a cold call is what a change costs. `warm` benches reuse one object on purpose.
  const copies = (n: number) => Array.from({ length: n }, () => (bench.warm ? reciter : { ...reciter, snapshot: withRows(reciter.snapshot, []) }));
  bench.run(copies(1)[0]);
  const times: number[] = [];
  let total = 0;
  while (times.length < minRuns || (total < cellMs && times.length < maxRuns)) {
    // A sample is at least half a millisecond of calls (up to POOL), so a coarse clock still times a fast function.
    const pool = copies(POOL);
    const t0 = clock();
    let calls = 0;
    let t = 0;
    do {
      bench.run(pool[calls]);
      calls++;
      t = clock() - t0;
    } while (t < 0.5 && calls < POOL);
    times.push(t / calls);
    total += t;
  }
  times.sort((a, b) => a - b);
  const mid = times.length >> 1;
  const median = times.length % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2;
  return { bench: bench.name, reciter: reciter.name, median, runs: times.length };
}

const POOL = 16;

/** Every cell, one at a time, so a screen can yield between them and draw progress. */
export function* suiteCells(reciters: Reciter[], opts: RunOptions): Generator<Cell> {
  for (const bench of BENCHES) {
    if (opts.only && !opts.only.includes(bench.name)) continue;
    for (const reciter of reciters) yield timeCell(bench, reciter, opts);
  }
}

/** The worst median of each bench over the reciters. */
export function worstOf(cells: Cell[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of cells) out.set(c.bench, Math.max(out.get(c.bench) ?? 0, c.median));
  return out;
}

const pad = (s: string, n: number) => (s.length >= n ? s : s + ' '.repeat(n - s.length));
const padStart = (s: string, n: number) => (s.length >= n ? s : ' '.repeat(n - s.length) + s);
const ms = (n: number) => (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2));

/** A plain text table: one row a bench, one column a reciter, median ms a call. */
export function formatTable(cells: Cell[], extra?: (bench: string) => string): string {
  const reciters = [...new Set(cells.map((c) => c.reciter))];
  const benches = [...new Set(cells.map((c) => c.bench))];
  const when = new Map(BENCHES.map((b) => [b.name, b.when]));
  const width = Math.max(...benches.map((b) => b.length)) + 2;
  const col = Math.max(10, ...reciters.map((r) => r.length + 2));
  const lines = [pad('median ms', width) + pad('when', 8) + reciters.map((r) => padStart(r, col)).join('') + (extra ? '   ' + extra('') : '')];
  for (const bench of benches) {
    const row = reciters.map((r) => {
      const cell = cells.find((c) => c.bench === bench && c.reciter === r);
      return padStart(cell ? ms(cell.median) : '-', col);
    });
    lines.push(pad(bench, width) + pad(when.get(bench) ?? '', 8) + row.join('') + (extra ? '   ' + extra(bench) : ''));
  }
  return lines.join('\n');
}

/**
 * Node budgets: ms a call, the worst reciter's median, held by `npm run bench`.
 *
 * Measured on Hermes (iOS Simulator on an Apple-silicon Mac, Expo Go, development bundle,
 * /dev/perf) beside Node (Jest, JIT) for the same benches, Hermes takes 1.5–3× Node's time
 * for the engine (the plan, the forecast, the projection: allocation and calls) and up to 15×
 * for small loops over the 6236 ayahs (juzCounts, the social summary), which are small in
 * absolute terms; a few (the backup's hash) are faster on Hermes. A phone is about as fast as
 * the simulator on a recent iPhone and up to twice as slow on an older one.
 *
 * So what runs during an interaction (`render`: on every store change or render of a mounted
 * screen; `action`: once per tap that changes something) is held to about 16 ms on a phone:
 * 5 ms on Node for engine code (×3), less for the small loops. What runs once as a screen
 * opens (`open`) is held to about 50 ms on a phone. `OVER_TARGET` lists what is still over its
 * phone target after the work in this file's history: its budget is a ceiling that stops it
 * getting worse, not the target, and the reason is beside it.
 */
export const PERF_BUDGETS: Record<string, number> = {
  'weekTrend × 10 + retentionNow (Weekly insights)': 50,
  'filterEntries (History search, all)': 16,
  // render
  planStatus: 20,
  // The store's status at real attendance: fewer days a week project further (about 1/attendance the weeks).
  'planStatus (3 days in 5)': 20,
  focusOffered: 1,
  'extraChoices (done)': 5,
  asideViews: 0.5,
  guidanceOf: 0.5,
  awayOf: 0.5,
  'nearestJuz + surahToFinish': 1,
  'streakFor + longest': 1,
  'streakFor + longest (schedule)': 1,
  awardsFor: 15,
  readingToday: 0.5,
  'qcfPagesOf + qcfPage (a juz)': 0.5,
  'themeShade (a juz of pages)': 2,
  'surahCounts × 114 + juzCounts × 30': 8,
  'forecast 2 (Tomorrow)': 5,
  'forecast 8 (Today)': 15,
  'forecast 2 after 8 (warm)': 0.1,
  'whyOf × tasks': 5,
  'whyOf × tasks (warm)': 0.2,
  weakSpots: 3,
  weakSectionsByJuz: 3,
  summarizePlan: 20,
  'buildSummary (social)': 1,
  overview: 3,
  'juzCounts × 30': 1,
  'labelOf × 556 passages': 2,
  'titleOfRanges × 114 surahs': 0.5,
  'stopPoints + stoppedTask × tasks': 1,
  // action
  buildPlan: 4,
  rebuildPlan: 4,
  settleAgenda: 0.5,
  applyRecitation: 1,
  'withRows (copy)': 0.1,
  reconcileHolds: 3,
  'settleFreezes (a year)': 5,
  sessionNew: 3,
  explainPlan: 4,
  // Hermes hashes this faster than Node (12 ms against 19 at 30 juz with two years of log), and it runs debounced after a change.
  'backup snapshot+hash': 5,
  'backup hash (changed)': 5,
  'backup wire+bytes': 15,
  // open
  'forecast 7 (Week)': 15,
  'forecast 7 after 2 (Today’s week, deferred)': 15,
  projectCurve: 10,
  'finishWindow (3 days in 5)': 35,
  'reviewOutlook (Week ahead)': 10,
  passageOutlook: 2,
  restingWell: 5,
  'standingsOf + passageNode × Juz 30': 2,
  'juzOutline × 30': 1,
  buildExport: 6,
};

/** Over their phone target still; their budget above is a ceiling against getting worse. */
export const OVER_TARGET: Record<string, string> = {
  planStatus:
    'A learner far from the end projects sixty years week by week, several times (the minutes needed are searched): 13 ms on Node, 20 on Hermes at 10 juz. Once per store change, not per render. Exact by design; see CLAUDE.md for what would remove it.',
  summarizePlan: 'The same projection as planStatus (shared with it for the same inputs); on the plan screen and in setup.',
  'finishWindow (3 days in 5)':
    'The status’s projection (cold here; shared with summarizePlan on a screen) and three more: the window’s two ends and every day. The ends allocate every other week (within a week of a weekly run; the middle is exact): 27 ms on Node for a beginner at three days in five (37 weekly), once as Your plan, the goals or a focus choice opens, memoised per state; never on Today.',
  'forecast 8 (Today)':
    'Eight days of plans: 9.5 ms on Node, 26 on Hermes at 30 juz. Today asks for eight only on a day with nothing in it (to say what comes next) and two otherwise; its week bars are the deferred seven, read only while Today is in front.',
};
