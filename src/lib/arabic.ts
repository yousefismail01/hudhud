/**
 * Arabic text helpers for surah names and ayah numbers.
 *
 * The surah names in `quran-meta.json` come from Tanzil's metadata
 * (tanzil.net, CC BY 3.0) and are deliberately bare: no tashkeel. Tanzil
 * publishes no vocalised names, and a name is never vocalised here from
 * memory. A printed mushaf heads each chapter "سورة <name>", so titles
 * add that word; the name itself is never respelled.
 */
import type { Surah } from '@/data/quran';

/** The word a mushaf prints before every chapter name. */
export const SURAH_WORD = 'سورة';

/** Harakat, tanween, shadda, sukun, superscript alif and the Quranic annotation marks. */
const TASHKEEL = /[ؐ-ًؚ-ٰٟۖ-ۭ]/g;

/** The text with every diacritic removed, for comparing spellings. */
export function stripTashkeel(text: string): string {
  return text.replace(TASHKEEL, '');
}

/** The chapter title as a mushaf prints it: "سورة البقرة". */
export function surahTitle(surah: Pick<Surah, 'ar'>): string {
  return `${SURAH_WORD} ${surah.ar}`;
}

const ARABIC_INDIC = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

/** A whole number in Arabic-Indic digits, the numerals of a mushaf: 286 → "٢٨٦". */
export function arabicDigits(n: number): string {
  return String(Math.trunc(n)).replace(/\d/g, (d) => ARABIC_INDIC[Number(d)]);
}
