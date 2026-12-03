/**
 * Deleting an entry from History as if it had never happened (pure; the store's `deleteEntry` commits it).
 *
 * Every change to progress from version 2 of the database on keeps what it replaced:
 *   - a recitation (any kind, a logged session too) keeps, on its `review_log` row (`undo`), the rows of
 *     the ayahs it wrote as they were just before it, the task's ranges, new lines or review, and the
 *     rating: everything `ayahAfter` (lib/recitation) needs to work the recitation out again. And what
 *     it moved beside progress: the review walk, a long ayah's parts, goals it met, by heart it ended,
 *     the khatm (a reading session).
 *   - an edit of what is memorized (the editor, a quick fix on the path) keeps its rows and the rows
 *     they replaced (`progress_edits`).
 * Each has a `seq`, one count across both, which is the order they happened in.
 *
 * Deleting entry E puts E's ayahs back as they were just before it, then works out again, in order,
 * every later recitation and edit that touched any of them (`rewind`). A recitation's effect on an
 * ayah depends only on that ayah's own row (`ayahAfter`), so this is exactly the state the same
 * history without E gives, ayah by ayah (property-tested in rewind.test.ts). The later entries'
 * kept rows are rewritten to match, so deleting another one afterwards is exact too.
 *
 * Entries saved before this existed keep nothing (`undo` null): deleting one takes it out of the log
 * (noor, streak, History) and leaves progress as it is, and the confirmation says so (`deletionWords`).
 *
 * Runs are compact: neighbouring ayahs alike are one run, as the backup stores progress; an ayah
 * with no row (or a row of zeros, which reads the same) is a run of two numbers.
 */
import { type DaysSet } from '@/lib/schedule';
import { type AyahRange, juzOfAyah, juzRange, passageOfAyah, passageRange } from '@/data/quran';
import { mergeRanges } from '@/lib/labels';
import { type Evidence, evidenceOfAyahs, MAX_EVIDENCE, readEvidence } from '@/lib/memory-model';
import type { LogRow, ProgressRow } from '@/lib/db';
import { type FreezeChange, type FreezeState, resettleFreezes } from '@/lib/freeze';
import { type DatedGoal, goalMet, rangeOfGoal } from '@/lib/goals';
import { type HeartItem, NO_HEART, stillHeld } from '@/lib/heart';
import { firstUnreadFrom, type KhatmState, rangesWithout, readOf } from '@/lib/khatm';
import { type PaceState, speedOf, sameSpeed } from '@/lib/pace';
import { type Agenda, type PartRating, type PlanSettings, type Task } from '@/lib/plan';
import { rebuildDay } from '@/lib/rebuild';
import { attemptAround, endsAttempt, heldParts, type KeptEntry, keptEntries } from '@/lib/long-ayah';
import { ayahAfter, type Prior, priorOf } from '@/lib/recitation';
import { type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState, type AyahStateValue, type Confidence, dayKey, SETTLED_GAP_DAYS, type SettleRun, settleGapIn } from '@/lib/strength';

/** Ayahs `first`..`last` with no row, or with one row: state, strength, last reviewed, memorized. */
export type PriorRun = [number, number] | [number, number, AyahStateValue, number, number, number];

/**
 * The snapshot holds strength as a 32-bit float (lib/snapshot), and a recitation is worked out from
 * that: so is a replay, step by step (`f32`). Kept rows write the shortest decimal that is the same
 * 32-bit float (0.9, not 0.8999999761581421), and are read back through it.
 */
const f32 = (p: Prior): Prior => ({ ...p, strength: Math.fround(p.strength) });
export function shortStrength(x: number): number {
  const want = Math.fround(x);
  for (let digits = 1; digits <= 9; digits++) {
    const v = Number(x.toPrecision(digits));
    if (Math.fround(v) === want) return v;
  }
  return x;
}

export const isNone = (p: Prior) => !p.state && !p.strength && !p.reviewedAt && !p.memorizedAt;
const same = (a: Prior, b: Prior) => a.state === b.state && a.strength === b.strength && a.reviewedAt === b.reviewedAt && a.memorizedAt === b.memorizedAt;

/** The rows as runs, by ayah. */
export function runsOf(priors: Map<number, Prior>): PriorRun[] {
  const ids = [...priors.keys()].sort((a, b) => a - b);
  const runs: PriorRun[] = [];
  let first = 0;
  let last = 0;
  let row: Prior | null = null;
  const close = () => {
    if (!row) return;
    runs.push(isNone(row) ? [first, last] : [first, last, row.state, shortStrength(row.strength), row.reviewedAt, row.memorizedAt]);
  };
  for (const id of ids) {
    const p = priors.get(id)!;
    if (row && id === last + 1 && same(row, p)) {
      last = id;
      continue;
    }
    close();
    row = p;
    first = id;
    last = id;
  }
  close();
  return runs;
}

const NONE: Prior = { state: AyahState.NotStarted, strength: 0, reviewedAt: 0, memorizedAt: 0 };

/** The runs as rows again. */
export function priorsOf(runs: PriorRun[]): Map<number, Prior> {
  const out = new Map<number, Prior>();
  for (const run of runs) {
    const p: Prior = run.length === 2 ? NONE : { state: run[2], strength: Math.fround(run[3]), reviewedAt: run[4], memorizedAt: run[5] };
    for (let id = run[0]; id <= run[1]; id++) out.set(id, p);
  }
  return out;
}

/** The snapshot's rows for these ayahs. */
export function priorsFrom(snapshot: Snapshot, ids: Iterable<number>): Map<number, Prior> {
  const out = new Map<number, Prior>();
  for (const id of ids) out.set(id, priorOf(snapshot, id));
  return out;
}

/**
 * What a change to progress worked out by `ayahAfter` keeps: new lines (1) or review (0), the rating
 * of the rest, the parts rated apart (`q`: first ayah, last, rating; lib/rate-parts), the rows it
 * replaced, and the task's ranges when they are not just the ayahs of those rows (`g`).
 *
 * `s`: the settling gap in force before the review, as runs [first, last, days] (lib/plan `settleGapsFor`, E21), where
 * it was under SETTLED_GAP_DAYS. A replay reads it back, so a deleted entry's later reviews settle by the gap they had;
 * absent (older entries, checks, a damaged field) is SETTLED_GAP_DAYS, never more generous than before.
 */
export type Recited = { n: 0 | 1; r: Confidence; q?: [number, number, Confidence][]; g?: [number, number][]; s?: SettleRun[]; b: PriorRun[] };

