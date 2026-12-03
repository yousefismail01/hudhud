/**
 * Which days were set for reciting, as they were (owner, 2026-12-02: "historical planned-day calculations must use the
 * schedule that was effective"). Pure.
 *
 * The `schedule_history` setting keeps each change of `settings.days` with the day it takes effect from, oldest first.
 * A change made after something was recited today takes effect tomorrow (forward-effective: today keeps the days it
 * was recited under). A change made before anything is recited today takes effect today (owner, 2026-12-02, D1:
 * today's plan and rest card already follow it, so today must be judged the same way tomorrow; turning today off
 * before reciting used to show a rest day, then count it as missed the next morning). History began being kept on the day this shipped: days before the first entry have no known schedule
 * (`daysOn` answers null), and figures leave them out of any planned count rather than guess (they are never missed).
 * It travels in the backup like any setting; a damaged value reads as none (every day unknown before today).
 *
 * **Today itself reads the current `settings.days`** (regression audit, 2026-12-02): a change made today is in the
 * history from tomorrow, but today's plan and rest card follow `settings.days` at once, so every figure that says what
 * today is (Today's week glance, History's calendar, Weekly insights, the social status) reads `settings.days` for
 * today and ahead, and the history only for past days (`daysShown`). Streaks and freezes judge past days alone.
 */
import { parseJson } from '@/lib/json';
import { shiftDay, weekdayOf } from '@/lib/strength';

export const SCHEDULE_KEY = 'schedule_history';
export type ScheduleChange = { from: string; days: boolean[] };
export type ScheduleHistory = readonly ScheduleChange[];

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDays = (v: unknown): v is boolean[] => Array.isArray(v) && v.length === 7 && v.every((x) => typeof x === 'boolean');

/** The saved history, entry by entry: a malformed entry is dropped; sorted by day, one entry a day (the later kept). */
export function readSchedule(text: string | null): ScheduleChange[] {
  const raw = parseJson<unknown>(text, null);
  if (!Array.isArray(raw)) return [];
  const by = new Map<string, boolean[]>();
  for (const e of raw) {
    const x = e as { from?: unknown; days?: unknown };
    if (typeof x?.from === 'string' && DAY.test(x.from) && isDays(x.days)) by.set(x.from, [...x.days]);
  }
  return [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([from, days]) => ({ from, days }));
}

/** The days set on `day` (Sunday first, as `settings.days`), or null when no schedule is known for it. */
export function daysOn(history: ScheduleHistory, day: string): boolean[] | null {
  let found: boolean[] | null = null;
  for (const e of history) {
    if (e.from > day) break;
    found = e.days;
  }
  return found;
}

/**
 * The history once `days` are set on `today`: the first entry starts keeping it from today (what is set today is
 * today's). A later change takes effect today while nothing is recited today (`recitedToday` false), else tomorrow;
 * it replaces any change already waiting from that day on. Unchanged when the days are already what that day holds.
 */
export function withDays(history: ScheduleHistory, days: readonly boolean[], today: string, recitedToday = true): ScheduleChange[] {
  if (!history.length) return [{ from: today, days: [...days] }];
  if (!recitedToday) {
    const kept = history.filter((e) => e.from < today);
    const before = daysOn(kept, shiftDay(today, -1));
    if (before && before.every((d, i) => d === days[i])) return kept;
    return [...kept, { from: today, days: [...days] }];
  }
  const tomorrow = shiftDay(today, 1);
  const kept = history.filter((e) => e.from < tomorrow);
  // Set back to what holds today: nothing changes tomorrow.
  const holds = daysOn(kept, today);
  if (holds && holds.every((d, i) => d === days[i])) return kept;
  return [...kept, { from: tomorrow, days: [...days] }];
}

/**
 * The days set on each day as screens show them (a date skipped by travel, `travel`, set for nothing): today and ahead by `current` (`settings.days`, what today's plan
 * follows), a past day by the history (`daysOn`, null when not known); with no history at all, `current` for every day.
 */
export function daysShown(history: ScheduleHistory, current: readonly boolean[], today: string, travel?: ReadonlySet<string>): (day: string) => readonly boolean[] | null {
  return (day) => (travel?.has(day) ? NONE_SET : day >= today || !history.length ? current : daysOn(history, day));
}
/** A date skipped by travel (lib/travel) as the screens read it: set for nothing, so never planned. */
const NONE_SET: readonly boolean[] = [false, false, false, false, false, false, false];

/**
 * The set days a past day is judged by (streak, freezes, perfect week, attendance, away, motives): Sunday-first
 * booleans, either one week for every day or, from the store, the days set on each date (`daysAsSet`).
 */
export type DaysSet = readonly boolean[] | ((day: string) => readonly boolean[]);

/** The days set on `day` under `set`; undefined (no set given) means every day is set. */
export function daysFor(set: DaysSet | undefined, day: string): readonly boolean[] | undefined {
  return typeof set === 'function' ? set(day) : set;
}

/** True when `day` is a rest day under `set`: a day the reciter did not set for reciting. */
export function restOn(set: DaysSet | undefined, day: string): boolean {
  return daysFor(set, day)?.[weekdayOf(day)] === false;
}

/**
 * The schedule as streaks and freezes read it: each day by the days set on it (`daysOn`). A day before the history
 * was kept is judged by the **earliest known** schedule, not by today's (owner, 2026-12-02): before the history existed
 * every past day was judged by the days set then, which is what its first entry records, so a streak already earned
 * reads exactly as it did; a later change of `settings.days` takes effect tomorrow and never moves a past day.
 * Only with no history at all (a reciter not yet set up) does `current` stand for every day.
 * Nothing is made up: figures that count planned days (Weekly insights, History) still read `daysOn` and leave
 * untracked days out; this answer is only for runs that must pass over them one way or the other.
 */
export function daysAsSet(history: ScheduleHistory, current: readonly boolean[]): DaysSet {
  if (!history.length) return current;
  if (history.length === 1) return history[0].days;
  const earliest = history[0].days;
  const memo = new Map<string, readonly boolean[]>();
  return (day: string) => {
    let days = memo.get(day);
    if (!days) {
      days = daysOn(history, day) ?? earliest;
      memo.set(day, days);
    }
    return days;
  };
}
