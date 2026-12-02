import type { LogRow } from '@/lib/db';
import {
  daysToNextFreeze,
  type FreezeState,
  type Settled,
  MAX_FREEZES,
  NO_FREEZES,
  readFreezes,
  resettleFreezes,
  settleFreezes,
  settleRecitation,
  unseenFreeze,
} from '@/lib/freeze';
import { awardsFor, longestStreak, recordsFor, streakFor } from '@/lib/game';
import { daysAsSet, daysFor, type DaysSet, type ScheduleChange, withDays } from '@/lib/schedule';
import { emptySnapshot } from '@/lib/snapshot';
import { dayKey, shiftDay } from '@/lib/strength';

const ALL = [true, true, true, true, true, true, true];
/** Sunday first: Saturday and Sunday are rest days. */
const WEEKDAYS = [false, true, true, true, true, true, false];

/** Local time on a YYYY-MM-DD day (the suite runs in America/New_York). */
const at = (key: string, h = 12, min = 0) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, h, min).getTime();
};

/**
 * One reciter's phone, driven the way the store drives the lib: opening the app
 * settles freezes; finishing a recitation adds its day and settles in the same step.
 */
class Phone {
  state: FreezeState;
  recited = new Set<string>();
  earned: string[] = [];
  spent: string[] = [];
  constructor(
    readonly active: DaysSet = ALL,
    state: FreezeState = NO_FREEZES,
  ) {
    this.state = state;
  }
  open(time: number) {
    const change = settleFreezes(this.state, this.recited, this.active, dayKey(time));
    this.take(change);
    return change;
  }
  recite(time: number, startedAt = time) {
    const day = dayKey(startedAt);
    this.recited.add(day);
    const change = settleRecitation(this.state, this.recited, this.active, dayKey(time), day);
    this.take(change);
    return change;
  }
  streak(time: number) {
    return streakFor(this.recited, time, this.active, new Set(this.state.frozen));
  }
  private take(change: ReturnType<typeof settleFreezes>) {
    this.state = change.state;
    this.earned.push(...change.earned);
    this.spent.push(...change.spent);
  }
  /**
   * Plays one character per day from `start`: R opens the app at 09:00 and recites
   * at 20:00, `.` opens it at 09:00 without reciting, `-` leaves it closed all day.
   * Returns each day's streak and freezes held, read at 23:00.
   */
  play(start: string, script: string): { day: string; streak: number; held: number }[] {
    const out: { day: string; streak: number; held: number }[] = [];
    [...script].forEach((c, i) => {
      const day = shiftDay(start, i);
      if (c !== '-') this.open(at(day, 9));
      if (c === 'R') this.recite(at(day, 20));
      out.push({ day, streak: this.streak(at(day, 23)), held: this.state.held });
    });
    return out;
  }
}

const streaks = (rows: { streak: number }[]) => rows.map((r) => r.streak);
const helds = (rows: { held: number }[]) => rows.map((r) => r.held);
/** What settling decided, without the replay point (an internal checkpoint that may sit on a different day). */
const settled = ({ held, frozen, milestones, through }: FreezeState): Settled => ({ held, frozen, milestones, through });

/** Seeded so every run checks the same histories. */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A random history: schedule, freezes held at the start, and per day whether it is recited and whether the app is opened. */
function history(random: () => number) {
  const restful = random() < 0.4;
  const active = Array.from({ length: 7 }, () => !restful || random() < 0.7);
  const length = 8 + Math.floor(random() * 40);
  const density = 0.55 + random() * 0.4;
  const recite = Array.from({ length }, () => random() < density);
  const opened = Array.from({ length }, () => random() < 0.6);
  const start = shiftDay('2026-01-05', Math.floor(random() * 330));
  const held = Math.floor(random() * (MAX_FREEZES + 1));
  return { active, recite, opened, start, held, length };
}

const startingAt = (start: string, held: number): FreezeState => ({ ...NO_FREEZES, held, through: shiftDay(start, -1) });

