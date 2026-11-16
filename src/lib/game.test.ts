import { surahRange } from '@/data/quran';
import type { LogRow } from '@/lib/db';
import { awardsFor, hasPerfectWeek, longestStreak, streakFor } from '@/lib/game';
import { emptySnapshot } from '@/lib/snapshot';
import { dayKey, shiftDay } from '@/lib/strength';
import { NOW, snapshotOf } from '@/lib/testing';

const ALL = [true, true, true, true, true, true, true];
/** Sunday first: Saturday and Sunday are rest days. */
const WEEKDAYS = [false, true, true, true, true, true, false];

const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const set = (...keys: string[]) => new Set(keys);
const run = (from: string, length: number) => Array.from({ length }, (_, i) => shiftDay(from, i));

/** Mon 7 Sep 2026 to Fri 25 Sep 2026: Monday to Friday for three weeks. */
function threeWeeks(skip: string[] = []): Set<string> {
  const keys: string[] = [];
  for (const start of ['2026-09-07', '2026-09-14', '2026-09-21']) keys.push(...run(start, 5));
  return new Set(keys.filter((k) => !skip.includes(k)));
}
const FRIDAY = at(2026, 9, 25);

describe('streaks', () => {
  it('is zero with no recitations', () => {
    expect(streakFor(set(), FRIDAY, ALL)).toBe(0);
    expect(longestStreak(set(), ALL)).toBe(0);
    expect(longestStreak(set())).toBe(0);
  });

  it('counts seven consecutive active days', () => {
    const days = set(...run('2026-09-19', 7));
    expect(streakFor(days, at(2026, 9, 25), ALL)).toBe(7);
    expect(longestStreak(days, ALL)).toBe(7);
  });

  it('counts three Mon-Fri weeks with a weekend rest as one run of 15', () => {
    const days = threeWeeks();
    expect(streakFor(days, FRIDAY, WEEKDAYS)).toBe(15);
    expect(longestStreak(days, WEEKDAYS)).toBe(15);
  });

  it('without a schedule keeps the calendar-consecutive answer', () => {
    expect(longestStreak(threeWeeks())).toBe(5);
  });

  it('splits a run at a missed active day, the longest being the larger side', () => {
    // Missing Thursday of week two: 8 days before the gap, 6 after.
    const days = threeWeeks(['2026-09-17']);
    expect(longestStreak(days, WEEKDAYS)).toBe(8);
    expect(streakFor(days, FRIDAY, WEEKDAYS)).toBe(6);
  });

  it('counts a recited rest day toward the run without breaking it', () => {
    const days = threeWeeks();
    days.add('2026-09-12'); // Saturday between week one and two
    expect(longestStreak(days, WEEKDAYS)).toBe(16);
    expect(streakFor(days, FRIDAY, WEEKDAYS)).toBe(16);
    // A recited rest day at the end of a gap does not bridge a missed active day.
    expect(longestStreak(set('2026-09-07', '2026-09-09'), WEEKDAYS)).toBe(1);
  });

  it('does not lose the streak when today is not yet recited', () => {
    const days = set('2026-09-23', '2026-09-24');
    expect(streakFor(days, at(2026, 9, 25), ALL)).toBe(2);
  });

  it('is zero when today and yesterday, both active, are not recited', () => {
    const days = set('2026-09-22', '2026-09-23');
    expect(streakFor(days, at(2026, 9, 25), ALL)).toBe(0);
  });

  it('keeps going over a month end and a year end', () => {
    const days = set(...run('2026-12-28', 7)); // 28 Dec to 3 Jan
    expect(streakFor(days, at(2027, 1, 3), ALL)).toBe(7);
    expect(longestStreak(days, ALL)).toBe(7);
    expect(longestStreak(days)).toBe(7);
  });

  it('finds the 23-hour day after clocks go forward (now 00:30 Mon 9 March 2026)', () => {
    const days = set(...run('2026-03-02', 7)); // Mon 2 March to Sun 8 March
    const now = at(2026, 3, 9, 0, 30);
    expect(dayKey(now)).toBe('2026-03-09');
    expect(streakFor(days, now, ALL)).toBe(7);
  });

  it('finds the 25-hour day after clocks go back (now 00:30 Mon 2 November 2026)', () => {
    const days = set(...run('2026-10-26', 7)); // Mon 26 Oct to Sun 1 Nov
    expect(streakFor(days, at(2026, 11, 2, 0, 30), ALL)).toBe(7);
  });

  it('never has longest below current, over random histories and schedules', () => {
    let seed = 12345;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    let live = 0;
    for (let trial = 0; trial < 500; trial++) {
      const active = Array.from({ length: 7 }, () => random() < 0.7);
      const density = 0.3 + random() * 0.65;
      const length = 20 + Math.floor(random() * 200);
      const start = shiftDay('2026-01-01', Math.floor(random() * 300));
      const keys: string[] = [];
      for (let i = 0; i < length; i++) if (random() < density) keys.push(shiftDay(start, i));
      const days = new Set(keys);
      // "Now" falls within a few days of the end of the history, so most trials have a live streak.
      const [year, month, day] = shiftDay(start, length - 1 + Math.floor(random() * 4) - 1).split('-').map(Number);
      const now = at(year, month, day, Math.floor(random() * 24));
      const current = streakFor(days, now, active);
      if (current > 0) live++;
      expect(longestStreak(days, active)).toBeGreaterThanOrEqual(current);
    }
    // The check only means something when the current streak is usually not zero.
    expect(live).toBeGreaterThan(250);
  });
});