/** What a recitation's `review_log` row keeps so that it can be deleted exactly. */
export type Undo = {
  /**
   * Progress: new lines (1) or review (0), the rating, the rows it replaced, and the task's ranges when
   * they are not just the ayahs of those rows (`g`, mostly left out: a review asks only for what it writes).
   */
  p?: Recited;
  /** The task's id in its day's plan. */
  t?: string;
  /** The review walk, before and after (old review only). */
  w?: [number | null, number | null];
  /** A long ayah's parts, before and after. */
  l?: [Agenda['longAyah'], Agenda['longAyah']];
  /** Goals this recitation met (ids). */
  m?: string[];
  /** By heart this recitation ended. */
  h?: HeartItem[];
  /** A reading session (`ReadUndo`). */
  k?: ReadUndo;
  /** What a reading session read, in a khatm or not (`ReadRecord`). Absent on readings saved before 2026-12-02. */
  r?: ReadRecord;
};

/**
 * A reading session as recorded (owner, 2026-12-02: reading is recorded apart from the khatm). The session's id is its
 * `review_log` row's; this keeps what was read (`g`: ayah ranges, first and last, any number, may overlap another
 * session's), when it began and ended (`a`, `e`: ms; `a` 0 when unknown), the active seconds when timed (`s`), and
 * whether it was the khatm's (`k`). A session is saved once, as it ends (a reading cut short is saved for what was
 * read). Readings saved before this record existed have none: their ranges stay unknown, never zero.
 */
export type ReadRecord = { g: [number, number][]; a: number; e: number; s: number | null; k: boolean };

export function readRecord(input: { ranges: readonly AyahRange[]; startedAt: number; at: number; seconds: number | null; khatm: boolean }): ReadRecord {
  return { g: input.ranges.map((r): [number, number] => [r.start, r.end]), a: input.startedAt || 0, e: input.at, s: input.seconds ?? null, k: input.khatm };
}

const isReadRecord = (v: unknown): v is ReadRecord => {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return Array.isArray(r.g) && r.g.every((x) => Array.isArray(x) && x.length === 2 && x.every(isInt) && x[0] >= 1 && x[1] >= x[0] && x[1] <= TOTAL_AYAHS_READ) && typeof r.a === 'number' && typeof r.e === 'number' && (r.s === null || typeof r.s === 'number') && typeof r.k === 'boolean';
};
const TOTAL_AYAHS_READ = 6236;

/**
 * What a khatm's reading session keeps: the khatm's start day (`s`), the ayah the session began at (`f`), the
 * position after it (`t`, null when it finished the khatm), the count of khatms before it (`c`), the ayahs it read
 * that the khatm had not read before (`a`, ranges; absent on sessions saved before reading out of order, which read
 * from `f` to just before `t`), and when it finished one, the khatm as it was (`b`).
 */
export type ReadUndo = { s: string; f: number; t: number | null; c: number; a?: [number, number][]; b?: KhatmState };

/** The undo a khatm's reading session keeps: `added` is what it read that the khatm had not (`Reading.added`). */
export function readingUndo(before: KhatmState, from: number, after: KhatmState, added?: readonly AyahRange[]): ReadUndo | null {
  if (!before.current) return null;
  return {
    s: before.current.started,
    f: from,
    t: after.current?.position ?? null,
    c: before.completed,
    ...(added ? { a: added.map((r): [number, number] => [r.start, r.end]) } : {}),
    ...(after.current ? {} : { b: before }),
  };
}

/** The ayahs a khatm's reading session added to it (`a`, or for an older session, `f` to just before `t`). */
function addedBy(k: ReadUndo): AyahRange[] {
  if (k.a) return k.a.map(([start, end]) => ({ start, end }));
  return k.t === null ? [] : k.t > k.f ? [{ start: k.f, end: k.t - 1 }] : [];
}

/**
 * What later reading sessions of the same khatm read (`later`: the entries after the one deleted): the ayahs they
 * read stay read when an earlier session is deleted.
 */
export function laterKhatmReading(k: ReadUndo, later: readonly { undo: Undo }[]): AyahRange[] {
  const out: AyahRange[] = [];
  for (const { undo } of later) {
    const o = undo.k;
    if (!o || o.s !== k.s || o.c !== k.c) continue;
    if (undo.r?.k) out.push(...undo.r.g.map(([start, end]) => ({ start, end })));
    else out.push(...addedBy(o));
  }
  return out;
}

/** What an edit keeps: its rows (`a`) and the rows they replaced (`b`). */
export type EditUndo = { a: PriorRun[]; b: PriorRun[] };

/**
 * A teacher's check applied (lib/checks): no log row, so it is kept in `progress_edits` beside the
 * edits, in the same order, and worked out again like a review when an earlier entry is deleted.
 */
export type CheckUndo = { c: Recited };

/** A row of `progress_edits`: an edit of what is memorized, or a check. */
export type KeptEdit = EditUndo | CheckUndo;

export const isCheckUndo = (u: KeptEdit): u is CheckUndo => 'c' in u;

const isInt = (n: unknown): n is number => Number.isInteger(n);
const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const isRating = (r: unknown): r is Confidence => r === 'solid' || r === 'shaky' || r === 'weak';

function readRuns(value: unknown): PriorRun[] | null {
  if (!Array.isArray(value)) return null;
  const out: PriorRun[] = [];
  for (const run of value) {
    if (!Array.isArray(run) || !isInt(run[0]) || !isInt(run[1]) || run[0] < 1 || run[1] < run[0] || run[1] > 6236) return null;
    if (run.length === 2) out.push([run[0], run[1]]);
    else if (run.length === 6 && (run[2] === 0 || run[2] === 1 || run[2] === 2) && isNum(run[3]) && run[3] <= 1 && isNum(run[4]) && isNum(run[5])) out.push(run as PriorRun);
    else return null;
  }
  return out;
}

const isLongAyah = (v: unknown): v is Agenda['longAyah'] =>
  v === null || (!!v && typeof v === 'object' && isInt((v as { ayah?: unknown }).ayah) && isInt((v as { parts?: unknown }).parts) && isInt((v as { done?: unknown }).done));
const isKhatm = (v: unknown): v is KhatmState => !!v && typeof v === 'object' && isInt((v as KhatmState).completed) && 'current' in (v as object);
const isReadUndo = (v: unknown): v is ReadUndo => {
  if (!v || typeof v !== 'object') return false;
  const r = v as ReadUndo;
  const okAdded = r.a === undefined || (Array.isArray(r.a) && r.a.every((g) => Array.isArray(g) && isInt(g[0]) && isInt(g[1]) && g[0] >= 1 && g[1] >= g[0] && g[1] <= TOTAL_AYAHS_READ));
  return typeof r.s === 'string' && isInt(r.f) && (r.t === null || isInt(r.t)) && isInt(r.c) && okAdded && (r.b === undefined || isKhatm(r.b));
};
const isHeartItem = (v: unknown): v is HeartItem =>
  !!v && typeof v === 'object' && isInt((v as HeartItem).passage) && isNum((v as HeartItem).at) && Array.isArray((v as HeartItem).ranges) && (v as HeartItem).ranges.every((r) => r && isInt(r.start) && isInt(r.end));

