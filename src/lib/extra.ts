/**
 * "Do more": once the day's plan is done, one more task for today only, from
 * what the next day would ask for first. Pure; the store saves the plan.
 *
 * - "More new lines" is the next new portion, sized as a normal day's (the new
 *   task a fresh day would build now, after today's recitations).
 * - "More review" is the next stretch of the walk, from where today's review
 *   stopped (the old review a fresh day would build now), or, with no older
 *   material due, the weakest slipping passage (its rescue).
 *
 * An extra lives in today's saved plan as a task of its kind with its own id
 * (`extra-1`, `extra-2`: EXTRA_PREFIX), flagged `extra`. The four kinds keep
 * their ids and their rule of one a day: `rebuildPlan` never builds a second
 * of a kind, and keeps extras exactly as they are, done or not. Recited, an
 * extra is credited as any task of its kind: noor, progress, the walk (an old
 * review's `resume`), a long ayah's parts, the streak and History (the log
 * row is its kind's). Tomorrow simply continues from where it left off,
 * because nothing else moved.
 *
 * Not offered while anything of today's plan is pending, while forgotten
 * material is being relearned or new work is held for late review (no new
 * lines then), for a reciter only keeping what they know (no new lines), or
 * for a kind skipped today. At most MAX_EXTRAS a day.
 */
import { type Agenda, buildPlan, EXTRA_PREFIX, NO_AGENDA, type PlanSettings, type Task } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { dayKey } from '@/lib/strength';

/** Extras a day at most: enough to say yes to a good day, not a second plan. */
export const MAX_EXTRAS = 2;

export type ExtraKind = 'new' | 'review';

export type ExtraChoices = {
  /** The task each choice would add, or null when it is not offered. */
  new: Task | null;
  review: Task | null;
  /** Extras still allowed today. */
  left: number;
};

const NONE: ExtraChoices = { new: null, review: null, left: 0 };

/** True for an extra's id ("extra-1"). */
export const isExtraId = (id: string) => id.startsWith(EXTRA_PREFIX);

/** What "Do more" can offer now, given today's plan as it stands. */
export function extraChoices(snapshot: Snapshot, settings: PlanSettings, now: number, plan: Task[], agenda: Agenda = NO_AGENDA): ExtraChoices {
  if (settings.hifz === false) return NONE;
  const today = dayKey(now);
  // Only once the day is done: something recited, and nothing (not even an extra) pending.
  if (!plan.some((t) => t.done) || plan.some((t) => !t.done)) return NONE;
  const left = MAX_EXTRAS - plan.filter((t) => t.extra).length;
  if (left <= 0) return { ...NONE, left: 0 };
  const skipped = agenda.skipped.day === today ? agenda.skipped.tasks.map((t) => t.kind) : [];
  const only = agenda.only && agenda.only.day === today ? agenda.only.keep : null;
  // The day a fresh build would give now, as tomorrow's first would be: today's skips and "Today only" left out.
  const fresh = buildPlan(snapshot, settings, now, { ...agenda, skipped: { day: '', tasks: [] }, only: null });
  const oldTask = fresh.find((t) => t.kind === 'old');
  const held = !!oldTask?.holdsNew;
  const newTask = fresh.find((t) => t.kind === 'new');
  const review = oldTask ?? fresh.find((t) => t.kind === 'rescue') ?? null;
  const offerNew = !!newTask && !newTask.relearn && !held && (settings.goal !== 'keep' || !!agenda.goals?.some((g) => !g.met)) && !skipped.includes('new') && only !== 'review';
  const offerReview = !!review && !skipped.includes(review.kind) && only !== 'new';
  return { new: offerNew ? newTask! : null, review: offerReview ? review : null, left };
}

/**
 * Today's plan with the chosen extra added at its end, pending, under the next
 * extra id; null when that choice is not offered. Flags that speak of the day's
 * plan (skipped days running, held new work) are not carried.
 */
export function addExtra(snapshot: Snapshot, settings: PlanSettings, now: number, plan: Task[], agenda: Agenda, kind: ExtraKind): { plan: Task[]; task: Task } | null {
  const choices = extraChoices(snapshot, settings, now, plan, agenda);
  const chosen = kind === 'new' ? choices.new : choices.review;
  if (!chosen) return null;
  const { skippedTimes: _times, holdsNew: _held, holdsRelearn: _relearn, ...rest } = chosen;
  const task: Task = { ...rest, id: `${EXTRA_PREFIX}${plan.filter((t) => t.extra).length + 1}`, extra: true, done: false };
  return { plan: [...plan, task], task };
}
