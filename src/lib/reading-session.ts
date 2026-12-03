/**
 * A timed reading session (app/read.tsx), kept so that nothing read is lost and nothing is recorded twice.
 *
 * **The states.** A session is created when reading begins (Begin): `in-progress` (counting, or held while the app is
 * in the background: `away`), `paused` (the reader paused, or is saying where they stopped), `finalizing` (Save was
 * pressed: the log is being written), then `completed`, or `discarded` at any point before completed. Each change is
 * a pure function returning a new session; nothing here is mutated in place.
 *
 * **Time.** Two clocks are kept apart. The wall clock: `startedAt` (when reading began; it decides the day, as a
 * recitation's start does) and `endedAt` (when Save was first pressed, or the session was discarded). Active time:
 * `banked` milliseconds plus the current run from `runFrom`, which counts only while the app is in the foreground,
 * the session is not paused, and the reader is not idle. Idle: no touch or scroll on the screen for `idleMs`
 * (`idleLimitMs`: twice the portion's estimated minutes, at least IDLE_MIN_MS (10 min), at most IDLE_MAX_MS (45 min)).
 * It is generous because reading is often from a paper mushaf with the phone untouched beside it; past it, the time
 * after the last touch + `idleMs` is not counted, and the next touch starts a new run. Time spent in the app's own
 * mushaf (opened from the screen) counts in full: the screen calls `stillReading` as it comes back into focus.
 *
 * **Checkpoints.** The ayah reached (`reached`, the stop the reader chose) makes the stretch `from`..`reached`; any
 * other stretch read (`extra`) is kept beside it, so the ranges read (`rangesOf`) may be several, apart.
 *
 * **Storage.** One session at a time, phone-local (the key-value store, like lib/mushaf-place): never in the progress
 * database, the backup or the export, so an unfinished session counts in no statistic. The screen writes it on Begin,
 * on pause, on going to the background and on Save at once (`force`), and otherwise at most once every
 * WRITE_EVERY_MS (`sessionWriter`), with a heartbeat every HEARTBEAT_MS while counting. Every write stamps `savedAt`.
 *
 * **Recovery.** A session found live on opening the screen (`recover`) has any run closed at what was last written
 * (`savedAt`, or the idle limit if sooner): time after a crash or termination is never counted. It is offered to
 * `resume` from its last checkpoint, or, once last written more than STALE_MS (a day) ago or left `finalizing`, to
 * `finish` (say where you stopped and save it); either can be discarded. Nothing found is ever recorded silently.
 *
 * **Exactly once.** `finalize` writes the session as `finalizing` (with `finalizingAt`) before the first call to the
 * store, then sends one `logRead(range, startedAt, seconds)` per contiguous range read (seconds shared by lines),
 * writing `sent` after each one the store confirms, and `completed` after the last. A crash between a commit and the
 * write of `sent` leaves the session `finalizing`: before sending again, the log is read (`loggedOf`) for a reading
 * row whose record (lib/rewind `ReadRecord`) has this session's `startedAt` as `a` and the range's last ayah as the
 * end of its last range; one found counts as sent. `startedAt` is the session's own millisecond, so another reading
 * matches only if it began in the same millisecond. A `completed` or `discarded` session never finalizes again, and
 * a session being finalized in this process is refused a second time (`inFlight`).
 */
import Storage from 'expo-sqlite/kv-store';

import type { AyahRange } from '@/data/quran';
import { linesOf, READ_LOG } from '@/lib/khatm';
import { mergeRanges } from '@/lib/labels';

export const SESSION_KEY = 'hudhud.reading.session';

export const IDLE_MIN_MS = 10 * 60 * 1000;
export const IDLE_MAX_MS = 45 * 60 * 1000;
/** Last written longer ago than this: offered to finish or discard, never to resume. */
export const STALE_MS = 24 * 60 * 60 * 1000;
/** Ordinary writes: no more than one in this long. */
export const WRITE_EVERY_MS = 5000;
/** While counting, the session is written this often, so a crash loses at most this much time. */
export const HEARTBEAT_MS = 10_000;

export type SessionStatus = 'in-progress' | 'paused' | 'finalizing' | 'completed' | 'discarded';

