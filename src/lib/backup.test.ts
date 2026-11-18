import { TOTAL_AYAHS } from '@/data/quran';
import {
  agoText,
  BACKUP_VERSION,
  bytesOf,
  dayText,
  decide,
  type Dump,
  dumpOf,
  fingerprint,
  hashOf,
  type Head,
  isLocalKey,
  type Lineage,
  MAX_BACKUP_BYTES,
  NO_FACTS,
  PLAN_DAYS,
  readBackup,
  readFacts,
  snapshotOf,
  type Standing,
  standingOf,
  wireLog,
  wireOf,
} from '@/lib/backup';
import { exportAll, importAll, type LogRow, migrate, type ProgressRow, setSetting } from '@/lib/db';
import { DEFAULT_SETTINGS, type Task } from '@/lib/plan';
import { applyRecitation } from '@/lib/recitation';
import { recitationUndo, type Undo } from '@/lib/rewind';
import { shiftDay } from '@/lib/strength';
import { NOW } from '@/lib/testing';
import { createTestDb } from '@/lib/testing-db';
import { hash as rand, simulate, spread } from '@/lib/testing-sim';

const META = { at: NOW, device: 'phone-aaaa' };

const row = (id: number, over: Partial<ProgressRow> = {}): ProgressRow => ({
  ayah_id: id,
  state: 2,
  strength: 0.9,
  last_reviewed_at: 1000,
  memorized_at: 500,
  updated_at: 1000,
  ...over,
});
const entry = (at: number, over: Partial<LogRow> = {}): LogRow => ({ day: '2026-11-16', kind: 'old', title: 'Al-Mulk', rating: 'solid', noor: 40, at, ...over });

const SMALL: Dump = {
  progress: [row(1), row(2), row(3), row(4, { strength: 0.6 }), row(9), row(10)],
  log: [entry(2000), entry(3000, { kind: 'read', rating: 'read', title: 'Al-Baqara 1–20' })],
  plans: [
    { day: '2026-11-14', json: '[1]' },
    { day: '2026-11-15', json: '[2]' },
    { day: '2026-11-16', json: '[3]' },
  ],
  settings: [
    { key: 'onboarded', value: '1' },
    { key: 'plan_settings', value: '{"minutes":30}' },
    { key: 'appearance', value: 'dark' },
    { key: 'khatm', value: '{"completed":2}' },
  ],
};

/** A fixed pseudo-random dump: `n` picks the shape. */
function randomDump(n: number): Dump {
  const r = (k: number) => rand(n * 1009 + k);
  const progress: ProgressRow[] = [];
  let id = 1 + Math.floor(r(1) * 50);
  let k = 2;
  while (id <= TOTAL_AYAHS && progress.length < 900) {
    const length = 1 + Math.floor(r(k++) * 12);
    const base = row(0, {
      state: (Math.floor(r(k++) * 3) as 0 | 1 | 2),
      strength: r(k++) * 0.999,
      last_reviewed_at: Math.floor(r(k++) * 1e12),
      memorized_at: r(k++) < 0.3 ? 0 : Math.floor(r(k++) * 1e12),
      updated_at: Math.floor(r(k++) * 1e12),
    });
    for (let i = 0; i < length && id <= TOTAL_AYAHS; i++, id++) progress.push({ ...base, ayah_id: id });
    id += Math.floor(r(k++) * 30);
  }
  const log: LogRow[] = [];
  const rows = Math.floor(r(k++) * 60);
  for (let i = 0; i < rows; i++) {
    log.push(entry(1_700_000_000_000 + Math.floor(r(k++) * 20) * 1000, { day: shiftDay('2026-01-01', Math.floor(r(k++) * 300)), title: `Surah “${i}” — ٱلْفَاتِحَة`, noor: Math.floor(r(k++) * 90) }));
  }
  const plans = Array.from({ length: Math.floor(r(k++) * 2.99) }, (_, i) => ({ day: shiftDay('2026-11-15', i), json: JSON.stringify([{ id: 'old', done: r(k++) < 0.5 }]) }));
  const settings = [
    { key: 'onboarded', value: '1' },
    { key: 'plan_settings', value: JSON.stringify({ ...DEFAULT_SETTINGS, minutes: 5 + Math.floor(r(k++) * 55) }) },
    { key: 'holds', value: JSON.stringify({ 1: 5, 114: 9 }) },
    { key: 'freeze_seen', value: '2026-11-01' },
  ];
  return { progress, log, plans, settings };
}

