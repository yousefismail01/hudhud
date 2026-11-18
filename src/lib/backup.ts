/**
 * The backup of a signed-in reciter's own data: everything needed to put the
 * app back exactly as it was on another phone. Pure: the database is read and
 * written in lib/db (`exportAll` / `importAll`), the server is lib/backup-api,
 * and when a backup goes up or comes down is lib/backup-engine.
 *
 * A backup is private to its owner (see supabase/migrations/…_backup.sql). It
 * has nothing to do with sharing (lib/social), which shows a summary to others
 * and stays opt-in.
 *
 * The document (`Backup`) holds:
 *   - progress: every `ayah_progress` row, as runs of neighbouring ayahs that
 *     are alike (a recitation writes its whole range with one time, so a full
 *     Quran is a few hundred runs, not 6,236 rows). Lossless.
 *   - log: every `review_log` row, with what it keeps to be deleted exactly (lib/rewind): its
 *     `seq` and `undo`, on rows saved from version 2 on. From version 3 it travels in columns
 *     (`wireOf`, `wireLog`); in memory it is rows either way.
 *   - edits: every edit of what is memorized with what it replaced (`progress_edits`), version 2 on.
 *   - settings: every `settings` row as saved (plan settings, the agenda's
 *     keys, khatm, pace, freezes, holds, by heart, hints, sounds and haptics,
 *     the onboarded flag…), except what belongs to the phone (`isLocalKey`).
 *     All of them rather than a list, so a key added later is never forgotten.
 *   - plans: the newest `PLAN_DAYS` saved day plans only. Today's is needed so
 *     a restore on the same day keeps what was already recited as done (a fresh
 *     build would ask for the recent block again), and the day before's because
 *     a recitation begun before midnight is credited to it. Older plans are
 *     never read by the app, and would be most of the backup's size.
 *
 * Everything is arrays, not objects keyed by name: the server keeps the
 * document as jsonb, which reorders object keys, and the order here is part of
 * what makes two backups of the same data identical.
 */
import { TOTAL_AYAHS } from '@/data/quran';
import type { LogRow, ProgressRow } from '@/lib/db';
import type { AyahStateValue } from '@/lib/strength';

/**
 * The document's format. A reader refuses anything newer than it knows. 3: the log goes up in
 * columns (`wireOf`); versions 1 and 2, with the log as rows, are still read.
 */
export const BACKUP_VERSION = 3;
export const BACKUP_APP = 'hudhud';
/** Saved day plans carried: today's and the one before. */
export const PLAN_DAYS = 2;
/** The most a backup may weigh as JSON text; the server refuses more (keep in step with the migration). */
export const MAX_BACKUP_BYTES = 4_000_000;

/** Everything the four tables hold, as rows. What `exportAll` reads and `importAll` writes. */
export type Dump = {
  progress: ProgressRow[];
  /** `seq` and `undo` on rows that keep them (lib/rewind); absent on older rows. */
  log: (LogRow & { seq?: number; undo?: string | null })[];
  plans: { day: string; json: string }[];
  settings: { key: string; value: string }[];
  /** Edits of what is memorized with what they replaced (lib/rewind); absent before version 2. */
  edits?: { seq: number; at: number; data: string }[];
};

/** Neighbouring ayahs with the same row: first, last, state, strength, last reviewed, memorized, updated. */
export type ProgressRun = [number, number, AyahStateValue, number, number, number, number];
/** A log row: day, kind, title, rating, noor, at; then, on rows that keep them, seq and undo (JSON or null). */
export type LogEntry = [string, string, string, string, number, number] | [string, string, string, string, number, number, number, string | null];
/** An edit of what is memorized: seq, at, what it wrote and replaced (lib/rewind `EditUndo`, JSON). */
export type EditEntry = [number, number, string];

export type Backup = {
  app: typeof BACKUP_APP;
  v: number;
  /** When it was taken (ms), by the phone's clock. Not part of the content. */
  at: number;
  /** The install that took it. Not part of the content. */
  device: string;
  progress: ProgressRun[];
  log: LogEntry[];
  /** [day, json], oldest first. */
  plans: [string, string][];
  /** [key, value], by key. */
  settings: [string, string][];
  /** By seq. Absent in version 1. */
  edits?: EditEntry[];
};

/**
 * Settings that belong to the phone, not the reciter, and never travel:
 * the theme (iPad and iPhone may differ, and it already outlives a start over),
 * anything a development build keeps (`dev_…`), and the backup layer's own
 * (`backup_…`). The sign-in session and the notification permission are not in
 * this database at all.
 */
