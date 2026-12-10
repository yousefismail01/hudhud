/** Test-only: runs the plan day by day as the store would, with ratings and skips chosen by a pattern. */
import { type AyahRange, juzRange, passageOfAyah, passageRange, surahOfAyah, surahRange, TOTAL_AYAHS } from '@/data/quran';
import { settleAgenda, skipTask } from '@/lib/agenda';
import { expectedRating, withRecitation } from '@/lib/forecast';
import {
  type Agenda,
  assumedCost,
  buildPlan,
  deadlineDays,
  FRESH_SHARE,
  isDueOn,
  NO_AGENDA,
  outlookAt,
  outlookByPassage,
  passageOutlook,
  type PassageOutlook,
  type PlanSettings,
  settleGapsFor,
  type Task,
} from '@/lib/plan';
import { applyRecitation } from '@/lib/recitation';
import { attendanceOf } from '@/lib/attendance';
import { pausedDays } from '@/lib/pause';
import { heartMask } from '@/lib/heart';
import { type Snapshot, withHeart } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween, type Confidence, dayKey, shiftDay } from '@/lib/strength';
import { NOW, snapshotOf } from '@/lib/testing';
import { ENSEMBLE_SEED, jitterReviews, noteSimulation, SALT_STEP, VARY_AGES, VARY_DRAWS } from '@/lib/testing-ensemble';

export const noonOf = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12).getTime();
};

/** Offset of `hash` while a simulation runs under a seed ensemble (lib/testing-ensemble); 0 otherwise. */
let salt = 0;

/** A fixed pseudo-random number in [0, 1) for each n. */
export function hash(n: number): number {
  let x = ((n + salt) * 2654435761) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 1274126177) >>> 0;
  return (x % 1000) / 1000;
}

/** Juz `from` to `to` memorized at `strength`, the first reviewed today and the last `span` days ago. */
export function spread(from: number, to: number, strength: number, span: number): Snapshot {
  const parts = [];
  for (let j = from; j <= to; j++) parts.push({ ranges: [juzRange(j)], strength, reviewedDaysAgo: Math.round(((j - from) / Math.max(1, to - from)) * span) });
  return snapshotOf(parts);
}

/**
 * Juz `from` to `to` as the long review set them up: each juz settled, firm,
 * standard or shaky by a fixed draw, last reviewed 0 to 45 days ago.
 */
export function mixedStart(from: number, to: number): Snapshot {
  const parts = [];
  for (let j = from; j <= to; j++) {
    const h = hash(j * 31);
    const strength = h < 0.25 ? 1 : h < 0.5 ? 0.95 : h < 0.85 ? 0.9 : 0.7;
    parts.push({ ranges: [juzRange(j)], strength, reviewedDaysAgo: Math.round(hash(j * 17) * 45) });
  }
  return snapshotOf(parts);
}

/** `describe` for the long simulations, run by `npm run test:long` (LONG=1) and skipped otherwise. */
export const describeLong = process.env.LONG ? describe : describe.skip;

/**
 * solid: every task solid. mixed: 70% solid, 20% shaky, 10% forgot. skips: mixed,
 * and a quarter of tasks skipped. partial: mixed, and only the first task of
 * each day recited. expected: as the forecast assumes.
 */
export type Pattern = 'solid' | 'mixed' | 'skips' | 'partial' | 'expected';

export type SimDay = {
  day: number;
  key: string;
  time: number;
  /** The plan as built, before any skip. */
  plan: Task[];
  /** The agenda it was built with (settled for the day), before any of the day's skips. */
  agenda: Agenda;
  /** Progress the plan was built from. */
  before: Snapshot;
  /** One row per passage (`outlookByPassage`: a passage surveyed by stretches by the stretch needing attention, else the one that comes back first). */
  outlook: Map<number, PassageOutlook>;
  /** Every row of the outlook, a stretch each for a passage surveyed by stretches (plan E8). */
  rows: PassageOutlook[];
  /** The row holding ayah `id` (`outlookAt`). */
  at: (id: number) => PassageOutlook | undefined;
  skipped: Task[];
  /** The settings the day was planned with (`settingsOn`, else `settings`). */
  settings: PlanSettings;
};

