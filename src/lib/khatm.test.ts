import { thePrint } from '@/data/mushafs';
import { juzRange, passageRange, quarterRange, TOTAL_AYAHS, TOTAL_PASSAGES, TOTAL_QUARTERS } from '@/data/quran';
import { settleFreezes, NO_FREEZES } from '@/lib/freeze';
import { streakFor } from '@/lib/game';
import { addSample, NO_PACE, paceView, readPace, readSampleOf, readSpeedOf, speedOf, SUFFICIENT_SAMPLES } from '@/lib/pace';
import {
  khatmPercent,
  khatmShareOf,
  sharePercent,
  khatmTally,
  amountLines,
  amountWord,
  finishIn,
  isStop,
  KHATM_KEY,
  khatmOutlook,
  linesOf,
  MAX_DAY_JUZ,
  NO_KHATM,
  nthReadingDay,
  type KhatmPace,
  type KhatmState,
  paceWord,
  portionEnd,
  readingAhead,
  readingDaysBetween,
  readingToday,
  readIntoKhatm,
  readKhatm,
  readMinutes,
  readOf,
  readNoor,
  READ_LOG,
  recordReading,
  settleKhatm,
  startKhatm,
  stopKhatm,
  stopNear,
  stopsBetween,
  TOTAL_LINES,
  withPace,
} from '@/lib/khatm';
import { dayKey, shiftDay, weekdayOf } from '@/lib/strength';
import { NOW } from '@/lib/testing';

const EVERY = [true, true, true, true, true, true, true];
/** Fridays off. */
const NO_FRIDAY = [true, true, true, true, true, false, true];
const TODAY = dayKey(NOW);
const JUZ = TOTAL_LINES / 30;

const quarterEnds = new Set(Array.from({ length: TOTAL_QUARTERS }, (_, i) => quarterRange(i + 1).end));
const passageEnds = new Set(Array.from({ length: TOTAL_PASSAGES }, (_, i) => passageRange(i + 1).end));

/** Reads every day's portion in full, day by day as the store does, until done or `limit` days. */
function readThrough(state: KhatmState, from: string, days: boolean[], limit: number, speed = 1) {
  let s = state;
  let day = from;
  const read: { day: string; start: number; end: number }[] = [];
  for (let i = 0; i < limit && s.current; i++) {
    s = settleKhatm(s, day, days, speed).state;
    const t = s.current!.today!;
    if (t.to >= t.from && s.current!.position <= t.to) {
      const r = recordReading(s, t.to, day)!;
      read.push({ day, start: r.range.start, end: r.range.end });
      s = r.state;
    }
    day = shiftDay(day, 1);
  }
  return { state: s, read };
}

describe('natural stops', () => {
  it('knows every quarter and passage end as a stop, and nothing else', () => {
    for (const id of [1, 7, 141, 142, 6236]) expect(isStop(id)).toBe(quarterEnds.has(id) || passageEnds.has(id));
    expect(isStop(TOTAL_AYAHS)).toBe(true);
    expect(isStop(0)).toBe(false);
  });

  it('ends a portion at a stop, a quarter end when one is near', () => {
    for (const from of [1, 8, 500, 2000, 4000, 6000]) {
      for (const lines of [10, 40, JUZ / 2, JUZ]) {
        const end = stopNear(from, lines);
        expect(isStop(end)).toBe(true);
        expect(end).toBeGreaterThanOrEqual(from);
      }
    }
    // A juz from the start of Juz 2 ends exactly at the end of Juz 2 (a quarter end), not at a passage near it.
    expect(stopNear(juzRange(2).start, linesOf(juzRange(2).start, juzRange(2).end))).toBe(juzRange(2).end);
  });

  it('lists the stops between two ayahs with which are quarter ends', () => {
    const list = stopsBetween(juzRange(1).start, juzRange(1).end);
    expect(list.every((s) => isStop(s.ayah))).toBe(true);
    expect(list.filter((s) => s.quarter).length).toBe(8);
    expect(list[list.length - 1].ayah).toBe(juzRange(1).end);
  });

  it('never runs past An-Nas 6', () => {
    expect(stopNear(6230, 10_000)).toBe(TOTAL_AYAHS);
    expect(stopNear(TOTAL_AYAHS, 1)).toBe(TOTAL_AYAHS);
  });
});

