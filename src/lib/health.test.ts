import { surahRange } from '@/data/quran';
import { retentionHealth, weekReflection } from '@/lib/health';
import { passageOutlook, DEFAULT_SETTINGS } from '@/lib/plan';
import { FIRM_STRENGTH } from '@/lib/strength';
import { NOW, snapshotOf } from '@/lib/testing';

const week = (days: number, planned: number, ayahs: number, solidShare: number | null) => ({ days, planned, ayahs, solidShare });

describe('retention health', () => {
  test('from recorded recitations: firm or settled is strong, slipping needs attention, the rest developing', () => {
    const snapshot = snapshotOf([
      { ranges: [surahRange(114)], strength: 1, reviewedDaysAgo: 2 },
      { ranges: [surahRange(113)], strength: FIRM_STRENGTH, reviewedDaysAgo: 2 },
      { ranges: [surahRange(112)], strength: 0.9, reviewedDaysAgo: 2 },
      { ranges: [surahRange(111)], strength: 0.6, reviewedDaysAgo: 2 },
      { ranges: [surahRange(110)], strength: 0.9, reviewedDaysAgo: 1, learnedDaysAgo: 1 },
    ]);
    const health = retentionHealth(passageOutlook(snapshot, DEFAULT_SETTINGS, NOW));
    const of = (n: number) => health.find((h) => h.surah === n)?.health;
    expect(of(114)).toBe('strong');
    expect(of(113)).toBe('strong');
    expect(of(112)).toBe('developing');
    expect(of(111)).toBe('attention');
    // Learned yesterday, rated Solid: developing, not strong, however it was rated.
    expect(of(110)).toBe('developing');
    expect(health.map((h) => h.surah)).toEqual([110, 111, 112, 113, 114]);
  });

  test('a surah is as healthy as its weakest passage; one past its deadline needs attention', () => {
    const snapshot = snapshotOf([{ ranges: [surahRange(67)], strength: 1, reviewedDaysAgo: 2 }]);
    const outlook = passageOutlook(snapshot, DEFAULT_SETTINGS, NOW);
    expect(retentionHealth(outlook)[0].health).toBe('strong');
    expect(retentionHealth(outlook, new Set([outlook[0].passage]))[0].health).toBe('attention');
  });
});

describe('Hudhud’s reflection', () => {
  const strong = [{ surah: 114, name: 'An-Naas', health: 'strong' as const }];
  test('said only from the figures, most useful first', () => {
    expect(weekReflection(week(5, 5, 12, 1), [{ surah: 67, name: 'Al-Mulk', health: 'attention' }])).toBe('Al-Mulk needs a little extra review.');
    expect(weekReflection(week(5, 5, 12, 1), strong)).toBe('MashaAllah, you recited every planned day and learned 12 ayahs.');
    expect(weekReflection(week(5, 5, 0, 1), strong)).toBe('MashaAllah, you recited every planned day this week.');
    expect(weekReflection(week(3, 5, 1, null), strong)).toBe('You learned 1 new ayah this week.');
    expect(weekReflection(week(3, 5, 0, 0.9), strong)).toBe('90% of your recitations were Solid.');
    expect(weekReflection(week(2, 5, 0, 0.5), strong)).toBe('You recited on 2 of 5 days. A short session still counts.');
    expect(weekReflection(week(0, 5, 0, null), strong)).toBeNull();
  });
});