function simulateRun(opts: {
  start: Snapshot;
  settings: PlanSettings;
  days: number;
  pattern: Pattern;
  agenda?: Agenda;
  now?: number;
  /** Called with each day before it is recited. */
  onDay?: (day: SimDay) => void;
  /** Change the agenda before the day is planned (set asides, bring back). */
  edit?: (agenda: Agenda, day: number, snapshot: Snapshot, time: number) => Agenda;
  /** Days away, [first, count]: nothing is opened or recited. */
  away?: [number, number];
  /** The progress each day is planned from (lib/memory-model's eval attaches a learned `recall`). */
  prepare?: (snapshot: Snapshot, time: number) => Snapshot;
  /** Rates a task in place of the pattern (a simulated reciter's true memory). */
  rate?: (task: Task, snapshot: Snapshot, time: number, day: number, k: number) => Confidence;
  /** Told of each recitation, with progress before it. */
  recited?: (task: Task, rating: Confidence, before: Snapshot, time: number) => void;
  /** Whether day `i` is recited at all (false: the app is not opened, as a day away). Absent: every day. */
  attend?: (day: number) => boolean;
  /** Called with each day recited (its local key), as the log's days would hold it. */
  onRecited?: (key: string) => void;
  /** The settings for day `i` (a budget changed mid-run); absent: `settings` every day. */
  settingsOn?: (day: number) => PlanSettings;
  /** Plan with the reciter's attendance, as the store does (`Agenda.attendance`, audit M2). Default true. */
  attendance?: boolean;
}): { snapshot: Snapshot; agenda: Agenda } {
  let snapshot = opts.start;
  let agenda = opts.agenda ?? NO_AGENDA;
  const start = dayKey(opts.now ?? NOW);
  const recitedDays = new Set<string>();
  for (let i = 0; i < opts.days; i++) {
    const key = shiftDay(start, i);
    const time = noonOf(key);
    if (opts.away && i >= opts.away[0] && i < opts.away[0] + opts.away[1]) continue;
    if (opts.attend && !opts.attend(i)) continue;
    const settings = opts.settingsOn?.(i) ?? opts.settings;
    if (opts.prepare) snapshot = opts.prepare(snapshot, time);
    if (opts.edit) agenda = opts.edit(agenda, i, snapshot, time);
    agenda = settleAgenda(agenda, snapshot, settings, time).agenda;
    // The store sets the share as it plans the day (lib/attendance over the log's days, lighter days left out).
    if (opts.attendance !== false) {
      const paused = new Set([...pausedDays(agenda.pause)].filter((day) => !recitedDays.has(day)));
      const share = attendanceOf(recitedDays, settings.days, time, paused).share;
      if (share !== (agenda.attendance ?? 1)) agenda = { ...agenda, attendance: share };
    }
    const plan = buildPlan(snapshot, settings, time, agenda);
    const planAgenda = agenda;
    let todo = plan;
    const skipped: Task[] = [];
    if (opts.pattern === 'skips') {
      for (const [k, task] of plan.entries()) {
        if (hash(i * 11 + k) < 0.25) {
          const next = skipTask(agenda, todo, task.id, time)!;
          agenda = next.agenda;
          todo = next.plan;
          skipped.push(task);
        }
      }
    }
    if (opts.onDay) {
      const rows = passageOutlook(snapshot, settings, time, agenda);
      opts.onDay({ day: i, key, time, plan, agenda: planAgenda, before: snapshot, outlook: outlookByPassage(rows, time), rows, at: (id) => outlookAt(rows, id), skipped, settings });
    }
    if (opts.pattern === 'partial') todo = todo.slice(0, 1);
    if (todo.length) {
      recitedDays.add(key);
      opts.onRecited?.(key);
    }
    for (const [k, task] of todo.entries()) {
      const h = hash(i * 7 + k);
      const rating: Confidence = opts.rate
        ? opts.rate(task, snapshot, time, i, k)
        : opts.pattern === 'expected'
          ? expectedRating(withHeart(snapshot, heartMask(agenda.byHeart)), task, time)
          : opts.pattern === 'solid' || task.kind === 'new'
            ? 'solid'
            : h < 0.7
              ? 'solid'
              : h < 0.9
                ? 'shaky'
                : 'weak';
      opts.recited?.(task, rating, snapshot, time);
      // The settling gap in force before the review, as the store passes it (E21).
      const settle = task.kind === 'new' ? null : settleGapsFor(snapshot, settings, time, agenda, task.ranges);
      const done = applyRecitation({ snapshot, task, rating, time, startedAt: 0, day: key, settings: settings, log: [], settle });
      snapshot = done.after;
      agenda = withRecitation(agenda, { ...done, time });
    }
  }
  return { snapshot, agenda };
}

