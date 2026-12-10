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

/**
 * Strength held at `now`. `scale` multiplies the half-life: the reciter's own
 * forgetting as lib/memory-model learned it (`Snapshot.recall`); 1, today's
 * formula, when nothing has been learned.
 */
export function effectiveStrength(strength: number, lastReviewedAt: number, now: number, scale = 1): number {
  if (!lastReviewedAt) return strength;
  // Neighbouring ayahs are mostly saved together (same strength, same review), and callers go ayah by ayah: the last
  // answer is kept for the same four inputs (a pure function, so exactly what it would work out again).
  if (strength === lastStrength && lastReviewedAt === lastAt && now === lastNow && scale === lastScale) return lastEffective;
  const days = Math.max(0, (now - lastReviewedAt) / DAY_MS);
  const effective = strength * Math.pow(0.5, days / (scale === 1 ? halfLifeDays(strength) : halfLifeDays(strength) * scale));
  lastStrength = strength;
  lastAt = lastReviewedAt;
  lastNow = now;
  lastScale = scale;
  lastEffective = effective;
  return effective;
}

let lastStrength = NaN;
let lastAt = NaN;
let lastNow = NaN;
let lastScale = NaN;
let lastEffective = 0;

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
 * held at 0.9 to FIRM_STRENGTH; one on a page already firm, at least its settling
 * gap after the last, lifts it to 1 (settled). The settling gap is
 * SETTLED_GAP_DAYS, or the firm interval in force when the review came, where
 * that is shorter (lib/plan `settleGapsFor`, kept in the review's undo record;
 * E21, owner-approved 2026-12-03): a firm passage reviewed on schedule settles,
 * one reviewed before its interval never does, and an entry with no interval
 * kept settles at SETTLED_GAP_DAYS as before. The plan's tier thresholds (0.93
 * firm, 0.99 settled, in plan.ts) sit between these rungs.
 */
const SOLID_CEILING = 0.9;
export const FIRM_GAP_DAYS = 5;
export const SETTLED_GAP_DAYS = 14;
export const FIRM_STRENGTH = 0.95;
/** Strengths are stored as 32-bit floats, so 0.9 reads back a hair under. */
const EPSILON = 1e-4;
/**
 * What a Shaky on firm material gives (owner's decision 2026-12-01, audit M4):
 * the standard tier, a hair under SOLID_CEILING so the plan can tell a softened
 * passage from one that climbed to 0.9 (no Solid recitation gives this value)
 * and bring it back sooner (lib/plan `scheduleOf`, `isSoftened`). The next
 * Solid treats it as held at the ceiling: spaced, it is firm again.
 */
export const SOFTENED_STRENGTH = 0.89;

/** True for a recorded (not decayed) strength left by a Shaky on firm material and not recited since. */
export function isSoftened(recorded: number): boolean {
  return Math.abs(recorded - SOFTENED_STRENGTH) < EPSILON;
}

/**
 * Strength after a review, `gapDays` calendar days after the one before (0
 * when unknown). `previous` is the recorded strength (not decayed); `settleGap`
 * is the settling gap in force before this review (lib/plan `settleGapsFor`;
 * never above SETTLED_GAP_DAYS, which it defaults to). A solid
 * recitation climbs towards 0.9 as before (0.6 to 0.87 to 0.9), and climbs
 * past it only when spaced, as above, and never lowers what was already
 * earned. Forgot resets the page to 0.3, and Shaky to 0.6 (repair) with one
 * exception (owner's decision, 2026-12-01, audit M4): Shaky on material whose
 * recorded strength had reached firm gives SOFTENED_STRENGTH (0.89), the
 * standard tier, above the plan's repair line. One shaky recital of
 * long-settled material is a slip, not forgetting: it comes back soon (a short
 * interval in lib/plan `scheduleOf`), not into repair.
 * By heart still ends on any Shaky (lib/heart: the recitation names what it
 * rated below Solid, `Recitation.belowSolid`), not through this strength.
 */
export function strengthAfter(previous: number, rating: Confidence, gapDays = 0, settleGap = SETTLED_GAP_DAYS): number {
  if (rating === 'shaky' && previous >= FIRM_STRENGTH - EPSILON) return SOFTENED_STRENGTH;
  if (rating !== 'solid') return CONFIDENCE_STRENGTH[rating];
  let next = Math.min(SOLID_CEILING, Math.max(previous, 0.8) + 0.07);
  if (previous >= SOFTENED_STRENGTH - EPSILON && gapDays >= FIRM_GAP_DAYS) next = FIRM_STRENGTH;
  // The gap is judged against the settling gap as it stood before this review (`settleGap`, kept with the review),
  // never one worked out after the rating: a review sooner than that never settles, however it is rated.
  if (previous >= FIRM_STRENGTH - EPSILON && gapDays >= Math.min(SETTLED_GAP_DAYS, settleGap)) next = 1;
  return Math.max(previous, next);
}

/** A settling gap for a stretch of ayahs: [first, last, days] (lib/plan `settleGapsFor`). */
export type SettleRun = [number, number, number];

