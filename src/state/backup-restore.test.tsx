/**
 * Restoring backups of every format the app has written (lib/backup `BACKUP_VERSION` 1, 2 and 3) and databases of every
 * `user_version` (lib/db `migrate`), through the store's real path (`restoreFrom` → `importAll` → the launch's reads).
 *
 * The fixtures are made the way the formats were made: one reciter's real history (seven days recited, a freeze
 * earned, a khatm with reading, a goal, by heart, an edit of what is memorized, the schedule) exported by the store,
 * then written as each version wrote it: version 3 with the log in columns (`wireOf`), version 2 with the log as rows
 * keeping `seq` and `undo` and the edits, version 1 with six-field log rows and no edits (before lib/rewind). Each goes
 * through JSON and `readBackup`, as from the server. In memory and on the server only; never the hosted project.
 */
import { hashOf, readBackup, snapshotOf, wireOf, type Backup, BACKUP_VERSION, type LogEntry, NO_LOSSES, PLAN_DAYS } from '@/lib/backup';
import { awardsFor } from '@/lib/game';
import type { KnownPart } from '@/lib/parts';
import { DEFAULT_SETTINGS, type PlanSettings } from '@/lib/plan';
import { SCHEDULE_KEY, daysOn } from '@/lib/schedule';
import { surahRange } from '@/data/quran';
import { AyahState, dayKey, shiftDay } from '@/lib/strength';
import { openRaw } from '@/lib/testing-db';
import { weekReport } from '@/lib/week-report';
import type { Store } from '@/state/store';
import { closeStore, type Harness, mountStore } from '@/state/testing-store';

const at = (day: number, hour = 12) => new Date(2026, 10, 16 + day, hour).getTime();
const NO_AUTO_HEART = JSON.stringify({ items: [], settledSince: {}, declined: {}, auto: Object.fromEntries(Array.from({ length: 114 }, (_, i) => [i + 1, '2000-01-01'])) });
const GOAL: Partial<PlanSettings> = { goal: 'parts', goalJuz: [29, 30] };
const JUZ_30: KnownPart[] = [{ juz: [30], confidence: 'solid', reviewedAt: at(-3) }];
/** When every restore happens: the day after the fixture's last recitation. */
const NOW = at(7, 15);
/** The fixture's week, Monday 16 to Sunday 22 November: every recitation in it. */
const WEEK = '2026-11-22';

let h: Harness;
let opened: Harness[] = [];
afterEach(async () => {
  for (const each of opened) await closeStore(each);
  opened = [];
});

async function setUp(time: number, settings: Partial<PlanSettings> = {}, parts = JUZ_30, raw?: Harness['raw']): Promise<Harness> {
  h = await mountStore(time, raw);
  opened.push(h);
  h.corrupt('by_heart', NO_AUTO_HEART);
  await h.restart();
  await h.act((s) => s.finishOnboarding({ ...DEFAULT_SETTINGS, ...GOAL, ...settings }, parts));
  return h;
}

const tables = (x: Harness) => ({
  progress: x.rows('SELECT * FROM ayah_progress ORDER BY ayah_id'),
  log: x.rows('SELECT day, kind, title, rating, noor, at, seq, undo FROM review_log ORDER BY id'),
  plans: x.rows('SELECT * FROM daily_plan ORDER BY day'),
  settings: x.rows('SELECT * FROM settings ORDER BY key'),
  edits: x.rows('SELECT * FROM progress_edits ORDER BY seq'),
});
/** What a restore writes back: every table, with only the newest `PLAN_DAYS` day plans (older ones never travel). */
const expected = (f: { tables: ReturnType<typeof tables> }) => ({ ...f.tables, plans: f.tables.plans.slice(-PLAN_DAYS) });
const logCount = (x: Harness) => x.rows<{ n: number }>('SELECT COUNT(*) AS n FROM review_log')[0].n;

