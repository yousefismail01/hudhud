/**
 * How a task looks wherever it is shown (Today, Recite, Week ahead, History):
 * its label, its colour and its art. Relearning is new work in the engine but
 * not to the reciter: it is forgotten material coming back, so it takes coral
 * (forgot) and its own label, never gold (new).
 *
 * And the task's marks: a word or two for each thing the engine flagged
 * (overdue, back early, skipped, catching up, new held, halved). The reasons
 * sit in the "Why?" sheet.
 */
import type { SFSymbol } from 'expo-symbols';

import type { Task, TaskKind } from '@/lib/plan';
import { portionTitle, SKIP_FLAG_AFTER } from '@/lib/plan';
import type { ArtName } from '@/ui/art';
import { READ_LOG } from '@/lib/khatm';
import { readArt } from '@/ui/art';
import { type HueName, kindHue, readHue } from '@/ui/tokens';

export type Look = { label: string; tone: HueName; art: ArtName };

const LOOK: Record<TaskKind, Look> = {
  new: { label: 'New ayahs', tone: kindHue.new, art: 'newMemorization' },
  recent: { label: 'Recent review', tone: kindHue.recent, art: 'recentReview' },
  old: { label: 'Old review', tone: kindHue.old, art: 'oldReview' },
  rescue: { label: 'Rescue', tone: kindHue.rescue, art: 'rescue' },
};
export const RELEARN: Look = { label: 'Relearn', tone: 'coral', art: 'newMemorization' };
/** Reading a khatm: its own label and colour, never a memorization one. */
export const READING: Look = { label: 'Reading', tone: readHue, art: readArt };

type Shown = Pick<Task, 'kind'> & Partial<Pick<Task, 'relearn'>>;

export function lookOf(task: Shown): Look {
  return task.kind === 'new' && task.relearn ? RELEARN : LOOK[task.kind];
}

/** A logged recitation's look. Logs written as 'relearn' read as relearning; anything unknown as old review. */
export function lookOfKind(kind: string): Look {
  if (kind === 'relearn') return RELEARN;
  if (kind === READ_LOG) return READING;
  return (LOOK as Record<string, Look>)[kind] ?? LOOK.old;
}

/**
 * The task's own title without the new lines that follow it ("Al-Mulk 1–5", not "Al-Mulk 1–5, then …"). Named
 * from the task's own ranges, never cut out of the composed title: new lines named apart ("Al-Qari'ah, then
 * Al-Fatihah 1–3") hold ", then " themselves, and cutting at it named new lines as relearning (E18).
 */
export function mainTitle(task: Pick<Task, 'title' | 'then' | 'ranges'>): string {
  if (!task.then) return task.title;
  const own = mainRanges(task);
  return own.length && own !== task.ranges ? portionTitle(own) : task.title;
}

/**
 * The card's short name for what a task covers: its first stretch, and how many more after it
 * ("Al-Baqarah 1–20 +3 more"). The task's sheet lists them all. Named from the ranges, never the stored
 * title: a plan saved before a surah's spelling changed keeps the old name in its title (Q-036).
 */
export function shortTitle(task: Pick<Task, 'title' | 'then' | 'ranges'>, titleOf: (ranges: Task['ranges']) => string): string {
  const ranges = mainRanges(task);
  if (!ranges.length) return mainTitle(task);
  if (ranges.length === 1) return titleOf(ranges);
  return `${titleOf([ranges[0]])} +${ranges.length - 1} more`;
}

/**
 * Start, said for what it starts. A long ayah spread over days (`part`) is the one piece of work that is
 * kept half done from one day to the next: after its first day it continues.
 */
export function startWord(task: Pick<Task, 'kind' | 'relearn' | 'part'>): string {
  if (task.kind === 'new') return task.relearn ? 'Start relearning' : task.part && task.part.index > 1 ? 'Continue memorizing' : 'Start memorizing';
  return 'Start review';
}