describe('a 30-day run with misses', () => {
  // Tue 1 Sep 2026, every day active.
  const script = 'RRRRRRR' + 'RRRRRRR' + 'RRRRRRR' + '.' + 'RRRRR' + '.' + 'RR';
  const phone = new Phone();
  const days = phone.play('2026-09-01', script);

  it('counts only recited days, holding across both misses', () => {
    expect(streaks(days)).toEqual([
      1, 2, 3, 4, 5, 6, 7, //
      8, 9, 10, 11, 12, 13, 14,
      15, 16, 17, 18, 19, 20, 21,
      21, // day 22 missed: still 21 while today is not yet lost
      22, 23, 24, 25, 26,
      26, // day 28 missed
      27, 28,
    ]);
  });

  it('earns at 7 and 14, earns nothing at 21 at the cap, spends one per miss, earns again at 28', () => {
    expect(helds(days)).toEqual([
      0, 0, 0, 0, 0, 0, 1, //
      1, 1, 1, 1, 1, 1, 2,
      2, 2, 2, 2, 2, 2, 2,
      2, // day 22's miss is settled when the app opens on day 23
      1, 1, 1, 1, 1,
      1,
      0, 1,
    ]);
    expect(phone.earned).toEqual(['2026-09-07', '2026-09-14', '2026-09-30']);
    expect(phone.spent).toEqual(['2026-09-22', '2026-09-28']);
    expect(phone.state.frozen).toEqual(['2026-09-22', '2026-09-28']);
  });

  it('keeps frozen days out of days recited, but inside the longest streak', () => {
    const log: LogRow[] = [...phone.recited].map((day) => ({ day, kind: 'old', title: '', rating: 'solid', noor: 10, at: 0 }));
    const frozen = new Set(phone.state.frozen);
    const records = recordsFor(log, ALL, frozen);
    expect(records.find((r) => r.id === 'days')?.value).toBe('28');
    expect(records.find((r) => r.id === 'streak')?.value).toBe('28');
    // Without the frozen days the same history is three short runs.
    expect(recordsFor(log, ALL).find((r) => r.id === 'streak')?.value).toBe('21');
  });
});

describe('earning', () => {
  it('earns one at 7 and one at 14, then holds at most two', () => {
    const phone = new Phone();
    const days = phone.play('2026-09-01', 'R'.repeat(35));
    expect(days[6].held).toBe(1);
    expect(days[13].held).toBe(2);
    expect(days[34].held).toBe(MAX_FREEZES);
    expect(phone.earned).toHaveLength(2);
  });

  it('does not bank a multiple reached at the cap', () => {
    const phone = new Phone();
    // 21 days (the 21st earns nothing at the cap), one miss, then six more: 27 recited.
    phone.play('2026-09-01', 'R'.repeat(21) + '.' + 'R'.repeat(6));
    expect(phone.state.held).toBe(1);
    // The 28th recited day is the next multiple, and that one earns.
    expect(phone.recite(at('2026-09-29', 20)).earned).toEqual(['2026-09-29']);
    expect(phone.state.held).toBe(2);
  });

  it('does not count a frozen day: the next freeze still needs seven more recited days', () => {
    const phone = new Phone();
    const days = phone.play('2026-09-01', 'RRRRRRR' + '.' + 'RRRRRRR');
    expect(days[7].streak).toBe(7); // the frozen day
    expect(days[8].streak).toBe(8);
    // Day 14 on the calendar is only the 13th recited day: no freeze.
    expect(days[13].streak).toBe(13);
    expect(days[13].held).toBe(0);
    // The 14th recited day earns it.
    expect(days[14].streak).toBe(14);
    expect(days[14].held).toBe(1);
  });

  it('reports the recitation that earned, once, however many times it settles', () => {
    const phone = new Phone();
    phone.play('2026-09-01', 'RRRRRR');
    const change = phone.recite(at('2026-09-07', 20));
    expect(change.earned).toEqual(['2026-09-07']);
    // A second recitation the same day, and reopening the app, earn nothing more.
    expect(phone.recite(at('2026-09-07', 21)).earned).toEqual([]);
    expect(phone.open(at('2026-09-07', 22)).changed).toBe(false);
    expect(phone.state.held).toBe(1);
  });

  it('counts the days to the next freeze from the shown streak', () => {
    expect(daysToNextFreeze(0)).toBe(7);
    expect(daysToNextFreeze(6)).toBe(1);
    expect(daysToNextFreeze(7)).toBe(7);
    expect(daysToNextFreeze(13)).toBe(1);
  });
});