describe('snapshotOf', () => {
  it('joins neighbouring ayahs that are alike into runs, and no others', () => {
    const backup = snapshotOf(SMALL, META);
    expect(backup.progress).toEqual([
      [1, 3, 2, 0.9, 1000, 500, 1000],
      [4, 4, 2, 0.6, 1000, 500, 1000],
      [9, 10, 2, 0.9, 1000, 500, 1000],
    ]);
  });

  it('leaves out what belongs to the phone, and keeps only the newest plans', () => {
    const backup = snapshotOf(SMALL, META);
    expect(backup.settings.map(([key]) => key)).toEqual(['khatm', 'onboarded', 'plan_settings']);
    expect(backup.plans.map(([day]) => day)).toEqual(['2026-11-15', '2026-11-16']);
    expect(backup.plans).toHaveLength(PLAN_DAYS);
  });

  it('gives the same document whatever order the rows came in', () => {
    const shuffled: Dump = {
      progress: [...SMALL.progress].reverse(),
      log: SMALL.log,
      plans: [...SMALL.plans].reverse(),
      settings: [...SMALL.settings].reverse(),
    };
    expect(snapshotOf(shuffled, META)).toEqual(snapshotOf(SMALL, META));
  });

  it('expands back to the same rows', () => {
    const dump = dumpOf(snapshotOf(SMALL, META));
    expect(dump.progress).toEqual(SMALL.progress);
    expect(dump.log).toEqual(SMALL.log);
  });

  it('drops what the server cannot hold (NUL, half a surrogate pair) and nothing else', () => {
    const backup = snapshotOf({ ...SMALL, log: [entry(1, { title: 'A\u0000B\ud83d' }), entry(2, { title: 'ok 😀 ٱلْ' })] }, META);
    expect(backup.log.map((e) => e[2])).toEqual(['AB', 'ok 😀 ٱلْ']);
    expect(() => JSON.parse(JSON.stringify(backup))).not.toThrow();
  });
});

describe('isLocalKey', () => {
  it('keeps the theme, development flags and the backup layer on the phone', () => {
    expect(['appearance', 'dev_flag', 'backup_state'].every(isLocalKey)).toBe(true);
    expect(['plan_settings', 'feedback', 'khatm', 'by_heart', 'motive_hints', 'onboarded', 'pace', 'freezes', 'holds'].some(isLocalKey)).toBe(false);
  });
});

describe('hashOf', () => {
  it('is the same for the same data whenever and wherever it was taken', () => {
    expect(hashOf(snapshotOf(SMALL, META))).toBe(hashOf(snapshotOf(SMALL, { at: 5, device: 'other-phone' })));
  });

  it('changes with any change to the content', () => {
    const base = hashOf(snapshotOf(SMALL, META));
    const changed: Dump[] = [
      { ...SMALL, progress: [...SMALL.progress.slice(0, 5), row(10, { strength: 0.91 })] },
      { ...SMALL, log: [...SMALL.log, entry(4000)] },
      { ...SMALL, plans: [...SMALL.plans.slice(0, 2), { day: '2026-11-16', json: '[4]' }] },
      { ...SMALL, settings: [...SMALL.settings, { key: 'pace', value: '{}' }] },
    ];
    const hashes = changed.map((d) => hashOf(snapshotOf(d, META)));
    expect(new Set([base, ...hashes]).size).toBe(5);
  });

  it('changes with any one change to any field, and the remembered last answer never hides one', () => {
    for (let n = 0; n < 60; n++) {
      const dump = randomDump(n);
      const base = hashOf(snapshotOf(dump, META));
      expect(hashOf(snapshotOf(dump, META))).toBe(base);
      const i = Math.floor(rand(n * 3) * dump.log.length);
      const row = dump.log[i];
      const variants: Dump[] = [
        { ...dump, log: dump.log.map((r, k) => (k === i ? { ...r, noor: r.noor + 1 } : r)) },
        { ...dump, log: dump.log.map((r, k) => (k === i ? { ...r, at: r.at + 1 } : r)) },
        { ...dump, log: dump.log.map((r, k) => (k === i ? { ...r, title: r.title + 'x' } : r)) },
        { ...dump, log: dump.log.map((r, k) => (k === i ? { ...r, seq: (row.seq ?? 0) + 1, undo: (row.undo ?? '') + ' ' } : r)) },
        { ...dump, log: [...dump.log].reverse() },
      ];
      for (const v of variants) {
        if (JSON.stringify(snapshotOf(v, META).log) === JSON.stringify(snapshotOf(dump, META).log)) continue;
        expect(hashOf(snapshotOf(v, META))).not.toBe(base);
        expect(hashOf(snapshotOf(dump, META))).toBe(base);
      }
    }
  });

  it('does not change with the phone’s own settings', () => {
    const themed = { ...SMALL, settings: SMALL.settings.map((s) => (s.key === 'appearance' ? { ...s, value: 'light' } : s)) };
    expect(hashOf(snapshotOf(themed, META))).toBe(hashOf(snapshotOf(SMALL, META)));
  });

  it('is 16 hex digits', () => {
    expect(fingerprint('')).toMatch(/^[0-9a-f]{16}$/);
    expect(fingerprint('a')).not.toBe(fingerprint('b'));
  });
});

