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
  lossLines,
  type Losses,
  NO_LOSSES,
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
import { readUndo, recitationUndo, type Undo } from '@/lib/rewind';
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
  log: [entry(2000), entry(3000, { kind: 'read', rating: 'read', title: 'Al-Baqarah 1–20' })],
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

  it('counts every damaged entry, and offers nothing when what makes it a backup (set up) is ambiguous', () => {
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
    // The phone's own keys (appearance, backup_state) are not counted: 11 runs, 4 log rows, 3 plans, 4 settings.
    const read = readBackup(damaged);
    if (read.ok || read.reason !== 'damaged') throw new Error('expected damaged');
    expect(read.dropped).toBe(11 + 4 + 3 + 4);
    // `onboarded` given twice ('1' and '0'): neither copy is trusted, so nothing essential is left.
    expect(read.partial).toBeNull();
    expect(read.losses).toEqual({
      // Ranges readable but rows not (30–31, 40–41, 50–51, 60–61, 80–81), and 2–5 claimed twice: 2, 3 and 4 from neither run.
      ayahs: 14,
      // Not even which ayahs: [0, 3], [6000, 7000], [20, 19], [70.5, 71], 'run'.
      runs: 5,
      sessions: 4,
      history: false,
      edits: 0,
      // Both onboarded copies, '', a number, 'nope'.
      settings: 5,
      // 'today', both copies of 2026-11-16, a number; then 2026-11-15, set aside because progress it was built on is lost.
      plans: 5,
      // Rows of an older shape (no seq) leave no gap.
      unlinked: 0,
    });
    // One damaged entry is enough to stop a whole restore.
    expect(readBackup({ ...good, log: [...good.log, null] })).toMatchObject({ ok: false, reason: 'damaged', dropped: 1 });
  });

  it('skips a phone’s own settings keys without counting them as damage', () => {
    // An older backup may hold a key that has since become the phone's own (`assigned`), or one written by hand.
    const extra = { ...good, settings: [...good.settings, ['appearance', 'dark'], ['assigned', '[]'], ['backup_state', '{}'], ['dev_x', '1']] };
    expect(readBackup(extra)).toEqual({ ok: true, backup: good, dropped: 0 });
  });

  it('reads a document missing whole parts as empty there, and one with a part of the wrong shape as damaged', () => {
    expect(readBackup({ app: 'hudhud', v: 1 })).toEqual({ ok: true, dropped: 0, backup: { app: 'hudhud', v: 1, at: 0, device: '', progress: [], log: [], plans: [], settings: [] } });
    expect(readBackup({ app: 'hudhud', v: 1, log: 'x' })).toEqual({ ok: false, reason: 'damaged', dropped: 1, losses: { ...NO_LOSSES, history: true }, partial: null });
  });

  it('never throws on anything shaped like a backup; what it offers in part reads back whole, and restores', () => {
    for (let n = 0; n < 200; n++) {
      const junk = (k: number): unknown => [null, 1, 'x', [], {}, [[]], [[1, 2]], [['a', 'b']], [null], -1, 1e400][Math.floor(rand(n * 31 + k) * 11)];
      expect(() => readBackup({ app: 'hudhud', v: 1, at: junk(1), device: junk(2), progress: junk(3), log: junk(4), plans: junk(5), settings: junk(6) })).not.toThrow();
      const read = readBackup({ ...good, progress: [...good.progress, junk(7)], log: [...good.log, junk(8)], edits: junk(9), settings: [...good.settings, junk(10)] });
      if (!read.ok && read.reason === 'damaged' && read.partial) {
        // A partial backup is a whole one: read again it loses nothing more (so a second restore is the same as the first).
        expect(readBackup(JSON.parse(JSON.stringify(read.partial)))).toEqual({ ok: true, dropped: 0, backup: read.partial });
        expect(() => dumpOf(read.partial!)).not.toThrow();
      }
    }
  });
});

