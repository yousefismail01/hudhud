import type { Store } from '@/state/store';

/**
 * A store value for the dev benches (Q-028): the real store's data, with every action replaced by
 * a no-op, so nothing a bench shows can write the phone's progress, plan, settings, marks or log.
 *
 * Each async action resolves an empty value of its own shape: false where it says whether
 * something changed, 0 for an edit's seq, null where there may be no result, a refusal for the
 * actions that answer with a message, and the store's own value where one is handed back
 * (`markAsked`). The three sync actions answer as for nothing to report. A bench then lays its own
 * stand-ins over this (`{ ...benchStore(real), skipTask: ... }`) for what it shows changing.
 *
 * Lives in lib because a file under src/app is a route; only the benches (src/app/dev, left out of
 * release bundles by metro.config.js) import it, so it is never bundled in a release either.
 */
export const BENCH_REFUSAL = 'Not saved on the bench.';

const refused = { ok: false as const, message: BENCH_REFUSAL };

/** What each action that resolves something other than nothing (`undefined`) resolves on a bench. */
function emptyOf(real: Store): Partial<Record<keyof Store, unknown>> {
  return {
    doMore: null,
    setTodayOnly: false,
    clearTodayOnly: false,
    markRanges: 0,
    markParts: 0,
    editMemorized: 0,
    undoEdit: false,
    deleteEntry: null,
    deletionOf: null,
    weekEntries: [],
    pastEdits: [],
    reciteNow: refused,
    logRead: null,
    markAsked: real.asks,
    logSession: refused,
    skipTask: false,
    undoSkip: false,
    setAside: false,
    bringBack: false,
    markByHeart: false,
    reviewAgain: false,
    addGoal: refused,
    updateGoal: false,
    removeGoal: false,
    pinNext: false,
    pushLater: false,
    clearOrder: false,
    movePin: false,
    setAssigned: false,
    startPause: false,
    endPause: false,
    logReading: null,
  };
}

/** The store's actions that answer at once rather than with a promise. */
const SYNC: Partial<Record<keyof Store, unknown>> = { retry: undefined, skipMissesDay: false, asideWarning: null };

export function benchStore(real: Store): Store {
  const empty = emptyOf(real);
  const out: Record<string, unknown> = { ...real };
  for (const [key, value] of Object.entries(real)) {
    if (typeof value !== 'function') continue;
    out[key] = key in SYNC ? () => SYNC[key as keyof Store] : async () => empty[key as keyof Store];
  }
  return out as Store;
}
