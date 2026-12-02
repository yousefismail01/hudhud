/**
 * Printed mushaf layouts, used for one thing only: an optional page reference
 * ("page 22") shown small beside a passage, to help the reciter find the place
 * in their own book. Page numbers differ between prints, so the reciter picks
 * which print they come from (`settings.mushaf`), or none. The choice never
 * changes what the plan schedules: work is passages and the Quran's own
 * markers (src/data/quran.ts), whatever the print, and length is always
 * measured on the first Madinah table (`AYAH_LINES`).
 *
 * See MUSHAFS.md for where each table comes from, its licence, what it was
 * checked against and what was left out.
 */
import indopak15 from './mushaf-indopak-15.json';
import madinah1421 from './mushaf-madinah-1421.json';
import { type AyahRange, pageOfAyah, pageRange, TOTAL_AYAHS, TOTAL_PAGES } from './quran';

/** A printed page layout: where each page begins. */
export type Layout = {
  id: string;
  /** Lines on a full page. */
  lines: number;
  /** The number printed on the first page of the Quran's text (2 where the print counts a page before Al-Fatihah). */
  firstPage: number;
  /** The number printed on the last page: what a reciter checks to recognise their copy. */
  lastPage: number;
  /** How many pages the text takes. */
  totalPages: number;
  /** The ayahs that begin on a page, by its printed number. */
  pageRange(page: number): AyahRange;
  /** The printed number of the page an ayah begins on. */
  pageOfAyah(id: number): number;
};

/**
 * A layout from its page-start table (global id of the first ayah that begins
 * on each page). An ayah belongs to the page it begins on, in every print.
 * `firstPage` is the number printed on the table's first page.
 */
export function makeLayout(id: string, lines: number, pageStarts: readonly number[], firstPage = 1): Layout {
  const totalPages = pageStarts.length;
  const byAyah = new Uint16Array(TOTAL_AYAHS + 1);
  const range = (page: number): AyahRange => {
    const i = page - firstPage;
    return { start: pageStarts[i], end: i + 1 < totalPages ? pageStarts[i + 1] - 1 : TOTAL_AYAHS };
  };
  for (let i = 0; i < totalPages; i++) byAyah.fill(firstPage + i, pageStarts[i], (i + 1 < totalPages ? pageStarts[i + 1] : TOTAL_AYAHS + 1));
  return { id, lines, firstPage, lastPage: firstPage + totalPages - 1, totalPages, pageRange: range, pageOfAyah: (a) => byAyah[a] };
}

/**
 * The 604-page, 15-line Madinah print as first written (1405 AH): the table in
 * quran-meta.json, from Tanzil. Also the plan's hidden measure of length.
 */
export const MADINAH: Layout = { id: 'madinah-15', lines: 15, firstPage: 1, lastPage: TOTAL_PAGES, totalPages: TOTAL_PAGES, pageRange, pageOfAyah };

export type MushafId = string;

/** How a print's script is suggested in the picker's small drawing: level lines, or lines that slope. */
export type ScriptStyle = 'naskh' | 'nastaliq';

export type Mushaf = {
  id: MushafId;
  /** As a reciter would name it. */
  name: string;
  /** One line a reciter would recognise their own copy by: "604 pages · 15 lines · …". */
  description: string;
  script: ScriptStyle | null;
  /** Where page references come from; null shows none. */
  layout: Layout | null;
};

export const DEFAULT_MUSHAF: MushafId = 'madinah-15';
export const NO_PAGES: MushafId = 'none';

/**
 * The one print the app uses for now (owner, 2026-12-01): the newer Madinah print, the reader's own pages (QPC V4,
 * lib/qcf), so a page number said anywhere is the page the reader opens. `settings.mushaf` is still kept and read
 * tolerantly but chooses nothing; the other prints stay defined (an id keeps its table) for when a choice returns.
 */
export const THE_PRINT: MushafId = 'madinah-1421';

const NONE: Mushaf = { id: NO_PAGES, name: 'No page numbers', description: 'Another print. Everything is by surah and ayah.', script: null, layout: null };

/**
 * The choices to offer, in order. `id` is what `settings.mushaf` stores: an id
 * keeps its table for good (a corrected or different print gets a new id), and
 * one that is removed reads as no page numbers (`mushafOf`), never as another print.
 */
export const MUSHAFS: readonly Mushaf[] = [
  {
    id: DEFAULT_MUSHAF,
    name: 'Madinah mushaf',
    description: '604 pages · 15 lines · most common worldwide',
    script: 'naskh',
    layout: MADINAH,
  },
  {
    id: 'madinah-1421',
    name: 'Madinah, newer print',
    description: '604 pages · 15 lines · At-Takwir begins mid-page',
    script: 'naskh',
    layout: makeLayout('madinah-1421', 15, madinah1421.pageStarts),
  },
  {
    id: 'indopak-15',
    name: 'Indo-Pak, 15 lines',
    description: '611 pages · 15 lines · Indo-Pak script',
    script: 'nastaliq',
    // The prints count the title page as 1: Al-Fatihah is page 2 and the last page 611.
    layout: makeLayout('indopak-15', 15, indopak15.pageStarts, 2),
  },
  NONE,
];

/** The chosen mushaf: the default while none is saved; no page numbers for an id no longer listed. */
export function mushafOf(id: MushafId | undefined | null): Mushaf {
  if (id === undefined || id === null || id === '') return MUSHAFS[0];
  return MUSHAFS.find((m) => m.id === id) ?? NONE;
}

/** The app's print (`THE_PRINT`), for every page reference. */
export const thePrint = (): Mushaf => mushafOf(THE_PRINT);
