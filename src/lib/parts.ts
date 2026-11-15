import type { AyahRange } from '@/data/quran';
import type { ProgressRow } from '@/lib/db';
import { AyahState, type Confidence, CONFIDENCE_STRENGTH } from '@/lib/strength';

/** A part of the mushaf the reciter says they know, as told during setup. */
export type KnownPart = {
  ranges: AyahRange[];
  /** 'weak' means mostly forgotten: it is queued to be relearned, not counted as memorized. */
  confidence: Confidence;
  /** When they last reviewed it. */
  reviewedAt: number;
};

/** The progress rows for a set of known parts. Later parts win where they overlap. */
export function rowsForParts(parts: KnownPart[], time: number): ProgressRow[] {
  const byAyah = new Map<number, ProgressRow>();
  for (const part of parts) {
    const forgotten = part.confidence === 'weak';
    for (const { start, end } of part.ranges) {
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
