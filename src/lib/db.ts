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
  /** The row's id on this phone (`deleteEntry`); absent on rows made in memory before they are saved. */
  id?: number;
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

  if (version < 2) {
    // Deleting an entry exactly (lib/rewind): each change to progress keeps the rows it replaced, in one
    // order across recitations (`review_log.seq`, `undo`) and edits of what is memorized (`progress_edits`).
    await db.execAsync(`
      ALTER TABLE review_log ADD COLUMN seq INTEGER;
      ALTER TABLE review_log ADD COLUMN undo TEXT;
      CREATE INDEX review_log_seq ON review_log (seq);
      CREATE TABLE progress_edits (
        seq INTEGER PRIMARY KEY NOT NULL,
        at INTEGER NOT NULL,
        data TEXT NOT NULL
      );
    `);
    version = 2;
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
const ADD_LOG = 'INSERT INTO review_log (day, kind, title, rating, noor, at, seq, undo) VALUES (?, ?, ?, ?, ?, ?, ?, ?)';
const ADD_EDIT = 'INSERT INTO progress_edits (seq, at, data) VALUES (?, ?, ?)';

/** The next number in the one order recitations and edits share. Inside a transaction, through its handle. */
async function nextSeq(txn: SQLiteDatabase): Promise<number> {
  const row = await txn.getFirstAsync<{ n: number | null }>(
    'SELECT max(n) AS n FROM (SELECT max(seq) AS n FROM review_log UNION ALL SELECT max(seq) AS n FROM progress_edits)',
  );
  return (row?.n ?? 0) + 1;
}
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
    /** What deleting the entry needs to undo it exactly (lib/rewind `Undo`, as JSON; a check's `CheckUndo`). */
    undo?: string | null;
    /** When a change with no log row (a check) was credited: its `progress_edits.at`. */
    at?: number;
  },
): Promise<number> {
  let id = 0;
  // Everything inside uses `txn`, never `db`, which would run outside the transaction.
  await db.withExclusiveTransactionAsync(async (txn) => {
    await upsertProgress(txn, write.rows);
    const { entry } = write;
    const seq = await nextSeq(txn);
    if (entry) {
      const added = await txn.runAsync(ADD_LOG, entry.day, entry.kind, entry.title, entry.rating, entry.noor, entry.at, seq, write.undo ?? null);
      id = added?.lastInsertRowId ?? 0;
    } else if (write.undo && write.rows.length) {
      // A change of progress with no log row (a teacher's check): kept beside the edits, in the same
      // order, so deleting an earlier entry works it out again (lib/rewind `CheckUndo`).
      await txn.runAsync(ADD_EDIT, seq, write.at ?? Date.now(), write.undo);
    }
    for (const plan of write.plans) await txn.runAsync(SAVE_PLAN, plan.day, plan.json);
    for (const setting of write.settings ?? []) await txn.runAsync(SET_SETTING, setting.key, setting.value);
    if (write.freezes) await txn.runAsync(SET_SETTING, FREEZES_KEY, JSON.stringify(write.freezes));
  });
  return id;
}

/**
 * An edit of what is memorized, saved as one unit with what it replaced (lib/rewind `EditUndo`), so a
 * later deletion can work it out again and a quick fix can be undone. Resolves the edit's `seq`.
 */
export async function saveEdit(db: SQLiteDatabase, rows: ProgressRow[], at: number, undo: string, settings: { key: string; value: string }[] = []): Promise<number> {
  let seq = 0;
  if (rows.length === 0) return seq;
  await db.withExclusiveTransactionAsync(async (txn) => {
    await upsertProgress(txn, rows);
    seq = await nextSeq(txn);
    await txn.runAsync(ADD_EDIT, seq, at, undo);
    for (const setting of settings) await txn.runAsync(SET_SETTING, setting.key, setting.value);
  });
  return seq;
}

/** A log row with what it keeps for deletion. */
/** Each recitation's time and undo data, oldest first: what the memory model's evidence is read from (lib/rewind `evidenceOfLog`). */
export function readLogUndos(db: SQLiteDatabase): Promise<{ at: number; undo: string }[]> {
  return db.getAllAsync<{ at: number; undo: string }>("SELECT at, undo FROM review_log WHERE undo IS NOT NULL AND kind != 'read' ORDER BY at");
}

export type KeptLog = LogRow & { id: number; seq: number | null; undo: string | null };

export function loadEntry(db: SQLiteDatabase, id: number): Promise<KeptLog | null> {
  return db.getFirstAsync<KeptLog>('SELECT id, day, kind, title, rating, noor, at, seq, undo FROM review_log WHERE id = ?', id);
}