const isPair = (r: unknown): r is [number, number] => Array.isArray(r) && isInt(r[0]) && isInt(r[1]) && r[0] <= r[1];

/** The progress part of an undo (or a check), or null when damaged. */
function readRecited(value: unknown): Recited | null {
  if (!value || typeof value !== 'object') return null;
  const p = value as Record<string, unknown>;
  const b = readRuns(p.b);
  const g = Array.isArray(p.g) && p.g.every(isPair) ? (p.g as [number, number][]) : null;
  const q = Array.isArray(p.q) && p.q.every((r) => isPair(r) && isRating((r as unknown[])[2])) ? (p.q as [number, number, Confidence][]) : null;
  if (!b || (p.g !== undefined && !g) || (p.q !== undefined && !q) || (p.n !== 0 && p.n !== 1) || !isRating(p.r)) return null;
  // A damaged settling gap is dropped, not the entry: without it the review settles at SETTLED_GAP_DAYS, as before E21.
  const gaps = Array.isArray(p.s) && p.s.every((r) => isPair(r) && (r as number[])[0] >= 1 && (r as number[])[1] <= 6236 && isInt((r as unknown[])[2]) && (r as number[])[2] >= 1 && (r as number[])[2] < SETTLED_GAP_DAYS) ? (p.s as SettleRun[]) : null;
  return { n: p.n, r: p.r, ...(q ? { q } : {}), ...(g ? { g } : {}), ...(gaps?.length ? { s: gaps } : {}), b };
}

/** A recitation's kept undo, or null when there is none or it is damaged (then it is deleted as an older entry). */
/**
 * Where the review walk stands by the log: the walk after the newest entry that moved it (`undo.w`), or null when no
 * entry did. Read only when the saved position is unreadable (E23): the log keeps it, so the walk never restarts
 * elsewhere.
 */
export function walkFromLog(rows: readonly { undo: string | null | undefined }[]): number | null {
  for (let i = rows.length - 1; i >= 0; i--) {
    const undo = readUndo(rows[i].undo);
    if (undo?.w) return undo.w[1];
  }
  return null;
}

/**
 * The entries a day's completed work is recovered from when its saved plan is unreadable or absent (E36): those
 * credited to `day`, and those recited on `day` but credited to a later one because the clock was set back (lib/travel
 * `floorDay`; the store marks them done on the plan they were recited from too). An entry recited on a later day is
 * not `day`'s. Order kept. Derived from recorded rows only: no backup field and no clock reading.
 */
export function workedOn<T extends { day: string; at: number }>(rows: readonly T[], day: string): T[] {
  return rows.filter((row) => row.day === day || (row.day > day && dayKey(row.at) === day));
}

/** What a damaged saved plan is recovered from (plan `tasksFromLog`): the entry's task id and the ayahs it covered. */
export function recoveryOf(text: string | null | undefined): { task?: string; covered?: AyahRange[] } {
  const undo = readUndo(text);
  if (!undo) return {};
  return {
    ...(undo.t ? { task: undo.t } : {}),
    ...(undo.p ? { covered: (undo.p.g ?? undo.p.b).map(([start, end]) => ({ start, end })) } : {}),
  };
}

export function readUndo(text: string | null | undefined): Undo | null {
  if (!text) return null;
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const u = v as Record<string, unknown>;
  const out: Undo = {};
  if (u.p !== undefined) {
    const recited = readRecited(u.p);
    if (!recited) return null;
    out.p = recited;
  }
  if (typeof u.t === 'string') out.t = u.t;
  if (Array.isArray(u.w) && u.w.length === 2 && u.w.every((x) => x === null || isInt(x))) out.w = u.w as [number | null, number | null];
  if (Array.isArray(u.l) && u.l.length === 2 && u.l.every(isLongAyah)) out.l = u.l as [Agenda['longAyah'], Agenda['longAyah']];
  if (Array.isArray(u.m) && u.m.every((x) => typeof x === 'string')) out.m = u.m as string[];
  if (Array.isArray(u.h) && u.h.every(isHeartItem)) out.h = u.h as HeartItem[];
  if (isReadUndo(u.k)) out.k = u.k;
  if (isReadRecord(u.r)) out.r = u.r;
  return out;
}

/** A `progress_edits` row: an edit or a check, or null when damaged. */
export function readKeptEdit(text: string | null | undefined): KeptEdit | null {
  if (!text) return null;
  try {
    const v = JSON.parse(text) as { c?: unknown };
    if (v && typeof v === 'object' && 'c' in v) {
      const c = readRecited(v.c);
      return c ? { c } : null;
    }
  } catch {
    return null;
  }
  return readEditUndo(text);
}

export function readEditUndo(text: string | null | undefined): EditUndo | null {
  if (!text) return null;
  try {
    const v = JSON.parse(text) as { a?: unknown; b?: unknown };
    const a = readRuns(v?.a);
    const b = readRuns(v?.b);
    return a && b ? { a, b } : null;
  } catch {
    return null;
  }
}

/** The undo a recitation keeps. `rows` are what it wrote; `before` the snapshot it was worked out from. */
export function recitationUndo(input: {
  task: Task;
  rating: Confidence;
  /** Parts rated apart from the rest (already kept to the task: `partsWithin`). */
  parts?: readonly PartRating[] | null;
  rows: ProgressRow[];
  before: Snapshot;
  agendaBefore: Agenda;
  agendaAfter: Agenda;
  /** The settling gaps the recitation applied (`Recitation.settle`). */
  settle?: readonly SettleRun[] | null;
}): Undo {
  const { task, rating, rows, before, agendaBefore: a, agendaAfter: b } = input;
  const undo: Undo = { p: recitedOf(task, rating, input.parts, rows, before, input.settle), t: task.id };
  if (a.walk !== b.walk) undo.w = [a.walk, b.walk];
  if (JSON.stringify(a.longAyah) !== JSON.stringify(b.longAyah)) undo.l = [a.longAyah, b.longAyah];
  const met = (b.goals ?? []).filter((g) => g.met && !(a.goals ?? []).find((x) => x.id === g.id)?.met).map((g) => g.id);
  if (met.length) undo.m = met;
  const kept = new Set(b.byHeart?.items ?? []);
  const ended = (a.byHeart?.items ?? []).filter((i) => !kept.has(i));
  if (ended.length) undo.h = ended;
  return undo;
}

