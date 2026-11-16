import { type Backup, type Dump, dumpOf, type Facts, hashOf, snapshotOf } from '@/lib/backup';
import type { BackupClient } from '@/lib/backup-api';
import { BACKUP_MESSAGES, createEngine, type Engine, type EngineState, type Kept } from '@/lib/backup-engine';
import type { LogRow, ProgressRow } from '@/lib/db';

/** The server as the migration behaves: one row a user, a write must name the revision it replaces. */
function fakeServer() {
  const rows = new Map<string, { rev: number; device: string; hash: string; doc: unknown; facts: Facts; at: number }>();
  const server = {
    rows,
    offline: false,
    /** Fails every call as the server would for a missing function. */
    broken: false,
    puts: 0,
    heads: 0,
    /** Runs once, just before the next put is applied (another phone slipping in). */
    beforePut: null as null | (() => void),
    client(user: string): BackupClient {
      const headOf = (r: NonNullable<ReturnType<typeof rows.get>>) => ({ rev: r.rev, device: r.device, hash: r.hash, at: r.at, bytes: 1, format: 1, facts: r.facts });
      return {
        rpc: async (fn, args) => {
          if (server.offline) throw new TypeError('Network request failed');
          if (server.broken) return { data: null, error: { code: 'PGRST202', message: 'no function' } };
          const row = rows.get(user);
          if (fn === 'backup_head') {
            server.heads++;
            return { data: row ? headOf(row) : null, error: null };
          }
          if (fn === 'get_backup') return { data: row ? { ...headOf(row), doc: JSON.parse(JSON.stringify(row.doc)) } : null, error: null };
          if (fn === 'put_backup') {
            server.puts++;
            const hook = server.beforePut;
            server.beforePut = null;
            hook?.();
            const now = rows.get(user);
            const a = args as { p_doc: Backup; p_hash: string; p_device: string; p_seen: number; p_sections: number; p_streak: number; p_last_day: string | null };
            if (now && now.rev !== (a.p_seen ?? 0)) return { data: { status: 'stale', head: headOf(now) }, error: null };
            const next = { rev: (now?.rev ?? 0) + 1, device: a.p_device, hash: a.p_hash, doc: JSON.parse(JSON.stringify(a.p_doc)), facts: { sections: a.p_sections, streak: a.p_streak, lastDay: a.p_last_day }, at: 1000 + server.puts };
            rows.set(user, next);
            return { data: { status: 'ok', head: headOf(next) }, error: null };
          }
          return { data: null, error: { message: 'unknown' } };
        },
      };
    },
  };
  return server;
}

const progress = (to: number): ProgressRow[] => Array.from({ length: to }, (_, i) => ({ ayah_id: i + 1, state: 2 as const, strength: 0.9, last_reviewed_at: 1, memorized_at: 1, updated_at: 1 }));
const entry = (at: number): LogRow => ({ day: '2026-11-16', kind: 'old', title: 'Al-Mulk', rating: 'solid', noor: 40, at });
const FRESH: Dump = { progress: [], log: [], plans: [], settings: [] };
const setUp = (ayahs: number, recitations: number): Dump => ({
  progress: progress(ayahs),
  log: Array.from({ length: recitations }, (_, i) => entry(i + 1)),
  plans: [],
  settings: [{ key: 'onboarded', value: '1' }],
});

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise<void>((resolve) => setImmediate(() => resolve()));
};

type Phone = { engine: Engine; dump: Dump; kept: Kept; states: EngineState[]; restores: number; failRestore: boolean; recite: () => void; signIn: (user: string) => Engine };

