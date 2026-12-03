/** Days set, as they were (lib/schedule): forward-effective, never retroactive, unknown before it was kept. */
import { daysAsSet, daysFor, daysOn, readSchedule, restOn, withDays } from '@/lib/schedule';

const ALL = [true, true, true, true, true, true, true];
const WEEKDAYS = [false, true, true, true, true, true, false];

describe('schedule history', () => {
  test('kept from the first day; a change takes effect tomorrow; past days keep what they had', () => {
    let h = withDays([], ALL, '2026-12-02');
    expect(daysOn(h, '2026-12-01')).toBeNull();
    expect(daysOn(h, '2026-12-02')).toEqual(ALL);
    h = withDays(h, WEEKDAYS, '2026-12-05');
    expect(daysOn(h, '2026-12-05')).toEqual(ALL);
    expect(daysOn(h, '2026-12-06')).toEqual(WEEKDAYS);
    expect(daysOn(h, '2027-01-01')).toEqual(WEEKDAYS);
    // Changed twice the same day: the last change waits for tomorrow, alone.
    h = withDays(h, ALL, '2026-12-05');
    expect(h).toHaveLength(1);
    expect(withDays(h, ALL, '2026-12-05')).toEqual(h);
  });

  test('before anything is recited today, a change takes effect today (D1); set back, nothing changes', () => {
    const h = withDays([], ALL, '2026-12-01');
    const today = withDays(h, WEEKDAYS, '2026-12-05', false);
    expect(daysOn(today, '2026-12-04')).toEqual(ALL);
    expect(daysOn(today, '2026-12-05')).toEqual(WEEKDAYS);
    // A change already waiting for tomorrow is replaced.
    const waiting = withDays(h, WEEKDAYS, '2026-12-05');
    expect(withDays(waiting, ALL, '2026-12-05', false)).toEqual(h);
    // Changed and changed back the same morning: as before.
    expect(withDays(today, ALL, '2026-12-05', false)).toEqual(h);
  });

  test('damaged storage reads as none; entries sorted, one a day', () => {
    expect(readSchedule('nope')).toEqual([]);
    expect(readSchedule(JSON.stringify([{ from: '2026-12-09', days: WEEKDAYS }, { from: 'x', days: ALL }, { from: '2026-12-02', days: ALL }, { from: '2026-12-03', days: [true] }]))).toEqual([
      { from: '2026-12-02', days: ALL },
      { from: '2026-12-09', days: WEEKDAYS },
    ]);
  });
});

describe('daysAsSet: the schedule streaks and freezes read', () => {
  const ALL = [true, true, true, true, true, true, true];
  const WEEKDAYS = [false, true, true, true, true, true, false];

  it('is today\'s days for every day while nothing is kept', () => {
    expect(daysAsSet([], WEEKDAYS)).toBe(WEEKDAYS);
  });

  it('judges a day before the history by its earliest entry, never by today\'s days', () => {
    const history = withDays(withDays([], WEEKDAYS, '2026-12-01'), ALL, '2026-12-05');
    const set = daysAsSet(history, ALL);
    // Saturday 2026-11-28, before tracking: a rest day as it was then.
    expect(restOn(set, '2026-11-28')).toBe(true);
    // Saturday 2026-12-05 (the day of the change) keeps the old days; Sunday the 6th has the new.
    expect(restOn(set, '2026-12-05')).toBe(true);
    expect(restOn(set, '2026-12-06')).toBe(false);
  });

  it('never moves a past day when today\'s days change', () => {
    const history = withDays([], WEEKDAYS, '2026-11-01');
    const later = withDays(history, ALL, '2026-12-02');
    for (let i = 0; i < 40; i++) {
      const day = `2026-11-${String((i % 30) + 1).padStart(2, '0')}`;
      expect(daysFor(daysAsSet(later, ALL), day)).toEqual(daysFor(daysAsSet(history, WEEKDAYS), day));
    }
  });
});
