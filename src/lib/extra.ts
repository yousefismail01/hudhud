/**
 * "Do more" and "Memorize now": a task added to today's plan when the reciter asks
 * for it. Pure; the store saves the plan.
 *
 * - **New lines, whenever wanted** ("Memorize now", and "More new lines" once the
 *   day is done): the next new lines as a day's new work would give them, relearning
 *   first, sized as a normal day's new work (`sessionNew` in lib/plan). Not limited
 *   by a count, by review still pending, by held or slowed new work, by a skip, by
 *   "Today only", a lighter day or a rest day: wanting to memorize is never
 *   refused. While a new task of today's is still pending, that is the one to
 *   recite (`pendingNew`), so nothing is offered twice. A reciter only keeping
 *   what they know (or whose chosen juz are done) gets the next lines in their
 *   direction; the goal itself is untouched.
 * - **More review**, once nothing of the day is pending: the next stretch of the
 *   walk (the old review a fresh day would build now), or the weakest slipping
 *   passage (its rescue), or, with nothing due, what the next day with review due
 *   would begin with. At most MAX_EXTRAS a day, and not for a kind skipped today
 *   or against "Only new lines".
 *
 * An extra lives in today's saved plan as a task of its kind with its own id
 * (`extra-1`, `extra-2`…: EXTRA_PREFIX), flagged `extra`. The four kinds keep
 * their ids and their rule of one a day: `rebuildPlan` never builds a second
 * of a kind, and keeps extras exactly as they are, done or not. Recited, an
 * extra is credited as any task of its kind: noor, progress, the walk (an old
 * review's `resume`), a long ayah's parts, the streak and History (the log
 * row is its kind's). Tomorrow simply continues from where it left off,
 * because nothing else moved.
 */
import { type Agenda, buildPlan, EXTRA_PREFIX, NO_AGENDA, nextExtraId, passageOutlook, type PlanSettings, sessionNew, type Task } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { keptTask } from '@/lib/stopped';
import { dayKey, weekdayOf } from '@/lib/strength';

/** Extra review a day at most: enough to say yes to a good day, not a second plan. New lines have no count. */
export const MAX_EXTRAS = 2;

export type ExtraKind = 'new' | 'review';

export type ExtraChoices = {
  /** The task each choice would add, or null when it is not offered. */
  new: Task | null;
  review: Task | null;
  /** Extra review still allowed today. */
  left: number;
  /** A new task of today's still pending: "Memorize now" opens it (nothing new is added while it waits). */
  pendingNew?: Task | null;
};

const NONE: ExtraChoices = { new: null, review: null, left: 0, pendingNew: null };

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

/** The new lines a session would give now, or null. A goal with nothing left in it falls back to everything, in the reciter's direction. */
function nextNew(snapshot: Snapshot, settings: PlanSettings, now: number, plan: Task[], agenda: Agenda): Task | null {
  return sessionNew(snapshot, settings, now, agenda, plan) ?? (settings.goal === 'all' ? null : sessionNew(snapshot, { ...settings, goal: 'all' }, now, agenda, plan));
}

/** What can be added now, given today's plan as it stands. */
export function extraChoices(snapshot: Snapshot, settings: PlanSettings, now: number, plan: Task[], agenda: Agenda = NO_AGENDA): ExtraChoices {
  if (settings.hifz === false) return NONE;
  const today = dayKey(now);
  // New lines: any time. While today's new lines wait, those are the ones to recite.
  const pendingNew = plan.find((t) => t.kind === 'new' && !t.done) ?? null;
  const fresher = pendingNew ? null : nextNew(snapshot, settings, now, plan, agenda);
  const left = MAX_EXTRAS - plan.filter((t) => t.extra && !t.logged && !t.chosen && t.kind !== 'new').length;
  // Review: only once nothing (not even an extra) is pending, and at most MAX_EXTRAS.
  if (plan.some((t) => !t.done) || left <= 0) return { new: fresher, review: null, left: Math.max(0, left), pendingNew };
  const skipped = agenda.skipped.day === today ? agenda.skipped.tasks.map((t) => t.kind) : [];
  const only = agenda.only && agenda.only.day === today ? agenda.only.keep : null;
  // The day a fresh build would give now, as tomorrow's first would be: today's skips and "Today only" left out.
  const open: Agenda = { ...agenda, skipped: { day: '', tasks: [] }, only: null };
  const fresh = buildPlan(snapshot, activeOn(settings, today), now, open);
  // What was recited today is held out (owner D-C, 2026-12-03; E7): a fresh build reads a surah the run has entered
  // whole, today's own recitation included. Repeating it stays possible by choosing it (Recite now), never by default.
  const recited = new Set(plan.filter((t) => t.done).flatMap((t) => t.ranges.flatMap((r) => Array.from({ length: r.end - r.start + 1 }, (_, k) => r.start + k))));
  const unrecited = (task: Task | null): Task | null => {
    if (!task) return null;
    const keep = new Set<number>();
    for (const r of task.ranges) for (let id = r.start; id <= r.end; id++) if (!recited.has(id)) keep.add(id);
    return keptTask(task, keep, snapshot);
  };
  // Review already recited today is not asked for again early: the next due stretch is only for a day with none.
  const review = unrecited(reviewOf(fresh)) ?? (plan.some((t) => t.done && t.kind !== 'new') ? null : unrecited(nextReview(snapshot, settings, now, open)));
  const offerReview = !!review && !skipped.includes(review.kind) && only !== 'new';
  return { new: fresher, review: offerReview ? review : null, left, pendingNew };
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
  const { skippedTimes: _times, holdsNew: _held, holdsRelearn: _relearn, slowed: _slowed, ...rest } = chosen;
  const task: Task = { ...rest, id: nextExtraId(plan), extra: true, done: false };
  return { plan: [...plan, task], task };
}
