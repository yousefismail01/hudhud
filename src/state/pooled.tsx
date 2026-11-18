/**
 * Pooled ratings on the phone: `PooledProvider` / `usePooled()`. Off by
 * default; the rules and what is sent are lib/pooled.
 *
 * While on, each recitation the store saves (lib/recited) becomes records in
 * a queue, sent once a week under this phone's anonymous install key, and the
 * pooled aggregate is fetched weekly and kept. Nothing here writes the store,
 * and nothing reads the aggregate while `USE_POOLED_PRIORS` is false.
 *
 * Kept in `expo-sqlite`'s localStorage (`hudhud.pooled`), beside the progress
 * database, never in it: so it is not in the backup or the export, a start
 * over leaves the choice as it was, and the key never travels to another phone.
 *
 * Every call is signed out (`anonClient`): its own client with the
 * publishable key and no session, so not even a signed-in reciter's request
 * carries their account. Nothing is sent from a development build.
 */
import 'expo-sqlite/localStorage/install';
import { createClient } from '@supabase/supabase-js';
import * as Crypto from 'expo-crypto';
import { createContext, type ReactNode, use, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useCameBack } from '@/components/came-back';
import { APP } from '@/constants/app';
import { parseJson } from '@/lib/json';
import {
  afterDeleted,
  afterSent,
  batchesOf,
  fetchDue,
  NO_POOLED,
  type PooledState,
  queued,
  readPooled,
  recordsOf,
  sendDue,
  withConsent,
  withKeys,
} from '@/lib/pooled';
import { deletePooled, fetchPooled, type PooledClient, putPooled } from '@/lib/pooled-api';
import { onRecited } from '@/lib/recited';
import type { Result } from '@/lib/social/api';
import { project } from '@/lib/supabase';

const KEY = 'hudhud.pooled';
/** A development build queues (so the sheet can be tried) but never sends: test data must not pool with real. */
const SENDS = !__DEV__;

export type PooledValue = {
  /** Accounts' project set up: there is somewhere to send. Without it the row is not shown. */
  configured: boolean;
  on: boolean;
  setOn: (on: boolean) => void;
  /** Records waiting for the week's send. */
  waiting: number;
  /** This phone holds a key that may have sent something. */
  canDelete: boolean;
  /** Deletes every row this phone's keys sent, empties the queue and starts a new key. Resolves how many went. */
  deleteSent: () => Promise<Result<number>>;
};

const PooledContext = createContext<PooledValue>({
  configured: false,
  on: false,
  setOn: () => {},
  waiting: 0,
  canDelete: false,
  deleteSent: async () => ({ ok: false, offline: false, message: 'Not available.' }),
});

export function usePooled(): PooledValue {
  return use(PooledContext);
}

function newKey(): string {
  return Array.from(Crypto.getRandomBytes(16), (b) => b.toString(16).padStart(2, '0')).join('');
}

function read(): PooledState {
  try {
    return readPooled(parseJson<unknown>(globalThis.localStorage?.getItem(KEY), null));
  } catch {
    return NO_POOLED;
  }
}

function write(state: PooledState) {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(state));
  } catch {
    // Not kept: at worst a week's records are lost, never sent twice.
  }
}

let anon: PooledClient | null = null;
/** A client that can only ever be signed out: no session is stored, read or refreshed. */
function anonClient(): PooledClient | null {
  if (!project) return null;
  anon ??= createClient(project.url, project.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'hudhud-pooled-anon' },
  }) as unknown as PooledClient;
  return anon;
}

export function PooledProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<PooledState>(NO_POOLED);
  const latest = useRef<PooledState>(NO_POOLED);
  const busy = useRef(false);

  const save = useCallback((next: PooledState) => {
    if (next === latest.current) return;
    latest.current = next;
    write(next);
    setState(next);
  }, []);

  /** Sends what is due and fetches what is due. One run at a time; failures wait for the next chance. */
  const sync = useCallback(async () => {
    const client = anonClient();
    if (!client || !SENDS || busy.current) return;
    busy.current = true;
    try {
      const now = Date.now();
      if (sendDue(latest.current, now)) {
        const keyed = withKeys(latest.current, now, newKey);
        save(keyed);
        let sent = 0;
        for (const batch of batchesOf(keyed.outbox)) {
          const answer = await putPooled(client, keyed.keys[0].key, batch);
          if (!answer.ok) break;
          // 'bad' would be refused again forever: let it go. 'limit' / 'busy': the rest waits for tomorrow.
          if (answer.value === 'ok' || answer.value === 'bad' || answer.value === 'empty') sent += batch.length;
          else break;
        }
        // Turned off while sending: the queue is already empty, and stays so.
        if (latest.current.on) save(afterSent(latest.current, sent, Date.now()));
      }
      if (fetchDue(latest.current, now)) {
        const got = await fetchPooled(client);
        if (got.ok && latest.current.on) save({ ...latest.current, aggregate: got.value, fetchedAt: Date.now() });
      }
    } finally {
      busy.current = false;
    }
  }, [save]);

  useEffect(() => {
    latest.current = read();
    setState(latest.current);
    void sync();
  }, [sync]);
  useCameBack(() => void sync());

  // Each saved recitation, while on: records into the queue.
  useEffect(
    () =>
      onRecited((r) => {
        if (!latest.current.on) return;
        const records = recordsOf({ ...r, version: APP.version });
        if (!records.length) return;
        save(queued(withKeys(latest.current, r.now, newKey), records, r.now));
        void sync();
      }),
    [save, sync],
  );

  const setOn = useCallback(
    (on: boolean) => {
      const next = withConsent(latest.current, on);
      save(on ? withKeys(next, Date.now(), newKey) : next);
      if (on) void sync();
    },
    [save, sync],
  );

  const deleteSent = useCallback(async (): Promise<Result<number>> => {
    const client = anonClient();
    if (!client) return { ok: false, offline: false, message: 'Not available.' };
    const keys = latest.current.keys.map((k) => k.key);
    const result = keys.length ? await deletePooled(client, keys) : ({ ok: true, value: 0 } as const);
    if (result.ok) save(afterDeleted(latest.current, Date.now(), newKey));
    return result;
  }, [save]);

  const value = useMemo<PooledValue>(
    () => ({ configured: !!project, on: state.on, setOn, waiting: state.outbox.length, canDelete: state.keys.length > 0, deleteSent }),
    [state, setOn, deleteSent],
  );
  return <PooledContext value={value}>{children}</PooledContext>;
}
