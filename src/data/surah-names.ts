/**
 * The surahs' names as searched. What is shown lives in `surahs` (data/quran.ts, from quran-meta.json, built by
 * scripts/build-surah-meta.mjs; sources in MARKERS.md, "Surah names"):
 *  - `en`: the English name shown (QUL's `name_simple`);
 *  - `ar`: the Arabic name shown;
 *  - `meaning`: what the name means (Tanzil's `ename`);
 *  - `alt`: other English spellings, found by search, never shown (Tanzil's transliteration, the names the app showed
 *    until 2026-12-02: "Al-Baqara", "Yaseen", "An-Naas").
 * Search aliases are derived from these by `foldSurahName`, never kept by hand.
 */
import { surahs } from '@/data/quran';

/** Latin as searched: lower case, no accents, letters, digits and spaces only. */
export const foldLatin = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]/g, '');

/** Every English spelling a surah is found by: its name, then its other spellings. */
export function surahSpellings(surah: { n: number; en: string }): string[] {
  const alt = surahs[surah.n - 1]?.alt;
  return alt ? [surah.en, ...alt] : [surah.en];
}

/**
 * A surah name folded for matching: no article, apostrophes or doubled vowels ("Al-Baqarah", "baqara", "Yaseen",
 * "Yasin" alike).
 */
export function foldSurahName(text: string): string {
  return foldLatin(text.replace(/['’`-]/g, ' '))
    .replace(/^(al|an|ar|as|ash|at|ad|adh|az|aal) /, '')
    .replace(/ /g, '')
    .replace(/ee/g, 'i')
    .replace(/oo|ou/g, 'u')
    .replace(/([a-z])\1+/g, '$1')
    .replace(/h$/, '');
}

/** A surah's search aliases: each of its spellings folded, once each. */
export function surahAliases(surah: { n: number; en: string }): string[] {
  return [...new Set(surahSpellings(surah).map(foldSurahName))];
}