describe('readBackup', () => {
  const good = snapshotOf(SMALL, META);

  it('reads what snapshotOf wrote, as an object or as text', () => {
    expect(readBackup(good)).toEqual({ ok: true, backup: good, dropped: 0 });
    expect(readBackup(JSON.stringify(good))).toEqual({ ok: true, backup: good, dropped: 0 });
  });

  it('refuses a newer format without reading it', () => {
    expect(readBackup({ ...good, v: BACKUP_VERSION + 1 })).toEqual({ ok: false, reason: 'newer' });
    expect(readBackup({ ...good, v: BACKUP_VERSION + 1, progress: 'what is this' })).toEqual({ ok: false, reason: 'newer' });
  });

  it('refuses what is not a backup, without throwing', () => {
    for (const junk of [null, undefined, 3, 'x', '{', '[]', [], {}, { app: 'other', v: 1 }, { app: 'hudhud' }, { app: 'hudhud', v: '1' }, { app: 'hudhud', v: 0 }, { app: 'hudhud', v: 1.5 }]) {
      expect(readBackup(junk)).toEqual({ ok: false, reason: 'unreadable' });
    }
  });

  it('drops damaged entries and keeps the rest', () => {
    const damaged = {
      ...good,
      progress: [
        ...good.progress,
        [0, 3, 2, 0.9, 1, 1, 1],
        [6000, 7000, 2, 0.9, 1, 1, 1],
        [20, 19, 2, 0.9, 1, 1, 1],
        [30, 31, 5, 0.9, 1, 1, 1],
        [40, 41, 2, 1.5, 1, 1, 1],
        [50, 51, 2, 0.9, -1, 1, 1],
        [60, 61, 2, 0.9, 1, null, 1],
        [2, 5, 2, 0.9, 1, 1, 1],
        [70.5, 71, 2, 0.9, 1, 1, 1],
        'run',
        [80, 81],
      ],
      log: [...good.log, ['2026-11-16', 'old', 'x', 'solid', 'forty', 1], ['16/11/2026', 'old', 'x', 'solid', 1, 1], null, ['2026-11-16', 'old', 'x', 'solid', 1, Infinity]],
      plans: [...good.plans, ['today', '[]'], ['2026-11-16', '[again]'], ['2026-11-17', 5]],
      settings: [...good.settings, ['appearance', 'dark'], ['backup_state', '{}'], ['', 'x'], ['k', 1], 'nope', ['onboarded', '0']],
    };
    const read = readBackup(damaged);
    expect(read.ok && read.backup).toEqual(good);
    expect(read.ok && read.dropped).toBe(11 + 4 + 3 + 6);
  });

  it('reads a document missing whole parts as empty there', () => {
    const read = readBackup({ app: 'hudhud', v: 1, log: 'x' });
    expect(read).toEqual({ ok: true, dropped: 1, backup: { app: 'hudhud', v: 1, at: 0, device: '', progress: [], log: [], plans: [], settings: [] } });
  });

  it('never throws on anything shaped like a backup', () => {
    for (let n = 0; n < 200; n++) {
      const junk = (k: number): unknown => [null, 1, 'x', [], {}, [[]], [[1, 2]], [['a', 'b']], [null], -1, 1e400][Math.floor(rand(n * 31 + k) * 11)];
      expect(() => readBackup({ app: 'hudhud', v: 1, at: junk(1), device: junk(2), progress: junk(3), log: junk(4), plans: junk(5), settings: junk(6) })).not.toThrow();
    }
  });
});

