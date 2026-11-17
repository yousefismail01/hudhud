import { mayOpenOver, PUSH_SWITCHES, readPush, readPushSettings, refreshOf, type RegisterFacts, routeOfPush, shouldRegister, tokenLooksRight } from './push';
import {
  chunks,
  EXPO_BATCH,
  type PushDeps,
  type PushMessage,
  readMessages,
  readReceipts,
  readTickets,
  receiptsRequest,
  sendPushes,
  sendRequest,
} from '../../supabase/functions/_shared/push';

const G = '11111111-1111-4111-8111-111111111111';
const U = '22222222-2222-4222-8222-222222222222';

describe('push on the phone: what a notification is', () => {
  test('only the server’s pushes are read', () => {
    expect(readPush({ push: 'p1', kind: 'announcement', group: G, in: 'group' })).toEqual({ kind: 'announcement', group: G, in: 'group', user: null });
    // A local reminder, a test reminder, nothing at all.
    for (const data of [{ url: '/', signature: 'x' }, {}, null, undefined, 'x', 7, { kind: 'announcement', group: G }]) expect(readPush(data)).toBeNull();
    // A kind this build does not know (a newer server): left alone.
    expect(readPush({ push: 'p1', kind: 'leaderboard' })).toBeNull();
  });

  test('ids are UUIDs or nothing', () => {
    const p = readPush({ push: 'p', kind: 'friend', user: '../../settings', group: 'x', in: 'elsewhere' })!;
    expect(p).toEqual({ kind: 'friend', group: null, in: null, user: null });
    expect(readPush({ push: 'p', kind: 'friend', user: U.toUpperCase() })!.user).toBe(U);
  });
});

describe('push on the phone: which screen a tap opens', () => {
  const open = (data: Record<string, unknown>) => routeOfPush(readPush({ push: 'p', ...data })!);

  test('each kind', () => {
    expect(open({ kind: 'announcement', group: G, in: 'group' })).toBe(`/announcements?id=${G}`);
    expect(open({ kind: 'announcement', group: G, in: 'class' })).toBe(`/announcements?id=${G}`);
    expect(open({ kind: 'assignment', group: G, in: 'class' })).toBe(`/class?id=${G}`);
    expect(open({ kind: 'check', group: G, in: 'class' })).toBe(`/class?id=${G}`);
    expect(open({ kind: 'khatm_juz', group: G, in: 'group' })).toBe(`/group?id=${G}`);
    expect(open({ kind: 'khatm_juz', group: G, in: 'class' })).toBe(`/class?id=${G}`);
    expect(open({ kind: 'friend', user: U })).toBe(`/friend?id=${U}`);
    expect(open({ kind: 'friend_request' })).toBe('/community');
  });

  test('an id missing or odd opens Community, never a path from the push', () => {
    for (const kind of ['announcement', 'assignment', 'check', 'khatm_juz', 'friend']) {
      expect(open({ kind })).toBe('/community');
      expect(open({ kind, group: '/dev/bird', user: 'x?y=1', url: '/settings' })).toBe('/community');
    }
  });

  test('never over a recitation, Lock in or reading', () => {
    for (const path of ['/recite', '/focus', '/read', '/recite?task=old']) expect(mayOpenOver(path)).toBe(false);
    for (const path of ['/', '/community', '/group', '/reading-list', '/recited']) expect(mayOpenOver(path)).toBe(true);
  });

  test('what an arriving push makes stale', () => {
    expect(refreshOf(readPush({ push: 'p', kind: 'friend_request' })!)).toEqual({ groups: false, friends: true, group: null });
    expect(refreshOf(readPush({ push: 'p', kind: 'friend', user: U })!)).toEqual({ groups: false, friends: true, group: null });
    expect(refreshOf(readPush({ push: 'p', kind: 'announcement', group: G })!)).toEqual({ groups: true, friends: false, group: G });
    expect(refreshOf(readPush({ push: 'p', kind: 'khatm_juz', group: G })!)).toEqual({ groups: true, friends: false, group: G });
  });
});

