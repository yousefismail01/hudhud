import { type Layout, REFERENCE } from '@/data/mushafs';
import { type AyahRange, TOTAL_AYAHS } from '@/data/quran';

function mark(ranges: AyahRange[]): Uint8Array {
  const marked = new Uint8Array(TOTAL_AYAHS + 2);
  for (const { start, end } of ranges) marked.fill(1, start, end + 1);
  return marked;
}

/** Size of a set of (possibly overlapping) ranges, in ayahs and in pages of `layout`. */
export function measureRanges(ranges: AyahRange[], layout: Layout = REFERENCE): { ayahs: number; pages: number } {
  const marked = mark(ranges);
  let ayahs = 0;
  let pages = 0;
  for (let id = 1; id <= TOTAL_AYAHS; id++) {
    if (!marked[id]) continue;
    ayahs++;
    const { start, end } = layout.pageRange(layout.pageOfAyah(id));
    pages += 1 / (end - start + 1);
  }
  return { ayahs, pages };
}

/** The parts of `range` not covered by any of `excluded`, as contiguous runs. */
export function subtractRanges(range: AyahRange, excluded: AyahRange[]): AyahRange[] {
  const marked = mark(excluded);
  const runs: AyahRange[] = [];
  let runStart = 0;
  for (let id = range.start; id <= range.end + 1; id++) {
    const free = id <= range.end && !marked[id];
    if (free && !runStart) runStart = id;
    if (!free && runStart) {
      runs.push({ start: runStart, end: id - 1 });
      runStart = 0;
    }
  }
  return runs;
}