/** Every recitation and edit after `seq` that keeps an undo, oldest first. */
export async function loadLater(db: SQLiteDatabase, seq: number): Promise<{ logs: KeptLog[]; edits: { seq: number; at: number; data: string }[] }> {
  const [logs, edits] = await Promise.all([
    db.getAllAsync<KeptLog>('SELECT id, day, kind, title, rating, noor, at, seq, undo FROM review_log WHERE seq > ? AND undo IS NOT NULL ORDER BY seq', seq),
    db.getAllAsync<{ seq: number; at: number; data: string }>('SELECT seq, at, data FROM progress_edits WHERE seq > ? ORDER BY seq', seq),
  ]);
  return { logs, edits };
}

/**
 * Recitations (readings left out: they touch no ayah) and edits before `seq`, newest first, at most `limit`: read back a
 * page at a time to where a long ayah's attempt began (lib/long-ayah `attemptBefore`). `data` is the undo (null when the
 * entry kept none) or the edit's record.
 */
export function loadKeptBefore(db: SQLiteDatabase, seq: number, limit: number): Promise<{ seq: number; id: number | null; data: string | null; edit: number }[]> {
  return db.getAllAsync<{ seq: number; id: number | null; data: string | null; edit: number }>(
    "SELECT seq, id, undo AS data, 0 AS edit FROM review_log WHERE seq IS NOT NULL AND seq < ? AND kind != 'read' UNION ALL SELECT seq, NULL AS id, data, 1 AS edit FROM progress_edits WHERE seq < ? ORDER BY seq DESC LIMIT ?",
    seq,
    seq,
    limit,
  );
}

/** Every kept edit of what is memorized (and check), oldest first: what new sections read to date an ayah no row wrote. */
export function loadEdits(db: SQLiteDatabase): Promise<{ seq: number; at: number; data: string }[]> {
  return db.getAllAsync<{ seq: number; at: number; data: string }>('SELECT seq, at, data FROM progress_edits ORDER BY seq');
}

/** The edit saved as `seq`, or null. */
export function loadEdit(db: SQLiteDatabase, seq: number): Promise<{ seq: number; at: number; data: string } | null> {
  return db.getFirstAsync<{ seq: number; at: number; data: string }>('SELECT seq, at, data FROM progress_edits WHERE seq = ?', seq);
}

/**
 * A deleted entry (or an undone edit) as one unit: the log row (or edit) goes, progress is rewritten,
 * the later entries' kept rows follow, and the plan, settings and freezes it changed are saved.
 */
