import { weekStartOf } from '@/lib/calendar';
import { juzRange, surahRange, surahs, TOTAL_JUZ } from '@/data/quran';
import type { LogRow } from '@/lib/db';
import { type Snapshot, summarize } from '@/lib/snapshot';
import { juzComplete } from '@/lib/outline';
import { type DaysSet, restOn } from '@/lib/schedule';
import { dayKey, shiftDay } from '@/lib/strength';

export const NOOR_PER_LEVEL = 500;

export type Level = { level: number; into: number; needed: number };

export function levelFor(noor: number): Level {
  return {
    level: Math.floor(noor / NOOR_PER_LEVEL) + 1,
    into: noor % NOOR_PER_LEVEL,
    needed: NOOR_PER_LEVEL,
  };
}

const NONE: ReadonlySet<string> = new Set();

/**
 * Consecutive active days with at least one recitation, ending today or, if
 * today has none yet, the last active day (so the streak is not shown as lost
 * mid-day). Rest days, where `active` (the days set on that date: lib/schedule `daysAsSet`) is false for its
 * weekday, never break it.
 * Nor do `frozen` days (missed days a streak freeze covered, see `freeze.ts`),
 * which, like rest days, are passed over without being counted.
 */
export function streakFor(
  days: ReadonlySet<string>,
  now: number,
  active?: DaysSet,
  frozen: ReadonlySet<string> = NONE,
): number {
  let key = dayKey(now);
  let count = 0;
  for (let step = 0; step < 4000; step++) {
    if (days.has(key)) count++;
    else if (restOn(active, key) || frozen.has(key)) {
      // A rest day or a frozen day: skip it.
    } else if (step > 0) break;
    const before = shiftDay(key, -1);
    // A date the local calendar skipped (a date-line change) would otherwise be counted over and over.
    if (before === key) break;
    key = before;
  }
  return count;
}

/**
 * The longest run of recited days. Two recited days are in the same run when
 * every day strictly between them is a rest day under `active` or a `frozen`
 * day; the run's length is its number of recited days, as in `streakFor`.
 * Without `active` every day is active, so only calendar-consecutive days
 * (or ones joined by frozen days) join.
 */
export function longestStreak(
  days: ReadonlySet<string>,
  active?: DaysSet,
  frozen: ReadonlySet<string> = NONE,
): number {
  const sorted = [...days].sort();
  let best = 0;
  let run = 0;
  let previous = '';
  for (const day of sorted) {
    run = previous && onlyRestBetween(previous, day, active, frozen) ? run + 1 : 1;
    best = Math.max(best, run);
    previous = day;
  }
  return best;
}

/** True when every calendar day strictly between `from` and `to` is a rest day or a frozen day. */
function onlyRestBetween(from: string, to: string, active: DaysSet | undefined, frozen: ReadonlySet<string>): boolean {
  let key = shiftDay(from, 1);
  while (key < to) {
    if (!restOn(active, key) && !frozen.has(key)) return false;
    const next = shiftDay(key, 1);
    // Never loop on a key that does not advance (a malformed day or a skipped date).
    if (next <= key) return false;
    key = next;
  }
  return true;
}

/**
 * True when some calendar week, Monday to Sunday (lib/calendar), is perfect: every eligible day in it recited, and
 * at least one. A day is eligible when it is set for reciting on that date (`active`, the schedule as it was: see
 * lib/schedule `daysAsSet`), is not a lighter day (`paused`, lib/pause) and is not a day a freeze covered (`frozen`):
 * those are excused, never planned and never missed, so they neither fill a week nor spoil it. A week of rest,
 * frozen or lighter days only is not perfect. A week is decided only once it has ended (owner, 2026-12-02: "the
 * conclusion of the applicable week"): its Sunday is before today, so a week whose last set day is Friday is
 * perfect from the Monday after. Pure and idempotent: the award is this answer, never a stored grant, so asking
 * again never grants it twice.
 */
export function hasPerfectWeek(
  days: ReadonlySet<string>,
  now: number,
  active?: DaysSet,
  frozen: ReadonlySet<string> = NONE,
  paused: ReadonlySet<string> = NONE,
): boolean {
  const today = dayKey(now);
  const mondays = new Set<string>();
  for (const day of days) if (day <= today) mondays.add(weekStartOf(day));
  for (const monday of mondays) {
    // Not before the week has ended.
    if (shiftDay(monday, 6) >= today) continue;
    let any = false;
    let all = true;
    for (let i = 0; i < 7 && all; i++) {
      const day = shiftDay(monday, i);
      if (restOn(active, day) || paused.has(day) || frozen.has(day)) continue;
      if (days.has(day)) any = true;
      else all = false;
    }
    if (any && all) return true;
  }
  return false;
}

