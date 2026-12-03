/**
 * Test-only: the real `StoreProvider` over a real SQLite database, for `store.test.tsx`.
 * Not imported by app code.
 *
 * - The database is Node's built-in SQLite in memory behind `createTestDb` (lib/testing-db),
 *   opened through the app's own `migrate()`. `expo-sqlite` is stood in for only at
 *   `useSQLiteContext`, which hands the provider that adapter: everything below it (`db.ts`,
 *   the transactions, the SQL) is the code the app runs. A statement sent to `db` while a
 *   transaction is open fails with "database is locked", as on a phone.
 * - The clock is Jest's fake `Date` and `setTimeout` (`setTime`, `advanceTo`): the store reads
 *   `Date.now()` and arms one timer for midnight. `setImmediate` stays real, since React's
 *   `act` waits on it.
 * - `AppState` is stood in for: `foreground()` / `background()` call the store's listeners.
 * - `act(fn)` runs store actions inside React's `act` and resolves when they, the plan queue
 *   behind them and the renders they cause have finished. `store` is the value the last
 *   render published; an `fn` that starts several actions before awaiting any calls them all
 *   on one render's value, as two quick taps do.
 * - `restart()` unmounts and mounts a new provider on the same database: a relaunch.
 */
import type { SQLiteDatabase } from 'expo-sqlite';
import { act, type ReactNode, useEffect } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { createRoot } from 'test-renderer';

import { migrate } from '@/lib/db';
import { nextMidnight } from '@/lib/strength';
import { createTestDb, openRaw } from '@/lib/testing-db';
import { type Refusal, type Store, StoreProvider, type TaskResult, useProgress, useSettings, useStore, useStoreActions, useToday } from '@/state/store';

// The provider asks expo-sqlite for the database in context; give it the test's.
let current: SQLiteDatabase | null = null;
jest.mock('expo-sqlite', () => ({
  useSQLiteContext: () => {
    const { databaseInContext } = jest.requireActual<typeof import('@/state/testing-store')>('@/state/testing-store');
    return databaseInContext();
  },
  // lib/appearance reads the theme synchronously as it loads: none saved.
  openDatabaseSync: () => {
    throw new Error('no synchronous database in tests');
  },
}));

// The phone's key-value store (lib/travel's last look at the clock, the reading session): in memory, per test file.
// `clockKv` lets a test set or read it; `mountStore` (a new phone) clears it, `restart` keeps it.
const mockKv = new Map<string, string>();
jest.mock('expo-sqlite/kv-store', () => ({
  __esModule: true,
  default: {
    getItemSync: (k: string) => jest.requireActual<typeof import('@/state/testing-store')>('@/state/testing-store').clockKv.get(k) ?? null,
    setItemSync: (k: string, v: string) => void jest.requireActual<typeof import('@/state/testing-store')>('@/state/testing-store').clockKv.set(k, v),
    removeItemSync: (k: string) => void jest.requireActual<typeof import('@/state/testing-store')>('@/state/testing-store').clockKv.delete(k),
  },
}));
export const clockKv = mockKv;

export function databaseInContext(): SQLiteDatabase {
  if (!current) throw new Error('mountStore first');
  return current;
}

type Raw = ReturnType<typeof openRaw>;
export type Write = { sql: string; params: unknown[] };

