import { dayKey, shiftDay, weekdayOf } from '@/lib/strength';

describe('shiftDay', () => {
  it('moves across a month end', () => {
    expect(shiftDay('2026-01-31', 1)).toBe('2026-02-01');
    expect(shiftDay('2026-02-01', -1)).toBe('2026-01-31');
    expect(shiftDay('2026-04-30', 1)).toBe('2026-05-01');
  });

  it('moves across a year end', () => {
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDay('2027-01-01', -1)).toBe('2026-12-31');
  });

  it('handles 29 February in a leap year', () => {
    expect(shiftDay('2028-02-28', 1)).toBe('2028-02-29');
    expect(shiftDay('2028-02-29', 1)).toBe('2028-03-01');
    expect(shiftDay('2028-03-01', -1)).toBe('2028-02-29');
    expect(shiftDay('2027-02-28', 1)).toBe('2027-03-01');
  });

  it('moves across the clocks going forward (8 March 2026)', () => {
    expect(shiftDay('2026-03-07', 1)).toBe('2026-03-08');
    expect(shiftDay('2026-03-08', 1)).toBe('2026-03-09');
    expect(shiftDay('2026-03-09', -1)).toBe('2026-03-08');
    expect(shiftDay('2026-03-08', -1)).toBe('2026-03-07');
    expect(shiftDay('2026-03-09', -2)).toBe('2026-03-07');
  });

  it('moves across the clocks going back (1 November 2026)', () => {
    expect(shiftDay('2026-10-31', 1)).toBe('2026-11-01');
    expect(shiftDay('2026-11-01', 1)).toBe('2026-11-02');
    expect(shiftDay('2026-11-02', -1)).toBe('2026-11-01');
    expect(shiftDay('2026-11-01', -1)).toBe('2026-10-31');
  });

  it('is the identity for zero', () => {
    expect(shiftDay('2026-03-08', 0)).toBe('2026-03-08');
  });

  it('round-trips', () => {
    for (const key of ['2026-03-08', '2026-11-01', '2026-12-31', '2028-02-29']) {
      for (let n = -400; n <= 400; n += 7) {
        expect(shiftDay(shiftDay(key, n), -n)).toBe(key);
      }
    }
  });

  it('agrees with dayKey and steps exactly one day at a time over a year', () => {
    let key = '2026-01-01';
    for (let i = 0; i < 365; i++) {
      const next = shiftDay(key, 1);
      expect(next > key).toBe(true);
      expect(weekdayOf(next)).toBe((weekdayOf(key) + 1) % 7);
      key = next;
    }
    expect(key).toBe('2027-01-01');
    expect(dayKey(new Date(2027, 0, 1, 12).getTime())).toBe(key);
  });
});

describe('weekdayOf', () => {
  it('is Sunday first', () => {
    expect(weekdayOf('2026-03-08')).toBe(0);
    expect(weekdayOf('2026-03-09')).toBe(1);
    expect(weekdayOf('2026-03-14')).toBe(6);
  });
});
