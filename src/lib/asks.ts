/**
 * What setup no longer asks, asked when it matters instead: after a recitation
 * (a streak goal, reminders, a free profile) and, in the first week, one quiet
 * line on Today (short surahs known by heart). Pure: says which question is
 * next given what has been asked and when; the screens only show it.
 *
 * The rule, so the end of a recitation stays calm:
 * - nothing on the first day anything is recited: that day already has its
 *   result, the streak begun and Today's finish (Q-046); the questions start on
 *   the next recited day;
 * - at most MAX_ASKS questions a day, whatever the number of recitations; the
 *   rest wait for the next day's first recitation;
 * - in this order: the streak goal (only straight after a streak moment),
 *   reminders, then the profile;
 * - reminders and the profile are each asked once, ever: answered or dismissed,
 *   they are not asked again (Settings has both);
 * - never what is already settled: reminders with a time or a switch saved (the
 *   old setup asked both) or notifications refused, a profile when signed in or
 *   when accounts are not configured.
 *
 * Kept in the `asks` setting (JSON, no schema change), written fresh when setup
 * finishes. A reciter set up before it existed has no such row and reads as
 * having been asked everything: the old setup did ask.
 */
import { shiftDay } from '@/lib/strength';
import { type TimeOfDay, TIME_STEP } from '@/lib/reminders';

export const ASKS_KEY = 'asks';
/** Questions after recitations, a day. */
export const MAX_ASKS = 2;
/** Today offers "by heart" for the short surahs marked in setup this many days, the day of setup included. */
export const HEART_NUDGE_DAYS = 7;

/** A question asked after a recitation. */
export type Ask = 'goal' | 'reminders' | 'account';
/** Anything recorded as asked: the questions, Today's by-heart line, and the "Different mushaf?" link under a page reference. */
export type Asked = Ask | 'heart' | 'mushaf';

export type Asks = {
  /** Asked once, ever (answered or dismissed). */
  reminders: boolean;
  account: boolean;
  /** Today's by-heart line was taken or dismissed. */
  heart: boolean;
  /** "Different mushaf?" was shown under a page reference on the recite screen. No longer offered (the reading step's
   * header has no place line since 2026-11-30; the print is chosen in Your plan); kept so saved rows still read. */
  mushaf: boolean;
  /** The day setup finished (YYYY-MM-DD); null for a reciter set up before this existed. */
  since: string | null;
  /** The last day a question was asked, and how many that day. */
  day: string | null;
  count: number;
};

/** A reciter who has just finished setup: nothing asked yet. */
export function newAsks(today: string): Asks {
  return { reminders: false, account: false, heart: false, mushaf: false, since: today, day: null, count: 0 };
}

/** A reciter set up before this existed: everything was asked there. */
export const ASKED_BEFORE: Asks = { reminders: true, account: true, heart: true, mushaf: true, since: null, day: null, count: 0 };

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** The saved value, read tolerantly. Missing or unreadable is "asked before": never a reason to ask again. */
export function readAsks(text: string | null): Asks {
  if (!text) return ASKED_BEFORE;
  try {
    const v = JSON.parse(text) as Partial<Record<keyof Asks, unknown>> | null;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return ASKED_BEFORE;
    const day = isDay(v.day) ? v.day : null;
    const count = typeof v.count === 'number' && Number.isInteger(v.count) && v.count > 0 ? v.count : 0;
    return {
      // Only an explicit false is "not asked yet".
      reminders: v.reminders !== false,
      account: v.account !== false,
      heart: v.heart !== false,
      mushaf: v.mushaf !== false,
      since: isDay(v.since) ? v.since : null,
      day,
      count: day ? count : 0,
    };
  } catch {
    return ASKED_BEFORE;
  }
}

export type AskInput = {
  asks: Asks;
  /** Today, YYYY-MM-DD. */
  today: string;
  /** Nothing was recited before today: the first recited day asks nothing. */
  firstDay: boolean;
  /** The streak goal may be asked now: a streak moment was just shown, no goal is set, and it was not declined since the app opened. */
  goal: boolean;
  reminders: {
    /** A time of day or the reminder switches are saved already: it was asked in the old setup, or set in Settings. */
    set: boolean;
    /** The system permission; null while it is not known. Refused: the primer could not ask, so it is not shown. */
    permission: 'granted' | 'denied' | 'undetermined' | null;
  };
  account: { configured: boolean; signedIn: boolean };
};

/** The question to ask next after a recitation's moments, or null: go on. */
export function nextAsk({ asks, today, firstDay, goal, reminders, account }: AskInput): Ask | null {
  if (firstDay) return null;
  const used = asks.day === today ? asks.count : 0;
  if (used >= MAX_ASKS) return null;
  if (goal) return 'goal';
  if (!asks.reminders && !reminders.set && reminders.permission !== 'denied') return 'reminders';
  if (!asks.account && account.configured && !account.signedIn) return 'account';
  return null;
}

/** `asks` after `kind` was answered or dismissed on `today`. The by-heart line and the mushaf link are not questions after a recitation: they do not count. */
export function withAsked(asks: Asks, kind: Asked, today: string): Asks {
  if (kind === 'heart' || kind === 'mushaf') return { ...asks, [kind]: true };
  const count = (asks.day === today ? asks.count : 0) + 1;
  return { ...asks, ...(kind === 'goal' ? {} : { [kind]: true }), day: today, count };
}

/**
 * True while Today should offer, once and quietly, to mark short surahs by
 * heart: in the first HEART_NUDGE_DAYS after setup, when the reciter has
 * `choices` short surahs wholly memorized and not yet by heart, until taken or dismissed.
 */
export function heartNudge(asks: Asks, today: string, choices: number): boolean {
  if (asks.heart || !asks.since || choices <= 0) return false;
  return today >= asks.since && today < shiftDay(asks.since, HEART_NUDGE_DAYS);
}

/** True when no recitation in `days` (the log's days) came before `today`: today is the first recited day. */
export function firstRecitedDay(days: Iterable<string>, today: string): boolean {
  for (const day of days) if (day < today) return false;
  return true;
}

/** "Same time tomorrow?": the clock time now, on the quarter hour, as a time of day to confirm. */
export function sameTime(now: Date): TimeOfDay {
  const minutes = now.getHours() * 60 + now.getMinutes();
  return { part: 'other', minutes: (Math.round(minutes / TIME_STEP) * TIME_STEP) % (24 * 60) };
}
