/**
 * Backup: the real engine (lib/backup-engine) and the real document
 * (lib/backup `snapshotOf`) against the real `put_backup` / `backup_head` /
 * `get_backup`, in the scenarios the engine's unit tests describe against a
 * fake server: a first upload, a restore on a fresh phone, two phones, a write
 * that lost a race, too much to back up.
 */
import { type Backup, bytesOf, type Dump, dumpOf, type Facts, hashOf, MAX_BACKUP_BYTES, readBackup, snapshotOf, wireOf } from '@/lib/backup';
import { getBackup, getHead, putBackup } from '@/lib/backup-api';
import { BACKUP_MESSAGES, createEngine, type Engine, type EngineState, type Kept } from '@/lib/backup-engine';
import type { LogRow, ProgressRow } from '@/lib/db';
import { deleteAccountRow } from '@/lib/account-api';
import * as api from '@/lib/social/api';
import { dayKey } from '@/lib/strength';
import { juz, memorizedRows } from '@/lib/testing';

import { admin, calls, clientWith, ok, type Person, person } from './harness';

const TODAY = dayKey(Date.now());
const entry = (at: number, title = 'Al-Mulk'): LogRow => ({ day: TODAY, kind: 'old', title, rating: 'solid', noor: 40, at });
const FRESH: Dump = { progress: [], log: [], plans: [], settings: [] };

/** A phone set up with this much memorized and this many recitations. */
function setUp(juzKept: number[], recitations: number): Dump {
  return {
    progress: juzKept.flatMap((n) => memorizedRows({ ranges: [juz(n)], strength: 0.9, reviewedDaysAgo: 2, learnedDaysAgo: 30 }, 1_800_000_000_000)),
    log: Array.from({ length: recitations }, (_, i) => entry(1_800_000_000_000 + i)),
    plans: [{ day: TODAY, json: JSON.stringify([{ id: 'old', done: true }]) }],
    settings: [{ key: 'onboarded', value: '1' }, { key: 'plan_settings', value: '{"minutes":30}' }, { key: 'appearance', value: 'dark' }],
  };
}

type Phone = { engine: Engine; dump: Dump; kept: Kept; states: EngineState[]; restores: number; recite: () => void; signIn: (who: Person) => Engine };

/** A phone as state/backup.tsx builds one: its data, what it remembers, and an engine per sign-in on the real client. */
function phone(device: string, start: Dump): Phone {
  const self: Phone = {
    engine: null as unknown as Engine,
    dump: start,
    kept: { device, lineage: null, deferred: null },
    states: [],
    restores: 0,
    recite() {
      self.dump = { ...self.dump, log: [...self.dump.log, entry(Date.now() + self.dump.log.length, `Recited on ${device}`)] };
    },
    signIn(who: Person) {
      self.engine?.stop();
      self.engine = createEngine({
        user: who.id,
        client: who.backup,
        storage: { read: () => self.kept, write: (kept) => (self.kept = kept) },
        local: async () => ({ backup: snapshotOf(self.dump, { at: Date.now(), device }), facts: factsOf(self.dump) }),
        restore: async (backup) => {
          self.restores++;
          self.dump = dumpOf(backup);
        },
        now: () => Date.now(),
        onState: (state) => self.states.push(state),
        // Timers never fire by themselves: `flush` drives it, as the app does on coming to the front.
        timers: { set: () => 0, clear: () => {} },
      });
      return self.engine;
    },
  };
  return self;
}

const factsOf = (dump: Dump): Facts => ({ sections: Math.min(556, Math.floor(dump.progress.length / 11)), streak: Math.min(dump.log.length, 50), lastDay: dump.log.length ? TODAY : null });
const hashOfPhone = (p: Phone) => hashOf(snapshotOf(p.dump, { at: 0, device: 'x' }));

/** Lets the engine's queue run to rest: until it is neither saving nor busy and no request is in the air. */
async function go(p: Phone, how: 'flush' | 'none' = 'flush'): Promise<EngineState> {
  if (how === 'flush') p.engine.flush();
  let quiet = 0;
  let sent = calls.length;
  for (let i = 0; i < 400 && quiet < 6; i++) {
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
    const s = p.engine.state;
    if (s.status === 'saving' || s.busy || p.engine.state !== s || calls.length !== sent) quiet = 0;
    else quiet++;
    sent = calls.length;
  }
  return p.engine.state;
}