export type ReadingSession = {
  v: 1;
  id: string;
  status: SessionStatus;
  /** Where the screen stands: reading, or saying where they stopped. */
  step: 'read' | 'stop';
  /** The portion offered: its first ayah and the end shown. */
  from: number;
  end: number;
  /** Reading on past today's portion (`/read?more=1`). */
  more: boolean;
  /** Wall clock (ms): reading began; Save first pressed or discarded (null before). */
  startedAt: number;
  endedAt: number | null;
  /** Active ms banked before the current run, and when the current run began (null when not counting). */
  banked: number;
  runFrom: number | null;
  /** In the background: in progress, not counting. */
  away: boolean;
  /** The last touch or scroll (ms). */
  touchedAt: number;
  idleMs: number;
  /** The last write (ms): a run is never counted past it on recovery. */
  savedAt: number;
  /** The ayah reached (the stop chosen); null until said. */
  reached: number | null;
  /** Other stretches read, apart from `from`..`reached`. */
  extra: AyahRange[];
  /** Finalizing: how many of `rangesOf` the log already has, and when Save was first pressed. */
  sent: number;
  finalizingAt: number | null;
};

export type Offer = 'resume' | 'finish';

/** The idle limit for a portion estimated at `minutes`. */
export function idleLimitMs(minutes: number): number {
  const twice = Number.isFinite(minutes) ? minutes * 2 * 60 * 1000 : 0;
  return Math.min(IDLE_MAX_MS, Math.max(IDLE_MIN_MS, twice));
}

/** A fresh random id. */
export function newSessionId(random: () => number = Math.random): string {
  const part = () => Math.floor(random() * 2 ** 32).toString(36).padStart(7, '0');
  return `${part()}${part()}`;
}

export function beginSession(input: { id: string; from: number; end: number; more: boolean; t: number; idleMs: number }): ReadingSession {
  const { id, from, end, more, t, idleMs } = input;
  return {
    v: 1,
    id,
    status: 'in-progress',
    step: 'read',
    from,
    end: Math.max(from, end),
    more,
    startedAt: t,
    endedAt: null,
    banked: 0,
    runFrom: t,
    away: false,
    touchedAt: t,
    idleMs,
    savedAt: t,
    reached: null,
    extra: [],
    sent: 0,
    finalizingAt: null,
  };
}

export const isLive = (s: ReadingSession): boolean => s.status === 'in-progress' || s.status === 'paused' || s.status === 'finalizing';
export const isCounting = (s: ReadingSession): boolean => s.status === 'in-progress' && s.runFrom !== null;

/** Where the current run stops counting at `t`: `t`, or the idle limit if sooner. */
const runEnd = (s: ReadingSession, t: number): number => Math.min(t, s.touchedAt + s.idleMs);

/** Active milliseconds at `t`. A clock set back never makes a run negative. */
export function activeAt(s: ReadingSession, t: number): number {
  return s.banked + (s.runFrom !== null ? Math.max(0, runEnd(s, t) - s.runFrom) : 0);
}

/** Counting, but no touch for the idle limit: the clock stands until the next touch. */
export const isIdle = (s: ReadingSession, t: number): boolean => isCounting(s) && t > s.touchedAt + s.idleMs;

/** The run closed at `until` (banked), not counting. */
const closed = (s: ReadingSession, until: number): ReadingSession =>
  s.runFrom === null ? s : { ...s, banked: s.banked + Math.max(0, Math.min(until, s.touchedAt + s.idleMs) - s.runFrom), runFrom: null };

/** A touch or scroll at `t`. After an idle stretch the time past the limit is dropped and a new run begins. */
export function touch(s: ReadingSession, t: number): ReadingSession {
  if (!isLive(s)) return s;
  if (isCounting(s) && isIdle(s, t)) return { ...closed(s, t), runFrom: t, touchedAt: t };
  return t > s.touchedAt ? { ...s, touchedAt: t } : s;
}

/** Back from the app's own mushaf at `t`: the time there was reading, so no idle stretch is dropped. */
export function stillReading(s: ReadingSession, t: number): ReadingSession {
  if (!isCounting(s)) return touch(s, t);
  return { ...s, banked: s.banked + Math.max(0, t - s.runFrom!), runFrom: t, touchedAt: t };
}

export function pause(s: ReadingSession, t: number): ReadingSession {
  if (s.status !== 'in-progress') return s;
  return { ...closed(s, t), status: 'paused', away: false };
}

