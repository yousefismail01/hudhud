import type { SQLiteDatabase } from 'expo-sqlite';

import type { Dump } from '@/lib/backup';
import { FREEZES_KEY, type FreezeState } from '@/lib/freeze';
import type { AyahStateValue } from '@/lib/strength';

export const DATABASE_NAME = 'hifz-app.db';

export type ProgressRow = {
  ayah_id: number;
  state: AyahStateValue;
  strength: number;
  last_reviewed_at: number;
  memorized_at: number;
  updated_at: number;
};

export type LogRow = {
  day: string;
  kind: string;
  title: string;
  rating: string;
  noor: number;
  at: number;
};

/** Runs once when the database opens. Add new versions to the end; never edit old ones. */
export async function migrate(db: SQLiteDatabase): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;

  if (version < 1) {
    await db.execAsync(`
      CREATE TABLE ayah_progress (
        ayah_id INTEGER PRIMARY KEY NOT NULL,
        state INTEGER NOT NULL,
        strength REAL NOT NULL DEFAULT 0,
        last_reviewed_at INTEGER NOT NULL DEFAULT 0,
        memorized_at INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE review_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        day TEXT NOT NULL,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        rating TEXT NOT NULL,
        noor INTEGER NOT NULL,
        at INTEGER NOT NULL
      );
      CREATE INDEX review_log_day ON review_log (day);
      CREATE TABLE daily_plan (
        day TEXT PRIMARY KEY NOT NULL,
        json TEXT NOT NULL
      );
      CREATE TABLE settings (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      );
    `);
    version = 1;
  }

  await db.execAsync(`PRAGMA user_version = ${version}`);
}

export function loadProgress(db: SQLiteDatabase): Promise<ProgressRow[]> {
  return db.getAllAsync<ProgressRow>(
    'SELECT ayah_id, state, strength, last_reviewed_at, memorized_at, updated_at FROM ayah_progress',
  );
}

const SET_SETTING =
  'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value';
const ADD_LOG = 'INSERT INTO review_log (day, kind, title, rating, noor, at) VALUES (?, ?, ?, ?, ?, ?)';
const SAVE_PLAN =
  'INSERT INTO daily_plan (day, json) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET json = excluded.json';

/** Writes progress rows through `txn`, which must be the handle of an open transaction. */
async function upsertProgress(txn: SQLiteDatabase, rows: ProgressRow[]): Promise<void> {
  const CHUNK = 400;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    const params: number[] = [];
    for (const r of chunk) {
      params.push(r.ayah_id, r.state, r.strength, r.last_reviewed_at, r.memorized_at, r.updated_at);
    }
    await txn.runAsync(
      `INSERT INTO ayah_progress (ayah_id, state, strength, last_reviewed_at, memorized_at, updated_at)
       VALUES ${chunk.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')}
       ON CONFLICT (ayah_id) DO UPDATE SET
         state = excluded.state,
         strength = excluded.strength,
         last_reviewed_at = excluded.last_reviewed_at,
         memorized_at = excluded.memorized_at,
         updated_at = excluded.updated_at`,
      params,
    );
  }
}

export async function saveProgress(db: SQLiteDatabase, rows: ProgressRow[]): Promise<void> {
  if (rows.length === 0) return;
  await db.withExclusiveTransactionAsync((txn) => upsertProgress(txn, rows));
}

/**
 * Everything setup produces, saved together: what the reciter already knows,
 * their plan settings, and the flag that setup is finished. All of it is
 * written or none of it, so a failure can never leave setup half done.
 */
export async function saveOnboarding(
  db: SQLiteDatabase,
  rows: ProgressRow[],
  settingsJson: string,
  extra: { key: string; value: string }[] = [],
): Promise<void> {
  await db.withExclusiveTransactionAsync(async (txn) => {
    await upsertProgress(txn, rows);
    await txn.runAsync(SET_SETTING, 'plan_settings', settingsJson);
    // Anything else setup chose (a khatm), in the same transaction.
    for (const setting of extra) await txn.runAsync(SET_SETTING, setting.key, setting.value);
    await txn.runAsync(SET_SETTING, 'onboarded', '1');
  });
}

/**
 * A finished recitation, saved as one unit: its progress, its log entry, the plan
 * that shows it done, any settings it changed (emblem holds, pace tuning), and the
 * streak freeze state it settled (a freeze it earned, or one spent on a missed day).
 * All of it is written or none of it, so a failure or an app kill can never
 * leave progress and log saved while the plan still shows the task pending.
 */
export async function saveRecitation(
  db: SQLiteDatabase,
  write: {
    rows: ProgressRow[];
    /** Null for what changes progress without being a recitation of one's own (a teacher's check: lib/checks). */
    entry: LogRow | null;
    plans: { day: string; json: string }[];
    settings?: { key: string; value: string }[];
    freezes?: FreezeState;
  },
): Promise<void> {
  // Everything inside uses `txn`, never `db`, which would run outside the transaction.
  await db.withExclusiveTransactionAsync(async (txn) => {
    await upsertProgress(txn, write.rows);
    const { entry } = write;
    if (entry) await txn.runAsync(ADD_LOG, entry.day, entry.kind, entry.title, entry.rating, entry.noor, entry.at);
    for (const plan of write.plans) await txn.runAsync(SAVE_PLAN, plan.day, plan.json);
    for (const setting of write.settings ?? []) await txn.runAsync(SET_SETTING, setting.key, setting.value);
    if (write.freezes) await txn.runAsync(SET_SETTING, FREEZES_KEY, JSON.stringify(write.freezes));
  });
}

