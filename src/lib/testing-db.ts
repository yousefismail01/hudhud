/**
 * Test-only: the slice of expo-sqlite's async API that `db.ts` uses, over Node's
 * built-in SQLite engine, so database code runs against real SQL and real transactions.
 * Not imported by app code.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

type Raw = {
  exec(sql: string): void;
  prepare(sql: string): { run(...p: unknown[]): unknown; get(...p: unknown[]): unknown; all(...p: unknown[]): unknown[] };
};

export type TestDb = {
  db: SQLiteDatabase;
  raw: Raw;
  /** Statements run through `runAsync` so far, in order. */
  statements: string[];
};

/** `node:sqlite` is loaded at run time so bundlers and Jest's resolver never see the specifier. */
export function openRaw(): Raw {
  const sqlite = process.getBuiltinModule('node:sqlite') as { DatabaseSync: new (path: string) => Raw };
  return new sqlite.DatabaseSync(':memory:');
}

/**
 * `failOn` is called with the SQL, a 1-based count of `runAsync` calls so far and
 * the statement's parameters; return true to make that statement throw before it runs.
 */
export function createTestDb(
  raw: Raw = openRaw(),
  failOn?: (sql: string, n: number, params: unknown[]) => boolean,
): TestDb {
  const statements: string[] = [];
  // expo-sqlite takes either variadic parameters or one array.
  const params = (p: unknown[]) => (p.length === 1 && Array.isArray(p[0]) ? p[0] : p);
  let open = false;
  // On a device the transaction runs on its own connection: `txn` is a different object from
  // `db`, and a write on `db` while the transaction holds the lock fails. Modelled here so a
  // statement sent to the wrong handle fails the test instead of quietly joining the transaction.
  const handle = (inTransaction: boolean) => ({
    execAsync: async (sql: string) => {
      if (open && !inTransaction) throw new Error('database is locked');
      raw.exec(sql);
    },
    runAsync: async (sql: string, ...p: unknown[]) => {
      if (open && !inTransaction) throw new Error('database is locked');
      statements.push(sql);
      if (failOn?.(sql, statements.length, params(p))) throw new Error('forced failure');
      const done = raw.prepare(sql).run(...params(p)) as { changes?: number | bigint; lastInsertRowid?: number | bigint } | undefined;
      return { changes: Number(done?.changes ?? 0), lastInsertRowId: Number(done?.lastInsertRowid ?? 0) };
    },
    getFirstAsync: async (sql: string, ...p: unknown[]) => raw.prepare(sql).get(...params(p)) ?? null,
    getAllAsync: async (sql: string, ...p: unknown[]) => raw.prepare(sql).all(...params(p)),
  });
  const db = {
    ...handle(false),
    withExclusiveTransactionAsync: async (task: (txn: unknown) => Promise<void>) => {
      raw.exec('BEGIN');
      open = true;
      try {
        await task(handle(true));
        raw.exec('COMMIT');
      } catch (error) {
        raw.exec('ROLLBACK');
        throw error;
      } finally {
        open = false;
      }
    },
  };
  return { db: db as unknown as SQLiteDatabase, raw, statements };
}