const head = async (who: Person) => ok(await getHead(who.backup));

describe('a first backup', () => {
  it('goes up once the phone is set up, and not before', async () => {
    const who = await person('First Backup');
    const a = phone('phone-aaaa', FRESH);
    a.signIn(who);
    expect(await go(a)).toMatchObject({ status: 'idle', prompt: null, checked: true });
    expect(await head(who)).toBeNull();
    expect(ok(await getBackup(who.backup))).toBeNull();

    a.dump = setUp([30], 0);
    const before = Date.now();
    expect(await go(a)).toMatchObject({ status: 'saved', error: null, prompt: null });
    const h = await head(who);
    expect(h).toMatchObject({ rev: 1, device: 'phone-aaaa', hash: hashOfPhone(a), facts: factsOf(a.dump) });
    // The server's own clock, in milliseconds.
    expect(Math.abs(h!.at - before)).toBeLessThan(60_000);
    expect(a.kept.lineage).toMatchObject({ user: who.id, rev: 1, hash: hashOfPhone(a) });
  });

  it('uploads again only when the content changed, and asks nothing when it has not', async () => {
    const who = await person('Second Backup');
    const a = phone('phone-aaaa', setUp([30], 1));
    a.signIn(who);
    await go(a);
    calls.length = 0;
    await go(a);
    // Coming to the front looks at the account once; nothing is written.
    expect(calls).toEqual(['backup_head']);
    calls.length = 0;
    a.engine.poke();
    await go(a, 'none');
    expect(calls).toEqual([]);

    a.recite();
    calls.length = 0;
    expect(await go(a)).toMatchObject({ status: 'saved' });
    expect(calls).toEqual(['backup_head', 'put_backup']);
    expect(await head(who)).toMatchObject({ rev: 2, hash: hashOfPhone(a) });
  });

  it('the phone’s own settings never leave it', async () => {
    const who = await person('Local Settings');
    const a = phone('phone-aaaa', setUp([30], 1));
    a.signIn(who);
    await go(a);
    const got = ok(await getBackup(who.backup));
    expect(JSON.stringify(got?.doc)).not.toContain('appearance');
    expect(JSON.stringify(got?.doc)).toContain('plan_settings');
  });
});

describe('a fresh phone and a backup on the account', () => {
  it('restores by itself: the phone holds the backup and follows it, with no question', async () => {
    const who = await person('Restores');
    const old = phone('phone-old1', setUp([30, 29], 3));
    old.signIn(who);
    await go(old);

    const fresh = phone('phone-new1', FRESH);
    fresh.signIn(who);
    const state = await go(fresh);
    expect(state).toMatchObject({ status: 'saved', prompt: null, error: null });
    expect(fresh.restores).toBe(1);
    // Everything that travels is there, exactly; the old phone's theme is not.
    const travelled = (d: Dump) => ({ ...d, settings: d.settings.filter((s) => s.key !== 'appearance') });
    expect(fresh.dump.progress).toEqual([...old.dump.progress].sort((x, y) => x.ayah_id - y.ayah_id));
    expect(fresh.dump.log).toEqual(old.dump.log);
    expect(fresh.dump.plans).toEqual(old.dump.plans);
    expect(fresh.dump.settings).toEqual(travelled(old.dump).settings);
    expect(hashOfPhone(fresh)).toBe(hashOfPhone(old));
    // Nothing was written by the restore.
    expect(await head(who)).toMatchObject({ rev: 1, device: 'phone-old1' });
    // The new phone recites: it now writes over the backup it took.
    fresh.recite();
    await go(fresh);
    expect(await head(who)).toMatchObject({ rev: 2, device: 'phone-new1', hash: hashOfPhone(fresh) });
  });

  it('just set up with nothing recited is replaced by the backup too', async () => {
    const who = await person('Restores Over Setup');
    const old = phone('phone-old1', setUp([30], 2));
    old.signIn(who);
    await go(old);
    const fresh = phone('phone-new1', setUp([1], 0));
    fresh.signIn(who);
    expect(await go(fresh)).toMatchObject({ status: 'saved', prompt: null });
    expect(hashOfPhone(fresh)).toBe(hashOfPhone(old));
  });

  it('a backup from a newer version of the app is refused and the phone left alone', async () => {
    const who = await person('Newer Backup');
    const newer = { ...snapshotOf(setUp([30], 1), { at: 1, device: 'phone-next' }), v: 99 } as Backup;
    expect(ok(await putBackup(who.backup, { backup: newer, hash: 'f'.repeat(16), seen: 0, facts: { sections: 39, streak: 1, lastDay: TODAY } })).status).toBe('ok');
    const fresh = phone('phone-new1', FRESH);
    fresh.signIn(who);
    expect(await go(fresh)).toMatchObject({ status: 'error', error: BACKUP_MESSAGES.newer });
    expect(fresh.restores).toBe(0);
    expect(await head(who)).toMatchObject({ rev: 1, device: 'phone-next' });
  });
});

