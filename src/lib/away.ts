/**
 * Coming back after days away: what Today needs to acknowledge it, plainly and
 * without scolding. Pure; the store passes the days with a recitation, the
 * frozen days and today's plan.
 *
 * The engine needs no separate "welcome back" mode: an absence shows in the
 * progress itself. Material past its deadline is paid first, longest late
 * first, up to the whole day (`Task.catchUp`); while some of it does not fit,
 * new work waits (`Task.holdsNew`), and comes back by itself once review is
 * within its deadlines again. A short absence over a small or well-held base
 * leaves nothing late, and then the day is rightly the usual one.
 *
 * An absence always ends the streak: at most MAX_FREEZES (2) freezes are held,
 * fewer than AWAY_MISSED_DAYS, and when a gap is not covered to its end the
 * freezes spent on it are given back (lib/freeze). A short gap a freeze did
 * cover is told by the store's `freezeNotice`, not here.
 */
import type { Task } from '@/lib/plan';
import { type DaysSet, restOn } from '@/lib/schedule';
import { calendarDaysBetween, dayKey, shiftDay } from '@/lib/strength';

const NO_DAYS: ReadonlySet<string> = new Set();

/** An absence is acknowledged once at least this many active (non-rest) days went without a recitation. */
export const AWAY_MISSED_DAYS = 3;

export type Away = {
  /** Calendar days since the last recitation (before today). */
  days: number;
  /** Active days in between with no recitation; rest days and lighter days are not counted. The streak ended on them (when there are any). */
  missedDays: number;
  /** Lighter days (lib/pause) in between with no recitation: passed over by the streak, never missed. */
  pausedDays?: number;
  /** Today's review puts material that waited past its time first (the absence changed the day). */
  reviewFirst: boolean;
  /** New work is held today so that review can catch up; it returns once review is within its deadlines. */
  newHeld: boolean;
};

/**
 * The absence before today, or null when there was none worth saying (fewer
 * than AWAY_MISSED_DAYS active days missed) or nothing was ever recited.
 * Measured up to the last recitation before today, so it holds all of the first
 * day back, also after that day's first recitation. `weekDays`: the days set on
 * each date (lib/schedule `daysAsSet`), as the streak reads them.
 */
export function awayOf(recitedDays: ReadonlySet<string>, now: number, weekDays: DaysSet, plan: Task[], paused: ReadonlySet<string> = NO_DAYS): Away | null {
  const today = dayKey(now);
  // On a lighter day (lib/pause) nothing is said: the reciter chose it.
  if (paused.has(today)) return null;
  let last: string | null = null;
  for (const day of recitedDays) if (day < today && (last === null || day > last)) last = day;
  if (last === null) return null;
  let missed = 0;
  // Lighter days with nothing recited: not missed (the streak passes over them), but days away all the same.
  let lighter = 0;
  for (let key = shiftDay(last, 1); key < today; key = shiftDay(key, 1)) {
    if (restOn(weekDays, key)) continue;
    if (paused.has(key)) lighter++;
    else missed++;
  }
  if (missed + lighter < AWAY_MISSED_DAYS) return null;
  const [y, m, d] = last.split('-').map(Number);
  const old = plan.find((t) => t.kind === 'old');
  return {
    days: calendarDaysBetween(new Date(y, m - 1, d, 12).getTime(), now),
    missedDays: missed,
    ...(lighter > 0 ? { pausedDays: lighter } : {}),
    reviewFirst: old?.catchUp === true,
    newHeld: old?.holdsNew === true,
  };
}

/**
 * Today's one line after an absence (UX_JOURNEY_AUDIT recommendation 3): the welcome and what the
 * absence changed, from `Away` alone, plainly and without "missed". New work held says it comes after review;
 * late review first says so; otherwise today is the usual day. The streak is said only when active
 * days went by (lighter days alone keep it): it starts again today.
 */
export function awayLine(away: Away): string {
  const change = away.newHeld ? 'Review first, then new lines.' : away.reviewFirst ? 'Late review first today.' : 'A usual day today.';
  const streak = away.missedDays > 0 ? ' New streak today.' : '';
  return `Welcome back. ${change}${streak}`;
}