describe('missed days', () => {
  it('a single miss with a freeze keeps the streak', () => {
    const phone = new Phone();
    const days = phone.play('2026-09-01', 'RRRRRRR' + '.' + 'R');
    expect(streaks(days).slice(6)).toEqual([7, 7, 8]);
    expect(phone.state.frozen).toEqual(['2026-09-08']);
    expect(phone.state.held).toBe(0);
  });

  it('a single miss without a freeze ends the streak', () => {
    const phone = new Phone();
    const days = phone.play('2026-09-01', 'RRRRR' + '.' + '.' + 'R');
    // On the missed day itself the streak still shows; the next day it is gone.
    expect(streaks(days)).toEqual([1, 2, 3, 4, 5, 5, 0, 1]);
    expect(phone.state.frozen).toEqual([]);
  });

  it('two misses with one freeze: the first is covered, the second ends the streak and the freeze comes back', () => {
    const phone = new Phone();
    const days = phone.play('2026-09-01', 'RRRRRRR' + '..' + '.' + 'R');
    expect(streaks(days).slice(6)).toEqual([7, 7, 7, 0, 1]);
    // After the first midnight the first miss is covered...
    expect(helds(days).slice(6, 9)).toEqual([1, 1, 0]);
    // ...but the second ends the streak anyway, so a freeze is only used up if the
    // streak survives the gap: it is given back and the first miss is no longer frozen.
    expect(days[9].held).toBe(1);
    expect(phone.state.frozen).toEqual([]);
    expect(phone.state.held).toBe(1);
  });

  it('gives back the freezes on covered days before a break, across rest days, never above the cap', () => {
    // Mon-Fri, but reciting weekends too: 14 days earn two. Thu 24 and Fri 25 Sep covered, Mon 28 missed too.
    const phone = new Phone(WEEKDAYS);
    phone.play('2026-09-07', 'R'.repeat(14) + 'RRR' + '..' + '..' + '.');
    expect(phone.state.frozen).toEqual(['2026-09-24', '2026-09-25']);
    expect(phone.open(at('2026-09-29', 9)).returned).toEqual(['2026-09-24', '2026-09-25']);
    expect(phone.state).toMatchObject({ held: 2, frozen: [] });
    expect(phone.streak(at('2026-09-29', 9))).toBe(0);
  });

  it('keeps the freezes before an earlier recited day when a later gap breaks', () => {
    const phone = new Phone();
    // 14 recited, a covered miss, one recited day, then two misses with one freeze left.
    phone.play('2026-09-01', 'R'.repeat(14) + '.' + 'R' + '..' + '.');
    // The first gap was survived: its freeze stays spent. The second gap's freeze comes back.
    expect(phone.state.frozen).toEqual(['2026-09-15']);
    expect(phone.state.held).toBe(1);
  });

  it('does not leave the spent notice on a day whose freeze was given back', () => {
    const phone = new Phone();
    phone.play('2026-09-01', 'RRRRRRR' + '..');
    expect(unseenFreeze(phone.state, null)).toEqual({ day: '2026-09-08', count: 1 });
    phone.open(at('2026-09-10', 9));
    expect(unseenFreeze(phone.state, null)).toBeNull();
  });

  it('two misses with two freezes are both covered', () => {
    const phone = new Phone();
    const days = phone.play('2026-09-01', 'R'.repeat(14) + '..' + 'R');
    expect(streaks(days).slice(13)).toEqual([14, 14, 14, 15]);
    expect(phone.state.frozen).toEqual(['2026-09-15', '2026-09-16']);
    expect(phone.state.held).toBe(0);
  });

  it('spends nothing when there is no streak to protect', () => {
    const phone = new Phone();
    phone.play('2026-09-01', '....');
    expect(phone.state).toMatchObject({ held: 0, frozen: [] });
  });

  it('a week away with the app closed is settled in one go on return', () => {
    const away = new Phone();
    away.play('2026-09-01', 'R'.repeat(14));
    expect(away.state.held).toBe(2);
    // Closed for seven days, opened on the eighth.
    away.play('2026-09-15', '-------');
    const change = away.open(at('2026-09-22', 9));
    // Two days covered, the third ends the streak, so both freezes come back: nothing is spent.
    expect(change.spent).toEqual([]);
    expect(away.state).toMatchObject({ held: 2, frozen: [] });
    expect(away.streak(at('2026-09-22', 9))).toBe(0);

    // The same week with the app opened every day (but nothing recited) ends in the same state.
    const daily = new Phone();
    daily.play('2026-09-01', 'R'.repeat(14) + '.......' + '.');
    expect(settled(daily.state)).toEqual(settled(away.state));
  });

  it('a covered weekend away keeps the freeze spent when the reciter comes back in time', () => {
    const phone = new Phone();
    phone.play('2026-09-01', 'R'.repeat(14) + '--');
    phone.recite(at('2026-09-17', 20));
    expect(phone.state).toMatchObject({ held: 0, frozen: ['2026-09-15', '2026-09-16'] });
    expect(phone.streak(at('2026-09-17', 23))).toBe(15);
  });
});

