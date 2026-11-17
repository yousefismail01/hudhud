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
import { passageRange, surahRange, TOTAL_JUZ, TOTAL_PASSAGES } from '@/data/quran';
import { mushafOf } from '@/data/mushafs';
import { reconcileHolds } from '@/emblems/tiers';
import { asideViews, settleAgenda } from '@/lib/agenda';
import { awayOf } from '@/lib/away';
import { hashOf, snapshotOf } from '@/lib/backup';
import { buildExport } from '@/lib/export';
import { extraChoices } from '@/lib/extra';
import { forecast, restingWell, weakSpots } from '@/lib/forecast';
import { settleFreezes } from '@/lib/freeze';
import { longestStreak, streakFor } from '@/lib/game';
import { guidanceOf } from '@/lib/guidance';
import { readingToday } from '@/lib/khatm';
import { labelOf, titleOfRanges } from '@/lib/labels';
import { NO_HINTS } from '@/lib/motives';
import { juzCounts, juzOutline } from '@/lib/outline';
import { overview } from '@/lib/overview';
import { type Reciter } from '@/lib/perf-fixtures';
import {
  buildPlan,
  explainPlan,
  focusOffered,
  passageOutlook,
  planStatus,
  projectCurve,
  rebuildPlan,
  sessionNew,
  summarizePlan,
} from '@/lib/plan';
import { applyRecitation } from '@/lib/recitation';
import { buildSummary } from '@/lib/social/summary';
import { withRows } from '@/lib/snapshot';
import { dayKey } from '@/lib/strength';
import { whyOf } from '@/lib/why';

export type When = 'render' | 'action' | 'open';

/** `warm`: timed on the same inputs again and again, to show what a memo saves (every other bench is cold). */
export type Bench = { name: string; when: When; run: (r: Reciter) => unknown; warm?: boolean };

const SURAH_RANGES = Array.from({ length: 114 }, (_, i) => surahRange(i + 1));
const PASSAGE_RANGES = Array.from({ length: TOTAL_PASSAGES }, (_, i) => passageRange(i + 1));

export const BENCHES: Bench[] = [
  // What the store derives on every change (store.tsx's useMemos), and what Today and its cards compute.
  { name: 'planStatus', when: 'render', run: (r) => planStatus(r.snapshot, r.settings, r.now, r.agenda) },
  { name: 'focusOffered', when: 'render', run: (r) => focusOffered(r.snapshot, r.settings, r.now, r.agenda) },
  { name: 'extraChoices (done)', when: 'render', run: (r) => extraChoices(r.snapshot, r.settings, r.now, r.done, r.agenda) },
  { name: 'asideViews', when: 'render', run: (r) => asideViews(r.agenda, r.snapshot, r.settings, r.now) },
  {
    name: 'guidanceOf',
    when: 'render',
    run: (r) => guidanceOf({ snapshot: r.snapshot, settings: r.settings, log: r.log, now: r.now, hints: NO_HINTS, offered: true, newGoing: true }),
  },
  { name: 'awayOf', when: 'render', run: (r) => awayOf(r.days, r.now, r.settings.days, r.plan) },
  { name: 'streakFor + longest', when: 'render', run: (r) => streakFor(r.days, r.now, r.settings.days) + longestStreak(r.days, r.settings.days) },
  { name: 'readingToday', when: 'render', run: (r) => readingToday(r.khatm, dayKey(r.now), r.settings.days) },
  { name: 'forecast 2 (Tomorrow)', when: 'render', run: (r) => forecast(r.snapshot, r.settings, r.now, r.plan, 2, r.agenda) },
  { name: 'forecast 8 (Today)', when: 'render', run: (r) => forecast(r.snapshot, r.settings, r.now, r.plan, 8, r.agenda) },
  { name: 'forecast 2 after 8 (warm)', when: 'render', warm: true, run: (r) => { forecast(r.snapshot, r.settings, r.now, r.plan, 8, r.agenda); return forecast(r.snapshot, r.settings, r.now, r.plan, 2, r.agenda); } },
  { name: 'whyOf × tasks', when: 'render', run: (r) => r.plan.map((task) => whyOf(task, r.snapshot, r.settings, r.now, r.plan, r.agenda)) },
  { name: 'whyOf × tasks (warm)', when: 'render', warm: true, run: (r) => r.plan.map((task) => whyOf(task, r.snapshot, r.settings, r.now, r.plan, r.agenda)) },
  { name: 'weakSpots', when: 'render', run: (r) => weakSpots(r.snapshot, r.now, 3) },
  { name: 'summarizePlan', when: 'render', run: (r) => summarizePlan(r.snapshot, r.settings, r.now, r.agenda) },
  { name: 'buildSummary (social)', when: 'render', run: (r) => buildSummary({ snapshot: r.snapshot, now: r.now, settings: r.settings, plan: r.plan, log: r.log, streak: 5, bestStreak: 9, noor: 1000, khatm: r.khatm, reading: null }) },
  { name: 'overview', when: 'render', run: (r) => overview(r.snapshot, r.now) },
  { name: 'juzCounts × 30', when: 'render', run: (r) => { for (let j = 1; j <= TOTAL_JUZ; j++) juzCounts(r.snapshot, j); } },
  { name: 'labelOf × 556 passages', when: 'render', run: (r) => { const m = mushafOf(r.settings.mushaf); for (const range of PASSAGE_RANGES) labelOf(range, m); } },
  { name: 'titleOfRanges × 114 surahs', when: 'render', run: () => { for (const range of SURAH_RANGES) titleOfRanges([range]); } },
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
  // What opening a screen runs once.
  { name: 'forecast 7 (Week)', when: 'open', run: (r) => forecast(r.snapshot, r.settings, r.now, r.plan, 7, r.agenda) },
  { name: 'projectCurve', when: 'open', run: (r) => projectCurve(r.snapshot, r.settings, r.now, r.agenda) },
  { name: 'passageOutlook', when: 'open', run: (r) => passageOutlook(r.snapshot, r.settings, r.now, r.agenda) },
  { name: 'restingWell', when: 'open', run: (r) => restingWell(r.snapshot, r.settings, r.now, 3, r.agenda) },
  { name: 'juzOutline × 30', when: 'open', run: () => { for (let j = 1; j <= TOTAL_JUZ; j++) juzOutline(j); } },
  { name: 'buildExport', when: 'open', run: (r) => JSON.stringify(buildExport(r.dump, r.now, 'bench')) },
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

/** Node budgets, ms a call (the worst reciter's median). See CLAUDE.md. */
export const PERF_BUDGETS: Record<string, number> = {};