/** What restoring must give back: the reciter's history and every figure derived from it. */
const facts = (store: Store) => ({
  log: store.log.map(({ day, kind, title, rating, noor, at: time }) => ({ day, kind, title, rating, noor, at: time })),
  noor: store.noor,
  level: store.level,
  streak: store.streak,
  bestStreak: store.bestStreak,
  freezes: store.freezes,
  frozenDays: [...store.frozenDays].sort(),
  khatm: store.khatm,
  goals: store.goals,
  byHeart: store.byHeart,
  settings: store.settings,
  state: Array.from(store.snapshot.state),
  strength: Array.from(store.snapshot.strength),
  awards: awardsFor(store.snapshot, store.log, store.now, store.settings.days, store.frozenDays),
});

async function weekOf(x: Harness, day: string) {
  const rows = await x.act((s) => s.weekEntries(shiftDay(day, -7), day));
  return weekReport({ rows, day, today: day, activeDays: x.store.settings.days, frozenDays: x.store.frozenDays, pausedDays: x.store.pausedDays, began: shiftDay(day, -30), memorizedNow: () => true });
}

type Fixture = { backup: Backup; facts: ReturnType<typeof facts>; week: Awaited<ReturnType<typeof weekOf>>; tables: ReturnType<typeof tables> };
let made: Fixture | null = null;
let relaunchGoals: { live: unknown; relaunched: unknown } | null = null;

/** One reciter's history, made once and exported by the store. */
async function fixture(): Promise<Fixture> {
  if (made) return made;
  await setUp(at(0));
  await h.act((s) => s.startReading({ by: 'amount', unit: 'juz', count: 1 }));
  for (let d = 0; d < 7; d++) {
    if (Date.now() < at(d)) await h.advanceTo(at(d));
    expect(await h.act((s) => s.completeTask('old', 'solid', 0, 240))).not.toBeNull();
    if (d === 1) expect(await h.act((s) => s.completeTask('new', 'solid', 0, 600))).not.toBeNull();
    if (d === 2) await h.act((s) => s.logReading(7, 0, 60));
  }
  await h.act((s) => s.markByHeart({ unit: 'surah', n: 114 }));
  await h.act((s) => s.addGoal({ unit: 'surah', n: 67 }, shiftDay(dayKey(Date.now()), 40)));
  await h.act((s) => s.markRanges([surahRange(78)], AyahState.Memorizing));
  await h.advanceTo(NOW);
  expect(h.store.freezes).toBe(1);
  expect(h.json(SCHEDULE_KEY)).not.toBeNull();
  const dump = await h.act((s) => s.exportData());
  expect(dump.log.some((r) => r.kind === 'read')).toBe(true);
  expect(dump.edits?.length).toBe(1);
  const live = facts(h.store);
  await h.restart();
  relaunchGoals = { live: live.goals, relaunched: h.store.goals };
  made = { backup: snapshotOf(dump, { at: NOW, device: 'fixture' }), facts: facts(h.store), week: await weekOf(h, WEEK), tables: tables(h) };
  await closeStore(h);
  opened = opened.filter((x) => x !== h);
  return made;
}

/** The fixture as version `v` wrote it, through JSON. */
function asVersion(b: Backup, v: 1 | 2 | 3, drop: string[] = []): unknown {
  const settings = b.settings.filter(([k]) => !drop.includes(k));
  if (v === 3) return JSON.parse(JSON.stringify(wireOf({ ...b, settings })));
  if (v === 2) return JSON.parse(JSON.stringify({ ...b, v: 2, settings }));
  const { edits: _edits, ...rest } = b;
  return JSON.parse(JSON.stringify({ ...rest, v: 1, settings, log: b.log.map((e) => e.slice(0, 6)) }));
}

function read(doc: unknown): Backup {
  const r = readBackup(doc);
  if (!r.ok) throw new Error(r.reason);
  expect(r.dropped).toBe(0);
  return r.backup;
}

/** Another phone, set up differently, with a recitation of its own, at the restore's time. */
async function otherPhone(): Promise<Harness> {
  await setUp(at(6), { minutes: 10, goalJuz: [1, 2] }, [{ juz: [1], confidence: 'shaky', reviewedAt: at(-9) }]);
  await h.act((s) => s.completeTask(s.plan[0].id, 'solid'));
  await h.advanceTo(NOW);
  return h;
}