describe('push on the phone: when to register', () => {
  const yes: RegisterFacts = { permission: 'granted', userId: U, projectId: 'eas-project', physical: true, expoGo: false, platform: 'ios' };

  test('only with permission already given, signed in, on a real phone, in our own build', () => {
    expect(shouldRegister(yes)).toBe(true);
    expect(shouldRegister({ ...yes, platform: 'android' })).toBe(true);
    // Never a reason to ask: undetermined is simply "not now".
    for (const permission of ['undetermined', 'denied', null] as const) expect(shouldRegister({ ...yes, permission })).toBe(false);
    expect(shouldRegister({ ...yes, userId: null })).toBe(false);
    expect(shouldRegister({ ...yes, projectId: null })).toBe(false);
    expect(shouldRegister({ ...yes, projectId: '' })).toBe(false);
    expect(shouldRegister({ ...yes, physical: false })).toBe(false);
    expect(shouldRegister({ ...yes, expoGo: true })).toBe(false);
    expect(shouldRegister({ ...yes, platform: 'web' })).toBe(false);
  });

  test('an Expo push token and nothing else', () => {
    expect(tokenLooksRight('ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]')).toBe(true);
    expect(tokenLooksRight('ExpoPushToken[abcDEF_123-456:789]')).toBe(true);
    for (const bad of ['', 'ExponentPushToken[]', 'ExponentPushToken[short]', 'a'.repeat(64), null, 7, 'ExponentPushToken[xxxxxxxxxxxx] ']) expect(tokenLooksRight(bad)).toBe(false);
  });

  test('the switches: on unless the server says off', () => {
    expect(readPushSettings({ announcements: true, friends: false, class_work: false, khatm: true })).toEqual({ announcements: true, friends: false, classWork: false, khatm: true });
    for (const odd of [null, undefined, {}, 'x', { friends: 'no' }]) expect(readPushSettings(odd)).toEqual({ announcements: true, friends: true, classWork: true, khatm: true });
    expect(PUSH_SWITCHES.map((s) => s.param)).toEqual(['p_announcements', 'p_friends', 'p_class_work', 'p_khatm']);
  });
});

// ---------------------------------------------------------------------------
// The push-send function's logic (supabase/functions/_shared/push.ts), with
// fetch and the database stood in for: no push is ever sent from here.

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TOKEN = (n: number) => `ExponentPushToken[${String(n).padStart(22, 'x')}]`;
const message = (n: number, device = n): PushMessage => ({ id: ID(n), token: TOKEN(device), title: 'Fajr Circle', body: `Hello ${n}`, data: { kind: 'announcement', group: G, in: 'group' } });

