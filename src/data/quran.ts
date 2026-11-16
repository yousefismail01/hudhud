/**
 * Quran structure (Hafs numbering).
 *
 * Every ayah has a global id from 1 to 6236 (Al-Fatiha 1 is id 1, An-Nas 6 is
 * id 6236). Surahs, pages and juz are all contiguous ranges of ayah ids, which
 * keeps every lookup a simple range check.
 *
 * The page functions here are the Madinah layout only, the engine's reference
 * (`REFERENCE` in mushafs.ts). Anything that shows pages to the reciter or cuts
 * their work into pages uses the layout they chose: `mushafOf(settings.mushaf)`.
 */
import meta from './quran-meta.json';

export type Surah = {
  n: number;
  ar: string;
  en: string;
  meaning: string;
  ayahs: number;
  /** Global id of the surah's first ayah. */
  start: number;
};

/** Inclusive range of global ayah ids. */
export type AyahRange = { start: number; end: number };

export const TOTAL_AYAHS: number = meta.totalAyahs;
export const TOTAL_JUZ = 30;
export const surahs: Surah[] = meta.surahs;

const pageStarts: number[] = meta.pageStarts;
const juzStarts: number[] = meta.juzStarts;
/** Pages in the Madinah (reference) layout. Other prints have their own count: `Layout.totalPages`. */
export const TOTAL_PAGES = pageStarts.length;

function rangeFromStarts(starts: number[], index: number): AyahRange {
  const next = index + 1 < starts.length ? starts[index + 1] : TOTAL_AYAHS + 1;
  return { start: starts[index], end: next - 1 };
}

/** Index of the last entry in `starts` that is <= id. */
function findContaining(starts: number[], id: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= id) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function pageRange(page: number): AyahRange {
  return rangeFromStarts(pageStarts, page - 1);
}

export function juzRange(juz: number): AyahRange {
  return rangeFromStarts(juzStarts, juz - 1);
}

export function surahRange(n: number): AyahRange {
  const s = surahs[n - 1];
  return { start: s.start, end: s.start + s.ayahs - 1 };
}

export function pageOfAyah(id: number): number {
  return findContaining(pageStarts, id) + 1;
}

export function juzOfAyah(id: number): number {
  return findContaining(juzStarts, id) + 1;
}

export function surahOfAyah(id: number): Surah {
  let lo = 0;
  let hi = surahs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (surahs[mid].start <= id) lo = mid;
    else hi = mid - 1;
  }
  return surahs[lo];
}

/** Surah number and ayah number within that surah. */
export function ayahRef(id: number): { surah: Surah; ayah: number } {
  const surah = surahOfAyah(id);
  return { surah, ayah: id - surah.start + 1 };
}

/**
 * Pages belonging to each juz. A page shared by two juz is counted with the
 * juz that begins on it, matching how printed mushafs label the page.
 */
export const juzPages: number[][] = (() => {
  const result: number[][] = Array.from({ length: TOTAL_JUZ }, () => []);
  for (let page = 1; page <= TOTAL_PAGES; page++) {
    result[juzOfAyah(pageRange(page).end) - 1].push(page);
  }
  return result;
})();

/** Surahs that have at least one ayah on the page. */
export function surahsOnPage(page: number): Surah[] {
  const { start, end } = pageRange(page);
  const first = surahOfAyah(start).n;
  const last = surahOfAyah(end).n;
  return surahs.slice(first - 1, last);
}