export type Harness = {
  /** The store as the last render published it. */
  readonly store: Store;
  /** How many times the provider has published a new value. */
  readonly renders: number;
  /** AppState listeners subscribed now (the store's and any provider's under test): a leak shows as growth. */
  readonly appStateListeners: number;
  /** How many times a screen reading only one of the narrow hooks (store-slices) has rendered. */
  readonly sliceRenders: Readonly<Record<SliceName, number>>;
  raw: Raw;
  /** Every statement sent through `runAsync` since the last `restart` or `clearWrites`, with its parameters. */
  writes: Write[];
  clearWrites: () => void;
  /** Writes whose SQL matches. */
  written: (match: RegExp) => Write[];
  /** The next write whose SQL matches throws before it runs, once; `skip` lets that many matching writes through first. */
  failNext: (match: RegExp, skip?: number) => void;
  /** Runs store actions inside React's `act`; resolves with what `fn` resolved once everything has settled. */
  act: <T>(fn: (store: Store) => Promise<T> | T) => Promise<T>;
  /** Moves the clock without running timers (as while the app is in the background). */
  setTime: (time: number) => void;
  /**
   * Runs the clock forward to `time` with the app open, one midnight at a time: the store's midnight
   * timer fires at each, and what it starts finishes before the clock moves on, as on a phone.
   */
  advanceTo: (time: number) => Promise<void>;
  /** The app comes to the foreground: the store's listeners are told, and what they start finishes. */
  foreground: () => Promise<void>;
  /** The app leaves the foreground: the midnight timer is put down. */
  background: () => Promise<void>;
  /** The bare steps, to combine inside one `act`: run the clock to `time`; tell the store the app state. */
  tick: (time: number) => void;
  emit: (status: AppStateStatus) => void;
  /** A relaunch: a new provider on the same database, after the app's own `migrate()`. */
  restart: () => Promise<void>;
  unmount: () => Promise<void>;
  /** A saved setting, straight from SQLite. */
  setting: (key: string) => string | null;
  /** A saved setting parsed as JSON; null when absent. */
  json: <T = unknown>(key: string) => T | null;
  /** A saved day plan parsed, straight from SQLite; null when absent. */
  savedPlan: (day: string) => { id: string; kind: string; done: boolean; title: string; extra?: boolean; rating?: string }[] | null;
  /** Rows of any query, straight from SQLite. */
  rows: <T = Record<string, unknown>>(sql: string, ...params: unknown[]) => T[];
  /** Writes a setting behind the store's back (damaged storage). Restart to have it read. */
  corrupt: (key: string, value: string) => void;
};

const listeners = new Set<(status: AppStateStatus) => void>();

function standInAppState(): void {
  listeners.clear();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    const call = listener as (status: AppStateStatus) => void;
    listeners.add(call);
    return { remove: () => listeners.delete(call) } as ReturnType<typeof AppState.addEventListener>;
  });
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true, writable: true });
}

/** One turn of the event loop, so every promise chain started so far has run. */
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

function Probe({ onValue }: { onValue: (store: Store) => void }) {
  const store = useStore();
  // After commit: what the screens would have been given.
  useEffect(() => onValue(store), [store, onValue]);
  return null;
}

export type SliceName = 'actions' | 'today' | 'progress' | 'settings';
const SLICE_HOOKS: Record<SliceName, () => unknown> = { actions: useStoreActions, today: useToday, progress: useProgress, settings: useSettings };

function SliceProbe({ name, onRender }: { name: SliceName; onRender: (name: SliceName) => void }) {
  const slice = SLICE_HOOKS[name]();
  useEffect(() => onRender(name), [slice, name, onRender]);
  return null;
}