describe('every backup version restores through the store', () => {
  test(`the current version is ${BACKUP_VERSION}`, () => expect(BACKUP_VERSION).toBe(3));

  test('a plain relaunch (no backup involved) gives the same goal estimate as the live store', async () => {
    await fixture();
    const landing = (goals: unknown) => (goals as { landsOn?: string }[]).map((g) => g.landsOn);
    expect(landing(relaunchGoals!.live)).toHaveLength(1);
    expect(landing(relaunchGoals!.relaunched)).toEqual(landing(relaunchGoals!.live));
    expect(relaunchGoals!.relaunched).toEqual(relaunchGoals!.live);
  });

  test.each([3, 2] as const)('version %i: everything back, in memory and in SQLite; no new rows, awards or counts', async (v) => {
    const f = await fixture();
    await otherPhone();
    await h.act((s) => s.restoreFrom(read(asVersion(f.backup, v))));
    expect(h.store.failure).toBeNull();
    expect(facts(h.store)).toEqual(f.facts);
    expect(logCount(h)).toBe(f.backup.log.length);
    expect(await weekOf(h, WEEK)).toEqual(f.week);
    // Restored exactly: every row of every table, seq and undo included (the log's ids aside).
    expect(tables(h)).toEqual(expected(f));
    // A relaunch reads the same, and still writes no log row.
    await h.restart();
    expect(facts(h.store)).toEqual(f.facts);
    expect(logCount(h)).toBe(f.backup.log.length);
  });

  test('version 1 (log rows without seq or undo, no edits): the history and every figure; the week counts what it can', async () => {
    const f = await fixture();
    await otherPhone();
    await h.act((s) => s.restoreFrom(read(asVersion(f.backup, 1))));
    expect(facts(h.store)).toEqual(f.facts);
    expect(logCount(h)).toBe(f.backup.log.length);
    expect(h.rows('SELECT * FROM progress_edits')).toEqual([]);
    expect(h.rows<{ n: number }>('SELECT COUNT(*) AS n FROM review_log WHERE seq IS NOT NULL OR undo IS NOT NULL')[0].n).toBe(0);
    const week = await weekOf(h, WEEK);
    // Days, sessions and noor come from the rows; what each covered was kept only in the undo (version 2 on).
    expect({ days: week.days, sessions: week.sessions }).toEqual({ days: f.week.days, sessions: f.week.sessions });
    // FINDING (expected by format): sections and ayahs reviewed are not recoverable from a version 1 log.
    // The week says it does not know (null), never zero.
    // (39 since old review reads whole surahs, plan.ts walkWhole: one more section that week.)
    expect({ v1: week.sections, v3: f.week.sections }).toEqual({ v1: null, v3: 39 });
    expect(f.week.sessions).toBeGreaterThan(0);
    // Rows without undo are deleted as older rows are: the history stays as it is.
    const first = h.store.log[0];
    expect(first.id).toBeDefined();
  });

  test('without schedule_history: kept from the restore day on, earlier days unknown (never made up)', async () => {
    const f = await fixture();
    await otherPhone();
    await h.act((s) => s.restoreFrom(read(asVersion(f.backup, 3, [SCHEDULE_KEY]))));
    const today = dayKey(NOW);
    expect(daysOn(h.store.schedule, today)).toEqual(h.store.settings.days);
    expect(daysOn(h.store.schedule, shiftDay(today, -1))).toBeNull();
    expect(h.json(SCHEDULE_KEY)).toEqual([{ from: today, days: h.store.settings.days }]);
    expect(logCount(h)).toBe(f.backup.log.length);
    expect(facts(h.store).streak).toBe(f.facts.streak);
  });

  test('with schedule_history: restored as it was', async () => {
    const f = await fixture();
    await otherPhone();
    await h.act((s) => s.restoreFrom(read(asVersion(f.backup, 3))));
    expect(h.setting(SCHEDULE_KEY)).toBe(f.backup.settings.find(([k]) => k === SCHEDULE_KEY)![1]);
  });

  test('restoring twice is the same as once', async () => {
    const f = await fixture();
    await otherPhone();
    const backup = read(asVersion(f.backup, 3));
    await h.act((s) => s.restoreFrom(backup));
    const once = { tables: tables(h), facts: facts(h.store), dump: await h.act((s) => s.exportData()) };
    await h.act((s) => s.restoreFrom(backup));
    expect({ tables: tables(h), facts: facts(h.store), dump: await h.act((s) => s.exportData()) }).toEqual(once);
    expect(once.tables).toEqual(expected(f));
  });
});