/** A phone: its data, what it remembers, and an engine per sign-in. Timers never fire by themselves: `flush` drives it. */
function phone(server: ReturnType<typeof fakeServer>, device: string, start: Dump): Phone {
  const self: Phone = {
    engine: null as unknown as Engine,
    dump: start,
    kept: { device, lineage: null, deferred: null },
    states: [],
    restores: 0,
    failRestore: false,
    recite() {
      self.dump = { ...self.dump, log: [...self.dump.log, entry(self.dump.log.length + 1 + device.charCodeAt(6) * 1000)] };
    },
    signIn(user: string) {
      self.engine?.stop();
      self.engine = createEngine({
        user,
        client: server.client(user),
        storage: { read: () => self.kept, write: (kept) => (self.kept = kept) },
        local: async () => ({
          backup: snapshotOf(self.dump, { at: 5, device }),
          facts: { sections: self.dump.progress.length, streak: self.dump.log.length, lastDay: self.dump.log.length ? '2026-11-16' : null },
        }),
        restore: async (backup) => {
          if (self.failRestore) throw new Error('disk full');
          self.restores++;
          self.dump = dumpOf(backup);
        },
        now: () => 777,
        onState: (state) => self.states.push(state),
        timers: { set: () => 0, clear: () => {} },
      });
      return self.engine;
    },
  };
  return self;
}

const hashOfPhone = (p: Phone) => hashOf(snapshotOf(p.dump, { at: 0, device: 'x' }));

describe('a first backup', () => {
  it('goes up once the phone is set up, and not before', async () => {
    const server = fakeServer();
    const a = phone(server, 'phone-aaaa', FRESH);
    a.signIn('u1').flush();
    await settle();
    expect(server.puts).toBe(0);
    expect(a.engine.state).toMatchObject({ status: 'idle', prompt: null, checked: true });
    a.dump = setUp(10, 0);
    a.engine.flush();
    await settle();
    expect(server.rows.get('u1')).toMatchObject({ rev: 1, device: 'phone-aaaa', hash: hashOfPhone(a), facts: { sections: 10 } });
    expect(a.engine.state).toMatchObject({ status: 'saved', lastBackupAt: 777 });
    expect(a.kept.lineage).toEqual({ user: 'u1', rev: 1, hash: hashOfPhone(a), at: 777 });
  });

  it('uploads again only when the content changed', async () => {
    const server = fakeServer();
    const a = phone(server, 'phone-aaaa', setUp(10, 1));
    a.signIn('u1').flush();
    await settle();
    a.engine.flush();
    await settle();
    expect(server.puts).toBe(1);
    a.recite();
    a.engine.flush();
    await settle();
    expect(server.puts).toBe(2);
    expect(server.rows.get('u1')!.rev).toBe(2);
  });

  it('a change with nothing new asks the server nothing', async () => {
    const server = fakeServer();
    const a = phone(server, 'phone-aaaa', setUp(10, 1));
    a.signIn('u1').flush();
    await settle();
    const heads = server.heads;
    // A poke's timer never fires here; run what it would run by flushing after clearing the look.
    a.engine.poke();
    await settle();
    expect(server.heads).toBe(heads);
  });
});

