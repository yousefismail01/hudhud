/**
 * The Quran's structure and the surahs' names hold together: every division covers the 6236 ayahs once, in order,
 * and every name is well formed and leads to its own surah alone.
 */
import {
  type AyahRange,
  hizbOfAyah,
  hizbRange,
  juzOfAyah,
  juzRange,
  manzilOfAyah,
  manzilRange,
  MEDINAN,
  pageOfAyah,
  pageRange,
  passageOfAyah,
  passageRange,
  quarterOfAyah,
  quarterRange,
  surahOfAyah,
  surahRange,
  surahs,
  TOTAL_AYAHS,
  TOTAL_HIZB,
  TOTAL_JUZ,
  TOTAL_MANZILS,
  TOTAL_PAGES,
  TOTAL_PASSAGES,
  TOTAL_QUARTERS,
} from '@/data/quran';
import { foldSurahName, surahAliases, surahSpellings } from '@/data/surah-names';
import { foldArabic, surahMatches } from '@/lib/mushaf-search';

const ARABIC_NAME = /^[ء-ي]+( [ء-ي]+)*$/;
const ASCII = /^[ -~]+$/;

/** Ranges 1..count cover 1..6236 in order, each starting where the last ended, and `of` finds each ayah's own. */
function expectTiling(count: number, range: (n: number) => AyahRange, of: (id: number) => number) {
  let next = 1;
  for (let n = 1; n <= count; n++) {
    const r = range(n);
    expect({ n, start: r.start }).toEqual({ n, start: next });
    expect(r.end).toBeGreaterThanOrEqual(r.start);
    for (let id = r.start; id <= r.end; id++) if (of(id) !== n) throw new Error(`ayah ${id} is in ${n}, found in ${of(id)}`);
    next = r.end + 1;
  }
  expect(next - 1).toBe(TOTAL_AYAHS);
}

describe('structure', () => {
  test('114 surahs, numbered in order, contiguous, 6236 ayahs', () => {
    expect(surahs).toHaveLength(114);
    expect(surahs.map((s) => s.n)).toEqual(Array.from({ length: 114 }, (_, i) => i + 1));
    expect(TOTAL_AYAHS).toBe(6236);
    expect(surahs.reduce((sum, s) => sum + s.ayahs, 0)).toBe(6236);
    for (const s of surahs) {
      expect(s.ayahs).toBeGreaterThan(0);
      expect(surahRange(s.n)).toEqual({ start: s.start, end: s.start + s.ayahs - 1 });
    }
    expectTiling(114, surahRange, (id) => surahOfAyah(id).n);
  });

  test('juz, hizb, quarters, pages, passages and manzils each cover every ayah once, in order', () => {
    expect([TOTAL_JUZ, TOTAL_HIZB, TOTAL_QUARTERS, TOTAL_PAGES, TOTAL_PASSAGES, TOTAL_MANZILS]).toEqual([30, 60, 240, 604, 556, 7]);
    expectTiling(TOTAL_JUZ, juzRange, juzOfAyah);
    expectTiling(TOTAL_HIZB, hizbRange, hizbOfAyah);
    expectTiling(TOTAL_QUARTERS, quarterRange, quarterOfAyah);
    expectTiling(TOTAL_PAGES, pageRange, pageOfAyah);
    expectTiling(TOTAL_PASSAGES, passageRange, passageOfAyah);
    expectTiling(TOTAL_MANZILS, manzilRange, manzilOfAyah);
  });

  test('the divisions nest: a juz is two hizb, a hizb four quarters; a passage stays in one surah', () => {
    for (let j = 1; j <= TOTAL_JUZ; j++) expect(juzRange(j)).toEqual({ start: hizbRange(2 * j - 1).start, end: hizbRange(2 * j).end });
    for (let h = 1; h <= TOTAL_HIZB; h++) expect(hizbRange(h)).toEqual({ start: quarterRange(4 * h - 3).start, end: quarterRange(4 * h).end });
    for (let p = 1; p <= TOTAL_PASSAGES; p++) {
      const r = passageRange(p);
      expect(surahOfAyah(r.end).n).toBe(surahOfAyah(r.start).n);
    }
    for (const s of surahs) expect(passageRange(passageOfAyah(s.start)).start).toBe(s.start);
  });

  test('the Medinan surahs are real surahs (28, as Tanzil lists them)', () => {
    expect(MEDINAN.size).toBe(28);
    for (const n of MEDINAN) expect(n >= 1 && n <= 114).toBe(true);
  });
});

describe('names', () => {
  test('every Arabic name is Arabic letters, every English name and meaning plain ASCII', () => {
    for (const s of surahs) {
      expect({ n: s.n, ar: ARABIC_NAME.test(s.ar) }).toEqual({ n: s.n, ar: true });
      expect({ n: s.n, en: ASCII.test(s.en), meaning: ASCII.test(s.meaning) }).toEqual({ n: s.n, en: true, meaning: true });
      for (const alt of s.alt ?? []) {
        expect(ASCII.test(alt)).toBe(true);
        expect(alt).not.toBe(s.en);
      }
    }
  });

  test('no two surahs share a name, an Arabic name or an alias once folded', () => {
    const arabic = surahs.map((s) => foldArabic(s.ar));
    expect(new Set(arabic).size).toBe(114);
    const owner = new Map<string, number>();
    for (const s of surahs) {
      for (const alias of surahAliases(s)) {
        expect(alias.length).toBeGreaterThan(0);
        const taken = owner.get(alias);
        if (taken !== undefined && taken !== s.n) throw new Error(`"${alias}" folds the same for surahs ${taken} and ${s.n}`);
        owner.set(alias, s.n);
      }
    }
  });

  test('every spelling, former spelling and Arabic name finds its own surah', () => {
    for (const s of surahs) {
      for (const spelling of surahSpellings(s)) expect(surahMatches(spelling, s)).toBe(true);
      expect(surahMatches(s.ar, s)).toBe(true);
      expect(surahMatches(String(s.n), s)).toBe(true);
    }
    // An alias that folds to exactly another surah's name would send a search to the wrong surah.
    for (const s of surahs) {
      for (const alias of surahAliases(s)) {
        const exact = surahs.filter((t) => surahAliases(t).includes(alias)).map((t) => t.n);
        expect(exact).toEqual([s.n]);
      }
    }
    expect(surahSpellings(surahs[1])).toEqual(['Al-Baqarah', 'Al-Baqara']);
    expect(foldSurahName('Yaseen')).toBe(foldSurahName('Ya-Sin'));
  });

  test('the four Arabic names written otherwise than the sources are still found by the sources’ spelling', () => {
    // scripts/build-surah-meta.mjs AR_SPELLING; Tanzil, QUL and quran.com write these so.
    const source: Record<number, string> = { 14: 'ابراهيم', 76: 'الانسان', 82: 'الإنفطار', 84: 'الإنشقاق' };
    expect(Object.keys(source).map((n) => surahs[Number(n) - 1].ar)).toEqual(['إبراهيم', 'الإنسان', 'الانفطار', 'الانشقاق']);
    for (const [n, spelling] of Object.entries(source)) {
      const s = surahs[Number(n) - 1];
      expect(spelling).not.toBe(s.ar);
      expect(foldArabic(spelling)).toBe(foldArabic(s.ar));
      expect(surahMatches(spelling, s)).toBe(true);
    }
  });
});
