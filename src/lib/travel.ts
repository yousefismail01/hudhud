/**
 * Dates skipped by travel (owner, 2026-12-02: "users must not lose a streak or consume a freeze solely because
 * legitimate timezone travel causes a calendar date to be skipped"). Pure.
 *
 * **What a skipped date is.** Days are the phone's own calendar dates (lib/strength `dayKey`). Flying east far
 * enough, the phone can go from one date to the one after next: Hawaii on Tuesday night, Tokyo on Thursday, and the
 * Wednesday was spent in the air. The app cannot see the flight, only the clock each time it looks (`ClockSample`:
 * the instant and the UTC offset, kept on the phone at launch, on return from the background and at midnight, each
 * time before freezes are settled; a recitation only reads it, for `floorDay`). So a date is **skipped by travel**
 * when, between two looks:
 *   - the UTC offset moved east by at least `TRAVEL_MIN_SHIFT_MINUTES` (3 hours: more than any daylight saving
 *     change, so a clock change never makes one);
 *   - the date was never seen by the app (after the earlier look's date, before today's), and could not have been
 *     lived whole before the flight: in the old zone it is still that date (or a later one) at the new look. So
 *     the app must be opened before the old zone's clock has passed the lost date (Honolulu to Tokyo: by the
 *     Thursday evening in Tokyo); and it had already begun in the new zone at the earlier look, so it could not
 *     have been lived whole there either. A day lived on the ground, before or after the trip, is never excused;
 *   - nothing was recited on it;
 *   - and it is among the latest such dates, at most one for each 24 hours (or part) of the shift: the date the
 *     jump took away, never an earlier one the reciter simply did not open the app on.
 * A skipped date is not a missed day, not a recited day and not an ordinary rest day: streaks, freezes, Perfect week
 * and attendance pass over it (`withTravel` makes it a day not set for reciting in the `DaysSet` they all read), and
 * Weekly insights and History draw it as its own mark ("Time zone change").
 *
 * **Flying west** repeats a date instead: nothing is added, since every record is keyed by the date. The day's plan
 * is the one saved for it (one `daily_plan` row a date), a recitation on the repeated date is that date's, awards are
 * computed (never issued twice) and the day's activity is one row a date on the server.
 *
 * **The clock set by hand.** Travel moves the offset, never the instant. So:
 *   - a jump of the date with no change of offset (the clock set forward) excuses nothing: those dates were lived;
 *   - an instant earlier than the latest one the phone has seen (`high`) by more than `CLOCK_TOLERANCE_MS` is the
 *     clock set back: no date is excused at that look, and a recitation is credited no earlier than the date the
 *     phone had already reached (`floorDay`), so setting the clock back cannot fill a missed day. A clock set back
 *     further than `CLOCK_RESET_MS` is taken as a wrong clock being corrected (one that had been set ahead), and the
 *     record starts again from it rather than holding the reciter in the future for weeks;
 *   - at most `MAX_TRAVEL_DAYS` dates are excused in any `TRAVEL_WINDOW_DAYS` days, so changing the time zone by hand
 *     cannot make a habit of it. A real trip there and back skips at most one date each way east.
 *
 * Skipped dates are kept in the `travel_days` setting (they are history: they travel in the backup, so a restore
 * judges the same days the same way). The last look is the phone's own (`CLOCK_STORE_KEY` in the key-value store,
 * never backed up: another phone's clock says nothing about this one).
 */
import { parseJson } from '@/lib/json';
import { shiftDay } from '@/lib/strength';
import { type DaysSet, daysFor } from '@/lib/schedule';

/** The `settings` key holding the dates skipped by travel, ascending. */
export const TRAVEL_KEY = 'travel_days';
/** The phone-local key-value entry holding the last look at the clock. */
export const CLOCK_STORE_KEY = 'hudhud.clock';