describe('readBackup: what a damaged backup can still give', () => {
  const at = 1_731_800_000_000;
  const undo = (b: number, extra: Record<string, unknown> = {}) => JSON.stringify({ p: { n: 0, r: 'solid', b: [[b, b, 2, 0.9, at - 1, at - 2]] }, t: 'old', w: [1, 2], ...extra });
  const READ = { g: [[1, 7]], a: at - 60_000, e: at, s: 60, k: false };
  const dump = (): Dump => ({
    progress: [row(1), row(2), row(3), row(10, { strength: 0.6 }), row(11, { strength: 0.6 })],
    log: [
      entry(at, { seq: 1, undo: undo(1) } as Partial<LogRow>),
      entry(at + 1, { kind: 'read', rating: 'read', seq: 2, undo: JSON.stringify({ k: { s: 's', f: 1, t: 7, c: 0 }, r: READ }) } as Partial<LogRow>),
      entry(at + 2, { seq: 4, undo: undo(2) } as Partial<LogRow>),
      entry(at + 3, { seq: 6, undo: undo(3) } as Partial<LogRow>),
    ],
    plans: [{ day: '2026-11-16', json: '[]' }],
    settings: [
      { key: 'onboarded', value: '1' },
      { key: 'plan_settings', value: '{"minutes":30}' },
    ],
    edits: [
      { seq: 3, at: at + 1, data: '{"a":[[5,5]],"b":[[5,5]]}' },
      { seq: 5, at: at + 2, data: '{"a":[[6,6]],"b":[[6,6]]}' },
    ],
  });
  const good = () => JSON.parse(JSON.stringify(snapshotOf(dump(), META)));
  const partial = (doc: unknown) => {
    const read = readBackup(doc);
    if (read.ok || read.reason !== 'damaged') throw new Error('expected damaged');
    return read;
  };

  it('a damaged setting: everything else restores, the setting is named as left out, nothing else depends on it', () => {
    const doc = good();
    doc.settings.push(['khatm', 5]);
    const read = partial(doc);
    expect(read.losses).toEqual({ ...NO_LOSSES, settings: 1 });
    expect(read.partial).toEqual({ ...good(), at: META.at });
    expect(lossLines(read.losses)).toEqual(['1 setting']);
  });

  it('two runs claiming one ayah: that ayah is trusted from neither; the rest of both runs stays; plans are set aside', () => {
    const doc = good();
    // [1, 3] is in the backup; this claims 3 and 4.
    doc.progress.push([3, 4, 1, 0.5, 1, 1, 1]);
    const read = partial(doc);
    expect(read.partial!.progress.map((r) => [r[0], r[1]])).toEqual([[1, 2], [10, 11]]);
    expect(read.losses).toMatchObject({ ayahs: 2, runs: 0, plans: 1 });
    expect(read.partial!.plans).toEqual([]);
    // Progress is not part of the deleting chain: the log keeps every undo.
    expect(read.partial!.log).toEqual(good().log);
    expect(lossLines(read.losses)).toEqual(['Progress on 2 ayahs', 'Today’s plan, made again']);
  });

  it('a lost session breaks the chain behind it: earlier entries keep only what is about themselves, earlier edits go, later ones stay whole', () => {
    const doc = good();
    // The session with seq 4 becomes unreadable (its rating a number), its seq still readable.
    doc.log[2] = [...doc.log[2]];
    doc.log[2][4] = 'forty';
    const read = partial(doc);
    const log = read.partial!.log;
    expect(log).toHaveLength(3);
    // seq 1: a recitation, nothing of its own beyond progress: kept, with no undo (deleted as an older entry).
    expect(log[0]).toEqual([...good().log[0].slice(0, 7), null]);
    // seq 2: a reading keeps what it read and its khatm step (both about itself alone).
    expect(JSON.parse(log[1][7] as string)).toEqual({ k: { s: 's', f: 1, t: 7, c: 0 }, r: READ });
    // seq 6, after the lost one: whole.
    expect(log[2]).toEqual(good().log[3]);
    // The edit before it (seq 3) exists only to be replayed: left out. The one after (5) stays.
    expect(read.partial!.edits).toEqual([good().edits[1]]);
    // seq 1 and the edit; the reading lost nothing (all it kept was about itself).
    expect(read.losses).toEqual({ ...NO_LOSSES, sessions: 1, unlinked: 2 });
    expect(lossLines(read.losses)).toEqual(['1 session from your history', 'Undo for 2 older entries']);
    // Nothing of progress was lost: today's plan stays.
    expect(read.partial!.plans).toEqual(good().plans);
  });

  it('a lost entry whose seq cannot be read breaks the whole chain', () => {
    const doc = good();
    doc.log.push(null);
    const read = partial(doc);
    expect(read.partial!.log.filter((e) => e.length === 8 && e[7] !== null && !JSON.parse(e[7] as string).r)).toEqual([]);
    expect(read.partial!.edits).toEqual([]);
    expect(read.losses).toEqual({ ...NO_LOSSES, sessions: 1, unlinked: 3 + 2 });
  });

  it('a lost edit breaks the chain at its seq; a session that kept its row but not its undo is a lost link too', () => {
    const lostEdit = good();
    lostEdit.edits[1] = [5, 'then', '{}'];
    const a = partial(lostEdit);
    expect(a.losses).toEqual({ ...NO_LOSSES, edits: 1, unlinked: 3 });
    expect(a.partial!.log[3]).toEqual(good().log[3]);
    const lostUndo = good();
    lostUndo.log[3] = [...lostUndo.log[3].slice(0, 7), 42];
    const b = partial(lostUndo);
    // Kept, as an older entry with its seq; and everything before it unlinked.
    expect(b.partial!.log[3]).toEqual([...good().log[3].slice(0, 7), null]);
    // Its own, seq 1 and seq 4 (the reading loses nothing), both edits.
    expect(b.losses).toEqual({ ...NO_LOSSES, unlinked: 1 + 2 + 2 });
  });

  it('two edits with one seq: neither is trusted, both counted, and the chain breaks there', () => {
    const doc = good();
    doc.edits.push([5, at, '{}']);
    const read = partial(doc);
    expect(read.partial!.edits).toEqual([]);
    expect(read.losses).toMatchObject({ edits: 2 });
  });

  it('a damaged row of an older backup (no seq) leaves no gap', () => {
    const doc = { ...good(), v: 1, edits: undefined, log: good().log.map((e: unknown[]) => e.slice(0, 6)) };
    doc.log.push(['2026-11-16', 'old', 'x', 'solid', 'forty', 1]);
    const read = partial(JSON.parse(JSON.stringify(doc)));
    expect(read.losses).toEqual({ ...NO_LOSSES, sessions: 1 });
  });

  it('a damaged log in columns: the history is lost (said as such), progress and settings restore', () => {
    const wire = JSON.parse(JSON.stringify(wireOf(snapshotOf(dump(), META))));
    wire.log[3] = wire.log[3].slice(1);
    const read = partial(wire);
    expect(read.dropped).toBe(1);
    expect(read.partial!.log).toEqual([]);
    expect(read.partial!.progress).toEqual(snapshotOf(dump(), META).progress);
    expect(read.partial!.edits).toEqual([]);
    // What the damaged column says it held (one short here): a floor, said as the whole history.
    expect(read.losses).toEqual({ ...NO_LOSSES, sessions: 3, history: true, unlinked: 2 });
    expect(lossLines(read.losses)[0]).toBe('Your history of sessions');
  });

  it('nothing essential left: refused, with nothing offered', () => {
    const noSetup = good();
    noSetup.settings = noSetup.settings.map((p: [string, string]) => (p[0] === 'onboarded' ? ['onboarded', 1] : p));
    expect(partial(noSetup).partial).toBeNull();
    const nothing = { ...good(), progress: 'gone', log: 'gone' };
    expect(partial(nothing).partial).toBeNull();
    // Set up, nothing memorized or recited, one setting damaged: still a backup.
    const empty = { ...good(), progress: [], log: [], edits: [], settings: [...good().settings, ['x', 1]] };
    expect(partial(empty).partial).not.toBeNull();
  });
});