describe('portions', () => {
  it('reads a juz a day from juz to juz', () => {
    const pace: KhatmPace = { by: 'amount', unit: 'juz', count: 1 };
    for (const juz of [1, 2, 15, 29]) expect(portionEnd(pace, juzRange(juz).start, TODAY, EVERY)).toBe(juzRange(juz).end);
  });

  it('counts quarters from mid-quarter by how much of it is left', () => {
    const pace: KhatmPace = { by: 'amount', unit: 'quarter', count: 1 };
    const q = quarterRange(10);
    // One ayah in: most of the quarter left, so it is the day's quarter.
    expect(portionEnd(pace, q.start + 1, TODAY, EVERY)).toBe(q.end);
    // Only the last ayah left: the next quarter is read with it.
    expect(portionEnd(pace, q.end, TODAY, EVERY)).toBe(quarterRange(11).end);
  });

  it('sizes minutes by reading speed', () => {
    const pace: KhatmPace = { by: 'amount', unit: 'minutes', count: 20 };
    const quick = linesOf(1000, portionEnd(pace, 1000, TODAY, EVERY, 1));
    const slow = linesOf(1000, portionEnd(pace, 1000, TODAY, EVERY, 2));
    expect(quick).toBeGreaterThan(slow * 1.5);
    expect(quick).toBeCloseTo(amountLines(pace, 1), -1.5);
    expect(readMinutes({ start: 1000, end: portionEnd(pace, 1000, TODAY, EVERY) })).toBeGreaterThan(14);
  });

  it('shares what is left over the reading days left, rest days skipped', () => {
    const finish = finishIn(TODAY, 30);
    const days = readingDaysBetween(NO_FRIDAY, TODAY, finish);
    expect(days).toBeLessThan(30);
    const end = portionEnd({ by: 'date', finish }, 1, TODAY, NO_FRIDAY);
    expect(linesOf(1, end)).toBeGreaterThan((TOTAL_LINES / days) * 0.7);
    expect(linesOf(1, end)).toBeLessThan((TOTAL_LINES / days) * 1.3);
  });

  it('holds a day at MAX_DAY_JUZ when the finish day cannot be met, and on a finish day past', () => {
    const tomorrow = shiftDay(TODAY, 1);
    const end = portionEnd({ by: 'date', finish: tomorrow }, 1, TODAY, EVERY);
    expect(linesOf(1, end)).toBeLessThan(MAX_DAY_JUZ * JUZ * 1.3);
    const past = portionEnd({ by: 'date', finish: shiftDay(TODAY, -3) }, 1, TODAY, EVERY);
    expect(linesOf(1, past)).toBeLessThan(MAX_DAY_JUZ * JUZ * 1.3);
  });

  it('reads a short tail with the day rather than leave it alone', () => {
    const pace: KhatmPace = { by: 'amount', unit: 'juz', count: 1 };
    expect(portionEnd(pace, juzRange(30).start, TODAY, EVERY)).toBe(TOTAL_AYAHS);
    expect(portionEnd(pace, quarterRange(TOTAL_QUARTERS).start + 3, TODAY, EVERY)).toBe(TOTAL_AYAHS);
  });
});