describe('rest days', () => {
  // Mon 7 Sep 2026; Mon-Fri active.
  it('never cost a freeze', () => {
    const phone = new Phone(WEEKDAYS);
    phone.play('2026-09-07', 'RRRRR' + '..' + 'RRRRR' + '..' + 'RRRRR' + '--');
    expect(phone.state.held).toBe(2); // 7 and 14 recited days, over the weekends
    expect(phone.state.frozen).toEqual([]);
    expect(phone.streak(at('2026-09-27', 23))).toBe(15);
  });

  it('a missed Friday, then the weekend with the app closed, then back on Monday', () => {
    const phone = new Phone(WEEKDAYS);
    // Two full weeks earn two; week three misses Friday 25 Sep.
    phone.play('2026-09-07', 'RRRRR--RRRRR--RRRR');
    expect(phone.state.held).toBe(2);
    phone.play('2026-09-25', '---');
    phone.open(at('2026-09-28', 9));
    expect(phone.state.frozen).toEqual(['2026-09-25']);
    expect(phone.state.held).toBe(1);
    expect(phone.streak(at('2026-09-28', 9))).toBe(14);
    phone.recite(at('2026-09-28', 20));
    expect(phone.streak(at('2026-09-28', 23))).toBe(15);
  });

  it('a missed Friday with no freeze ends the streak by Monday', () => {
    const phone = new Phone(WEEKDAYS);
    phone.play('2026-09-07', 'RRRR' + '---');
    phone.open(at('2026-09-14', 9));
    expect(phone.state.frozen).toEqual([]);
    expect(phone.streak(at('2026-09-14', 9))).toBe(0);
  });

  it('a miss followed by rest days spends exactly one', () => {
    const phone = new Phone(WEEKDAYS);
    phone.play('2026-09-07', 'RRRRR--RRRR' + '...' + 'R');
    expect(phone.spent).toEqual(['2026-09-18']);
    expect(phone.state.held).toBe(0);
    expect(phone.streak(at('2026-09-21', 23))).toBe(10);
  });
});