/**
 * A juz is memorized (the awards' "First juz", "Five juz", "Solid juz", "Whole Quran") by the Quran tab's rule,
 * lib/outline `juzComplete`: every section counted in the juz (the passages that begin in it) is kept in full. So an
 * award and the juz's row ("17 of 17 sections") always agree, and the 30 add up as `overview().sections` does.
 * A goal for a juz (lib/goals `goalMet`) asks every ayah of the juz's own range instead: it may be met a section
 * earlier or later than this, where a passage crosses the juz's edge; it is named by its range, not called memorized.
 */
export function juzMemorized(snapshot: Snapshot, juz: number): boolean {
  return juzComplete(snapshot, juz);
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

/**
 * `active`: the days set, as they were (lib/schedule `daysAsSet`). `frozen` are the days streak freezes covered: they
 * join a run without counting toward it. `paused`: lighter days (lib/pause), excused from a perfect week.
 */
export function awardsFor(
  snapshot: Snapshot,
  log: LogRow[],
  now: number,
  active?: DaysSet,
  frozen: ReadonlySet<string> = NONE,
  paused: ReadonlySet<string> = NONE,
): Award[] {
  const days = new Set(log.map((row) => row.day));
  const best = longestStreak(days, active, frozen);
  let juzDone = 0;
  let juzSolid = 0;
  for (let juz = 1; juz <= TOTAL_JUZ; juz++) {
    if (juzMemorized(snapshot, juz)) {
      juzDone++;
      if (summarize(snapshot, juzRange(juz), now).strength >= 0.75) juzSolid++;
    }
  }
  let surahsComplete = 0;
  for (let surah = 1; surah <= surahs.length; surah++) {
    const summary = summarize(snapshot, surahRange(surah), now);
    if (summary.memorized === summary.total) surahsComplete++;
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
    count('Perfect week', 'week', 'calendar', hasPerfectWeek(days, now, active, frozen, paused) ? 1 : 0, 1, 'Recite on every set day of a week'),
    count('Steadfast', 'streak40', 'flame.fill', best, 40, '40 day streak'),
    count('Locked in', 'streak100', 'flame.fill', best, 100, '100 day streak'),
    count('No days off', 'streak365', 'flame.fill', best, 365, '365 day streak'),
    count('First recitation', 'first', 'sparkles', log.length, 1, 'Recite once'),
    count('First surah', 'surah1', 'book.fill', surahsComplete, 1, 'Memorize a surah'),
    count('First juz', 'juz1', 'book.closed.fill', juzDone, 1, 'Memorize a juz'),
    count('Five juz', 'juz5', 'books.vertical.fill', juzDone, 5, 'Memorize five juz'),
    count('Solid juz', 'solid1', 'star.fill', juzSolid, 1, 'Hold a juz solid'),
    count('First rescue', 'rescue1', 'drop.fill', rescues, 1, 'Rescue a slipping page'),
    count('50 solid', 'solid50', 'checkmark.seal.fill', solid, 50, 'Recite solidly 50 times'),
    count('Whole Quran', 'khatm', 'moon.stars.fill', juzDone, 30, 'Memorize all 30 juz'),
  ];
}

export type PersonalRecord = { id: string; title: string; value: string; symbol: string };

/** The reciter's bests so far. Frozen days join a streak but are not days recited. */
export function recordsFor(log: LogRow[], active?: DaysSet, frozen: ReadonlySet<string> = NONE): PersonalRecord[] {
  const noorByDay = new Map<string, number>();
  const countByDay = new Map<string, number>();
  for (const row of log) {
    noorByDay.set(row.day, (noorByDay.get(row.day) ?? 0) + row.noor);
    countByDay.set(row.day, (countByDay.get(row.day) ?? 0) + 1);
  }
  const best = longestStreak(new Set(noorByDay.keys()), active, frozen);
  const most = (map: Map<string, number>) => Math.max(0, ...map.values());
  return [
    { id: 'streak', title: 'Longest streak', value: String(best), symbol: 'flame.fill' },
    { id: 'noor', title: 'Most noor in a day', value: String(most(noorByDay)), symbol: 'sparkle' },
    { id: 'count', title: 'Busiest day', value: String(most(countByDay)), symbol: 'checkmark.seal.fill' },
    { id: 'days', title: 'Days recited', value: String(noorByDay.size), symbol: 'calendar' },
  ];
}
