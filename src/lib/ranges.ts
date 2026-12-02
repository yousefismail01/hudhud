import { type AyahRange, pageOfAyah, pageRange, TOTAL_AYAHS } from '@/data/quran';

function mark(ranges: AyahRange[]): Uint8Array {
  const marked = new Uint8Array(TOTAL_AYAHS + 2);
  for (const { start, end } of ranges) marked.fill(1, start, end + 1);
  return marked;
}

/** Size of a set of (possibly overlapping) ranges, in ayahs and in mushaf pages. */
export function measureRanges(ranges: AyahRange[]): { ayahs: number; pages: number } {
  const marked = mark(ranges);
  let ayahs = 0;
  let pages = 0;
  for (let id = 1; id <= TOTAL_AYAHS; id++) {
    if (!marked[id]) continue;
    ayahs++;
    const { start, end } = pageRange(pageOfAyah(id));
    pages += 1 / (end - start + 1);
  }
  return { ayahs, pages };
}