describe('settling is idempotent', () => {
  it('00:01 and 09:00 on the same day give the same state', () => {
    const phone = new Phone();
    phone.play('2026-09-01', 'RRRRRRR' + '-');
    const first = phone.open(at('2026-09-09', 0, 1));
    expect(first.spent).toEqual(['2026-09-08']);
    const saved = phone.state;
    const again = phone.open(at('2026-09-09', 9));
    expect(again.changed).toBe(false);
    expect(again.spent).toEqual([]);
    expect(phone.state).toBe(saved);
    expect(phone.open(at('2026-09-09', 23, 59)).changed).toBe(false);
  });

  it('never freezes today while it is still today', () => {
    const phone = new Phone();
    phone.play('2026-09-01', 'RRRRRRR');
    phone.open(at('2026-09-08', 23, 59));
    expect(phone.state.frozen).toEqual([]);
    expect(phone.state.held).toBe(1);
  });

  it('settles a missed day and a recitation together when nothing ran in between', () => {
    const phone = new Phone();
    phone.play('2026-09-01', 'RRRRRRR' + '-');
    // The app was not opened on day 8; the first thing that happens on day 9 is a recitation.
    const change = phone.recite(at('2026-09-09', 20));
    expect(change.spent).toEqual(['2026-09-08']);
    expect(phone.streak(at('2026-09-09', 23))).toBe(8);
  });

  it('a recitation begun before midnight gives back the freeze spent on its day', () => {
    const phone = new Phone();
    phone.play('2026-09-01', 'RRRRRR');
    // Day 7's recitation starts at 23:50 and is saved at 00:05 on day 8, after the
    // midnight reconcile settled day 7 as missed (no freeze held, so a break).
    phone.open(at('2026-09-07', 9));
    phone.open(at('2026-09-08', 0, 1));
    expect(phone.streak(at('2026-09-08', 0, 1))).toBe(0);
    const change = phone.recite(at('2026-09-08', 0, 5), at('2026-09-07', 23, 50));
    expect(change.earned).toEqual(['2026-09-07']);
    expect(phone.state.held).toBe(1);
    expect(phone.streak(at('2026-09-08', 0, 5))).toBe(7);
  });

  it('a late recitation on a day a freeze covered refunds that freeze', () => {
    const phone = new Phone();
    phone.play('2026-09-01', 'RRRRRRR' + '.');
    phone.open(at('2026-09-09', 0, 1));
    expect(phone.state).toMatchObject({ held: 0, frozen: ['2026-09-08'] });
    phone.recite(at('2026-09-09', 0, 10), at('2026-09-08', 23, 55));
    expect(phone.state).toMatchObject({ held: 1, frozen: [] });
    expect(phone.streak(at('2026-09-09', 1))).toBe(8);
  });
});

describe('path independence, over many random histories', () => {
  it('settling one midnight at a time equals one catch-up pass after the app was closed', () => {
    const random = rng(2026);
    for (let trial = 0; trial < 1500; trial++) {
      const h = history(random);
      // Opened twice every day, around the recitation.
      const daily = new Phone(h.active, startingAt(h.start, h.held));
      // Opened only to recite (and on its random days); closed otherwise, so misses are found late.
      const sparse = new Phone(h.active, startingAt(h.start, h.held));
      for (let i = 0; i < h.length; i++) {
        const day = shiftDay(h.start, i);
        daily.open(at(day, 0, 1));
        if (h.opened[i]) sparse.open(at(day, 9));
        if (h.recite[i]) {
          daily.recite(at(day, 20));
          sparse.recite(at(day, 20));
        }
        daily.open(at(day, 23, 59));
      }
      const back = at(shiftDay(h.start, h.length + 3), 9);
      daily.open(back);
      sparse.open(back);
      expect(settled(sparse.state)).toEqual(settled(daily.state));
    }
  });

  it('a recitation begun yesterday and saved after midnight ends where reciting on time would have', () => {
    const random = rng(7);
    let reopened = 0;
    for (let trial = 0; trial < 3000; trial++) {
      const h = history(random);
      const last = h.length - 1;
      const late = new Phone(h.active, startingAt(h.start, h.held));
      const onTime = new Phone(h.active, startingAt(h.start, h.held));
      const midnight = random() < 0.7; // whether the app settled at midnight before the save
      for (let i = 0; i < last; i++) {
        const day = shiftDay(h.start, i);
        for (const phone of [late, onTime]) {
          if (h.opened[i]) phone.open(at(day, 9));
          if (h.recite[i]) phone.recite(at(day, 20));
        }
      }
      const lastDay = shiftDay(h.start, last);
      const next = shiftDay(lastDay, 1);
      // On time: begun at 23:40 and saved at 23:55. Late: begun at 23:50, saved at 00:05.
      onTime.recite(at(lastDay, 23, 55), at(lastDay, 23, 40));
      if (midnight) late.open(at(next, 0, 1));
      if (late.state.through !== null && late.state.through >= lastDay) reopened++;
      late.recite(at(next, 0, 5), at(lastDay, 23, 50));
      onTime.open(at(next, 0, 10));
      late.open(at(next, 0, 10));
      expect(settled(late.state)).toEqual(settled(onTime.state));
      // And they stay together afterwards.
      for (let i = 1; i <= 10; i++) {
        const day = shiftDay(next, i - 1);
        const recites = random() < 0.7;
        for (const phone of [late, onTime]) {
          phone.open(at(day, 9));
          if (recites) phone.recite(at(day, 20));
        }
      }
      expect(settled(late.state)).toEqual(settled(onTime.state));
    }
    // The check only means something if the give-back path actually ran often.
    expect(reopened).toBeGreaterThan(1500);
  });
});

