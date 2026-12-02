/**
 * The mushaf on Recite: the Madinah mushaf drawn page by page with the King Fahd Complex's QPC V4
 * page fonts, each page in its own font, exactly as printed (lines, page breaks, the words on a line).
 *
 * The layout (`src/data/mushaf-qcf.json`, built from QUL's tables by `scripts/build-qcf.py`) says, for each
 * page, which glyphs are on each line and which ayah each word belongs to. The fonts are not bundled
 * (about 250 MB for 604 pages): `qcf-fonts.ts` downloads a page's font the first time it is drawn and
 * keeps it. Fonts and layout are by KFGQPC, served by Quran.com / QUL (credited in Credits; MUSHAFS.md).
 *
 * Pure: what pages a task needs and what is on them. Reading the text never changes the plan. The V4 fonts are the
 * Complex's 1441 print, whose page breaks are the `madinah-1421` table's (MUSHAFS.md); every page number in the app
 * is that print's (`THE_PRINT`, data/mushafs.ts), so a page said anywhere is the page the reader opens.
 */
import data from '@/data/mushaf-qcf.json';
import { type AyahRange, juzOfAyah, juzRange, surahOfAyah, surahRange, surahs } from '@/data/quran';

/** One ayah's part of a line: how many words (the end mark counts as one) and their width in ems. */
export type QcfSegment = { ayah: number; words: number; width: number };

/** A word: its global ayah id and its glyphs in that page's font. */
export type QcfWord = { ayah: number; glyphs: string };

export type QcfLine =
  | { kind: 'title'; surah: number }
  | { kind: 'bismillah' }
  /**
   * `centred` lines are drawn centred as printed (a surah's short last line); the rest are justified.
   * `width`: the line's glyphs laid end to end, in ems (the spacing is in the glyphs; what is left of the
   * page's width is spread between the words).
   */
  | { kind: 'ayahs'; words: QcfWord[]; centred: boolean; width: number; segments: QcfSegment[] };

export const QCF_PAGES = 604;

/** The widest justified line, in ems: the type is sized so it fits the page's width. */
export const QCF_WIDEST = data.widest;

/** Line height as a share of the type size: the fonts' ascent and descent, a little tightened as printed. */
export const QCF_LINE = 1.75;

type RawLine = number | [number, string, number][];
const pages = data.pages as RawLine[][];
const widths = data.widths as number[][];
const centred = new Set(data.centred.map(([page, line]) => `${page}:${line}`));

/** The ayah id each page begins with (the 1421 table), for finding a page by ayah. */
const pageStarts: number[] = pages.map((lines) => {
  for (const line of lines) if (typeof line !== 'number') return line[0][0];
  return 0;
});

const cache = new Map<number, QcfLine[]>();

/** A page's lines, in order. Pages are 1..604. */
export function qcfPage(page: number): QcfLine[] {
  const known = cache.get(page);
  if (known) return known;
  const raw = pages[page - 1];
  if (!raw) return [];
  const lines: QcfLine[] = raw.map((line, i) =>
    typeof line === 'number'
      ? line > 0
        ? { kind: 'title', surah: line }
        : { kind: 'bismillah' }
      : {
          kind: 'ayahs',
          // Pages 1 and 2 are printed as a narrow block, every line centred (QUL justifies one of page 2's, which here
          // would stretch across the whole page).
          centred: page <= 2 || centred.has(`${page}:${i}`),
          width: widths[page - 1][i],
          words: line.flatMap(([ayah, glyphs]) => glyphs.split(' ').map((g) => ({ ayah, glyphs: g }))),
          segments: line.map(([ayah, glyphs, width]) => ({ ayah, words: glyphs.split(' ').length, width })),
        },
  );
  cache.set(page, lines);
  return lines;
}

/** The 1421 page an ayah is on. Every page of that print ends with the end of an ayah. */
export function qcfPageOf(ayah: number): number {
  let lo = 0;
  let hi = pageStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pageStarts[mid] <= ayah) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