/** Review ayahs set aside on the day of `time`, and (for review) those known by heart: neither is in ordinary review. */
export function asideMask(agenda: Agenda, time: number, purpose: 'review' | 'memorize' = 'review'): Uint8Array {
  const mask = new Uint8Array(TOTAL_AYAHS + 2);
  const today = dayKey(time);
  for (const a of agenda.asides) if (a.purpose === purpose && (a.until === null || today < a.until)) mask.fill(1, a.range.start, a.range.end + 1);
  if (purpose === 'review') for (const item of agenda.byHeart?.items ?? []) for (const r of item.ranges) mask.fill(1, r.start, r.end + 1);
  return mask;
}

/**
 * True when ayah `id` is one the walk may step over on this day: not memorized,
 * set aside, recent, resting, or taken by a pulled-forward piece.
 *
 * `stepOver`: the run's exact minutes and allowance (the trace's `runLimit` and `runAllowance`), given only where the
 * step-over of E43 can happen: before the run's first passage of a run by whole surahs (walkWhole steps over a resting
 * passage only while it has taken nothing). There a resting passage costing more than the run's limit and its allowance,
 * in a surah a later passage of which is owed today, is never divided and is stepped over to what is owed.
 */
export function walkMaySkip(d: SimDay, id: number, pulled: ReadonlySet<number>, mask: Uint8Array, lapEnd = '', stepOver?: { limit: number; over: number }): boolean {
  if (d.before.state[id] !== AyahState.Memorized || mask[id] || pulled.has(id)) return true;
  // Its own row: the stretch it is in when its passage is surveyed by stretches (plan E8).
  const o = d.at(id);
  if (!o) return true;
  // Recited within FRESH_SHARE of its interval: not asked for again yet.
  const fresh = Math.floor(o.intervalDays * FRESH_SHARE);
  if (fresh > 0 && d.before.reviewedAt[id] && calendarDaysBetween(d.before.reviewedAt[id], d.time) < fresh) return true;
  // Recent and young material is the recent task's, never the walk's.
  if (o.tier === 'recent' || !!o.young || ((o.tier === 'firm' || o.tier === 'settled') && !isDueOn(o.dueDay, d.time) && o.dueDay > lapEnd)) return true;
  // Old review reads whole surahs (plan.ts walkWhole): a resting passage is passed with its surah when nothing of the
  // surah is owed today (a standard or due passage with ayahs not recited lately).
  if (!((o.tier === 'firm' || o.tier === 'settled') && !isDueOn(o.dueDay, d.time))) return false;
  if (!surahOwed(d, o.passage, mask)) return true;
  if (!stepOver || !surahOwed(d, o.passage, mask, true)) return false;
  // What the run would read of it (memorized, not set aside, not in today's pieces), at the survey's pace.
  const ranges: AyahRange[] = [];
  const { start, end } = passageRange(o.passage);
  for (let a = start; a <= end; a++) {
    if (d.before.state[a] !== AyahState.Memorized || mask[a] || pulled.has(a)) continue;
    const last = ranges[ranges.length - 1];
    if (last && last.end === a - 1) last.end = a;
    else ranges.push({ start: a, end: a });
  }
  const cost = assumedCost({ id: 'old', kind: 'old', title: '', subtitle: '', ranges, noor: 0, minutes: 0, done: false, unit: 'passage' } as Task, d.before, d.time).review.minutes * d.settings.speed.review;
  return cost > stepOver.limit + stepOver.over + 1e-9;
}