describe('a change of set days (lib/schedule): settled days keep the schedule they had', () => {
  /** A random week of set days, at least one on. */
  const week = (random: () => number) => {
    const days = Array.from({ length: 7 }, () => random() < 0.7);
    if (!days.some(Boolean)) days[Math.floor(random() * 7)] = true;
    return days;
  };

  it('settling one midnight at a time equals one catch-up pass, with the days changed along the way', () => {
    const random = rng(4242);
    for (let trial = 0; trial < 1000; trial++) {
      const h = history(random);
      // The store's history: kept from the first day, changed (from tomorrow) on random days.
      let kept: ScheduleChange[] = withDays([], h.active, h.start);
      const set: DaysSet = (day) => daysFor(daysAsSet(kept, h.active), day) ?? ALL;
      const daily = new Phone(set, startingAt(h.start, h.held));
      const sparse = new Phone(set, startingAt(h.start, h.held));
      for (let i = 0; i < h.length; i++) {
        const day = shiftDay(h.start, i);
        daily.open(at(day, 0, 1));
        if (h.opened[i]) sparse.open(at(day, 9));
        if (random() < 0.15) kept = withDays(kept, week(random), day);
        if (h.recite[i]) {
          daily.recite(at(day, 20));
          sparse.recite(at(day, 20));
        }
        daily.open(at(day, 23, 59));
        // Idempotent: settling again at the same moment changes nothing.
        expect(daily.open(at(day, 23, 59)).changed).toBe(false);
      }
      const back = at(shiftDay(h.start, h.length + 3), 9);
      daily.open(back);
      sparse.open(back);
      expect(settled(sparse.state)).toEqual(settled(daily.state));
      // And settling the whole history again from scratch gives the same.
      const today = dayKey(back);
      expect(settled(resettleFreezes(NO_FREEZES, daily.recited, set, today).state)).toEqual(
        settled(resettleFreezes(NO_FREEZES, sparse.recited, set, today).state),
      );
    }
  });

  it('a change of days made today never moves a day already settled', () => {
    const random = rng(99);
    for (let trial = 0; trial < 800; trial++) {
      const h = history(random);
      const kept = withDays([], h.active, h.start);
      const recited = new Set<string>();
      for (let i = 0; i < h.length; i++) if (h.recite[i]) recited.add(shiftDay(h.start, i));
      const today = shiftDay(h.start, h.length);
      const before = resettleFreezes(NO_FREEZES, recited, daysAsSet(kept, h.active), today).state;
      const changed = week(random);
      // Today's settings change: the history takes it from tomorrow; settings.days (current) is the new week.
      const after = resettleFreezes(NO_FREEZES, recited, daysAsSet(withDays(kept, changed, today), changed), today).state;
      expect(settled(after)).toEqual(settled(before));
      const at23 = at(today, 23);
      expect(streakFor(recited, at23, daysAsSet(withDays(kept, changed, today), changed), new Set(after.frozen))).toBe(
        streakFor(recited, at23, daysAsSet(kept, h.active), new Set(before.frozen)),
      );
    }
  });

  it('a weekday made a rest day from tomorrow leaves the miss on it last week a miss', () => {
    // Mon 2026-03-02 to Sun 2026-03-08, every day set; Wednesday the 4th missed with no freeze.
    let kept: ScheduleChange[] = withDays([], ALL, '2026-03-02');
    const recited = new Set(['2026-03-02', '2026-03-03', '2026-03-05', '2026-03-06', '2026-03-07', '2026-03-08']);
    // On Sunday the 8th, Wednesdays become rest days (from Monday the 9th).
    kept = withDays(kept, [true, true, true, false, true, true, true], '2026-03-08');
    const set = daysAsSet(kept, [true, true, true, false, true, true, true]);
    expect(streakFor(recited, at('2026-03-08', 20), set)).toBe(4);
    // Under today's days alone the miss would have vanished.
    expect(streakFor(recited, at('2026-03-08', 20), [true, true, true, false, true, true, true])).toBe(6);
    // The next Wednesday (the 11th) is a rest day: passed over.
    recited.add('2026-03-09').add('2026-03-10').add('2026-03-12');
    expect(streakFor(recited, at('2026-03-12', 20), set)).toBe(7);
  });
});

