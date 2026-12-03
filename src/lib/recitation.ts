import { type AyahRange, surahOfAyah, surahRange } from '@/data/quran';
import type { LogRow, ProgressRow } from '@/lib/db';
import { type Agenda, logKindOf, noorFor, type PartRating, type PlanSettings, type Task } from '@/lib/plan';
import { addSample, type PaceSample, type PaceState, sameSpeed, sampleOf, speedOf } from '@/lib/pace';
import type { Undo } from '@/lib/rewind';
import { type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState, type AyahStateValue, calendarDaysBetween, type Confidence, CONFIDENCE_STRENGTH, dayKey, SETTLED_GAP_DAYS, type SettleRun, settleGapIn, shiftDay, strengthAfter } from '@/lib/strength';

/** One row per distinct ayah in the ranges, for each one `change` returns a row for. */
export function rowsFor(ranges: AyahRange[], change: (id: number) => ProgressRow | null): ProgressRow[] {
  const rows: ProgressRow[] = [];
  const seen = new Set<number>();
  for (const { start, end } of ranges) {
    for (let id = start; id <= end; id++) {
      if (seen.has(id)) continue;
      seen.add(id);
      const row = change(id);
      if (row) rows.push(row);
    }
  }
  return rows;
}

/** Worst first: what a recitation rated part by part is logged as. */
const SEVERITY: Record<Confidence, number> = { solid: 0, shaky: 1, weak: 2 };

/** The worst of some ratings ("Forgot" over "Shaky" over "Solid"). */
export function worstRating(ratings: readonly Confidence[]): Confidence {
  return ratings.reduce<Confidence>((worst, r) => (SEVERITY[r] > SEVERITY[worst] ? r : worst), 'solid');
}

/**
 * The parts that are rated apart from the rest, kept to the task's own ayahs (a part outside the
 * task rates nothing) and to parts rated differently from the rest. Empty when none is left.
 */
export function partsWithin(task: Pick<Task, 'ranges'>, parts: readonly PartRating[] | null | undefined, rest: Confidence): PartRating[] {
  if (!parts?.length) return [];
  const out: PartRating[] = [];
  for (const part of parts) {
    if (part.rating === rest) continue;
    const ranges: AyahRange[] = [];
    for (const r of part.ranges) {
      for (const t of task.ranges) {
        const start = Math.max(r.start, t.start);
        const end = Math.min(r.end, t.end);
        if (start <= end) ranges.push({ start, end });
      }
    }
    if (ranges.length) out.push({ ranges, rating: part.rating });
  }
  return out;
}

function isComplete(snapshot: Snapshot, surah: number): boolean {
  const { start, end } = surahRange(surah);
  for (let id = start; id <= end; id++) if (snapshot.state[id] !== AyahState.Memorized) return false;
  return true;
}

/** One ayah's row as the plan reads it (the snapshot's four fields). All zero is the same as no row. */
export type Prior = { state: AyahStateValue; strength: number; reviewedAt: number; memorizedAt: number };

export const NO_PRIOR: Prior = { state: AyahState.NotStarted, strength: 0, reviewedAt: 0, memorizedAt: 0 };

export const priorOf = (snapshot: Snapshot, id: number): Prior => ({
  state: snapshot.state[id] as AyahStateValue,
  strength: snapshot.strength[id],
  reviewedAt: snapshot.reviewedAt[id],
  memorizedAt: snapshot.memorizedAt[id],
});

/**
 * What one recitation makes of one ayah, from that ayah's row alone and the settling gap in force before it
 * (`settleGap`, kept in the entry's undo: lib/strength `settleGapIn`; SETTLED_GAP_DAYS when none was kept)
 * (null: it writes nothing there).
 * The whole of a recitation's effect on progress, ayah by ayah: `applyRecitation` and the replay that
 * undoes a deleted entry (lib/rewind) both use it, so a replay is exactly what reciting gave.
 */
export function ayahAfter(prior: Prior, isNew: boolean, rating: Confidence, time: number, settleGap = SETTLED_GAP_DAYS): Prior | null {
  const known = prior.state === AyahState.Memorized;
  if (!isNew && !known) return null;
  // Lines rated "Forgot" were not learned, so they are not counted memorized and weak.
  if (isNew && !known && rating === 'weak') {
    // Material once known (marked forgotten: Memorizing, never tried since) still waits to be relearned.
    if (prior.state === AyahState.Memorizing && !prior.reviewedAt) return { state: AyahState.Memorizing, strength: 0, reviewedAt: 0, memorizedAt: 0 };
    // Never learned: still new, with the try kept in `last_reviewed_at` (see `Task.retry`). The
    // next new lesson begins with them again, as they are the first lines still to learn.
    return { state: AyahState.NotStarted, strength: 0, reviewedAt: time, memorizedAt: 0 };
  }
  return {
    state: AyahState.Memorized,
    strength: known ? strengthAfter(prior.strength, rating, calendarDaysBetween(prior.reviewedAt, time), settleGap) : CONFIDENCE_STRENGTH[rating],
    reviewedAt: time,
    memorizedAt: known ? prior.memorizedAt : time,
  };
}