export function resume(s: ReadingSession, t: number): ReadingSession {
  if (s.status !== 'paused' && !(s.status === 'in-progress' && s.runFrom === null)) return s;
  return { ...s, status: 'in-progress', runFrom: t, touchedAt: t, away: false };
}

/** The app went to the background at `t`: still in progress, not counting. A paused session stays paused. */
export function suspend(s: ReadingSession, t: number): ReadingSession {
  if (s.status !== 'in-progress') return s;
  return { ...closed(s, t), away: true };
}

/** A real return to the foreground at `t` (lib/foreground `cameBack`): counting again where it was suspended. */
export function returned(s: ReadingSession, t: number): ReadingSession {
  return s.status === 'in-progress' && s.away ? resume(s, t) : s;
}

/** Done reading: paused, saying where they stopped. */
export const toStop = (s: ReadingSession, t: number): ReadingSession => (isLive(s) && s.status !== 'finalizing' ? { ...pause(s, t), step: 'stop' } : s);
export const toRead = (s: ReadingSession): ReadingSession => (isLive(s) && s.status !== 'finalizing' ? { ...s, step: 'read' } : s);

/** A checkpoint: read from `from` to `ayah` (a later choice replaces an earlier one). */
export function reachTo(s: ReadingSession, ayah: number): ReadingSession {
  if (!isLive(s) || s.status === 'finalizing') return s;
  return { ...s, reached: Math.max(s.from, Math.floor(ayah)) };
}

/** Another stretch read, anywhere: kept beside `from`..`reached`, merged where they touch. */
export function addRange(s: ReadingSession, range: AyahRange): ReadingSession {
  if (!isLive(s) || s.status === 'finalizing' || range.end < range.start) return s;
  return { ...s, extra: mergeRanges([...s.extra, { start: range.start, end: range.end }]) };
}

/** Every stretch read so far, merged and in mushaf order: possibly several, apart. */
export function rangesOf(s: ReadingSession): AyahRange[] {
  const main = s.reached !== null ? [{ start: s.from, end: s.reached }] : [];
  return mergeRanges([...main, ...s.extra]);
}

/** Active seconds, or null when nothing was counted. */
export const secondsOf = (s: ReadingSession): number | null => (s.banked > 0 ? s.banked / 1000 : null);

/** One call to the store per range, the seconds shared by lines (the last takes what rounding left). */
export function sendPlan(s: ReadingSession): { range: AyahRange; seconds: number | null }[] {
  const ranges = rangesOf(s);
  const seconds = secondsOf(s);
  if (seconds === null || ranges.length === 1) return ranges.map((range) => ({ range, seconds }));
  const lines = ranges.map((r) => linesOf(r.start, r.end));
  const total = lines.reduce((a, b) => a + b, 0);
  let left = seconds;
  return ranges.map((range, i) => {
    const share = i === ranges.length - 1 ? left : total > 0 ? (seconds * lines[i]) / total : seconds / ranges.length;
    left -= share;
    return { range, seconds: share };
  });
}

/** Save pressed at `t`: finalizing, the run closed. Null when there is nothing to save or it was already saved or discarded. */
export function startFinalizing(s: ReadingSession, t: number): ReadingSession | null {
  if (!isLive(s) || rangesOf(s).length === 0) return null;
  const paused = s.status === 'in-progress' ? pause(s, t) : s;
  return { ...paused, status: 'finalizing', step: 'stop', endedAt: s.endedAt ?? t, finalizingAt: s.finalizingAt ?? t };
}

export const markSent = (s: ReadingSession, index: number): ReadingSession => (s.status === 'finalizing' ? { ...s, sent: Math.max(s.sent, index + 1) } : s);

export function complete(s: ReadingSession): ReadingSession {
  return s.status === 'finalizing' && s.sent >= rangesOf(s).length ? { ...s, status: 'completed' } : s;
}

export function discard(s: ReadingSession, t: number): ReadingSession {
  if (!isLive(s)) return s;
  return { ...closed(s, t), status: 'discarded', endedAt: s.endedAt ?? t };
}

/**
 * A session found in storage at `t`, as the screen should hold it: any run closed at what was last written (or the
 * idle limit), an in-progress one paused; and what to offer. Null offer: nothing to offer (completed, discarded).
 */
