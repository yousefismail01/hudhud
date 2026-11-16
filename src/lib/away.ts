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
 */
import type { Task } from '@/lib/plan';
import { calendarDaysBetween, dayKey, shiftDay, weekdayOf } from '@/lib/strength';

/** An absence is acknowledged once at least this many active (non-rest) days went without a recitation. */
export const AWAY_MISSED_DAYS = 3;

export type Away = {
  /** Calendar days since the last recitation (before today). */
  days: number;
  /** Active days in between with no recitation; rest days are not counted. */
  missedDays: number;
  /** 'frozen': freezes covered every missed day and the streak goes on; 'ended': the streak ended. */
  streak: 'ended' | 'frozen';
  /** Missed days a freeze covered. */
  frozenDays: number;
  /** Today's review puts material that waited past its time first (the absence changed the day). */
  reviewFirst: boolean;
  /** New work is held today so that review can catch up; it returns once review is within its deadlines. */
  newHeld: boolean;
};

/**
 * The absence before today, or null when there was none worth saying (fewer
 * than AWAY_MISSED_DAYS active days missed) or nothing was ever recited.
 * Measured up to the last recitation before today, so it holds all of the first
 * day back, also after that day's first recitation.
 */
export function awayOf(
  recitedDays: ReadonlySet<string>,
  now: number,
  weekDays: boolean[],
  frozenDays: ReadonlySet<string>,
  plan: Task[],
): Away | null {
  const today = dayKey(now);
  let last: string | null = null;
  for (const day of recitedDays) if (day < today && (last === null || day > last)) last = day;
  if (last === null) return null;
  let missed = 0;
  let frozen = 0;
  for (let key = shiftDay(last, 1); key < today; key = shiftDay(key, 1)) {
    if (weekDays[weekdayOf(key)] === false) continue;
    if (frozenDays.has(key)) frozen++;
    else missed++;
  }
  if (missed + frozen < AWAY_MISSED_DAYS) return null;
  const [y, m, d] = last.split('-').map(Number);
  const old = plan.find((t) => t.kind === 'old');
  return {
    days: calendarDaysBetween(new Date(y, m - 1, d, 12).getTime(), now),
    missedDays: missed + frozen,
    streak: missed === 0 ? 'frozen' : 'ended',
    frozenDays: frozen,
    reviewFirst: old?.catchUp === true,
    newHeld: old?.holdsNew === true,
  };
}