describe('an older database (user_version 1) on the phone', () => {
  test('migrated at launch, nothing lost; its export restores to the same', async () => {
    const f = await fixture();
    const raw = openRaw();
    raw.exec(`
      CREATE TABLE ayah_progress (ayah_id INTEGER PRIMARY KEY NOT NULL, state INTEGER NOT NULL, strength REAL NOT NULL DEFAULT 0, last_reviewed_at INTEGER NOT NULL DEFAULT 0, memorized_at INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL);
      CREATE TABLE review_log (id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, rating TEXT NOT NULL, noor INTEGER NOT NULL, at INTEGER NOT NULL);
      CREATE INDEX review_log_day ON review_log (day);
      CREATE TABLE daily_plan (day TEXT PRIMARY KEY NOT NULL, json TEXT NOT NULL);
      CREATE TABLE settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
      PRAGMA user_version = 1;
    `);
    const v1 = read(asVersion(f.backup, 1));
    for (const [start, end, state, strength, r, m, u] of v1.progress) {
      for (let id = start; id <= end; id++) raw.prepare('INSERT INTO ayah_progress VALUES (?, ?, ?, ?, ?, ?)').run(id, state, strength, r, m, u);
    }
    for (const [day, kind, title, rating, noor, time] of v1.log as LogEntry[]) raw.prepare('INSERT INTO review_log (day, kind, title, rating, noor, at) VALUES (?, ?, ?, ?, ?, ?)').run(day, kind, title, rating, noor, time);
    for (const [day, json] of v1.plans) raw.prepare('INSERT INTO daily_plan VALUES (?, ?)').run(day, json);
    for (const [k, value] of v1.settings) raw.prepare('INSERT INTO settings VALUES (?, ?)').run(k, value);

    h = await mountStore(NOW, raw);
    opened.push(h);
    expect(h.rows('PRAGMA user_version')).toEqual([{ user_version: 2 }]);
    expect(h.store.failure).toBeNull();
    expect(facts(h.store)).toEqual(f.facts);
    expect(logCount(h)).toBe(f.backup.log.length);
    // Recites after the migration: the new row is the first with a seq.
    const pending = h.store.plan.find((t) => !t.done);
    if (pending) {
      await h.act((s) => s.completeTask(pending.id, 'solid'));
      expect(h.rows<{ seq: number | null }>('SELECT seq FROM review_log ORDER BY id').map((r) => r.seq)).toEqual([...v1.log.map(() => null), 1]);
    }
    const dump = await h.act((s) => s.exportData());
    await h.act((s) => s.startOver());
    await h.act((s) => s.restoreFrom(read(JSON.parse(JSON.stringify(wireOf(snapshotOf(dump, { at: NOW, device: 'x' })))))));
    expect(await h.act((s) => s.exportData())).toEqual(dump);
  });
});

/** A damaged read: what it can give, or a failure. */
function partialOf(doc: unknown) {
  const r = readBackup(doc);
  if (r.ok || r.reason !== 'damaged') throw new Error('expected damaged');
  return r;
}