describe('streak badges', () => {
  const log = (days: Set<string>): LogRow[] =>
    [...days].map((day) => ({ day, kind: 'old', title: '', rating: 'solid', noor: 10, at: 0 }));
  const earned = (awards: ReturnType<typeof awardsFor>, id: string) => awards.find((a) => a.id === id)?.earned;

  it('earns the 7-day badge across rest days only when the schedule is passed', () => {
    const rows = log(threeWeeks());
    const withSchedule = awardsFor(emptySnapshot(), rows, FRIDAY, WEEKDAYS);
    expect(earned(withSchedule, 'streak3')).toBe(true);
    expect(earned(withSchedule, 'streak7')).toBe(true);
    const without = awardsFor(emptySnapshot(), rows, FRIDAY);
    expect(earned(without, 'streak3')).toBe(true);
    expect(earned(without, 'streak7')).toBe(false);
  });
});

describe('first surah and perfect week', () => {
  const log = (days: Iterable<string>): LogRow[] =>
    [...days].map((day) => ({ day, kind: 'old', title: '', rating: 'solid', noor: 10, at: 0 }));
  const earned = (awards: ReturnType<typeof awardsFor>, id: string) => awards.find((a) => a.id === id)?.earned;

  it('earns First surah once one surah is memorized in full', () => {
    expect(earned(awardsFor(emptySnapshot(), [], NOW), 'surah1')).toBe(false);
    const kawthar = surahRange(108);
    expect(earned(awardsFor(snapshotOf([{ ranges: [kawthar], strength: 0.8, reviewedDaysAgo: 1 }]), [], NOW), 'surah1')).toBe(true);
    // All but its last ayah is not the surah.
    const most = { start: kawthar.start, end: kawthar.end - 1 };
    expect(earned(awardsFor(snapshotOf([{ ranges: [most], strength: 0.8, reviewedDaysAgo: 1 }]), [], NOW), 'surah1')).toBe(false);
  });

  // Sun 13 Sep 2026 to Sat 19 Sep 2026 is one calendar week.
  const week = run('2026-09-13', 7);

  it('needs every active day of one calendar week, Sunday to Saturday', () => {
    expect(hasPerfectWeek(set(...week), at(2026, 9, 19), ALL)).toBe(true);
    expect(hasPerfectWeek(set(...week.filter((d) => d !== '2026-09-16')), at(2026, 9, 25), ALL)).toBe(false);
    // Seven days in a row across two weeks (Wednesday to Tuesday) fill neither.
    expect(hasPerfectWeek(set(...run('2026-09-16', 7)), at(2026, 9, 25), ALL)).toBe(false);
  });

  it('passes over rest days, but a week of rest days alone does not count', () => {
    const weekdays = week.slice(1, 6);
    expect(hasPerfectWeek(set(...weekdays), at(2026, 9, 25), WEEKDAYS)).toBe(true);
    expect(hasPerfectWeek(set(...weekdays), at(2026, 9, 25), ALL)).toBe(false);
    expect(hasPerfectWeek(set(...week), at(2026, 9, 25), ALL.map(() => false))).toBe(false);
  });

  it('waits for the week to reach its Saturday', () => {
    expect(hasPerfectWeek(set(...week.slice(0, 6)), at(2026, 9, 18), ALL)).toBe(false);
    expect(hasPerfectWeek(set(...week), at(2026, 9, 19, 8), ALL)).toBe(true);
  });

  it('is the Perfect week award', () => {
    expect(earned(awardsFor(emptySnapshot(), log(week), at(2026, 9, 20), ALL), 'week')).toBe(true);
    expect(earned(awardsFor(emptySnapshot(), log(week.slice(0, 6)), at(2026, 9, 20), ALL), 'week')).toBe(false);
  });
});
