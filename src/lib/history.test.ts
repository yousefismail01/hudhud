import type { LogRow } from '@/lib/db';
import { countBy, periodOf, realDay, rowsIn, stepPeriod } from '@/lib/history';

const row = (day: string, kind: string, rating = 'solid'): LogRow => ({ day, kind, title: '', rating, noor: 10, at: 0 });

describe('periods', () => {
  it('gives the Monday-to-Sunday week around a day', () => {
    expect(periodOf('week', '2026-11-18')).toEqual({ start: '2026-11-16', end: '2026-11-22', label: 'Nov 16 – Nov 22' });
    expect(periodOf('week', '2026-11-16').start).toBe('2026-11-16');
    // A Sunday ends its week.
    expect(periodOf('week', '2026-11-15')).toMatchObject({ start: '2026-11-09', end: '2026-11-15' });
  });

  it('gives the whole month, including February in a leap year and December', () => {
    expect(periodOf('month', '2026-11-18')).toEqual({ start: '2026-11-01', end: '2026-11-30', label: 'November' });
    expect(periodOf('month', '2028-02-10').end).toBe('2028-02-29');
    expect(periodOf('month', '2026-12-31').end).toBe('2026-12-31');
  });

  it('steps weeks and months, across a year end and a clock change', () => {
    expect(stepPeriod('week', '2026-11-01', -1)).toBe('2026-10-25');
    expect(stepPeriod('month', '2026-12-15', 1)).toBe('2027-01-01');
    expect(stepPeriod('month', '2026-01-31', -1)).toBe('2025-12-01');
  });
});

describe('rows', () => {
  const log = [row('2026-11-15', 'old'), row('2026-11-16', 'old', 'weak'), row('2026-11-16', 'new'), row('2026-12-01', 'recent')];

  it('keeps rows inside the period, ends included', () => {
    expect(rowsIn(log, periodOf('week', '2026-11-16'))).toHaveLength(2);
    expect(rowsIn(log, periodOf('week', '2026-11-15'))).toHaveLength(1);
    expect(rowsIn(log, periodOf('month', '2026-11-16'))).toHaveLength(3);
    expect(rowsIn(log, periodOf('all', '2026-11-16'))).toHaveLength(4);
  });

  it('counts by kind and rating, largest first', () => {
    expect(countBy(log, 'kind')[0]).toEqual({ key: 'old', count: 2 });
    expect(countBy(log, 'rating')).toEqual([{ key: 'solid', count: 3 }, { key: 'weak', count: 1 }]);
  });
});

describe('realDay (History link parameters)', () => {
  test('a real calendar day is kept; anything else is ignored', () => {
    expect(realDay('2026-12-02')).toBe('2026-12-02');
    expect(realDay('2028-02-29')).toBe('2028-02-29');
    expect(realDay('2026-02-30')).toBeUndefined();
    expect(realDay('2026-13-01')).toBeUndefined();
    expect(realDay('2026-1-1')).toBeUndefined();
    expect(realDay('garbage')).toBeUndefined();
    expect(realDay(['2026-12-02'])).toBeUndefined();
    expect(realDay(undefined)).toBeUndefined();
  });
});
