import type { ForecastDay } from '@/lib/forecast';
import type { ReadingDay } from '@/lib/khatm';
import type { Task } from '@/lib/plan';
import { dayMinutes, dayName, daySaid, dayShort, legendOf, stackOf, weekInsight } from '@/lib/week-words';

const task = (kind: Task['kind'], minutes: number, more: Partial<Task> = {}): Task => ({ id: kind, kind, title: 'x', subtitle: '', ranges: [], noor: 0, minutes, done: false, ...more });
const day = (key: string, tasks: Task[], more: Partial<ForecastDay> = {}): ForecastDay => ({ day: key, rest: false, tasks, minutes: tasks.reduce((n, t) => n + (t.minutes ?? 0), 0), skipped: [], returning: [], ...more });
const read = (minutes: number): ReadingDay => ({ range: { start: 1, end: 7 }, minutes }) as ReadingDay;

// 2026-12-02 is a Wednesday.
const days = [day('2026-12-02', [task('old', 12), task('new', 8)]), day('2026-12-03', [], { rest: true }), day('2026-12-04', []), day('2026-12-05', [task('new', 6, { relearn: true }), task('rescue', 4)], { lighter: true })];

describe('the week in words and layers', () => {
  it('names today, tomorrow, then the weekday', () => {
    expect(days.map((d, i) => dayName(i, d.day))).toEqual(['Today', 'Tomorrow', 'Friday', 'Saturday']);
  });

  it('stacks a day by kind, the top of the bar first, relearning with rescue', () => {
    expect(stackOf(days[0], null).map((l) => [l.key, l.minutes])).toEqual([['new', 8], ['old', 12]]);
    expect(stackOf(days[3], null).map((l) => [l.key, l.minutes, l.tone])).toEqual([['rescue', 10, 'coral']]);
    expect(stackOf(days[0], read(5)).map((l) => l.key)).toEqual(['read', 'new', 'old']);
  });

  it('names only the kinds the week has', () => {
    expect(legendOf(days).map((l) => l.label)).toEqual(['Old', 'New', 'Rescue']);
    expect(legendOf(days, [read(5)]).map((l) => l.label)).toEqual(['Old', 'New', 'Rescue', 'Reading']);
    expect(legendOf([day('2026-12-02', [])])).toEqual([]);
  });

  it('adds the day\u2019s reading to its minutes', () => {
    expect(dayMinutes(days, [], 0)).toBe(20);
    expect(dayMinutes(days, [read(5)], 0)).toBe(25);
  });

  it('tells a rest day from a day with nothing planned', () => {
    expect(daySaid(days, [], 0)).toBe('Today, 20 minutes');
    expect(daySaid(days, [], 1)).toBe('Tomorrow, rest day');
    expect(daySaid(days, [], 2)).toBe('Friday, nothing planned');
    expect(daySaid(days, [], 3)).toBe('Saturday, 10 minutes, lighter day');
    expect(daySaid(days, [undefined, read(9)], 1)).toBe('Tomorrow, 9 minutes');
  });

  it('names a day in three letters under its bar', () => {
    expect(days.map((d) => dayShort(d.day))).toEqual(['Wed', 'Thu', 'Fri', 'Sat']);
  });

  it('says how many days run past the minutes set, and nothing when all fit', () => {
    const d = (minutes: number, more: object = {}) => ({ minutes, rest: false, ...more });
    expect(weekInsight([d(40), d(45), d(46)], 45)).toBeNull();
    expect(weekInsight([d(52), d(40), d(49)], 45)).toBe('2 days are above your 45 min');
    expect(weekInsight([d(52), d(40)], 45, true)).toBe('1 day is above your 45 min, without reading');
    expect(weekInsight([d(52), d(60)], 45)).toBe('Every day is above your 45 min');
    // A rest day and a lighter day are never over.
    expect(weekInsight([d(0, { rest: true }), d(60, { lighter: true })], 45)).toBeNull();
  });
});
