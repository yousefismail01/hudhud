/**
 * What this phone knows about its own daily figures on the server (owner, 2026-12-02): the figures it last worked
 * out for each recent day, when its data for that day last changed, the revision they carry, and the figures the
 * server last acknowledged. The uploader sends a day whenever what it works out now differs from what was
 * acknowledged, so a deletion, a correction, an upload that failed offline or a retry all reach friends the same way,
 * without reacting to particular store events. Pure; kept in localStorage by state/social (`LEDGER_KEY`), never in
 * the progress database, so it is never in a backup or an export.
 *
 * The server (supabase/migrations/20261202100000_activity_devices.sql) keeps one row per phone per day and counts,
 * for each day, the phone whose data for it changed most recently. So:
 *
 *   - `device` is a random id made on this phone; it tells this phone's rows from another's and nothing else.
 *   - `revision` only grows (each new set of figures for a day takes the next one, never below the clock in ms, so
 *     a copy of this ledger on a second phone still orders by time). A retry sends the same revision: idempotent.
 *   - `changedAt` is when the day's data changed on this phone: the newest entry of that day when a new entry
 *     explains the change, else when the change was first seen here (a deletion, an edit, a restore). A day first
 *     seen here (a phone restored from a backup, sharing turned on) takes its newest entry's time, so a phone holding
 *     older data never outranks one where the day changed since.
 *   - A day this phone first sees with nothing recited is not sent: it never held anything there to correct. A day
 *     it held or sent and that is then emptied (every entry deleted) is sent as nothing recited, and the server
 *     writes it even when this phone never sent the day before, so the deletion wins over the legacy row or another
 *     phone's older figures.
 *   - A day first seen here before yesterday (`held`: sharing turned on, a restore, the app not opened for days) is
 *     taken as the server has it and not sent, as the old uploader never sent it: the server takes new figures only
 *     for its recent days. Once its figures change here (an entry deleted) it goes up like any other: a correction.
 */
import { shiftDay } from '@/lib/strength';

import type { Activity } from './summary';

export const LEDGER_KEY = 'hudhud.activity';

/** Days back from today (today included) the uploader works out and sends: always the whole calendar month. */
export const ACTIVITY_DAYS = 35;

/** At most this many days in one upload (the server takes 40). */
export const UPLOAD_DAYS = 40;

export type DayEntry = {
  /** The figures last worked out for the day (minutes as sent: null for a day whose minutes this phone never knew). */
  activity: Activity;
  /** When the day's data changed on this phone (ms). */
  changedAt: number;
  /** The revision these figures go up with. */
  revision: number;
  /** The figures the server last acknowledged for the day (`valuesKey`), or null. */
  acked: string | null;
  /** First seen before yesterday and unchanged since: taken as the server has it, never sent (see above). */
  held?: true;
};

export type Ledger = {
  v: 1;
  device: string;
  /** The last revision given out on this phone. */
  revision: number;
  /** The account the days were acknowledged for: another account starts with no days. */
  user: string | null;
  days: Record<string, DayEntry>;
};

export const DEVICE_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

export function newLedger(device: string, user: string | null = null): Ledger {
  return { v: 1, device, revision: 0, user, days: {} };
}

