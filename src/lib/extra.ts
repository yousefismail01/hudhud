/**
 * "Do more": once nothing of the day's plan is pending, one more task for
 * today only, from what the next day would ask for first. Pure; the store
 * saves the plan. A day with nothing planned (nothing due, a rest day) is such
 * a day too: the reciter can always start a session ("Start a session").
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
 * lines then), or for a kind skipped today. At most MAX_EXTRAS a day. A
 * reciter only keeping what they know (or whose chosen juz are done) is
 * offered new lines too, the next in their direction: wanting to memorize
 * now is never refused, and the goal is not changed by it.
 *
 * On a rest day the fresh day is built as if today were an active day. When
 * no review is due today (everything resting within its time), "More review"
 * is what the next day with review due would begin with: the same stretch,
 * recited early, so the plan simply finds it fresh when that day comes.
 */
import { type Agenda, buildPlan, EXTRA_PREFIX, NO_AGENDA, passageOutlook, type PlanSettings, type Task } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { dayKey, weekdayOf } from '@/lib/strength';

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

/** Local noon on a YYYY-MM-DD day. */
function noonOf(key: string): number {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day, 12).getTime();
}

/** The settings with `day`'s weekday switched on: a rest day planned as an active one. */
function activeOn(settings: PlanSettings, day: string): PlanSettings {
  const weekday = weekdayOf(day);
  return settings.days[weekday] !== false ? settings : { ...settings, days: settings.days.map((on, i) => (i === weekday ? true : on)) };
}

const reviewOf = (tasks: Task[]) => tasks.find((t) => t.kind === 'old') ?? tasks.find((t) => t.kind === 'rescue') ?? null;

/** With no review due today: the review the next day with any due would begin with, or null when nothing is memorized. */
function nextReview(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda): Task | null {
  const today = dayKey(now);
  let next = '';
  for (const p of passageOutlook(snapshot, settings, now, agenda)) if (!p.byHeart && p.dueDay > today && (!next || p.dueDay < next)) next = p.dueDay;
  if (!next) return null;
  return reviewOf(buildPlan(snapshot, activeOn(settings, next), noonOf(next), agenda));
}

/** What "Do more" can offer now, given today's plan as it stands. */
export function extraChoices(snapshot: Snapshot, settings: PlanSettings, now: number, plan: Task[], agenda: Agenda = NO_AGENDA): ExtraChoices {
  if (settings.hifz === false) return NONE;
  const today = dayKey(now);
  // Only while nothing (not even an extra) is pending: the day done, or a day with nothing planned.
  if (plan.some((t) => !t.done)) return NONE;
  const left = MAX_EXTRAS - plan.filter((t) => t.extra).length;
  if (left <= 0) return { ...NONE, left: 0 };
  const skipped = agenda.skipped.day === today ? agenda.skipped.tasks.map((t) => t.kind) : [];
  const only = agenda.only && agenda.only.day === today ? agenda.only.keep : null;
  // The day a fresh build would give now, as tomorrow's first would be: today's skips and "Today only" left out.
  const open: Agenda = { ...agenda, skipped: { day: '', tasks: [] }, only: null };
  const fresh = buildPlan(snapshot, activeOn(settings, today), now, open);
  const oldTask = fresh.find((t) => t.kind === 'old');
  const held = !!oldTask?.holdsNew;
  // A reciter with nothing left to learn in their goal (only keeping, their juz done) may still want new lines now:
  // the next ones in their direction, as a goal of everything would give. One session; the goal itself is untouched.
  const newTask = fresh.find((t) => t.kind === 'new') ?? (settings.goal === 'all' ? undefined : buildPlan(snapshot, { ...activeOn(settings, today), goal: 'all' }, now, open).find((t) => t.kind === 'new'));
  // Review already recited today is not asked for again early: the next due stretch is only for a day with none.
  const review = reviewOf(fresh) ?? (plan.some((t) => t.done && t.kind !== 'new') ? null : nextReview(snapshot, settings, now, open));
  const offerNew = !!newTask && !newTask.relearn && !held && !skipped.includes('new') && only !== 'review';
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
