import { type AyahRange, surahOfAyah, surahRange } from '@/data/quran';
import type { LogRow, ProgressRow } from '@/lib/db';
import { type Agenda, logKindOf, noorFor, type PlanSettings, type Task } from '@/lib/plan';
import { type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween, type Confidence, CONFIDENCE_STRENGTH, dayKey, shiftDay, strengthAfter } from '@/lib/strength';

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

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

function isComplete(snapshot: Snapshot, surah: number): boolean {
  const { start, end } = surahRange(surah);
  for (let id = start; id <= end; id++) if (snapshot.state[id] !== AyahState.Memorized) return false;
  return true;
}

export type Recitation = {
  rows: ProgressRow[];
  entry: LogRow;
  /** The task as it should be saved in today's plan. */
  doneTask: Task;
  after: Snapshot;
  /** Surahs this recitation completed, whose emblems are now earned. */
  newEmblems: number[];
  /** Plan settings with the speeds nudged towards this recitation's pace, or null for no change. */
  tunedSettings: PlanSettings | null;
  /** Old review only: the ayah the review walk continues from now (save it as the agenda's `walk`); else null. */
  walk: number | null;
  /**
   * A day's part of a long ayah: the agenda's `longAyah` afterwards (null once the last part is
   * recited and the ayah is memorized); undefined when this recitation does not touch it.
   */
  longAyah: Agenda['longAyah'] | undefined;
};

/**
 * Everything a finished recitation changes, worked out without touching storage
 * or state. `time` is when it finished and `startedAt` when it began (0 if unknown).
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
}): Recitation {
  const { snapshot, task, rating, time, startedAt, day, settings } = input;

  // A part of a long ayah before its last: recited, credited and logged, but not yet memorized.
  const inPart = task.kind === 'new' && task.part !== undefined && task.part.index < task.part.of;
  const rows = inPart ? [] : rowsFor(task.ranges, (id) => {
    const known = snapshot.state[id] === AyahState.Memorized;
    if (task.kind !== 'new' && !known) return null;
    // Lines rated "Forgot" were not learned, so they are not counted memorized and weak.
    if (task.kind === 'new' && !known && rating === 'weak') {
      // Material once known (marked forgotten: Memorizing, never tried since) still waits to be relearned.
      if (snapshot.state[id] === AyahState.Memorizing && !snapshot.reviewedAt[id]) {
        return { ayah_id: id, state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: time };
      }
      // Never learned: still new, with the try kept in `last_reviewed_at` (see `Task.retry`). The
      // next new lesson begins with them again, as they are the first lines still to learn.
      return { ayah_id: id, state: AyahState.NotStarted, strength: 0, last_reviewed_at: time, memorized_at: 0, updated_at: time };
    }
    return {
      ayah_id: id,
      state: AyahState.Memorized,
      strength: known
        ? strengthAfter(snapshot.strength[id], rating, calendarDaysBetween(snapshot.reviewedAt[id], time))
        : CONFIDENCE_STRENGTH[rating],
      last_reviewed_at: time,
      memorized_at: known ? snapshot.memorizedAt[id] : time,
      updated_at: time,
    };
  });
  const earned = noorFor(task, rating);
  const entry: LogRow = { day, kind: logKindOf(task), title: task.title, rating, noor: earned, at: time };
  const doneTask: Task = { ...task, done: true, rating, earned };
  const after = withRows(snapshot, rows);

  // A surah is newly complete if this recitation filled its last gap.
  const touched = new Set(rows.map((row) => surahOfAyah(row.ayah_id).n));
  const newEmblems = [...touched].filter((surah) => isComplete(after, surah) && !isComplete(snapshot, surah));

  // Nudge the assumed speeds towards how long this really took. Very short
  // times are taps without a recitation, so they are ignored.
  let tunedSettings: PlanSettings | null = null;
  const seconds = startedAt ? (time - startedAt) / 1000 : 0;
  if (task.minutes && seconds >= 20) {
    const ratio = clamp(seconds / 60 / task.minutes, 0.5, 2);
    const key = task.kind === 'new' ? 'fresh' : 'review';
    tunedSettings = {
      ...settings,
      speed: { ...settings.speed, [key]: clamp(settings.speed[key] * (0.7 + 0.3 * ratio), 0.5, 2.5) },
    };
  }

  const walk = task.kind === 'old' && task.resume ? task.resume : null;
  const longAyah: Agenda['longAyah'] | undefined =
    task.kind !== 'new' || !task.part ? undefined : inPart ? { ayah: task.part.ayah, parts: task.part.of, done: task.part.index } : null;
  return { rows, entry, doneTask, after, newEmblems, tunedSettings, walk, longAyah };
}

/**
 * Which day a recitation belongs to: the day it began (or finished, if the start
 * is unknown). `inMemory` is true when the plan in memory was built for that day,
 * so it can be credited directly; otherwise that day's saved plan must be loaded.
 */
export function resolveRecitationDay(input: { startedAt: number; time: number; planDay: string | null }): {
  day: string;
  inMemory: boolean;
} {
  const today = dayKey(input.time);
  const began = dayKey(input.startedAt || input.time);
  // Only a recitation begun yesterday (one that ran past midnight) is credited to its start
  // day. Anything older, or after now (a screen left open for days, a clock set back), counts
  // for today: reaching further back would reopen days whose streak and freezes are settled.
  const day = began === today || began === shiftDay(today, -1) ? began : today;
  return { day, inMemory: day === input.planDay };
}
