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

/** Days until strength halves: 20 days for the weakest material, 100 for the strongest. */
function halfLifeDays(strength: number): number {
  return 20 + 80 * strength;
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
 * Strength after a review. A solid recitation builds on what was there, so
 * repeated solid reviews keep raising it; anything else resets it to that level.
 */
export function strengthAfter(previous: number, rating: Confidence): number {
  if (rating === 'solid') return Math.min(1, Math.max(previous, 0.8) + 0.07);
  return CONFIDENCE_STRENGTH[rating];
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
