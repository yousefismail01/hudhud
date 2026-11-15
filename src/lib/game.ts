import { juzRange, TOTAL_JUZ } from '@/data/quran';
import type { LogRow } from '@/lib/db';
import { type Snapshot, summarize } from '@/lib/snapshot';
import { dayKey, DAY_MS } from '@/lib/strength';

export const NOOR_PER_LEVEL = 500;

export type Level = { level: number; into: number; needed: number };

export function levelFor(noor: number): Level {
  return {
    level: Math.floor(noor / NOOR_PER_LEVEL) + 1,
    into: noor % NOOR_PER_LEVEL,
    needed: NOOR_PER_LEVEL,
  };
}

/**
 * Consecutive active days with at least one recitation, ending today or, if
 * today has none yet, the last active day (so the streak is not shown as lost
 * mid-day). Rest days, where `active` is false for that weekday, never break it.
 */
export function streakFor(days: ReadonlySet<string>, now: number, active?: boolean[]): number {
  const rests = (time: number) => active?.[new Date(time).getDay()] === false;
  let cursor = now;
  let count = 0;
  for (let step = 0; step < 4000; step++) {
    if (days.has(dayKey(cursor))) count++;
    else if (rests(cursor)) {
      // A rest day: skip it.
    } else if (step > 0) break;
    cursor -= DAY_MS;
  }
  return count;
}

export function longestStreak(days: ReadonlySet<string>): number {
  const sorted = [...days].sort();
  let best = 0;
  let run = 0;
  let previous = 0;
  for (const day of sorted) {
    const time = new Date(`${day}T12:00:00`).getTime();
    run = previous && Math.round((time - previous) / DAY_MS) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    previous = time;
  }
  return best;
}

export type Award = {
  id: string;
  title: string;
  /** SF Symbol name. */
  symbol: string;
  earned: boolean;
  /** What earns it, in a few words. */
  detail: string;
  /** Shown under a locked award, for example "12 of 40". */
  progress?: string;
};

export function awardsFor(snapshot: Snapshot, log: LogRow[], now: number): Award[] {
  const days = new Set(log.map((row) => row.day));
  const best = longestStreak(days);
  let juzComplete = 0;
  let juzSolid = 0;
  for (let juz = 1; juz <= TOTAL_JUZ; juz++) {
    const summary = summarize(snapshot, juzRange(juz), now);
    if (summary.memorized === summary.total) {
      juzComplete++;
      if (summary.strength >= 0.75) juzSolid++;
    }
  }
  const rescues = log.filter((row) => row.kind === 'rescue').length;
  const solid = log.filter((row) => row.rating === 'solid').length;

  const count = (title: string, id: string, symbol: string, have: number, need: number, detail: string): Award => ({
    id,
    title,
    symbol,
    detail,
    earned: have >= need,
    progress: have >= need ? undefined : `${have} of ${need}`,
  });

  return [
    count('Rookie', 'streak3', 'flame.fill', best, 3, '3 day streak'),
    count('Getting serious', 'streak7', 'flame.fill', best, 7, '7 day streak'),
    count('Steadfast', 'streak40', 'flame.fill', best, 40, '40 day streak'),
    count('Locked in', 'streak100', 'flame.fill', best, 100, '100 day streak'),
    count('No days off', 'streak365', 'flame.fill', best, 365, '365 day streak'),
    count('First recitation', 'first', 'sparkles', log.length, 1, 'Recite once'),
    count('First juz', 'juz1', 'book.closed.fill', juzComplete, 1, 'Memorize a juz'),
    count('Five juz', 'juz5', 'books.vertical.fill', juzComplete, 5, 'Memorize five juz'),
    count('Solid juz', 'solid1', 'star.fill', juzSolid, 1, 'Hold a juz solid'),
    count('First rescue', 'rescue1', 'drop.fill', rescues, 1, 'Rescue a slipping page'),
    count('50 solid', 'solid50', 'checkmark.seal.fill', solid, 50, 'Recite solidly 50 times'),
    count('Whole Quran', 'khatm', 'moon.stars.fill', juzComplete, 30, 'Memorize all 30 juz'),
  ];
}

export type PersonalRecord = { id: string; title: string; value: string; symbol: string };

/** The reciter's bests so far. */
export function recordsFor(log: LogRow[]): PersonalRecord[] {
  const noorByDay = new Map<string, number>();
  const countByDay = new Map<string, number>();
  for (const row of log) {
    noorByDay.set(row.day, (noorByDay.get(row.day) ?? 0) + row.noor);
    countByDay.set(row.day, (countByDay.get(row.day) ?? 0) + 1);
  }
  const best = longestStreak(new Set(noorByDay.keys()));
  const most = (map: Map<string, number>) => Math.max(0, ...map.values());
  return [
    { id: 'streak', title: 'Longest streak', value: String(best), symbol: 'flame.fill' },
    { id: 'noor', title: 'Most noor in a day', value: String(most(noorByDay)), symbol: 'sparkle' },
    { id: 'count', title: 'Most recitations in a day', value: String(most(countByDay)), symbol: 'checkmark.seal.fill' },
    { id: 'days', title: 'Days recited', value: String(noorByDay.size), symbol: 'calendar' },
  ];
}