describe('a day', () => {
  it('fixes the portion when the day begins, and none on a rest day', () => {
    const start = startKhatm(NO_KHATM, { by: 'amount', unit: 'juz', count: 1 }, TODAY, EVERY);
    expect(start.current!.today).toEqual({ day: TODAY, from: 1, to: juzRange(1).end });
    const friday = [0, 1, 2, 3, 4, 5, 6].map((n) => shiftDay(TODAY, n)).find((d) => weekdayOf(d) === 5)!;
    const settled = settleKhatm(start, friday, NO_FRIDAY).state;
    expect(settled.current!.today!.to).toBeLessThan(settled.current!.today!.from);
    const view = readingToday(settled, friday, NO_FRIDAY)!;
    expect(view.rest).toBe(true);
    expect(view.portion).toBeNull();
  });

  it('settles once a day', () => {
    const start = startKhatm(NO_KHATM, { by: 'amount', unit: 'juz', count: 1 }, TODAY, EVERY);
    expect(settleKhatm(start, TODAY, EVERY).changed).toBe(false);
    expect(settleKhatm(start, shiftDay(TODAY, 1), EVERY).changed).toBe(true);
  });

  it('stopping early leaves the rest of the portion for today, then tomorrow starts there', () => {
    let s = startKhatm(NO_KHATM, { by: 'amount', unit: 'juz', count: 1 }, TODAY, EVERY);
    const half = quarterRange(4).end;
    s = recordReading(s, half, TODAY)!.state;
    const view = readingToday(s, TODAY, EVERY)!;
    expect(view.left).toEqual({ start: half + 1, end: juzRange(1).end });
    expect(view.done).toBe(false);
    const tomorrow = settleKhatm(s, shiftDay(TODAY, 1), EVERY).state;
    expect(tomorrow.current!.today).toEqual({ day: shiftDay(TODAY, 1), from: half + 1, to: quarterRange(12).end });
  });

  it('reading further marks the day done and moves the next start on', () => {
    let s = startKhatm(NO_KHATM, { by: 'amount', unit: 'juz', count: 1 }, TODAY, EVERY);
    s = recordReading(s, juzRange(2).end, TODAY)!.state;
    const view = readingToday(s, TODAY, EVERY)!;
    expect(view.done).toBe(true);
    expect(view.next).toBe(juzRange(3).start);
    expect(settleKhatm(s, shiftDay(TODAY, 1), EVERY).state.current!.today!.to).toBe(juzRange(3).end);
  });

  it('refuses a stop before where the reader stands', () => {
    const s = startKhatm(NO_KHATM, { by: 'amount', unit: 'juz', count: 1 }, TODAY, EVERY);
    const on = recordReading(s, 100, TODAY)!.state;
    expect(recordReading(on, 50, TODAY)).toBeNull();
    expect(recordReading(on, TOTAL_AYAHS + 1, TODAY)).toBeNull();
    expect(recordReading(NO_KHATM, 10, TODAY)).toBeNull();
  });

  it('a changed pace re-fixes today from where the day began', () => {
    let s = startKhatm(NO_KHATM, { by: 'amount', unit: 'juz', count: 1 }, TODAY, EVERY);
    s = recordReading(s, 20, TODAY)!.state;
    s = withPace(s, { by: 'amount', unit: 'hizb', count: 1 }, TODAY, EVERY);
    expect(s.current!.today).toEqual({ day: TODAY, from: 1, to: quarterRange(4).end });
    expect(s.current!.position).toBe(21);
  });
});