describe('a phone with progress and a different backup', () => {
  const scene = async () => {
    const who = await person('Conflict');
    const a = phone('phone-aaaa', setUp([30, 29], 5));
    a.signIn(who);
    await go(a);
    const b = phone('phone-bbbb', setUp([1], 2));
    b.signIn(who);
    const state = await go(b);
    return { who, a, b, state };
  };

  it('asks once, describing both sides, and uploads nothing until answered', async () => {
    const { who, a, b, state } = await scene();
    expect(state).toMatchObject({ status: 'waiting', open: true, prompt: { kind: 'conflict', why: 'different', rev: 1, local: factsOf(b.dump), remote: factsOf(a.dump) } });
    expect(Math.abs(state.prompt!.remoteAt - Date.now())).toBeLessThan(60_000);
    b.recite();
    await go(b);
    expect(await head(who)).toMatchObject({ rev: 1, device: 'phone-aaaa' });
  });

  it('"keep this phone" makes it the backup', async () => {
    const { who, b } = await scene();
    expect(await b.engine.answer('phone')).toEqual({ ok: true, value: true });
    expect(b.engine.state).toMatchObject({ status: 'saved', prompt: null });
    expect(await head(who)).toMatchObject({ rev: 2, device: 'phone-bbbb', hash: hashOfPhone(b), facts: factsOf(b.dump) });
  });

  it('"use the account" replaces the phone’s and uploads nothing', async () => {
    const { who, a, b } = await scene();
    expect(await b.engine.answer('account')).toEqual({ ok: true, value: true });
    expect(hashOfPhone(b)).toBe(hashOfPhone(a));
    expect(b.engine.state).toMatchObject({ status: 'saved', prompt: null });
    expect(await head(who)).toMatchObject({ rev: 1, device: 'phone-aaaa' });
  });

  it('"not now" puts it off, and it is not raised again for the same backup', async () => {
    const { b } = await scene();
    expect(await b.engine.answer('later')).toEqual({ ok: true, value: true });
    expect(b.engine.state).toMatchObject({ status: 'waiting', open: false });
    expect(await go(b)).toMatchObject({ status: 'waiting', open: false });
  });

  it('if the account changes again while they choose, they are asked again rather than overwriting it', async () => {
    const { who, a, b } = await scene();
    a.recite();
    await go(a);
    expect(await head(who)).toMatchObject({ rev: 2 });
    // B answers the question it was shown, about revision 1.
    const answer = await b.engine.answer('phone');
    expect(answer).toEqual({ ok: false, offline: false, message: BACKUP_MESSAGES.changed });
    expect(b.engine.state.prompt).toMatchObject({ kind: 'conflict', rev: 2 });
    expect(await head(who)).toMatchObject({ rev: 2, device: 'phone-aaaa', hash: hashOfPhone(a) });
  });
});

