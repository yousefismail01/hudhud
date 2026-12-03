import type { ForecastDay } from '@/lib/forecast';
import type { ReadingDay } from '@/lib/khatm';
import type { Task } from '@/lib/plan';
import { dayDate, dayMinutes, dayName, dayRowWord, daySaid, dayShort, legendOf, mostOf, runsOver, stackOf, weekInsight, weekLoad, wholeParts, workloadNotes } from '@/lib/week-words';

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
    expect(daySaid(days, [], 0)).toBe('Today, 20 minutes, old 12, new 8');
    expect(daySaid(days, [], 1)).toBe('Tomorrow, rest day');
    expect(daySaid(days, [], 2)).toBe('Friday, nothing planned');
    expect(daySaid(days, [], 3)).toBe('Saturday, 10 minutes, rescue 10, lighter day');
    expect(daySaid(days, [undefined, read(9)], 1)).toBe('Tomorrow, 9 minutes, reading 9');
  });

  it('says parts that add up to the minutes said (largest remainder)', () => {
    // Old 4.6 and recent 0.6: 5 minutes said and drawn, so old 4 and recent 1, never old 5 and recent 1.
    const uneven = [day('2026-12-06', [task('old', 4.6), task('recent', 0.6)])];
    expect(daySaid(uneven, [], 0)).toBe('Today, 5 minutes, old 4, recent 1');
    expect(daySaid([day('2026-12-06', [task('old', 5.1), task('recent', 0.2)])], [], 0)).toBe('Today, 5 minutes, old 5, recent under a minute');
    expect(wholeParts([5.4, 0.6])).toEqual([5, 1]);
    expect(wholeParts([1.5, 1.5, 1.5])).toEqual([2, 2, 1]);
    for (const values of [[0.3, 0.3, 0.3], [12.49, 7.51], [3.333, 3.333, 3.334], [0, 0.4]]) {
      expect(wholeParts(values).reduce((a, b) => a + b, 0)).toBe(Math.round(values.reduce((a, b) => a + b, 0)));
    }
  });

  it('says a day in a row at large text, the minutes as the bar and VoiceOver say them', () => {
    expect(days.map((_, i) => dayRowWord(days, [], i))).toEqual(['20 min', 'Rest day', 'Nothing planned', '10 min']);
    expect(dayRowWord(days, [undefined, read(9)], 1)).toBe('9 min');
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

describe('the week\u2019s load', () => {
  const week = [
    day('2026-12-02', [task('old', 20), task('new', 10), task('new', 30, { extra: true })]),
    day('2026-12-03', [task('old', 25)]),
    day('2026-12-04', [], { rest: true }),
    day('2026-12-05', [task('old', 50), task('recent', 10)]),
    day('2026-12-06', [task('old', 20)], { lighter: true }),
    day('2026-12-07', [task('rescue', 5), task('old', 20)]),
    day('2026-12-08', [task('old', 25)]),
  ];

  it('averages hifz over days with work, reading apart; extras are not the plan', () => {
    const load = weekLoad(week, [read(10), null, null, read(14)], 45);
    expect(load.workDays).toBe(6);
    expect(load.average).toBeCloseTo((30 + 25 + 60 + 20 + 25 + 25) / 6, 6);
    expect(load.reading).toBe(12);
    expect(load.next).toEqual({ index: 1, hifz: 25, reading: 0 });
    expect(load.over).toEqual([3]);
    expect(load.heavy).toBe(3);
    // Nothing ahead: no average, no next day.
    expect(weekLoad([day('2026-12-02', [], { rest: true })], [], 30)).toMatchObject({ average: null, next: null, over: [], heavy: null });
  });

  it('reading never makes a day run over; nor does a lighter or rest day, or a minute of rounding', () => {
    expect(runsOver(day('2026-12-02', [task('old', 46)]), 45)).toBe(false);
    expect(runsOver(day('2026-12-02', [task('old', 47)]), 45)).toBe(true);
    expect(runsOver(day('2026-12-02', [task('old', 80)], { lighter: true }), 45)).toBe(false);
    expect(weekLoad([day('2026-12-02', [task('old', 40)])], [read(30)], 45).over).toEqual([]);
  });

  it('says what most of a day is, and dates the bars', () => {
    expect(mostOf(week[3])).toBe('old review');
    expect(mostOf(day('2026-12-02', []))).toBeNull();
    expect(dayDate('2026-12-02')).toBe('Wed 2');
  });

  it('points out only what the forecast has, with its cause', () => {
    const notes = workloadNotes(week, [], 45, [[], [], [], ['Juz 29'], [], ['Juz 29', 'Al-Mulk']]);
    expect(notes.map((n) => [n.key, n.text])).toEqual([
      ['over', 'Saturday runs 15 min over your 45 min, mostly old review.'],
      ['rescue', 'Monday: lines that slipped are repaired first.'],
      ['goals', 'New lines this week are for Juz 29 and Al-Mulk.'],
    ]);
    // A week that fits says nothing.
    expect(workloadNotes([day('2026-12-02', [task('old', 20)]), day('2026-12-03', [task('old', 22)])], [], 45)).toEqual([]);
    // Several days over: counted, the kind named when it is the same on each.
    const heavy = [day('2026-12-02', [task('old', 60)]), day('2026-12-03', [task('old', 70)])];
    expect(workloadNotes(heavy, [], 45)[0].text).toBe('Every day runs over your 45 min, mostly old review.');
  });
});