/** Eastward shifts smaller than this (daylight saving, a short hop) never excuse a date. */
export const TRAVEL_MIN_SHIFT_MINUTES = 180;
/** At most this many dates are excused in any `TRAVEL_WINDOW_DAYS` days. */
export const MAX_TRAVEL_DAYS = 2;
export const TRAVEL_WINDOW_DAYS = 30;
/** The instant going back by less than this is the clock being synchronised, not set back. */
export const CLOCK_TOLERANCE_MS = 60 * 60 * 1000;
/** The instant going back by more than this is a wrong clock corrected: the record starts again. */
export const CLOCK_RESET_MS = 7 * 24 * 60 * 60 * 1000;

/** One look at the clock: the instant, its UTC offset in minutes east, and the latest instant seen so far. */
export type ClockSample = { at: number; offset: number; high: number };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n: number) => String(n).padStart(2, '0');

/** The phone's UTC offset at `at`, in minutes east of UTC. */
export const offsetAt = (at: number): number => -new Date(at).getTimezoneOffset();

/** The calendar date at instant `at` in a zone `offset` minutes east of UTC. */
export function dayAt(at: number, offset: number): string {
  const d = new Date(at + offset * 60_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** The saved dates skipped by travel: malformed entries dropped, ascending, each once. */
export function readTravel(text: string | null): string[] {
  const raw = parseJson<unknown>(text, null);
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((d): d is string => typeof d === 'string' && DAY.test(d)))].sort();
}

/** The saved last look, or null when there is none or it is damaged. */
export function readClock(text: string | null): ClockSample | null {
  const raw = parseJson<Partial<ClockSample> | null>(text, null);
  if (!raw || typeof raw !== 'object') return null;
  const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (!ok(raw.at) || !ok(raw.offset) || Math.abs(raw.offset) > 18 * 60) return null;
  return { at: raw.at, offset: raw.offset, high: ok(raw.high) ? Math.max(raw.high, raw.at) : raw.at };
}

/** True when `at` is the clock set back from what the phone had reached (beyond synchronising, short of a reset). */
export function clockSetBack(prev: ClockSample | null, at: number): boolean {
  if (!prev) return false;
  const behind = prev.high - at;
  return behind > CLOCK_TOLERANCE_MS && behind <= CLOCK_RESET_MS;
}

/**
 * The earliest date a recitation at `at` (zone `offset`) may be credited to: the date the phone had already reached
 * when the clock is set back, else null (no floor beyond the usual rule).
 */
export function floorDay(prev: ClockSample | null, at: number, offset: number): string | null {
  return prev && clockSetBack(prev, at) ? dayAt(prev.high, offset) : null;
}

/** The next look to keep: `at` and its offset, the latest instant (started again after a reset). */
export function nextSample(prev: ClockSample | null, at: number, offset: number): ClockSample {
  if (!prev || prev.high - at > CLOCK_RESET_MS) return { at, offset, high: at };
  return { at, offset, high: Math.max(prev.high, at) };
}

/**
 * The dates newly skipped by travel between the last look `prev` and a look now (`at`, `offset`), given what was
 * recited and the dates already excused (`known`, ascending). See the module comment for the rule.
 */
