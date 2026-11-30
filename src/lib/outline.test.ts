import { juzRange, MEDINAN, passageOfAyah, surahRange, surahs } from '@/data/quran';

import { juzCounts, surahCounts } from './outline';
import { snapshotOf } from './testing';

const part = (start: number, end: number) => ({ ranges: [{ start, end }], strength: 0.9, reviewedDaysAgo: 2 });

describe('surahCounts', () => {
  it('counts a surah in sections, by the same rule as a juz', () => {
    const none = snapshotOf([]);
    const naba = surahRange(78);
    const sections = passageOfAyah(naba.end) - passageOfAyah(naba.start) + 1;
    expect(surahCounts(none, 78)).toEqual({ kept: 0, total: sections });
    expect(surahCounts(snapshotOf([part(naba.start, naba.end)]), 78)).toEqual({ kept: sections, total: sections });
    // Half a section is not a section kept.
    expect(surahCounts(snapshotOf([part(naba.start, naba.start + 2)]), 78).kept).toBe(0);
  });

  it('adds up, over all 114 surahs, to the 30 juz', () => {
    const all = snapshotOf([part(juzRange(30).start, juzRange(30).end), part(surahRange(2).start, surahRange(2).start + 40)]);
    const bySurah = surahs.reduce((n, s) => n + surahCounts(all, s.n).kept, 0);
    const byJuz = Array.from({ length: 30 }, (_, i) => juzCounts(all, i + 1).passages.kept).reduce((a, b) => a + b, 0);
    expect(bySurah).toBe(byJuz);
    expect(surahs.reduce((n, s) => n + surahCounts(all, s.n).total, 0)).toBe(556);
  });

  it('knows the 28 Medinan surahs', () => {
    expect(MEDINAN.size).toBe(28);
    expect(MEDINAN.has(2)).toBe(true);
    expect(MEDINAN.has(1)).toBe(false);
  });
});