/** How far a long ayah's days have come, before today's: 1 of 4 done on its second day. Null for any other task. */
export function partProgress(task: Pick<Task, 'part'>): { done: number; of: number } | null {
  if (!task.part || task.part.of < 2) return null;
  return { done: Math.max(0, Math.min(task.part.of, task.part.index - 1)), of: task.part.of };
}

/** Each kind's symbol, wherever a task is a row or a small mark: never the only thing that tells kinds apart (the label is beside it). */
const SYMBOL: Record<TaskKind, SFSymbol> = { old: 'books.vertical', recent: 'clock.arrow.circlepath', new: 'sparkles', rescue: 'cross.case' };
const RELEARN_SYMBOL: SFSymbol = 'arrow.counterclockwise';
export const READING_SYMBOL: SFSymbol = 'book';
export function symbolOf(task: Shown): SFSymbol {
  return task.kind === 'new' && task.relearn ? RELEARN_SYMBOL : SYMBOL[task.kind];
}

/** The task's own ranges without the new lines that follow (`then`), for its page reference and place. */
export function mainRanges(task: Pick<Task, 'ranges' | 'then'>): Task['ranges'] {
  if (!task.then) return task.ranges;
  const after = task.then.ranges;
  const own = task.ranges.filter((r) => !after.some((t) => t.start <= r.end && t.end >= r.start));
  return own.length ? own : task.ranges;
}

/**
 * The stretches as they are recited and heard: an old review in its reading order (its pieces, as its title names
 * them: a wrapped run, then the pieces from before it), anything else in mushaf order. Playback follows this
 * (E2, E17); the pages shown stay in mushaf order.
 */
export function heardStretches(task: Pick<Task, 'kind' | 'ranges' | 'then' | 'pieces'>): Task['ranges'] {
  if (task.kind === 'old' && task.pieces?.length) return task.pieces.flatMap((p) => p.ranges);
  const main = mainRanges(task);
  return [...main, ...(task.then?.ranges ?? [])].sort((a, b) => a.start - b.start);
}

/** "Then new: Al-Mulk 6–9 · 4 min", the second line of a relearning task that goes on into new lines. */
export function thenLine(task: Pick<Task, 'then'>): string | null {
  if (!task.then) return null;
  return `Then new: ${task.then.title} · ${Math.max(1, Math.round(task.then.minutes))} min`;
}

export type Mark = { word: string; tone: HueName; /** As VoiceOver says it, when the word holds a symbol. */ spoken?: string };

/**
 * The engine's flags as small marks, most pressing first. `paused` is the day's
 * status: new work held for repair, shown on a review task because there is
 * no new task to carry it.
 */
export function marksOf(task: Task, extra: { newPaused?: boolean; behind?: number } = {}): Mark[] {
  const marks: Mark[] = [];
  // Catching up says how much: the sections late now (`status.behind`), when known.
  const behind = extra.behind ?? 0;
  const lateWord = behind > 0 ? `${behind} overdue` : null;
  if ((task.skippedTimes ?? 0) >= SKIP_FLAG_AFTER) marks.push({ word: `Skipped ${task.skippedTimes}×`, spoken: `Skipped ${task.skippedTimes} times`, tone: 'coral' });
  if (task.holdsNew) marks.push({ word: task.holdsRelearn ? 'Relearn waits' : 'New waits', tone: 'coral' });
  else if (task.catchUp) marks.push({ word: lateWord ?? 'Catching up', tone: 'coral' });
  if (task.overdue && !(task.catchUp && lateWord)) marks.push({ word: lateWord ?? 'Overdue', tone: 'coral' });
  if (task.returnedEarly?.length) marks.push({ word: 'Back early', tone: 'blue' });
  // A class's teacher set this (lib/assigned): one small mark; the "Why?" sheet names the class.
  if (task.assigned) marks.push({ word: 'Assigned', tone: 'blue' });
  if (task.slowed === 'halved') marks.push({ word: 'Halved', tone: 'sand' });
  if (extra.newPaused) marks.push({ word: 'New paused', tone: 'sand' });
  return marks;
}