/**
 * Day plans and settings saved as one unit: a skip, a set-aside or a settled
 * agenda together with the plan it changed, so neither is ever saved without
 * the other.
 */
export async function saveDay(
  db: SQLiteDatabase,
  write: { plans: { day: string; json: string }[]; settings: { key: string; value: string }[] },
): Promise<void> {
  if (write.plans.length === 0 && write.settings.length === 0) return;
  // Everything inside uses `txn`, never `db`.
  await db.withExclusiveTransactionAsync(async (txn) => {
    for (const plan of write.plans) await txn.runAsync(SAVE_PLAN, plan.day, plan.json);
    for (const setting of write.settings) await txn.runAsync(SET_SETTING, setting.key, setting.value);
  });
}

export function loadLog(db: SQLiteDatabase): Promise<LogRow[]> {
  return db.getAllAsync<LogRow>('SELECT day, kind, title, rating, noor, at FROM review_log ORDER BY at');
}

export async function addLog(db: SQLiteDatabase, row: LogRow): Promise<void> {
  await db.runAsync(
    ADD_LOG,
    row.day,
    row.kind,
    row.title,
    row.rating,
    row.noor,
    row.at,
  );
}

export async function loadPlan(db: SQLiteDatabase, day: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ json: string }>('SELECT json FROM daily_plan WHERE day = ?', day);
  return row?.json ?? null;
}

export async function savePlan(db: SQLiteDatabase, day: string, json: string): Promise<void> {
  await db.runAsync(SAVE_PLAN, day, json);
}

export async function wipe(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(
    'DELETE FROM ayah_progress; DELETE FROM review_log; DELETE FROM daily_plan; DELETE FROM settings;',
  );
}

export async function getSetting(db: SQLiteDatabase, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  return row?.value ?? null;
}

export async function setSetting(db: SQLiteDatabase, key: string, value: string): Promise<void> {
  await db.runAsync(SET_SETTING, key, value);
}

/**
 * Everything the four tables hold, read only, for a backup (lib/backup). Plain
 * reads, not a transaction: a reader never holds up a write. The store calls it
 * on its plan queue, so no recitation or plan is half written while it reads.
 */
export async function exportAll(db: SQLiteDatabase): Promise<Dump> {
  const [progress, log, plans, settings] = await Promise.all([
    db.getAllAsync<ProgressRow>(
      'SELECT ayah_id, state, strength, last_reviewed_at, memorized_at, updated_at FROM ayah_progress ORDER BY ayah_id',
    ),
    db.getAllAsync<LogRow>('SELECT day, kind, title, rating, noor, at FROM review_log ORDER BY at, id'),
    db.getAllAsync<{ day: string; json: string }>('SELECT day, json FROM daily_plan ORDER BY day'),
    db.getAllAsync<{ key: string; value: string }>('SELECT key, value FROM settings ORDER BY key'),
  ]);
  return { progress, log, plans, settings };
}

/**
 * Replaces what the database holds with a backup's rows, all of it or none of
 * it: a failure part way leaves every table as it was. Settings for which
 * `local` is true belong to this phone (the theme): they are neither removed
 * nor taken from the backup.
 */
export async function importAll(db: SQLiteDatabase, dump: Dump, local: (key: string) => boolean): Promise<void> {
  const CHUNK = 400;
  // Everything inside uses `txn`, never `db`.
  await db.withExclusiveTransactionAsync(async (txn) => {
    await txn.runAsync('DELETE FROM ayah_progress');
    await txn.runAsync('DELETE FROM review_log');
    await txn.runAsync('DELETE FROM daily_plan');
    const keys = await txn.getAllAsync<{ key: string }>('SELECT key FROM settings');
    for (const { key } of keys) {
      if (!local(key)) await txn.runAsync('DELETE FROM settings WHERE key = ?', key);
    }
    await upsertProgress(txn, dump.progress);
    for (let i = 0; i < dump.log.length; i += CHUNK) {
      const chunk = dump.log.slice(i, i + CHUNK);
      const params: (string | number)[] = [];
      for (const r of chunk) params.push(r.day, r.kind, r.title, r.rating, r.noor, r.at);
      await txn.runAsync(
        `INSERT INTO review_log (day, kind, title, rating, noor, at) VALUES ${chunk.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')}`,
        params,
      );
    }
    for (const plan of dump.plans) await txn.runAsync(SAVE_PLAN, plan.day, plan.json);
    for (const setting of dump.settings) {
      if (!local(setting.key)) await txn.runAsync(SET_SETTING, setting.key, setting.value);
    }
  });
}
