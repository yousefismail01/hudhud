/** Test-only helpers: build snapshots from a compact description. Not imported by app code. */
import { type AyahRange, juzRange, pageRange } from '@/data/quran';
import type { ProgressRow } from '@/lib/db';
import { emptySnapshot, type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState, DAY_MS } from '@/lib/strength';

/** Monday 16 November 2026, noon local time. */
export const NOW = new Date(2026, 10, 16, 12).getTime();

export type Part = {
  ranges: AyahRange[];
  strength: number;
  /** Days before NOW the material was last reviewed. */
  reviewedDaysAgo: number;
  /** Days before NOW it was memorized; omit for hand-marked older material (memorized_at 0). */
  learnedDaysAgo?: number;
};

export const juz = (n: number): AyahRange => juzRange(n);
export const pages = (from: number, to: number = from): AyahRange[] => {
  const out: AyahRange[] = [];
  for (let p = from; p <= to; p++) out.push(pageRange(p));
  return out;
};

export function rowsFor(ranges: AyahRange[], row: Omit<ProgressRow, 'ayah_id'>): ProgressRow[] {
  const rows: ProgressRow[] = [];
  for (const { start, end } of ranges) {
    for (let id = start; id <= end; id++) rows.push({ ayah_id: id, ...row });
  }
  return rows;
}

export function memorizedRows(part: Part, now: number = NOW): ProgressRow[] {
  return rowsFor(part.ranges, {
    state: AyahState.Memorized,
    strength: part.strength,
    last_reviewed_at: now - part.reviewedDaysAgo * DAY_MS,
    memorized_at: part.learnedDaysAgo === undefined ? 0 : now - part.learnedDaysAgo * DAY_MS,
    updated_at: now,
  });
}

/** A snapshot with each part memorized as described. */
export function snapshotOf(parts: Part[], now: number = NOW): Snapshot {
  return withRows(emptySnapshot(), parts.flatMap((part) => memorizedRows(part, now)));
}