describe('behind and ahead', () => {
  it('spreads missed days over the days left rather than piling them on one', () => {
    const finish = finishIn(TODAY, 30);
    let s = startKhatm(NO_KHATM, { by: 'date', finish }, TODAY, EVERY);
    // Away five days: nothing read.
    const back = shiftDay(TODAY, 5);
    s = settleKhatm(s, back, EVERY).state;
    const today = s.current!.today!;
    const lines = linesOf(today.from, today.to);
    expect(lines).toBeGreaterThan(TOTAL_LINES / 30);
    expect(lines).toBeLessThan((TOTAL_LINES / 25) * 1.3);
    const outlook = khatmOutlook(s, back, EVERY)!;
    expect(outlook.late).toBe(false);
    expect(outlook.finish).toBe(finish);
  });

  it('says a finish day is late past MAX_DAY_JUZ a day and suggests one at the planned pace', () => {
    const finish = finishIn(TODAY, 30);
    let s = startKhatm(NO_KHATM, { by: 'date', finish }, TODAY, EVERY);
    const back = shiftDay(TODAY, 25);
    s = settleKhatm(s, back, EVERY).state;
    const outlook = khatmOutlook(s, back, EVERY)!;
    expect(outlook.late).toBe(true);
    expect(outlook.suggest! > finish).toBe(true);
    // About a juz a day, as planned: some 30 reading days from now.
    expect(readingDaysBetween(EVERY, back, outlook.suggest!)).toBeGreaterThanOrEqual(28);
    expect(readingDaysBetween(EVERY, back, outlook.suggest!)).toBeLessThanOrEqual(32);
    // The day held at a sane amount meanwhile.
    expect(linesOf(s.current!.today!.from, s.current!.today!.to)).toBeLessThan(MAX_DAY_JUZ * JUZ * 1.3);
  });

  it('moves the finish day with a fixed amount when days are missed', () => {
    const pace: KhatmPace = { by: 'amount', unit: 'juz', count: 1 };
    const s = startKhatm(NO_KHATM, pace, TODAY, EVERY);
    const on = khatmOutlook(s, TODAY, EVERY)!.finish!;
    expect(on).toBe(shiftDay(TODAY, 29));
    const later = khatmOutlook(s, shiftDay(TODAY, 4), EVERY)!.finish!;
    expect(later).toBe(shiftDay(TODAY, 33));
  });

  it('reading ahead shortens what is left', () => {
    const finish = finishIn(TODAY, 30);
    let s = startKhatm(NO_KHATM, { by: 'date', finish }, TODAY, EVERY);
    const usual = linesOf(1, s.current!.today!.to);
    s = recordReading(s, juzRange(5).end, TODAY)!.state;
    const next = settleKhatm(s, shiftDay(TODAY, 1), EVERY).state.current!.today!;
    expect(linesOf(next.from, next.to)).toBeLessThan(usual);
    const fixed = startKhatm(NO_KHATM, { by: 'amount', unit: 'juz', count: 1 }, TODAY, EVERY);
    const ahead = recordReading(fixed, juzRange(3).end, TODAY)!.state;
    expect(khatmOutlook(ahead, TODAY, EVERY)!.finish).toBe(shiftDay(TODAY, 27));
  });
});

describe('finishing', () => {
  it('completes at An-Nas 6, keeps the count, and starts again from Al-Fatihah', () => {
    let s: KhatmState = { current: { started: TODAY, position: 6200, pace: { by: 'amount', unit: 'juz', count: 1 }, today: null }, completed: 2, lastFinished: null };
    const r = recordReading(s, TOTAL_AYAHS, TODAY)!;
    expect(r.finished).toBe(true);
    expect(r.state).toEqual({ current: null, completed: 3, lastFinished: TODAY });
    s = startKhatm(r.state, { by: 'amount', unit: 'juz', count: 1 }, TODAY, EVERY);
    expect(s.current!.position).toBe(1);
    expect(s.completed).toBe(3);
    expect(stopKhatm(s)).toEqual({ current: null, completed: 3, lastFinished: TODAY });
  });

  it('a 30-day khatm, read each day, ends at An-Nas 6 on its last day', () => {
    const finish = finishIn(TODAY, 30);
    const { state, read } = readThrough(startKhatm(NO_KHATM, { by: 'date', finish }, TODAY, EVERY), TODAY, EVERY, 40);
    expect(state.current).toBeNull();
    expect(state.completed).toBe(1);
    expect(read).toHaveLength(30);
    expect(read[read.length - 1]).toMatchObject({ day: finish, end: TOTAL_AYAHS });
    // Contiguous, each at a natural stop, none over a sane day.
    for (let i = 0; i < read.length; i++) {
      if (i > 0) expect(read[i].start).toBe(read[i - 1].end + 1);
      expect(isStop(read[i].end)).toBe(true);
      expect(linesOf(read[i].start, read[i].end)).toBeLessThan(JUZ * 1.6);
      expect(linesOf(read[i].start, read[i].end)).toBeGreaterThan(JUZ * 0.4);
    }
  });

  it('a 365-day khatm with Fridays off ends at An-Nas 6 on its last reading day', () => {
    const finish = finishIn(TODAY, 365);
    const { state, read } = readThrough(startKhatm(NO_KHATM, { by: 'date', finish }, TODAY, NO_FRIDAY), TODAY, NO_FRIDAY, 400);
    expect(state.current).toBeNull();
    expect(read).toHaveLength(readingDaysBetween(NO_FRIDAY, TODAY, finish));
    expect(read[read.length - 1].end).toBe(TOTAL_AYAHS);
    expect(read[read.length - 1].day <= finish).toBe(true);
    expect(read.every((r) => weekdayOf(r.day) !== 5)).toBe(true);
    for (let i = 1; i < read.length; i++) expect(read[i].start).toBe(read[i - 1].end + 1);
  });

  it('a juz a day takes 30 reading days, each a whole juz', () => {
    const { read } = readThrough(startKhatm(NO_KHATM, { by: 'amount', unit: 'juz', count: 1 }, TODAY, EVERY), TODAY, EVERY, 40);
    expect(read).toHaveLength(30);
    read.forEach((r, i) => expect(r).toMatchObject({ start: juzRange(i + 1).start, end: juzRange(i + 1).end }));
  });

  it('20 minutes a day reaches the end, with the projection right', () => {
    const start = startKhatm(NO_KHATM, { by: 'amount', unit: 'minutes', count: 20 }, TODAY, EVERY);
    const projected = khatmOutlook(start, TODAY, EVERY)!.finish;
    const { read } = readThrough(start, TODAY, EVERY, 200);
    expect(read[read.length - 1].end).toBe(TOTAL_AYAHS);
    expect(read[read.length - 1].day).toBe(projected);
  });
});