const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isCount = (n: unknown, max: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= max;
const isTime = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

function readActivity(day: string, a: unknown): Activity | null {
  if (!a || typeof a !== 'object') return null;
  const x = a as Record<string, unknown>;
  if (x.day !== day || typeof x.recited !== 'boolean') return null;
  if (!(x.minutes === null || isCount(x.minutes, 960)) || !isCount(x.noor, 5000) || !isCount(x.sectionsNew, 60) || !isCount(x.readLines, 9060)) return null;
  return { day, minutes: x.minutes as number | null, noor: x.noor, sectionsNew: x.sectionsNew, readLines: x.readLines, recited: x.recited };
}

/**
 * The ledger as stored, for this account, tolerant: anything malformed is dropped (a day) or started afresh (the
 * whole, with a new device id from `makeDevice`). Another account keeps the device and its revisions but no days.
 */
export function readLedger(text: string | null, user: string, makeDevice: () => string): Ledger {
  let raw: unknown = null;
  try {
    raw = text ? JSON.parse(text) : null;
  } catch {
    raw = null;
  }
  const x = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  if (!x || x.v !== 1 || typeof x.device !== 'string' || !DEVICE_PATTERN.test(x.device) || !isTime(x.revision)) return newLedger(makeDevice(), user);
  const days: Record<string, DayEntry> = {};
  if (x.user === user && x.days && typeof x.days === 'object') {
    for (const [day, e] of Object.entries(x.days as Record<string, unknown>)) {
      if (!isDay(day) || !e || typeof e !== 'object') continue;
      const entry = e as Record<string, unknown>;
      const activity = readActivity(day, entry.activity);
      if (!activity || !isTime(entry.changedAt) || !isTime(entry.revision)) continue;
      days[day] = { activity, changedAt: entry.changedAt, revision: entry.revision, acked: typeof entry.acked === 'string' ? entry.acked : null };
      if (entry.held === true) days[day].held = true;
    }
  }
  return { v: 1, device: x.device, revision: x.revision, user, days };
}

/** The figures as the server compares them. */
export function valuesKey(a: Activity): string {
  return JSON.stringify([a.minutes, a.noor, a.sectionsNew, a.readLines, a.recited]);
}

/** The next revision: above every one given out, and never below the clock. */
function nextRevision(ledger: Ledger, now: number): number {
  return Math.max(ledger.revision + 1, Math.floor(now));
}

/**
 * What this phone works out now for each day of the window (`latestAt`: its newest entry's time, null when it has
 * none), recorded: a day whose figures changed takes a new revision and its change time; days before `oldest` are
 * forgotten (the server would no longer take them); a day first seen before `recent` is held. Returns the same
 * ledger when nothing changed.
 */
export function observe(
  ledger: Ledger,
  days: readonly { activity: Activity; latestAt: number | null }[],
  now: number,
  oldest: string,
  recent: string = oldest,
): Ledger {
  let next: Ledger | null = null;
  const edit = (): Ledger => (next ??= { ...ledger, days: { ...ledger.days } });
  for (const day of Object.keys(ledger.days)) if (day < oldest) delete edit().days[day];
  for (const { activity, latestAt } of days) {
    if (activity.day < oldest) continue;
    const entry = ledger.days[activity.day];
    // A past day's minutes are not known again (null): keep the ones worked out on the day.
    const figures = activity.minutes === null && entry && activity.recited ? { ...activity, minutes: entry.activity.minutes } : activity;
    if (!entry) {
      if (!figures.recited) continue;
      const target = edit();
      const revision = nextRevision(target, now);
      target.revision = revision;
      target.days[activity.day] =
        activity.day < recent
          ? { activity: figures, changedAt: latestAt ?? now, revision, acked: valuesKey(figures), held: true }
          : { activity: figures, changedAt: latestAt ?? now, revision, acked: null };
      continue;
    }
    if (valuesKey(figures) === valuesKey(entry.activity)) continue;
    const target = edit();
    const revision = nextRevision(target, now);
    target.revision = revision;
    // A newer entry explains the change; otherwise it was seen now (a deletion, an edit, a restore).
    const changedAt = latestAt !== null && latestAt > entry.changedAt ? latestAt : Math.max(now, entry.changedAt + 1);
    target.days[activity.day] = { activity: figures, changedAt, revision, acked: entry.acked };
  }
  return next ?? ledger;
}

/** Days whose figures the server has not acknowledged, newest first, at most `UPLOAD_DAYS`. */
export function pendingDays(ledger: Ledger): string[] {
  return Object.keys(ledger.days)
    .filter((day) => valuesKey(ledger.days[day].activity) !== ledger.days[day].acked)
    .sort((a, b) => b.localeCompare(a))
    .slice(0, UPLOAD_DAYS);
}

/** The server took (or let go) these figures: not sent again until they change. */
export function acknowledge(ledger: Ledger, day: string): Ledger {
  const entry = ledger.days[day];
  if (!entry) return ledger;
  return { ...ledger, days: { ...ledger.days, [day]: { ...entry, acked: valuesKey(entry.activity) } } };
}

/** The server holds a newer revision of this day from this phone's id (a copied ledger): go again above it. */
export function reissue(ledger: Ledger, day: string, now: number): Ledger {
  const entry = ledger.days[day];
  if (!entry) return ledger;
  const revision = nextRevision(ledger, now);
  return { ...ledger, revision, days: { ...ledger.days, [day]: { ...entry, revision } } };
}

/**
 * What the server holds is not known (a new session, sharing turned on again: turning it off deleted every row):
 * every day goes up once more, with its own revision, which the server answers as already held when it is.
 */
export function forgetAcks(ledger: Ledger): Ledger {
  const days: Record<string, DayEntry> = {};
  for (const [day, entry] of Object.entries(ledger.days)) days[day] = entry.held ? entry : { ...entry, acked: null };
  return { ...ledger, days };
}

/** The first day of the window ending today. */
export function oldestDay(today: string): string {
  return shiftDay(today, -(ACTIVITY_DAYS - 1));
}

/** One day as put_activity takes it. */
export function uploadOf(entry: DayEntry) {
  const a = entry.activity;
  return {
    day: a.day,
    revision: entry.revision,
    changed_at: Math.floor(entry.changedAt),
    minutes: a.minutes,
    noor: a.noor,
    sections_new: a.sectionsNew,
    read_lines: a.readLines,
    recited: a.recited,
  };
}