describe('clock changes', () => {
  it('settles a miss on the 23-hour day clocks go forward (Sun 8 March 2026)', () => {
    const phone = new Phone();
    phone.play('2026-03-01', 'RRRRRRR' + '.');
    expect(phone.open(at('2026-03-09', 0, 30)).spent).toEqual(['2026-03-08']);
    expect(phone.open(at('2026-03-09', 9)).changed).toBe(false);
    phone.recite(at('2026-03-09', 20));
    expect(phone.streak(at('2026-03-09', 23))).toBe(8);
  });

  it('settles a miss on the 25-hour day clocks go back (Sun 1 November 2026)', () => {
    const phone = new Phone();
    phone.play('2026-10-25', 'RRRRRRR' + '.');
    // 01:30 happens twice on 1 Nov; reconcile at both and at 00:30 the next day.
    phone.open(new Date(2026, 10, 1, 1, 30).getTime());
    phone.open(new Date(2026, 10, 1, 1, 30).getTime() + 3600_000);
    expect(phone.state.frozen).toEqual([]);
    expect(phone.open(at('2026-11-02', 0, 30)).spent).toEqual(['2026-11-01']);
    phone.recite(at('2026-11-02', 20));
    expect(phone.streak(at('2026-11-02', 23))).toBe(8);
  });
});

describe('saved state', () => {
  it.each([null, '', 'not json', '[]', '"x"', '42', 'null', '{"held":"2"}', '{"held":9}', '{"held":-1}', '{"held":1.5}'])(
    'reads %p as no freezes',
    (text) => {
      expect(readFreezes(text).held).toBe(0);
      expect(readFreezes(text).frozen).toEqual([]);
    },
  );

  it('keeps the readable fields and drops the rest', () => {
    const state = readFreezes(
      JSON.stringify({ held: 1, frozen: ['2026-09-08', 'tuesday', 7, '2026-09-01', '2026-09-08'], milestones: 'x', through: '9 Sep' }),
    );
    expect(state).toEqual({ held: 1, frozen: ['2026-09-01', '2026-09-08'], milestones: [], through: null, base: null });
  });

  it('round-trips', () => {
    const phone = new Phone();
    phone.play('2026-09-01', 'R'.repeat(14) + '.R');
    expect(readFreezes(JSON.stringify(phone.state))).toEqual(phone.state);
  });

  it('starts afresh from corrupt state without granting or spending for the past', () => {
    const recited = new Set(Array.from({ length: 20 }, (_, i) => shiftDay('2026-09-01', i)));
    const change = settleFreezes(readFreezes('{oops'), recited, ALL, '2026-09-25');
    expect(settled(change.state)).toEqual({ held: 0, frozen: [], milestones: [], through: '2026-09-24' });
  });

  it('settles at most a year back after a very long absence', () => {
    const recited = new Set(['2020-01-01']);
    const state: FreezeState = { held: 2, frozen: [], milestones: [], through: '2020-01-01', base: null };
    const change = settleFreezes(state, recited, ALL, '2026-09-25');
    expect(change.state.through).toBe('2026-09-24');
    expect(change.state.held).toBe(2);
  });
});