/**
 * True when some passage of the surah passage `p` is in is owed to old review today (see `walkMaySkip`); with `after`,
 * only a passage after `p`.
 */
function surahOwed(d: SimDay, p: number, mask: Uint8Array, after = false): boolean {
  const s = surahOfAyah(passageRange(p).start).n;
  const { start, end } = surahRange(s);
  // From where the walk stands when that is inside this surah, before the passage or inside it (walkWhole reads on from there).
  const walk = d.agenda.walk;
  const from = after ? p + 1 : walk && walk >= start && walk <= passageRange(p).end ? passageOfAyah(walk) : passageOfAyah(start);
  for (let q = from; q <= passageOfAyah(end); q++) {
    const range = passageRange(q);
    for (let id = range.start; id <= range.end; id++) {
      if (d.before.state[id] !== AyahState.Memorized || mask[id]) continue;
      // Its own row: a passage surveyed by stretches (plan E8) is owed when one of its stretches is.
      const o = d.at(id);
      if (!o || o.tier === 'recent' || o.young || o.byHeart) continue;
      if ((o.tier === 'firm' || o.tier === 'settled') && !isDueOn(o.dueDay, d.time)) continue;
      const fresh = Math.floor(o.intervalDays * FRESH_SHARE);
      if (!(fresh > 0 && d.before.reviewedAt[id] && calendarDaysBetween(d.before.reviewedAt[id], d.time) < fresh)) return true;
    }
  }
  return false;
}

/**
 * Each ayah's deadline (`deadlineDays` of its own outlook row; recent read as standard) on each day seen, for the
 * harnesses' "the most generous deadline it had since it was last reviewed". Kept by ayah, not by passage: a passage
 * surveyed by stretches (plan E8) holds stretches with different deadlines, and each ayah is held to its own. For a
 * passage that is one record, every ayah's deadline is the passage's, exactly as the passage-keyed history was.
 */
export function deadlineLog(): { see: (d: SimDay) => void; most: (id: number, sinceDay: number, deadline: number) => number } {
  const days: (Int16Array | undefined)[] = [];
  return {
    see: (d) => {
      const out = new Int16Array(TOTAL_AYAHS + 1);
      for (const o of d.rows) out.fill(deadlineDays(o.tier === 'recent' ? 'standard' : o.tier, o.intervalDays), o.range.start, o.range.end + 1);
      days[d.day] = out;
    },
    most: (id, sinceDay, deadline) => {
      let most = deadline;
      for (let k = Math.max(0, sinceDay); k < days.length; k++) {
        const v = days[k]?.[id];
        if (v !== undefined && v > most) most = v;
      }
      return most;
    },
  };
}

/**
 * Runs the plan day by day (`simulateRun`). Under a seed ensemble (lib/testing-ensemble, `ENSEMBLE_SEED` > 0) the run's
 * draws are offset and the starting ages jittered by the seed; otherwise exactly the single trajectory. `seed` names one
 * ensemble variation explicitly (a pin for a defect the ensemble found), whatever the environment says.
 */
export function simulate(opts: Parameters<typeof simulateRun>[0], seed = ENSEMBLE_SEED): ReturnType<typeof simulateRun> {
  noteSimulation(opts.settings.minutes, opts.days);
  if (!seed) return simulateRun(opts);
  const before = salt;
  salt = VARY_DRAWS ? seed * SALT_STEP : 0;
  try {
    return simulateRun({ ...opts, start: VARY_AGES ? jitterReviews(opts.start, seed, opts.now ?? NOW) : opts.start });
  } finally {
    salt = before;
  }
}