export function skippedByTravel(
  prev: ClockSample | null,
  at: number,
  offset: number,
  recited: (day: string) => boolean,
  known: readonly string[],
): string[] {
  if (!prev || clockSetBack(prev, at) || at < prev.at) return [];
  const shift = offset - prev.offset;
  if (shift < TRAVEL_MIN_SHIFT_MINUTES) return [];
  const seen = dayAt(prev.at, prev.offset);
  const today = dayAt(at, offset);
  // In the old zone it is still this date now: a date before it was lived out whole there (the reciter was on the
  // ground before the flight), so only dates from it on can be the one the jump took.
  const stillOld = dayAt(at, prev.offset);
  // And in the new zone the date had already begun at the earlier look (the reciter was still in the old zone then):
  // a date that began in the new zone after it could have been lived there whole, the app simply not opened.
  const begunNew = dayAt(prev.at, offset);
  const most = Math.ceil(shift / (24 * 60));
  const found: string[] = [];
  // The latest dates first: the ones the jump took away.
  for (let day = shiftDay(today, -1); day > seen && day >= stillOld && found.length < most; day = shiftDay(day, -1)) {
    if (day > begunNew) continue;
    if (!recited(day) && !known.includes(day)) found.push(day);
    else break;
  }
  if (!found.length) return [];
  // The cap: dates already excused in the window before today, then these, latest first.
  const from = shiftDay(today, -TRAVEL_WINDOW_DAYS);
  const recent = known.filter((d) => d >= from && d < today).length;
  return found.slice(0, Math.max(0, MAX_TRAVEL_DAYS - recent)).sort();
}

/**
 * The dates passed over after a clock set ahead by mistake and then put right (docs/quality/engine-audit/PLAN.md
 * §7.5, reviews R7 and Phase 3): a past date on which a recitation was made (its `at` falls on it) but credited to a
 * later date (the clock floor, `floorDay`), with nothing credited to the date itself. Without this, someone who
 * recited every real day would see those days judged missed, spending freezes or breaking the streak. Only a day
 * already behind and really recited on is excused: never today, never a day ahead, never a day nothing was recited,
 * so it gains nothing to anyone who did not recite. Days already excused are left as they are. It runs only while
 * the clock is seen set back (`floorDay` not null), reads only rows written in the set-back window (from the latest
 * instant less `CLOCK_RESET_MS` to now), takes each row's real date in the zone of the last look (`prev.offset`,
 * never today's zone: moving west must not turn a late-evening recitation into the day before) and excuses at most
 * the window's 7 days.
 */
export function skippedBySetBack(
  prev: ClockSample | null,
  at: number,
  offset: number,
  rows: readonly { day: string; at: number }[],
  known: readonly string[],
): string[] {
  // Only while the clock is seen set back (within `CLOCK_RESET_MS` of what it had reached): otherwise no recitation
  // was credited ahead by the floor, and a change of zone alone must never excuse a day.
  const floor = floorDay(prev, at, offset);
  if (!prev || !floor) return [];
  const today = dayAt(at, offset);
  const from = prev.high - CLOCK_RESET_MS;
  // Real days are read in the zone of the last look (the zone the rows were written in), never today's.
  const earliest = dayAt(from, prev.offset);
  const credited = new Set(rows.map((r) => r.day));
  const found = new Set<string>();
  for (const r of rows) {
    if (r.at < from || r.at > at) continue;
    const real = dayAt(r.at, prev.offset);
    if (real < earliest || real >= today || real >= floor || r.day <= real) continue;
    if (!credited.has(real) && !known.includes(real)) found.add(real);
  }
  // At most the floor's window: the latest days.
  return [...found].sort().slice(-Math.round(CLOCK_RESET_MS / (24 * 60 * 60 * 1000)));
}

/** The dates kept once `added` join `known`: ascending, each once. */
export function withTravel(known: readonly string[], added: readonly string[]): string[] {
  return added.length ? [...new Set([...known, ...added])].sort() : [...known];
}

/**
 * `set` with the dates skipped by travel not set for reciting: what streaks, freezes, Perfect week and attendance
 * read, so they pass over such a date as they pass over a day not set (never missed, never recited).
 */
export function setWithTravel(set: DaysSet, travel: ReadonlySet<string>): DaysSet {
  if (!travel.size) return set;
  const off = new Map<string, readonly boolean[]>();
  return (day: string) => {
    const days = daysFor(set, day) ?? [true, true, true, true, true, true, true];
    if (!travel.has(day)) return days;
    let cut = off.get(day);
    if (!cut) {
      cut = days.map(() => false);
      off.set(day, cut);
    }
    return cut;
  };
}