describe('standingOf and facts', () => {
  it('says whether the backup is of a set-up app with anything recited', () => {
    expect(standingOf(snapshotOf(SMALL, META))).toEqual({ onboarded: true, recited: true });
    expect(standingOf(snapshotOf({ ...SMALL, log: [], settings: [] }, META))).toEqual({ onboarded: false, recited: false });
  });

  it('reads the server’s facts tolerantly', () => {
    expect(readFacts({ sections: 12, streak: 3, lastDay: '2026-11-16' })).toEqual({ sections: 12, streak: 3, lastDay: '2026-11-16' });
    expect(readFacts({ sections: 9999, streak: -2, lastDay: 'soon' })).toEqual({ sections: 556, streak: 0, lastDay: null });
    expect(readFacts(null)).toEqual(NO_FACTS);
  });
});

describe('round trip through the database', () => {
  async function filled(dump: Dump) {
    const made = createTestDb();
    await migrate(made.db);
    await importAll(made.db, dump, isLocalKey);
    return made;
  }

  it('snapshot → restore into an empty database → snapshot again is identical', async () => {
    for (let n = 0; n < 25; n++) {
      const first = snapshotOf(randomDump(n), META);
      // As it travels: JSON text out, JSON text back.
      const read = readBackup(JSON.parse(JSON.stringify(wireOf(first))));
      if (!read.ok) throw new Error('unreadable');
      expect(read.dropped).toBe(0);
      const { db } = await filled(dumpOf(read.backup));
      const second = snapshotOf(await exportAll(db), META);
      expect(second).toEqual(first);
      expect(hashOf(second)).toBe(hashOf(first));
    }
  });

  it('a second generation is identical too (restore of a restore)', async () => {
    const first = snapshotOf(randomDump(99), META);
    const one = await filled(dumpOf(first));
    const two = await filled(dumpOf(snapshotOf(await exportAll(one.db), META)));
    expect(snapshotOf(await exportAll(two.db), META)).toEqual(first);
  });

  it('carries the retired link-based friends settings (`profile`, `friends`) through untouched', async () => {
    const legacy: Dump = {
      ...SMALL,
      settings: [
        ...SMALL.settings,
        { key: 'profile', value: '{"id":"0123456789abcdef","name":"Sam","share":"full"}' },
        { key: 'friends', value: '[{"id":"fedcba9876543210","name":"Ali"}]' },
      ],
    };
    const first = snapshotOf(legacy, META);
    const read = readBackup(JSON.parse(JSON.stringify(first)));
    if (!read.ok) throw new Error('unreadable');
    expect(read.dropped).toBe(0);
    const { db } = await filled(dumpOf(read.backup));
    expect(snapshotOf(await exportAll(db), META)).toEqual(first);
  });

  it('replaces everything that was there, except the phone’s own settings', async () => {
    const { db } = await filled(randomDump(1));
    await setSetting(db, 'appearance', 'dark');
    await setSetting(db, 'only_here', 'x');
    await importAll(db, dumpOf(snapshotOf(SMALL, META)), isLocalKey);
    const after = await exportAll(db);
    expect(after.progress).toEqual(SMALL.progress);
    expect(after.log).toEqual(SMALL.log);
    expect(after.plans.map((p) => p.day)).toEqual(['2026-11-15', '2026-11-16']);
    // The theme this phone had stays; the backup's own (never carried) is not taken; nothing else survives.
    expect(after.settings).toEqual([
      { key: 'appearance', value: 'dark' },
      { key: 'khatm', value: '{"completed":2}' },
      { key: 'onboarded', value: '1' },
      { key: 'plan_settings', value: '{"minutes":30}' },
    ]);
  });

  it('a failure part way leaves the database exactly as it was', async () => {
    const before = randomDump(3);
    for (const failAt of ['INSERT INTO review_log', 'INSERT INTO settings', 'INSERT INTO daily_plan', 'INSERT INTO ayah_progress']) {
      let armed = false;
      const made = createTestDb(undefined, (sql) => armed && sql.includes(failAt));
      await migrate(made.db);
      await importAll(made.db, before, isLocalKey);
      const was = await exportAll(made.db);
      armed = true;
      await expect(importAll(made.db, dumpOf(snapshotOf(SMALL, META)), isLocalKey)).rejects.toThrow('forced failure');
      armed = false;
      expect(await exportAll(made.db)).toEqual(was);
    }
  });

  it('writes only through the transaction’s handle', async () => {
    // The test database fails a write sent to `db` while a transaction is open, as a device does.
    const { db } = await filled(randomDump(4));
    await expect(importAll(db, randomDump(5), isLocalKey)).resolves.toBeUndefined();
  });
});

