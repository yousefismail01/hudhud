/**
 * The pure side of crash reporting: whether it is on, and exactly what one
 * report carries. The service is Expo's own (EAS Observe, `expo-observe`); the
 * native calls are in `crash-reporter.ts`.
 *
 * A report is the error's kind and words (scrubbed), its JavaScript frames, the
 * component stack a boundary gave, whether it ended the app, and the route's
 * pattern. Nothing about the reciter: no account id, email, name or handle, no
 * progress, no plan, nothing typed. The only identifier is the random id the
 * service makes for an install.
 */
import type { ErrorRecord, ErrorSource } from '@/lib/last-error';

/**
 * THE switch. `false` sends nothing from any build: no errors, no crashes, no
 * route trail (the native side is told not to dispatch). Turn it off here if
 * crash reporting was only for the TestFlight period; to remove the code from
 * the binary as well, uninstall `expo-observe`.
 */
export const CRASH_REPORTING = true;

/**
 * Every route and query parameter the app reads, removed from per-screen timings before they leave
 * the phone (the `expo-router` integration's `filteredParams`): ids, invite and sign-in codes, tasks,
 * days. With any of them present the integration also drops the resolved URL, so only the route's
 * pattern ("/friend", "/juz/[juz]") is sent. `crash-report.test.ts` reads the source and fails when a
 * screen reads a parameter missing from this list.
 */
export const FILTERED_ROUTE_PARAMS: readonly string[] = [
  // Screens (useLocalSearchParams).
  'active', 'add', 'auto', 'ayah', 'board', 'class', 'code', 'compact', 'day', 'end', 'entry', 'from', 'go', 'group', 'id', 'juz', 'kind', 'many', 'mode',
  'more', 'n', 'only', 'preview', 'remote', 'reps', 'show', 'start', 'started', 'student', 'surah', 'task', 'unit', 'week',
  // Development previews.
  'state', 'page', 'top', 'below', 'away', 'skipped', 'screen', 'sheet', 'q', 'real',
  // Sign-in returns (auth/callback): never sent anywhere.
  'token_hash', 'type', 'error', 'error_code', 'error_description', 'access_token', 'refresh_token', 'provider_token',
  'provider_refresh_token', 'expires_at', 'expires_in', 'token_type',
];

/** Off in development and in tests whatever the switch says; on in preview and production builds. */
export function reportingOn(about: { dev: boolean; test: boolean; on?: boolean }): boolean {
  return (about.on ?? CRASH_REPORTING) && !about.dev && !about.test;
}

export const REPORT_MESSAGE_MAX = 300;
export const REPORT_FRAMES = 60;
const FRAME_MAX = 300;

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
// A token, a key, a hash: a long run with both letters and digits.
const TOKEN = /\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{20,}\b/g;
const URL_TAIL = /(\b[a-z][a-z0-9+.-]*:\/\/[^\s?#'"]+)[?#][^\s'"]*/gi;
const HANDLE = /(^|[\s(:'"])@[a-z0-9_.]{2,}/gi;
const DIGITS = /\d{6,}/g;

/**
 * An error's words with anything that could name a person or an account taken
 * out: emails, handles, ids, tokens, what follows `?` or `#` in a URL, long
 * numbers. Error messages are the app's and the system's own words, but a
 * server or a parser can quote what it was given.
 */
export function scrubText(text: unknown, max = REPORT_MESSAGE_MAX): string {
  if (typeof text !== 'string') return '';
  const clean = text
    .replace(URL_TAIL, '$1')
    .replace(EMAIL, '[email]')
    .replace(UUID, '[id]')
    .replace(TOKEN, '[token]')
    .replace(HANDLE, '$1[handle]')
    .replace(DIGITS, '[number]')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

// Routes whose next segment is somebody's code.
const CODE_AFTER = new Set(['join', 'add']);

/**
 * The route as a pattern: "/juz/3", "/join/[code]", "/friend". No query (it
 * carries handles, ids and task names), no fragment, and any segment that is
 * not a plain route word or a small number becomes "[x]".
 */
export function scrubRoute(pathname: unknown): string | null {
  if (typeof pathname !== 'string' || !pathname) return null;
  const path = pathname.split(/[?#]/)[0];
  const parts = path.split('/').filter(Boolean).slice(0, 6);
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (i > 0 && CODE_AFTER.has(parts[i - 1])) out.push('[code]');
    else if (/^[a-z][a-z-]{0,23}$/.test(part) || /^\d{1,3}$/.test(part)) out.push(part);
    else out.push('[x]');
  }
  return `/${out.join('/')}`;
}

export type CrashReport = {
  /** How the service files it: outside render, or caught by a boundary. */
  source: 'global' | 'errorBoundary';
  /** The error's name: "TypeError". */
  type: string;
  message: string;
  /** The JavaScript frames (positions in the bundle, mapped to source by the service), under a scrubbed first line. */
  stacktrace?: string;
  componentStack?: string;
  /** True only when React Native reported the error as ending the app. */
  isFatal: boolean;
  /** Where it was caught and on which route pattern: sent beside the error, never inside its words. */
  context: { route: string; caught: ErrorSource };
};

// Hermes and V8 frames ("at f (file:1:2)") or JavaScriptCore's ("f@file:1:2"): never a line of the error's own words.
const isFrame = (line: string) => /^\s*at\s/.test(line) || /^\S*@\S+:\d+(:\d+)?$/.test(line.trim());

function nameOf(thrown: unknown): string {
  try {
    const name = thrown instanceof Error ? thrown.name : undefined;
    return typeof name === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(name) ? name : 'Error';
  } catch {
    return 'Error';
  }
}

function framesOf(stack: unknown): string[] {
  if (typeof stack !== 'string') return [];
  return stack
    .split('\n')
    .filter(isFrame)
    .slice(0, REPORT_FRAMES)
    .map((line) => (line.length > FRAME_MAX ? line.slice(0, FRAME_MAX) : line));
}

/**
 * What is sent for one caught error. `record` is the last-error note's record
 * of it (already capped); the frames come from the thrown value itself, since
 * the note keeps only the first few.
 */
export function reportOf(thrown: unknown, record: ErrorRecord, componentStack?: string | null): CrashReport {
  const type = nameOf(thrown);
  // The record's message begins with the name when it is not plain "Error".
  const words = record.message.startsWith(`${type}: `) ? record.message.slice(type.length + 2) : record.message;
  const message = scrubText(words) || 'Unknown error';
  let stack: unknown;
  try {
    stack = thrown && typeof thrown === 'object' ? (thrown as { stack?: unknown }).stack : undefined;
  } catch {}
  const frames = framesOf(stack);
  const components = typeof componentStack === 'string' ? framesOf(componentStack) : [];
  const boundary = record.source === 'screen' || record.source === 'app' || record.source === 'root';
  return {
    source: boundary ? 'errorBoundary' : 'global',
    type,
    message,
    stacktrace: frames.length ? [`${type}: ${message}`, ...frames].join('\n') : undefined,
    componentStack: components.length ? components.join('\n') : undefined,
    isFatal: record.source === 'fatal',
    context: { route: scrubRoute(record.route) ?? 'unknown', caught: record.source },
  };
}