describe('a backup that cannot be taken whole', () => {
  test.each([
    ['not JSON', '{"app":"hudhud",'],
    ['another app', { app: 'other', v: 1, progress: [], log: [], plans: [], settings: [] }],
    ['no version', { app: 'hudhud', progress: [] }],
    ['version 0', { app: 'hudhud', v: 0 }],
    ['a fractional version', { app: 'hudhud', v: 2.5 }],
    ['an array', []],
    ['null', null],
  ])('%s: unreadable, and nothing on the phone changes', async (_name, doc) => {
    await otherPhone();
    const before = { tables: tables(h), store: h.store };
    expect(readBackup(doc)).toEqual({ ok: false, reason: 'unreadable' });
    expect(tables(h)).toEqual(before.tables);
    expect(h.store).toBe(before.store);
  });

  test('a newer version is refused whole', async () => {
    const f = await fixture();
    const doc = asVersion(f.backup, 3) as Record<string, unknown>;
    expect(readBackup({ ...doc, v: BACKUP_VERSION + 1 })).toEqual({ ok: false, reason: 'newer' });
    expect(readBackup(JSON.stringify({ ...doc, v: 99 }))).toEqual({ ok: false, reason: 'newer' });
  });

  test('a partly damaged backup is never taken whole: damaged entries are counted and reading it touches nothing local', async () => {
    const f = await fixture();
    const doc = asVersion(f.backup, 2) as { progress: unknown[]; log: unknown[]; settings: unknown[] };
    const damaged = { ...doc, progress: [...doc.progress.slice(1), ['x']], log: [...doc.log.slice(0, -1), [1, 2]], settings: [...doc.settings, ['k']] };
    expect(readBackup(damaged)).toMatchObject({ ok: false, reason: 'damaged', dropped: 3 });
    // The phone keeps everything it had: nothing reached the store.
    const phone = await otherPhone();
    const before = tables(phone);
    expect(readBackup(JSON.stringify(damaged)).ok).toBe(false);
    expect(tables(phone)).toEqual(before);
  });

  test('phone-only settings keys in a backup are skipped, not counted, and the backup restores', async () => {
    const f = await fixture();
    const doc = asVersion(f.backup, 2) as { settings: unknown[] };
    const r = readBackup({ ...doc, settings: [...doc.settings, ['appearance', 'dark'], ['assigned', '[]'], ['backup_x', '1']] });
    if (!r.ok) throw new Error(r.reason);
    expect(r.dropped).toBe(0);
    const keys = r.backup.settings.map(([k]) => k);
    for (const local of ['appearance', 'assigned', 'backup_x']) expect(keys).not.toContain(local);
    await otherPhone();
    await h.act((s) => s.restoreFrom(r.backup));
    expect(logCount(h)).toBe(f.backup.log.length);
  });

  test('a damaged log in columns refuses the backup, counted once', async () => {
    const f = await fixture();
    const doc = asVersion(f.backup, 3) as { log: unknown[] };
    const cols = [...doc.log];
    cols[3] = (cols[3] as number[]).slice(1); // the kinds column one short
    const r = partialOf({ ...doc, log: cols });
    expect(r.dropped).toBe(1);
    expect(r.losses).toMatchObject({ history: true });
    // Progress and settings are still there to restore, without the history.
    expect(r.partial!.log).toEqual([]);
    expect(r.partial!.progress).toEqual(f.backup.progress);
  });
});

