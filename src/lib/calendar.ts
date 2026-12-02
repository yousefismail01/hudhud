/**
 * The one calendar week (owner, 2026-12-02: "Monday as the first day of the week and Sunday as the final day",
 * everywhere: Today, You, History, Weekly insights, Streak, the day pickers, charts). Pure.
 *
 * Days are YYYY-MM-DD keys of the phone's own calendar (lib/strength `dayKey`, `shiftDay`): a key moves by calendar
 * days, never by milliseconds, so a week is seven keys whatever daylight saving does between them, and crossing a
 * month or a year is the same as any other day.
 *
 * What a day is (Sunday = 0, as `Date.getDay()` and `settings.days` index it) stays as it was: only the order the
 * days are shown in, and where a week begins and ends, are this module's. Nothing else works a week out.
 */
import { shiftDay, weekdayOf } from '@/lib/strength';

/** The weekdays (Sunday = 0) in the order a week is shown: Monday first, Sunday last. */
export const WEEK_ORDER: readonly number[] = [1, 2, 3, 4, 5, 6, 0];

/** A day's place in its week, Monday 0 to Sunday 6. */
export const columnOf = (day: string): number => (weekdayOf(day) + 6) % 7;

/** The Monday that begins the week holding `day`. */
export const weekStartOf = (day: string): string => shiftDay(day, -columnOf(day));

/** The Sunday that ends the week holding `day`. */
export const weekEndOf = (day: string): string => shiftDay(weekStartOf(day), 6);

/** The seven days of the week holding `day`, Monday to Sunday. */
export const weekDaysOf = (day: string): string[] => Array.from({ length: 7 }, (_, i) => shiftDay(weekStartOf(day), i));

/** Whether two days fall in the same week. */
export const sameWeek = (a: string, b: string): boolean => weekStartOf(a) === weekStartOf(b);

/** One letter per day, Monday first (a strip's column heads; VoiceOver is given the day's name). */
export const WEEK_LETTERS: readonly string[] = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/**
 * A month as a grid of whole weeks: from the Monday on or before its first day to the Sunday on or after its last,
 * so every row is Monday to Sunday. Days outside the month are in it, for the screen to leave blank.
 */
export function monthGrid(first: string, last: string): string[] {
  const from = weekStartOf(first);
  const to = weekEndOf(last);
  const out: string[] = [];
  for (let day = from; day <= to; day = shiftDay(day, 1)) out.push(day);
  return out;
}
