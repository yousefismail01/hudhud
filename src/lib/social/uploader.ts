/**
 * When the summary goes up: a little after things change (debounced), at once
 * on `flush` (the app came to the foreground), one upload at a time, retried
 * with growing waits when offline, and nothing at all once stopped (sharing
 * off, signed out). It never blocks: `poke` and `flush` return immediately.
 * The work itself (`run`) builds the summary and decides whether anything
 * changed; this only decides when. Timers are injected, so it is tested
 * without waiting.
 */

/** What an upload attempt says: sent (or nothing to send), try again later, or give up until poked. */
export type Outcome = 'done' | 'retry' | 'stop';

export type Timers = {
  set: (fn: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
};

const REAL_TIMERS: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

export const UPLOAD_DELAY_MS = 4000;
export const RETRY_MS: readonly number[] = [30_000, 120_000, 600_000];

export type Uploader = {
  /** Something changed: upload after the delay (a later poke restarts it). */
  poke: () => void;
  /** Upload now (still one at a time). */
  flush: () => void;
  /** Cancel what is pending and ignore pokes until `start`. */
  stop: () => void;
  start: () => void;
  readonly running: boolean;
};

export function createUploader(run: () => Promise<Outcome>, options: { delayMs?: number; retryMs?: readonly number[]; timers?: Timers } = {}): Uploader {
  const delay = options.delayMs ?? UPLOAD_DELAY_MS;
  const retries = options.retryMs ?? RETRY_MS;
  const timers = options.timers ?? REAL_TIMERS;
  let timer: unknown = null;
  let inFlight = false;
  // A change arrived while an upload was going: go again when it ends.
  let again = false;
  let failures = 0;
  let active = true;

  const cancel = () => {
    if (timer !== null) timers.clear(timer);
    timer = null;
  };

  const schedule = (ms: number) => {
    cancel();
    timer = timers.set(() => {
      timer = null;
      void attempt();
    }, ms);
  };

  async function attempt() {
    if (!active) return;
    if (inFlight) {
      again = true;
      return;
    }
    inFlight = true;
    again = false;
    let outcome: Outcome;
    try {
      outcome = await run();
    } catch {
      outcome = 'retry';
    }
    inFlight = false;
    if (!active) return;
    if (outcome === 'retry') {
      schedule(retries[Math.min(failures, retries.length - 1)]);
      failures++;
      return;
    }
    failures = 0;
    if (again && outcome === 'done') schedule(delay);
  }

  return {
    poke() {
      if (!active) return;
      if (inFlight) again = true;
      else schedule(delay);
    },
    flush() {
      if (!active) return;
      cancel();
      failures = 0;
      void attempt();
    },
    stop() {
      active = false;
      again = false;
      failures = 0;
      cancel();
    },
    start() {
      active = true;
    },
    get running() {
      return inFlight;
    },
  };
}