export function isLocalKey(key: string): boolean {
  // `assigned`: a class's open assignments (lib/assigned), a copy of what the server holds for the account.
  return key === 'appearance' || key === 'assigned' || key.startsWith('dev_') || key.startsWith('backup_');
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (value: unknown): value is string => typeof value === 'string' && DAY.test(value);
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** jsonb takes neither NUL nor half a surrogate pair; a name cut mid-emoji must not stop every backup. */
function clean(text: string): string {
  if (!/[\u0000\uD800-\uDFFF]/.test(text)) return text;
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 0) continue;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += text[i] + text[i + 1];
        i++;
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) continue;
    out += text[i];
  }
  return out;
}

const sameRow = (a: ProgressRow, b: ProgressRow) =>
  a.state === b.state &&
  a.strength === b.strength &&
  a.last_reviewed_at === b.last_reviewed_at &&
  a.memorized_at === b.memorized_at &&
  a.updated_at === b.updated_at;

/** The document for what the database holds. The same rows always give the same document, whatever order they came in. */
export function snapshotOf(dump: Dump, meta: { at: number; device: string }): Backup {
  const rows = [...dump.progress].sort((a, b) => a.ayah_id - b.ayah_id);
  const progress: ProgressRun[] = [];
  let first: ProgressRow | null = null;
  let last = 0;
  const close = () => {
    if (first) progress.push([first.ayah_id, last, first.state, first.strength, first.last_reviewed_at, first.memorized_at, first.updated_at]);
  };
  for (const row of rows) {
    if (first && row.ayah_id === last + 1 && sameRow(first, row)) {
      last = row.ayah_id;
      continue;
    }
    close();
    first = row;
    last = row.ayah_id;
  }
  close();
  return {
    app: BACKUP_APP,
    v: BACKUP_VERSION,
    at: meta.at,
    device: meta.device,
    progress,
    // In the order the app reads them (by time); rows of one instant keep the order given.
    log: dump.log
      .map((row, i) => ({ row, i }))
      .sort((a, b) => a.row.at - b.row.at || a.i - b.i)
      .map(({ row }): LogEntry =>
        typeof row.seq === 'number'
          ? [row.day, clean(row.kind), clean(row.title), clean(row.rating), row.noor, row.at, row.seq, row.undo == null ? null : clean(row.undo)]
          : [row.day, clean(row.kind), clean(row.title), clean(row.rating), row.noor, row.at],
      ),
    plans: [...dump.plans]
      .sort((a, b) => a.day.localeCompare(b.day))
      .slice(-PLAN_DAYS)
      .map((plan): [string, string] => [plan.day, clean(plan.json)]),
    settings: dump.settings
      .filter((setting) => !isLocalKey(setting.key))
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      .map((setting): [string, string] => [clean(setting.key), clean(setting.value)]),
    edits: [...(dump.edits ?? [])].sort((a, b) => a.seq - b.seq).map((e): EditEntry => [e.seq, e.at, clean(e.data)]),
  };
}

/**
 * The log as it travels (version 3 on), in columns rather than one array a row: the log is nine
 * tenths of a backup, and most of a row is the same few words (kind, rating, day, title) and
 * timestamps close to each other. Lossless: `logOfWire(wireLog(log))` is `log` exactly.
 *
 *   ['cols', words, days, kinds, titles, ratings, noor, at, seq, undo]
 *
 * `words` is each distinct string once; `days` runs of [word, count]; `kinds`, `titles` and
 * `ratings` index `words`; `at` is each time less the one before (the first as it is); `seq` each
 * less the previous row's that has one, null for a row without (an older row, with no undo either);
 * `undo` the undo text with its quotes swapped (`"` and `'`, so it needs no escaping inside the
 * document) and every 12–13 digit whole number, the timestamps, written as its distance from the
 * row's own time in base 36 (`~` before it, `!` after; a `~` or `!` already there doubles as `~~`, `~!`).
 */
type WireLog = ['cols', string[], (string | number)[], number[], number[], number[], number[], number[], (number | null)[], (string | null)[]];

