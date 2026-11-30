/**
 * The page strip's picture of a page (owner's design, 2026-11-30; app/mushaf.tsx): three short lines, one lit
 * for each surah that begins on the page (at most three; the rest dim), and, where a hizb quarter begins, a
 * small pie on the line nearest where on the page it begins, at that line's beginning (its right, as the text
 * runs) or end, filled to the quarter: ¼, ½, ¾, or whole where a hizb begins. Pure; one table for the 604 pages,
 * worked out once from the mushaf's own lines (lib/qcf).
 */
import { quarterOfAyah, startsQuarter } from '@/data/quran';
import { QCF_PAGES, qcfPage, qcfPageRange } from '@/lib/qcf';

export type PageGlyph = {
  /** Surahs beginning on the page, 0 to 3 (more read as 3). */
  starts: number;
  /** The quarter beginning on the page: which of the three lines, at its end or beginning, and its fill in quarters (4: a hizb begins). */
  quarter: { line: 0 | 1 | 2; end: boolean; fill: 1 | 2 | 3 | 4 } | null;
};

let table: PageGlyph[] | null = null;

function glyphOf(page: number): PageGlyph {
  const lines = qcfPage(page);
  const starts = Math.min(3, lines.filter((l) => l.kind === 'title').length);
  const range = qcfPageRange(page);
  let first = 0;
  for (let id = range.start; id <= range.end && !first; id++) if (startsQuarter(id)) first = id;
  if (!first) return { starts, quarter: null };
  // The line the quarter's first ayah begins on, as a share of the page, onto three lines.
  let at = lines.findIndex((l) => l.kind === 'ayahs' && l.segments.some((s) => s.ayah === first));
  if (at < 0) at = 0;
  const share = ((at + 0.5) / Math.max(1, lines.length)) * 3;
  const line = Math.min(2, Math.floor(share)) as 0 | 1 | 2;
  const end = share - line >= 0.5;
  const position = (quarterOfAyah(first) - 1) % 4;
  return { starts, quarter: { line, end, fill: (position === 0 ? 4 : position) as 1 | 2 | 3 | 4 } };
}

/** A page's picture (1–604). */
export function pageGlyph(page: number): PageGlyph {
  table ??= Array.from({ length: QCF_PAGES }, (_, i) => glyphOf(i + 1));
  return table[Math.max(1, Math.min(QCF_PAGES, page)) - 1];
}
