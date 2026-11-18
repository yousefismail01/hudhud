/**
 * Signed in, sharing on, sitting on Today: the account, backup and social providers over the real store,
 * against a mockFake server that answers every call. Nothing touched for minutes must stay quiet: a handful of
 * calls and renders, never a loop (the owner's phone ran out of memory a minute into sitting on Today, signed
 * in; signed out it does not). A loop shows here as React's "Maximum update depth exceeded"; on a phone, in a
 * release build, it is not stopped and allocates until the app is ended.
 */
// First: it stands in for expo-sqlite before the store is loaded.
import { closeStore, type Harness, mountStore } from '@/state/testing-store';
import { type ReactNode, useEffect } from 'react';

import { DEFAULT_SETTINGS } from '@/lib/plan';
import { useAccount } from '@/state/account';
import { useBackup } from '@/state/backup';
import { useSocial } from '@/state/social';

type Listener = (event: string, session: unknown) => void;

const mockFake = {
  calls: [] as string[],
  listeners: [] as Listener[],
  session: null as null | { user: { id: string; email: string; user_metadata: Record<string, unknown> }; access_token: string },
  groups: [] as unknown[],
};

function mockThenable(data: unknown) {
  const result = { data, error: null };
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
  profile_photos: null,
};

let mockHead: { rev: number; device: string; hash: string; at: number } | null = null;

function mockAnswer(fn: string, args: Record<string, unknown> | undefined): unknown {
  switch (fn) {
    case 'backup_head':
      return mockHead;
    case 'put_backup':
      mockHead = { rev: (mockHead?.rev ?? 0) + 1, device: String(args?.p_device), hash: String(args?.p_hash), at: Date.now() };
      return { status: 'ok', head: mockHead };
    case 'put_summary':
    case 'record_activity':
    case 'put_pause':
      return 'ok';
    case 'set_sharing':
      return true;
    case 'my_groups':
      return mockFake.groups;
    case 'assignments':
    case 'assignments_done':
    case 'my_checks':
    case 'checks':
      return [];
    default:
      return null;
  }
}

jest.mock('@/lib/supabase', () => {
  const client = {
    rpc: (fn: string, args?: Record<string, unknown>) => {
      mockFake.calls.push(fn);
      return Promise.resolve({ data: mockAnswer(fn, args), error: null });
    },
    from: (table: string) => {
      mockFake.calls.push(`from:${table}`);
      return mockThenable(mockRows[table] ?? []);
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

jest.mock('expo-notifications', () => {
  const actual = jest.requireActual('expo-notifications');
  const sub = () => ({ remove: () => {} });
  return {
    ...actual,
    addPushTokenListener: sub,
    addNotificationReceivedListener: sub,
    addNotificationResponseReceivedListener: sub,
    getLastNotificationResponse: () => null,
    clearLastNotificationResponse: () => {},
    getPermissionsAsync: () => Promise.resolve({ status: 'granted', granted: true, canAskAgain: true, ios: { status: 2 } }),
    getExpoPushTokenAsync: () => Promise.resolve({ data: 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]' }),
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

const renders = { account: 0, backup: 0, social: 0 };

function Probes() {
  const account = useAccount();
  const backup = useBackup();
  const social = useSocial();
  useEffect(() => void renders.account++, [account]);
  useEffect(() => void renders.backup++, [backup]);
  useEffect(() => void renders.social++, [social]);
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

const CLASS = { id: '11111111-1111-4111-8111-111111111111', kind: 'class', name: 'Hifz class', emblem: 1, colour: 1, members: 5 };
const GROUP = { id: '22222222-2222-4222-8222-222222222222', kind: 'group', name: 'Friends', emblem: 2, colour: 2, role: 'member', members: 4 };

test.each([
  ['no groups', false, []],
  ['no groups, checks automatic', true, []],
  ['a student in a class', false, [{ ...CLASS, role: 'member' }, GROUP]],
  ['a student in a class, checks automatic', true, [{ ...CLASS, role: 'member' }]],
  ['a teacher of a class', false, [{ ...CLASS, role: 'owner' }, GROUP]],
] as const)('signed in, sharing on, untouched on Today for 5 minutes: %s', async (_name, auto, groups) => {
  mockFake.groups = [...groups];
  Object.assign(renders, { account: 0, backup: 0, social: 0 });
  mockFake.calls = [];
  mockFake.listeners = [];
  mockHead = null;
  memory.clear();
  mockFake.session = { user: { id: 'u1', email: 'o@example.com', user_metadata: {} }, access_token: 't' };
  h = await mountStore(START, undefined, (
    <Signed>
      <Probes />
    </Signed>
  ));
  await h.act((s) => s.finishOnboarding({ ...DEFAULT_SETTINGS, goal: 'all', goalJuz: [] }, [{ juz: [30], confidence: 'solid', reviewedAt: START - 3 * 86_400_000 }]));
  if (auto) await h.act((s) => s.setAutoChecks(true));
  const settled = { calls: mockFake.calls.length, ...renders };
  for (let minute = 1; minute <= 5; minute++) await h.advanceTo(START + minute * 60_000 + 5_000);
  const after = { calls: mockFake.calls.length, ...renders };
  expect(after.calls - settled.calls).toBeLessThan(40);
  expect(after.social - settled.social).toBeLessThan(40);
  expect(after.backup - settled.backup).toBeLessThan(40);
  expect(after.account - settled.account).toBeLessThan(40);
});
