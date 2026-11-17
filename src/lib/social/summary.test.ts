import { passageRange, TOTAL_PASSAGES } from '@/data/quran';
import { NO_KHATM } from '@/lib/khatm';
import { juzCounts } from '@/lib/outline';
import { overview } from '@/lib/overview';
import { endPause, NO_PAUSE, PAUSE_MAX_DAYS, startPause } from '@/lib/pause';
import { DEFAULT_SETTINGS } from '@/lib/plan';
import { emptySnapshot, withRows } from '@/lib/snapshot';
import { AyahState, dayKey, shiftDay } from '@/lib/strength';
import { juz, NOW, rowsFor, snapshotOf } from '@/lib/testing';

import {
  activityArgs,
  buildActivity,
  buildPause,
  buildSummary,
  JUZ_SECTIONS,
  MAP_BYTES,
  packStates,
  PAUSE_SHARE_DAYS,
  pauseArgs,
  passageStates,
  passageStrengths,
  recentActivity,
  sharedPause,
  summaryArgs,
  type SummaryInput,
  unpackStates,
} from './summary';
import { PassageShare, PassageStrength, SHARED_PAUSE_MAX_DAYS } from './types';

const fs = jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string }>('fs');
const SQL = fs.readFileSync(`${process.cwd()}/supabase/migrations/20261116120000_social.sql`, 'utf8');

const TODAY = dayKey(NOW);

function input(over: Partial<SummaryInput> = {}): SummaryInput {
  return {
    snapshot: emptySnapshot(),
    now: NOW,
    settings: DEFAULT_SETTINGS,
    plan: [],
    log: [],
    streak: 0,
    bestStreak: 0,
    noor: 0,
    khatm: NO_KHATM,
    reading: null,
    ...over,
  };
}

describe('the juz section totals', () => {
  it('are what juzCounts counts, and what the database checks against', () => {
    const empty = emptySnapshot();
    expect(JUZ_SECTIONS).toEqual(Array.from({ length: 30 }, (_, j) => juzCounts(empty, j + 1).passages.total));
    expect(JUZ_SECTIONS.reduce((a, b) => a + b, 0)).toBe(TOTAL_PASSAGES);
    const inSql = /array\[([\d,]+)\]::smallint\[\]/.exec(SQL)![1].split(',').map(Number);
    expect(inSql).toEqual(JUZ_SECTIONS);
  });
});

describe('the 2-bit map', () => {
  it('is 139 bytes, 278 hex characters, the size the database requires', () => {
    expect(MAP_BYTES).toBe(139);
    expect(SQL).toContain('length(passages) = 139');
    expect(SQL).toContain('length(p_passages) <> 278');
    expect(packStates(new Uint8Array(TOTAL_PASSAGES))).toBe('0'.repeat(278));
  });

  it('round-trips every state at every passage', () => {
    let seed = 7;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) % 4;
    for (let round = 0; round < 20; round++) {
      const states = Uint8Array.from({ length: TOTAL_PASSAGES }, random);
      expect(unpackStates(packStates(states))).toEqual(states);
    }
    // As Postgres prints a bytea.
    const states = Uint8Array.from({ length: TOTAL_PASSAGES }, (_, i) => i % 4);
    expect(unpackStates('\\x' + packStates(states))).toEqual(states);
  });

  it('refuses what is not a map', () => {
    expect(unpackStates(null)).toBeNull();
    expect(unpackStates('00')).toBeNull();
    expect(unpackStates('zz'.repeat(139))).toBeNull();
    expect(unpackStates(123)).toBeNull();
  });
});