describe('ahead', () => {
  it('lists today and the days after it, rest days empty', () => {
    const s = startKhatm(NO_KHATM, { by: 'amount', unit: 'juz', count: 1 }, TODAY, NO_FRIDAY);
    const week = readingAhead(s, TODAY, NO_FRIDAY, 1, 7);
    expect(week).toHaveLength(7);
    expect(week[0].range).toEqual({ start: 1, end: juzRange(1).end });
    const read = week.filter((d) => d.range);
    read.forEach((d, i) => expect(d.range).toEqual(juzRange(i + 1)));
    expect(week.filter((d) => d.rest).every((d) => weekdayOf(d.day) === 5 && !d.range)).toBe(true);
  });

  it('nthReadingDay counts reading days only', () => {
    const friday = [0, 1, 2, 3, 4, 5, 6].map((n) => shiftDay(TODAY, n)).find((d) => weekdayOf(d) === 5)!;
    expect(nthReadingDay(NO_FRIDAY, friday, 1)).toBe(shiftDay(friday, 1));
  });
});

describe('words and noor', () => {
  it('names amounts in the Quran’s units', () => {
    expect(amountWord(JUZ)).toBe('1 juz');
    expect(amountWord(JUZ * 1.5)).toBe('1½ juz');
    expect(amountWord(JUZ / 2)).toBe('1 hizb');
    expect(amountWord(JUZ / 8)).toBe('1 quarter');
    expect(paceWord({ by: 'amount', unit: 'juz', count: 1 })).toBe('A juz a day');
    expect(paceWord({ by: 'amount', unit: 'quarter', count: 2 })).toBe('2 quarters a day');
    expect(paceWord({ by: 'amount', unit: 'minutes', count: 15 })).toBe('15 min a day');
  });

  it('gives modest noor by length', () => {
    expect(readNoor(juzRange(2))).toBeGreaterThan(40);
    expect(readNoor(juzRange(2))).toBeLessThan(80);
    expect(readNoor({ start: 1, end: 1 })).toBe(1);
  });
});