/** The progress part of an undo: what `ayahAfter` needs to work these rows out again. */
export function recitedOf(
  task: Pick<Task, 'kind' | 'ranges'>,
  rating: Confidence,
  parts: readonly PartRating[] | null | undefined,
  rows: ProgressRow[],
  before: Snapshot,
  settle?: readonly SettleRun[] | null,
): Recited {
  const runs = runsOf(priorsFrom(before, rows.map((r) => r.ayah_id)));
  const g = mergeRanges(task.ranges).map((r): [number, number] => [r.start, r.end]);
  const q = (parts ?? []).filter((p) => p.rating !== rating).flatMap((p) => p.ranges.map((r): [number, number, Confidence] => [r.start, r.end, p.rating]));
  const s = (settle ?? []).filter((r) => r[2] < SETTLED_GAP_DAYS).map((r): SettleRun => [r[0], r[1], r[2]]);
  return { n: task.kind === 'new' ? 1 : 0, r: rating, ...(q.length ? { q } : {}), ...(sameCover(g, runs) ? {} : { g }), ...(s.length ? { s } : {}), b: runs };
}

/** The undo a teacher's check keeps (lib/checks: a review of `ranges` at the check's time). */
export function checkUndo(ranges: AyahRange[], rating: Confidence, rows: ProgressRow[], before: Snapshot): CheckUndo {
  return { c: recitedOf({ kind: 'old', ranges }, rating, null, rows, before) };
}

/** The ayahs the runs cover, as merged ranges. */
function coverOf(runs: PriorRun[]): [number, number][] {
  const out: [number, number][] = [];
  for (const [start, end] of [...runs].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && start <= last[1] + 1) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}
const sameCover = (g: [number, number][], b: PriorRun[]) => JSON.stringify(g) === JSON.stringify(coverOf(b));

/** The undo an edit keeps: its rows, and what they replaced. */
export function editUndo(rows: ProgressRow[], before: Snapshot): EditUndo {
  const after = new Map<number, Prior>();
  for (const r of rows) after.set(r.ayah_id, { state: r.state, strength: r.strength, reviewedAt: r.last_reviewed_at, memorizedAt: r.memorized_at });
  return { a: runsOf(after), b: runsOf(priorsFrom(before, after.keys())) };
}

// ---------------------------------------------------------------- the replay

/** One change to progress in the history, in the form the replay reads. */
export type HistoryEvent = {
  seq: number;
  /** The rows of the ayahs it wrote, as they were just before it. */
  before: Map<number, Prior>;
} & (
  | { recite: { isNew: boolean; rating: Confidence; parts?: [number, number, Confidence][]; settle?: SettleRun[]; ranges: AyahRange[]; time: number } }
  | { edit: Map<number, Prior> }
);

export function eventOfUndo(seq: number, at: number, p: Recited): HistoryEvent {
  return { seq, before: priorsOf(p.b), recite: { isNew: p.n === 1, rating: p.r, ...(p.q ? { parts: p.q } : {}), ...(p.s ? { settle: p.s } : {}), ranges: (p.g ?? coverOf(p.b)).map(([start, end]) => ({ start, end })), time: at } };
}

/** An edit as an event; a check (no log row, kept beside the edits) as the review it was, at `at`. */
export function eventOfEdit(seq: number, u: KeptEdit, at = 0): HistoryEvent {
  return isCheckUndo(u) ? eventOfUndo(seq, at, u.c) : { seq, before: priorsOf(u.b), edit: priorsOf(u.a) };
}

/** The rating an ayah got in a recitation: its part's, else the rest's. */
const ratingIn = (recite: { rating: Confidence; parts?: [number, number, Confidence][] }, id: number): Confidence =>
  recite.parts?.find(([start, end]) => start <= id && id <= end)?.[2] ?? recite.rating;

/** True when a recitation rated some ayah from `start` to `end` below Solid (none when `start` > `end`). */
function belowSolidIn(recite: { rating: Confidence; parts?: [number, number, Confidence][] }, start: number, end: number): boolean {
  for (let id = start; id <= end; id++) if (ratingIn(recite, id) !== 'solid') return true;
  return false;
}

const inRanges = (id: number, ranges: AyahRange[]) => ranges.some((r) => id >= r.start && id <= r.end);
const NO_SEQS: ReadonlySet<number> = new Set();

/**
 * New lines that wrote no row for an ayah in their ranges: a long ayah's part before the last, a part rated Forgot, or
 * a last part whose graduation a deletion took back (PLAN §7.7). New lines write every ayah they name otherwise
 * (`ayahAfter` never returns null for them), so such an entry writes nothing in a replay either (E32).
 */
const wroteNothing = (event: HistoryEvent, id: number) => 'recite' in event && event.recite.isNew && !event.before.has(id);

/**
 * Undoes `target`: its ayahs start from the rows it replaced, and each later event (oldest first)
 * that touched one of them is worked out again on top. Returns the ayahs' rows afterwards, and the
 * later events whose kept rows changed (their new `before`), to be saved with it.
 */
export function rewind(target: HistoryEvent, later: HistoryEvent[], also: ReadonlySet<number> = NO_SEQS): { priors: Map<number, Prior>; changed: HistoryEvent[] } {
  const state = new Map([...target.before].map(([id, p]) => [id, f32(p)]));
  const changed: HistoryEvent[] = [];
  for (const event of [...later].sort((a, b) => a.seq - b.seq)) {
    if (event.seq <= target.seq) continue;
    if (also.has(event.seq)) {
      // Left out with the target (a long ayah's graduation the remaining parts no longer justify): the ayahs it wrote
      // start from what it replaced, unless the replay already holds them.
      for (const [id, prior] of event.before) if (!state.has(id)) state.set(id, f32(prior));
      continue;
    }
    let before: Map<number, Prior> | null = null;
    const touch = () => (before ??= new Map(event.before));
    // Only rows already in `state` are set, so iterating it while setting is safe.
    for (const [id, prior] of state) {
      let next: Prior | null;
      if ('edit' in event) {
        const row = event.edit.get(id);
        if (!row) continue;
        next = row;
      } else {
        if (!inRanges(id, event.recite.ranges) || wroteNothing(event, id)) continue;
        next = ayahAfter(prior, event.recite.isNew, ratingIn(event.recite, id), event.recite.time, settleGapIn(event.recite.settle, id));
      }
      if (!next) {
        // Without the deleted entry this one would not write the ayah (review of what is not memorized).
        if (event.before.has(id)) touch().delete(id);
        continue;
      }
      const had = event.before.get(id);
      if (!had || !same(had, prior)) touch().set(id, prior);
      state.set(id, f32(next));
    }
    if (before) changed.push({ ...event, before });
  }
  return { priors: state, changed };
}

