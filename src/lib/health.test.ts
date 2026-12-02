import { juzOfAyah, passageOfAyah, passageRange, surahRange } from '@/data/quran';
import { isLate, retentionHealth, retentionNow, surahLine, weekReflection } from '@/lib/health';
import { passageOutlook, DEFAULT_SETTINGS, type PassageOutlook } from '@/lib/plan';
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
  const strong = [{ surah: 114, name: 'An-Nas', health: 'strong' as const }];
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

describe('retention now, in sections', () => {
  const NOW = new Date('2026-12-02T12:00:00').getTime();
  const DAY = 86400000;
  const passage = (n: number, tier: PassageOutlook['tier'], dueDaysAgo: number, intervalDays = 10): PassageOutlook => ({
    passage: n,
    range: passageRange(n),
    strength: 0.9,
    tier,
    intervalDays,
    dueDay: '',
    dueAt: NOW - dueDaysAgo * DAY,
  });
  // Al-Mulk's two sections and Al-Qalam's two.
  const [m1, m2] = [passageOfAyah(surahRange(67).start), passageOfAyah(surahRange(67).end)];
  const [q1, q2] = [passageOfAyah(surahRange(68).start), passageOfAyah(surahRange(68).end)];

  test('a section past its deadline needs attention; a long surah weighs its sections, the surah its weakest', () => {
    const late = passage(q2, 'standard', 30);
    expect(isLate(late, NOW)).toBe(true);
    expect(isLate(passage(q1, 'standard', 3), NOW)).toBe(false);
    // Recent material is the recent task's: never late here, as in the plan.
    expect(isLate(passage(q1, 'recent', 5, 1), NOW)).toBe(false);
    const r = retentionNow([passage(m1, 'firm', -5), passage(m2, 'settled', -5), passage(q1, 'standard', 1), late], NOW);
    expect(r.sections).toEqual({ strong: 2, developing: 1, attention: 1 });
    expect(r.surahs.map((s) => [s.surah, s.health, s.sections, s.late])).toEqual([
      [67, 'strong', 2, 0],
      [68, 'attention', 2, 1],
    ]);
    expect(surahLine(r.surahs[1])).toBe('1 overdue section');
    expect(surahLine(r.surahs[0])).toBe('2 sections');
  });

  test('slipping sections are said as slipping, and the surah opens the juz of its weakest', () => {
    const r = retentionNow([passage(q1, 'standard', 0), passage(q2, 'repair', 0)], NOW);
    expect(surahLine(r.surahs[0])).toBe('1 slipping section');
    expect(r.surahs[0].juz).toBe(juzOfAyah(passageRange(q2).start));
  });
});