describe('a fresh phone and a backup on the account', () => {
  async function scene(start: Dump = FRESH) {
    const server = fakeServer();
    const old = phone(server, 'phone-aaaa', setUp(40, 3));
    old.signIn('u1').flush();
    await settle();
    const fresh = phone(server, 'phone-bbbb', start);
    fresh.signIn('u1').flush();
    await settle();
    return { server, old, fresh };
  }

  it('offers the restore, with what the backup holds, and uploads nothing', async () => {
    const { server, fresh } = await scene();
    expect(fresh.engine.state).toMatchObject({
      status: 'waiting',
      open: true,
      prompt: { kind: 'restore', remote: { sections: 40, streak: 3, lastDay: '2026-11-16' }, local: { sections: 0 }, rev: 1 },
    });
    expect(server.puts).toBe(1);
  });

  it('restores on yes: the phone holds the backup and follows it', async () => {
    const { server, old, fresh } = await scene();
    expect(await fresh.engine.answer('account')).toEqual({ ok: true, value: true });
    expect(fresh.dump).toEqual(old.dump);
    expect(fresh.engine.state).toMatchObject({ status: 'saved', prompt: null, open: false });
    fresh.engine.flush();
    await settle();
    // Identical content: nothing to send.
    expect(server.puts).toBe(1);
    fresh.recite();
    fresh.engine.flush();
    await settle();
    expect(server.rows.get('u1')).toMatchObject({ rev: 2, device: 'phone-bbbb' });
  });

  it('just set up with nothing recited is still an offer', async () => {
    const { fresh } = await scene(setUp(5, 0));
    expect(fresh.engine.state.prompt).toMatchObject({ kind: 'restore' });
  });

  it('"Not now" uploads nothing, is not raised again by itself, and becomes the two-way question once they recite', async () => {
    const { server, fresh } = await scene(setUp(5, 0));
    await fresh.engine.answer('later');
    expect(fresh.engine.state).toMatchObject({ status: 'waiting', open: false });
    fresh.engine.flush();
    await settle();
    expect(fresh.engine.state).toMatchObject({ status: 'waiting', open: false });
    expect(server.puts).toBe(1);
    // A new sign-in session on the same phone does not nag either.
    fresh.signIn('u1').flush();
    await settle();
    expect(fresh.engine.state).toMatchObject({ status: 'waiting', open: false, prompt: { kind: 'restore' } });
    // But it can be opened.
    fresh.engine.review();
    expect(fresh.engine.state.open).toBe(true);
    await fresh.engine.answer('later');
    fresh.recite();
    fresh.engine.flush();
    await settle();
    expect(fresh.engine.state).toMatchObject({ status: 'waiting', open: true, prompt: { kind: 'conflict', why: 'different' } });
    expect(server.puts).toBe(1);
  });

  it('a restore that cannot be saved changes nothing and says so', async () => {
    const { fresh } = await scene();
    fresh.failRestore = true;
    expect(await fresh.engine.answer('account')).toEqual({ ok: false, offline: false, message: BACKUP_MESSAGES.restoreFailed });
    expect(fresh.dump).toEqual(FRESH);
    expect(fresh.kept.lineage).toBeNull();
    expect(fresh.engine.state).toMatchObject({ status: 'waiting', open: true, prompt: { kind: 'restore' }, busy: false });
  });

  it('a backup from a newer version of the app is refused and the phone left alone', async () => {
    const { server, fresh } = await scene(setUp(5, 2));
    (server.rows.get('u1')!.doc as { v: number }).v = 99;
    const before = fresh.dump;
    expect(await fresh.engine.answer('account')).toMatchObject({ ok: false, message: BACKUP_MESSAGES.newer });
    expect(fresh.dump).toBe(before);
    expect(fresh.restores).toBe(0);
    server.rows.get('u1')!.doc = 'rubbish';
    expect(await fresh.engine.answer('account')).toMatchObject({ ok: false, message: BACKUP_MESSAGES.unreadable });
    expect(fresh.dump).toBe(before);
  });
});

describe('a phone with progress and a different backup', () => {
  async function scene() {
    const server = fakeServer();
    const a = phone(server, 'phone-aaaa', setUp(40, 3));
    a.signIn('u1').flush();
    await settle();
    const b = phone(server, 'phone-bbbb', setUp(7, 2));
    b.signIn('u1').flush();
    await settle();
    return { server, a, b };
  }

  it('asks once, describing both sides, and uploads nothing until answered', async () => {
    const { server, b } = await scene();
    expect(b.engine.state).toMatchObject({
      status: 'waiting',
      open: true,
      prompt: { kind: 'conflict', why: 'different', local: { sections: 7, streak: 2 }, remote: { sections: 40, streak: 3 } },
    });
    b.recite();
    b.engine.flush();
    await settle();
    b.engine.poke();
    await settle();
    expect(server.puts).toBe(1);
    expect(server.rows.get('u1')!.device).toBe('phone-aaaa');
  });

  it('"keep this phone" makes it the backup', async () => {
    const { server, b } = await scene();
    expect(await b.engine.answer('phone')).toEqual({ ok: true, value: true });
    expect(server.rows.get('u1')).toMatchObject({ rev: 2, device: 'phone-bbbb', hash: hashOfPhone(b) });
    expect(b.engine.state).toMatchObject({ status: 'saved', prompt: null });
    expect(b.restores).toBe(0);
  });

  it('"use the account" replaces the phone’s and uploads nothing', async () => {
    const { server, a, b } = await scene();
    expect(await b.engine.answer('account')).toEqual({ ok: true, value: true });
    expect(b.dump).toEqual(a.dump);
    expect(server.puts).toBe(1);
  });

  it('keeping the phone while offline leaves the question standing', async () => {
    const { server, b } = await scene();
    server.offline = true;
    expect(await b.engine.answer('phone')).toMatchObject({ ok: false, message: BACKUP_MESSAGES.offline });
    expect(b.engine.state).toMatchObject({ status: 'waiting', open: true, prompt: { kind: 'conflict' } });
    server.offline = false;
    expect(await b.engine.answer('phone')).toEqual({ ok: true, value: true });
  });

  it('if the account changes again while they choose, they are asked again rather than overwriting it', async () => {
    const { server, a, b } = await scene();
    server.beforePut = () => {
      const row = server.rows.get('u1')!;
      server.rows.set('u1', { ...row, rev: row.rev + 1, hash: 'ffffffffffffffff', device: a.kept.device });
    };
    expect(await b.engine.answer('phone')).toMatchObject({ ok: false, message: BACKUP_MESSAGES.changed });
    expect(server.rows.get('u1')).toMatchObject({ rev: 2, hash: 'ffffffffffffffff' });
    expect(b.engine.state).toMatchObject({ status: 'waiting', open: true, prompt: { rev: 2 } });
  });
});

