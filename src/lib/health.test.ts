import { juzOfAyah, passageOfAyah, passageRange, surahRange } from '@/data/quran';
import { weakSectionsByJuz, weakSpots } from '@/lib/forecast';
import { attentionIn, attentionOf, isLate, lateSections, retentionHealth, retentionNow, surahLine } from '@/lib/health';
import { passageOutlook, DEFAULT_SETTINGS, NO_AGENDA, type PassageOutlook, type PlanSettings } from '@/lib/plan';
import { FIRM_STRENGTH } from '@/lib/strength';
import { juz, NOW, type Part, snapshotOf } from '@/lib/testing';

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

describe('X3 (D-F, E25): one rule behind every "Needs attention"', () => {
  // Week ahead (weakSpots), You and the Quran tab (weakSectionsByJuz), the weak-spots note (weakSpots' count) and
  // Weekly insights (retentionNow) all list the sections attentionOf finds; Developing is never among them.
  const settings: PlanSettings = { ...DEFAULT_SETTINGS, goal: 'parts', goalJuz: [28, 29, 30], minutes: 30 };
  const cases: { name: string; parts: Part[]; has: ('slipping' | 'late')[] }[] = [
    { name: 'mixed', parts: [{ ranges: [juz(30)], strength: 0.95, reviewedDaysAgo: 2 }, { ranges: [surahRange(67)], strength: 0.7, reviewedDaysAgo: 1 }, { ranges: [surahRange(68)], strength: 0.5, reviewedDaysAgo: 3 }, { ranges: [surahRange(71)], strength: 0.3, reviewedDaysAgo: 20 }], has: ['slipping'] },
    { name: 'late and solid', parts: [{ ranges: [juz(29)], strength: 0.9, reviewedDaysAgo: 20 }, { ranges: [juz(30)], strength: 1, reviewedDaysAgo: 1 }], has: ['late'] },
    { name: 'developing only', parts: [{ ranges: [juz(28)], strength: 0.7, reviewedDaysAgo: 0 }], has: [] },
    { name: 'nothing memorized', parts: [], has: [] },
  ];
  test.each(cases)('$name', ({ parts, has }) => {
    const s = snapshotOf(parts);
    const outlook = passageOutlook(s, settings, NOW, NO_AGENDA);
    const rule = attentionOf(s, settings, NOW, NO_AGENDA);
    // The rule is the plan's own: repair or past the deadline, by heart never.
    for (const p of outlook) expect(rule.get(p.passage) ?? null).toBe(attentionIn(p, NOW));
    const listed = new Set(rule.keys());
    expect([...new Set(rule.values())].sort()).toEqual(has);
    // Week ahead: the runs cover exactly the listed sections.
    const spots = weakSpots(s, settings, NOW, 10_000, NO_AGENDA);
    const fromSpots = new Set<number>();
    for (const spot of spots) for (let p = spot.first; p <= spot.last; p++) fromSpots.add(p);
    expect([...fromSpots].sort((a, b) => a - b)).toEqual([...listed].sort((a, b) => a - b));
    for (const spot of spots) for (let p = spot.first; p <= spot.last; p++) expect(rule.get(p) === 'late').toBe(spot.need === 'late');
    // You and the Quran tab: the same sections, by juz.
    const byJuz = weakSectionsByJuz(s, settings, NOW, NO_AGENDA);
    expect(byJuz.reduce((a, b) => a + b, 0)).toBe(listed.size);
    // Weekly insights: Needs attention counts the same sections, slipping and overdue the same split.
    const now = retentionNow(outlook, NOW);
    expect(now.sections.attention).toBe(listed.size);
    expect(now.surahs.reduce((a, x) => a + x.slipping, 0)).toBe([...rule.values()].filter((w) => w === 'slipping').length);
    expect(now.surahs.reduce((a, x) => a + x.late, 0)).toBe([...rule.values()].filter((w) => w === 'late').length);
    // Today's "N overdue" and "N sections need review": the late part of the same rule, never more than You's count.
    expect(lateSections(rule)).toBe(now.surahs.reduce((a, x) => a + x.late, 0));
    expect(lateSections(rule)).toBeLessThanOrEqual(byJuz.reduce((a, b) => a + b, 0));
    // Developing is never Needs attention anywhere.
    for (const p of outlook) if (!listed.has(p.passage)) expect(p.byHeart || p.tier !== 'repair').toBe(true);
  });

  test('between the repair line and solid is Developing everywhere (xf.md K1)', () => {
    const s = snapshotOf([{ ranges: [surahRange(67)], strength: 0.7, reviewedDaysAgo: 1 }]);
    expect(weakSpots(s, settings, NOW, 20, NO_AGENDA)).toEqual([]);
    expect(weakSectionsByJuz(s, settings, NOW, NO_AGENDA).every((n) => n === 0)).toBe(true);
    const now = retentionNow(passageOutlook(s, settings, NOW, NO_AGENDA), NOW);
    expect(now.sections.attention).toBe(0);
    expect(now.surahs.find((x) => x.surah === 67)!.health).toBe('developing');
  });
});
