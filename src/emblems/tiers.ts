import { surahRange, surahs } from '@/data/quran';
import { type Snapshot, summarize } from '@/lib/snapshot';
import { DAY_MS } from '@/lib/strength';

export type Tier = 'seed' | 'bronze' | 'silver' | 'gold' | 'radiant';

export const TIERS: { tier: Tier; label: string; days: number }[] = [
  { tier: 'seed', label: 'Seed', days: 0 },
  { tier: 'bronze', label: 'Bronze', days: 7 },
  { tier: 'silver', label: 'Silver', days: 30 },
  { tier: 'gold', label: 'Gold', days: 90 },
  { tier: 'radiant', label: 'Radiant', days: 365 },
];

/** When each surah was first held solid, by surah number. */
export type Holds = Record<number, number>;

export type EmblemState = {
  surah: number;
  /** Fully memorized, so the emblem is in the collection. */
  earned: boolean;
  tier: Tier;
  tierLabel: string;
  /** Slipping right now: the emblem dims but keeps its tier. */
  dim: boolean;
  /** What comes next, in words, or null at the top tier. */
  next: string | null;
};

const SOLID = 0.75;
const SLIPPING = 0.45;

/**
 * Updates the record of when each surah became solid. A surah starts its
 * clock the first time it is fully memorized and solid, and only loses it if
 * it stops being fully memorized. Returns null when nothing changed.
 */
export function reconcileHolds(snapshot: Snapshot, holds: Holds, now: number): Holds | null {
  let next: Holds | null = null;
  for (const surah of surahs) {
    const summary = summarize(snapshot, surahRange(surah.n), now);
    const complete = summary.memorized === summary.total;
    const held = holds[surah.n];
    if (!complete && held) {
      next = next ?? { ...holds };
      delete next[surah.n];
    } else if (complete && !held && summary.strength >= SOLID) {
      next = next ?? { ...holds };
      next[surah.n] = now;
    }
  }
  return next;
}

export function emblemState(snapshot: Snapshot, holds: Holds, surah: number, now: number): EmblemState {
  const summary = summarize(snapshot, surahRange(surah), now);
  const earned = summary.memorized === summary.total;
  const since = holds[surah];
  const days = earned && since ? Math.floor((now - since) / DAY_MS) : 0;
  let index = 0;
  for (let i = 0; i < TIERS.length; i++) if (days >= TIERS[i].days) index = i;
  const upcoming = TIERS[index + 1];
  let next: string | null = null;
  if (!earned) next = 'Memorize this surah to earn it';
  else if (!since) next = 'Recite it solidly to start its clock';
  else if (upcoming) {
    const left = upcoming.days - days;
    next = `${upcoming.label} in ${left} ${left === 1 ? 'day' : 'days'} if you keep it solid`;
  }
  return {
    surah,
    earned,
    tier: TIERS[index].tier,
    tierLabel: TIERS[index].label,
    dim: earned && summary.strength < SLIPPING,
    next,
  };
}