export type Recitation = {
  rows: ProgressRow[];
  entry: LogRow;
  /** The task as it should be saved in today's plan. */
  doneTask: Task;
  after: Snapshot;
  /** Surahs this recitation completed, whose emblems are now earned. */
  newEmblems: number[];
  /** The pace sample this timed recitation gave, or null (untimed, or rejected as implausible: see lib/pace). */
  sample: PaceSample | null;
  /** The pace model with that sample, or null when there is none. Save it as the `pace` setting. */
  pace: PaceState | null;
  /** Plan settings with the speeds the new pace model gives, or null when they do not change. */
  tunedSettings: PlanSettings | null;
  /** Old review only: the ayah the review walk continues from now (save it as the agenda's `walk`); else null. */
  walk: number | null;
  /**
   * A day's part of a long ayah: the agenda's `longAyah` afterwards (null once the last part is
   * recited and the ayah is memorized); undefined when this recitation does not touch it.
   */
  longAyah: Agenda['longAyah'] | undefined;
  /**
   * Memorized ayahs this recitation rated Shaky or Forgot (and wrote): by heart over any of them ends
   * (`withRecitation`), whatever strength the rating left (a Shaky on firm material keeps 0.9).
   */
  belowSolid: AyahRange[];
  /** The settling gaps this recitation applied (`settle` input, for the rows it wrote): keep them in its undo (`recitationUndo`). */
  settle: SettleRun[];
};

/**
 * Everything a finished recitation changes, worked out without touching storage
 * or state. `time` is when it finished and `startedAt` when it began (0 if
 * unknown; it decides the day only). `seconds` is the active time the reciter
 * timed (pauses and time away left out), or null when they chose not to time
 * it: only a timed recitation teaches the pace model.
 */
