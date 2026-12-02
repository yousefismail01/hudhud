/**
 * Signed in, sharing on, sitting on Today: the account, backup and social providers over the real store,
 * against a mockFake server that answers every call. Nothing touched for minutes must stay quiet: a handful of
 * calls and renders, never a loop (the owner's phone ran out of memory a minute into sitting on Today, signed
 * in; signed out it does not). A loop shows here as React's "Maximum update depth exceeded"; on a phone, in a
 * release build, it is not stopped and allocates until the app is ended.
 *
 * The second half moves the world around the idle reciter: token refreshes and user updates (each a new session
 * object, as supabase-js gives), no network, trips to the background, a class's assignments and checks, and a
 * backup written by another phone. Timers and AppState listeners are counted too: a leak shows as growth.
 */
// First: it stands in for expo-sqlite before the store is loaded.
import { closeStore, type Harness, mountStore } from '@/state/testing-store';
import { type ReactNode, useEffect } from 'react';

import { DEFAULT_SETTINGS } from '@/lib/plan';
import { dayKey, shiftDay } from '@/lib/strength';
import { useAccount } from '@/state/account';
import { useBackup } from '@/state/backup';
import { useSocial } from '@/state/social';

type Listener = (event: string, session: unknown) => void;
type FakeSession = { user: { id: string; email: string; user_metadata: Record<string, unknown> }; access_token: string };

const mockFake = {
  calls: [] as string[],
  listeners: [] as Listener[],
  session: null as null | FakeSession,
  groups: [] as unknown[],
  /** Rows a table answers in place of `mockRows`. */
  tables: {} as Record<string, unknown>,
  /** Calls (rpc names, or `from:table`) that fail as with no network. */
  offline: null as RegExp | null,
  /** The account's backup document, for `get_backup`. */
  doc: null as unknown,
  /** Answers an rpc gives in place of `mockAnswer`'s. */
  answers: {} as Record<string, unknown>,
  /** What put_activity was sent, and the boards' arguments, in order. */
  uploads: [] as { device: string; days: { day: string; revision: number; changed_at: number; noor: number; recited: boolean }[] }[],
  views: [] as { fn: string; args: Record<string, unknown> }[],
};

const mockNoNetwork = { message: 'Network request failed' };