/**
 * The day's basis (docs/quality/engine-audit/PLAN.md §7.1): progress as it would be without some recitations (today's),
 * every other change kept in its recorded order. `events` are every recitation and edit (or check) from the first
 * removed one on, oldest first; `removed` the seqs of the recitations to leave out. An ayah first written by a removed
 * recitation starts from the row it replaced; each later kept event that touches it is worked out again on top (as a
 * deletion does, `rewind`), so an edit or a check made after a recitation keeps its effect. Ayahs no removed recitation
 * wrote are as they are. Returns the rows of the ayahs that differ, to lay over the current snapshot.
 */
export function basisPriors(events: HistoryEvent[], removed: ReadonlySet<number>): Map<number, Prior> {
  const state = new Map<number, Prior>();
  for (const event of [...events].sort((a, b) => a.seq - b.seq)) {
    if (removed.has(event.seq)) {
      // Left out: the ayahs it wrote start from what it replaced, unless an earlier left-out one already set them.
      for (const [id, prior] of event.before) if (!state.has(id)) state.set(id, f32(prior));
      continue;
    }
    for (const [id, prior] of state) {
      let next: Prior | null;
      if ('edit' in event) {
        const row = event.edit.get(id);
        if (!row) continue;
        next = row;
      } else {
        if (!inRanges(id, event.recite.ranges) || wroteNothing(event, id)) continue;
        next = ayahAfter(prior, event.recite.isNew, ratingIn(event.recite, id), event.recite.time, settleGapIn(event.recite.settle, id));
      }
      if (next) state.set(id, f32(next));
    }
  }
  return state;
}

/**
 * The day's basis as a whole (PLAN §7.1): progress and agenda as the day began, every input since kept. `today` are
 * the recitations credited to the day (oldest first, each with its seq and undo), `later` every recitation and edit
 * from the first of them on. Progress through `basisPriors`; the agenda from the undo records: the walk and the long
 * ayah as the first of today's entries found them, goals met today unmet, by heart ended today back; today's skips
 * and "Today only" are left to the caller (they are held out of the rebuild, not undone). Null when some recitation
 * of the day kept no undo (older rows, a partial restore): its basis cannot be known, and the caller falls back.
 */
export function dayBasis(
  snapshot: Snapshot,
  agenda: Agenda,
  today: readonly { seq: number | null; at: number; undo: Undo | null }[],
  later: { logs: readonly LaterLog[]; edits: readonly LaterEdit[] },
): { snapshot: Snapshot; agenda: Agenda } | null {
  if (!today.length) return { snapshot, agenda };
  if (today.some((e) => typeof e.seq !== 'number' || !e.undo?.p)) return null;
  const removed = new Set(today.map((e) => e.seq as number));
  const first = Math.min(...removed);
  const events: HistoryEvent[] = [];
  for (const l of later.logs) if (l.seq >= first && l.undo.p) events.push(eventOfUndo(l.seq, l.at, l.undo.p));
  for (const e of later.edits) if (e.seq >= first) events.push(eventOfEdit(e.seq, e.undo, e.at));
  for (const e of today) if (!events.some((x) => x.seq === e.seq)) events.push(eventOfUndo(e.seq as number, e.at, e.undo!.p!));
  const rows = rowsOfPriors(basisPriors(events, removed), 0).snapshotRows;
  const ordered = [...today].sort((a, b) => (a.seq as number) - (b.seq as number));
  let next: Agenda = agenda;
  const w = ordered.find((e) => e.undo!.w)?.undo!.w;
  if (w) next = { ...next, walk: w[0] };
  const l = ordered.find((e) => e.undo!.l)?.undo!.l;
  if (l) next = { ...next, longAyah: l[0] };
  const met = new Set(ordered.flatMap((e) => e.undo!.m ?? []));
  if (met.size && next.goals) {
    next = {
      ...next,
      goals: next.goals.map((g) => {
        if (!met.has(g.id) || !g.met) return g;
        const { met: _met, ...rest } = g;
        return rest;
      }),
    };
  }
  const ended = ordered.flatMap((e) => e.undo!.h ?? []);
  if (ended.length) {
    const heart = next.byHeart ?? NO_HEART;
    const have = new Set(heart.items.map((i) => i.passage));
    const back = ended.filter((i) => !have.has(i.passage));
    if (back.length) next = { ...next, byHeart: { ...heart, items: [...heart.items, ...back].sort((a, b) => a.passage - b.passage) } };
  }
  return { snapshot: rows.length ? withRows(snapshot, rows) : snapshot, agenda: next };
}

/** Rows to save for the rewound ayahs: an upsert for each that has a row, the rest removed. */
export function rowsOfPriors(priors: Map<number, Prior>, time: number): { upsert: ProgressRow[]; clear: number[]; snapshotRows: ProgressRow[] } {
  const upsert: ProgressRow[] = [];
  const clear: number[] = [];
  const snapshotRows: ProgressRow[] = [];
  for (const [id, p] of [...priors].sort((a, b) => a[0] - b[0])) {
    const row: ProgressRow = { ayah_id: id, state: p.state, strength: p.strength, last_reviewed_at: p.reviewedAt, memorized_at: p.memorizedAt, updated_at: time };
    snapshotRows.push(row);
    if (isNone(p)) clear.push(id);
    else upsert.push(row);
  }
  return { upsert, clear, snapshotRows };
}

// ---------------------------------------------------------------- everything else that follows

/** What undoing one change to progress writes: rows, removed rows, the snapshot, and later entries' kept rows. */
export type ProgressRewind = {
  upsert: ProgressRow[];
  clear: number[];
  snapshot: Snapshot;
  logUndos: { id: number; undo: Undo }[];
  editUndos: { seq: number; undo: KeptEdit }[];
};