// Not a number followed by a letter or digit (inside a word), so a written distance always ends where the next character cannot continue it.
const STAMP = /~|!|(?<![0-9.\-eE])[1-9][0-9]{11,12}(?![0-9a-zA-Z.])/g;
const swapQuotes = (text: string) => text.replace(/["']/g, (c) => (c === '"' ? "'" : '"'));

function packUndo(undo: string, at: number): string {
  return swapQuotes(undo).replace(STAMP, (m) => {
    if (m === '~') return '~~';
    if (m === '!') return '~!';
    const d = at - Number(m);
    return d >= 0 ? `~${d.toString(36)}` : `!${(-d).toString(36)}`;
  });
}

function unpackUndo(text: string, at: number): string {
  const out = text.replace(/~~|~!|~[0-9a-z]+|![0-9a-z]+/g, (m) => {
    if (m === '~~') return '~';
    if (m === '~!') return '!';
    const n = parseInt(m.slice(1), 36);
    return String(m[0] === '~' ? at - n : at + n);
  });
  return swapQuotes(out);
}

/** The log in columns (see `WireLog`). */
export function wireLog(log: LogEntry[]): WireLog {
  const words: string[] = [];
  const index = new Map<string, number>();
  const word = (w: string) => {
    let i = index.get(w);
    if (i === undefined) {
      i = words.length;
      words.push(w);
      index.set(w, i);
    }
    return i;
  };
  const days: (string | number)[] = [];
  const kinds: number[] = [];
  const titles: number[] = [];
  const ratings: number[] = [];
  const noor: number[] = [];
  const at: number[] = [];
  const seq: (number | null)[] = [];
  const undo: (string | null)[] = [];
  let lastAt = 0;
  let lastSeq = 0;
  let lastDay = -1;
  for (const [day, kind, title, rating, n, time, s, u] of log) {
    const d = word(day);
    if (d === lastDay) (days[days.length - 1] as number)++;
    else days.push(d, 1);
    lastDay = d;
    kinds.push(word(kind));
    titles.push(word(title));
    ratings.push(word(rating));
    noor.push(n);
    at.push(time - lastAt);
    lastAt = time;
    if (typeof s === 'number') {
      seq.push(s - lastSeq);
      lastSeq = s;
      undo.push(u == null ? null : packUndo(u, time));
    } else {
      seq.push(null);
      undo.push(null);
    }
  }
  return ['cols', words, days, kinds, titles, ratings, noor, at, seq, undo];
}

const isWire = (field: unknown): field is unknown[] => Array.isArray(field) && field[0] === 'cols';

/**
 * The rows of a log in columns, as `wireLog` wrote them; anything that does not add up (a column
 * of the wrong length, a word out of range) reads as no log at all and is counted once as dropped.
 * Each row is then checked as a row of an older backup is.
 */
function rowsOfWire(field: unknown[]): unknown[] | null {
  const [, words, days, kinds, titles, ratings, noor, at, seq, undo] = field as unknown[][];
  if (![words, days, kinds, titles, ratings, noor, at, seq, undo].every(Array.isArray)) return null;
  const n = kinds.length;
  if (![titles, ratings, noor, at, seq, undo].every((c) => c.length === n) || !words.every((w) => typeof w === 'string')) return null;
  const wordOf = (i: unknown) => (Number.isInteger(i) && (i as number) >= 0 && (i as number) < words.length ? (words[i as number] as string) : null);
  const dayOf: (string | null)[] = [];
  for (let i = 0; i + 1 < days.length; i += 2) {
    const count = days[i + 1];
    if (!Number.isInteger(count) || (count as number) < 1 || dayOf.length + (count as number) > n) return null;
    for (let k = 0; k < (count as number); k++) dayOf.push(wordOf(days[i]));
  }
  if (dayOf.length !== n) return null;
  const rows: unknown[] = [];
  let time = 0;
  let lastSeq = 0;
  for (let i = 0; i < n; i++) {
    if (typeof at[i] !== 'number') return null;
    time += at[i] as number;
    const row: unknown[] = [dayOf[i], wordOf(kinds[i]), wordOf(titles[i]), wordOf(ratings[i]), noor[i], time];
    if (typeof seq[i] === 'number') {
      lastSeq += seq[i] as number;
      const u = undo[i];
      row.push(lastSeq, typeof u === 'string' ? unpackUndo(u, time) : u);
    }
    rows.push(row);
  }
  return rows;
}

/**
 * The document as it goes to the server: the log in columns (`wireLog`), everything else as it is.
 * `readBackup` reads it back to the same `Backup`.
 */
export function wireOf(backup: Backup): Omit<Backup, 'log'> & { log: unknown[] } {
  // Only a backup with a version and a log of rows is put in columns (and so marked version 3, which an older app refuses
  // rather than misread); anything else goes as it is, for the server to refuse.
  const good = Array.isArray(backup.log) && Number.isInteger(backup.v) && backup.v >= 1;
  return good ? { ...backup, v: Math.max(backup.v, BACKUP_VERSION), log: wireLog(backup.log) } : backup;
}

/** The rows a backup restores. */
export function dumpOf(backup: Backup): Dump {
  const progress: ProgressRow[] = [];
  for (const [start, end, state, strength, last_reviewed_at, memorized_at, updated_at] of backup.progress) {
    for (let ayah_id = start; ayah_id <= end; ayah_id++) progress.push({ ayah_id, state, strength, last_reviewed_at, memorized_at, updated_at });
  }
  return {
    progress,
    log: backup.log.map(([day, kind, title, rating, noor, at, seq, undo]) => (typeof seq === 'number' ? { day, kind, title, rating, noor, at, seq, undo: undo ?? null } : { day, kind, title, rating, noor, at })),
    plans: backup.plans.map(([day, json]) => ({ day, json })),
    settings: backup.settings.map(([key, value]) => ({ key, value })),
    ...(backup.edits?.length ? { edits: backup.edits.map(([seq, at, data]) => ({ seq, at, data })) } : {}),
  };
}

export type BackupRead =
  | { ok: true; backup: Backup; /** Entries that could not be read and were left out. */ dropped: number }
  /** `newer`: made by a later version of the app. `unreadable`: not a backup at all. Neither is ever restored. */
  | { ok: false; reason: 'newer' | 'unreadable' };

/**
 * Reads a backup as it came from the server (or its JSON text), checking every
 * field as `readPlan` and `readAgenda` do: an entry that is not what it should
 * be is dropped, never thrown on. A document from a newer format is refused
 * whole, since this version cannot know what it would be losing.
 */
export function readBackup(input: unknown): BackupRead {
  let value = input;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return { ok: false, reason: 'unreadable' };
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, reason: 'unreadable' };
  const doc = value as Record<string, unknown>;
  if (doc.app !== BACKUP_APP || typeof doc.v !== 'number' || !Number.isInteger(doc.v) || doc.v < 1) return { ok: false, reason: 'unreadable' };
  if (doc.v > BACKUP_VERSION) return { ok: false, reason: 'newer' };
  let dropped = 0;
  const list = (field: unknown): unknown[] => {
    if (Array.isArray(field)) return field;
    if (field !== undefined) dropped++;
    return [];
  };

  const progress: ProgressRun[] = [];
  const seen = new Uint8Array(TOTAL_AYAHS + 2);
  for (const run of list(doc.progress)) {
    if (!Array.isArray(run) || run.length < 7) {
      dropped++;
      continue;
    }
    const [start, end, state, strength, reviewed, memorized, updated] = run as unknown[];
    const good =
      Number.isInteger(start) &&
      Number.isInteger(end) &&
      (start as number) >= 1 &&
      (end as number) <= TOTAL_AYAHS &&
      (start as number) <= (end as number) &&
      (state === 0 || state === 1 || state === 2) &&
      isCount(strength) &&
      strength <= 1 &&
      isCount(reviewed) &&
      isCount(memorized) &&
      isCount(updated);
    // An ayah has one row: a run that covers one already read is damage.
    let overlaps = false;
    if (good) for (let id = start as number; id <= (end as number); id++) overlaps ||= seen[id] === 1;
    if (!good || overlaps) {
      dropped++;
      continue;
    }
    for (let id = start as number; id <= (end as number); id++) seen[id] = 1;
    progress.push([start as number, end as number, state as AyahStateValue, strength as number, reviewed as number, memorized as number, updated as number]);
  }

  const log: LogEntry[] = [];
  let logRows: unknown[] = list(doc.log);
  if (isWire(doc.log)) {
    const rows = rowsOfWire(doc.log);
    if (!rows) dropped++;
    logRows = rows ?? [];
  }
  for (const entry of logRows) {
    if (!Array.isArray(entry) || entry.length < 6) {
      dropped++;
      continue;
    }
    const [day, kind, title, rating, noor, at, seq, undo] = entry as unknown[];
    if (isDay(day) && typeof kind === 'string' && typeof title === 'string' && typeof rating === 'string' && isCount(noor) && isCount(at)) {
      // What a row keeps for deletion is read only whole; without it the row is an older one, deleted as such.
      if (Number.isInteger(seq) && (seq as number) > 0 && (undo === null || typeof undo === 'string')) log.push([day, kind, title, rating, noor, at, seq as number, undo]);
      else log.push([day, kind, title, rating, noor, at]);
    } else dropped++;
  }

  const edits: EditEntry[] = [];
  const seqs = new Set<number>();
  for (const edit of list(doc.edits)) {
    if (Array.isArray(edit) && Number.isInteger(edit[0]) && edit[0] > 0 && !seqs.has(edit[0]) && isCount(edit[1]) && typeof edit[2] === 'string') {
      seqs.add(edit[0]);
      edits.push([edit[0], edit[1], edit[2]]);
    } else dropped++;
  }

  const pairs = (field: unknown, key: (k: string) => boolean): [string, string][] => {
    const out = new Map<string, string>();
    for (const pair of list(field)) {
      if (Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'string' && key(pair[0]) && !out.has(pair[0])) out.set(pair[0], pair[1]);
      else dropped++;
    }
    return [...out];
  };
  const plans = pairs(doc.plans, isDay);
  // A phone's own keys are never taken from a backup, whoever wrote it.
  const settings = pairs(doc.settings, (k) => k.length > 0 && k.length <= 64 && !isLocalKey(k));
  return {
    ok: true,
    dropped,
    backup: { app: BACKUP_APP, v: doc.v, at: isCount(doc.at) ? doc.at : 0, device: typeof doc.device === 'string' ? doc.device : '', progress, log, plans, settings, ...(doc.edits !== undefined ? { edits } : {}) },
  };
}

const encoder = typeof TextEncoder === 'function' ? new TextEncoder() : null;

/**
 * A short fingerprint of a string (two 32-bit mixes, 16 hex digits): for telling a changed backup
 * from an unchanged one, nothing more. The text is taken as UTF-8 four bytes at a step (the encoding
 * is native, the loop a quarter as long as one a character), then the bytes left over and the length;
 * where there is no `TextEncoder`, a character at a step. Little-endian, as every phone is. Shifts and
 * adds in the loop, not `Math.imul`: a call a step is most of the time where builtins are not inlined.
 */
export function fingerprint(text: string): string {
  let a = 0xdeadbeef | 0;
  let b = 0x41c6ce57 | 0;
  let length = text.length;
  if (encoder) {
    const bytes = encoder.encode(text);
    length = bytes.length;
    const words = new Int32Array(bytes.buffer, bytes.byteOffset, length >> 2);
    // Shifts and adds only in the loop (no call a step): two one-at-a-time mixes, kept apart.
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      a = (a + w) | 0;
      a = (a + (a << 10)) | 0;
      a ^= a >>> 6;
      b = (b ^ w) | 0;
      b = (b + (b << 3) + (b << 15)) | 0;
      b ^= b >>> 11;
    }
    for (let i = words.length << 2; i < length; i++) {
      a = Math.imul(a ^ bytes[i], -1640531535);
      b = Math.imul(b ^ bytes[i], 1597334677);
    }
  } else {
    for (let i = 0; i < length; i++) {
      const code = text.charCodeAt(i);
      a = (a + code) | 0;
      a = (a + (a << 10)) | 0;
      a ^= a >>> 6;
      b = (b ^ code) | 0;
      b = (b + (b << 3) + (b << 15)) | 0;
      b ^= b >>> 11;
    }
  }
  a = Math.imul(a ^ length, 2246822507);
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (b >>> 0).toString(16).padStart(8, '0') + (a >>> 0).toString(16).padStart(8, '0');
}