/** Mounts the provider on a new in-memory database (or `raw`, one already holding data) at `now`, with `children` inside it (other providers under test). */
export async function mountStore(now: number, raw: Raw = openRaw(), children?: ReactNode): Promise<Harness> {
  jest.useFakeTimers({ now, doNotFake: ['setImmediate', 'clearImmediate', 'nextTick', 'queueMicrotask', 'performance'] });
  standInAppState();
  // A new phone: nothing in its key-value store (a restart keeps it, as a relaunch would).
  mockKv.clear();

  let store: Store | null = null;
  let renders = 0;
  const sliceRenders: Record<SliceName, number> = { actions: 0, today: 0, progress: 0, settings: 0 };
  const onSlice = (name: SliceName) => {
    sliceRenders[name]++;
  };
  let root: ReturnType<typeof createRoot> | null = null;
  const writes: Write[] = [];
  const failing: { match: RegExp; skip: number; done: boolean }[] = [];
  const onValue = (value: Store) => {
    store = value;
    renders++;
  };

  const run = async <T,>(fn: () => Promise<T> | T): Promise<T> => {
    let result!: T;
    await act(async () => {
      result = await fn();
      await turn();
    });
    return result;
  };

  const mount = async () => {
    const adapter = createTestDb(raw, (sql, _n, params) => {
      writes.push({ sql, params });
      const rule = failing.find((f) => !f.done && f.match.test(sql));
      if (!rule) return false;
      if (rule.skip-- > 0) return false;
      rule.done = true;
      return true;
    });
    await migrate(adapter.db);
    current = adapter.db;
    store = null;
    root = createRoot();
    await run(() =>
      root!.render(
        <StoreProvider>
          <Probe onValue={onValue} />
          {(Object.keys(SLICE_HOOKS) as SliceName[]).map((name) => (
            <SliceProbe key={name} name={name} onRender={onSlice} />
          ))}
          {children}
        </StoreProvider>,
      ),
    );
    // The launch reads everything, settles freezes and holds, and loads or builds today's plan.
    for (let i = 0; i < 50 && !(store as Store | null)?.ready && !(store as Store | null)?.failure; i++) await run(turn);
  };

  const tick = (time: number) => {
    jest.advanceTimersByTime(Math.max(0, time - Date.now()));
  };
  const emit = (status: AppStateStatus) => {
    Object.defineProperty(AppState, 'currentState', { value: status, configurable: true, writable: true });
    for (const listener of [...listeners]) listener(status);
  };

  const unmount = async () => {
    if (!root) return;
    const mounted = root;
    root = null;
    await run(() => mounted.unmount());
  };

  await mount();

  return {
    get store() {
      if (!store) throw new Error('the store has not rendered');
      return store;
    },
    get renders() {
      return renders;
    },
    get appStateListeners() {
      return listeners.size;
    },
    get sliceRenders() {
      return { ...sliceRenders };
    },
    raw,
    writes,
    clearWrites: () => {
      writes.length = 0;
    },
    written: (match) => writes.filter((w) => match.test(w.sql)),
    failNext: (match, skip = 0) => {
      failing.push({ match, skip, done: false });
    },
    act: (fn) => run(() => fn(store!)),
    setTime: (time) => {
      jest.setSystemTime(time);
    },
    advanceTo: async (time) => {
      for (;;) {
        const midnight = nextMidnight(Date.now());
        const stop = Math.min(time, midnight);
        await run(() => tick(stop));
        await run(turn);
        if (stop >= time) return;
      }
    },
    foreground: async () => {
      await run(() => emit('active'));
      await run(turn);
    },
    background: () => run(() => emit('background')),
    tick,
    emit,
    restart: async () => {
      await unmount();
      writes.length = 0;
      await mount();
    },
    unmount,
    setting: (key) => (raw.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null,
    json: <T,>(key: string) => {
      const text = (raw.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)?.value;
      return text == null ? null : (JSON.parse(text) as T);
    },
    savedPlan: (day) => {
      const row = raw.prepare('SELECT json FROM daily_plan WHERE day = ?').get(day) as { json: string } | undefined;
      return row ? JSON.parse(row.json) : null;
    },
    rows: <T,>(sql: string, ...params: unknown[]) => raw.prepare(sql).all(...params) as T[],
    corrupt: (key, value) => {
      raw.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value);
    },
  };
}

/** After each test: the provider unmounted and the real clock back. */
export async function closeStore(h: Harness | null): Promise<void> {
  await h?.unmount();
  current = null;
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
}

/** A completion's result that must have been saved: throws with the reason when it was refused (lib/completion). */
export function mustSave(result: TaskResult | Refusal | null | undefined): TaskResult {
  if (!result || 'refused' in result) throw new Error(`completion refused: ${result ? result.refused : 'no result'}`);
  return result;
}
