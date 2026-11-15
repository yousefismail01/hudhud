import { type AyahRange, TOTAL_AYAHS } from '@/data/quran';
import type { ProgressRow } from '@/lib/db';
import { AyahState, effectiveStrength } from '@/lib/strength';

/** In-memory copy of every ayah's progress, indexed by global ayah id (index 0 unused). */
export type Snapshot = {
  state: Uint8Array;
  strength: Float32Array;
  reviewedAt: Float64Array;
  memorizedAt: Float64Array;
};

export function emptySnapshot(): Snapshot {
  return {
    state: new Uint8Array(TOTAL_AYAHS + 1),
    strength: new Float32Array(TOTAL_AYAHS + 1),
    reviewedAt: new Float64Array(TOTAL_AYAHS + 1),
    memorizedAt: new Float64Array(TOTAL_AYAHS + 1),
  };
}

export function withRows(previous: Snapshot, rows: ProgressRow[]): Snapshot {
  const next: Snapshot = {
    state: previous.state.slice(),
    strength: previous.strength.slice(),
    reviewedAt: previous.reviewedAt.slice(),
    memorizedAt: previous.memorizedAt.slice(),
  };
  for (const r of rows) {
    next.state[r.ayah_id] = r.state;
    next.strength[r.ayah_id] = r.strength;
    next.reviewedAt[r.ayah_id] = r.last_reviewed_at;
    next.memorizedAt[r.ayah_id] = r.memorized_at;
  }
  return next;
}

export type RangeSummary = {
  total: number;
  memorized: number;
  memorizing: number;
  /** Average effective strength of the memorized ayahs, 0 when there are none. */
  strength: number;
  /** Oldest review among the memorized ayahs, 0 when there are none. */
  oldestReviewAt: number;
  /** Most recent memorization among the memorized ayahs, 0 when there are none. */
  newestMemorizedAt: number;
};

export function summarize(snapshot: Snapshot, range: AyahRange, now: number): RangeSummary {
  let memorized = 0;
  let memorizing = 0;
  let strengthSum = 0;
  let oldest = 0;
  let newest = 0;
  for (let id = range.start; id <= range.end; id++) {
    const state = snapshot.state[id];
    if (state === AyahState.Memorized) {
      memorized++;
      const reviewed = snapshot.reviewedAt[id];
      strengthSum += effectiveStrength(snapshot.strength[id], reviewed, now);
      if (reviewed && (!oldest || reviewed < oldest)) oldest = reviewed;
      if (snapshot.memorizedAt[id] > newest) newest = snapshot.memorizedAt[id];
    } else if (state === AyahState.Memorizing) {
      memorizing++;
    }
  }
  return {
    total: range.end - range.start + 1,
    memorized,
    memorizing,
    strength: memorized ? strengthSum / memorized : 0,
    oldestReviewAt: oldest,
    newestMemorizedAt: newest,
  };
}