/** The last content fingerprinted and its fingerprint: an unchanged backup (the usual look) is compared, not hashed again. */
let lastHash: { text: string; hash: string } | null = null;

/**
 * The content's fingerprint: the same for the same data whenever and wherever it was taken. The
 * content is its JSON text (cheap, native); when that is the text hashed last time, the answer is
 * the one given then (a string comparison), so only a change is hashed.
 */
export function hashOf(backup: Backup): string {
  const text = JSON.stringify([backup.v, backup.progress, backup.log, backup.plans, backup.settings, ...(backup.edits?.length ? [backup.edits] : [])]);
  if (lastHash?.text === text) return lastHash.hash;
  const hash = fingerprint(text);
  lastHash = { text, hash };
  return hash;
}

/** The backup's weight as the server measures it, near enough: UTF-8 bytes of its JSON as sent (`wireOf`). */
export function bytesOf(backup: Backup): number {
  const text = JSON.stringify(wireOf(backup));
  let bytes = text.length;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code > 0x7f) bytes += code > 0x7ff ? 2 : 1;
  }
  return bytes;
}

/** Set up at all, and anything recited: what "no progress on this phone" is decided from. */
export function standingOf(backup: Backup): { onboarded: boolean; recited: boolean } {
  return { onboarded: backup.settings.some(([key, value]) => key === 'onboarded' && value === '1'), recited: backup.log.length > 0 };
}

