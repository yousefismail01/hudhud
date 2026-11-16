/**
 * What the reciter said matters to them ("Anything else you want?" in setup,
 * "What matters" in Settings), turned into a few small, named adjustments to
 * the plan. Pure. `plan.ts` reads `leversOf(settings.motives)` inside its one
 * allocation, so the daily build, the projection (`projectFinish`,
 * `summarizePlan`) and `minutesNeeded()` all cost the plan the same way.
 *
 * With no motives every lever is neutral and the plan is exactly what it was.
 * Values saved by older setups ('prayer', 'teacher') are kept but read as
 * nothing: they asked for features the app does not have yet.
 */
import type { PlanSettings } from '@/lib/plan';
import { shiftDay, weekdayOf } from '@/lib/strength';

export type Motive = 'habit' | 'forgetting' | 'weak' | 'date' | 'steady';

/** The motives the app acts on, in the order they are asked. */
export const MOTIVES: readonly Motive[] = ['habit', 'forgetting', 'weak', 'date', 'steady'];

/** How each is asked, in setup and in Settings alike. */
export const MOTIVE_LABEL: Record<Motive, string> = {
  habit: 'Build a daily habit',
  forgetting: 'Stop forgetting old parts',
  weak: 'Fix my weak spots',
  date: 'Finish by a certain date',
  steady: 'Go at a pace I can keep',
};

/**
 * "Stop forgetting old parts": while there is new work to compete with it,
 * review may take this share of the day instead of half (`REVIEW_SHARE`, 0.5),
 * so older review can take more before new work gets the rest (see
 * FORGETTING_OLD_BOOST). New work still has at least the other 35% of the day.
 * The cycle, and so every interval and deadline, is still chosen against half.
 */
export const FORGETTING_REVIEW_SHARE = 0.65;
/**
 * "Stop forgetting old parts": older review a day is this many times what the
 * cycle asks (within FORGETTING_REVIEW_SHARE of the day), while there is new
 * work. The walk comes round sooner; intervals, deadlines and the minutes that
 * keep everything (`keepMinutes`) are unchanged, so turning it on never makes
 * anything late or holds new work back.
 */
export const FORGETTING_OLD_BOOST = 1.25;
/**
 * "Fix my weak spots": material needing repair (below 0.65 now) is pulled
 * forward once this share of its interval has passed, rather than only once it
 * is due. Repair passages already come round at half the cycle; this brings
 * them at about a quarter. They come as the old review's pulled pieces, so the
 * existing limits hold: at most half the day's older review (`PULL_SHARE`), at
 * most three such pieces (`MAX_OVERDUE_PIECES`), and anything later than they
 * are goes first. Half is also when a passage's ayahs may be asked for again
 * (`FRESH_SHARE`), so nothing is asked for twice too soon.
 */
export const WEAK_REPAIR_FROM = 0.5;
/**
 * "Fix my weak spots": the same larger share of the day for review as
 * FORGETTING_REVIEW_SHARE, but here it is used only on days when more is due
 * than the cycle's usual older review (the backlog flex in `compose`), which is
 * where weak material waits: repairing a shaky juz takes minutes, not order.
 * On other days the plan is unchanged; new work keeps at least 35% of the day.
 */
export const WEAK_REVIEW_SHARE = 0.65;
/**
 * "Go at a pace I can keep": the share of new work's minutes a day's new
 * portion is sized from, a notch smaller than all of it. The time saved is
 * simply not planned: a day that ends a few minutes early is one that can be kept.
 */
export const STEADY_NEW_SHARE = 0.85;

export type Levers = {
  /** Share of the day review may take while learning, in place of REVIEW_SHARE; null keeps it. */
  reviewShare: number | null;
  /** Older review a day as a multiple of what the cycle asks, while learning; 1 is as asked. */
  oldBoost: number;
  /** Share of its interval after which material needing repair is pulled forward; null is once due. */
  repairFrom: number | null;
  /** Share of new work's minutes the new portion is sized from; 1 is all of it. */
  newShare: number;
};

export const NO_LEVERS: Levers = { reviewShare: null, oldBoost: 1, repairFrom: null, newShare: 1 };

/** True when `motives` (as saved) includes `motive`. Tolerates anything. */
export function hasMotive(motives: readonly string[] | undefined | null, motive: Motive): boolean {
  return Array.isArray(motives) && motives.includes(motive);
}