/** The settling gap of ayah `id` in `runs`: SETTLED_GAP_DAYS where none is kept. */
export function settleGapIn(runs: readonly SettleRun[] | null | undefined, id: number): number {
  if (runs) for (const [a, b, days] of runs) if (a <= id && id <= b) return Math.min(SETTLED_GAP_DAYS, days);
  return SETTLED_GAP_DAYS;
}

/** Whole calendar days from the day of `from` to the day of `to`; 0 when `from` is unknown. */
export function calendarDaysBetween(from: number, to: number): number {
  if (!from) return 0;
  // The plan asks this for ayah after ayah with the same two times (saved together, against now).
  if (from === lastFrom && to === lastTo) return lastBetween;
  const a = dayOf(from);
  const b = dayOf(to);
  const days = a && b ? Math.round((b.noon - a.noon) / DAY_MS) : Math.round((noonOf(dayKey(to)).getTime() - noonOf(dayKey(from)).getTime()) / DAY_MS);
  lastFrom = from;
  lastTo = to;
  lastBetween = days;
  return days;
}

let lastFrom = NaN;
let lastTo = NaN;
let lastBetween = 0;

/** Local calendar day as YYYY-MM-DD. */
export function dayKey(time: number): string {
  return dayOf(time)?.key ?? keyOf(new Date(time));
}

function keyOf(d: Date): string {
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

/** Local noon on a YYYY-MM-DD day. Noon keeps the date stable across clock changes. */
function noonOf(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day, 12);
}

/**
 * The day cache. Turning a time into its local day takes several time-zone
 * conversions, and the plan asks it for each ayah it looks at (thousands of
 * times a build; it was over half of `buildPlan`'s time). A local day is an
 * interval [start, end) of times, so each one worked out is kept, found by the
 * hour the time falls in and checked against its bounds: what it answers is
 * exactly what the conversion gives, in the time zone it was made in. It is
 * emptied when it grows past `DAY_CACHE_MAX` and by `resetDayCache()`, which the
 * store calls when the clock moves on (a return from the background, midnight),
 * so a change of time zone is seen as it was before. Years outside 1000–9999
 * (never a real recitation) skip it and go the long way, as before.
 */
type DayInfo = { start: number; end: number; key: string; noon: number };
const HOUR_MS = 60 * 60 * 1000;
const DAY_CACHE_MAX = 4096;
const dayCache = new Map<number, DayInfo>();
const shiftCache = new Map<string, string>();

/** Forgets every day worked out so far (a change of time zone). */
export function resetDayCache(): void {
  lastDay = null;
  otherDay = null;
  lastFrom = NaN;
  lastTo = NaN;
  dayCache.clear();
  shiftCache.clear();
}

let lastDay: DayInfo | null = null;
let otherDay: DayInfo | null = null;

function dayOf(time: number): DayInfo | null {
  // Most asks in a row are for one of two days: today, and the day a run of ayahs was reviewed.
  if (lastDay && time >= lastDay.start && time < lastDay.end) return lastDay;
  if (otherDay && time >= otherDay.start && time < otherDay.end) {
    const day = otherDay;
    otherDay = lastDay;
    lastDay = day;
    return day;
  }
  const found = lookUpDay(time);
  if (found && time >= found.start && time < found.end) {
    otherDay = lastDay;
    lastDay = found;
  }
  return found;
}

function lookUpDay(time: number): DayInfo | null {
  const bucket = Math.floor(time / HOUR_MS);
  const hit = dayCache.get(bucket);
  if (hit && time >= hit.start && time < hit.end) return hit;
  const d = new Date(time);
  const y = d.getFullYear();
  if (!(y >= 1000 && y <= 9999)) return null;
  const m = d.getMonth();
  const day = d.getDate();
  const info: DayInfo = {
    start: new Date(y, m, day).getTime(),
    end: new Date(y, m, day + 1).getTime(),
    key: keyOf(d),
    noon: new Date(y, m, day, 12).getTime(),
  };
  // Only a day that holds the time is kept (a zone whose midnight is not on the hour can split an hour).
  if (time >= info.start && time < info.end) {
    if (dayCache.size >= DAY_CACHE_MAX) dayCache.clear();
    dayCache.set(bucket, info);
  }
  return info;
}

/** Moves a YYYY-MM-DD key by whole calendar days, never by a fixed number of milliseconds. */
export function shiftDay(key: string, days: number): string {
  const memo = `${key}|${days}`;
  const known = shiftCache.get(memo);
  if (known !== undefined) return known;
  const date = noonOf(key);
  date.setDate(date.getDate() + days);
  const out = dayKey(date.getTime());
  if (shiftCache.size >= DAY_CACHE_MAX) shiftCache.clear();
  shiftCache.set(memo, out);
  return out;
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

/**
 * Local midnight at the start of `time`'s day (from the calendar, so clock-change days are right): the one instant
 * the plan's standing is asked at (the store's status, Your plan, Focus, Goals), so a screen opened at 21:00 says what
 * Today says (audit Q-002).
 */
export function dayStart(time: number): number {
  const d = new Date(time);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}