describe('decide', () => {
  const user = 'u1';
  const device = 'phone-aaaa';
  const head = (over: Partial<Head> = {}): Head => ({ rev: 4, device: 'phone-bbbb', hash: 'remote', at: 1, facts: NO_FACTS, ...over });
  const local = (over: Partial<Standing> = {}): Standing => ({ onboarded: true, recited: true, hash: 'local', ...over });
  const lineage = (over: Partial<Lineage> = {}): Lineage => ({ user, rev: 4, hash: 'remote', at: 1, ...over });
  const fresh = local({ onboarded: false, recited: false });

  it('no backup on the account: sends this phone’s once it is set up', () => {
    expect(decide({ user, device, local: local(), head: null, lineage: null })).toEqual({ do: 'upload', seen: 0 });
    expect(decide({ user, device, local: local({ recited: false }), head: null, lineage: null })).toEqual({ do: 'upload', seen: 0 });
    expect(decide({ user, device, local: fresh, head: null, lineage: null })).toEqual({ do: 'nothing' });
    // The account's backup is gone (a new account under the same phone): start again from none.
    expect(decide({ user, device, local: local(), head: null, lineage: lineage() })).toEqual({ do: 'upload', seen: 0 });
  });

  it('a fresh phone and a backup: restores by itself', () => {
    expect(decide({ user, device, local: fresh, head: head(), lineage: null })).toEqual({ do: 'restore' });
    // Just set up, nothing recited: nothing to lose, so no question.
    expect(decide({ user, device, local: local({ recited: false }), head: head(), lineage: null })).toEqual({ do: 'restore' });
  });

  it('a phone with progress and a different backup: asks, and sends nothing', () => {
    expect(decide({ user, device, local: local(), head: head(), lineage: null })).toEqual({ do: 'ask', why: 'different' });
  });

  it('the same content on both sides is adopted without a question', () => {
    expect(decide({ user, device, local: local({ hash: 'remote' }), head: head(), lineage: null })).toEqual({ do: 'adopt' });
    expect(decide({ user, device, local: local({ hash: 'remote' }), head: head({ rev: 9 }), lineage: lineage() })).toEqual({ do: 'adopt' });
  });

  it('the same lineage: keeps uploading, only when something changed', () => {
    expect(decide({ user, device, local: local(), head: head(), lineage: lineage() })).toEqual({ do: 'upload', seen: 4 });
    expect(decide({ user, device, local: local({ hash: 'remote' }), head: head(), lineage: lineage() })).toEqual({ do: 'nothing' });
  });

  it('a write of this very install whose answer was lost is still ours', () => {
    expect(decide({ user, device, local: local(), head: head({ rev: 5, device }), lineage: lineage() })).toEqual({ do: 'upload', seen: 5 });
  });

  it('another phone wrote since this one last looked: asks before overwriting', () => {
    expect(decide({ user, device, local: local(), head: head({ rev: 5, hash: 'theirs' }), lineage: lineage() })).toEqual({ do: 'ask', why: 'newer' });
  });

  it('another phone wrote since, and nothing here is unsaved: follows it without asking', () => {
    expect(decide({ user, device, local: local({ hash: 'remote' }), head: head({ rev: 5, hash: 'theirs' }), lineage: lineage() })).toEqual({ do: 'restore' });
  });

  it('the same revision number with other content is not ours', () => {
    expect(decide({ user, device, local: local(), head: head({ hash: 'theirs' }), lineage: lineage() })).toEqual({ do: 'ask', why: 'newer' });
  });

  it('the next person on the phone: another account’s lineage counts for nothing', () => {
    const theirs = lineage({ user: 'someone-else' });
    expect(decide({ user, device, local: local(), head: head(), lineage: theirs })).toEqual({ do: 'ask', why: 'different' });
    // Even when this install wrote that other account's backup.
    expect(decide({ user, device, local: local(), head: head({ device }), lineage: theirs })).toEqual({ do: 'ask', why: 'different' });
    expect(decide({ user, device, local: local(), head: null, lineage: theirs })).toEqual({ do: 'upload', seen: 0 });
  });

  it('started over on a phone that follows the backup: waits for the new setup, then replaces it', () => {
    expect(decide({ user, device, local: fresh, head: head(), lineage: lineage() })).toEqual({ do: 'nothing' });
    expect(decide({ user, device, local: local({ recited: false }), head: head(), lineage: lineage() })).toEqual({ do: 'upload', seen: 4 });
  });

  it('never uploads over a backup it does not follow', () => {
    for (let n = 0; n < 400; n++) {
      const r = (k: number) => rand(n * 17 + k);
      const h = head({ rev: 1 + Math.floor(r(1) * 3), device: r(2) < 0.3 ? device : 'phone-bbbb', hash: r(3) < 0.3 ? 'local' : 'remote' });
      const l = r(4) < 0.3 ? null : lineage({ user: r(5) < 0.3 ? 'someone-else' : user, rev: 1 + Math.floor(r(6) * 3), hash: r(7) < 0.5 ? 'remote' : 'old' });
      const verdict = decide({ user, device, local: local({ onboarded: r(8) < 0.8, recited: r(9) < 0.7 }), head: h, lineage: l });
      if (verdict.do !== 'upload') continue;
      const mine = l !== null && l.user === user;
      expect(mine && (h.device === device || (l.rev === h.rev && l.hash === h.hash))).toBe(true);
      expect(verdict.seen).toBe(h.rev);
    }
  });
});

