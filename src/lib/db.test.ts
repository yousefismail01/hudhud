import {
  addLog,
  getSetting,
  loadLog,
  loadPlan,
  loadProgress,
  type LogRow,
  migrate,
  type ProgressRow,
  saveOnboarding,
  savePlan,
  saveProgress,
  saveRecitation,
  setSetting,
} from '@/lib/db';
import { FREEZES_KEY, readFreezes, settleFreezes, settleRecitation } from '@/lib/freeze';
import { createTestDb, openRaw } from '@/lib/testing-db';

const row = (id: number, strength = 0.9): ProgressRow => ({
  ayah_id: id,
  state: 2,
  strength,
  last_reviewed_at: 1000,
  memorized_at: 500,
  updated_at: 1000,
});
const entry: LogRow = { day: '2026-11-16', kind: 'old', title: 'Juz 30', rating: 'solid', noor: 40, at: 2000 };
const write = {
  rows: [row(1), row(2), row(3)],
  entry,
  plans: [{ day: '2026-11-16', json: '[{"id":"old","done":true}]' }],
  settings: [
    { key: 'holds', value: '{"1":2000}' },
    { key: 'plan_settings', value: '{"minutes":30}' },
  ],
};

const userVersion = (raw: ReturnType<typeof openRaw>) => (raw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
const tables = (raw: ReturnType<typeof openRaw>) =>
  (raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((t) => t.name);

/** Everything the four tables hold, for before/after comparison. */
function dump(raw: ReturnType<typeof openRaw>) {
  const all = (sql: string) => raw.prepare(sql).all();
  return {
    progress: all('SELECT * FROM ayah_progress ORDER BY ayah_id'),
    log: all('SELECT * FROM review_log ORDER BY id'),
    plan: all('SELECT * FROM daily_plan ORDER BY day'),
    settings: all('SELECT * FROM settings ORDER BY key'),
  };
}

describe('migrate', () => {
  it('creates the tables and sets user_version 2 on an empty database', async () => {
    const { db, raw } = createTestDb();
    await migrate(db);
    expect(tables(raw)).toEqual(['ayah_progress', 'daily_plan', 'progress_edits', 'review_log', 'settings']);
    expect(userVersion(raw)).toBe(2);
  });

  it('is a no-op the second time', async () => {
    const { db, raw } = createTestDb();
    await migrate(db);
    await saveProgress(db, [row(7)]);
    await setSetting(db, 'k', 'v');
    const before = dump(raw);
    await migrate(db);
    expect(userVersion(raw)).toBe(2);
    expect(tables(raw)).toHaveLength(5);
    expect(dump(raw)).toEqual(before);
  });

  it('takes a version 1 database to version 2, keeping its rows: older entries keep nothing to undo', async () => {
    const { db, raw } = createTestDb();
    raw.exec(`
      CREATE TABLE ayah_progress (ayah_id INTEGER PRIMARY KEY NOT NULL, state INTEGER NOT NULL, strength REAL NOT NULL DEFAULT 0, last_reviewed_at INTEGER NOT NULL DEFAULT 0, memorized_at INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL);
      CREATE TABLE review_log (id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, rating TEXT NOT NULL, noor INTEGER NOT NULL, at INTEGER NOT NULL);
      CREATE INDEX review_log_day ON review_log (day);
      CREATE TABLE daily_plan (day TEXT PRIMARY KEY NOT NULL, json TEXT NOT NULL);
      CREATE TABLE settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
      INSERT INTO review_log (day, kind, title, rating, noor, at) VALUES ('2026-11-16', 'old', 'Juz 30', 'solid', 40, 1000);
      PRAGMA user_version = 1;
    `);
    await migrate(db);
    expect(userVersion(raw)).toBe(2);
    expect(tables(raw)).toContain('progress_edits');
    expect(raw.prepare('SELECT id, kind, seq, undo FROM review_log').all()).toEqual([{ id: 1, kind: 'old', seq: null, undo: null }]);
    expect(await loadLog(db)).toEqual([{ id: 1, day: '2026-11-16', kind: 'old', title: 'Juz 30', rating: 'solid', noor: 40, at: 1000 }]);
  });
});

describe('saveRecitation', () => {
  it('writes progress, the log entry, the plan and the settings', async () => {
    const { db } = createTestDb();
    await migrate(db);
    await saveRecitation(db, write);
    expect((await loadProgress(db)).map((r) => r.ayah_id)).toEqual([1, 2, 3]);
    expect(await loadLog(db)).toEqual([{ id: 1, ...entry }]);
    expect(await loadPlan(db, '2026-11-16')).toBe(write.plans[0].json);
    expect(await getSetting(db, 'holds')).toBe('{"1":2000}');
    expect(await getSetting(db, 'plan_settings')).toBe('{"minutes":30}');
  });

  it('works without settings, and replaces an existing plan for the day', async () => {
    const { db } = createTestDb();
    await migrate(db);
    await savePlan(db, '2026-11-16', '[]');
    await saveRecitation(db, { rows: [row(1)], entry, plans: write.plans });
    expect(await loadPlan(db, '2026-11-16')).toBe(write.plans[0].json);
    expect(await getSetting(db, 'holds')).toBeNull();
  });

  it('updates progress already saved', async () => {
    const { db } = createTestDb();
    await migrate(db);
    await saveProgress(db, [row(1, 0.3)]);
    await saveRecitation(db, { ...write, rows: [row(1, 0.97)] });
    expect((await loadProgress(db))[0].strength).toBeCloseTo(0.97);
  });

  // Statements in order: 1 progress upsert, 2 log, 3 plan, 4 holds, 5 plan_settings.
  for (const [label, nth] of [['first', 1], ['a middle', 3], ['last', 5]] as const) {
    it(`leaves every table unchanged when the ${label} statement fails, and a retry credits once`, async () => {
      const raw = openRaw();
      const { db } = createTestDb(raw);
      await migrate(db);
      // Start from a database that already holds something, so "unchanged" is not just "empty".
      await saveProgress(db, [row(1, 0.3)]);
      await savePlan(db, '2026-11-16', '[{"id":"old","done":false}]');
      await setSetting(db, 'holds', '{}');
      const before = dump(raw);

      // Count only the statements of the recitation itself.
      const failing = createTestDb(raw, (_sql, n) => n === nth);
      await expect(saveRecitation(failing.db, write)).rejects.toThrow('forced failure');
      expect(dump(raw)).toEqual(before);

      await saveRecitation(createTestDb(raw).db, write);
      const after = dump(raw);
      expect(after.log).toHaveLength(1);
      expect(after.plan).toEqual([{ day: '2026-11-16', json: write.plans[0].json }]);
      expect(after.progress).toHaveLength(3);
    });
  }

  it('rolls back when the log row itself violates NOT NULL', async () => {
    const { db, raw } = createTestDb();
    await migrate(db);
    const before = dump(raw);
    const bad = { ...write, entry: { ...entry, title: null as unknown as string } };
    await expect(saveRecitation(db, bad)).rejects.toThrow();
    expect(dump(raw)).toEqual(before);
  });

  it('runs every statement inside the transaction', async () => {
    const { db, raw, statements } = createTestDb();
    await migrate(db);
    await saveRecitation(db, write);
    // Five statements, all through the transaction handle; nothing is left open.
    expect(statements).toHaveLength(5);
    expect(() => raw.exec('BEGIN')).not.toThrow();
    raw.exec('ROLLBACK');
  });

  it('a write on the main handle during a transaction fails, as it does on a device', async () => {
    const { db } = createTestDb();
    await migrate(db);
    await expect(
      db.withExclusiveTransactionAsync(async () => {
        await setSetting(db, 'holds', '{}');
      }),
    ).rejects.toThrow('database is locked');
    expect(await getSetting(db, 'holds')).toBeNull();
  });
});

describe('the other writers still behave as before', () => {
  it('saveOnboarding writes progress, settings and the flag together, and rolls back on failure', async () => {
    const raw = openRaw();
    const { db } = createTestDb(raw);
    await migrate(db);
    const before = dump(raw);
    const failing = createTestDb(raw, (_sql, n) => n === 3);
    await expect(saveOnboarding(failing.db, [row(1)], '{"minutes":30}')).rejects.toThrow();
    expect(dump(raw)).toEqual(before);

    await saveOnboarding(db, [row(1), row(2)], '{"minutes":30}');
    expect(await loadProgress(db)).toHaveLength(2);
    expect(await getSetting(db, 'plan_settings')).toBe('{"minutes":30}');
    expect(await getSetting(db, 'onboarded')).toBe('1');
  });

  it('saveProgress upserts across more than one 400-row chunk, and ignores an empty list', async () => {
    const { db } = createTestDb();
    await migrate(db);
    await saveProgress(db, []);
    await saveProgress(db, Array.from({ length: 564 }, (_, i) => row(5673 + i)));
    await saveProgress(db, [row(5673, 0.1)]);
    const rows = await loadProgress(db);
    expect(rows).toHaveLength(564);
    expect(rows.find((r) => r.ayah_id === 5673)!.strength).toBeCloseTo(0.1);
  });

  it('setSetting replaces, getSetting returns null when absent', async () => {
    const { db } = createTestDb();
    await migrate(db);
    expect(await getSetting(db, 'holds')).toBeNull();
    await setSetting(db, 'holds', '{}');
    await setSetting(db, 'holds', '{"1":2}');
    expect(await getSetting(db, 'holds')).toBe('{"1":2}');
  });

  it('savePlan replaces the day and loadPlan returns null when absent', async () => {
    const { db } = createTestDb();
    await migrate(db);
    expect(await loadPlan(db, 'd')).toBeNull();
    await savePlan(db, 'd', 'a');
    await savePlan(db, 'd', 'b');
    expect(await loadPlan(db, 'd')).toBe('b');
  });

  it('addLog appends rows, loadLog returns them in time order', async () => {
    const { db } = createTestDb();
    await migrate(db);
    await addLog(db, { ...entry, at: 3000, title: 'later' });
    await addLog(db, entry);
    expect((await loadLog(db)).map((r) => r.title)).toEqual(['Juz 30', 'later']);
  });
});

describe('a recitation and the freeze it earns', () => {
  // Six days recited, Tue 1 to Sun 6 Sep 2026; the seventh, on Mon 7 Sep, earns a freeze.
  const days = Array.from({ length: 6 }, (_, i) => `2026-09-0${i + 1}`);
  const seventh: LogRow = { day: '2026-09-07', kind: 'old', title: 'Juz 30', rating: 'solid', noor: 40, at: 7000 };

  async function sixDaysIn(raw: ReturnType<typeof openRaw>) {
    const { db } = createTestDb(raw);
    await migrate(db);
    for (const [i, day] of days.entries()) await addLog(db, { ...seventh, day, at: 1000 + i });
    await setSetting(db, FREEZES_KEY, JSON.stringify({ held: 0, frozen: [], milestones: [], through: '2026-09-06' }));
  }

  /** What the store does: read the saved state and log, settle with the new day, and save it all together. */
  async function recite(db: ReturnType<typeof createTestDb>['db']) {
    const saved = readFreezes(await getSetting(db, FREEZES_KEY));
    const recited = new Set([...(await loadLog(db)).map((r) => r.day), seventh.day]);
    const change = settleRecitation(saved, recited, undefined, seventh.day, seventh.day);
    await saveRecitation(db, {
      rows: [row(1)],
      entry: seventh,
      plans: [{ day: seventh.day, json: '[]' }],
      freezes: change.changed ? change.state : undefined,
    });
    return change;
  }

  it('commits both', async () => {
    const raw = openRaw();
    await sixDaysIn(raw);
    const { db } = createTestDb(raw);
    expect((await recite(db)).earned).toEqual(['2026-09-07']);
    expect(await loadLog(db)).toHaveLength(7);
    expect(readFreezes(await getSetting(db, FREEZES_KEY))).toMatchObject({ held: 1, through: '2026-09-07' });
  });

  for (const which of ['the log entry', 'the freeze state'] as const) {
    it(`commits neither when ${which} fails to write, and a retry earns once`, async () => {
      const raw = openRaw();
      await sixDaysIn(raw);
      const before = dump(raw);
      const failing = createTestDb(raw, (sql, _n, params) =>
        which === 'the log entry' ? sql.startsWith('INSERT INTO review_log') : params[0] === FREEZES_KEY,
      );
      await expect(recite(failing.db)).rejects.toThrow('forced failure');
      expect(dump(raw)).toEqual(before);

      const { db } = createTestDb(raw);
      await recite(db);
      // Settling again for the same day, as the next launch would, changes nothing.
      const reloaded = readFreezes(await getSetting(db, FREEZES_KEY));
      const recited = new Set((await loadLog(db)).map((r) => r.day));
      expect(settleFreezes(reloaded, recited, undefined, seventh.day).changed).toBe(false);
      expect(reloaded.held).toBe(1);
      expect(await loadLog(db)).toHaveLength(7);
    });
  }
});
