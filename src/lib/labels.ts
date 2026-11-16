/**
 * Every place the app names a stretch of the mushaf goes through here, so the
 * reciter's choice of print is respected everywhere: page numbers of their own
 * layout, or, when their print is not one the app knows, surah and ayah only.
 * Nothing under a mushaf with `numbered: false` may contain the word "page".
 */
import type { Mushaf } from '@/data/mushafs';
import { type AyahRange, ayahRef, surahRange } from '@/data/quran';

/** "Al-Mulk 1–5", or "An-Nas to Al-Falaq" when a range crosses surahs. */
export function describeRange(range: AyahRange): string {
  const a = ayahRef(range.start);
  const b = ayahRef(range.end);
  if (a.surah.n !== b.surah.n) return `${a.surah.en} ${a.ayah} to ${b.surah.en} ${b.ayah}`;
  if (a.ayah === 1 && b.ayah === a.surah.ayahs) return a.surah.en;
  return `${a.surah.en} ${a.ayah}–${b.ayah}`;
}

/** Ranges merged where they touch, in order. */
function merged(ranges: AyahRange[]): AyahRange[] {
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const out: AyahRange[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end + 1) last.end = Math.max(last.end, r.end);
    else out.push({ ...r });
  }
  return out;
}

/** "Al-Baqara 1–25", or "Al-Baqara 1–25 and 2 more passages" for runs that do not touch. */
export function describeRanges(ranges: AyahRange[]): string {
  const runs = merged(ranges);
  if (runs.length === 0) return '';
  if (runs.length === 1) return describeRange(runs[0]);
  const more = runs.length - 1;
  return `${describeRange(runs[0])} and ${more} more ${more === 1 ? 'passage' : 'passages'}`;
}

/** "Page 12", or the page's ayahs by surah. */
export function pageLabel(mushaf: Mushaf, page: number): string {
  return mushaf.numbered ? `Page ${page}` : describeRange(mushaf.layout.pageRange(page));
}

/** "Page 12" or "Pages 12–14" for a run of pages; their ayahs by surah when the print is unnumbered. */
export function pagesWord(mushaf: Mushaf, from: number, to: number): string {
  if (!mushaf.numbered) {
    const { layout } = mushaf;
    return describeRange({ start: layout.pageRange(from).start, end: layout.pageRange(to).end });
  }
  return from === to ? `Page ${from}` : `Pages ${from}–${to}`;
}

/** A task's title for a set of pages: "Page 3", "Pages 3–5", "4 pages from 3", or the ayahs by surah. */
export function describePages(mushaf: Mushaf, pages: number[]): string {
  if (!mushaf.numbered) return describeRanges(pages.map(mushaf.layout.pageRange));
  if (pages.length === 1) return `Page ${pages[0]}`;
  const contiguous = pages[pages.length - 1] - pages[0] === pages.length - 1;
  return contiguous ? `Pages ${pages[0]}–${pages[pages.length - 1]}` : `${pages.length} pages from ${pages[0]}`;
}

function ayahsIn(ranges: AyahRange[]): number {
  return ranges.reduce((sum, r) => sum + r.end - r.start + 1, 0);
}

function count(n: number, one: string, many: string): string {
  return n === 1 ? `1 ${one}` : `${n} ${many}`;
}

/** "3 pages", or "42 ayahs" when the print is unnumbered. */
export function pagesCount(mushaf: Mushaf, pages: number[]): string {
  if (!mushaf.numbered) return count(ayahsIn(pages.map(mushaf.layout.pageRange)), 'ayah', 'ayahs');
  return count(pages.length, 'page', 'pages');
}

/** "7 lines" of the reciter's own print, or "12 ayahs" when the print is unnumbered. */
export function linesCount(mushaf: Mushaf, ranges: AyahRange[]): string {
  if (!mushaf.numbered) return count(ayahsIn(ranges), 'ayah', 'ayahs');
  let lines = 0;
  for (const { start, end } of ranges) for (let id = start; id <= end; id++) lines += mushaf.layout.linesOf(id);
  return count(Math.max(1, Math.round(lines)), 'line', 'lines');
}

/** The ayahs of `surah` on pages `from` to `to`: what a weak or resting stretch covers. */
export function stretchRange(mushaf: Mushaf, stretch: { surah: number; from: number; to: number }): AyahRange {
  const surah = surahRange(stretch.surah);
  const { layout } = mushaf;
  return {
    start: Math.max(surah.start, layout.pageRange(stretch.from).start),
    end: Math.min(surah.end, layout.pageRange(stretch.to).end),
  };
}

/** "Pages 12–14" of a stretch, or its ayahs when the print is unnumbered. */
export function stretchLabel(mushaf: Mushaf, stretch: { surah: number; from: number; to: number }): string {
  return mushaf.numbered ? pagesWord(mushaf, stretch.from, stretch.to) : describeRange(stretchRange(mushaf, stretch));
}
