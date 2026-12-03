/**
 * Keeping the held ayah in view while its sheet is up (Q-053). The sheet rises over the lower part of the
 * screen; an ayah held there used to vanish under the sheet that speaks of it. The reader's page view does not
 * scroll (the page fits the screen), so the page is lifted just enough that the ayah's lines sit above the
 * sheet, and never so far that its first line passes under the top edge. Pure: the reader measures, this decides.
 */
import type { QcfLine } from '@/lib/qcf';

/** The share of the screen the ayah sheet is taken to cover, from the bottom: its measured height is the sheet's own. */
export const AYAH_SHEET_SHARE = 0.55;

/** The first and last line (0-based) an ayah takes on a page, and how many lines the page has; null when it is not there. */
export function ayahLines(lines: readonly QcfLine[], ayah: number): { first: number; last: number; count: number } | null {
  let first = -1;
  let last = -1;
  lines.forEach((line, i) => {
    if (line.kind !== 'ayahs' || !line.words.some((w) => w.ayah === ayah)) return;
    if (first < 0) first = i;
    last = i;
  });
  return first < 0 ? null : { first, last, count: lines.length };
}

/**
 * How far to move the page up so the stretch from `top` to `bottom` (points from the screen's top) sits above
 * `sheetTop` with `gap` to spare. Never negative, and never past `top - gap`: the ayah's first line stays on screen
 * (a long ayah may still run under the sheet; its beginning is what the reader is looking for).
 */
export function liftFor({ top, bottom, sheetTop, gap }: { top: number; bottom: number; sheetTop: number; gap: number }): number {
  const wanted = bottom + gap - sheetTop;
  if (wanted <= 0) return 0;
  return Math.max(0, Math.min(wanted, top - gap));
}