describe('push-send: reading and building', () => {
  test('claimed messages, checked field by field', () => {
    expect(readMessages({ messages: [message(1)] })).toEqual([message(1)]);
    const bad = [null, {}, { ...message(1), id: 'x' }, { ...message(1), token: 'apns-raw' }, { ...message(1), body: '' }, { ...message(1), title: 5 }];
    expect(readMessages({ messages: bad })).toEqual([]);
    for (const odd of [null, undefined, [], { messages: 'x' }]) expect(readMessages(odd)).toEqual([]);
    expect(readMessages({ messages: [{ ...message(1), data: [1] }] })[0].data).toEqual({});
  });

  test('the request to Expo', () => {
    const r = sendRequest([message(1), message(2)]);
    expect(r.url).toBe('https://exp.host/--/api/v2/push/send');
    expect(r.method).toBe('POST');
    expect(r.headers).toEqual({ Accept: 'application/json', 'Content-Type': 'application/json' });
    expect(JSON.parse(r.body)).toEqual([
      { to: TOKEN(1), title: 'Fajr Circle', body: 'Hello 1', data: { kind: 'announcement', group: G, in: 'group', push: ID(1) }, sound: 'default', ttl: 3600, priority: 'high' },
      { to: TOKEN(2), title: 'Fajr Circle', body: 'Hello 2', data: { kind: 'announcement', group: G, in: 'group', push: ID(2) }, sound: 'default', ttl: 3600, priority: 'high' },
    ]);
    // What the phone reads back is what the phone's side understands.
    expect(readPush(JSON.parse(r.body)[0].data)).toEqual({ kind: 'announcement', group: G, in: 'group', user: null });
    expect(sendRequest([message(1)], 'tok').headers.Authorization).toBe('Bearer tok');
    expect(receiptsRequest(['a', 'b'], 'tok')).toMatchObject({ url: 'https://exp.host/--/api/v2/push/getReceipts', body: '{"ids":["a","b"]}' });
  });

  test('batches of a hundred', () => {
    expect(EXPO_BATCH).toBe(100);
    expect(chunks(Array.from({ length: 250 }, (_, i) => i), 100).map((c) => c.length)).toEqual([100, 100, 50]);
    expect(chunks([], 100)).toEqual([]);
  });

  test('tickets, by position', () => {
    const batch = [message(1), message(2), message(3), message(4)];
    const result = readTickets(
      { data: [{ status: 'ok', id: 't1' }, { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } }, { status: 'error', details: { error: 'MessageTooBig' } }] },
      batch,
    );
    expect(result.tickets).toEqual([{ id: 't1', token: TOKEN(1) }]);
    expect(result.dead).toEqual([TOKEN(2)]);
    expect(result.errors).toEqual(['MessageTooBig', 'unknown']);
    // Accepted by the provider, whatever each ticket says: none is sent again.
    expect(result.done).toEqual([ID(1), ID(2), ID(3), ID(4)]);
  });

  test('receipts: answered ones are done, dead devices named, the rest wait', () => {
    const tickets = [{ id: 't1', token: TOKEN(1) }, { id: 't2', token: TOKEN(2) }, { id: 't3', token: TOKEN(3) }, { id: 't4', token: TOKEN(4) }];
    const read = readReceipts({ data: { t1: { status: 'ok' }, t2: { status: 'error', details: { error: 'DeviceNotRegistered' } }, t3: { status: 'error', details: { error: 'InvalidCredentials' } } } }, tickets);
    expect(read).toEqual({ checked: ['t1', 't2', 't3'], dead: [TOKEN(2)], errors: ['InvalidCredentials'] });
    expect(readReceipts(null, tickets)).toEqual({ checked: [], dead: [], errors: [] });
  });
});

