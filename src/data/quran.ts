/**
 * Quran structure (Hafs 'an 'Asim numbering, 6236 ayahs).
 *
 * Every ayah has a global id from 1 to 6236 (Al-Fatihah 1 is id 1, An-Nas 6 is
 * id 6236). Surahs, juz, hizb, quarters (rub' al-hizb), ruku' sections and
 * manzils are all contiguous ranges of ayah ids, which keeps every lookup a
 * binary search or a range check. The markers come from Tanzil (MARKERS.md).
 *
 * The ruku' is the app's unit of work, a "passage": a natural stopping point,
 * always inside one surah.
 *
 * The page functions are the printed Madinah mushaf (604 pages of 15 lines).
 * They are a hidden measure of length (lines per ayah, for costing minutes) and
 * the source of an optional page reference; never a unit of work or a title.
 */
import markers from './quran-markers.json';
import meta from './quran-meta.json';

export type Surah = {
  n: number;
  ar: string;
  en: string;
  meaning: string;
  /** Other English spellings it is found by, never shown (data/surah-names.ts). */
  alt?: readonly string[];
  ayahs: number;
  /** Global id of the surah's first ayah. */
  start: number;
};

/** Inclusive range of global ayah ids. */
export type AyahRange = { start: number; end: number };

export const TOTAL_AYAHS: number = meta.totalAyahs;
export const TOTAL_JUZ = 30;
export const TOTAL_HIZB = 60;
export const TOTAL_QUARTERS = 240;
export const surahs: Surah[] = meta.surahs;

const quarterStarts: number[] = markers.quarterStarts;
const rukuStarts: number[] = markers.rukuStarts;
const manzilStarts: number[] = markers.manzilStarts;
/** Passages (ruku' sections). */
export const TOTAL_PASSAGES = rukuStarts.length;
export const TOTAL_MANZILS = manzilStarts.length;
/** The ayahs of prostration, as Tanzil lists them (15; schools differ on some, notably 22:77). */
export const SAJDA_AYAHS: readonly number[] = markers.sajdas;

/** The surahs revealed in Madinah (Tanzil's quran-data.xml `type`); every other surah is Meccan. */
export const MEDINAN: ReadonlySet<number> = new Set([2, 3, 4, 5, 8, 9, 13, 22, 24, 33, 47, 48, 49, 55, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 76, 98, 99, 110]);

const pageStarts: number[] = meta.pageStarts;
const juzStarts: number[] = meta.juzStarts;
/** Pages in the Madinah print. */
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

/** The ayahs of hizb `n` (1–60). */
export function hizbRange(n: number): AyahRange {
  return { start: quarterStarts[(n - 1) * 4], end: n < TOTAL_HIZB ? quarterStarts[n * 4] - 1 : TOTAL_AYAHS };
}

/** The ayahs of quarter `n` (1–240): quarter 1 of hizb h is quarter 4h-3. */
export function quarterRange(n: number): AyahRange {
  return rangeFromStarts(quarterStarts, n - 1);
}

/** The ayahs of passage (ruku') `n`, 1–556. */
export function passageRange(n: number): AyahRange {
  return rangeFromStarts(rukuStarts, n - 1);
}

export function manzilRange(n: number): AyahRange {
  return rangeFromStarts(manzilStarts, n - 1);
}

export function quarterOfAyah(id: number): number {
  return findContaining(quarterStarts, id) + 1;
}

export function hizbOfAyah(id: number): number {
  return Math.ceil(quarterOfAyah(id) / 4);
}

export function passageOfAyah(id: number): number {
  return findContaining(rukuStarts, id) + 1;
}

export function manzilOfAyah(id: number): number {
  return findContaining(manzilStarts, id) + 1;
}

/** True if `id` is the first ayah of a quarter (and so also of any hizb or juz starting there). */
export function startsQuarter(id: number): boolean {
  return quarterStarts[findContaining(quarterStarts, id)] === id;
}

/** Lines on a page of the Madinah print: with `AYAH_LINES`, the hidden measure of length. */
export const LINES_PER_PAGE = 15;

/**
 * How long each ayah is, in lines of the Madinah print (its page's 15 lines
 * shared evenly by the ayahs on it), by id; index 0 unused. The plan engine
 * costs minutes with this and nothing else from the page table.
 */
export const AYAH_LINES: Float64Array = (() => {
  const out = new Float64Array(TOTAL_AYAHS + 1);
  for (let page = 1; page <= TOTAL_PAGES; page++) {
    const { start, end } = pageRange(page);
    out.fill(LINES_PER_PAGE / (end - start + 1), start, end + 1);
  }
  return out;
})();