/** The three facts a backup is described by, on both sides of a choice. */
export type Facts = {
  /** Sections kept (`overview().sections`). */
  sections: number;
  streak: number;
  /** The last day anything was recited or read (YYYY-MM-DD), or null. */
  lastDay: string | null;
};

export const NO_FACTS: Facts = { sections: 0, streak: 0, lastDay: null };

/** Facts as the server gave them, or what is readable of them. */
export function readFacts(value: unknown): Facts {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const whole = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
  return { sections: Math.min(556, whole(v.sections)), streak: whole(v.streak), lastDay: isDay(v.lastDay) ? v.lastDay : isDay(v.last_day) ? v.last_day : null };
}

// ---------------------------------------------------------------- what to do

/** The server's backup without its document. */
export type Head = {
  /** Counts up by one with every write: what orders them. */
  rev: number;
  /** The install that wrote it. */
  device: string;
  hash: string;
  /** When the server took it (ms). */
  at: number;
  facts: Facts;
};

/** What this phone last wrote or took for an account: the backup it descends from. */
export type Lineage = { user: string; rev: number; hash: string; /** When, by this phone's clock (ms). */ at: number };

export type Standing = { onboarded: boolean; recited: boolean; hash: string };

export type Verdict =
  /** Nothing to send and nothing to ask. */
  | { do: 'nothing' }
  /** Send this phone's data; `seen` is the server revision it replaces (0: none). */
  | { do: 'upload'; seen: number }
  /** The server already holds exactly this: remember it as ours. */
  | { do: 'adopt' }
  /**
   * Take the account's backup without asking, as any app with an account does: nothing was recited on this
   * phone, or another phone wrote since and nothing here is unsaved. Nothing of the reciter's is lost either way.
   */
  | { do: 'restore' }
  /**
   * Both sides hold something and they differ: ask which to keep. `different`: this phone never
   * followed that backup (a first sign-in here, or someone else's phone). `newer`: another phone
   * wrote since this one last looked.
   */
  | { do: 'ask'; why: 'different' | 'newer' };