describe('push-send: one call of the function', () => {
  type Sent = { url: string; body: unknown; auth?: string };
  function deps(over: {
    secret?: string;
    given?: string | null;
    claims?: PushMessage[][];
    answer?: (sent: Sent, n: number) => { ok: boolean; status: number; body?: unknown } | 'throw';
    due?: { id: string; token: string }[];
    accessToken?: string;
  } = {}) {
    const sent: Sent[] = [];
    const finished: { sent: string[]; retry: string[]; dead: string[]; tickets: { id: string; token: string }[] }[] = [];
    const receipts: { checked: string[]; dead: string[] }[] = [];
    const logs: string[] = [];
    const queue = [...(over.claims ?? [[message(1), message(2)]])];
    let claims = 0;
    const d: PushDeps = {
      secret: 'secret' in over ? over.secret : 's3cret-value',
      given: 'given' in over ? over.given! : 's3cret-value',
      accessToken: over.accessToken,
      http: async (request) => {
        const call = { url: request.url, body: JSON.parse(request.body), auth: request.headers.Authorization };
        sent.push(call);
        const a = over.answer
          ? over.answer(call, sent.length)
          : request.url.endsWith('/send')
            ? { ok: true, status: 200, body: { data: (call.body as unknown[]).map((_, i) => ({ status: 'ok', id: `t${sent.length}-${i}` })) } }
            : { ok: true, status: 200, body: { data: {} } };
        if (a === 'throw') throw new Error('timed out');
        return { ok: a.ok, status: a.status, json: async () => a.body };
      },
      db: {
        claim: async () => {
          claims++;
          return { messages: queue.shift() ?? [] };
        },
        finish: async (s, retry, dead, tickets) => void finished.push({ sent: s, retry, dead, tickets }),
        claimReceipts: async () => over.due ?? [],
        finishReceipts: async (checked, dead) => void receipts.push({ checked, dead }),
      },
      log: (m) => logs.push(m),
    };
    return { d, sent, finished, receipts, logs, claims: () => claims };
  }

  test('shut without a secret; a wrong one reads and sends nothing', async () => {
    const none = deps({ secret: undefined });
    expect(await sendPushes(none.d)).toEqual({ status: 503, body: { sent: 0, reason: 'not_configured' } });
    for (const given of [null, '', 'x', 's3cret-valu', 's3cret-value ']) {
      const t = deps({ given });
      expect(await sendPushes(t.d)).toEqual({ status: 401, body: { sent: 0, reason: 'unauthorized' } });
      expect(t.claims()).toBe(0);
      expect(t.sent).toHaveLength(0);
    }
  });

  test('sends what was claimed, marks it, keeps the tickets, and claims until empty', async () => {
    const t = deps({ claims: [[message(1), message(2)], [message(3)]] });
    expect(await sendPushes(t.d)).toEqual({ status: 200, body: { sent: 3, retry: 0, dead: 0, receipts: 0 } });
    expect(t.sent.map((s) => (s.body as unknown[]).length)).toEqual([2, 1]);
    expect(t.finished[0]).toEqual({ sent: [ID(1), ID(2)], retry: [], dead: [], tickets: [{ id: 't1-0', token: TOKEN(1) }, { id: 't1-1', token: TOKEN(2) }] });
    expect(t.finished[1].sent).toEqual([ID(3)]);
    expect(t.claims()).toBe(3);
  });

  test('nothing waiting: nothing sent', async () => {
    const t = deps({ claims: [[]] });
    expect(await sendPushes(t.d)).toEqual({ status: 200, body: { sent: 0, retry: 0, dead: 0, receipts: 0 } });
    expect(t.sent).toHaveLength(0);
    expect(t.finished).toHaveLength(0);
  });

  test('an announcement to 250 devices is three requests and one mark', async () => {
    const t = deps({ claims: [Array.from({ length: 250 }, (_, i) => message(i + 1))] });
    expect((await sendPushes(t.d)).body.sent).toBe(250);
    expect(t.sent.map((s) => (s.body as unknown[]).length)).toEqual([100, 100, 50]);
    expect(t.finished).toHaveLength(1);
    expect(t.finished[0].sent).toHaveLength(250);
  });

  test('one push, two devices: sent to both, marked once', async () => {
    const t = deps({ claims: [[message(1, 1), message(1, 2)]] });
    expect((await sendPushes(t.d)).body.sent).toBe(1);
    expect((t.sent[0].body as { to: string }[]).map((m) => m.to)).toEqual([TOKEN(1), TOKEN(2)]);
    expect(t.finished[0].sent).toEqual([ID(1)]);
  });

  test('a dead device is reported and its push is still done', async () => {
    const t = deps({ answer: () => ({ ok: true, status: 200, body: { data: [{ status: 'ok', id: 'a' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }] } }) });
    expect(await sendPushes(t.d)).toEqual({ status: 200, body: { sent: 2, retry: 0, dead: 1, receipts: 0 } });
    expect(t.finished[0]).toEqual({ sent: [ID(1), ID(2)], retry: [], dead: [TOKEN(2)], tickets: [{ id: 'a', token: TOKEN(1) }] });
  });

  test('refused outright (429, 5xx): back in line, and no more this call', async () => {
    for (const status of [429, 500, 503]) {
      const t = deps({ claims: [[message(1)], [message(2)]], answer: () => ({ ok: false, status }) });
      expect(await sendPushes(t.d)).toEqual({ status: 200, body: { sent: 0, retry: 1, dead: 0, receipts: 0 } });
      expect(t.finished[0]).toEqual({ sent: [], retry: [ID(1)], dead: [], tickets: [] });
      expect(t.claims()).toBe(1);
    }
  });

  test('a 400 would be refused again: not retried', async () => {
    const t = deps({ answer: () => ({ ok: false, status: 400, body: { errors: [{ code: 'PUSH_TOO_MANY_EXPERIENCE_IDS' }] } }) });
    expect((await sendPushes(t.d)).body).toMatchObject({ sent: 0, retry: 0 });
    expect(t.finished[0]).toEqual({ sent: [], retry: [], dead: [], tickets: [] });
  });

  test('no answer at all: never sent a second time', async () => {
    const t = deps({ answer: () => 'throw' });
    expect((await sendPushes(t.d)).body).toMatchObject({ sent: 0, retry: 0 });
    // Neither sent nor handed back: the claim stays, and the database drops it.
    expect(t.finished[0]).toEqual({ sent: [], retry: [], dead: [], tickets: [] });
    expect(t.logs.join(' ')).toContain('not sent again');
  });

  test('a push in an answered batch and a refused one is done, not retried', async () => {
    const many = [...Array.from({ length: 100 }, (_, i) => message(i + 1)), message(100, 999), message(101)];
    const t = deps({ claims: [many], answer: (s, n) => (n === 1 ? { ok: true, status: 200, body: { data: (s.body as unknown[]).map((_, i) => ({ status: 'ok', id: `k${i}` })) } } : { ok: false, status: 503 }) });
    await sendPushes(t.d);
    expect(t.finished[0].sent).toContain(ID(100));
    expect(t.finished[0].retry).toEqual([ID(101)]);
  });

  test('receipts of earlier sends: dead devices removed, unanswered tickets left', async () => {
    const due = [{ id: 'r1', token: TOKEN(7) }, { id: 'r2', token: TOKEN(8) }, { id: 'r3', token: TOKEN(9) }];
    const t = deps({ claims: [[]], due, answer: () => ({ ok: true, status: 200, body: { data: { r1: { status: 'ok' }, r2: { status: 'error', details: { error: 'DeviceNotRegistered' } } } } }) });
    expect(await sendPushes(t.d)).toEqual({ status: 200, body: { sent: 0, retry: 0, dead: 1, receipts: 2 } });
    expect(t.sent[0]).toMatchObject({ url: 'https://exp.host/--/api/v2/push/getReceipts', body: { ids: ['r1', 'r2', 'r3'] } });
    expect(t.receipts).toEqual([{ checked: ['r1', 'r2'], dead: [TOKEN(8)] }]);
  });

  test('the access token goes to Expo and nowhere else; the secret nowhere', async () => {
    const t = deps({ accessToken: 'expo-access', answer: () => ({ ok: false, status: 401 }) });
    await sendPushes(t.d);
    expect(t.sent[0].auth).toBe('Bearer expo-access');
    expect(t.logs.join(' ')).not.toMatch(/expo-access|s3cret/);
    expect(JSON.stringify(t.sent)).not.toContain('s3cret');
  });

  test('a queue that cannot be claimed, or a mark that fails, is an answer', async () => {
    const a = deps();
    a.d.db.claim = async () => {
      throw new Error('db down');
    };
    expect(await sendPushes(a.d)).toEqual({ status: 500, body: { sent: 0, reason: 'claim_failed' } });
    const b = deps();
    b.d.db.finish = async () => {
      throw new Error('db down');
    };
    expect((await sendPushes(b.d)).status).toBe(500);
    // Sent once and not claimed again in this call.
    expect(b.sent).toHaveLength(1);
  });
});
