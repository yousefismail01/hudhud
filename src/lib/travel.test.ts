/** Dates skipped by travel and the clock set by hand (lib/travel). Instants are built in UTC; offsets are minutes east. */
import { restOn } from '@/lib/schedule';
import {
  type ClockSample,
  clockSetBack,
  dayAt,
  floorDay,
  MAX_TRAVEL_DAYS,
  nextSample,
  readClock,
  readTravel,
  setWithTravel,
  skippedByTravel,
  withTravel,
} from '@/lib/travel';

const utc = (y: number, m: number, d: number, h = 0, min = 0) => Date.UTC(y, m - 1, d, h, min);
const H = 60;
const none = () => false;
const look = (at: number, offset: number, high = at): ClockSample => ({ at, offset, high });

describe('dayAt', () => {
  test('the date in a zone, either side of the date line', () => {
    const at = utc(2026, 11, 23, 10, 30);
    expect(dayAt(at, -11 * H)).toBe('2026-11-22');
    expect(dayAt(at, 14 * H)).toBe('2026-11-24');
    expect(dayAt(utc(2028, 2, 29, 12), 0)).toBe('2028-02-29');
  });
});

describe('skippedByTravel', () => {
  test('Pago Pago to Kiritimati: the date the flight took away', () => {
    const prev = look(utc(2026, 11, 23, 9), -11 * H); // 22:00 on the 22nd
    expect(skippedByTravel(prev, utc(2026, 11, 23, 10, 30), 14 * H, none, [])).toEqual(['2026-11-23']);
  });

  test('Honolulu to Tokyo, opened on landing: the Wednesday spent in the air', () => {
    const prev = look(utc(2026, 12, 2, 8), -10 * H); // Tuesday 22:00 in Honolulu
    expect(skippedByTravel(prev, utc(2026, 12, 2, 17), 9 * H, none, [])).toEqual(['2026-12-02']); // Thursday 02:00 in Tokyo
  });

  test('opened only once the old zone has passed the lost date: nothing (it cannot be told from a lived day)', () => {
    const prev = look(utc(2026, 12, 2, 8), -10 * H);
    expect(skippedByTravel(prev, utc(2026, 12, 4, 3), 9 * H, none, [])).toEqual([]); // Friday in Tokyo
  });

  test('a day lived on the ground before flying east is never excused (New York Tuesday, then London)', () => {
    const prev = look(utc(2026, 11, 17, 1), -5 * H); // Monday 20:00 in New York
    expect(skippedByTravel(prev, utc(2026, 11, 18, 8), 0, none, [])).toEqual([]); // Wednesday 08:00 in London
  });

  test('a day not opened before the trip is never excused, and neither is a date that could have been lived after it', () => {
    // Honolulu on Monday, not opened Tuesday, Tokyo on Thursday: a Monday-night flight would have lived Wednesday in
    // Tokyo, so nothing tells a lost Wednesday from a lived one; neither Tuesday nor Wednesday is excused.
    const prev = look(utc(2026, 11, 30, 20), -10 * H);
    expect(skippedByTravel(prev, utc(2026, 12, 3, 3), 9 * H, none, [])).toEqual([]);
    // Seen on Tuesday night before the flight: the Wednesday is the lost one.
    const tuesday = look(utc(2026, 12, 2, 8), -10 * H);
    expect(skippedByTravel(tuesday, utc(2026, 12, 3, 3), 9 * H, none, [])).toEqual(['2026-12-02']);
  });

  test('a recited date, or one already excused, is never excused (and stops the search)', () => {
    const prev = look(utc(2026, 11, 30, 20), -10 * H);
    expect(skippedByTravel(prev, utc(2026, 12, 3, 3), 9 * H, (d) => d === '2026-12-02', [])).toEqual([]);
    expect(skippedByTravel(prev, utc(2026, 12, 3, 3), 9 * H, none, ['2026-12-02'])).toEqual([]);
  });

  test('no date between the two looks: nothing (a day made shorter is not a day skipped)', () => {
    const prev = look(utc(2026, 11, 17, 21), -11 * H); // 10:00 on the 17th in Pago Pago
    expect(skippedByTravel(prev, utc(2026, 11, 17, 22), 13 * H, none, [])).toEqual([]); // 11:00 on the 18th in Apia
  });

  test('westward, a small shift, daylight saving or the same zone: nothing', () => {
    const prev = look(utc(2026, 11, 16, 12), -5 * H);
    const later = utc(2026, 11, 19, 12);
    expect(skippedByTravel(prev, later, -10 * H, none, [])).toEqual([]);
    expect(skippedByTravel(prev, later, -3 * H, none, [])).toEqual([]); // two hours east
    expect(skippedByTravel(prev, later, -4 * H, none, [])).toEqual([]); // an hour: a clock change
    expect(skippedByTravel(prev, later, -5 * H, none, [])).toEqual([]); // the clock set forward, same zone
  });

  test('no earlier look, or the clock set back: nothing', () => {
    expect(skippedByTravel(null, utc(2026, 11, 23), 14 * H, none, [])).toEqual([]);
    const prev = look(utc(2026, 11, 23, 9), -11 * H, utc(2026, 11, 25));
    expect(skippedByTravel(prev, utc(2026, 11, 23, 10, 30), 14 * H, none, [])).toEqual([]);
  });

  test(`at most ${MAX_TRAVEL_DAYS} dates in 30 days, however often the zone is changed`, () => {
    const prev = look(utc(2026, 11, 23, 9), -11 * H);
    const now = utc(2026, 11, 23, 10, 30);
    expect(skippedByTravel(prev, now, 14 * H, none, ['2026-11-01', '2026-11-10'])).toEqual([]);
    expect(skippedByTravel(prev, now, 14 * H, none, ['2026-10-01', '2026-11-10'])).toEqual(['2026-11-23']);
  });
});

