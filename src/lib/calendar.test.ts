/** The one calendar week (lib/calendar): Monday to Sunday, by calendar keys, across months, years and clock changes. */
import { columnOf, monthGrid, sameWeek, WEEK_ORDER, weekDaysOf, weekEndOf, weekStartOf } from '@/lib/calendar';
import { resetDayCache } from '@/lib/strength';

describe('a week is Monday to Sunday', () => {
  test('every day of a week finds the same Monday and Sunday', () => {
    // Monday 2026-11-30 to Sunday 2026-12-06: across a month's end.
    for (const day of ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-05', '2026-12-06']) {
      expect(weekStartOf(day)).toBe('2026-11-30');
      expect(weekEndOf(day)).toBe('2026-12-06');
    }
    expect(weekStartOf('2026-12-07')).toBe('2026-12-07');
    expect(columnOf('2026-11-30')).toBe(0);
    expect(columnOf('2026-12-06')).toBe(6);
    expect(sameWeek('2026-12-06', '2026-12-07')).toBe(false);
  });

  test('across a year', () => {
    // Thursday 2026-12-31 and Friday 2027-01-01: the week of Monday 2026-12-28.
    expect(weekStartOf('2027-01-01')).toBe('2026-12-28');
    expect(weekDaysOf('2026-12-31')).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
  });

  test('across the clocks changing (New York: 2026-03-08 forward, 2026-11-01 back), seven keys', () => {
    expect(weekDaysOf('2026-03-08')).toEqual(['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07', '2026-03-08']);
    expect(weekDaysOf('2026-11-02')).toEqual(['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08']);
    expect(weekStartOf('2026-11-01')).toBe('2026-10-26');
  });

  test('in another time zone, the same keys give the same week (keys are calendar days, not instants)', () => {
    const was = process.env.TZ;
    process.env.TZ = 'Asia/Tokyo';
    resetDayCache();
    try {
      expect(weekStartOf('2026-12-02')).toBe('2026-11-30');
      expect(weekStartOf('2027-01-01')).toBe('2026-12-28');
    } finally {
      process.env.TZ = was;
      resetDayCache();
    }
  });

  test('the display order and a month grid of whole Monday-to-Sunday rows', () => {
    expect(WEEK_ORDER).toEqual([1, 2, 3, 4, 5, 6, 0]);
    const december = monthGrid('2026-12-01', '2026-12-31');
    expect(december[0]).toBe('2026-11-30');
    expect(december[december.length - 1]).toBe('2027-01-03');
    expect(december.length % 7).toBe(0);
    // February 2027 begins on a Monday and ends on a Sunday: exactly four rows.
    expect(monthGrid('2027-02-01', '2027-02-28')).toHaveLength(28);
  });
});