describe('storage', () => {
  it('round-trips', () => {
    const s = startKhatm({ ...NO_KHATM, completed: 4, lastFinished: '2026-01-02' }, { by: 'date', finish: '2026-12-20' }, TODAY, EVERY);
    expect(readKhatm(JSON.stringify(s))).toEqual(s);
    expect(KHATM_KEY).toBe('khatm');
  });

  it('reads anything malformed as no khatm, never throwing', () => {
    for (const text of [null, '', 'nope', '[]', '42', '{"current":{"position":"x"}}', '{"current":{"started":"2026-11-16","position":1,"pace":{"by":"amount","unit":"page","count":1}}}']) {
      expect(readKhatm(text).current).toBeNull();
    }
    expect(readKhatm('{"completed":3,"current":7}')).toEqual({ current: null, completed: 3, lastFinished: null });
    // A damaged day is dropped; the khatm stays.
    const k = readKhatm('{"current":{"started":"2026-11-16","position":10,"pace":{"by":"amount","unit":"juz","count":1},"today":{"day":"x"}}}');
    expect(k.current).toEqual({ started: '2026-11-16', position: 10, pace: { by: 'amount', unit: 'juz', count: 1 }, today: null });
  });
});

describe('the streak rule', () => {
  it('a day with only reading is a recited day for the streak and freezes', () => {
    // The store derives recited days from the log, whatever the kind: reading rows count.
    const log = [0, 1, 2, 3, 4, 5, 6].map((n) => ({ day: shiftDay(TODAY, -n), kind: READ_LOG }));
    const days = new Set(log.map((r) => r.day));
    expect(streakFor(days, NOW, EVERY)).toBe(7);
    // Seven read days in a row earn a freeze like seven recited ones.
    let state = NO_FREEZES;
    for (let n = 6; n >= 0; n--) {
      const upTo = new Set([...days].filter((d) => d <= shiftDay(TODAY, -n)));
      state = settleFreezes(state, upTo, EVERY, shiftDay(TODAY, -n)).state;
    }
    const settled = settleFreezes(state, days, EVERY, shiftDay(TODAY, 1)).state;
    expect(settled.held).toBe(1);
  });
});

describe('reading pace', () => {
  it('learns reading speed from timed sessions, apart from the hifz kinds', () => {
    let state = NO_PACE;
    for (let i = 0; i < SUFFICIENT_SAMPLES; i++) {
      // A juz in 50 minutes: twice the 5 s a line assumed.
      const sample = readSampleOf({ lines: JUZ, seconds: JUZ * 10, at: NOW + i })!;
      expect(sample.kind).toBe('read');
      state = addSample(state, sample);
    }
    expect(readSpeedOf(state)).toBeCloseTo(2, 2);
    expect(paceView(state).read.sure).toBe(true);
    // Reading neither moves nor is moved by the hifz speeds.
    expect(speedOf(state)).toEqual({ review: 1, fresh: 1, relearn: 1 });
    expect(readPace(JSON.stringify(state))).toEqual(state);
  });

  it('rejects untimed, too short and implausible readings', () => {
    expect(readSampleOf({ lines: 100, seconds: null, at: NOW })).toBeNull();
    expect(readSampleOf({ lines: 100, seconds: 10, at: NOW })).toBeNull();
    expect(readSampleOf({ lines: 300, seconds: 60, at: NOW })).toBeNull();
    expect(readSampleOf({ lines: 2, seconds: 600, at: NOW })).toBeNull();
    expect(readSpeedOf(NO_PACE)).toBe(1);
  });
});