describe('conflicting ids', () => {
  test('two edits with one seq, two settings or plans with one key, overlapping progress runs: refused whole, each conflict counted', async () => {
    const f = await fixture();
    const doc = asVersion(f.backup, 2) as Backup;
    const edit = doc.edits![0];
    const run = doc.progress[0];
    const r = readBackup({
      ...doc,
      edits: [edit, [edit[0], edit[1] + 1, '{}']],
      settings: [...doc.settings, [doc.settings[0][0], 'other']],
      plans: [...doc.plans, [doc.plans[0][0], '[]']],
      progress: [...doc.progress, [run[0], run[0], 0, 0, 0, 0, 0]],
    });
    expect(r).toMatchObject({ ok: false, reason: 'damaged', dropped: 4 });
    if (r.ok || r.reason !== 'damaged') return;
    // No copy of anything claimed twice is trusted: both edits, both settings, both plans, the ayah from either run.
    expect(r.losses).toMatchObject({ ayahs: 1, edits: 2, settings: 2 });
    expect(r.partial!.settings.map(([k]) => k)).not.toContain(doc.settings[0][0]);
    expect(r.partial!.edits).toEqual([]);
    // The ayah claimed twice is in no run; the rest of the progress is.
    expect(r.partial!.progress.some(([a, b]) => a <= run[0] && run[0] <= b)).toBe(false);
    expect(r.partial!.progress.reduce((n, [a, b]) => n + b - a + 1, 0)).toBe(doc.progress.reduce((n, [a, b]) => n + b - a + 1, 0) - 1);
  });

  test('a duplicate edit seq that reaches the database (past readBackup) fails the restore whole', async () => {
    const f = await fixture();
    await otherPhone();
    const before = { tables: tables(h), store: h.store };
    const b = read(asVersion(f.backup, 2));
    const bad: Backup = { ...b, edits: [...b.edits!, [b.edits![0][0], 1, '{}']] };
    await expect(h.act((s) => s.restoreFrom(bad))).rejects.toThrow();
    expect(tables(h)).toEqual(before.tables);
    expect(h.store).toBe(before.store);
  });

  test("a log row's seq equal to an edit's: restored; the next recitation is numbered after both", async () => {
    const f = await fixture();
    const b = read(asVersion(f.backup, 2));
    const editSeq = b.edits![0][0];
    const log = b.log.map((e, i) => (i === b.log.length - 1 && e.length === 8 ? ([...e.slice(0, 6), editSeq, e[7]] as LogEntry) : e));
    await otherPhone();
    await h.act((s) => s.restoreFrom({ ...b, log }));
    expect(h.store.failure).toBeNull();
    const max = h.rows<{ n: number }>('SELECT max(n) AS n FROM (SELECT max(seq) AS n FROM review_log UNION ALL SELECT max(seq) AS n FROM progress_edits)')[0].n;
    const id = h.store.plan.find((t) => !t.done)?.id ?? (await h.act((s) => s.doMore('review')));
    expect(await h.act((s) => s.completeTask(id!, 'solid'))).not.toBeNull();
    expect(h.rows<{ seq: number }>('SELECT seq FROM review_log ORDER BY id DESC LIMIT 1')[0].seq).toBe(max + 1);
  });
});

describe('restoring what a damaged backup can give, through the store', () => {
  /** The fixture as version 3 wrote it, with one recitation in the middle of the log unreadable and one setting damaged. */
  async function damaged() {
    const f = await fixture();
    const backup = read(asVersion(f.backup, 2));
    // A recitation with entries before and after it.
    const middle = backup.log.findIndex((e, i) => i > 2 && e.length === 8 && e[1] !== 'read');
    const lost = backup.log[middle];
    const doc = asVersion(f.backup, 2) as { log: unknown[][]; settings: unknown[] };
    doc.log[middle] = [lost[0], lost[1], lost[2], lost[3], 'forty', lost[5], lost[6], lost[7]];
    doc.settings.push(['k', 1]);
    return { f, backup, middle, lostSeq: lost[6] as number, r: partialOf(JSON.parse(JSON.stringify(wireOf({ ...backup, log: doc.log as LogEntry[], settings: doc.settings as [string, string][] })))) };
  }

  test('the rest restores; the history is one session short; entries before the lost one delete as older entries, after it exactly', async () => {
    const { f, lostSeq, r } = await damaged();
    expect(r.losses).toMatchObject({ ...NO_LOSSES, sessions: 1, settings: 1, unlinked: expect.any(Number) });
    expect(r.losses.unlinked).toBeGreaterThan(0);
    await otherPhone();
    await h.act((s) => s.restoreFrom(r.partial!));
    expect(h.store.failure).toBeNull();
    expect(logCount(h)).toBe(f.backup.log.length - 1);
    // Progress is exactly the backup's: nothing of it was lost.
    expect(Array.from(h.store.snapshot.state)).toEqual(f.facts.state);
    expect(Array.from(h.store.snapshot.strength)).toEqual(f.facts.strength);
    // An entry before the lost one: deleting it promises only what it does (progress stays).
    const rows = h.rows<{ id: number; seq: number | null; kind: string }>('SELECT id, seq, kind FROM review_log ORDER BY id');
    const before = rows.find((x) => x.seq !== null && x.seq < lostSeq && x.kind !== 'read')!;
    expect(await h.act((s) => s.deletionOf(before.id))).toBe('older');
    // One after it still deletes exactly.
    const after = rows.filter((x) => x.seq !== null && x.seq > lostSeq && x.kind !== 'read').pop();
    expect(after).toBeDefined();
    expect(await h.act((s) => s.deletionOf(after!.id))).toBe('exact');
    const progress = h.rows('SELECT * FROM ayah_progress ORDER BY ayah_id');
    expect(await h.act((s) => s.deleteEntry(before.id))).toBe('older');
    expect(h.rows('SELECT * FROM ayah_progress ORDER BY ayah_id')).toEqual(progress);
  });

  test('restoring the same partial backup twice is the same as once', async () => {
    const { r } = await damaged();
    await otherPhone();
    await h.act((s) => s.restoreFrom(r.partial!));
    const once = { tables: tables(h), facts: facts(h.store) };
    await h.act((s) => s.restoreFrom(r.partial!));
    expect({ tables: tables(h), facts: facts(h.store) }).toEqual(once);
  });

  test('a partial restore interrupted part way leaves the phone exactly as it was', async () => {
    const { r } = await damaged();
    await otherPhone();
    const before = { tables: tables(h), store: h.store };
    h.failNext(/INSERT INTO review_log/, 0);
    await expect(h.act((s) => s.restoreFrom(r.partial!))).rejects.toThrow('forced failure');
    expect(tables(h)).toEqual(before.tables);
    expect(h.store).toBe(before.store);
  });

  test.each([1, 2] as const)('version %i: a damaged entry leaves the rest restorable', async (v) => {
    const f = await fixture();
    const doc = asVersion(f.backup, v) as { progress: unknown[] };
    const r = partialOf({ ...doc, progress: [...doc.progress, 'run'] });
    expect(r.losses).toMatchObject({ runs: 1, plans: f.backup.plans.length });
    await otherPhone();
    await h.act((s) => s.restoreFrom(r.partial!));
    expect(h.store.failure).toBeNull();
    expect(logCount(h)).toBe(f.backup.log.length);
    // Today's plan, set aside with the lost progress, is made again.
    expect(h.store.plan.length).toBeGreaterThan(0);
  });
});