describe('two phones used in turn', () => {
  it('the one with nothing unsaved follows by itself; the one with unsaved recitations asks first', async () => {
    const who = await person('Two Phones');
    const a = phone('phone-aaaa', setUp([30], 2));
    a.signIn(who);
    await go(a);
    const b = phone('phone-bbbb', FRESH);
    b.signIn(who);
    await go(b);
    expect(hashOfPhone(b)).toBe(hashOfPhone(a));

    // B recites and backs up; A, untouched since its own backup, follows without a question.
    b.recite();
    await go(b);
    expect(await head(who)).toMatchObject({ rev: 2, device: 'phone-bbbb' });
    expect(await go(a)).toMatchObject({ status: 'saved', prompt: null });
    expect(a.restores).toBe(1);
    expect(hashOfPhone(a)).toBe(hashOfPhone(b));

    // Both recite apart; B is first to back up, so A must ask.
    a.recite();
    b.recite();
    await go(b);
    const asked = await go(a);
    expect(asked).toMatchObject({ status: 'waiting', prompt: { kind: 'conflict', why: 'newer', rev: 3 } });
    expect(await head(who)).toMatchObject({ rev: 3, device: 'phone-bbbb', hash: hashOfPhone(b) });
  });

  it('a write that names an old revision is refused and answered with what is there', async () => {
    const who = await person('Stale Write');
    const first = snapshotOf(setUp([30], 1), { at: 1, device: 'phone-aaaa' });
    const second = snapshotOf(setUp([30], 2), { at: 2, device: 'phone-bbbb' });
    const facts = { sections: 39, streak: 1, lastDay: TODAY };
    expect(ok(await putBackup(who.backup, { backup: first, hash: hashOf(first), seen: 0, facts }))).toMatchObject({ status: 'ok', head: { rev: 1 } });
    // A second "first" backup, and a write over a revision that never was: both stale, nothing saved.
    expect(ok(await putBackup(who.backup, { backup: second, hash: hashOf(second), seen: 0, facts }))).toMatchObject({ status: 'stale', head: { rev: 1, device: 'phone-aaaa', hash: hashOf(first) } });
    expect(ok(await putBackup(who.backup, { backup: second, hash: hashOf(second), seen: 7, facts }))).toMatchObject({ status: 'stale', head: { rev: 1 } });
    expect(ok(await putBackup(who.backup, { backup: second, hash: hashOf(second), seen: 1, facts }))).toMatchObject({ status: 'ok', head: { rev: 2, device: 'phone-bbbb' } });
    expect(ok(await getBackup(who.backup))?.head).toMatchObject({ rev: 2, hash: hashOf(second) });
  });

  it('two phones writing at the same moment: exactly one wins, the other is told', async () => {
    const who = await person('Racing Phones');
    const facts = { sections: 39, streak: 1, lastDay: TODAY };
    const docs = ['phone-aaaa', 'phone-bbbb', 'phone-cccc', 'phone-dddd'].map((device, i) => snapshotOf(setUp([30], i + 1), { at: i, device }));
    const answers = await Promise.all(docs.map((backup) => putBackup(who.backup, { backup, hash: hashOf(backup), seen: 0, facts })));
    const statuses = answers.map((a) => ok(a).status).sort();
    expect(statuses).toEqual(['ok', 'stale', 'stale', 'stale']);
    expect(await head(who)).toMatchObject({ rev: 1 });
  });

  it('the engine, losing a race between its look and its write, asks rather than forcing it', async () => {
    const who = await person('Engine Race');
    const a = phone('phone-aaaa', setUp([30], 2));
    a.signIn(who);
    await go(a);
    a.recite();
    // Another phone writes between A's look at the account and A's write: slipped in on the wire.
    const other = snapshotOf(setUp([29], 9), { at: 5, device: 'phone-zzzz' });
    const racing: typeof who.backup = {
      rpc: (fn, args) => {
        if (fn !== 'put_backup') return who.backup.rpc(fn, args);
        return putBackup(who.backup, { backup: other, hash: hashOf(other), seen: 1, facts: { sections: 22, streak: 9, lastDay: TODAY } }).then(() => who.backup.rpc(fn, args));
      },
    };
    a.engine.stop();
    a.engine = createEngine({
      user: who.id, client: racing, storage: { read: () => a.kept, write: (kept) => (a.kept = kept) },
      local: async () => ({ backup: snapshotOf(a.dump, { at: Date.now(), device: 'phone-aaaa' }), facts: factsOf(a.dump) }),
      restore: async () => {}, now: () => Date.now(), onState: () => {}, timers: { set: () => 0, clear: () => {} },
    });
    const state = await go(a);
    expect(state).toMatchObject({ status: 'waiting', prompt: { kind: 'conflict', why: 'newer', rev: 2 } });
    expect(await head(who)).toMatchObject({ rev: 2, device: 'phone-zzzz', hash: hashOf(other) });
  });
});