describe('two phones used in turn', () => {
  it('each asks before overwriting what the other wrote, and follows after choosing', async () => {
    const server = fakeServer();
    const a = phone(server, 'phone-aaaa', setUp(40, 3));
    a.signIn('u1').flush();
    await settle();
    const b = phone(server, 'phone-bbbb', FRESH);
    b.signIn('u1').flush();
    await settle();
    await b.engine.answer('account');
    b.recite();
    b.engine.flush();
    await settle();
    expect(server.rows.get('u1')).toMatchObject({ rev: 2, device: 'phone-bbbb' });

    // Back on the first phone, which recites before it has looked.
    a.recite();
    a.engine.poke();
    a.engine.flush();
    await settle();
    expect(a.engine.state).toMatchObject({ status: 'waiting', open: true, prompt: { kind: 'conflict', why: 'newer' } });
    expect(server.rows.get('u1')).toMatchObject({ rev: 2, device: 'phone-bbbb' });
    await a.engine.answer('account');
    expect(a.dump).toEqual(b.dump);
    a.recite();
    a.engine.flush();
    await settle();
    expect(server.rows.get('u1')).toMatchObject({ rev: 3, device: 'phone-aaaa' });

    // And the second, which changed nothing meanwhile, still asks: nothing is replaced unasked.
    b.engine.flush();
    await settle();
    expect(b.engine.state).toMatchObject({ status: 'waiting', prompt: { why: 'newer' } });
    expect(b.restores).toBe(1);
  });

  it('a write that loses a race is not forced through', async () => {
    const server = fakeServer();
    const a = phone(server, 'phone-aaaa', setUp(40, 3));
    a.signIn('u1').flush();
    await settle();
    a.recite();
    server.beforePut = () => {
      const row = server.rows.get('u1')!;
      server.rows.set('u1', { ...row, rev: row.rev + 1, hash: 'eeeeeeeeeeeeeeee', device: 'phone-bbbb' });
    };
    a.engine.flush();
    await settle();
    expect(server.rows.get('u1')).toMatchObject({ rev: 2, device: 'phone-bbbb' });
    expect(a.engine.state).toMatchObject({ status: 'waiting', prompt: { why: 'newer', rev: 2 } });
  });

  it('this phone’s own write whose answer was lost is carried on from', async () => {
    const server = fakeServer();
    const a = phone(server, 'phone-aaaa', setUp(40, 3));
    a.signIn('u1').flush();
    await settle();
    // The server took a write the phone never heard back about.
    const row = server.rows.get('u1')!;
    server.rows.set('u1', { ...row, rev: 2, hash: 'dddddddddddddddd' });
    a.recite();
    a.engine.flush();
    await settle();
    expect(server.rows.get('u1')).toMatchObject({ rev: 3, hash: hashOfPhone(a) });
    expect(a.engine.state.status).toBe('saved');
  });
});