describe('a restore interrupted part way', () => {
  test.each([
    ['the first progress chunk', /INSERT INTO ayah_progress/, 0],
    ['the log', /INSERT INTO review_log/, 0],
    ['an edit', /INSERT INTO progress_edits/, 0],
    ['a plan', /INSERT INTO daily_plan/, 1],
    ['the tenth setting', /INSERT INTO settings/, 9],
  ] as const)('failing at %s leaves every table and the store as they were', async (_name, match, skip) => {
    const f = await fixture();
    await otherPhone();
    const before = { tables: tables(h), store: h.store };
    h.failNext(match, skip);
    await expect(h.act((s) => s.restoreFrom(read(asVersion(f.backup, 2))))).rejects.toThrow('forced failure');
    expect(tables(h)).toEqual(before.tables);
    expect(h.store).toBe(before.store);
    expect(h.store.failure).toBeNull();
    // And a second try, with nothing failing, restores it all.
    await h.act((s) => s.restoreFrom(read(asVersion(f.backup, 2))));
    expect(tables(h)).toEqual(expected(f));
  });
});

/**
 * E36: today's completed work after a restore that day, whether or not the backup carries today's plan. A day with no
 * readable saved plan and entries recited that day is recovered from the log's undo records (store `planNow`, lib/rewind
 * `workedOn` / `recoveryOf`, plan `tasksFromLog`): the backup's format is unchanged.
 */