describe('the clock set back', () => {
  const prev = look(utc(2026, 11, 18, 17), -5 * H);
  test('beyond an hour, within a week: set back, and recitations are floored at the day reached', () => {
    expect(clockSetBack(prev, utc(2026, 11, 18, 16, 30))).toBe(false);
    expect(clockSetBack(prev, utc(2026, 11, 17, 17))).toBe(true);
    expect(floorDay(prev, utc(2026, 11, 17, 17), -5 * H)).toBe('2026-11-18');
    expect(floorDay(prev, utc(2026, 11, 18, 17, 30), -5 * H)).toBeNull();
  });
  test('beyond a week: a wrong clock corrected, the record starts again', () => {
    const back = utc(2026, 11, 1);
    expect(clockSetBack(prev, back)).toBe(false);
    expect(nextSample(prev, back, -5 * H)).toEqual({ at: back, offset: -5 * H, high: back });
  });
  test('the latest instant is kept across a step back', () => {
    expect(nextSample(prev, utc(2026, 11, 17), -5 * H).high).toBe(prev.high);
    expect(nextSample(prev, utc(2026, 11, 19), -5 * H).high).toBe(utc(2026, 11, 19));
  });
});

describe('reading and joining', () => {
  test('damaged values read as none; dates sorted, each once', () => {
    expect(readTravel('nope')).toEqual([]);
    expect(readTravel(JSON.stringify(['2026-11-23', 'x', 4, '2026-11-01', '2026-11-23']))).toEqual(['2026-11-01', '2026-11-23']);
    expect(readClock('{"at":"1"}')).toBeNull();
    expect(readClock(JSON.stringify({ at: 5, offset: 60 }))).toEqual({ at: 5, offset: 60, high: 5 });
    expect(withTravel(['2026-11-23'], ['2026-11-01', '2026-11-23'])).toEqual(['2026-11-01', '2026-11-23']);
  });

  test('setWithTravel: a skipped date is not set for reciting; every other date as before', () => {
    const weekdays = [false, true, true, true, true, true, false];
    const set = setWithTravel(weekdays, new Set(['2026-11-25'])); // a Wednesday
    expect(restOn(set, '2026-11-25')).toBe(true);
    expect(restOn(set, '2026-11-24')).toBe(false);
    expect(restOn(set, '2026-11-29')).toBe(true); // Sunday, rest as set
    expect(setWithTravel(weekdays, new Set())).toBe(weekdays);
  });
});
