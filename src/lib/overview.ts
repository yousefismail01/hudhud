import { AYAH_LINES, passageRange, TOTAL_AYAHS, TOTAL_PASSAGES } from '@/data/quran';
import { linesToPageEquivalents } from '@/lib/pages';
import { AyahState, confidenceOf } from '@/lib/strength';
import { type Snapshot, strengthNow } from '@/lib/snapshot';

/** The reciter's hifz as a whole. Amounts are lengths, never page numbers. */
export type Overview = {
  /** Ayahs memorized. */
  ayahs: number;
  /** How much that is in juz (by length: 30 is the whole Quran). */
  juz: number;
  /** The same amount in page equivalents (lib/pages: lines / 15, never printed pages), for comparing with friends. */
  pages: number;
  /**
   * Sections (passages, ruku') kept in full: the unit the screens count in. The
   * same number as adding up `juzCounts(snapshot, j).passages.kept` over all 30 juz.
   */
  sections: number;
  /** Of `pages`, how much is solid, shaky and slipping right now, judged passage by passage. */
  solid: number;
  shaky: number;
  weak: number;
};

const TOTAL_LINES = (() => {
  let total = 0;
  for (let id = 1; id <= TOTAL_AYAHS; id++) total += AYAH_LINES[id];
  return total;
})();

/** One pass over the Quran, passage by passage: how much is kept, and how firmly, as of `now`. */
export function overview(snapshot: Snapshot, now: number): Overview {
  const total: Overview = { ayahs: 0, juz: 0, pages: 0, sections: 0, solid: 0, shaky: 0, weak: 0 };
  let lines = 0;
  for (let passage = 1; passage <= TOTAL_PASSAGES; passage++) {
    const { start, end } = passageRange(passage);
    let kept = 0;
    let sum = 0;
    let count = 0;
    for (let id = start; id <= end; id++) {
      if (snapshot.state[id] !== AyahState.Memorized) continue;
      kept += AYAH_LINES[id];
      sum += strengthNow(snapshot, id, now);
      count++;
    }
    if (count === 0) continue;
    if (count === end - start + 1) total.sections++;
    lines += kept;
    total.ayahs += count;
    total[confidenceOf(sum / count)] += linesToPageEquivalents(kept);
  }
  total.pages = linesToPageEquivalents(lines);
  total.juz = (lines / TOTAL_LINES) * 30;
  return total;
}