function mockThenable(data: unknown, error: unknown = null) {
  const result = { data: error ? null : data, error };
  const q: Record<string, unknown> = {
    eq: () => q,
    select: () => q,
    update: () => q,
    maybeSingle: () => Promise.resolve(result),
    single: () => Promise.resolve(result),
    then: (ok: (r: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result).then(ok, bad),
  };
  return q;
}

const mockRows: Record<string, unknown> = {
  share_settings: [{ friends_show: 7, groups_show: 7, classes_show: 7, since: '2026-11-01' }],
  profiles: { id: 'u1', handle: 'owner', display_name: 'Owner', avatar: null },
};

let mockHead: { rev: number; device: string; hash: string; at: number } | null = null;

function mockAnswer(fn: string, args: Record<string, unknown> | undefined): unknown {
  if (fn in mockFake.answers) return mockFake.answers[fn];
  switch (fn) {
    case 'backup_head':
      return mockHead;
    case 'get_backup':
      return mockHead && mockFake.doc ? { ...mockHead, doc: mockFake.doc } : null;
    case 'put_backup':
      mockHead = { rev: (mockHead?.rev ?? 0) + 1, device: String(args?.p_device), hash: String(args?.p_hash), at: Date.now() };
      return { status: 'ok', head: mockHead };
    case 'put_activity': {
      const days = (args?.p_days ?? []) as { day: string; revision: number; changed_at: number; noor: number; recited: boolean }[];
      mockFake.uploads.push({ device: String(args?.p_device), days });
      return { status: 'ok', days: Object.fromEntries(days.map((d) => [d.day, 'ok'])) };
    }
    case 'friends_view_on':
    case 'group_view_on':
      mockFake.views.push({ fn, args: args ?? {} });
      return fn === 'friends_view_on' ? { sharing: true, board: args?.p_board, me: 0, friends: [], incoming: [], outgoing: [], blocked: [] } : null;
    case 'put_summary':
    case 'record_activity':
    case 'put_pause':
    case 'mark_check_applied':
    case 'register_push_device':
      return 'ok';
    case 'set_sharing':
      return true;
    case 'my_groups':
      return mockFake.groups;
    default:
      return null;
  }
}

jest.mock('@/lib/supabase', () => {
  const client = {
    rpc: (fn: string, args?: Record<string, unknown>) => {
      mockFake.calls.push(fn);
      if (mockFake.offline?.test(fn)) return Promise.resolve({ data: null, error: mockNoNetwork });
      return Promise.resolve({ data: mockAnswer(fn, args), error: null });
    },
    from: (table: string) => {
      mockFake.calls.push(`from:${table}`);
      const rows = table in mockFake.tables ? mockFake.tables[table] : (mockRows[table] ?? []);
      return mockThenable(rows, mockFake.offline?.test(`from:${table}`) ? mockNoNetwork : null);
    },
    functions: { invoke: () => Promise.resolve({ data: null, error: null }) },
    auth: {
      onAuthStateChange: (cb: Listener) => {
        mockFake.listeners.push(cb);
        setTimeout(() => cb('INITIAL_SESSION', mockFake.session), 0);
        return { data: { subscription: { unsubscribe: () => (mockFake.listeners = mockFake.listeners.filter((l) => l !== cb)) } } };
      },
      getSession: () => Promise.resolve({ data: { session: mockFake.session }, error: null }),
      updateUser: ({ data }: { data: Record<string, unknown> }) => {
        mockFake.calls.push('auth:updateUser');
        const s = mockFake.session!;
        mockFake.session = { ...s, user: { ...s.user, user_metadata: { ...s.user.user_metadata, ...data } } };
        // As supabase-js does: a USER_UPDATED event with a new session object.
        for (const l of mockFake.listeners) l('USER_UPDATED', mockFake.session);
        return Promise.resolve({ data: { user: mockFake.session.user }, error: null });
      },
    },
  };
  return { supabase: client, project: { url: 'https://example.supabase.co', key: 'sb_publishable_x' } };
});

/** As iOS and expo-notifications do: every ask for the device token announces it to the push token listeners. */
const mockPush = { asks: 0, listeners: new Set<(t: { type: string; data: string }) => void>() };

jest.mock('expo-device', () => ({ ...jest.requireActual('expo-device'), isDevice: true }));
// A TestFlight build, not Expo Go, with the EAS project id: what push registration needs.
jest.mock('expo-constants', () => {
  const actual = jest.requireActual('expo-constants');
  const base = actual.default;
  const constants = { ...base, executionEnvironment: 'standalone', expoConfig: { ...base.expoConfig, extra: { eas: { projectId: 'ece79091-4209-45c3-b551-fa738a80b6a8' } } } };
  return { ...actual, __esModule: true, default: constants };
});

jest.mock('expo-notifications', () => {
  const actual = jest.requireActual('expo-notifications');
  const sub = () => ({ remove: () => {} });
  const ask = () => {
    mockPush.asks++;
    const token = { type: 'ios', data: 'device-token' };
    setTimeout(() => mockPush.listeners.forEach((l) => l(token)), 0);
    return token;
  };
  return {
    ...actual,
    addPushTokenListener: (l: (t: { type: string; data: string }) => void) => {
      mockPush.listeners.add(l);
      return { remove: () => mockPush.listeners.delete(l) };
    },
    getDevicePushTokenAsync: () => Promise.resolve(ask()),
    addNotificationReceivedListener: sub,
    addNotificationResponseReceivedListener: sub,
    getLastNotificationResponse: () => null,
    clearLastNotificationResponse: () => {},
    getPermissionsAsync: () => Promise.resolve({ status: 'granted', granted: true, canAskAgain: true, ios: { status: 2 } }),
    getExpoPushTokenAsync: (options: { devicePushToken?: unknown }) => {
      if (!options?.devicePushToken) ask();
      return Promise.resolve({ data: 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]' });
    },
    getAllScheduledNotificationsAsync: () => Promise.resolve([]),
    cancelAllScheduledNotificationsAsync: () => Promise.resolve(),
    cancelScheduledNotificationAsync: () => Promise.resolve(),
    scheduleNotificationAsync: () => Promise.resolve('id'),
    setNotificationHandler: () => {},
  };
});

jest.mock('expo-apple-authentication', () => ({ isAvailableAsync: () => Promise.resolve(false) }));

const memory = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
};

const renders = { account: 0, backup: 0, social: 0, leaf: 0 };
/** The backup layer's value as the last render saw it. */
let backupSeen: ReturnType<typeof useBackup> | null = null;
let socialSeen: ReturnType<typeof useSocial> | null = null;

function Probes() {
  const account = useAccount();
  const backup = useBackup();
  const social = useSocial();
  // Every committed render of a screen-like reader of all three, whatever changed.
  useEffect(() => void renders.leaf++);
  useEffect(() => void renders.account++, [account]);
  useEffect(() => {
    renders.backup++;
    backupSeen = backup;
  }, [backup]);
  useEffect(() => {
    renders.social++;
    socialSeen = social;
  }, [social]);
  return null;
}

// The real providers, in the app's order (src/app/_layout.tsx).
function Signed({ children }: { children: ReactNode }) {
  const { AccountProvider } = jest.requireActual<typeof import('@/state/account')>('@/state/account');
  const { BackupProvider } = jest.requireActual<typeof import('@/state/backup')>('@/state/backup');
  const { SocialProvider } = jest.requireActual<typeof import('@/state/social')>('@/state/social');
  const { PooledProvider } = jest.requireActual<typeof import('@/state/pooled')>('@/state/pooled');
  const { PushSync } = jest.requireActual<typeof import('@/state/push')>('@/state/push');
  const { ReminderSync } = jest.requireActual<typeof import('@/state/reminders')>('@/state/reminders');
  return (
    <AccountProvider>
      <BackupProvider>
        <SocialProvider>
          <PooledProvider>
            <ReminderSync />
            <PushSync />
            {children}
          </PooledProvider>
        </SocialProvider>
      </BackupProvider>
    </AccountProvider>
  );
}

let h: Harness | null = null;
afterEach(async () => {
  await closeStore(h);
  h = null;
});

const START = new Date(2026, 10, 18, 9, 0).getTime();
const DAY = 86_400_000;

const CLASS = { id: '11111111-1111-4111-8111-111111111111', kind: 'class', name: 'Hifz class', emblem: 1, colour: 1, members: 5 };
const GROUP = { id: '22222222-2222-4222-8222-222222222222', kind: 'group', name: 'Friends', emblem: 2, colour: 2, role: 'member', members: 4 };
const USER = '33333333-3333-4333-8333-333333333333';
const TEACHER = '44444444-4444-4444-8444-444444444444';
const OTHER_PHONE = 'f'.repeat(32);

const check = (rating: 'solid' | 'shaky' | 'weak') => ({
  id: '66666666-6666-4666-8666-666666666666',
  class_id: CLASS.id,
  student_id: USER,
  teacher_id: TEACHER,
  day: '2026-11-17',
  ayah_from: 6222,
  ayah_to: 6236,
  rating,
  note: null,
  applied_on: null,
});

/** A fresh fake server and a signed-in reciter, set up with Juz 30, on Today. `offline` fails those calls from the start. */
async function signedIn(groups: readonly unknown[] = [], options: { auto?: boolean; user?: string; offline?: RegExp } = {}): Promise<Harness> {
  mockFake.groups = [...groups];
  Object.assign(renders, { account: 0, backup: 0, social: 0, leaf: 0 });
  mockFake.calls = [];
  mockFake.listeners = [];
  mockFake.tables = {};
  mockFake.offline = options.offline ?? null;
  mockFake.doc = null;
  mockFake.answers = {};
  mockFake.uploads = [];
  mockFake.views = [];
  mockHead = null;
  memory.clear();
  mockFake.session = { user: { id: options.user ?? 'u1', email: 'o@example.com', user_metadata: {} }, access_token: 't' };
  h = await mountStore(
    START,
    undefined,
    <Signed>
      <Probes />
    </Signed>,
  );
  await h.act((s) => s.finishOnboarding({ ...DEFAULT_SETTINGS, goal: 'all', goalJuz: [] }, [{ juz: [30], confidence: 'solid', reviewedAt: START - 3 * DAY }]));
  if (options.auto) await h.act((s) => s.setAutoChecks(true));
  return h;
}

/** The saved session is read (supabase-js hands it over on a timer) and the first uploads after it have gone: idle from here. */
async function settle(): Promise<void> {
  await h!.advanceTo(Date.now() + 1_000);
  await h!.advanceTo(Date.now() + 60_000);
}

const counts = () => ({ calls: mockFake.calls.length, ...renders });

/** Sits on Today for `minutes`, calling `each` every `every` ms (an auth event, a trip to the background); what moved meanwhile. */
async function idle(minutes: number, each?: () => Promise<void> | void, every = 60_000) {
  const from = Date.now();
  const before = counts();
  const listeners = h!.appStateListeners;
  for (let t = every; t <= minutes * 60_000; t += every) {
    await h!.advanceTo(from + t);
    if (each) await h!.act(() => each());
  }
  await h!.advanceTo(from + minutes * 60_000 + 5_000);
  const after = counts();
  return {
    calls: after.calls - before.calls,
    account: after.account - before.account,
    backup: after.backup - before.backup,
    social: after.social - before.social,
    leaf: after.leaf - before.leaf,
    /** Timers pending at the end (the uploaders' and the midnight timer: a few). */
    timers: jest.getTimerCount(),
    listeners: h!.appStateListeners - listeners,
    called: mockFake.calls.slice(before.calls),
  };
}

/** Supabase-js's own events: each hands the listeners a new session object (and user object), as the real client does. */
function authEvent(event: 'TOKEN_REFRESHED' | 'USER_UPDATED', user?: Partial<FakeSession['user']>) {
  const s = mockFake.session!;
  mockFake.session = { ...s, user: { ...s.user, ...user }, access_token: `t${mockFake.calls.length}` };
  for (const l of [...mockFake.listeners]) l(event, mockFake.session);
}

test.each([
  ['no groups', false, []],
  ['no groups, checks automatic', true, []],
  ['a student in a class', false, [{ ...CLASS, role: 'member' }, GROUP]],
  ['a student in a class, checks automatic', true, [{ ...CLASS, role: 'member' }]],
  ['a teacher of a class', false, [{ ...CLASS, role: 'owner' }, GROUP]],
] as const)('signed in, sharing on, untouched on Today for 5 minutes: %s', async (_name, auto, groups) => {
  await signedIn(groups, { auto });
  const moved = await idle(5);
  expect(moved.calls).toBeLessThan(40);
  expect(moved.social).toBeLessThan(40);
  expect(moved.backup).toBeLessThan(40);
  expect(moved.account).toBeLessThan(40);
});

test('the push token is registered once: asking for it announces it back, and that never asks again', async () => {
  mockPush.asks = 0;
  await signedIn([GROUP]);
  await settle();
  const moved = await idle(5);
  // 1.0.8 asked again from the listener: about 200 asks a second until iOS ended the app.
  expect(mockPush.asks).toBe(1);
  expect(mockFake.calls.filter((c) => c === 'register_push_device')).toHaveLength(1);
  expect(moved.called.filter((c) => c === 'register_push_device')).toHaveLength(0);
});

describe('signed in and idle, with the world moving around', () => {
  test('the token refreshed every 30 s: a new session each time, and nothing keyed on the user moves', async () => {
    await signedIn([{ ...CLASS, role: 'member' }, GROUP], { auto: true });
    await settle();
    const moved = await idle(5, () => authEvent('TOKEN_REFRESHED'), 30_000);
    // The session is new each time, so the account's value is too (10 refreshes); the layers keyed on the user stay put.
    expect(moved.account).toBeLessThanOrEqual(11);
    expect(moved.backup).toBeLessThan(3);
    expect(moved.social).toBeLessThan(3);
    expect(moved.calls).toBeLessThan(10);
    expect(moved.listeners).toBe(0);
  });

  test('the user updated again and again, each with a new user object', async () => {
    await signedIn([{ ...CLASS, role: 'member' }]);
    await settle();
    const moved = await idle(5, () => authEvent('USER_UPDATED', { user_metadata: { sharing_off: false } }), 20_000);
    expect(moved.backup).toBeLessThan(3);
    expect(moved.social).toBeLessThan(3);
    expect(moved.calls).toBeLessThan(10);
  });

  test('the network goes: retries back off and nothing spins', async () => {
    await signedIn([{ ...CLASS, role: 'member' }, GROUP], { auto: true });
    await settle();
    mockFake.offline = /./;
    // Something saved changes, so both uploaders have a reason to try.
    await h!.act((s) => s.updateSettings({ ...s.settings, minutes: s.settings.minutes + 5 }));
    const moved = await idle(15);
    expect(moved.calls).toBeLessThan(30);
    expect(moved.leaf).toBeLessThan(40);
    expect(moved.timers).toBeLessThan(10);
  });

  test('no network from the start: sharing and groups never known, nothing spins', async () => {
    await signedIn([{ ...CLASS, role: 'member' }], { offline: /./ });
    await settle();
    const moved = await idle(10);
    expect(moved.calls).toBeLessThan(30);
    expect(moved.leaf).toBeLessThan(40);
    expect(moved.timers).toBeLessThan(10);
  });

  test('to the background and back every minute', async () => {
    await signedIn([{ ...CLASS, role: 'member' }, GROUP], { auto: true });
    await settle();
    const moved = await idle(5, async () => {
      await h!.background();
      await h!.foreground();
    });
    // Each return reads sharing, the backup head, the class's work and the checks again: a handful, not a flood.
    expect(moved.calls).toBeLessThan(5 * 15);
    expect(moved.listeners).toBe(0);
    expect(moved.leaf).toBeLessThan(5 * 20);
    expect(moved.timers).toBeLessThan(10);
  });

  test('a student with an open assignment and a new check, applied automatically', async () => {
    await signedIn([{ ...CLASS, role: 'member' }, GROUP], { user: USER });
    await settle();
    mockFake.tables = {
      assignments: [
        {
          id: '55555555-5555-4555-8555-555555555555',
          class_id: CLASS.id,
          student_id: USER,
          memorize_from: 1,
          memorize_to: 7,
          review_from: null,
          review_to: null,
          due: '2026-11-25',
          note: null,
          created_at: '2026-11-15T10:00:00Z',
        },
      ],
      assignment_done: [],
      checks: [check('shaky')],
    };
    await h!.act((s) => s.setAutoChecks(true));
    await h!.background();
    await h!.foreground();
    const moved = await idle(5);
    expect(h!.store.teacherChecks.answers.map((a) => a.id)).toEqual([check('shaky').id]);
    expect(moved.calls).toBeLessThan(40);
    expect(moved.leaf).toBeLessThan(40);
  });

  test('a check applied here that the server never hears of (mark_check_applied fails)', async () => {
    await signedIn([{ ...CLASS, role: 'member' }], { user: USER, auto: true });
    await settle();
    mockFake.tables = { checks: [check('weak')] };
    mockFake.offline = /mark_check_applied/;
    await h!.background();
    await h!.foreground();
    const moved = await idle(5);
    expect(h!.store.teacherChecks.answers.map((a) => a.id)).toEqual([check('weak').id]);
    expect(moved.called.filter((c) => c === 'mark_check_applied').length).toBeLessThan(5);
    expect(moved.calls).toBeLessThan(40);
    expect(moved.leaf).toBeLessThan(40);
  });

  test('a day goes up from one phone id kept on the phone, again lower when its entry is deleted', async () => {
    await signedIn();
    await settle();
    const task = h!.store.plan.find((t) => !t.done)!;
    await h!.act((s) => s.completeTask(task.id, 'solid'));
    await idle(1);
    const today = dayKey(Date.now());
    const sent = mockFake.uploads.at(-1)!;
    expect(sent.device).toMatch(/^[0-9a-f]{32}$/);
    const day = sent.days.find((d) => d.day === today)!;
    expect(day).toMatchObject({ recited: true });
    expect(day.noor).toBeGreaterThan(0);
    // Kept on the phone (localStorage, never the progress database), for this account.
    expect(JSON.parse(memory.get('hudhud.activity')!)).toMatchObject({ v: 1, device: sent.device, user: 'u1' });
    const quiet = mockFake.uploads.length;
    await idle(2);
    expect(mockFake.uploads.length).toBe(quiet);
    // The entry deleted: the day goes up again, from the same phone id, with a higher revision and nothing recited.
    const entry = h!.store.log.find((r) => r.day === today && r.id !== undefined)!;
    await h!.act((s) => s.deleteEntry(entry.id!));
    await idle(1);
    const again = mockFake.uploads.at(-1)!;
    expect(again.device).toBe(sent.device);
    const corrected = again.days.find((d) => d.day === today)!;
    expect(corrected).toMatchObject({ recited: false, noor: 0 });
    expect(corrected.revision).toBeGreaterThan(day.revision);
    expect(corrected.changed_at).toBeGreaterThanOrEqual(day.changed_at);
  });

  test('boards ask with the phone’s own date, and a new day asks again', async () => {
    await signedIn();
    await settle();
    const today = dayKey(Date.now());
    await h!.act(async () => void (await socialSeen!.friendsView('sections_month')));
    await h!.act(async () => void (await socialSeen!.friendsView('sections_month')));
    expect(mockFake.views).toEqual([{ fn: 'friends_view_on', args: { p_board: 'sections_month', p_today: today } }]);
    // Past midnight (a month may have turned): not the cached view.
    await h!.advanceTo(new Date(Date.now() + DAY).setHours(0, 0, 5, 0));
    await h!.act(async () => void (await socialSeen!.friendsView('sections_month')));
    expect(mockFake.views.map((v) => v.args.p_today)).toEqual([today, shiftDay(today, 1)]);
  });

  test('a backup from another phone while this one has recited: asked once, nothing spins', async () => {
    await signedIn();
    await settle();
    const task = h!.store.plan.find((t) => !t.done);
    if (task) await h!.act((s) => s.completeTask(task.id, 'solid'));
    mockHead = { rev: 7, device: OTHER_PHONE, hash: 'other', at: START - DAY };
    await h!.background();
    await h!.foreground();
    const moved = await idle(5);
    expect(backupSeen?.prompt?.kind).toBe('conflict');
    expect(moved.calls).toBeLessThan(20);
    expect(moved.backup).toBeLessThan(10);
    expect(moved.leaf).toBeLessThan(40);
  });

  test('a backup from another phone, restored by itself (nothing recited here)', async () => {
    await signedIn();
    await settle();
    // The other phone's: this phone's own data with a longer day.
    const dump = await h!.act((s) => s.exportData());
    const { snapshotOf, wireOf, hashOf } = jest.requireActual<typeof import('@/lib/backup')>('@/lib/backup');
    const settings = dump.settings.map((row) => (row.key === 'plan_settings' ? { ...row, value: row.value.replace(/"minutes":\d+/, '"minutes":45') } : row));
    const theirs = snapshotOf({ ...dump, settings }, { at: START - DAY, device: OTHER_PHONE });
    mockFake.doc = wireOf(theirs);
    mockHead = { rev: 7, device: OTHER_PHONE, hash: hashOf(theirs), at: START - DAY };
    await h!.background();
    await h!.foreground();
    const moved = await idle(5);
    expect(h!.store.settings.minutes).toBe(45);
    expect(moved.calls).toBeLessThan(30);
    expect(moved.backup).toBeLessThan(15);
    expect(moved.leaf).toBeLessThan(60);
  });

  test('sharing turned on by default, but the server never shows it on: asked once, not again and again', async () => {
    mockRows.share_settings = [];
    try {
      await signedIn([GROUP]);
      await settle();
      const moved = await idle(5, async () => {
        await h!.background();
        await h!.foreground();
      });
      expect(mockFake.calls.filter((c) => c === 'set_sharing').length).toBeLessThanOrEqual(1);
      expect(moved.calls).toBeLessThan(5 * 6);
      expect(moved.leaf).toBeLessThan(5 * 10);
    } finally {
      mockRows.share_settings = [{ friends_show: 7, groups_show: 7, classes_show: 7, since: '2026-11-01' }];
    }
  });

  test('the server says sharing is off to every upload while it reads as on', async () => {
    await signedIn([{ ...CLASS, role: 'member' }]);
    mockFake.answers = { put_summary: 'sharing_off', record_activity: 'sharing_off', put_activity: { status: 'sharing_off' }, put_pause: 'sharing_off' };
    await settle();
    await h!.act((s) => s.updateSettings({ ...s.settings, minutes: s.settings.minutes + 5 }));
    const moved = await idle(10);
    expect(moved.called.filter((c) => c === 'put_summary').length).toBeLessThan(5);
    expect(moved.calls).toBeLessThan(20);
    expect(moved.leaf).toBeLessThan(30);
  });
});