export function applyRecitation(input: {
  snapshot: Snapshot;
  task: Task;
  rating: Confidence;
  time: number;
  startedAt: number;
  day: string;
  settings: PlanSettings;
  log: LogRow[];
  seconds?: number | null;
  pace?: PaceState | null;
  /**
   * Parts rated apart ("Which parts?"): their ayahs move by their own rating, the rest of the task
   * by `rating`. The log and the task keep the worst as the overall rating. Absent: one rating for all.
   */
  parts?: PartRating[] | null;
  /**
   * A long ayah's last part: the earlier parts' ratings (`longAyahRatings`, from the log's undo records). The ayah is
   * memorized at the worst of every part's rating (PLAN §7.7, D-K), which the log and the task then keep as the
   * recitation's rating (so a replay through `ayahAfter` gives the same row). Noor stays the last part's own.
   */
  partRatings?: readonly Confidence[] | null;
  /**
   * The settling gap in force before this review (lib/plan `settleGapsFor`, from the plan as it stands): kept in the
   * entry's undo (`Recitation.settle`). Absent: SETTLED_GAP_DAYS, never more generous than before.
   */
  settle?: readonly SettleRun[] | null;
}): Recitation {
  const { snapshot, task, time, day, settings } = input;
  const parts = partsWithin(task, input.parts, input.rating);
  // Each ayah's own rating: the first part naming it, else the rest's.
  const ratingOf = (id: number): Confidence => parts.find((p) => p.ranges.some((r) => r.start <= id && id <= r.end))?.rating ?? input.rating;
  // What the recitation counts as overall (noor, the log, the pace sample): the worst of what was rated.
  // The rest's rating counts only when some ayah is left to it.
  let restUsed = !parts.length;
  for (const r of task.ranges) for (let id = r.start; id <= r.end && !restUsed; id++) if (!parts.some((p) => p.ranges.some((q) => q.start <= id && id <= q.end))) restUsed = true;
  const own = worstRating([...(restUsed ? [input.rating] : []), ...parts.map((p) => p.rating)]);

  // A long ayah's part (PLAN §7.7, D-K): a part rated Forgot is logged and repeats next time (the record does not
  // move, nothing is written); a part before the last is recited, credited and logged, not yet memorized; the last
  // part memorizes the ayah at the worst of every part's rating.
  const longPart = task.kind === 'new' && task.part !== undefined;
  const forgotPart = longPart && own === 'weak';
  const lastPart = longPart && !forgotPart && task.part!.index >= task.part!.of;
  const rating = lastPart && input.partRatings?.length ? worstRating([own, ...input.partRatings.filter((r) => r !== 'weak')]) : own;
  const inPart = longPart && !lastPart;
  const isNew = task.kind === 'new';
  const rows = inPart
    ? []
    : rowsFor(task.ranges, (id) => {
        const next = ayahAfter(priorOf(snapshot, id), isNew, lastPart ? rating : ratingOf(id), time, settleGapIn(input.settle, id));
        return next ? { ayah_id: id, state: next.state, strength: next.strength, last_reviewed_at: next.reviewedAt, memorized_at: next.memorizedAt, updated_at: time } : null;
      });
  const earned = noorFor(task, own);
  const entry: LogRow = { day, kind: logKindOf(task), title: task.title, rating, noor: earned, at: time };
  const doneTask: Task = { ...task, done: true, rating, earned, ...(parts.length ? { parts, restRating: input.rating } : {}) };
  const after = withRows(snapshot, rows);
  const belowSolid: AyahRange[] = [];
  for (const row of rows) {
    const id = row.ayah_id;
    if (snapshot.state[id] !== AyahState.Memorized || ratingOf(id) === 'solid') continue;
    const last = belowSolid[belowSolid.length - 1];
    if (last && last.end === id - 1) last.end = id;
    else belowSolid.push({ start: id, end: id });
  }

  // A surah is newly complete if this recitation filled its last gap.
  const touched = new Set(rows.map((row) => surahOfAyah(row.ayah_id).n));
  const newEmblems = [...touched].filter((surah) => isComplete(after, surah) && !isComplete(snapshot, surah));

  // A timed recitation is a pace sample; the plan's speeds follow the model from the next build.
  const sample = input.pace ? sampleOf({ task, snapshot, now: time, seconds: input.seconds ?? null, rating }) : null;
  const pace = sample && input.pace ? addSample(input.pace, sample) : null;
  const speed = pace ? speedOf(pace) : null;
  const tunedSettings = speed && !sameSpeed(speed, settings.speed) ? { ...settings, speed } : null;

  const walk = task.kind === 'old' && task.resume ? task.resume : null;
  const longAyah: Agenda['longAyah'] | undefined =
    !longPart || forgotPart ? undefined : inPart ? { ayah: task.part!.ayah, parts: task.part!.of, done: task.part!.index } : null;
  // The gaps that applied to what was written, for the undo record (a replay reads them back).
  const settle = rows.length && input.settle?.length ? input.settle.filter(([a, b]) => rows.some((r) => a <= r.ayah_id && r.ayah_id <= b)).map((r): SettleRun => [r[0], r[1], r[2]]) : [];
  return { rows, entry, doneTask, after, newEmblems, sample, pace, tunedSettings, walk, longAyah, belowSolid, settle };
}

/**
 * A long ayah's earlier parts' ratings, from the log's undo records (PLAN §7.7: no new field): for each part an
 * entry moved the record to, the latest such entry's rating. An entry rated Forgot never moved it (since D-K); one
 * from an older version that did is passed over, so a legacy Forgot never keeps the ayah from being memorized.
 */
export function longAyahRatings(undos: readonly { at: number; undo: Pick<Undo, 'p' | 'l'> | null }[], ayah: number): Confidence[] {
  const latest = new Map<number, { at: number; r: Confidence }>();
  for (const { at, undo } of undos) {
    const after = undo?.l?.[1];
    const r = undo?.p?.r;
    if (!after || after.ayah !== ayah || !r || r === 'weak') continue;
    const was = latest.get(after.done);
    if (!was || at >= was.at) latest.set(after.done, { at, r });
  }
  return [...latest.values()].map((x) => x.r);
}

/**
 * Which day a recitation belongs to: the day it began (or finished, if the start
 * is unknown). `inMemory` is true when the plan in memory was built for that day,
 * so it can be credited directly; otherwise that day's saved plan must be loaded.
 */
export function resolveRecitationDay(input: { startedAt: number; time: number; planDay: string | null; floor?: string | null }): {
  day: string;
  inMemory: boolean;
} {
  const today = dayKey(input.time);
  const began = dayKey(input.startedAt || input.time);
  // Only a recitation begun yesterday (one that ran past midnight) is credited to its start
  // day. Anything older, or after now (a screen left open for days, a clock set back), counts
  // for today: reaching further back would reopen days whose streak and freezes are settled.
  const found = began === today || began === shiftDay(today, -1) ? began : today;
  // The clock set back by hand (lib/travel `floorDay`): never earlier than the day the phone had already reached.
  const day = input.floor && found < input.floor ? input.floor : found;
  return { day, inMemory: day === input.planDay };
}
