import { type Layout, REFERENCE } from '@/data/mushafs';
import { type Snapshot, summarize } from '@/lib/snapshot';
import { confidenceOf } from '@/lib/strength';

/** The reciter's hifz as a whole, in mushaf pages. */
export type Overview = {
  /** Pages memorized, counting part pages by their share. */
  pages: number;
  /** Of those pages, how many are solid, shaky and slipping right now. */
  solid: number;
  shaky: number;
  weak: number;
};

/** One pass over the mushaf: how much is kept, and how firmly, as of `now`, in pages of `layout`. */
export function overview(snapshot: Snapshot, now: number, layout: Layout = REFERENCE): Overview {
  const total: Overview = { pages: 0, solid: 0, shaky: 0, weak: 0 };
  for (let page = 1; page <= layout.totalPages; page++) {
    const found = summarize(snapshot, layout.pageRange(page), now);
    if (found.memorized === 0) continue;
    const share = found.memorized / found.total;
    total.pages += share;
    total[confidenceOf(found.strength)] += share;
  }
  return total;
}