export async function saveDeletion(
  db: SQLiteDatabase,
  write: {
    logId?: number;
    editSeq?: number;
    upsert: ProgressRow[];
    clear: number[];
    logUndos: { id: number; undo: string }[];
    editUndos: { seq: number; undo: string }[];
    plans: { day: string; json: string }[];
    settings: { key: string; value: string }[];
    freezes?: FreezeState;
  },
): Promise<void> {
  // Everything inside uses `txn`, never `db`.
  await db.withExclusiveTransactionAsync(async (txn) => {
    if (write.logId !== undefined) await txn.runAsync('DELETE FROM review_log WHERE id = ?', write.logId);
    if (write.editSeq !== undefined) await txn.runAsync('DELETE FROM progress_edits WHERE seq = ?', write.editSeq);
    await upsertProgress(txn, write.upsert);
    for (const id of write.clear) await txn.runAsync('DELETE FROM ayah_progress WHERE ayah_id = ?', id);
    for (const u of write.logUndos) await txn.runAsync('UPDATE review_log SET undo = ? WHERE id = ?', u.undo, u.id);
    for (const u of write.editUndos) await txn.runAsync('UPDATE progress_edits SET data = ? WHERE seq = ?', u.undo, u.seq);
    for (const plan of write.plans) await txn.runAsync(SAVE_PLAN, plan.day, plan.json);
    for (const setting of write.settings) await txn.runAsync(SET_SETTING, setting.key, setting.value);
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
  return db.getAllAsync<LogRow>('SELECT id, day, kind, title, rating, noor, at FROM review_log ORDER BY at, id');
}

/** One day's log rows with their undo records: what a damaged saved plan is recovered from (`tasksFromLog`). */
export function loadDayLog(db: SQLiteDatabase, day: string): Promise<(LogRow & { seq: number | null; undo: string | null })[]> {
  return db.getAllAsync('SELECT id, day, kind, title, rating, noor, at, seq, undo FROM review_log WHERE day = ? ORDER BY at, id', day);
}

/**
 * The log's rows credited to `day` or later, with their undo records: what a day's completed work is recovered from
 * when its saved plan is unreadable or absent (lib/rewind `workedOn` picks the day's own). Rows after `day` exist only
 * when the clock was set back (lib/travel `floorDay`). Read-only.
 */
export function loadLogFrom(db: SQLiteDatabase, day: string): Promise<(LogRow & { seq: number | null; undo: string | null })[]> {
  return db.getAllAsync('SELECT id, day, kind, title, rating, noor, at, seq, undo FROM review_log WHERE day >= ? ORDER BY at, id', day);
}

/** The log's rows from day `from` to `to` (inclusive) with their undo records, for Weekly insights (lib/week-report). Read-only. */
export function loadLogDetail(db: SQLiteDatabase, from: string, to: string): Promise<(Pick<LogRow, 'day' | 'kind' | 'rating' | 'noor' | 'at'> & { undo: string | null })[]> {
  return db.getAllAsync('SELECT day, kind, rating, noor, at, undo FROM review_log WHERE day >= ? AND day <= ? ORDER BY at, id', from, to);
}

export async function addLog(db: SQLiteDatabase, row: LogRow): Promise<void> {
  await db.runAsync(ADD_LOG, row.day, row.kind, row.title, row.rating, row.noor, row.at, null, null);
}

/** Days from `from` on whose saved plan asked nothing (an empty task list): attendance passes over them (E20). */
export async function loadEmptyPlanDays(db: SQLiteDatabase, from: string): Promise<string[]> {
  const rows = await db.getAllAsync<{ day: string }>("SELECT day FROM daily_plan WHERE day >= ? AND json = '[]'", from);
  return rows.map((r) => r.day);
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
    'DELETE FROM ayah_progress; DELETE FROM review_log; DELETE FROM daily_plan; DELETE FROM settings; DELETE FROM progress_edits; DELETE FROM sqlite_sequence;',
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
  const [progress, log, plans, settings, edits] = await Promise.all([
    db.getAllAsync<ProgressRow>(
      'SELECT ayah_id, state, strength, last_reviewed_at, memorized_at, updated_at FROM ayah_progress ORDER BY ayah_id',
    ),
    db.getAllAsync<LogRow & { seq: number | null; undo: string | null }>('SELECT day, kind, title, rating, noor, at, seq, undo FROM review_log ORDER BY at, id'),
    db.getAllAsync<{ day: string; json: string }>('SELECT day, json FROM daily_plan ORDER BY day'),
    db.getAllAsync<{ key: string; value: string }>('SELECT key, value FROM settings ORDER BY key'),
    db.getAllAsync<{ seq: number; at: number; data: string }>('SELECT seq, at, data FROM progress_edits ORDER BY seq'),
  ]);
  // Rows saved before entries kept anything carry neither field.
  const kept = log.map(({ seq, undo, ...row }) => (seq == null ? row : { ...row, seq, undo }));
  return { progress, log: kept, plans, settings, edits };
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
    // Ids start again from 1, so a restored log is numbered as the one it came from.
    await txn.runAsync("DELETE FROM sqlite_sequence WHERE name = 'review_log'");
    await txn.runAsync('DELETE FROM daily_plan');
    await txn.runAsync('DELETE FROM progress_edits');
    const keys = await txn.getAllAsync<{ key: string }>('SELECT key FROM settings');
    for (const { key } of keys) {
      if (!local(key)) await txn.runAsync('DELETE FROM settings WHERE key = ?', key);
    }
    await upsertProgress(txn, dump.progress);
    for (let i = 0; i < dump.log.length; i += CHUNK) {
      const chunk = dump.log.slice(i, i + CHUNK);
      const params: (string | number | null)[] = [];
      for (const r of chunk) params.push(r.day, r.kind, r.title, r.rating, r.noor, r.at, r.seq ?? null, r.undo ?? null);
      await txn.runAsync(
        `INSERT INTO review_log (day, kind, title, rating, noor, at, seq, undo) VALUES ${chunk.map(() => '(?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
        params,
      );
    }
    for (const edit of dump.edits ?? []) await txn.runAsync(ADD_EDIT, edit.seq, edit.at, edit.data);
    for (const plan of dump.plans) await txn.runAsync(SAVE_PLAN, plan.day, plan.json);
    for (const setting of dump.settings) {
      if (!local(setting.key)) await txn.runAsync(SET_SETTING, setting.key, setting.value);
    }
  });
}