/** Undoes `target` (a recitation or an edit) against the later entries and edits that keep an undo. */
export function rewindProgress(target: HistoryEvent, later: { logs: LaterLog[]; edits: LaterEdit[] }, snapshot: Snapshot, time: number, also: ReadonlySet<number> = NO_SEQS): ProgressRewind {
  const events: HistoryEvent[] = [];
  const logBySeq = new Map<number, LaterLog>();
  const editBySeq = new Map<number, LaterEdit>();
  for (const l of later.logs) {
    if (!l.undo.p || l.seq <= target.seq) continue;
    events.push(eventOfUndo(l.seq, l.at, l.undo.p));
    logBySeq.set(l.seq, l);
  }
  for (const e of later.edits) {
    if (e.seq <= target.seq) continue;
    events.push(eventOfEdit(e.seq, e.undo, e.at));
    editBySeq.set(e.seq, e);
  }
  const result = rewind(target, events, also);
  const rows = rowsOfPriors(result.priors, time);
  const logUndos: { id: number; undo: Undo }[] = [];
  const editUndos: { seq: number; undo: KeptEdit }[] = [];
  for (const event of result.changed) {
    const runs = runsOf(event.before);
    const l = logBySeq.get(event.seq);
    if (l) logUndos.push({ id: l.id, undo: { ...l.undo, p: { ...l.undo.p!, b: runs } } });
    const e = editBySeq.get(event.seq);
    if (e) editUndos.push({ seq: e.seq, undo: isCheckUndo(e.undo) ? { c: { ...e.undo.c, b: runs } } : { ...e.undo, b: runs } });
  }
  return { upsert: rows.upsert, clear: rows.clear, snapshot: withRows(snapshot, rows.snapshotRows), logUndos, editUndos };
}

/** A setting an entry moved from `pair[0]` to `pair[1]`: back to `pair[0]` when it still is `pair[1]` and nothing later moved it. */
export function settingBack<T>(pair: [T, T], now: T, movedLater: boolean): T {
  return !movedLater && JSON.stringify(now) === JSON.stringify(pair[1]) ? pair[0] : now;
}

/**
 * The khatm once a reading session is deleted: what it added to the khatm is unread again, except what a later
 * session of the same khatm also read (`later`, `laterKhatmReading`), so the khatm is as if it had never been read;
 * null, and it stays where it is, when that changes nothing or the khatm is another one now (finished, a new one
 * begun).
 */
export function khatmBack(now: KhatmState, k: ReadUndo, later: readonly AyahRange[] = []): KhatmState | null {
  // It finished the khatm: it is being read again, as it was before that session, unless the next one was begun.
  if (k.b) return !now.current && now.completed === k.c + 1 ? k.b : null;
  const c = now.current;
  if (!c || c.started !== k.s || now.completed !== k.c) return null;
  const unread = rangesWithout(addedBy(k), later);
  if (!unread.length) return null;
  const before = readOf(c);
  const read = rangesWithout(before, unread);
  if (JSON.stringify(read) === JSON.stringify(mergeRanges([...before]))) return null;
  return { ...now, current: { ...c, read, position: firstUnreadFrom(read) } };
}

/** What deleting an entry does to progress, for the words of its confirmation. */
export type DeletionCase =
  /** Progress goes back exactly. */
  | 'exact'
  /** Saved before entries kept anything: only the entry goes; progress stays. */
  | 'older'
  /** A khatm's reading session: what it alone read is unread in the khatm again. */
  | 'reading'
  /** A khatm's reading session read on from since (or an older one): the entry goes; the khatm stays where it is. */
  | 'reading-stays'
  /** Reading away from the khatm: only the entry was ever there. */
  | 'plain';

export function deletionCase(entry: Pick<LogRow, 'kind'>, undo: Undo | null, khatm: KhatmState, later: readonly { undo: Undo }[] = []): DeletionCase {
  if (entry.kind === 'read') {
    if (undo?.k) return khatmBack(khatm, undo.k, laterKhatmReading(undo.k, later)) ? 'reading' : 'reading-stays';
    return undo ? 'plain' : 'reading-stays';
  }
  return undo?.p ? 'exact' : 'older';
}

/** The confirmation's words for each case: always true of what will happen. */
export const DELETION_WORDS: Record<DeletionCase, string> = {
  exact: 'It comes off your history, streak and Noor. Your progress goes back as if it never happened.',
  older: 'This older entry comes off your history, streak and Noor. Your progress for it stays.',
  reading: 'It comes off your history, streak and noor, and out of your khatm.',
  'reading-stays': 'It comes off your history, streak and Noor. Your khatm stays where it is.',
  plain: 'It comes off your history, streak and Noor.',
};

export const DELETE_TITLE = 'Delete this entry?';

/** A later entry with what it keeps, for the replay. */
export type LaterLog = { id: number; seq: number; at: number; undo: Undo };
export type LaterEdit = { seq: number; undo: KeptEdit; at?: number };

export type Deletion = {
  case: DeletionCase;
  /** Rows to write and ayahs whose row goes. */
  upsert: ProgressRow[];
  clear: number[];
  snapshot: Snapshot;
  /** Later entries whose kept undo changed. */
  logUndos: { id: number; undo: Undo }[];
  editUndos: { seq: number; undo: KeptEdit }[];
  agenda: Agenda;
  khatm: KhatmState;
  pace: PaceState | null;
  settings: PlanSettings | null;
  log: LogRow[];
  freezes: FreezeChange;
  /** Today's plan afterwards, or null when it is left as it is. */
  plan: Task[] | null;
};

/**
 * Everything deleting `entry` changes, worked out without touching storage. `later` are the entries and
 * edits after it (by `seq`) that keep an undo; `plan` is today's plan in memory.
 */