describe('signing out and someone else signing in', () => {
  it('the phone’s data stays, and the next account is asked rather than overwritten or mixed', async () => {
    const one = await person('Account One');
    const two = await person('Account Two');
    const theirs = phone('phone-two2', setUp([1, 2], 4));
    theirs.signIn(two);
    await go(theirs);

    const shared = phone('phone-aaaa', setUp([30], 3));
    shared.signIn(one);
    await go(shared);
    shared.signIn(two);
    const state = await go(shared);
    expect(state).toMatchObject({ status: 'waiting', prompt: { kind: 'conflict', why: 'different' } });
    expect(await head(two)).toMatchObject({ rev: 1, device: 'phone-two2' });
    expect(await head(one)).toMatchObject({ rev: 1, device: 'phone-aaaa' });
  });

  it('nobody reads or writes another account’s backup', async () => {
    const one = await person('Private One');
    const two = await person('Private Two');
    const a = phone('phone-aaaa', setUp([30], 3));
    a.signIn(one);
    await go(a);
    expect(await head(two)).toBeNull();
    expect(ok(await getBackup(two.backup))).toBeNull();
    expect((await two.client.from('backups').select('rev').eq('user_id', one.id)).data).toEqual([]);
    expect((await two.client.from('backups').update({ rev: 9 }).eq('user_id', one.id)).error?.code).toBe('42501');
    expect((await two.client.from('backups').delete().eq('user_id', one.id)).error?.code).toBe('42501');
    // Signed out: nothing at all.
    expect((await getHead(clientWith(null))).ok).toBe(false);
    // Sharing has nothing to do with it: off, on, off again, the backup is as it was.
    ok(await api.setSharing(one.social));
    ok(await api.stopSharing(one.social));
    expect(await head(one)).toMatchObject({ rev: 1 });
    // Deleting the account deletes it.
    expect(await deleteAccountRow(one.client)).toEqual({ status: 'ok' });
    expect(admin(`select count(*) from public.backups where user_id = '${one.id}'`)).toBe('0');
  });
});

describe('restore asked for by hand', () => {
  it('says when there is nothing, or nothing different; else raises the choice', async () => {
    const who = await person('Asks To Restore');
    const a = phone('phone-aaaa', setUp([30], 2));
    a.signIn(who);
    expect(await a.engine.restore()).toEqual({ ok: true, value: 'none' });
    await go(a);
    expect(await a.engine.restore()).toEqual({ ok: true, value: 'same' });
    const b = phone('phone-bbbb', setUp([1], 1));
    b.signIn(who);
    expect(await b.engine.restore()).toEqual({ ok: true, value: 'asked' });
    expect(b.engine.state).toMatchObject({ status: 'waiting', open: true, prompt: { kind: 'conflict', why: 'asked', rev: 1 } });
    expect(await b.engine.answer('account')).toEqual({ ok: true, value: true });
    expect(hashOfPhone(b)).toBe(hashOfPhone(a));
  });
});

