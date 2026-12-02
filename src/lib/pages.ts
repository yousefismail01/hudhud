/**
 * Pages: the one definition of every "pages" figure (docs/METRICS.md, owner 2026-12-02).
 *
 * Two measures, never mixed and never labelled as each other:
 *
 * - **Page equivalents** (volume): lines of the Madinah print (`AYAH_LINES`, the hidden measure the engine
 *   costs minutes in) over 15. A volume counts what was done: the same ayahs read, memorized or revised twice
 *   count twice (`pageEquivalents`). Within one session a line is counted once (`sessionPageEquivalents`
 *   merges the session's own ranges first). Fractions are kept; screens say "page equivalents".
 * - **Pages** (coverage): printed pages of the reader's print (`THE_PRINT`, the pages the reader opens). An
 *   ayah is on the page it begins on. `pagesTouched` counts pages any covered ayah is on; `pagesCompleted`
 *   counts pages every ayah of which is covered: a partial page never counts. Coverage is unique: ranges are
 *   merged first, so a repeat, an overlap or two adjacent ranges never inflate it, and noncontiguous ranges
 *   each count their own pages once.
 *
 * Reading volume, memorization volume and revision volume are `pageEquivalents` of the ranges read,
 * memorized or revised; khatm coverage is `pagesCompleted` of everything before the khatm's position
 * (`khatmPagesRead`), out of `PRINT_PAGES`. Pure; ayah ids are the model (`AyahRange`, inclusive).
 */
import { thePrint } from '@/data/mushafs';
import { AYAH_LINES, type AyahRange, LINES_PER_PAGE, TOTAL_AYAHS, TOTAL_PAGES } from '@/data/quran';

/** LINES_BEFORE[i]: lines of ayahs 1..i (index 0 is 0). */
const LINES_BEFORE: Float64Array = (() => {
  const out = new Float64Array(TOTAL_AYAHS + 1);
  for (let id = 1; id <= TOTAL_AYAHS; id++) out[id] = out[id - 1] + AYAH_LINES[id];
  return out;
})();

/** Lines from `start` to `end` inclusive, clamped to the Quran (0 when empty). */
function linesBetween(start: number, end: number): number {
  const s = Math.max(1, Math.floor(start));
  const e = Math.min(TOTAL_AYAHS, Math.floor(end));
  return e < s ? 0 : LINES_BEFORE[e] - LINES_BEFORE[s - 1];
}

/** The ranges clamped to 1..TOTAL_AYAHS, sorted, overlapping and adjacent ones joined. Empty ranges dropped. */
export function coverOf(ranges: readonly AyahRange[]): AyahRange[] {
  const clean = ranges
    .map((r) => ({ start: Math.max(1, Math.floor(r.start)), end: Math.min(TOTAL_AYAHS, Math.floor(r.end)) }))
    .filter((r) => Number.isFinite(r.start) && Number.isFinite(r.end) && r.end >= r.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const out: AyahRange[] = [];
  for (const r of clean) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end + 1) out[out.length - 1] = { start: last.start, end: Math.max(last.end, r.end) };
    else out.push(r);
  }
  return out;
}

/** Lines in the ranges, repeats and overlaps counted again (volume). */
export function linesIn(ranges: readonly AyahRange[]): number {
  let lines = 0;
  for (const r of ranges) lines += linesBetween(r.start, r.end);
  return lines;
}

/** Page equivalents of a number of lines: lines / 15. */
export function linesToPageEquivalents(lines: number): number {
  return lines / LINES_PER_PAGE;
}

/**
 * Volume in page equivalents: the ranges' lines over 15, a repeat counted again. For reading, memorization
 * and revision volume alike.
 */
export function pageEquivalents(ranges: readonly AyahRange[]): number {
  return linesToPageEquivalents(linesIn(ranges));
}

/** One session's volume: its own ranges merged first, so a session never counts a line twice. */
export function sessionPageEquivalents(ranges: readonly AyahRange[]): number {
  return pageEquivalents(coverOf(ranges));
}

/** Page equivalents rounded to a tenth, for a figure said on screen. */
export function tenth(pages: number): number {
  return Math.round(pages * 10) / 10;
}

/** Pages in the reader's print (604). */
export const PRINT_PAGES: number = thePrint().layout?.totalPages ?? TOTAL_PAGES;

function layout() {
  return thePrint().layout;
}

/** The printed pages any ayah of the ranges is on, ascending, each once. */
export function pagesTouchedList(ranges: readonly AyahRange[]): number[] {
  const l = layout();
  if (!l) return [];
  const seen = new Set<number>();
  for (const r of coverOf(ranges)) for (let p = l.pageOfAyah(r.start), last = l.pageOfAyah(r.end); p <= last; p++) seen.add(p);
  return [...seen].sort((a, b) => a - b);
}

/** How many printed pages the ranges touch (unique; a partial page counts). */
export function pagesTouched(ranges: readonly AyahRange[]): number {
  return pagesTouchedList(ranges).length;
}

/** The printed pages every ayah of which is in the ranges, ascending. A partial page never counts. */
export function pagesCompletedList(ranges: readonly AyahRange[]): number[] {
  const l = layout();
  if (!l) return [];
  const out: number[] = [];
  // Merged ranges are disjoint and never adjacent, so a page wholly covered lies inside one of them.
  for (const r of coverOf(ranges)) {
    for (let p = l.pageOfAyah(r.start), last = l.pageOfAyah(r.end); p <= last; p++) {
      const page = l.pageRange(p);
      if (page.start >= r.start && page.end <= r.end) out.push(p);
    }
  }
  return out;
}

/** How many printed pages the ranges complete (every ayah on the page covered). */
export function pagesCompleted(ranges: readonly AyahRange[]): number {
  return pagesCompletedList(ranges).length;
}

/** Khatm coverage in pages: printed pages completed by everything before `position` (the next ayah to read). */
export function khatmPagesRead(position: number): number {
  return position <= 1 ? 0 : pagesCompleted([{ start: 1, end: Math.min(TOTAL_AYAHS, position - 1) }]);
}
