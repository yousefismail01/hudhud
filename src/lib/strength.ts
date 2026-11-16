/**
 * Memorization states and the strength model.
 *
 * Strength is a number from 0 to 1 recorded at the last review. What the app
 * shows is the *effective* strength, which decays the longer an ayah goes
 * without review. Stronger material decays more slowly.
 */

export const AyahState = {
  NotStarted: 0,
  Memorizing: 1,
  Memorized: 2,
} as const;
export type AyahStateValue = (typeof AyahState)[keyof typeof AyahState];

/** How a recitation went. "weak" is shown to the reciter as "Forgot". */
export type Confidence = 'solid' | 'shaky' | 'weak';

export const CONFIDENCE_STRENGTH: Record<Confidence, number> = {
  solid: 0.9,
  shaky: 0.6,
  weak: 0.3,
};

export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Days until strength halves. 20 days for the weakest material, rising 80 days
 * per unit of strength to 92 at 0.9 (one solid recitation). Above that it climbs
 * steeply to 240 days at 1.0, so material that has held solid across spaced reviews holds
 * for the weeks it rests between reviews: a settled page (1.0) left for 60 days
 * is still 0.84, solid. Continuous at 0.9.
 */
const KNEE_STRENGTH = 0.9;
const TOP_HALF_LIFE_DAYS = 240;

export function halfLifeDays(strength: number): number {
  if (strength <= KNEE_STRENGTH) return 20 + 80 * strength;
  const knee = 20 + 80 * KNEE_STRENGTH;
  const above = Math.min(1, (strength - KNEE_STRENGTH) / (1 - KNEE_STRENGTH));
  return knee + (TOP_HALF_LIFE_DAYS - knee) * above;
}

export function effectiveStrength(strength: number, lastReviewedAt: number, now: number): number {
  if (!lastReviewedAt) return strength;
  const days = Math.max(0, (now - lastReviewedAt) / DAY_MS);
  return strength * Math.pow(0.5, days / halfLifeDays(strength));
}

export function confidenceOf(effective: number): Confidence {
  if (effective >= 0.75) return 'solid';
  if (effective >= 0.45) return 'shaky';
  return 'weak';
}

/**
 * Strength above 0.9 is earned only by solid recitations with time between
 * them: holding a page after days away is what shows it is really kept, while
 * reciting it daily (as the recent block does) shows only that it is fresh.
 * A solid recitation at least FIRM_GAP_DAYS after the last review lifts a page
 * held at 0.9 to FIRM_STRENGTH; one at least SETTLED_GAP_DAYS after the last,
 * on a page already firm, lifts it to 1 (settled). The plan's tier thresholds
 * (0.93 firm, 0.99 settled, in plan.ts) sit between these rungs.
 */
const SOLID_CEILING = 0.9;
export const FIRM_GAP_DAYS = 5;
export const SETTLED_GAP_DAYS = 14;
export const FIRM_STRENGTH = 0.95;
/** Strengths are stored as 32-bit floats, so 0.9 reads back a hair under. */
const EPSILON = 1e-4;

/**
 * Strength after a review, `gapDays` calendar days after the one before (0
 * when unknown). A solid recitation climbs towards 0.9 as before (0.6 to 0.87
 * to 0.9), and climbs past it only when spaced, as above. A solid recitation
 * never lowers what was already earned; anything else resets the page to
 * that level.
 */
export function strengthAfter(previous: number, rating: Confidence, gapDays = 0): number {
  if (rating !== 'solid') return CONFIDENCE_STRENGTH[rating];
  let next = Math.min(SOLID_CEILING, Math.max(previous, 0.8) + 0.07);
  if (previous >= SOLID_CEILING - EPSILON && gapDays >= FIRM_GAP_DAYS) next = FIRM_STRENGTH;
  if (previous >= FIRM_STRENGTH - EPSILON && gapDays >= SETTLED_GAP_DAYS) next = 1;
  return Math.max(previous, next);
}

/** Whole calendar days from the day of `from` to the day of `to`; 0 when `from` is unknown. */
export function calendarDaysBetween(from: number, to: number): number {
  if (!from) return 0;
  return Math.round((noonOf(dayKey(to)).getTime() - noonOf(dayKey(from)).getTime()) / DAY_MS);
}

export function daysSince(timestamp: number, now: number): number {
  return Math.floor((now - timestamp) / DAY_MS);
}

/** Local calendar day as YYYY-MM-DD. */
export function dayKey(time: number): string {
  const d = new Date(time);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

/** Local noon on a YYYY-MM-DD day. Noon keeps the date stable across clock changes. */
function noonOf(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day, 12);
}

/** Moves a YYYY-MM-DD key by whole calendar days, never by a fixed number of milliseconds. */
export function shiftDay(key: string, days: number): string {
  const date = noonOf(key);
  date.setDate(date.getDate() + days);
  return dayKey(date.getTime());
}

/** Weekday of a YYYY-MM-DD key, Sunday = 0, matching `Date.getDay()`. */
export function weekdayOf(key: string): number {
  return noonOf(key).getDay();
}

/** The next local midnight after `time`. Built from the calendar, so clock-change days are 23 or 25 hours long. */
export function nextMidnight(time: number): number {
  const d = new Date(time);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
}