/** The plan's adjustments for these motives. Cheap: the projection calls it every simulated week. */
export function leversOf(motives: readonly string[] | undefined | null): Levers {
  if (!Array.isArray(motives) || motives.length === 0) return NO_LEVERS;
  const forgetting = motives.includes('forgetting');
  const weak = motives.includes('weak');
  const steady = motives.includes('steady');
  if (!forgetting && !weak && !steady) return NO_LEVERS;
  return {
    reviewShare: forgetting ? FORGETTING_REVIEW_SHARE : weak ? WEAK_REVIEW_SHARE : null,
    oldBoost: forgetting ? FORGETTING_OLD_BOOST : 1,
    repairFrom: weak ? WEAK_REPAIR_FROM : null,
    newShare: steady ? STEADY_NEW_SHARE : 1,
  };
}

/** "Build a daily habit": reminders should be on by default. (Reminders are wired elsewhere.) */
export function wantsReminders(settings: Pick<PlanSettings, 'motives'>): boolean {
  return hasMotive(settings.motives, 'habit');
}

/** The motives in `motives` that the app acts on, in asking order: what Settings shows as on. */
export function knownMotives(motives: readonly string[] | undefined | null): Motive[] {
  return MOTIVES.filter((m) => hasMotive(motives, m));
}

/**
 * `motives` with `motive` switched on or off. Values the app no longer asks
 * about are kept as they were, so turning one motive off loses nothing else.
 */
export function toggleMotive(motives: readonly string[] | undefined | null, motive: Motive): string[] {
  const list = Array.isArray(motives) ? motives : [];
  return list.includes(motive) ? list.filter((m) => m !== motive) : [...list, motive];
}

/** "Go at a pace I can keep": the pace hint looks back over this many days before today. */
export const MISSED_WINDOW_DAYS = 14;
/** ...and is offered once at least this many active days in them went unrecited. */
export const MISSED_HINT_FROM = 3;
/** Once dismissed it stays away this many days. */
export const PACE_HINT_QUIET_DAYS = 30;

/**
 * Active days (not rest days) in the `window` days before today with no
 * recitation, counted only from the first day ever recited, so a new reciter
 * has missed nothing. Frozen days count: a freeze kept the streak, but the day
 * was still missed. The same calendar-day arithmetic as the streak
 * (`shiftDay`, `weekdayOf`).
 */
export function missedActiveDays(recitedDays: ReadonlySet<string>, today: string, weekDays: boolean[], window = MISSED_WINDOW_DAYS): number {
  let first: string | null = null;
  for (const day of recitedDays) if (first === null || day < first) first = day;
  if (first === null) return 0;
  let missed = 0;
  for (let back = 1; back <= window; back++) {
    const key = shiftDay(today, -back);
    if (key < first) break;
    if (weekDays[weekdayOf(key)] === false) continue;
    if (!recitedDays.has(key)) missed++;
  }
  return missed;
}

/** The `settings` key the motive hints are saved under, as JSON (no schema change). */
export const MOTIVE_HINTS_KEY = 'motive_hints';
/** What is kept of the motive hints on Today (the `motive_hints` setting, JSON). */
export type MotiveHints = { paceDismissed: string | null };
export const NO_HINTS: MotiveHints = { paceDismissed: null };

/** The saved hints, read tolerantly: anything unreadable is no dismissal. */
export function readHints(text: string | null): MotiveHints {
  if (!text) return NO_HINTS;
  try {
    const value = JSON.parse(text) as Partial<MotiveHints> | null;
    const day = value && typeof value === 'object' ? value.paceDismissed : null;
    return { paceDismissed: typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null };
  } catch {
    return NO_HINTS;
  }
}

/**
 * True when Today should quietly suggest fewer minutes: the reciter chose
 * "Go at a pace I can keep", has missed MISSED_HINT_FROM or more active days in
 * the last MISSED_WINDOW_DAYS, has minutes to lower, and has not dismissed the
 * hint in the last PACE_HINT_QUIET_DAYS.
 */
export function suggestsFewerMinutes(opts: {
  settings: Pick<PlanSettings, 'motives' | 'days' | 'minutes'>;
  recitedDays: ReadonlySet<string>;
  today: string;
  hints: MotiveHints;
  minMinutes: number;
}): boolean {
  const { settings, recitedDays, today, hints, minMinutes } = opts;
  if (!hasMotive(settings.motives, 'steady') || settings.minutes <= minMinutes) return false;
  if (hints.paceDismissed && today < shiftDay(hints.paceDismissed, PACE_HINT_QUIET_DAYS)) return false;
  return missedActiveDays(recitedDays, today, settings.days) >= MISSED_HINT_FROM;
}