describe('too much, and not a backup', () => {
  const big = (bytes: number): Dump => ({ ...setUp([30], 1), settings: [{ key: 'onboarded', value: '1' }, { key: 'filler', value: 'x'.repeat(bytes) }] });

  it('over the cap by the phone’s own measure: said at once, nothing sent', async () => {
    const who = await person('Too Big');
    const a = phone('phone-aaaa', big(MAX_BACKUP_BYTES));
    a.signIn(who);
    calls.length = 0;
    expect(await go(a)).toMatchObject({ status: 'error', error: BACKUP_MESSAGES.tooBig });
    expect(calls).toEqual(['backup_head']);
    expect(await head(who)).toBeNull();
  });

  it('just under the cap goes up whole and comes back whole', async () => {
    const who = await person('Nearly Too Big');
    const a = phone('phone-aaaa', big(3_900_000));
    a.signIn(who);
    expect(await go(a)).toMatchObject({ status: 'saved' });
    const got = ok(await getBackup(who.backup));
    const read = readBackup(got?.doc);
    expect(read.ok && hashOf(read.backup)).toBe(hashOfPhone(a));
  });

  it('the server measures the document its own way: a backup the phone thinks fits can still be refused, in the same words', async () => {
    // jsonb is written out with a space after every comma and colon, so many short entries weigh more there than on the phone:
    // in columns (version 3) a row of one-character values is about 20 bytes on the phone and 27 there.
    const who = await person('Too Big For The Server');
    const log: LogRow[] = Array.from({ length: 175_000 }, (_, i) => ({ day: TODAY, kind: 'o', title: 't', rating: 's', noor: 1, at: i }));
    const dump: Dump = { progress: [], log, plans: [], settings: [{ key: 'onboarded', value: '1' }] };
    const backup = snapshotOf(dump, { at: 1, device: 'phone-aaaa' });
    expect(bytesOf(backup)).toBeLessThan(MAX_BACKUP_BYTES);
    const a = phone('phone-aaaa', dump);
    a.signIn(who);
    expect(await go(a)).toMatchObject({ status: 'error', error: BACKUP_MESSAGES.tooBig });
    expect(await head(who)).toBeNull();
  });

  it('what is not a backup document is refused, and so are impossible facts', async () => {
    const who = await person('Not A Backup');
    const good = snapshotOf(setUp([30], 1), { at: 1, device: 'phone-aaaa' });
    const facts = { sections: 39, streak: 1, lastDay: TODAY };
    const put = (backup: unknown, over: Partial<Parameters<typeof putBackup>[1]> = {}) => putBackup(who.backup, { backup: backup as Backup, hash: hashOf(good), seen: 0, facts, ...over });
    expect(ok(await put({ ...good, app: 'other' }))).toEqual({ status: 'bad' });
    expect(ok(await put({ ...good, v: 0 }))).toEqual({ status: 'bad' });
    expect(ok(await put({ ...good, log: 'none' }))).toEqual({ status: 'bad' });
    expect(ok(await put({ ...good, plans: Array.from({ length: 9 }, () => [TODAY, '[]']) }))).toEqual({ status: 'bad' });
    expect(ok(await put({ ...good, device: 'no' }))).toEqual({ status: 'bad' });
    expect(ok(await put(good, { hash: 'not-a-hash' }))).toEqual({ status: 'bad' });
    expect(ok(await put(good, { facts: { ...facts, sections: 557 } }))).toEqual({ status: 'bad' });
    expect(await head(who)).toBeNull();
    expect(ok(await put(good)).status).toBe('ok');
  });
});