describe('signing out and someone else signing in', () => {
  it('the phone’s data stays, and the next account is asked rather than overwritten or mixed', async () => {
    const server = fakeServer();
    const a = phone(server, 'phone-aaaa', setUp(40, 3));
    a.signIn('u1').flush();
    await settle();
    // The second person already has a backup from their own phone.
    const theirs = phone(server, 'phone-cccc', setUp(9, 9));
    theirs.signIn('u2').flush();
    await settle();
    const before = a.dump;
    a.signIn('u2').flush();
    await settle();
    expect(a.dump).toBe(before);
    expect(a.engine.state).toMatchObject({ status: 'waiting', prompt: { kind: 'conflict', why: 'different', remote: { sections: 9 } } });
    expect(server.rows.get('u2')!.device).toBe('phone-cccc');
    expect(server.rows.get('u1')!.device).toBe('phone-aaaa');
    // Back to the first account without having answered: it carries on as before.
    a.signIn('u1').flush();
    await settle();
    expect(a.engine.state).toMatchObject({ status: 'saved', prompt: null });
  });

  it('an account with no backup takes this phone’s', async () => {
    const server = fakeServer();
    const a = phone(server, 'phone-aaaa', setUp(40, 3));
    a.signIn('u1').flush();
    await settle();
    a.signIn('u3').flush();
    await settle();
    expect(server.rows.get('u3')).toMatchObject({ rev: 1, device: 'phone-aaaa' });
    // Having followed u3, the phone is a stranger to u1's backup again only if it differs.
    a.signIn('u1').flush();
    await settle();
    expect(a.engine.state).toMatchObject({ status: 'saved', prompt: null });
  });

  it('a stopped engine does nothing more', async () => {
    const server = fakeServer();
    const a = phone(server, 'phone-aaaa', setUp(40, 3));
    const engine = a.signIn('u1');
    engine.stop();
    engine.flush();
    await settle();
    expect(server.puts).toBe(0);
    expect(a.states).toHaveLength(0);
  });
});

describe('failures', () => {
  it('offline: an error that says it will retry, and nothing lost', async () => {
    const server = fakeServer();
    server.offline = true;
    const a = phone(server, 'phone-aaaa', setUp(40, 3));
    a.signIn('u1').flush();
    await settle();
    expect(a.engine.state).toMatchObject({ status: 'error', error: BACKUP_MESSAGES.offline });
    server.offline = false;
    a.engine.flush();
    await settle();
    expect(a.engine.state).toMatchObject({ status: 'saved', error: null });
  });

  it('a server without the backup functions is an error, not a crash', async () => {
    const server = fakeServer();
    server.broken = true;
    const a = phone(server, 'phone-aaaa', setUp(40, 3));
    a.signIn('u1').flush();
    await settle();
    expect(a.engine.state).toMatchObject({ status: 'error', error: BACKUP_MESSAGES.failed });
  });
});

describe('restore asked for by hand', () => {
  it('says when there is nothing, or nothing different', async () => {
    const server = fakeServer();
    const a = phone(server, 'phone-aaaa', setUp(40, 3));
    a.signIn('u1');
    expect(await a.engine.restore()).toEqual({ ok: true, value: 'none' });
    a.engine.flush();
    await settle();
    expect(await a.engine.restore()).toEqual({ ok: true, value: 'same' });
  });

  it('raises the choice, holds uploads while it is open, and "Not now" goes back to backing up', async () => {
    const server = fakeServer();
    const a = phone(server, 'phone-aaaa', setUp(40, 3));
    a.signIn('u1').flush();
    await settle();
    a.recite();
    expect(await a.engine.restore()).toEqual({ ok: true, value: 'asked' });
    expect(a.engine.state).toMatchObject({ open: true, prompt: { kind: 'conflict', why: 'asked', remote: { streak: 3 }, local: { streak: 4 } } });
    a.engine.flush();
    await settle();
    expect(server.puts).toBe(1);
    const recited = a.dump;
    await a.engine.answer('account');
    expect(a.dump).not.toEqual(recited);
    expect(a.dump.log).toHaveLength(3);

    a.recite();
    await a.engine.restore();
    await a.engine.answer('later');
    expect(a.engine.state).toMatchObject({ status: 'saved', prompt: null });
    a.engine.flush();
    await settle();
    expect(server.rows.get('u1')).toMatchObject({ rev: 2, hash: hashOfPhone(a) });
  });
});
