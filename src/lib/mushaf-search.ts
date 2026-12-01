/**
 * Search in the mushaf (app/mushaf-search.tsx). Pure. A query can be:
 *  - a reference, "2:255" or "67 1": that ayah;
 *  - a surah's name ("mulk", "al-baqara"): its first ayah;
 *  - Arabic words: ayahs whose text holds them, ignoring diacritics, tatweel and letter variants;
 *  - other words: ayahs whose translation holds them (when a translation is on the phone).
 */
import { surahRange, surahs } from '@/data/quran';

export type SearchHit = { ayah: number; kind: 'reference' | 'surah' | 'arabic' | 'translation'; snippet: string };

/** At most this many ayahs a search shows. */
export const MAX_HITS = 100;

const ARABIC = /[؀-ۿ]/;

/** Arabic as searched: no diacritics or Quranic marks, one alef, ya and ha, no tatweel. */
export function foldArabic(text: string): string {
  return text
    .replace(/[ؐ-ًؚ-ٰٟۖ-ۭـ]/g, '')
    .replace(/[ٱأإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

const foldLatin = (text: string) => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, '');

/** A surah name folded for matching: no article, apostrophes or doubled vowels ("Al-Baqarah", "baqara", "Yaseen", "Yasin" alike). */
function foldName(text: string): string {
  return foldLatin(text.replace(/['’`-]/g, ' '))
    .replace(/^(al|an|ar|as|ash|at|ad|adh|az|aal|ad) /, '')
    .replace(/ /g, '')
    .replace(/ee/g, 'i')
    .replace(/oo|ou/g, 'u')
    .replace(/([a-z])\1+/g, '$1')
    .replace(/h$/, '');
}

/**
 * Whether a surah matches what was typed in a surah list's search: its number ("2", "67"), its name in English with
 * common spellings ("baqarah", "al-mulk", "yaseen"), in Arabic, or its meaning ("the cow").
 */
export function surahMatches(query: string, surah: { n: number; en: string; ar: string; meaning: string }): boolean {
  const q = query.trim();
  if (!q) return true;
  if (/^\d+$/.test(q)) return String(surah.n).startsWith(q);
  if (ARABIC.test(q)) return foldArabic(surah.ar).replace(/^سوره ?/, '').includes(foldArabic(q).replace(/^سوره ?/, ''));
  const name = foldName(q);
  return (!!name && foldName(surah.en).includes(name)) || foldLatin(surah.meaning).includes(foldLatin(q));
}

let folded: string[] | null = null;
let foldedFrom: readonly string[] | null = null;

/** Every ayah folded, kept for the text it was folded from. */
function foldedAll(text: readonly string[]): string[] {
  if (folded && foldedFrom === text) return folded;
  folded = text.map(foldArabic);
  foldedFrom = text;
  return folded;
}

export function searchMushaf(query: string, text: readonly string[], translation: readonly string[] | null): SearchHit[] {
  const q = query.trim();
  if (!q) return [];
  const ref = /^(\d{1,3})\s*[:\s.]\s*(\d{1,3})$/.exec(q);
  if (ref) {
    const surah = Number(ref[1]);
    const ayah = Number(ref[2]);
    if (surah >= 1 && surah <= 114 && ayah >= 1 && ayah <= surahs[surah - 1].ayahs) {
      const id = surahRange(surah).start + ayah - 1;
      return [{ ayah: id, kind: 'reference', snippet: text[id - 1] ?? '' }];
    }
    return [];
  }
  const hits: SearchHit[] = [];
  if (!ARABIC.test(q)) {
    const name = foldLatin(q).replace(/^(al|an|ar|as|ash|at|ad|adh|az|aal) ?/, '');
    if (name.length >= 3) {
      for (const s of surahs) {
        if (foldLatin(s.en).replace(/^(al|an|ar|as|ash|at|ad|adh|az|aal) ?/, '').includes(name) || foldLatin(s.meaning).includes(foldLatin(q))) {
          hits.push({ ayah: surahRange(s.n).start, kind: 'surah', snippet: `${s.en} · ${s.meaning}` });
        }
      }
    }
    if (translation) {
      const words = foldLatin(q);
      if (words.length >= 2) {
        for (let i = 0; i < translation.length && hits.length < MAX_HITS; i++) {
          if (foldLatin(translation[i]).includes(words)) hits.push({ ayah: i + 1, kind: 'translation', snippet: translation[i] });
        }
      }
    }
    return hits.slice(0, MAX_HITS);
  }
  const needle = foldArabic(q);
  if (needle.length < 2) return [];
  const all = foldedAll(text);
  for (let i = 0; i < all.length && hits.length < MAX_HITS; i++) {
    if (all[i].includes(needle)) hits.push({ ayah: i + 1, kind: 'arabic', snippet: text[i] });
  }
  return hits;
}
