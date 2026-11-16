import type { LogRow } from '@/lib/db';
import {
  daysToNextFreeze,
  type FreezeState,
  MAX_FREEZES,
  NO_FREEZES,
  readFreezes,
  settleFreezes,
  settleRecitation,
  unseenFreeze,
} from '@/lib/freeze';
import { awardsFor, longestStreak, recordsFor, streakFor } from '@/lib/game';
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
    readonly active: boolean[] = ALL,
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

  it('two misses with one freeze: the first is covered, the second ends the streak', () => {
    const phone = new Phone();
    const days = phone.play('2026-09-01', 'RRRRRRR' + '..' + '.' + 'R');
    expect(streaks(days).slice(6)).toEqual([7, 7, 7, 0, 1]);
    // Stated rule: oldest day first, so the freeze is spent on the first miss even
    // though the second then ends the streak. It cannot be known at the first midnight.
    expect(phone.state.frozen).toEqual(['2026-09-08']);
    expect(phone.state.held).toBe(0);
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
    expect(change.spent).toEqual(['2026-09-15', '2026-09-16']);
    expect(away.state.held).toBe(0);
    expect(away.streak(at('2026-09-22', 9))).toBe(0);

    // The same week with the app opened every day (but nothing recited) ends in the same state.
    const daily = new Phone();
    daily.play('2026-09-01', 'R'.repeat(14) + '.......' + '.');
    expect(daily.state).toEqual(away.state);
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
    expect(state).toEqual({ held: 1, frozen: ['2026-09-01', '2026-09-08'], milestones: [], through: null });
  });

  it('round-trips', () => {
    const phone = new Phone();
    phone.play('2026-09-01', 'R'.repeat(14) + '.R');
    expect(readFreezes(JSON.stringify(phone.state))).toEqual(phone.state);
  });

  it('starts afresh from corrupt state without granting or spending for the past', () => {
    const recited = new Set(Array.from({ length: 20 }, (_, i) => shiftDay('2026-09-01', i)));
    const change = settleFreezes(readFreezes('{oops'), recited, ALL, '2026-09-25');
    expect(change.state).toEqual({ held: 0, frozen: [], milestones: [], through: '2026-09-24' });
  });

  it('settles at most a year back after a very long absence', () => {
    const recited = new Set(['2020-01-01']);
    const state: FreezeState = { held: 2, frozen: [], milestones: [], through: '2020-01-01' };
    const change = settleFreezes(state, recited, ALL, '2026-09-25');
    expect(change.state.through).toBe('2026-09-24');
    expect(change.state.held).toBe(2);
  });
});

describe('the spent-freeze notice', () => {
  it('names the newest unseen frozen day and how many there are', () => {
    const state: FreezeState = { held: 0, frozen: ['2026-09-08', '2026-09-15', '2026-09-16'], milestones: [], through: '2026-09-16' };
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