describe('passage states', () => {
  it('names none, learning, kept and settled', () => {
    const p1 = passageRange(1);
    const p2 = passageRange(2);
    const p3 = passageRange(3);
    const p4 = passageRange(4);
    const snapshot = withRows(emptySnapshot(), [
      ...rowsFor([p1], { state: AyahState.Memorized, strength: 0.9, last_reviewed_at: NOW, memorized_at: 0, updated_at: NOW }),
      ...rowsFor([p2], { state: AyahState.Memorized, strength: 0.95, last_reviewed_at: NOW, memorized_at: 0, updated_at: NOW }),
      ...rowsFor([{ start: p3.start, end: p3.start }], { state: AyahState.Memorized, strength: 0.9, last_reviewed_at: NOW, memorized_at: 0, updated_at: NOW }),
      ...rowsFor([p4], { state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW }),
    ]);
    const states = passageStates(snapshot);
    expect([...states.slice(0, 5)]).toEqual([PassageShare.kept, PassageShare.settled, PassageShare.learning, PassageShare.learning, PassageShare.none]);
  });

  it('teacher strength follows the decayed strength, by passage', () => {
    const snapshot = snapshotOf([
      { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 1 },
      { ranges: [juz(29)], strength: 0.3, reviewedDaysAgo: 60 },
    ]);
    const strength = passageStrengths(snapshot, NOW);
    expect(strength[TOTAL_PASSAGES - 1]).toBe(PassageStrength.solid);
    const juz29 = juzCounts(snapshot, 29);
    expect(juz29.passages.kept).toBeGreaterThan(0);
    expect(strength.filter((s) => s === PassageStrength.slipping).length).toBeGreaterThan(10);
    expect(strength[0]).toBe(PassageStrength.none);
  });
});

describe('buildSummary', () => {
  it('is all zero for a beginner', () => {
    const summary = buildSummary(input());
    expect(summary).toEqual({
      day: TODAY,
      juzKept: new Array(30).fill(0),
      passages: '0'.repeat(278),
      streak: 0,
      bestStreak: 0,
      noor: 0,
      today: 'none',
      todayMinutes: 0,
      khatmPosition: null,
      khatmCount: 0,
      lastActive: null,
      goal: 'all',
      goalJuz: [],
      strength: null,
    });
  });

  it('counts sections as juzCounts and overview do, and the map agrees (what the database checks)', () => {
    const snapshot = snapshotOf([
      { ranges: [juz(30)], strength: 0.95, reviewedDaysAgo: 2 },
      { ranges: [juz(1)], strength: 0.6, reviewedDaysAgo: 2 },
      { ranges: [{ start: juz(2).start, end: juz(2).start + 40 }], strength: 0.9, reviewedDaysAgo: 2 },
    ]);
    const summary = buildSummary(input({ snapshot }));
    expect(summary.juzKept[29]).toBe(39);
    const total = summary.juzKept.reduce((a, b) => a + b, 0);
    expect(total).toBe(overview(snapshot, NOW).sections);
    const states = unpackStates(summary.passages)!;
    expect(states.filter((s) => s >= PassageShare.kept).length).toBe(total);
    expect(states.filter((s) => s === PassageShare.settled).length).toBe(39);
  });

  it('carries nothing beyond the listed fields, and is small', () => {
    const summary = buildSummary(
      input({
        snapshot: snapshotOf([{ ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 1 }]),
        log: [{ day: TODAY, kind: 'new', noor: 60 }],
        streak: 5,
        bestStreak: 9,
        noor: 1234,
        forTeacher: true,
      }),
    );
    expect(Object.keys(summary).sort()).toEqual(
      ['bestStreak', 'day', 'goal', 'goalJuz', 'juzKept', 'khatmCount', 'khatmPosition', 'lastActive', 'noor', 'passages', 'streak', 'strength', 'today', 'todayMinutes'].sort(),
    );
    // No titles, ratings or times finer than a day: every string is a day, a hex map or a fixed word.
    for (const value of Object.values(summary)) {
      if (typeof value === 'string') expect(value).toMatch(/^(\d{4}-\d{2}-\d{2}|[0-9a-f]{278}|done|started|none|rest|all|parts|keep|read)$/);
    }
    expect(JSON.stringify(summaryArgs(summary)).length).toBeLessThan(1000);
    expect(Object.keys(summaryArgs(summary)).every((k) => SQL.includes(k))).toBe(true);
  });

  it('sends teacher detail only when asked', () => {
    const snapshot = snapshotOf([{ ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 1 }]);
    expect(buildSummary(input({ snapshot })).strength).toBeNull();
    expect(buildSummary(input({ snapshot, forTeacher: true })).strength).toHaveLength(278);
  });

  it("says today's status", () => {
    const task = (done: boolean, minutes = 10) => ({ done, minutes });
    const row = { day: TODAY, kind: 'old', noor: 80 };
    expect(buildSummary(input({ plan: [task(false)] })).today).toBe('none');
    expect(buildSummary(input({ plan: [task(true), task(false)], log: [row] })).today).toBe('started');
    const done = buildSummary(input({ plan: [task(true, 12), task(true, 8)], log: [row] }));
    expect(done.today).toBe('done');
    expect(done.todayMinutes).toBe(20);
    const restDays = DEFAULT_SETTINGS.days.map(() => false);
    expect(buildSummary(input({ settings: { ...DEFAULT_SETTINGS, days: restDays } })).today).toBe('rest');
    // A lighter day (lib/pause) with nothing recited reads as a rest day; recited, it is a day like any other.
    expect(buildSummary(input({ plan: [task(false)], paused: true })).today).toBe('rest');
    expect(buildSummary(input({ plan: [task(true), task(false)], log: [row], paused: true })).today).toBe('started');
    // Reading counts as an item of the day.
    expect(buildSummary(input({ plan: [task(true)], log: [row], reading: { rest: false, done: false, minutes: 20 } })).today).toBe('started');
  });

  it('shares the goal, the khatm and the last active day', () => {
    const summary = buildSummary(
      input({
        settings: { ...DEFAULT_SETTINGS, goal: 'parts', goalJuz: [30, 29, 29, 99] },
        khatm: { current: { started: TODAY, position: 1200, pace: { by: 'amount', unit: 'juz', count: 1 }, today: null }, completed: 2, lastFinished: null },
        log: [
          { day: shiftDay(TODAY, -3), kind: 'old', noor: 80 },
          { day: shiftDay(TODAY, -1), kind: 'read', noor: 12 },
        ],
      }),
    );
    expect(summary.goal).toBe('parts');
    expect(summary.goalJuz).toEqual([29, 30]);
    expect(summary.khatmPosition).toBe(1200);
    expect(summary.khatmCount).toBe(2);
    expect(summary.lastActive).toBe(shiftDay(TODAY, -1));
    expect(buildSummary(input({ settings: { ...DEFAULT_SETTINGS, hifz: false } })).goal).toBe('read');
  });

  it('keeps best streak at least the streak (the database refuses otherwise)', () => {
    expect(buildSummary(input({ streak: 8, bestStreak: 3 })).bestStreak).toBe(8);
  });
});