describe('the spent-freeze notice', () => {
  it('names the newest unseen frozen day and how many there are', () => {
    const state: FreezeState = { held: 0, frozen: ['2026-09-08', '2026-09-15', '2026-09-16'], milestones: [], through: '2026-09-16', base: null };
    expect(unseenFreeze(state, null)).toEqual({ day: '2026-09-16', count: 3 });
    expect(unseenFreeze(state, '2026-09-08')).toEqual({ day: '2026-09-16', count: 2 });
    expect(unseenFreeze(state, '2026-09-16')).toBeNull();
    expect(unseenFreeze(NO_FREEZES, null)).toBeNull();
  });
});

describe('streak functions with frozen days', () => {
  const run = (from: string, length: number) => Array.from({ length }, (_, i) => shiftDay(from, i));
  const log = (days: string[]): LogRow[] => days.map((day) => ({ day, kind: 'old', title: '', rating: 'solid', noor: 10, at: 0 }));

  it('passes over a frozen day without counting it, in the current and the longest streak', () => {
    const days = new Set([...run('2026-09-01', 4), ...run('2026-09-06', 4)]); // 5 Sep missed
    const frozen = new Set(['2026-09-05']);
    expect(streakFor(days, at('2026-09-09'), ALL)).toBe(4);
    expect(streakFor(days, at('2026-09-09'), ALL, frozen)).toBe(8);
    expect(longestStreak(days, ALL)).toBe(4);
    expect(longestStreak(days, ALL, frozen)).toBe(8);
  });

  it('earns the 7-day badge over a frozen day, not on the frozen day', () => {
    const earned = (days: string[], frozen: string[]) =>
      awardsFor(emptySnapshot(), log(days), at('2026-09-20'), ALL, new Set(frozen)).find((a) => a.id === 'streak7')?.earned;
    expect(earned([...run('2026-09-01', 3), ...run('2026-09-05', 3)], ['2026-09-04'])).toBe(false); // 6 recited
    expect(earned([...run('2026-09-01', 3), ...run('2026-09-05', 4)], ['2026-09-04'])).toBe(true);
    expect(earned([...run('2026-09-01', 3), ...run('2026-09-05', 4)], [])).toBe(false);
  });
});

describe('settling again after the past changed (a deleted entry)', () => {
  it('equals settling night by night from the first recited day, for random histories over two years', () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let run = 0; run < 40; run++) {
      const first = shiftDay('2024-11-01', Math.floor(rand() * 30));
      const today = shiftDay(first, 400 + Math.floor(rand() * 300));
      const active = run % 2 ? ALL : WEEKDAYS;
      const recited = new Set<string>();
      for (let d = first; d <= today; d = shiftDay(d, 1)) if (d === first || rand() < 0.8) recited.add(d);
      let nightly: FreezeState = { held: 0, frozen: [], milestones: [], through: shiftDay(first, -1), base: null };
      for (let d = first; d <= today; d = shiftDay(d, 1)) {
        const upTo = new Set([...recited].filter((r) => r <= d));
        nightly = settleFreezes(nightly, upTo, active, d).state;
      }
      const again = resettleFreezes(NO_FREEZES, recited, active, today).state;
      expect([run, again.held, again.frozen, again.milestones, again.through]).toEqual([run, nightly.held, nightly.frozen, nightly.milestones, nightly.through]);
    }
  });

  it('a seventh day taken out takes back the freeze it earned', () => {
    const days = Array.from({ length: 7 }, (_, i) => shiftDay('2026-11-01', i));
    const full = resettleFreezes(NO_FREEZES, new Set(days), ALL, days[6]);
    expect(full.state.held).toBe(1);
    const without = resettleFreezes(full.state, new Set(days.slice(0, 6)), ALL, days[6]);
    expect(without.state.held).toBe(0);
    expect(without.changed).toBe(true);
  });
});