export function recover(s: ReadingSession, t: number): { session: ReadingSession; offer: Offer | null } {
  if (!isLive(s)) return { session: s, offer: null };
  const held = closed(s, Math.min(s.savedAt, t));
  const session: ReadingSession = held.status === 'in-progress' ? { ...held, status: 'paused', away: false } : held;
  const stale = t - s.savedAt > STALE_MS;
  return { session, offer: s.status === 'finalizing' || stale ? 'finish' : 'resume' };
}

/** Whether a session left in the background (screen still open) has been away so long it should be offered, not resumed. */
export const staleAt = (s: ReadingSession, t: number): boolean => t - s.savedAt > STALE_MS;

// ---------------------------------------------------------------- the log check

/** A log row as weekEntries gives it (lib/week-report `DetailRow`): its kind and undo record. */
export type LoggedRow = { kind: string; undo: string | null };

/** Which of the session's ranges (by index in `rangesOf`) the log already has: rows recorded with this session's start. */
export function loggedOf(s: ReadingSession, rows: readonly LoggedRow[]): Set<number> {
  const ends = new Set<number>();
  for (const row of rows) {
    if (row.kind !== READ_LOG || !row.undo) continue;
    try {
      const r = (JSON.parse(row.undo) as { r?: { a?: unknown; g?: unknown } }).r;
      if (!r || r.a !== s.startedAt || !Array.isArray(r.g) || r.g.length === 0) continue;
      const last = r.g[r.g.length - 1];
      if (Array.isArray(last) && typeof last[1] === 'number') ends.add(last[1]);
    } catch {
      // A damaged record is not this session's.
    }
  }
  const out = new Set<number>();
  rangesOf(s).forEach((range, i) => {
    if (ends.has(range.end)) out.add(i);
  });
  return out;
}

// ---------------------------------------------------------------- finalizing

const inFlight = new Set<string>();

export type FinalizeDeps<R> = {
  now: () => number;
  /** Writes the session at once (storage). */
  save: (s: ReadingSession) => void;
  /** The log rows since the session began (only read when the session was already finalizing). */
  logged: (s: ReadingSession) => Promise<readonly LoggedRow[]>;
  /** The store's `logRead`: resolves null when it recorded nothing (busy), rejects when the commit failed. */
  send: (range: AyahRange, startedAt: number, seconds: number | null) => Promise<R | null>;
};

export class NotSavedError extends Error {
  constructor(public session: ReadingSession) {
    super('Reading not saved');
  }
}

/**
 * Saves the session's reading exactly once (see the module's comment). Resolves the completed session and what the
 * store returned for each range it recorded now (ranges found already logged return nothing). Null when there is
 * nothing to do (already completed or discarded, nothing read, or this session is being saved already). Rejects with
 * `NotSavedError` (holding the session as written: finalizing, `sent` so far) when a call did not record.
 */
export async function finalize<R>(s: ReadingSession, deps: FinalizeDeps<R>): Promise<{ session: ReadingSession; results: R[] } | null> {
  if (inFlight.has(s.id)) return null;
  const wasFinalizing = s.status === 'finalizing';
  const started = startFinalizing(s, deps.now());
  if (!started) return null;
  inFlight.add(s.id);
  let cur = started;
  try {
    deps.save(cur);
    const plan = sendPlan(cur);
    const already = wasFinalizing && cur.sent < plan.length ? loggedOf(cur, await deps.logged(cur)) : new Set<number>();
    const results: R[] = [];
    for (let i = cur.sent; i < plan.length; i++) {
      if (!already.has(i)) {
        const result = await deps.send(plan[i].range, cur.startedAt, plan[i].seconds);
        if (result === null) throw new NotSavedError(cur);
        results.push(result);
      }
      cur = markSent(cur, i);
      deps.save(cur);
    }
    cur = complete(cur);
    deps.save(cur);
    return { session: cur, results };
  } catch (error) {
    if (error instanceof NotSavedError) throw error;
    throw new NotSavedError(cur);
  } finally {
    inFlight.delete(s.id);
  }
}