export function deletion(input: {
  entry: LogRow & { id: number; seq?: number | null };
  undo: Undo | null;
  later: { logs: LaterLog[]; edits: LaterEdit[] };
  snapshot: Snapshot;
  agenda: Agenda;
  khatm: KhatmState;
  pace: PaceState;
  settings: PlanSettings;
  log: LogRow[];
  freezes: FreezeState;
  plan: Task[];
  planDay: string | null;
  time: number;
  paused: ReadonlySet<string>;
  /** The days set on each date (lib/schedule `daysAsSet`) freezes are settled again by; `settings.days` for every day when absent. */
  daysSet?: DaysSet;
  /**
   * For a long ayah's part, the entries before it back to where its attempt began (lib/long-ayah `attemptBefore`). Without
   * them a part's attempt is read from the deleted entry on.
   */
  earlier?: KeptEntry[];
}): Deletion {
  const { entry, undo, later, time } = input;
  const today = dayKey(time);
  const kind = deletionCase(entry, undo, input.khatm, later.logs);

  // A long ayah's part deleted after the ayah graduated (PLAN §7.7, D-K, E32): graduation needs every part, so when the
  // entries left in that attempt (lib/long-ayah: every remaining part entry since the last entry that ended an attempt
  // at the ayah, those before the deleted one too) no longer hold parts 1 to n − 1, that last part's graduation is taken
  // back with it (left out of the replay; its undo then keeps no rows and no record, so it is inert from here on, a
  // backup too).
  const laterLogs = [...later.logs].filter((l) => typeof entry.seq !== 'number' || l.seq > entry.seq).sort((a, b) => a.seq - b.seq);
  const part = undo?.l?.[1];
  const pivot = typeof entry.seq === 'number' ? entry.seq : Infinity;
  const entriesOf = (updated: readonly { id: number; undo: Undo }[] = [], edits: readonly { seq: number; undo: KeptEdit }[] = []): KeptEntry[] => {
    if (!part) return [];
    const logs = later.logs.filter((l) => l.id !== entry.id && l.seq > pivot);
    const allEdits = later.edits.filter((e) => e.seq > pivot);
    const newLog = new Map(updated.map((x) => [x.id, x.undo]));
    const newEdit = new Map(edits.map((x) => [x.seq, x.undo]));
    const after = keptEntries(
      logs.map((l) => ({ seq: l.seq, id: l.id, undo: newLog.get(l.id) ?? l.undo })),
      allEdits.map((e) => ({ seq: e.seq, undo: newEdit.get(e.seq) ?? e.undo })),
    );
    return [...(input.earlier ?? []).filter((e) => e.seq < pivot), ...after];
  };
  const before = entriesOf();
  const closing = part ? before.find((e) => e.seq > pivot && endsAttempt(e, part.ayah)) : undefined;
  const graduated =
    part && undo!.p?.r !== 'weak' && closing?.undo?.l?.[0]?.ayah === part.ayah && closing.undo.l[1] === null && closing.undo.p?.b.length
      ? laterLogs.find((l) => l.id === closing.id)
      : undefined;
  const ungraduate = graduated && heldParts(attemptAround(before, part!.ayah, pivot).entries, part!.ayah) < graduated.undo.l![0]!.parts - 1 ? graduated : undefined;

  // Progress.
  const progress =
    undo?.p && typeof entry.seq === 'number'
      ? rewindProgress(eventOfUndo(entry.seq, entry.at, undo.p), later, input.snapshot, time, ungraduate ? new Set([ungraduate.seq]) : undefined)
      : null;
  const snapshot = progress?.snapshot ?? input.snapshot;
  const upsert = progress?.upsert ?? [];
  const clear = progress?.clear ?? [];
  const logUndos = progress?.logUndos ?? [];
  const editUndos = progress?.editUndos ?? [];

  // Beside progress: the walk and a long ayah's parts go back when nothing later moved them; the
  // first later entry that moved them then starts from where this one started.
  let agenda = input.agenda;
  const rechain = <K extends 'w' | 'l'>(key: K) => {
    const pair = undo?.[key];
    if (!pair) return;
    const next = laterLogs.find((l) => l.undo[key]);
    if (next) {
      const theirs = next.undo[key]!;
      if (JSON.stringify(theirs[0]) === JSON.stringify(pair[1])) {
        const found = logUndos.find((x) => x.id === next.id);
        const base = found?.undo ?? next.undo;
        const updated = { ...base, [key]: [pair[0], theirs[1]] };
        if (found) found.undo = updated;
        else logUndos.push({ id: next.id, undo: updated });
      }
      return;
    }
    if (key === 'w') agenda = { ...agenda, walk: settingBack(pair as [number | null, number | null], agenda.walk, false) };
    else agenda = { ...agenda, longAyah: settingBack(pair as [Agenda['longAyah'], Agenda['longAyah']], agenda.longAyah, false) };
  };
  rechain('w');
  rechain('l');
  if (ungraduate && part) {
    // The graduation taken back: its entry stays (History, Noor) but writes nothing and moves no record any more.
    const found = logUndos.find((x) => x.id === ungraduate.id);
    const base = found?.undo ?? ungraduate.undo;
    const { l: _l, m: _m, ...rest } = base;
    const updated: Undo = { ...rest, p: { ...base.p!, g: base.p!.g ?? coverOf(ungraduate.undo.p!.b), b: [] } };
    if (found) found.undo = updated;
    else logUndos.push({ id: ungraduate.id, undo: updated });
  }
  // The record (PLAN §7.7, D-K, E32), when the deleted part's attempt is the one going now: what the entries left in
  // that attempt hold (lib/long-ayah `heldParts`, those before the deleted one too), never the re-chained count. After
  // a graduation taken back the attempt runs on past it (unless something since memorized the ayah: an edit, a whole
  // recitation). A part of an earlier attempt deleted leaves the record of the attempt going now as it is.
  if (part) {
    const attempt = attemptAround(entriesOf(logUndos, editUndos), part.ayah, pivot);
    const current = agenda.longAyah;
    const parts = current?.ayah === part.ayah ? current.parts : ungraduate ? ungraduate.undo.l![0]!.parts : 0;
    const going = current?.ayah === part.ayah || (!!ungraduate && current === null && snapshot.state[part.ayah] !== AyahState.Memorized);
    if (attempt.open && going && parts) {
      const done = Math.min(heldParts(attempt.entries, part.ayah), parts - 1);
      agenda = { ...agenda, longAyah: done > 0 ? { ...(current ?? { ayah: part.ayah, parts }), done } : null };
    }
  }
  if (ungraduate && part) {
    // Goals met since the graduation (by it, a later recitation or an edit: met on or after its day) that are no longer
    // met, unless something since memorized the ayah. Without the graduation the ayah was not memorized when they were
    // met: a goal whose material holds it was not met then; an amount only when the ayah completes one of its units (a
    // juz or a section), judged as the count stood when it was met, which is the count it asked for (a goal is marked
    // met as it is reached), not today's.
    const ayah = part.ayah;
    const since = dayKey(ungraduate.at);
    const ids = new Set([...(ungraduate.undo.m ?? []), ...laterLogs.filter((l) => l.seq > ungraduate.seq).flatMap((l) => l.undo.m ?? [])]);
    const whole = (r: { start: number; end: number }) => {
      for (let id = r.start; id <= r.end; id++) if (id !== ayah && snapshot.state[id] !== AyahState.Memorized) return false;
      return true;
    };
    const needed = (g: DatedGoal) => {
      const range = rangeOfGoal(g.target);
      if (range) return range.start <= ayah && ayah <= range.end;
      if (g.target.unit !== 'amount') return false;
      return whole(g.target.of === 'juz' ? juzRange(juzOfAyah(ayah)) : passageRange(passageOfAyah(ayah)));
    };
    if (agenda.goals && snapshot.state[ayah] !== AyahState.Memorized) {
      agenda = {
        ...agenda,
        goals: agenda.goals.map((g) => {
          if (!g.met || !(ids.has(g.id) || g.met >= since) || !needed(g) || goalMet(g.target, snapshot)) return g;
          const { met: _met, ...kept } = g;
          return kept;
        }),
      };
    }
  }
  // A goal met by this entry alone is unmet again; one whose material is still all memorized stays met.
  if (undo?.m?.length && agenda.goals) {
    const ids = new Set(undo.m);
    agenda = {
      ...agenda,
      goals: agenda.goals.map((g) => {
        if (!ids.has(g.id) || !g.met || goalMet(g.target, snapshot)) return g;
        const { met: _met, ...rest } = g;
        return rest;
      }),
    };
  }
  // By heart this entry ended comes back, when it still holds without it: every ayah held, and no
  // later recitation or check rated any of it below Solid (a Shaky on firm material leaves 0.9, which
  // the strength alone does not show: lib/strength `strengthAfter`).
  if (undo?.h?.length) {
    const heart = agenda.byHeart ?? NO_HEART;
    const have = new Set(heart.items.map((i) => i.passage));
    const after = (seq: number) => typeof entry.seq !== 'number' || seq > entry.seq;
    const recited = [
      ...later.logs.filter((l) => after(l.seq) && l.undo.p).map((l) => eventOfUndo(l.seq, l.at, l.undo.p!)),
      ...later.edits.filter((e) => after(e.seq) && isCheckUndo(e.undo)).map((e) => eventOfEdit(e.seq, e.undo, e.at)),
    ];
    const ratedSince = (i: HeartItem) =>
      recited.some(
        (e) => 'recite' in e && e.recite.time > i.at && i.ranges.some((r) => e.recite.ranges.some((q) => belowSolidIn(e.recite, Math.max(r.start, q.start), Math.min(r.end, q.end)))),
      );
    const back = undo.h.filter((i) => !have.has(i.passage) && stillHeld(i, snapshot) && !ratedSince(i));
    if (back.length) agenda = { ...agenda, byHeart: { ...heart, items: [...heart.items, ...back].sort((a, b) => a.passage - b.passage) } };
  }

  // The khatm.
  let khatm = input.khatm;
  if (entry.kind === 'read' && undo?.k) {
    const back = khatmBack(khatm, undo.k, laterKhatmReading(undo.k, later.logs));
    if (back) khatm = back;
  }

  // The pace model: the entry's own sample (same moment) goes.
  let pace: PaceState | null = null;
  let settings: PlanSettings | null = null;
  const samples = input.pace.samples.filter((s) => s.at !== entry.at);
  if (samples.length !== input.pace.samples.length) {
    pace = { ...input.pace, samples };
    const speed = speedOf(pace);
    if (!sameSpeed(speed, input.settings.speed)) settings = { ...input.settings, speed };
  }

  // The log, and freezes settled again without the day's entry (path-independent: lib/freeze).
  const log = input.log.filter((row) => row.id !== entry.id);
  const recited = new Set(log.map((row) => row.day));
  // Only a day left with nothing recited changes anything; then freezes are settled again over the whole history.
  const freezes: FreezeChange = recited.has(entry.day)
    ? { state: input.freezes, earned: [], spent: [], returned: [], changed: false }
    : resettleFreezes(input.freezes, recited, input.daysSet ?? input.settings.days, today, input.paused);

  // Today's plan: a task this entry completed today is pending again (a logged session added for it leaves),
  // and everything pending is rebuilt from progress as it now is.
  let plan: Task[] | null = null;
  if (input.planDay === today && (undo?.p || undo?.t)) {
    let previous = input.plan;
    if (entry.day === today && undo?.t) {
      const task = previous.find((t) => t.id === undo.t && t.done);
      if (task) {
        if (task.logged) previous = previous.filter((t) => t !== task);
        else {
          const { done: _done, rating: _rating, earned: _earned, ...rest } = task;
          previous = previous.map((t) => (t === task ? { ...rest, done: false } : t));
        }
      }
    }
    // Today rebuilt from progress and agenda after the deletion (lib/rebuild). The day's basis (today's other entries
    // undone) needs the log as committed without this entry, so the store rebuilds once more on it after the commit
    // (store `deleteEntry`); this plan is what is committed with the deletion, and stands if that cannot be done.
    const tasks = rebuildDay(snapshot, settings ?? input.settings, time, previous, agenda);
    plan = input.settings.hifz === false ? tasks.filter((t) => t.done) : tasks;
  }

  return { case: kind, upsert, clear, snapshot, logUndos, editUndos, agenda, khatm, pace, settings, log, freezes, plan };
}

