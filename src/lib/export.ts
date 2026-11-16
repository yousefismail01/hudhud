/**
 * "Export your data": the reciter's own local data as one readable JSON
 * document. Pure: built from the same read the backup uses (`Dump`, from the
 * store's `exportData()`: one reader for both), laid out for a person to read
 * rather than for the app to restore (that is lib/backup's document).
 * Nothing here is sent anywhere; the screen hands the file to the share sheet.
 */
import { ayahRef, TOTAL_AYAHS } from '@/data/quran';
import { type Dump, isLocalKey } from '@/lib/backup';
import type { LogRow } from '@/lib/db';
import { AyahState, dayKey } from '@/lib/strength';

/** Raised when the shape of the file changes. 2: every saved setting by its key, from the backup's reader. */
export const EXPORT_VERSION = 2;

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
  /** Every ayah with anything recorded; the rest are untouched. */
  progress: ExportedAyah[];
  /** One row per recitation or reading, oldest first. */
  log: LogRow[];
  /**
   * Everything saved under Settings' table, by its key: the plan settings, the khatm, what is set
   * aside or by heart, the pace, freezes and the rest. Each value as saved, read as JSON where it is JSON.
   * What belongs to this phone rather than the reciter (the theme, the backup's own notes) is left out.
   */
  settings: Record<string, unknown>;
};

const round = (n: number) => Math.round(n * 1000) / 1000;

/** The ayahs with anything recorded, in mushaf order. */
export function progressOf(rows: Dump['progress']): ExportedAyah[] {
  const out: ExportedAyah[] = [];
  for (const row of [...rows].sort((a, b) => a.ayah_id - b.ayah_id)) {
    const id = row.ayah_id;
    if (!Number.isInteger(id) || id < 1 || id > TOTAL_AYAHS) continue;
    // Not started and never tried: nothing to say.
    if (row.state === AyahState.NotStarted && !row.last_reviewed_at) continue;
    const at = ayahRef(id);
    out.push({
      ayah: id,
      surah: at.surah.n,
      verse: at.ayah,
      state: row.state === AyahState.Memorized ? 'memorized' : row.state === AyahState.Memorizing ? 'memorizing' : 'tried',
      strength: round(row.strength),
      lastReviewedAt: row.last_reviewed_at,
      memorizedAt: row.memorized_at,
    });
  }
  return out;
}

/** A saved value as it reads: JSON where it parses, else the text itself. */
function readValue(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

export function buildExport(dump: Dump, now: number, appVersion: string): DataExport {
  const settings: Record<string, unknown> = {};
  for (const { key, value } of [...dump.settings].sort((a, b) => a.key.localeCompare(b.key))) {
    if (!isLocalKey(key)) settings[key] = readValue(value);
  }
  return {
    format: 'hudhud-export',
    version: EXPORT_VERSION,
    exportedAt: new Date(now).toISOString(),
    app: { version: appVersion },
    progress: progressOf(dump.progress),
    log: dump.log.map((row) => ({ day: row.day, kind: row.kind, title: row.title, rating: row.rating, noor: row.noor, at: row.at })),
    settings,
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