describe('the document through jsonb', () => {
  /** A deterministic generator, so a failure can be run again. */
  function rng(seed: number) {
    let s = seed >>> 0;
    return () => {
      s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0;
      return s / 4294967296;
    };
  }

  const TEXTS = [
    'Al-Baqara 142–152', 'سورة البقرة ١٤٢', 'Hizb 3, second quarter', 'An-Naas to Al-Falaq', '🌙✨ noor', 'quote " and \\ backslash', 'tab\tand\nnewline',
    'é ü ñ ç', '{"json":"inside","n":[1,2,3]}', "single ' quote", '‏RTL mark', 'emoji 👨‍👩‍👧 family', '', ' leading and trailing ', 'null', '0', '１２３',
  ];

  function wild(seed: number): Dump {
    const r = rng(seed);
    const pick = <T>(list: T[]) => list[Math.floor(r() * list.length)];
    const progress: ProgressRow[] = [];
    for (let id = 1; id <= 6236; id++) {
      if (r() < 0.45) continue;
      progress.push({
        ayah_id: id,
        state: pick([1, 2, 2, 2] as const),
        // Strengths as arithmetic leaves them: 0.30000000000000004 and friends.
        strength: pick([0.9, 0.95, 1, 0.1 + 0.2, 0.7 * 0.9, r(), 1e-7, 0.123456789012345678]),
        last_reviewed_at: pick([0, 1_800_000_000_000 + Math.floor(r() * 1e9)]),
        memorized_at: pick([0, 1_700_000_000_000 + Math.floor(r() * 1e9)]),
        updated_at: 1_800_000_000_000 + Math.floor(r() * 1e9),
      });
    }
    const log: LogRow[] = Array.from({ length: 800 }, (_, i) => ({
      day: TODAY, kind: pick(['old', 'recent', 'new', 'rescue', 'relearn', 'read']), title: pick(TEXTS), rating: pick(['solid', 'shaky', 'weak', 'read']),
      noor: Math.floor(r() * 500), at: 1_800_000_000_000 + i * 1000 + Math.floor(r() * 3),
    }));
    return {
      progress,
      log,
      plans: [
        { day: '2026-11-15', json: JSON.stringify({ tasks: [{ id: 'old', title: pick(TEXTS), minutes: 12.5, ranges: [{ start: 1, end: 7 }], done: true }] }) },
        { day: '2026-11-16', json: JSON.stringify([{ id: 'new', title: 'سورة الملك', z: 1, a: 2, nested: { b: [1.5, -0, 1e21, 5e-324] } }]) },
      ],
      settings: [
        { key: 'onboarded', value: '1' },
        { key: 'zeta', value: 'last by key' }, { key: 'Alpha', value: 'capitals sort first' }, { key: 'a', value: 'short key' }, { key: 'aa', value: 'longer key' },
        { key: 'khatm', value: JSON.stringify({ completed: 2, current: { position: 300, pace: { by: 'amount', unit: 'juz', count: 1 } } }) },
        { key: 'name', value: pick(TEXTS) }, { key: 'مفتاح', value: 'قيمة' },
        ...TEXTS.map((text, i) => ({ key: `text_${String(i).padStart(2, '0')}`, value: text })),
      ],
    };
  }

  it('a real snapshotOf document comes back from the server identical: order, numbers, every character', async () => {
    const who = await person('Round Trip');
    for (const seed of [1, 2, 3]) {
      const dump = wild(seed);
      const backup = snapshotOf(dump, { at: 1_800_000_123_456, device: `phone-seed${seed}` });
      const put = ok(await putBackup(who.backup, { backup, hash: hashOf(backup), seen: seed - 1, facts: { sections: 100, streak: 7, lastDay: TODAY } }));
      expect(put).toMatchObject({ status: 'ok', head: { rev: seed, hash: hashOf(backup), device: `phone-seed${seed}` } });
      const got = ok(await getBackup(who.backup));
      // As plain JSON: what went up (the log in columns, `wireOf`) is what came down, key for key and value for value.
      expect(got?.doc).toEqual(JSON.parse(JSON.stringify(wireOf(backup))));
      const read = readBackup(got?.doc);
      if (!read.ok) throw new Error(read.reason);
      expect(read.dropped).toBe(0);
      expect(read.backup).toEqual(backup);
      // The fingerprint is taken over the text, so it also proves the order of every array and the form of every number.
      expect(hashOf(read.backup)).toBe(hashOf(backup));
      expect(JSON.stringify(read.backup)).toBe(JSON.stringify(backup));
      // And the rows a restore would write are the rows the phone held (settings that travel).
      const back = dumpOf(read.backup);
      expect(back.progress).toEqual([...dump.progress].sort((a, b) => a.ayah_id - b.ayah_id));
      expect(back.log).toEqual([...dump.log].sort((a, b) => a.at - b.at));
      expect(back.plans).toEqual(dump.plans);
      expect(new Map(back.settings.map((s) => [s.key, s.value]))).toEqual(new Map(dump.settings.map((s) => [s.key, s.value])));
    }
  });

  it('text jsonb cannot hold is cleaned on the phone, so it never stops a backup', async () => {
    const who = await person('Awkward Text');
    const dump: Dump = { ...setUp([30], 0), log: [entry(5, 'cut mid-emoji \ud83c'), entry(6, 'a NUL \u0000 inside'), entry(7, 'lone low \udf19 half')] };
    const a = phone('phone-aaaa', dump);
    a.signIn(who);
    expect(await go(a)).toMatchObject({ status: 'saved', error: null });
    const read = readBackup(ok(await getBackup(who.backup))?.doc);
    expect(read.ok && read.backup.log.map((l) => l[2])).toEqual(['cut mid-emoji ', 'a NUL  inside', 'lone low  half']);
  });
});