/**
 * The whole rule for a signed-in phone, in one place:
 *
 *  - No backup on the account: send this phone's once it is set up.
 *  - The account's backup is the one this phone last wrote or took (same
 *    revision, or written by this very install): keep sending changes.
 *  - Otherwise the two are strangers. The same content: adopt it. Nothing
 *    recited here: offer the restore. Both have something: ask, and until the
 *    answer send nothing.
 *
 * Nothing is ever merged, and neither side is replaced without being asked.
 */
export function decide(input: { user: string; device: string; local: Standing; head: Head | null; lineage: Lineage | null }): Verdict {
  const { local, head } = input;
  const lineage = input.lineage && input.lineage.user === input.user ? input.lineage : null;
  if (!head) return local.onboarded ? { do: 'upload', seen: 0 } : { do: 'nothing' };
  // Ours: this install wrote it, or it is the very backup (revision and content) this phone last took or matched.
  const ours = lineage !== null && (head.device === input.device || (lineage.rev === head.rev && lineage.hash === head.hash));
  if (ours) {
    // Started over on this phone: the new setup replaces the backup once it is finished, as it replaced the phone's.
    if (!local.onboarded) return { do: 'nothing' };
    return local.hash === head.hash ? { do: 'nothing' } : { do: 'upload', seen: head.rev };
  }
  if (local.onboarded && local.hash === head.hash) return { do: 'adopt' };
  if (!local.onboarded || !local.recited) return { do: 'restore' };
  // Another phone of theirs wrote since, and this one holds nothing it has not already backed up: follow it.
  if (lineage && local.hash === lineage.hash) return { do: 'restore' };
  return { do: 'ask', why: lineage ? 'newer' : 'different' };
}

/** "just now", "2 min ago", "3 h ago", "yesterday", "5 days ago", then the date. */
export function agoText(at: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - at) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  return new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "16 Nov", with the year when it is not this one; "Never" for no day. */
export function dayText(day: string | null, now: number): string {
  if (!day) return 'Never';
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(y, m - 1, d, 12);
  const sameYear = new Date(now).getFullYear() === y;
  return date.toLocaleDateString(undefined, sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}
