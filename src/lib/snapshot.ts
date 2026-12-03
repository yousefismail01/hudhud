import { type AyahRange, TOTAL_AYAHS } from '@/data/quran';
import type { ProgressRow } from '@/lib/db';
import { AyahState, effectiveStrength } from '@/lib/strength';

/** By-heart ayahs are shown at least this strong (lib/heart's HEART_SHOWN; kept here so this file imports no plan code). */
const HEART_SHOWN = 0.9;

/** In-memory copy of every ayah's progress, indexed by global ayah id (index 0 unused). */
export type Snapshot = {
  state: Uint8Array;
  strength: Float32Array;
  reviewedAt: Float64Array;
  memorizedAt: Float64Array;
  /**
   * Ayahs known by heart (lib/heart), when the snapshot is one the screens show
   * (`withHeart`): they are shown at their recorded strength, never decayed, and
   * never under solid. Absent: none. The plan reads by heart from the agenda, not from here.
   */
  heart?: Uint8Array | null;
  /**
   * The half-life multiplier per ayah the reciter's memory model learned
   * (lib/memory-model `recallOf`), read by the plan and the screens alike.
   * Absent or null: nothing learned, today's formula exactly.
   */
  recall?: Float32Array | null;
  /**
   * Engine reading only (lib/plan `planningView`): ayahs whose review was stamped after the planning day (the clock was
   * ahead, then corrected). Their age is unknown: the plan holds them due. Never saved, never on a stored snapshot.
   */
  unknownAge?: Uint8Array | null;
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
    ...(previous.heart ? { heart: previous.heart } : {}),
    ...(previous.recall ? { recall: previous.recall } : {}),
  };
  for (const r of rows) {
    next.state[r.ayah_id] = r.state;
    next.strength[r.ayah_id] = r.strength;
    next.reviewedAt[r.ayah_id] = r.last_reviewed_at;
    next.memorizedAt[r.ayah_id] = r.memorized_at;
  }
  return next;
}

/** The same progress with these ayahs held by heart (null: none). */
export function withHeart(snapshot: Snapshot, heart: Uint8Array | null): Snapshot {
  if ((snapshot.heart ?? null) === heart) return snapshot;
  const { heart: _old, ...rest } = snapshot;
  return heart ? { ...rest, heart } : rest;
}

/** The same progress decayed by this half-life multiplier per ayah (null: today's formula). */
export function withRecall(snapshot: Snapshot, recall: Float32Array | null): Snapshot {
  if ((snapshot.recall ?? null) === recall) return snapshot;
  const { recall: _old, ...rest } = snapshot;
  return recall ? { ...rest, recall } : rest;
}

/** The strength an ayah is shown at now: decayed since its last review, except by heart (see `Snapshot.heart`). */
export function strengthNow(snapshot: Snapshot, id: number, now: number): number {
  const recorded = snapshot.strength[id];
  if (snapshot.heart?.[id]) return Math.max(recorded, HEART_SHOWN);
  return effectiveStrength(recorded, snapshot.reviewedAt[id], now, snapshot.recall?.[id] ?? 1);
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
      strengthSum += strengthNow(snapshot, id, now);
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