/**
 * The memory model's evidence in one recitation, from what its log row keeps to be deleted (`Recited`):
 * the rows it replaced are the strengths before and the days since, the entry's time is when, and its
 * rating (each part rated apart its own, `q`) is what was said. New lines and relearning (`n` 1) teach
 * nothing about forgetting. One entry a rating, oldest ayah first; none when nothing was held before.
 * By-heart ayahs (`heart`, when known) are left out, as the plan leaves them out of review.
 */
export function evidenceOfUndo(at: number, p: Recited | undefined, heart?: ArrayLike<number> | null): Evidence[] {
  if (!p || p.n === 1) return [];
  const priors = priorsOf(p.b);
  const ratingOf = (id: number): Confidence => {
    for (const [first, last, r] of p.q ?? []) if (id >= first && id <= last) return r;
    return p.r;
  };
  const by = new Map<Confidence, number[]>();
  for (const id of [...priors.keys()].sort((x, y) => x - y)) {
    if (heart?.[id]) continue;
    const r = ratingOf(id);
    const list = by.get(r);
    if (list) list.push(id);
    else by.set(r, [id]);
  }
  const out: Evidence[] = [];
  for (const [r, ids] of by) {
    const e = evidenceOfAyahs(at, r, ids, (id) => {
      const prior = priors.get(id);
      return prior && prior.state === AyahState.Memorized ? [prior.strength, prior.reviewedAt] : null;
    });
    if (e) out.push(e);
  }
  return out;
}

/**
 * The memory model's evidence, oldest first, worked out from the log: one record, not two. Each row
 * that keeps undo data (lib/db `review_log.undo`) gives its own; a row from before undo data existed
 * falls back to the retired `memory_log` setting (`legacy`), which existing phones and older backups
 * still carry and nothing writes any more. Kept to the newest `MAX_EVIDENCE`.
 */
export function evidenceOfLog(rows: readonly { at: number; undo: string | null | undefined }[], legacy?: string | null, heart?: ArrayLike<number> | null): Evidence[] {
  const out: Evidence[] = [];
  const kept = new Set<number>();
  for (const row of rows) {
    if (!row.undo) continue;
    const undo = readUndo(row.undo);
    if (!undo) continue;
    kept.add(row.at);
    for (const e of evidenceOfUndo(row.at, undo.p, heart)) out.push(e);
  }
  if (legacy) for (const e of readEvidence(legacy)) if (!kept.has(e.at)) out.push(e);
  out.sort((x, y) => x.at - y.at);
  return out.slice(-MAX_EVIDENCE);
}
