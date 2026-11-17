import { ordinal, shareLine, shareMessage } from './share-card';

describe('the line on a share card', () => {
  it('names the thing reached', () => {
    expect(shareLine({ kind: 'emblem', surah: 'Al-Mulk' })).toBe('Al-Mulk memorized');
    expect(shareLine({ kind: 'khatm', count: 3 })).toBe('3rd khatm');
    expect(shareLine({ kind: 'khatm', count: 1 })).toBe('Khatm complete');
    expect(shareLine({ kind: 'streak', days: 30 })).toBe('30-day streak');
    expect(shareLine({ kind: 'level', level: 4 })).toBe('Level 4');
    expect(shareLine({ kind: 'award', title: 'First juz' })).toBe('First juz');
  });

  it('names a group only when it is public', () => {
    expect(shareLine({ kind: 'groupKhatm', name: 'Fajr circle', public: true })).toBe('Fajr circle: khatm together');
    expect(shareLine({ kind: 'groupKhatm', name: 'Fajr circle', public: false })).toBe('Khatm read together');
    expect(shareMessage({ kind: 'groupKhatm', name: 'Sunday class', public: false })).not.toContain('Sunday');
    expect(shareLine({ kind: 'groupKhatm', name: '  ', public: true })).toBe('Khatm read together');
  });

  it('is short, and survives odd numbers', () => {
    expect(shareLine({ kind: 'khatm', count: 0 })).toBe('Khatm complete');
    expect(shareLine({ kind: 'level', level: Number.NaN })).toBe('Level 1');
    expect(shareLine({ kind: 'streak', days: 12.7 })).toBe('12-day streak');
    expect(shareMessage({ kind: 'khatm', count: 2 })).toBe('2nd khatm on Hudhud');
  });

  it('counts in ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th']);
  });
});
