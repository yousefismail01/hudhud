/**
 * Lighter days: a pause for travel or illness.
 *
 * The reciter turns it on for 3, 7 or 14 days, or until they end it (held to
 * PAUSE_MAX_DAYS, 21: past three weeks it is an absence, and the plan's answer
 * to an absence is the honest one). While it is on:
 *
 * - The day is small. No new lines and no relearning; the day's minutes are
 *   `pauseMinutes` (a third of the usual, at least 5); the recent review is the
 *   floor only (lines memorized in the last FLOOR_RECENT_DAYS days, the same
 *   floor "Only new today" keeps), with young material at its own deadline,
 *   which waits no longer on any day (lib/plan YOUNG_DAYS); older review is what
 *   the plan always does with the minutes it has: late material and due repair
 *   first, then the walk.
 *   The day is done when that is recited. (lib/plan `compose` reads `pausedOn`.)
 * - Nothing is frozen. Strengths decay and due days stand exactly as they would:
 *   `scheduleOf`, `planStatus` and the projection never read the pause. The
 *   lighter days are the cost, and coming back is the plan's ordinary catch-up
 *   (late review first, new work held until it fits), said by lib/away.
 * - The streak is not broken, and not grown. A paused day with nothing recited
 *   is passed over like a rest day by `streakFor`, the freezes' settlement and
 *   `awayOf`: it never counts toward the streak, the next freeze, days recited
 *   or History. A paused day that is recited is a recited day like any other.
 *
 * Storage: the `pause` setting (JSON, read tolerantly; no schema change),
 * carried on the agenda (`agenda.pause`) and saved with it. It holds periods
 * `[from, until)` in calendar days: the current one and the past ones, kept
 * for good (as frozen days are): the best streak and the awards walk the whole
 * history, and a forgotten period would break a streak it once held. A pause begins
 * today, so it never changes a day already settled; ending it early moves
 * `until` to today (today is then an ordinary day); it ends by itself when
 * `until` comes, with nothing to clear.
 */
import { parseJson } from '@/lib/json';
import type { Ask } from '@/lib/menu';
import { shiftDay } from '@/lib/strength';

export const PAUSE_KEY = 'pause';
/** The lengths offered, in days; null is "until I end it" (held to PAUSE_MAX_DAYS). */
export const PAUSE_LENGTHS = [3, 7, 14, null] as const;
export const PAUSE_MAX_DAYS = 21;
/** A paused day asks for this share of the usual minutes, and never fewer than PAUSE_MIN_MINUTES. */
export const PAUSE_SHARE = 1 / 3;
export const PAUSE_MIN_MINUTES = 5;

export type PausePeriod = { from: string; until: string; /** Chosen as "until I end it". */ open?: boolean };
export type Pause = { periods: PausePeriod[] };
export const NO_PAUSE: Pause = { periods: [] };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (v: unknown): v is string => typeof v === 'string' && DAY.test(v);

/** The saved pause; anything unreadable is no pause, a bad period is dropped, and none runs past PAUSE_MAX_DAYS. */
export function readPause(text: string | null): Pause {
  const raw = parseJson<unknown>(text, null);
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { periods?: unknown }).periods) ? (raw as { periods: unknown[] }).periods : [];
  const periods: PausePeriod[] = [];
  for (const v of list) {
    if (!v || typeof v !== 'object') continue;
    const p = v as Partial<PausePeriod>;
    if (!isDay(p.from) || !isDay(p.until) || p.until <= p.from) continue;
    const cap = shiftDay(p.from, PAUSE_MAX_DAYS);
    periods.push({ from: p.from, until: p.until > cap ? cap : p.until, ...(p.open === true ? { open: true } : {}) });
  }
  periods.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  // Periods never overlap: a later one begins no earlier than the one before ends.
  const clean: PausePeriod[] = [];
  for (const p of periods) {
    const last = clean[clean.length - 1];
    if (last && p.from < last.until) continue;
    clean.push(p);
  }
  return clean.length ? { periods: clean } : NO_PAUSE;
}

export const pauseText = (pause: Pause | undefined) => JSON.stringify(pause ?? NO_PAUSE);

/** The period that holds on `day`, or null. */
export function periodOn(pause: Pause | undefined, day: string): PausePeriod | null {
  for (const p of pause?.periods ?? []) if (day >= p.from && day < p.until) return p;
  return null;
}

/** True when `day` is a lighter day. */
export const pausedOn = (pause: Pause | undefined, day: string): boolean => periodOn(pause, day) !== null;

