/**
 * "Export your data": the reciter's own local data as one JSON document.
 * Pure: built from the store's public values (the screens never read the
 * database), so what is exported is exactly what the app is showing.
 * Nothing here is sent anywhere; the screen hands the file to the share sheet.
 */
import { ayahRef, TOTAL_AYAHS } from '@/data/quran';
import type { LogRow } from '@/lib/db';
import type { KhatmState } from '@/lib/khatm';
import type { PlanSettings } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { AyahState, dayKey } from '@/lib/strength';

/** Raised when the shape of the file changes. */
export const EXPORT_VERSION = 1;

export type ExportedAyah = {
  /** The ayah's number in the whole Quran, 1 to 6236. */
  ayah: number;
  surah: number;
  /** Its number within the surah. */
  verse: number;
  /** `tried`: new lines attempted and not yet learned. `memorizing`: once known, being relearned. */
  state: 'tried' | 'memorizing' | 'memorized';
  /** As recorded at the last review, 0 to 1: not decayed since. */
  strength: number;
  /** Milliseconds since 1970, or 0 for never. For an ayah not yet memorized, when it was last tried. */
  lastReviewedAt: number;
  memorizedAt: number;
};

export type DataExport = {
  format: 'hudhud-export';
  version: number;
  /** ISO time of the export. */
  exportedAt: string;
  app: { version: string };
  settings: PlanSettings;
  /** Every ayah with anything recorded; the rest are untouched. */
  progress: ExportedAyah[];
  /** One row per recitation or reading, oldest first as stored. */
  log: LogRow[];
  khatm: KhatmState;
};

export type ExportSource = {
  snapshot: Snapshot;
  settings: PlanSettings;
  log: readonly LogRow[];
  khatm: KhatmState;
  now: number;
  appVersion: string;
};

const round = (n: number) => Math.round(n * 1000) / 1000;

/** The ayahs with anything recorded, in mushaf order. */
export function progressOf(snapshot: Snapshot): ExportedAyah[] {
  const out: ExportedAyah[] = [];
  for (let id = 1; id <= TOTAL_AYAHS; id++) {
    const state = snapshot.state[id];
    const reviewedAt = snapshot.reviewedAt[id];
    // Not started and never tried: nothing to say.
    if (state === AyahState.NotStarted && !reviewedAt) continue;
    const at = ayahRef(id);
    out.push({
      ayah: id,
      surah: at.surah.n,
      verse: at.ayah,
      state: state === AyahState.Memorized ? 'memorized' : state === AyahState.Memorizing ? 'memorizing' : 'tried',
      strength: round(snapshot.strength[id]),
      lastReviewedAt: reviewedAt,
      memorizedAt: snapshot.memorizedAt[id],
    });
  }
  return out;
}

export function buildExport(source: ExportSource): DataExport {
  return {
    format: 'hudhud-export',
    version: EXPORT_VERSION,
    exportedAt: new Date(source.now).toISOString(),
    app: { version: source.appVersion },
    settings: source.settings,
    progress: progressOf(source.snapshot),
    log: [...source.log],
    khatm: source.khatm,
  };
}

/** The file's text: readable, two-space indented. */
export function exportText(data: DataExport): string {
  return JSON.stringify(data, null, 2);
}

/** "hudhud-2026-11-16.json", by the local day. */
export function exportFileName(now: number): string {
  return `hudhud-${dayKey(now)}.json`;
}
