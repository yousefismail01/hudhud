/**
 * The pure side of the last-error note: one small record of the newest
 * JavaScript error the app caught, kept on the phone so the next report can say
 * what happened. It holds the error's own words, the first lines of its stack,
 * the route and the time: nothing about the reciter, their plan or their
 * progress. Storage is in `error-log.ts`.
 */

/** Where the error was caught. */
export type ErrorSource =
  /** One screen's render (the router's per-screen boundary). */
  | 'screen'
  /** The providers, the gate or onboarding (the boundary in the root layout). */
  | 'app'
  /** The root layout itself (its `ErrorBoundary` export). */
  | 'root'
  /** Outside render, fatal: an event handler, a timer (the global handler). */
  | 'fatal'
  /** Outside render, reported as not fatal. */
  | 'error';

export type ErrorRecord = {
  /** "TypeError: undefined is not a function", capped. */
  message: string;
  /** The first lines of the JavaScript stack. */
  stack: string[];
  /** The first lines of React's component stack, when a boundary gave one. */
  components: string[];
  /** The last route known, or null. */
  route: string | null;
  /** ISO time. */
  at: string;
  source: ErrorSource;
};

export const MESSAGE_MAX = 300;
export const STACK_LINES = 8;
export const COMPONENT_LINES = 8;
export const LINE_MAX = 200;
const ROUTE_MAX = 120;

const SOURCES: readonly ErrorSource[] = ['screen', 'app', 'root', 'fatal', 'error'];

function cap(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** The first `count` lines that say something, trimmed and capped. */
export function firstLines(text: unknown, count: number): string[] {
  if (typeof text !== 'string') return [];
  const lines: string[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    lines.push(cap(line, LINE_MAX));
    if (lines.length >= count) break;
  }
  return lines;
}

/** What was thrown, in words: anything may be thrown, not only an Error. */
export function messageOf(thrown: unknown): string {
  let text: string;
  try {
    if (thrown instanceof Error) {
      const name = thrown.name && thrown.name !== 'Error' ? `${thrown.name}: ` : '';
      text = `${name}${thrown.message || 'Error'}`;
    } else if (typeof thrown === 'string') {
      text = thrown;
    } else if (thrown && typeof thrown === 'object' && typeof (thrown as { message?: unknown }).message === 'string') {
      text = (thrown as { message: string }).message;
    } else if (thrown === undefined || thrown === null) {
      text = `Thrown: ${String(thrown)}`;
    } else {
      const json = typeof thrown === 'object' ? JSON.stringify(thrown) : undefined;
      text = json ?? String(thrown);
    }
  } catch {
    // A getter that throws, a circular object.
    text = 'Unreadable error';
  }
  return cap(text.trim() || 'Unknown error', MESSAGE_MAX);
}

function stackOf(thrown: unknown): unknown {
  try {
    return thrown && typeof thrown === 'object' ? (thrown as { stack?: unknown }).stack : undefined;
  } catch {
    return undefined;
  }
}

/** The record of one caught error. */
export function buildRecord(
  thrown: unknown,
  about: { source: ErrorSource; now: Date; route?: string | null; componentStack?: string | null },
): ErrorRecord {
  const message = messageOf(thrown);
  // A stack begins with the message again: keep only the frames.
  const stack = firstLines(stackOf(thrown), STACK_LINES + 1).filter((line, i) => !(i === 0 && !line.startsWith('at ') && !line.includes('@')));
  return {
    message,
    stack: stack.slice(0, STACK_LINES),
    components: firstLines(about.componentStack, COMPONENT_LINES),
    route: about.route ? cap(about.route, ROUTE_MAX) : null,
    at: about.now.toISOString(),
    source: about.source,
  };
}

export function serializeRecord(record: ErrorRecord): string {
  return JSON.stringify(record);
}

const lines = (value: unknown, count: number): string[] =>
  Array.isArray(value) ? value.filter((line): line is string => typeof line === 'string').slice(0, count).map((line) => cap(line, LINE_MAX)) : [];

/** A saved record; anything malformed is no record. */
export function parseRecord(saved: string | null | undefined): ErrorRecord | null {
  if (!saved) return null;
  let value: unknown;
  try {
    value = JSON.parse(saved);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.message !== 'string' || !row.message) return null;
  if (typeof row.at !== 'string' || Number.isNaN(Date.parse(row.at))) return null;
  return {
    message: cap(row.message, MESSAGE_MAX),
    stack: lines(row.stack, STACK_LINES),
    components: lines(row.components, COMPONENT_LINES),
    route: typeof row.route === 'string' && row.route ? cap(row.route, ROUTE_MAX) : null,
    at: row.at,
    source: SOURCES.includes(row.source as ErrorSource) ? (row.source as ErrorSource) : 'error',
  };
}

const two = (n: number) => String(n).padStart(2, '0');

/** "2026-11-17 14:03", local time. */
export function timeText(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** The record on one or two short lines, for the fallback screen and About. */
export function describeRecord(record: ErrorRecord): string {
  const where = [record.route, timeText(record.at)].filter(Boolean).join(' · ');
  return where ? `${record.message}\n${where}` : record.message;
}

/** The whole record as text, for the device log and a report. */
export function reportText(record: ErrorRecord): string {
  return [
    `${record.message}`,
    `source: ${record.source}; route: ${record.route ?? 'unknown'}; at: ${record.at}`,
    ...record.stack.map((line) => `  ${line}`),
    ...(record.components.length ? ['components:', ...record.components.map((line) => `  ${line}`)] : []),
  ].join('\n');
}