/** Every paused calendar day, for the streak (a few dozen at most a period). */
export function pausedDays(pause: Pause | undefined): ReadonlySet<string> {
  const out = new Set<string>();
  for (const p of pause?.periods ?? []) {
    let key = p.from;
    for (let i = 0; i < PAUSE_MAX_DAYS && key < p.until; i++) {
      out.add(key);
      key = shiftDay(key, 1);
    }
  }
  return out;
}

/**
 * A pause from `today` for `days` days (today included), or until ended (null:
 * PAUSE_MAX_DAYS). One already running is replaced from today: the days before
 * stay as they were. Null when `days` is not a whole number from 1 to PAUSE_MAX_DAYS.
 */
export function startPause(pause: Pause | undefined, today: string, days: number | null): Pause | null {
  if (days !== null && (!Number.isInteger(days) || days < 1 || days > PAUSE_MAX_DAYS)) return null;
  const kept = cut(pause, today);
  return { periods: [...kept, { from: today, until: shiftDay(today, days ?? PAUSE_MAX_DAYS), ...(days === null ? { open: true } : {}) }] };
}

/** Ends the pause running on `today`: today is an ordinary day again. Null when none is running. */
export function endPause(pause: Pause | undefined, today: string): Pause | null {
  if (!pausedOn(pause, today)) return null;
  const kept = cut(pause, today);
  return kept.length ? { periods: kept } : NO_PAUSE;
}

/** The periods as they were before `today`: one running on it stops there, later ones go. */
function cut(pause: Pause | undefined, today: string): PausePeriod[] {
  const out: PausePeriod[] = [];
  for (const p of pause?.periods ?? []) {
    if (p.from >= today) continue;
    out.push(p.until > today ? { from: p.from, until: today } : p);
  }
  return out;
}

/** The minutes a paused day asks for at most, from the reciter's usual minutes. */
export function pauseMinutes(minutes: number): number {
  return Math.min(minutes, Math.max(PAUSE_MIN_MINUTES, Math.ceil(minutes * PAUSE_SHARE)));
}

/** The pause running today, for the screens: its last lighter day and how many are left, today included. */
export type PauseView = { from: string; until: string; lastDay: string; daysLeft: number; open: boolean };

export function pauseView(pause: Pause | undefined, today: string): PauseView | null {
  const p = periodOn(pause, today);
  if (!p) return null;
  let left = 0;
  for (let key = today; key < p.until && left <= PAUSE_MAX_DAYS; key = shiftDay(key, 1)) left++;
  return { from: p.from, until: p.until, lastDay: shiftDay(p.until, -1), daysLeft: left, open: p.open === true };
}

/** True when yesterday was a lighter day and today is not: the first day back. */
export function backFromPause(pause: Pause | undefined, today: string): boolean {
  return !pausedOn(pause, today) && pausedOn(pause, shiftDay(today, -1));
}

/** "3 days", "Until I end it": the lengths as the sheet offers them. */
export const pauseLengthLabel = (days: number | null) => (days === null ? 'Until I end it' : `${days} days`);

const dateOf = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
};

/** The last lighter day in a word: "today", "tomorrow", "Thu" within a week, else "27 Nov". `long` spells the weekday out. */
export function pauseUntilWord(view: Pick<PauseView, 'lastDay'>, today: string, long = false): string {
  if (view.lastDay <= today) return 'today';
  if (view.lastDay === shiftDay(today, 1)) return 'tomorrow';
  if (view.lastDay < shiftDay(today, 7)) return dateOf(view.lastDay).toLocaleDateString(undefined, { weekday: long ? 'long' : 'short' });
  return dateOf(view.lastDay).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/** The value on Your plan's row: "Off", "Until Thu", "Until today". */
export function pauseValue(view: PauseView | null, today: string): string {
  return view ? `Until ${pauseUntilWord(view, today)}` : 'Off';
}

/** Today's pill in the top row: "Lighter · until Thu". */
export function pausePill(view: PauseView, today: string): string {
  return `Lighter until ${pauseUntilWord(view, today)}`;
}

/** A new length chosen while a pause runs: counted from today. "3 days from today", "Until I end it". */
export const pauseChangeLabel = (days: number | null) => (days === null ? 'Until I end it' : `${days} days from today`);

/** "End now" is asked first (ui/confirm). */
export const END_PAUSE_ASK: Ask = { title: 'End lighter days?', message: 'Today goes back to your usual plan.', confirm: 'End now', destructive: true };

/** The sheet's line while a pause runs: "Until Thursday · 5 days left", "Last day today". An open one says its end too: it ends by itself at the cap. */
export function pauseStanding(view: PauseView, today: string): string {
  if (view.daysLeft <= 1) return 'Last day today';
  return `Until ${pauseUntilWord(view, today, true)}, ${view.daysLeft} days left`;
}