describe('the khatm screen\'s figures', () => {
  test('pages and juz read, reading days since it began, days to the finish', () => {
    const k = { started: '2026-11-10', position: juzRange(6).start, pace: { by: 'date' as const, finish: '2026-12-20' }, today: null };
    const log = [
      { day: '2026-11-09', kind: 'read' },
      { day: '2026-11-10', kind: 'read' },
      { day: '2026-11-10', kind: 'read' },
      { day: '2026-11-12', kind: 'old' },
      { day: '2026-11-14', kind: 'read' },
    ];
    const t = khatmTally(k, { finish: '2026-12-20' }, log, '2026-12-01');
    // Pages are the print's pages completed before Juz 6's first page (it begins at the top of one).
    const print = thePrint().layout!;
    const first = print.pageOfAyah(juzRange(6).start);
    expect(print.pageRange(first).start).toBe(juzRange(6).start);
    expect(t).toEqual({ pages: first - 1, juzRead: 5, daysActive: 2, daysLeft: 20 });
    expect(khatmTally(k, { finish: null }, [], '2026-12-01').daysLeft).toBeNull();
    expect(khatmTally({ ...k, position: 1 }, { finish: null }, [], '2026-12-01')).toMatchObject({ juzRead: 0, pages: 0 });
    // A page half read is not a page read.
    const mid = thePrint().layout!.pageRange(10);
    expect(khatmTally({ ...k, position: mid.start + 1 }, { finish: null }, [], '2026-12-01').pages).toBe(9);
    expect(khatmTally({ ...k, position: mid.end + 1 }, { finish: null }, [], '2026-12-01').pages).toBe(10);
  });
});

describe('the khatm percentage (docs/METRICS.md, owner 2026-12-02)', () => {
  test('whole percentages rounded down; 99.6% reads 99; 100 only when complete', () => {
    expect(sharePercent(0.496)).toBe(49);
    expect(sharePercent(0.996)).toBe(99);
    expect(sharePercent(0.99999)).toBe(99);
    expect(sharePercent(1)).toBe(99);
    expect(sharePercent(1, true)).toBe(100);
    expect(sharePercent(0)).toBe(0);
    expect(sharePercent(Number.NaN)).toBe(0);
  });

  test('one figure for every screen, from the khatm itself', () => {
    const k = { started: '2026-11-10', position: 1, pace: { by: 'date' as const, finish: '2026-12-20' }, today: null };
    expect(khatmPercent({ current: null })).toBeNull();
    expect(khatmPercent({ current: k })).toBe(0);
    // Everything read but An-Nas 6: still not 100.
    expect(khatmShareOf({ position: TOTAL_AYAHS })).toBeGreaterThan(0.999);
    expect(khatmPercent({ current: { ...k, position: TOTAL_AYAHS } })).toBe(99);
    // Halfway by length: the outlook's share is the same full-precision figure.
    const half = { ...k, position: juzRange(16).start };
    const outlook = khatmOutlook({ current: half, completed: 0, lastFinished: null }, '2026-11-20', [true, true, true, true, true, true, true]);
    expect(outlook?.share).toBe(khatmShareOf(half));
    expect(khatmPercent({ current: half })).toBe(Math.floor(khatmShareOf(half) * 100));
  });
});

