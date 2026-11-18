import Storage from 'expo-sqlite/kv-store';

import { reportOf } from '@/lib/crash-report';
import { sendReport, trailRoute } from '@/lib/crash-reporter';
import { cleanPath } from '@/lib/flight';
import { flightRoute } from '@/lib/flight-recorder';
import { buildRecord, parseRecord, reportText, serializeRecord, type ErrorRecord, type ErrorSource } from '@/lib/last-error';

/**
 * Where the last caught error is kept: `expo-sqlite`'s key-value store (its own
 * small database, the one behind the `localStorage` the account session uses),
 * read and written synchronously, so it works before the app's database is
 * open and when that database is what failed. Nothing here may throw: it runs
 * while the app is already handling an error.
 */
export const LAST_ERROR_KEY = 'last_error';

let route: string | null = null;

/** The route on screen, noted by the root layout so a record can say where it happened. */
export function noteRoute(pathname: string | null | undefined): void {
  route = pathname || null;
  // The same change of screen, as a pattern, for the crash reporter's trail.
  trailRoute(route);
  // And for the flight recorder, ids left out.
  flightRoute(cleanPath(route));
}

// One thrown error can reach a boundary and the global handler both.
const seen = new WeakSet<object>();

/**
 * Writes the error to the device log (`console.error`, which release builds
 * keep), saves it as the last error and sends it to the crash reporter (a
 * no-op in development). Returns the record, or null when this same error was
 * already recorded: so a boundary and the global handler report one error once.
 */
export function recordError(thrown: unknown, source: ErrorSource, componentStack?: string | null): ErrorRecord | null {
  try {
    if (thrown && typeof thrown === 'object') {
      if (seen.has(thrown)) return null;
      seen.add(thrown);
    }
    const record = buildRecord(thrown, { source, now: new Date(), route, componentStack });
    try {
      console.error(`[Hudhud] ${reportText(record)}`);
    } catch {}
    try {
      Storage.setItemSync(LAST_ERROR_KEY, serializeRecord(record));
    } catch {}
    try {
      sendReport(reportOf(thrown, record, componentStack));
    } catch {}
    return record;
  } catch {
    return null;
  }
}

/** The error as the fallback screen shows it, without saving anything. */
export function previewError(thrown: unknown, source: ErrorSource): ErrorRecord | null {
  try {
    return buildRecord(thrown, { source, now: new Date(), route });
  } catch {
    return null;
  }
}

/** The last error saved on this phone, or null. */
export function readLastError(): ErrorRecord | null {
  try {
    return parseRecord(Storage.getItemSync(LAST_ERROR_KEY));
  } catch {
    return null;
  }
}

let installed = false;

/**
 * Errors outside render (an event handler, a timer) never reach a boundary:
 * React Native hands them to one global handler. This records them and then
 * calls the handler that was there, so development still shows its red screen
 * and a release build still ends as React Native decides. Installed once.
 */
export function installErrorHandler(): void {
  if (installed) return;
  installed = true;
  try {
    const utils = (globalThis as { ErrorUtils?: typeof ErrorUtils }).ErrorUtils;
    if (!utils) return;
    const previous = utils.getGlobalHandler();
    utils.setGlobalHandler((error, isFatal) => {
      recordError(error, isFatal ? 'fatal' : 'error');
      previous?.(error, isFatal);
    });
  } catch {}
}
