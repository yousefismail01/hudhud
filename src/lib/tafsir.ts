/**
 * Tafsir (owner's decisions, 2026-11-30): Tafsir Ibn Kathir (English, abridged), built from QUL's file by
 * scripts/build-tafsir.py into a read-only SQLite file bundled with the app (assets/tafsir/): nothing to download.
 * The first time an ayah's tafsir is asked for, the bundled file is copied into the SQLite folder (once per
 * version: the version is in the file's name), then read an ayah's passage at a time. Never in the progress
 * database, the backup or the export.
 */
import { importDatabaseFromAssetAsync, openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

export type TafsirInfo = { id: string; name: string; version: string; bytes: number };

/** The tafsirs in the app: the size and version are scripts/build-tafsir.py's output. */
export const TAFSIRS: readonly TafsirInfo[] = [{ id: 'ibn-kathir-en', name: 'Ibn Kathir', version: '1', bytes: 13_881_344 }];
export const tafsirOf = (id: string) => TAFSIRS.find((t) => t.id === id) ?? TAFSIRS[0];

/** The bundled files, by id (Metro bundles a .db as an asset: metro.config.js). */
const ASSETS: Record<string, number> = { 'ibn-kathir-en': require('../../assets/tafsir/ibn-kathir-en.db') as number };

/** A block of a passage: a heading, the ayah's translation line, an Arabic quotation, a paragraph of runs (0 plain, 1 bold, 2 aside). */
export type TafsirBlock = ['h', string] | ['t', string] | ['ar', string] | ['p', [string, 0 | 1 | 2][]];
export type TafsirPassage = { start: number; end: number; blocks: TafsirBlock[] };

const open = new Map<string, Promise<SQLiteDatabase>>();

function database(id: string): Promise<SQLiteDatabase> {
  const known = open.get(id);
  if (known) return known;
  const t = tafsirOf(id);
  const name = `tafsir-${t.id}-v${t.version}.db`;
  const job = (async () => {
    // Copied from the bundle only when not there yet (a new version is a new name).
    await importDatabaseFromAssetAsync(name, { assetId: ASSETS[t.id] });
    return openDatabaseAsync(name, { useNewConnection: true });
  })();
  open.set(id, job);
  job.catch(() => open.delete(id));
  return job;
}

/** An ayah's passage (the commentary covering it, perhaps with the ayahs around it), or null. Read-only. */
export async function tafsirFor(id: string, ayah: number): Promise<TafsirPassage | null> {
  const db = await database(id);
  const row = await db.getFirstAsync<{ start: number; end: number; blocks: string }>(
    'select p.start, p."end", p.blocks from ayahs a join passages p on p.id = a.passage where a.ayah = ?',
    ayah,
  );
  if (!row) return null;
  try {
    return { start: row.start, end: row.end, blocks: JSON.parse(row.blocks) as TafsirBlock[] };
  } catch {
    return null;
  }
}
