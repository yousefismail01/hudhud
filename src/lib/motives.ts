/**
 * What the reciter said matters to them ("What matters" in Settings; setup no
 * longer asks, so a new reciter has none), turned into a few small, named adjustments to
 * the plan. Pure. `plan.ts` reads them through `planLevers` (lib/focus),
 * together with the focus dial's, inside its one allocation, so the daily
 * build, the projection (`projectFinish`, `summarizePlan`) and
 * `minutesNeeded()` all cost the plan the same way.
 *
 * With no motives every lever is neutral and the plan is exactly what it was.
 * Values saved by older setups ('prayer', 'teacher') are kept but read as
 * nothing: they asked for features the app does not have yet. 'forgetting'
 * ("Stop forgetting old parts") is the focus dial's "Keep it strong" now:
 * settings that have it are moved over as they are read (`migrateFocus`, lib/focus).
 */
import type { PlanSettings } from '@/lib/plan';
import { type DaysSet, restOn } from '@/lib/schedule';
import { shiftDay } from '@/lib/strength';

export type Motive = 'habit' | 'weak' | 'date' | 'steady';

/** The motives the app acts on, in the order they are asked. */
export const MOTIVES: readonly Motive[] = ['habit', 'weak', 'date', 'steady'];

/** How each is worded in Settings. */
export const MOTIVE_LABEL: Record<Motive, string> = {
  habit: 'Build a daily habit',
  weak: 'Fix my weak spots',
  date: 'Finish by a certain date',
  steady: 'Go at a pace I can keep',
};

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
 * "Fix my weak spots": review may take this share of the day, but only on days
 * when more is due than the cycle's usual older review (the backlog flex in
 * `compose`), which is where weak material waits: repairing a shaky juz takes
 * minutes, not order. On other days the plan is unchanged; new work keeps at
 * least 35% of the day. The cycle is chosen without it.
 */
export const WEAK_REVIEW_SHARE = 0.65;
/**
 * "Go at a pace I can keep": the share of new work's minutes a day's new
 * portion is sized from, a notch smaller than all of it. The time saved is
 * simply not planned: a day that ends a few minutes early is one that can be kept.
 */
export const STEADY_NEW_SHARE = 0.85;

export type Levers = {
  /** Share of the day review may take on a backlog day while learning, in place of the dial's; null keeps it. */
  reviewShare: number | null;
  /** Share of its interval after which material needing repair is pulled forward; null is once due. */
  repairFrom: number | null;
  /** Share of new work's minutes the new portion is sized from; 1 is all of it. */
  newShare: number;
};

export const NO_LEVERS: Levers = { reviewShare: null, repairFrom: null, newShare: 1 };

/** True when `motives` (as saved) includes `motive`. Tolerates anything. */
export function hasMotive(motives: readonly string[] | undefined | null, motive: Motive): boolean {
  return Array.isArray(motives) && motives.includes(motive);
}

/** The plan's adjustments for these motives. Cheap: the projection calls it every simulated week. */
export function leversOf(motives: readonly string[] | undefined | null): Levers {
  if (!Array.isArray(motives) || motives.length === 0) return NO_LEVERS;
  const weak = motives.includes('weak');
  const steady = motives.includes('steady');
  if (!weak && !steady) return NO_LEVERS;
  return {
    reviewShare: weak ? WEAK_REVIEW_SHARE : null,
    repairFrom: weak ? WEAK_REPAIR_FROM : null,
    newShare: steady ? STEADY_NEW_SHARE : 1,
  };
}

/** "Build a daily habit": reminders are the suggested answer when they are asked about (components/asks). */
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
 * was still missed. Lighter days (lib/pause, `paused`) do not: the reciter
 * chose them, and they are passed over like rest days. The same calendar-day
 * arithmetic as the streak (`shiftDay`, `weekdayOf`). `weekDays`: the days set on each
 * date (lib/schedule `daysAsSet`), as the streak reads them.
 */
export function missedActiveDays(recitedDays: ReadonlySet<string>, today: string, weekDays: DaysSet, window = MISSED_WINDOW_DAYS, paused?: ReadonlySet<string>): number {
  let first: string | null = null;
  for (const day of recitedDays) if (first === null || day < first) first = day;
  if (first === null) return 0;
  let missed = 0;
  for (let back = 1; back <= window; back++) {
    const key = shiftDay(today, -back);
    if (key < first) break;
    if (restOn(weekDays, key)) continue;
    if (!recitedDays.has(key) && !paused?.has(key)) missed++;
  }
  return missed;
}

/** The `settings` key Today's hints are saved under, as JSON (no schema change): the motives' and the focus guidance's (lib/guidance). */
export const MOTIVE_HINTS_KEY = 'motive_hints';
/** A kind of focus suggestion (lib/guidance). */
export type FocusHintKind = 'more-review' | 'more-new';
/** What is kept of Today's hints (the `motive_hints` setting, JSON). Every day is YYYY-MM-DD, or null. */
export type MotiveHints = {
  paceDismissed: string | null;
  /** When each focus suggestion was last dismissed (lib/guidance). */
  focusDismissed: Record<FocusHintKind, string | null>;
  /** When the focus was last changed, by any means: guidance stays quiet a while after. */
  focusChanged: string | null;
  /** "You can now choose your focus" was dismissed, or the focus chosen from it. */
  focusAnnounced: boolean;
  /** The day the recite screen last said "Timing helps the plan learn your pace." (lib/shown `showsTimerNote`). */
  timerNoted?: string | null;
};
export const NO_HINTS: MotiveHints = {
  paceDismissed: null,
  focusDismissed: { 'more-review': null, 'more-new': null },
  focusChanged: null,
  focusAnnounced: false,
};

const dayOrNull = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

/** The saved hints, read tolerantly: anything unreadable is no dismissal. */
export function readHints(text: string | null): MotiveHints {
  if (!text) return NO_HINTS;
  try {
    const value = JSON.parse(text) as Partial<Record<keyof MotiveHints, unknown>> | null;
    if (!value || typeof value !== 'object') return NO_HINTS;
    const dismissed = value.focusDismissed && typeof value.focusDismissed === 'object' ? (value.focusDismissed as Record<string, unknown>) : {};
    return {
      paceDismissed: dayOrNull(value.paceDismissed),
      focusDismissed: { 'more-review': dayOrNull(dismissed['more-review']), 'more-new': dayOrNull(dismissed['more-new']) },
      focusChanged: dayOrNull(value.focusChanged),
      focusAnnounced: value.focusAnnounced === true,
      ...(dayOrNull(value.timerNoted) ? { timerNoted: dayOrNull(value.timerNoted) } : {}),
    };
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
  /** Lighter days (lib/pause): never counted as missed, and nothing is suggested on one. */
  paused?: ReadonlySet<string>;
  /** The days set on each date (lib/schedule `daysAsSet`); `settings.days` for every day when absent. */
  daysSet?: DaysSet;
}): boolean {
  const { settings, recitedDays, today, hints, minMinutes, paused } = opts;
  if (paused?.has(today)) return false;
  if (!hasMotive(settings.motives, 'steady') || settings.minutes <= minMinutes) return false;
  if (hints.paceDismissed && today < shiftDay(hints.paceDismissed, PACE_HINT_QUIET_DAYS)) return false;
  return missedActiveDays(recitedDays, today, opts.daysSet ?? settings.days, MISSED_WINDOW_DAYS, paused) >= MISSED_HINT_FROM;
}