describe('words', () => {
  it('says how long ago', () => {
    const at = NOW;
    expect(agoText(at, at + 5_000)).toBe('just now');
    expect(agoText(at, at + 2 * 60_000)).toBe('2 min ago');
    expect(agoText(at, at + 3 * 3_600_000)).toBe('3 h ago');
    expect(agoText(at, at + 30 * 3_600_000)).toBe('yesterday');
    expect(agoText(at, at + 5 * 86_400_000)).toBe('5 days ago');
    expect(agoText(at, at - 1000)).toBe('just now');
  });

  it('names a day', () => {
    expect(dayText(null, NOW)).toBe('Never');
    expect(dayText('2026-11-16', NOW)).toMatch(/16/);
    expect(dayText('2025-03-02', NOW)).toMatch(/2025/);
  });
});

describe('size', () => {
  /** A whole Quran recited for a while (real plans, mixed ratings), then two years of log with the plans' own titles. */
  function hafiz(): { dump: Dump; plans: Task[][] } {
    const plans: Task[][] = [];
    // What each recitation keeps to be deleted exactly (lib/rewind), worked out from the day's real progress.
    const undos: string[][] = [];
    const settings = { ...DEFAULT_SETTINGS, minutes: 60 };
    const { snapshot, agenda } = simulate({
      start: spread(1, 30, 0.9, 30),
      settings,
      days: 45,
      pattern: 'mixed',
      onDay: (d) => {
        plans.push(d.plan);
        undos.push(
          d.plan.map((task) => {
            const done = applyRecitation({ snapshot: d.before, task, rating: 'solid', time: d.time, startedAt: 0, day: d.key, settings, log: [] });
            const undo = recitationUndo({ task, rating: 'solid', rows: done.rows, before: d.before, agendaBefore: d.agenda, agendaAfter: { ...d.agenda, walk: task.resume ?? d.agenda.walk } });
            return JSON.stringify(undo);
          }),
        );
      },
    });
    const progress: ProgressRow[] = [];
    for (let id = 1; id <= TOTAL_AYAHS; id++) {
      progress.push({ ayah_id: id, state: snapshot.state[id] as 0 | 1 | 2, strength: snapshot.strength[id], last_reviewed_at: snapshot.reviewedAt[id], memorized_at: snapshot.memorizedAt[id], updated_at: snapshot.reviewedAt[id] });
    }
    const log: Dump['log'] = [];
    let seq = 0;
    for (let d = 0; d < 730; d++) {
      const day = shiftDay('2024-11-17', d);
      const base = 1_731_800_000_000 + d * 86_400_000;
      for (const [k, task] of plans[d % plans.length].entries())
        log.push({ day, kind: task.kind, title: task.title, rating: 'solid', noor: 40 + k, at: base + k * 600_000, seq: ++seq, undo: undos[d % plans.length][k] });
      // A hafiz's days are mostly one long old review; add the recent block and new lines of someone still learning,
      const recent: Undo = { p: { n: 0, r: 'shaky', g: [[5150, 5189]], b: [[5150, 5170, 2, 0.9, base - 86_400_000, base - 9 * 86_400_000], [5171, 5189, 2, 0.6, base - 86_400_000, base - 4 * 86_400_000]] }, t: 'recent' };
      log.push({ day, kind: 'recent', title: 'Al-Mujaadila 1 to Al-Hashr 10', rating: 'shaky', noor: 30, at: base + 1_000_000, seq: ++seq, undo: JSON.stringify(recent) });
      const fresh: Undo = { p: { n: 1, r: 'solid', g: [[5673, 5690]], b: [[5673, 5690]] }, t: 'new' };
      log.push({ day, kind: 'new', title: 'Al-Mursalaat 1–14, then 15–18', rating: 'solid', noor: 60, at: base + 2_000_000, seq: ++seq, undo: JSON.stringify(fresh) });
      // and a reading session a day.
      const read: Undo = { k: { s: '2026-10-01', f: 1160 + d, t: 1196 + d, c: 3 } };
      log.push({ day, kind: 'read', title: 'Al-Baqara 142 to 176', rating: 'read', noor: 12, at: base + 3_000_000, seq: ++seq, undo: JSON.stringify(read) });
    }
    const filler = (n: number) => JSON.stringify(Array.from({ length: n }, (_, i) => ({ kind: 'review', ratio: 1.01 + i / 100, at: 1_731_800_000_000 + i })));
    return {
      plans,
      dump: {
        progress,
        log,
        plans: plans.slice(-2).map((plan, i) => ({ day: shiftDay('2026-11-15', i), json: JSON.stringify(plan) })),
        // An edit of what is memorized a week, each a juz marked by hand.
        edits: Array.from({ length: 104 }, (_, i) => ({ seq: 100_000 + i, at: 1_731_800_000_000 + i * 7 * 86_400_000, data: JSON.stringify({ a: [[1 + i * 20, 200 + i * 20, 2, 0.9, 1_731_800_000_000, 0]], b: [[1 + i * 20, 200 + i * 20, 2, 0.6, 1_731_700_000_000, 0]] }) })),
        settings: [
          { key: 'onboarded', value: '1' },
          { key: 'plan_settings', value: JSON.stringify(settings) },
          { key: 'review_walk', value: JSON.stringify(agenda.walk ?? null) },
          { key: 'set_aside', value: JSON.stringify(agenda) },
          { key: 'pace', value: filler(96) },
          { key: 'holds', value: JSON.stringify(Object.fromEntries(Array.from({ length: 114 }, (_, i) => [i + 1, 1_731_800_000_000 + i]))) },
          { key: 'freezes', value: filler(40) },
          { key: 'by_heart', value: filler(40) },
          { key: 'khatm', value: filler(4) },
        ],
      },
    };
  }

  it('a 30-juz reciter with two years of log is well under the cap', () => {
    const { dump } = hafiz();
    const backup = snapshotOf(dump, META);
    const bytes = bytesOf(backup);
    const part = (value: unknown) => JSON.stringify(value).length;
    console.info(`as rows (version 2) it would be ${JSON.stringify(backup).length} bytes; the log in columns is ${part(wireLog(backup.log))}`);
    // Printed for the record (CLAUDE.md quotes it): the whole, and each part.
    console.info(
      `backup size: ${bytes} bytes; progress ${part(backup.progress)} (${backup.progress.length} runs for ${dump.progress.length} rows), log ${part(backup.log)} (${backup.log.length} rows, of which what they keep to be deleted ${dump.log.reduce((n, r) => n + (r.undo?.length ?? 0), 0)}), edits ${part(backup.edits)}, plans ${part(backup.plans)}, settings ${part(backup.settings)}`,
    );
    expect(dump.log.length).toBeGreaterThan(2500);
    expect(bytes).toBeLessThan(MAX_BACKUP_BYTES / 4);
    // Runs are what keep progress small: far fewer than one an ayah.
    expect(backup.progress.length).toBeLessThan(TOTAL_AYAHS / 3);
    // Even with every ayah its own run it fits several times over.
    const worst = snapshotOf({ ...dump, progress: dump.progress.map((r, i) => ({ ...r, updated_at: r.updated_at + i })) }, META);
    expect(worst.progress).toHaveLength(TOTAL_AYAHS);
    expect(bytesOf(worst)).toBeLessThan(MAX_BACKUP_BYTES / 3);
  });
});

