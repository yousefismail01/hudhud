/**
 * The reciters' surah-by-surah (gapless) recitations from QUL (owner's decision, 2026-12-01): for each reciter and
 * surah, the audio file's address, its length, and where each ayah begins and ends in it. Built from QUL's files by
 * scripts/build-recitations.py into a read-only SQLite file bundled with the app (assets/recitations/), copied into
 * the SQLite folder the first time it is asked (once per version: the version is in the name), then read a surah at
 * a time and kept in memory. Never in the progress database, the backup or the export.
 *
 * Every reciter offered has every surah timed (the builder leaves out a reciter missing any, owner 2026-12-01).
 */
import { deleteDatabaseAsync, importDatabaseFromAssetAsync, openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

import { reciterOf } from './audio-reciters';

/**
 * One surah in one voice. Gapless: `url` is the surah's file and `ayahs[i]` is ayah i + 1's [start, end] in ms in it.
 * Ayah by ayah (a reciter QUL has only so): `files[i]` is ayah i + 1's own file, and each ayah runs the whole of it.
 */
export type SurahRecitation = {
  reciter: string;
  surah: number;
  url: string;
  durationMs: number;
  ayahs: readonly (readonly [number, number])[];
  files: readonly string[] | null;
};

// Raised with every rebuild of the table: the phone copies the bundled file once under this name and never again,
// so a table rebuilt under the same version is not seen by a phone that has the earlier one (Minshawi's mujawwad
// was added under '1' and had no rows on such a phone, 1.0.15 to 1.0.17).
const VERSION = '2';
const EARLIER = ['1'];
const ASSET = require('../../assets/recitations/surah-recitations.db') as number;

let open: Promise<SQLiteDatabase> | null = null;
function database(): Promise<SQLiteDatabase> {
  if (open) return open;
  const name = `surah-recitations-v${VERSION}.db`;
  open = (async () => {
    await importDatabaseFromAssetAsync(name, { assetId: ASSET });
    // The earlier copies are of no use: removed when they can be, never waited on.
    for (const v of EARLIER) deleteDatabaseAsync(`surah-recitations-v${v}.db`).catch(() => {});
    return openDatabaseAsync(name, { useNewConnection: true });
  })();
  open.catch(() => {
    open = null;
  });
  return open;
}

const cache = new Map<string, Promise<SurahRecitation | null>>();

async function read(reciter: string, surah: number): Promise<SurahRecitation | null> {
  const db = await database();
  const row = await db.getFirstAsync<{ url: string; duration_ms: number; ayahs: string; files: string | null }>(
    'select url, duration_ms, ayahs, files from surahs where reciter = ? and surah = ?',
    reciter,
    surah,
  );
  if (!row) return null;
  try {
    if (row.files) {
      const files = JSON.parse(row.files) as string[];
      return { reciter, surah, url: '', durationMs: 0, ayahs: files.map(() => [0, Number.MAX_SAFE_INTEGER] as const), files };
    }
    const ayahs = JSON.parse(row.ayahs) as [number, number][];
    return { reciter, surah, url: row.url, durationMs: row.duration_ms, ayahs, files: null };
  } catch {
    return null;
  }
}

/** A surah in a reciter's voice; null only if the bundled file cannot be read. */
export function recitationOf(reciter: string, surah: number): Promise<SurahRecitation | null> {
  const id = reciterOf(reciter).id;
  const key = `${id}/${surah}`;
  let job = cache.get(key);
  if (!job) {
    job = read(id, surah);
    job.catch(() => cache.delete(key));
    cache.set(key, job);
  }
  return job;
}
