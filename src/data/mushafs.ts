/**
 * Printed mushaf layouts, and the reciter's choice of one.
 *
 * Progress is kept per ayah, so it never depends on a layout. A layout only
 * says where its pages begin: page N covers the ayahs from its start up to the
 * next page's start. Everything that cuts work into pages or prints a page
 * number goes through a `Layout`, chosen by `settings.mushaf`.
 *
 * The Madinah layout is also the **reference**: the plan engine measures work in
 * its lines (15 to a page, the unit the speed constants were set in), whichever
 * layout the reciter holds, so the same ayahs always cost the same minutes. A
 * line of another print holds a different amount of text, so lines per page
 * alone would not keep that true. See MUSHAFS.md for where each table comes from.
 *
 * Only Hafs 'an 'Asim numbering (6236 ayahs) is supported. Other riwayat number
 * the ayahs differently and would need their own ayah ids, not just a layout.
 */
import meta from './quran-meta.json';
import { type AyahRange, juzOfAyah, type Surah, surahOfAyah, surahs, TOTAL_AYAHS, TOTAL_JUZ } from './quran';

/** A printed page layout, as bundled data. */
export type LayoutSource = {
  id: string;
  /** Lines on a full page of this print. */
  lines: number;
  /** Global id of the first ayah on each page, page 1 first. */
  pageStarts: readonly number[];
};

/** A printed page layout with its lookups. */
export type Layout = {
  id: string;
  lines: number;
  totalPages: number;
  /** The ayahs on a page, 1-based. */
  pageRange(page: number): AyahRange;
  pageOfAyah(id: number): number;
  /** Pages listed under each juz; a page shared by two juz goes with the juz it ends in, as printed mushafs label it. */
  juzPages: readonly (readonly number[])[];
  /** The juz a page is listed under, matching `juzPages`. */
  juzOfPage(page: number): number;
  /** Surahs with at least one ayah on the page. */
  surahsOnPage(page: number): Surah[];
  /** Lines this ayah takes in this print: its page's lines shared evenly by the ayahs on it. */
  linesOf(id: number): number;
};

export function makeLayout(source: LayoutSource): Layout {
  const starts = source.pageStarts;
  const totalPages = starts.length;
  const byAyah = new Uint16Array(TOTAL_AYAHS + 1);
  for (let page = 1; page <= totalPages; page++) {
    const end = page < totalPages ? starts[page] - 1 : TOTAL_AYAHS;
    byAyah.fill(page, starts[page - 1], end + 1);
  }
  const pageRange = (page: number): AyahRange => ({
    start: starts[page - 1],
    end: page < totalPages ? starts[page] - 1 : TOTAL_AYAHS,
  });
  const juzOfPage = (page: number) => juzOfAyah(pageRange(page).end);
  const juzPages: number[][] = Array.from({ length: TOTAL_JUZ }, () => []);
  for (let page = 1; page <= totalPages; page++) juzPages[juzOfPage(page) - 1].push(page);
  return {
    id: source.id,
    lines: source.lines,
    totalPages,
    pageRange,
    pageOfAyah: (id) => byAyah[id],
    juzPages,
    juzOfPage,
    surahsOnPage(page) {
      const { start, end } = pageRange(page);
      return surahs.slice(surahOfAyah(start).n - 1, surahOfAyah(end).n);
    },
    linesOf(id) {
      const { start, end } = pageRange(byAyah[id]);
      return source.lines / (end - start + 1);
    },
  };
}

/** The 604-page Madinah print (King Fahd Complex, Hafs). Also the engine's unit of work. */
export const MADINAH: Layout = makeLayout({ id: 'madinah-15', lines: 15, pageStarts: meta.pageStarts });

/** The reference layout the engine measures work in. */
export const REFERENCE = MADINAH;

/** Reference lines per ayah, by id (index 0 unused): how the engine sizes any ayah. */
export const REFERENCE_LINES: Float64Array = (() => {
  const out = new Float64Array(TOTAL_AYAHS + 1);
  for (let id = 1; id <= TOTAL_AYAHS; id++) out[id] = REFERENCE.linesOf(id);
  return out;
})();

export type MushafId = string;

/** A choice the reciter can make: a print, or no print at all. */
export type Mushaf = {
  id: MushafId;
  /** As a reciter would name it. */
  name: string;
  /** One line a reciter would recognise their own copy by. */
  description: string;
  /** The pages work is cut by. */
  layout: Layout;
  /**
   * False when the reciter's print is not one the app knows: work is still cut
   * by `layout` internally, but no page number is ever shown, only surah and ayah.
   */
  numbered: boolean;
};

export const DEFAULT_MUSHAF: MushafId = 'madinah-15';
/** "Another print": go by surah and ayah. */
export const BY_AYAH: MushafId = 'surah-ayah';

/** The choices to offer, in order. `id` is what `settings.mushaf` stores. */
export const MUSHAFS: readonly Mushaf[] = [
  {
    id: DEFAULT_MUSHAF,
    name: 'Madinah mushaf',
    description: '15 lines, 604 pages. The common Madinah print.',
    layout: MADINAH,
    numbered: true,
  },
  {
    id: BY_AYAH,
    name: 'Another print',
    description: 'Go by surah and ayah. No page numbers are shown, so any mushaf works.',
    layout: MADINAH,
    numbered: false,
  },
];

const registry = new Map<MushafId, Mushaf>(MUSHAFS.map((m) => [m.id, m]));

/** Adds a mushaf built at runtime (test fixtures). Bundled ones belong in `MUSHAFS`. */
export function addMushaf(mushaf: Mushaf): void {
  registry.set(mushaf.id, mushaf);
}

/** The chosen mushaf, or the default for a missing or unknown id (an older save, a layout since withdrawn). */
export function mushafOf(id: MushafId | undefined): Mushaf {
  return (id && registry.get(id)) || registry.get(DEFAULT_MUSHAF)!;
}

/** A layout by its own id (as stored with picked pages), or the reference for a missing or unknown one. */
export function layoutById(id: string | undefined): Layout {
  if (id) for (const mushaf of registry.values()) if (mushaf.layout.id === id) return mushaf.layout;
  return REFERENCE;
}