describe("today's completed work after a same-day restore (E36)", () => {
  type Shown = { id: string; kind: string; done: boolean; ranges: { start: number; end: number }[]; rating?: string; extra?: boolean };
  const brief = (plan: readonly Shown[]) => plan.filter((t) => t.done).map((t) => ({ id: t.id, kind: t.kind, ranges: t.ranges, rating: t.rating, extra: t.extra ?? false }));
  const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start <= b.end && b.start <= a.end;
  const logOf = (x: Harness) => x.rows('SELECT day, kind, title, rating, noor, at, seq, undo FROM review_log ORDER BY id');

  /** A day with a planned task, a Do more extra and a logged session recited; its backup with today's plan as `plan` says. */
  async function workedDay(plan: 'kept' | 'absent' | 'damaged') {
    await setUp(at(0, 8), { minutes: 20 }, [{ juz: [28, 29, 30], confidence: 'solid', reviewedAt: at(-20) }]);
    await h.act((s) => s.completeTask(s.plan.find((t) => !t.done)!.id, 'solid'));
    const extra = await h.act((s) => s.doMore('review'));
    if (extra) await h.act((s) => s.completeTask(extra, 'shaky'));
    await h.act((s) => s.logSession({ kind: 'review', ranges: [surahRange(78)], rating: 'solid' }));
    const done = brief(h.store.plan);
    const log = logOf(h);
    const today = dayKey(Date.now());
    const backup = snapshotOf(await h.act((s) => s.exportData()), { at: Date.now(), device: 'e36' });
    const plans: [string, string][] =
      plan === 'kept' ? backup.plans : plan === 'absent' ? backup.plans.filter(([d]) => d !== today) : backup.plans.map(([d, j]) => [d, d === today ? '{not json' : j]);
    return { done, log, today, backup: { ...backup, plans } };
  }
  const wire = (b: Backup) => read(JSON.parse(JSON.stringify(wireOf(b))));

  test.each(['kept', 'absent', 'damaged'] as const)("today's plan %s in the backup: every done task back with its id, kind, rating and ranges; nothing recited offered again", async (plan) => {
    const w = await workedDay(plan);
    expect(w.done.length).toBeGreaterThanOrEqual(3);
    expect(w.done.filter((t) => t.extra).length).toBeGreaterThanOrEqual(1);
    // Restored on another phone the same day.
    await setUp(at(0, 9), { minutes: 10 }, [{ juz: [1], confidence: 'shaky', reviewedAt: at(-9) }]);
    await h.act((s) => s.restoreFrom(wire(w.backup)));
    expect(brief(h.store.plan)).toEqual(w.done);
    const covered = w.done.flatMap((t) => t.ranges);
    for (const task of h.store.plan.filter((t) => !t.done)) {
      expect(w.done.map((t) => t.id)).not.toContain(task.id);
      for (const r of task.ranges) for (const c of covered) expect(overlaps(r, c)).toBe(false);
    }
    // The log comes back exactly, recorded times included; the recovered plan is saved and a relaunch reads it.
    expect(logOf(h)).toEqual(w.log);
    expect(h.savedPlan(w.today)).toEqual(JSON.parse(JSON.stringify(h.store.plan)));
    const saved = JSON.stringify(h.store.plan);
    await h.restart();
    expect(JSON.stringify(h.store.plan)).toBe(saved);
  });

  test('repeated round trips: the backup taken after a recovered restore restores to the same; its hash does not depend on when it was taken', async () => {
    const w = await workedDay('absent');
    await setUp(at(0, 9));
    await h.act((s) => s.restoreFrom(wire(w.backup)));
    const once = { tables: tables(h), plan: JSON.stringify(h.store.plan) };
    const again = snapshotOf(await h.act((s) => s.exportData()), { at: Date.now(), device: 'e36' });
    expect(hashOf(snapshotOf(await h.act((s) => s.exportData()), { at: Date.now() + 86_400_000, device: 'other' }))).toBe(hashOf(again));
    await h.act((s) => s.restoreFrom(wire(again)));
    expect({ tables: tables(h), plan: JSON.stringify(h.store.plan) }).toEqual(once);
    expect(snapshotOf(await h.act((s) => s.exportData()), { at: Date.now(), device: 'e36' })).toEqual(again);
  });

  test('a restore on a later day leaves the earlier day alone: nothing on the new day is marked done', async () => {
    const w = await workedDay('absent');
    await setUp(at(1, 9));
    await h.act((s) => s.restoreFrom(wire(w.backup)));
    expect(h.store.plan.filter((t) => t.done)).toEqual([]);
  });

  test('an older backup (version 1: log rows without seq or undo) still recovers the done kinds, without ranges', async () => {
    const w = await workedDay('absent');

    await setUp(at(0, 9));
    await h.act((s) => s.restoreFrom(read(asVersion(w.backup, 1))));
    expect(brief(h.store.plan).map((t) => t.kind).sort()).toEqual(w.done.map((t) => t.kind).sort());
  });
});