describe('the log in columns (version 3)', () => {
  const at = 1_731_800_000_000;
  const tricky = [
    JSON.stringify({ p: { n: 0, r: 'solid', b: [[1, 7, 2, 0.9, at - 86_400_000, at - 9 * 86_400_000], [8, 9]] }, t: 'old', w: [12, 40] }),
    JSON.stringify({ m: ['g1731800000000x', '~!~~!', 'Al-An\'aam "quoted"', '1731800000000', 'x 999999999999 y', '-1731800000000', '1731800000000.5'], h: [{ at: at + 5_000 }] }),
    '~1z!0~~!!',
    '',
  ];
  const log = (): Dump['log'] => [
    { day: '2026-11-14', kind: 'old', title: 'Al-Mulk', rating: 'solid', noor: 40, at, seq: 7, undo: tricky[0] },
    { day: '2026-11-14', kind: 'read', title: 'Al-Mulk', rating: 'read', noor: 0, at, seq: 9, undo: tricky[1] },
    { day: '2026-11-14', kind: 'old', title: 'Old row', rating: 'shaky', noor: 3, at: at + 1 },
    { day: '2026-11-15', kind: 'recent', title: '~"\'', rating: 'weak', noor: 0, at: at + 86_400_000, seq: 8, undo: tricky[2] },
    { day: '2026-11-13', kind: 'new', title: '', rating: 'solid', noor: 1, at: at + 86_400_001, seq: 12, undo: tricky[3] },
    { day: '2026-11-15', kind: 'new', title: 'x', rating: 'solid', noor: 1, at: at + 86_400_002, seq: 13, undo: null },
  ];
  const of = (rows: Dump['log']) => snapshotOf({ progress: [], log: rows, plans: [], settings: [] }, META);

  it('reads back exactly what was written, through JSON', () => {
    const backup = of(log());
    const read = readBackup(JSON.parse(JSON.stringify(wireOf(backup))));
    if (!read.ok) throw new Error('unreadable');
    expect(read.dropped).toBe(0);
    expect(read.backup.log).toEqual(backup.log);
    expect(dumpOf(read.backup).log).toEqual(dumpOf(backup).log);
  });

  it('random undo text survives', () => {
    const chars = ['~', '!', '"', "'", '\\', '1', '0', 'a', 'z', '.', '-', 'e', ',', '[', ']'];
    for (let n = 0; n < 300; n++) {
      let text = '';
      for (let i = 0; i < 40; i++) {
        const r = rand(n * 1000 + i);
        text += r < 0.15 ? String(at + Math.floor(rand(n * 31 + i) * 1e9) - 5e8) : chars[Math.floor(rand(n * 7 + i * 13) * chars.length)];
      }
      const backup = of([{ day: '2026-11-14', kind: 'old', title: text, rating: 'solid', noor: 0, at, seq: 1, undo: text }]);
      const read = readBackup(JSON.parse(JSON.stringify(wireOf(backup))));
      if (!read.ok) throw new Error('unreadable');
      expect(read.backup.log).toEqual(backup.log);
    }
  });

  it('a damaged column reads as no log, counted once; versions 1 and 2 still read as rows', () => {
    const wire = wireOf(of(log())) as unknown as { log: unknown[][] };
    wire.log[3] = wire.log[3].slice(1);
    const read = readBackup(JSON.parse(JSON.stringify(wire)));
    expect(read.ok && read.backup.log).toEqual([]);
    expect(read.ok && read.dropped).toBe(1);
    const rows = of(log());
    for (const v of [1, 2]) {
      const old = readBackup(JSON.parse(JSON.stringify({ ...rows, v })));
      expect(old.ok && old.backup.log).toEqual(rows.log);
    }
  });
});