// ---------------------------------------------------------------- storage

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const STATUSES: readonly SessionStatus[] = ['in-progress', 'paused', 'finalizing', 'completed', 'discarded'];
const AYAHS = 6236;
const isAyah = (v: unknown): v is number => isInt(v) && v >= 1 && v <= AYAHS;

/** A stored session, or null when missing or damaged in any field. */
export function readSession(raw: string | null): ReadingSession | null {
  if (!raw) return null;
  let v: Record<string, unknown>;
  try {
    v = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object' || v.v !== 1) return null;
  const ok =
    typeof v.id === 'string' &&
    v.id.length > 0 &&
    STATUSES.includes(v.status as SessionStatus) &&
    (v.step === 'read' || v.step === 'stop') &&
    isAyah(v.from) &&
    isAyah(v.end) &&
    (v.end as number) >= (v.from as number) &&
    typeof v.more === 'boolean' &&
    isNum(v.startedAt) &&
    (v.endedAt === null || isNum(v.endedAt)) &&
    isNum(v.banked) &&
    (v.banked as number) >= 0 &&
    (v.runFrom === null || isNum(v.runFrom)) &&
    typeof v.away === 'boolean' &&
    isNum(v.touchedAt) &&
    isNum(v.idleMs) &&
    (v.idleMs as number) > 0 &&
    isNum(v.savedAt) &&
    (v.reached === null || (isAyah(v.reached) && (v.reached as number) >= (v.from as number))) &&
    Array.isArray(v.extra) &&
    v.extra.every((r) => r && typeof r === 'object' && isAyah((r as AyahRange).start) && isAyah((r as AyahRange).end) && (r as AyahRange).end >= (r as AyahRange).start) &&
    isInt(v.sent) &&
    (v.sent as number) >= 0 &&
    (v.finalizingAt === null || isNum(v.finalizingAt));
  if (!ok) return null;
  return {
    v: 1,
    id: v.id as string,
    status: v.status as SessionStatus,
    step: v.step as 'read' | 'stop',
    from: v.from as number,
    end: v.end as number,
    more: v.more as boolean,
    startedAt: v.startedAt as number,
    endedAt: v.endedAt as number | null,
    banked: v.banked as number,
    runFrom: v.runFrom as number | null,
    away: v.away as boolean,
    touchedAt: v.touchedAt as number,
    idleMs: v.idleMs as number,
    savedAt: v.savedAt as number,
    reached: v.reached as number | null,
    extra: (v.extra as AyahRange[]).map((r) => ({ start: r.start, end: r.end })),
    sent: v.sent as number,
    finalizingAt: v.finalizingAt as number | null,
  };
}

/** The session kept on this phone, or null. */
export function loadSession(): ReadingSession | null {
  try {
    return readSession(Storage.getItemSync(SESSION_KEY));
  } catch {
    return null;
  }
}

/** Writes the session now, stamped `savedAt` = `t`. A failed write is only a lost convenience: reading still saves. */
export function storeSession(s: ReadingSession, t: number): ReadingSession {
  const stamped = { ...s, savedAt: t };
  try {
    Storage.setItemSync(SESSION_KEY, JSON.stringify(stamped));
  } catch {
    // Recovery after a crash is lost; nothing else is.
  }
  return stamped;
}

/** Forgets the session kept on this phone: Start over and a restore replace the progress it would be saved into. */
export function clearSession(): void {
  try {
    Storage.removeItemSync(SESSION_KEY);
  } catch {
    // Nothing kept, or nothing to do.
  }
}

/**
 * Writes no more than once every `everyMs`, the last state always written (trailing); `force` writes at once.
 * `write` receives the state and the time it is written.
 */
export function sessionWriter(write: (s: ReadingSession, t: number) => void, everyMs = WRITE_EVERY_MS, clock: () => number = Date.now) {
  let last = -Infinity;
  let pending: ReadingSession | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!pending) return;
    const t = clock();
    write(pending, t);
    last = t;
    pending = null;
  };
  return {
    save(s: ReadingSession, force = false) {
      pending = s;
      const t = clock();
      if (force || t - last >= everyMs) flush();
      else if (!timer) timer = setTimeout(flush, Math.max(0, everyMs - (t - last)));
    },
    flush,
    /** Drops a pending write (the screen is going and wrote what it needed). */
    cancel() {
      if (timer) clearTimeout(timer);
      timer = null;
      pending = null;
    },
  };
}