describe('activity', () => {
  it('counts sections newly kept by recitation that day only', () => {
    const snapshot = snapshotOf([
      { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 0, learnedDaysAgo: 0 },
      // Known from before (memorized_at 0): not new today.
      { ranges: [juz(29)], strength: 0.9, reviewedDaysAgo: 0 },
      { ranges: [juz(28)], strength: 0.9, reviewedDaysAgo: 3, learnedDaysAgo: 3 },
    ]);
    const today = buildActivity({ snapshot, log: [{ day: TODAY, kind: 'new', noor: 60 }], day: TODAY, minutes: 25 });
    expect(today).toEqual({ day: TODAY, minutes: 25, noor: 60, sectionsNew: 39, readLines: 0, recited: true });
  });

  it('recovers read lines from reading noor, and sends nothing for a quiet day', () => {
    const log = [
      { day: TODAY, kind: 'read', noor: 6 },
      { day: TODAY, kind: 'old', noor: 80 },
    ];
    const day = buildActivity({ snapshot: emptySnapshot(), log, day: TODAY, minutes: null });
    expect(day.readLines).toBe(30);
    expect(day.noor).toBe(86);
    expect(day.minutes).toBeNull();
    const quiet = buildActivity({ snapshot: emptySnapshot(), log, day: shiftDay(TODAY, -1), minutes: 40 });
    expect(quiet).toEqual({ day: shiftDay(TODAY, -1), minutes: 0, noor: 0, sectionsNew: 0, readLines: 0, recited: false });
  });

  it('covers yesterday and today, with minutes only for today', () => {
    const days = recentActivity(
      input({
        plan: [{ done: true, minutes: 15 }],
        log: [
          { day: shiftDay(TODAY, -1), kind: 'old', noor: 80 },
          { day: TODAY, kind: 'old', noor: 40 },
        ],
      }),
    );
    expect(days.map((d) => [d.day, d.minutes])).toEqual([
      [shiftDay(TODAY, -1), null],
      [TODAY, 15],
    ]);
    expect(Object.keys(activityArgs(days[0])).every((k) => SQL.includes(k))).toBe(true);
  });
});