describe('reading out of order (owner, 2026-12-02)', () => {
  const EVERY = [true, true, true, true, true, true, true];
  const DAY = '2026-12-02';
  const fresh = (pace: KhatmPace = { by: 'amount', unit: 'juz', count: 1 }) => startKhatm(NO_KHATM, pace, DAY, EVERY);

  test('any stretch is read into the khatm; the next to read stays the first unread ayah', () => {
    const juz30 = juzRange(30);
    const r = readIntoKhatm(fresh(), juz30, DAY)!;
    expect(r.added).toEqual([juz30]);
    expect(r.state.current).toMatchObject({ position: 1, read: [juz30] });
    // Overlapping and touching stretches merge; only what is new is added.
    const more = readIntoKhatm(r.state, { start: juz30.start - 10, end: juz30.start + 5 }, DAY)!;
    expect(more.added).toEqual([{ start: juz30.start - 10, end: juz30.start - 1 }]);
    expect(more.state.current!.read).toEqual([{ start: juz30.start - 10, end: TOTAL_AYAHS }]);
    // Reading from the start runs the position on past everything already read.
    const start = readIntoKhatm(more.state, { start: 1, end: juz30.start - 11 }, DAY)!;
    expect(start.finished).toBe(true);
    expect(start.state).toEqual({ current: null, completed: 1, lastFinished: DAY });
    expect(readIntoKhatm(NO_KHATM, juz30, DAY)).toBeNull();
    expect(readIntoKhatm(fresh(), { start: 10, end: 5 }, DAY)).toBeNull();
  });

  test('share, pages and juz count what is read, wherever it is', () => {
    const r = readIntoKhatm(fresh(), juzRange(30), DAY)!.state;
    const k = r.current!;
    expect(khatmShareOf(k)).toBeCloseTo(linesOf(juzRange(30).start, TOTAL_AYAHS) / TOTAL_LINES, 9);
    const outlook = khatmOutlook(r, DAY, EVERY)!;
    expect(outlook.share).toBe(khatmShareOf(k));
    const tally = khatmTally(k, outlook, [], DAY);
    expect(tally.juzRead).toBe(1);
    expect(tally.pages).toBeGreaterThan(20);
  });

  test('the day\'s portion stops where a stretch already read begins, and the next day starts after it', () => {
    // A juz a day, with Juz 2 already read: today is Juz 1, tomorrow Juz 3.
    const k0 = settleKhatm(readIntoKhatm(fresh(), juzRange(2), DAY)!.state, shiftDay(DAY, 1), EVERY).state;
    expect(k0.current!.today).toMatchObject({ from: 1 });
    expect(k0.current!.today!.to).toBeLessThanOrEqual(juzRange(1).end);
    const ahead = readingAhead(k0, shiftDay(DAY, 1), EVERY, 1, 3);
    expect(ahead[1].range!.start).toBe(juzRange(3).start);
    // Portions never run into a read stretch, even when the amount would.
    const two = startKhatm(NO_KHATM, { by: 'amount', unit: 'juz', count: 2 }, DAY, EVERY);
    const gap = readIntoKhatm(two, juzRange(2), DAY)!.state.current!;
    expect(portionEnd(gap.pace, 1, shiftDay(DAY, 1), EVERY, 1, gap.read)).toBe(juzRange(1).end);
  });

  test('the finish day counts unread ayahs only', () => {
    const pace: KhatmPace = { by: 'amount', unit: 'juz', count: 1 };
    const plain = khatmOutlook(fresh(pace), DAY, EVERY)!;
    let s = fresh(pace);
    for (const j of [10, 20, 30]) s = readIntoKhatm(s, juzRange(j), DAY)!.state;
    const read = khatmOutlook(s, DAY, EVERY)!;
    expect(read.finish).not.toBeNull();
    expect(read.finish! < plain.finish!).toBe(true);
    expect(daysSpanOf(plain.finish!, read.finish!)).toBe(3);
  });

  test('saved before out of order: everything before the position is read; a damaged list falls back to that', () => {
    const old = readKhatm(JSON.stringify({ current: { started: DAY, position: 50, pace: { by: 'amount', unit: 'juz', count: 1 }, today: null }, completed: 0, lastFinished: null }));
    expect(old.current!.read).toBeUndefined();
    expect(readOf(old.current!)).toEqual([{ start: 1, end: 49 }]);
    const saved = readKhatm(JSON.stringify({ current: { started: DAY, position: 1, read: [{ start: 100, end: 200 }, { start: 1, end: 9 }], pace: { by: 'amount', unit: 'juz', count: 1 }, today: null }, completed: 0, lastFinished: null }));
    expect(saved.current).toMatchObject({ position: 10, read: [{ start: 1, end: 9 }, { start: 100, end: 200 }] });
    const damaged = readKhatm(JSON.stringify({ current: { started: DAY, position: 50, read: [{ start: 9, end: 3 }], pace: { by: 'amount', unit: 'juz', count: 1 }, today: null }, completed: 0, lastFinished: null }));
    expect(damaged.current).toMatchObject({ position: 50 });
    expect(readOf(damaged.current!)).toEqual([{ start: 1, end: 49 }]);
    // The round trip keeps what is read.
    expect(readKhatm(JSON.stringify(saved))).toEqual(saved);
  });
});

const daysSpanOf = (a: string, b: string) => Math.round((Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8)) - Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8))) / 86_400_000);
