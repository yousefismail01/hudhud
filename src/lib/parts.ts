import { type Layout, layoutById, REFERENCE } from '@/data/mushafs';
import { type AyahRange, juzRange, surahRange } from '@/data/quran';
import type { ProgressRow } from '@/lib/db';
import { AyahState, type Confidence, CONFIDENCE_STRENGTH } from '@/lib/strength';

/**
 * Pages picked from inside a stretch of the mushaf (a juz or a surah). Only the
 * ayahs of the page that lie within the stretch count, so a page shared by two
 * surahs, picked from one of them, covers just that surah's ayahs on it.
 * Page numbers are of `layout` (a layout id), the print the reciter picked them
 * from; the Madinah reference when absent.
 */
export type PagePick = { within: AyahRange; pages: number[]; layout?: string };

/** A part of the mushaf the reciter says they know, as told during setup. */
export type KnownPart = {
  /** Ayah ranges known outright. */
  ranges?: AyahRange[];
  /** Whole juz, by number. */
  juz?: number[];
  /** Whole surahs, by number. */
  surahs?: number[];
  /** Some pages of a juz or a surah. */
  pages?: PagePick[];
  /** 'weak' means mostly forgotten: it is queued to be relearned, not counted as memorized. */
  confidence: Confidence;
  /** When they last reviewed it. */
  reviewedAt: number;
};

/** The ayahs of `pages` (of `layout`) that lie within `within`, as one range per page. */
export function pageRangesWithin(within: AyahRange, pages: number[], layout: Layout = REFERENCE): AyahRange[] {
  const out: AyahRange[] = [];
  for (const page of pages) {
    const { start, end } = layout.pageRange(page);
    const lo = Math.max(start, within.start);
    const hi = Math.min(end, within.end);
    if (lo <= hi) out.push({ start: lo, end: hi });
  }
  return out;
}

/** Every ayah range a part covers, however it was picked. May overlap itself. */
export function partRanges(part: KnownPart): AyahRange[] {
  return [
    ...(part.ranges ?? []),
    ...(part.juz ?? []).map(juzRange),
    ...(part.surahs ?? []).map(surahRange),
    ...(part.pages ?? []).flatMap((pick) => pageRangesWithin(pick.within, pick.pages, layoutById(pick.layout))),
  ];
}

/** The progress rows for a set of known parts. Later parts win where they overlap. */
export function rowsForParts(parts: KnownPart[], time: number): ProgressRow[] {
  const byAyah = new Map<number, ProgressRow>();
  for (const part of parts) {
    const forgotten = part.confidence === 'weak';
    for (const { start, end } of partRanges(part)) {
      for (let id = start; id <= end; id++) {
        byAyah.set(id, {
          ayah_id: id,
          state: forgotten ? AyahState.Memorizing : AyahState.Memorized,
          strength: forgotten ? 0 : CONFIDENCE_STRENGTH[part.confidence],
          last_reviewed_at: forgotten ? 0 : part.reviewedAt,
          // Known from before, so it counts as older material, not as freshly memorized.
          memorized_at: 0,
          updated_at: time,
        });
      }
    }
  }
  return [...byAyah.values()];
}
