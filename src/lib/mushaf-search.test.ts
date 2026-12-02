import { surahRange, surahs } from '@/data/quran';

import { foldArabic, MAX_HITS, searchMushaf, surahMatches, surahSpellings } from './mushaf-search';
import { findSurahs } from './social/range';
import { allAyahText } from './quran-text';

const text = allAyahText();
const english = text.map((_, i) => (i === 0 ? 'In the name of Allah, the Entirely Merciful' : i === 254 ? 'Allah - there is no deity except Him, the Ever-Living' : 'other'));

describe('mushaf search', () => {
  it('finds a reference', () => {
    expect(searchMushaf('2:255', text, null)).toEqual([{ ayah: 262, kind: 'reference', snippet: text[261] }]);
    expect(searchMushaf('67 1', text, null)[0].ayah).toBe(surahRange(67).start);
    expect(searchMushaf('2:999', text, null)).toEqual([]);
    expect(searchMushaf('115:1', text, null)).toEqual([]);
  });

  it('finds a surah by name, with or without its article', () => {
    expect(searchMushaf('mulk', text, null)[0]).toMatchObject({ ayah: surahRange(67).start, kind: 'surah' });
    expect(searchMushaf('Al-Baqara', text, null)[0].ayah).toBe(surahRange(2).start);
  });

  it('finds Arabic without diacritics or letter variants', () => {
    expect(foldArabic('ٱلرَّحْمَـٰنِ')).toBe('الرحمن');
    const hits = searchMushaf('الرحمن الرحيم', text, null);
    expect(hits[0]).toMatchObject({ ayah: 1, kind: 'arabic' });
    expect(hits.length).toBeGreaterThan(2);
    expect(searchMushaf('الله', text, null)).toHaveLength(MAX_HITS);
  });

  it('finds words in a translation, only when there is one', () => {
    expect(searchMushaf('ever-living', text, english).find((h) => h.kind === 'translation')?.ayah).toBe(255);
    expect(searchMushaf('ever-living', text, null).some((h) => h.kind === 'translation')).toBe(false);
    expect(searchMushaf('  ', text, english)).toEqual([]);
  });
});

describe('the surah list\'s search', () => {
  const find = (q: string) => surahs.filter((s) => surahMatches(q, s)).map((s) => s.n);
  test('by number, English with common spellings, Arabic and meaning', () => {
    expect(find('2')).toContain(2);
    expect(find('67')).toEqual([67]);
    expect(find('baqarah')).toEqual([2]);
    expect(find('Al-Baqara')).toEqual([2]);
    expect(find('mulk')).toEqual([67]);
    expect(find('yaseen')).toEqual([36]);
    expect(find('ikhlas')).toEqual([112]);
    expect(find('naas')).toContain(114);
    expect(find('the cow')).toEqual([2]);
    expect(find('البقرة')).toEqual([2]);
    expect(find('')).toHaveLength(114);
  });

  test('by its name and by the one it had before (QUL\'s names since 2026-12-02)', () => {
    expect(surahs[1].en).toBe('Al-Baqarah');
    expect(surahSpellings(surahs[1])).toEqual(['Al-Baqarah', 'Al-Baqara']);
    expect(surahSpellings(surahs[66])).toEqual(['Al-Mulk']);
    for (const s of surahs) {
      for (const spelling of surahSpellings(s)) {
        expect(find(spelling)).toContain(s.n);
        expect(searchMushaf(spelling, text, null).some((h) => h.kind === 'surah' && h.ayah === surahRange(s.n).start)).toBe(true);
        expect(findSurahs(spelling, 114).map((x) => x.n)).toContain(s.n);
      }
    }
    for (const [q, n] of [['Al-Faatiha', 1], ['ali imran', 3], ['anbiya', 21], ['yaseen', 36], ['rahmaan', 55], ['dhuha', 93], ['lail', 92], ['quraish', 106], ['ikhlaas', 112], ['an-naas', 114]] as const) {
      expect(find(q)).toContain(n);
      expect(findSurahs(q)[0]?.n).toBe(n);
    }
  });
});