describe('lossLines', () => {
  it('one plain line a kind, singular and plural, nothing for no losses', () => {
    expect(lossLines(NO_LOSSES)).toEqual([]);
    const all: Losses = { ayahs: 1, runs: 0, sessions: 2, history: false, edits: 1, settings: 3, plans: 2, unlinked: 1 };
    expect(lossLines(all)).toEqual(['Progress on 1 ayah', '2 sessions from your history', '1 change to what you’ve memorized', '3 settings', 'Today’s plan, made again', 'Undo for 1 older entry']);
    expect(lossLines({ ...NO_LOSSES, ayahs: 4, runs: 1, history: true, sessions: 9 })).toEqual(['Progress on some ayahs', 'Your history of sessions']);
    for (const line of lossLines(all)) expect(line).not.toMatch(/[!—]/);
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

  it('keeps a review’s settling gaps (E21, undo `p.s`) through the trip, and reads one without them as before', async () => {
    const at = 1_731_800_000_000;
    const withGaps = JSON.stringify({ p: { n: 0, r: 'solid', s: [[1, 3, 12], [9, 10, 13]], b: [[1, 3, 2, 0.95, at - 13 * 86_400_000, at - 99]] }, t: 'old' });
    const without = JSON.stringify({ p: { n: 0, r: 'solid', b: [[4, 4, 2, 0.95, at - 13 * 86_400_000, at - 99]] }, t: 'old' });
    const dump: Dump = { ...SMALL, log: [entry(at, { seq: 1, undo: withGaps } as Partial<LogRow>), entry(at + 1, { seq: 2, undo: without } as Partial<LogRow>)] };
    const first = snapshotOf(dump, META);
    const read = readBackup(JSON.parse(JSON.stringify(wireOf(first))));
    if (!read.ok) throw new Error('unreadable');
    expect(read.dropped).toBe(0);
    const { db } = await filled(dumpOf(read.backup));
    const log = (await exportAll(db)).log as (LogRow & { undo?: string | null })[];
    expect(readUndo(log[0].undo)?.p?.s).toEqual([[1, 3, 12], [9, 10, 13]]);
    expect(readUndo(log[1].undo)?.p?.s).toBeUndefined();
    expect(snapshotOf(await exportAll(db), META)).toEqual(first);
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

  it('part of a damaged backup on this phone: holds, and never uploads over it until the mark is cleared', () => {
    const part = lineage({ partial: true });
    expect(decide({ user, device, local: local(), head: head(), lineage: part })).toEqual({ do: 'hold' });
    // Even when this install wrote the damaged one.
    expect(decide({ user, device, local: local(), head: head({ device }), lineage: part })).toEqual({ do: 'hold' });
    // Started over meanwhile: waits for the setup, then still holds.
    expect(decide({ user, device, local: fresh, head: head(), lineage: part })).toEqual({ do: 'nothing' });
    expect(decide({ user, device, local: local({ recited: false }), head: head(), lineage: part })).toEqual({ do: 'hold' });
    // The reciter chose to replace it (the mark cleared): uploads as any follower does.
    expect(decide({ user, device, local: local(), head: head(), lineage: lineage() })).toEqual({ do: 'upload', seen: 4 });
    // Another phone wrote since: strangers again, and asked as such.
    expect(decide({ user, device, local: local(), head: head({ rev: 5, hash: 'theirs' }), lineage: part })).toEqual({ do: 'ask', why: 'newer' });
  });

  it('never uploads over a backup it does not follow, nor over a damaged one it took part of', () => {
    for (let n = 0; n < 400; n++) {
      const r = (k: number) => rand(n * 17 + k);
      const h = head({ rev: 1 + Math.floor(r(1) * 3), device: r(2) < 0.3 ? device : 'phone-bbbb', hash: r(3) < 0.3 ? 'local' : 'remote' });
      const l = r(4) < 0.3 ? null : lineage({ user: r(5) < 0.3 ? 'someone-else' : user, rev: 1 + Math.floor(r(6) * 3), hash: r(7) < 0.5 ? 'remote' : 'old', ...(r(10) < 0.4 ? { partial: true as const } : {}) });
      const verdict = decide({ user, device, local: local({ onboarded: r(8) < 0.8, recited: r(9) < 0.7 }), head: h, lineage: l });
      if (verdict.do !== 'upload') continue;
      const mine = l !== null && l.user === user;
      expect(mine && (h.device === device || (l.rev === h.rev && l.hash === h.hash))).toBe(true);
      expect(!!l?.partial && l.rev === h.rev).toBe(false);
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
      log.push({ day, kind: 'recent', title: 'Al-Mujadila 1 to Al-Hashr 10', rating: 'shaky', noor: 30, at: base + 1_000_000, seq: ++seq, undo: JSON.stringify(recent) });
      const fresh: Undo = { p: { n: 1, r: 'solid', g: [[5673, 5690]], b: [[5673, 5690]] }, t: 'new' };
      log.push({ day, kind: 'new', title: 'Al-Mursalat 1–14, then 15–18', rating: 'solid', noor: 60, at: base + 2_000_000, seq: ++seq, undo: JSON.stringify(fresh) });
      // and a reading session a day.
      const read: Undo = { k: { s: '2026-10-01', f: 1160 + d, t: 1196 + d, c: 3 } };
      log.push({ day, kind: 'read', title: 'Al-Baqarah 142 to 176', rating: 'read', noor: 12, at: base + 3_000_000, seq: ++seq, undo: JSON.stringify(read) });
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

  it('a damaged column is never taken whole, counted once; versions 1 and 2 still read as rows', () => {
    const wire = wireOf(of(log())) as unknown as { log: unknown[][] };
    wire.log[3] = wire.log[3].slice(1);
    // Nothing set up and nothing else in it: nothing to offer either.
    expect(readBackup(JSON.parse(JSON.stringify(wire)))).toMatchObject({ ok: false, reason: 'damaged', dropped: 1, partial: null });
    const rows = of(log());
    for (const v of [1, 2]) {
      const old = readBackup(JSON.parse(JSON.stringify({ ...rows, v })));
      expect(old.ok && old.backup.log).toEqual(rows.log);
    }
  });
});