/** The pages a task's stretches are on, first to last, every page between included (it is one sitting). */
export function qcfPagesOf(ranges: readonly AyahRange[]): number[] {
  if (!ranges.length) return [];
  let first = Infinity;
  let last = -Infinity;
  for (const r of ranges) {
    first = Math.min(first, qcfPageOf(r.start));
    last = Math.max(last, qcfPageOf(r.end));
  }
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

/** Whether an ayah is one of the task's (drawn in full ink; the rest of the page is faded). */
export function inRanges(ayah: number, ranges: readonly AyahRange[]): boolean {
  for (const r of ranges) if (ayah >= r.start && ayah <= r.end) return true;
  return false;
}

/** The ayahs a page shows, first to last: for its spoken label. */
export function qcfPageRange(page: number): AyahRange {
  return { start: pageStarts[page - 1], end: page < QCF_PAGES ? pageStarts[page] - 1 : 6236 };
}

/** The bismillah, drawn with page 1's font: Al-Fatihah's first ayah without its end mark. */
export const BISMILLAH_PAGE = 1;
export const BISMILLAH_GLYPHS: string[] = (() => {
  const line = qcfPage(1).find((l) => l.kind === 'ayahs');
  const words = line && line.kind === 'ayahs' ? line.words.filter((w) => w.ayah === 1) : [];
  return words.slice(0, -1).map((w) => w.glyphs);
})();

/** The Arabic name of a surah, for its title line. */
export function qcfTitle(surah: number): string {
  return `سورة ${surahs[surah - 1]?.ar ?? ''}`;
}

/**
 * The page fonts' styles (all QPC V4, the same glyph codes): tajweed in colour, drawn for a light or a dark page
 * (OpenType-SVG: their colours are their own), or plain, drawn in the text colour (Recite fades around a task in it).
 */
export type QcfStyle = 'tajweed-light' | 'tajweed-dark' | 'plain';

/** The family a page's font is registered under, per style. */
export const qcfFamily = (page: number, style: QcfStyle = 'plain') => `QCF4${style === 'plain' ? '' : style === 'tajweed-light' ? 'TL' : 'TD'}_P${String(page).padStart(3, '0')}`;

/** Where a page's font is downloaded from: Quran.com's CDN (plain) and Quran Foundation's (tajweed, by theme). */
export const qcfFontUrl = (page: number, style: QcfStyle = 'plain') =>
  style === 'plain'
    ? `https://static.qurancdn.com/fonts/quran/hafs/v4/woff2/p${page}.woff2`
    : `https://verses.quran.foundation/fonts/quran/hafs/v4/ot-svg/${style === 'tajweed-light' ? 'light' : 'dark'}/woff2/p${page}.woff2`;

/** The surah a page opens in and the juz it is in: the reader's header. */
export function qcfPlaceOf(page: number): { surah: number; juz: number } {
  const start = pageStarts[page - 1] ?? 1;
  return { surah: surahOfAyah(start).n, juz: juzOfAyah(start) };
}

/** The page a surah begins on. */
export const qcfSurahPage = (surah: number) => qcfPageOf(surahRange(surah).start);

/** The page a juz begins on. */
export const qcfJuzPage = (juz: number) => qcfPageOf(juzRange(juz).start);

/** A page number from a route parameter or storage: 1..604, anything else null. */
export function readPage(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : typeof value === 'number' ? value : NaN;
  return Number.isInteger(n) && n >= 1 && n <= QCF_PAGES ? n : null;
}

/**
 * Where each ayah's words sit on a drawn line, in points from the line's left: the glyphs run right to left
 * from the right end of the centred text, and each word but the line's last is followed by `spread`. The
 * page draws a mark's rounded pill there (ui/mushaf-page.tsx).
 */
export function qcfPills(line: Extract<QcfLine, { kind: 'ayahs' }>, width: number, size: number, spread: number): { ayah: number; left: number; width: number }[] {
  const total = line.width * size + (line.words.length - 1) * spread;
  const right = (width + total) / 2;
  let from = 0;
  return line.segments.map((seg) => {
    const own = seg.width * size + (seg.words - 1) * spread;
    const pill = { ayah: seg.ayah, left: right - from - own, width: own };
    from += seg.width * size + seg.words * spread;
    return pill;
  });
}