describe('lighter days, for a student’s teachers', () => {
  const PAUSE_SQL = fs.readFileSync(`${process.cwd()}/supabase/migrations/20261116280000_class_pause.sql`, 'utf8');
  const day = (n: number) => shiftDay(TODAY, n);
  const period = (from: number, until: number) => ({ from: day(from), until: day(until) });

  it('is the period running today, as two days and nothing else', () => {
    const pause = startPause(NO_PAUSE, TODAY, 7)!;
    expect(sharedPause(pause, TODAY)).toEqual({ from: TODAY, until: day(7) });
    expect(sharedPause(startPause(NO_PAUSE, TODAY, null)!, TODAY)).toEqual({ from: TODAY, until: day(PAUSE_MAX_DAYS) });
    // Nothing of "until I end it", and no other field.
    expect(Object.keys(sharedPause(startPause(NO_PAUSE, TODAY, null)!, TODAY)!)).toEqual(['from', 'until']);
    expect(sharedPause(NO_PAUSE, TODAY)).toBeNull();
    expect(sharedPause(undefined, TODAY)).toBeNull();
  });

  it('is still sent for two weeks after it ends, then not at all', () => {
    const pause = { periods: [period(-20, -13)] };
    expect(sharedPause(pause, TODAY)).toEqual(period(-20, -13));
    expect(sharedPause({ periods: [period(-21, -PAUSE_SHARE_DAYS)] }, TODAY)).toBeNull();
    // Ended early: what is sent ends on the day it was ended; ended the day it began, there is nothing.
    const begun = startPause(NO_PAUSE, day(-3), 14)!;
    expect(sharedPause(endPause(begun, TODAY)!, TODAY)).toEqual(period(-3, 0));
    expect(sharedPause(endPause(startPause(NO_PAUSE, TODAY, 3)!, TODAY)!, TODAY)).toBeNull();
  });

  it('is the latest of several, and never one that has not begun', () => {
    expect(sharedPause({ periods: [period(-12, -9), period(-2, 5)] }, TODAY)).toEqual(period(-2, 5));
    expect(sharedPause({ periods: [period(-12, -9), period(1, 4)] }, TODAY)).toEqual(period(-12, -9));
  });

  it('goes up only from a student of a class who memorizes', () => {
    const pause = startPause(NO_PAUSE, TODAY, 3)!;
    expect(buildPause(input({ pause, forTeacher: true }))).toEqual({ from: TODAY, until: day(3) });
    expect(buildPause(input({ pause }))).toBeNull();
    expect(buildPause(input({ pause, forTeacher: false }))).toBeNull();
    expect(buildPause(input({ pause, forTeacher: true, settings: { ...DEFAULT_SETTINGS, hifz: false } }))).toBeNull();
    expect(buildPause(input({ forTeacher: true }))).toBeNull();
    // The summary friends and groups are given says nothing of it.
    expect(JSON.stringify(buildSummary(input({ pause, forTeacher: true, paused: true })))).not.toContain(day(3));
  });

  it('is sent as the arguments put_pause takes, within the bounds the database holds', () => {
    expect(pauseArgs({ from: TODAY, until: day(3) })).toEqual({ p_from: TODAY, p_until: day(3) });
    expect(pauseArgs(null)).toEqual({ p_from: null, p_until: null });
    expect(Object.keys(pauseArgs(null)).every((k) => PAUSE_SQL.includes(`${k} date`))).toBe(true);
    expect(SHARED_PAUSE_MAX_DAYS).toBe(PAUSE_MAX_DAYS);
    expect(PAUSE_SQL).toContain(`p_until - p_from > ${SHARED_PAUSE_MAX_DAYS}`);
    expect(PAUSE_SQL).toContain(`pause_until - pause_from <= ${SHARED_PAUSE_MAX_DAYS}`);
    // The oldest pause the app sends ended 13 days ago; the database takes one that ended up to 15 days ago (time zones).
    expect(PAUSE_SQL).toContain(`p_until < current_date - ${PAUSE_SHARE_DAYS + 1}`);
  });
});

describe("today's status with an extra (Do more)", () => {
  const log = [{ day: TODAY, kind: 'old', noor: 80 }];
  const t = (done: boolean, extra = false) => ({ done, minutes: 10, ...(extra ? { extra: true } : {}) });
  it('a day done stays done while an optional extra is pending, and a done extra adds its minutes', () => {
    expect(buildSummary(input({ log, plan: [t(true), t(false, true)] })).today).toBe('done');
    expect(buildSummary(input({ log, plan: [t(true), t(true, true)] }))).toMatchObject({ today: 'done', todayMinutes: 20 });
    expect(buildSummary(input({ log, plan: [t(true), t(false)] })).today).toBe('started');
  });
});
