/**
 * Runs the flight recorder (lib/flight): imported first by the root layout, so
 * its counting `fetch` is in place before the Supabase client captures fetch.
 * Keeps the session in `expo-sqlite`'s key-value store (synchronous, beside the
 * last error); at launch the one before is moved to `FLIGHT_LAST_KEY` for About.
 * Nothing here may throw, and nothing is sent: it only counts and writes.
 * Off in Jest and on the web's server render.
 */
import Storage from 'expo-sqlite/kv-store';
import { AppState, Platform } from 'react-native';

import { APP } from '@/constants/app';
import { newSession, readSession, SAMPLE_MS, type Session, withRequest, withSample } from '@/lib/flight';

export const FLIGHT_KEY = 'flight';
export const FLIGHT_LAST_KEY = 'flight_last';

let session: Session | null = null;
let route: string | null = null;
let requests = 0;
let bytes = 0;
let warnings = 0;

function save() {
  try {
    if (session) Storage.setItemSync(FLIGHT_KEY, JSON.stringify(session));
  } catch {}
}

/**
 * The mushaf's load, read at each sample: lib/qcf-fonts and lib/ayah-player set these when they are first
 * loaded, so this file (loaded first of all) imports neither.
 */
const gauges: { fonts?: () => number; audio?: () => number } = {};
export function setFlightGauge(name: keyof typeof gauges, read: () => number): void {
  gauges[name] = read;
}
const gauge = (name: keyof typeof gauges) => {
  try {
    return gauges[name]?.();
  } catch {
    return undefined;
  }
};

/** The screen now, from the root layout (through error-log's `noteRoute`). */
export function flightRoute(pathname: string | null): void {
  route = pathname;
}

/** The session before this launch, or null. */
export function readLastFlight(): Session | null {
  try {
    return readSession(Storage.getItemSync(FLIGHT_LAST_KEY));
  } catch {
    return null;
  }
}

function heapMb(): number {
  try {
    const stats = (globalThis as { HermesInternal?: { getInstrumentedStats?: () => Record<string, number> } }).HermesInternal?.getInstrumentedStats?.();
    return Math.round((stats?.js_heapSize ?? 0) / 1e6);
  } catch {
    return 0;
  }
}

function start() {
  try {
    const before = Storage.getItemSync(FLIGHT_KEY);
    if (before) Storage.setItemSync(FLIGHT_LAST_KEY, before);
  } catch {}
  const began = Date.now();
  session = newSession(began, APP.version);
  save();

  const g = globalThis as { fetch?: typeof fetch };
  const real = g.fetch;
  if (typeof real === 'function') {
    g.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      try {
        requests++;
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (session) session = withRequest(session, url);
        if (typeof init?.body === 'string') bytes += init.body.length;
      } catch {}
      return real(input, init);
    }) as typeof fetch;
  }

  try {
    AppState.addEventListener('memoryWarning', () => {
      warnings++;
      sample(0);
    });
    AppState.addEventListener('change', (state) => {
      if (!session) return;
      session = { ...session, away: state === 'background' };
      save();
    });
  } catch {}

  let due = Date.now() + SAMPLE_MS;
  const tick = () => {
    const now = Date.now();
    // Late by more than a second in the foreground: the JavaScript thread was busy. (Suspended in the background: not counted.)
    const lag = AppState.currentState === 'active' ? Math.max(0, now - due) : 0;
    sample(lag > 60_000 ? 0 : lag);
    due = Date.now() + SAMPLE_MS;
    setTimeout(tick, SAMPLE_MS);
  };
  setTimeout(tick, SAMPLE_MS);

  function sample(lag: number) {
    if (!session) return;
    session = withSample(session, {
      s: Math.round((Date.now() - began) / 1000),
      route,
      heap: heapMb(),
      req: requests,
      kb: Math.round(bytes / 1000),
      warn: warnings,
      lag,
      fonts: gauge('fonts'),
      audio: gauge('audio'),
    });
    save();
  }
}

const jest = typeof process !== 'undefined' && !!process.env?.JEST_WORKER_ID;
if (!jest && Platform.OS !== 'web') {
  try {
    start();
  } catch {}
}
