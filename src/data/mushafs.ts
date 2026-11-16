/**
 * Printed mushaf layouts, used for one thing only: an optional page reference
 * ("page 22") shown small beside a passage, to help the reciter find the place
 * in their own book. Page numbers differ between prints, so the reciter picks
 * which print they come from (`settings.mushaf`), or none. The choice never
 * changes what the plan schedules: work is passages and the Quran's own
 * markers (src/data/quran.ts), whatever the print.
 *
 * See MUSHAFS.md for where each table comes from and what was left out.
 */
import { type AyahRange, pageOfAyah, pageRange, TOTAL_AYAHS, TOTAL_PAGES } from './quran';

/** A printed page layout: where each page begins. */
export type Layout = {
  id: string;
  /** Lines on a full page. */
  lines: number;
  totalPages: number;
  pageRange(page: number): AyahRange;
  pageOfAyah(id: number): number;
};

/** A layout from its page-start table (global id of the first ayah on each page). For prints added later. */
export function makeLayout(id: string, lines: number, pageStarts: readonly number[]): Layout {
  const totalPages = pageStarts.length;
  const byAyah = new Uint16Array(TOTAL_AYAHS + 1);
  const range = (page: number): AyahRange => ({
    start: pageStarts[page - 1],
    end: page < totalPages ? pageStarts[page] - 1 : TOTAL_AYAHS,
  });
  for (let page = 1; page <= totalPages; page++) byAyah.fill(page, range(page).start, range(page).end + 1);
  return { id, lines, totalPages, pageRange: range, pageOfAyah: (a) => byAyah[a] };
}

/** The 604-page, 15-line Madinah print: the table in quran-meta.json, verified against Tanzil. */
export const MADINAH: Layout = { id: 'madinah-15', lines: 15, totalPages: TOTAL_PAGES, pageRange, pageOfAyah };

export type MushafId = string;

export type Mushaf = {
  id: MushafId;
  /** As a reciter would name it. */
  name: string;
  /** One line a reciter would recognise their own copy by. */
  description: string;
  /** Where page references come from; null shows none. */
  layout: Layout | null;
};

export const DEFAULT_MUSHAF: MushafId = 'madinah-15';
export const NO_PAGES: MushafId = 'none';

/** The choices to offer, in order. `id` is what `settings.mushaf` stores. */
export const MUSHAFS: readonly Mushaf[] = [
  {
    id: DEFAULT_MUSHAF,
    name: 'Madinah mushaf',
    description: '15 lines, 604 pages. The common Madinah print.',
    layout: MADINAH,
  },
  {
    id: NO_PAGES,
    name: 'Another print',
    description: 'Page numbers differ between prints, so none are shown. Everything is by surah and ayah.',
    layout: null,
  },
];

/** The chosen mushaf, or the default for a missing or unknown id. */
export function mushafOf(id: MushafId | undefined): Mushaf {
  return MUSHAFS.find((m) => m.id === id) ?? MUSHAFS[0];
}
