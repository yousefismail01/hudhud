/**
 * A class's assignments in the student's own plan.
 *
 * THE DESIGN
 *
 * What it is. A teacher sets a student (or the whole class) a stretch of ayahs
 * to memorize or to review, with an optional due day (lib/social/assignments).
 * The student's open ones are kept here as plain entries (`Assigned`: the
 * assignment's id, the kind, the ayahs, the due day, the day it was set, and
 * the class's name for the "Why?" sheet) and carried on the agenda
 * (`agenda.assigned`), so every `buildPlan`, `rebuildPlan`, forecast and
 * projection sees them.
 *
 * Where it comes from. The server, through the social layer (state/social),
 * which reads the store and never writes progress: it hands the validated list
 * to the store's `setAssigned` (a job on the plan queue). The list is the whole
 * truth each time: an assignment marked done, withdrawn by the teacher, or of a
 * class the student left is simply no longer in it. Signed out, sharing off or
 * in no class it is empty, and the plan is exactly the plain one.
 *
 * Storage. One `settings` key, `assigned` (JSON, read tolerantly, entry by
 * entry), no schema change. It is the phone's own (`isLocalKey` in lib/backup):
 * it is a copy of what the server holds for this account and its classes, so
 * it is not in the backup or the export. A backup that carried it would change
 * whenever a teacher did something, and a restore onto a signed-out phone would
 * leave assignments nothing could ever take away.
 *
 * What the engine does with it (lib/plan).
 * 1. Memorize. Each is a dated goal in all but name (`assignedGoals`: a
 *    `range` target the goals reader never accepts, so it cannot be saved as a
 *    goal): its ayahs come first in `learningOrder`, by due day among the
 *    reciter's own goals (no due day: after every dated one, before the usual
 *    order), and count as in the plan's goal. So everything a goal respects is
 *    respected: relearning first, catch-up holds, the floor, the budget, review
 *    untouched. It takes none of the MAX_GOALS places, is not in `status.goals`
 *    (it cannot be moved or removed by the student) and asks for no minutes
 *    (`minutesNeeded` speaks for the reciter's own demands only).
 * 2. Review. From the day it is set, the memorized ayahs of the range not
 *    recited since are read as a piece of old review (role `assigned`), soonest
 *    due first, from the day's ordinary older review: at most PULL_SHARE of it,
 *    shared with the yearly checks, never from the minutes kept for late
 *    material; what does not fit stays for tomorrow. Ayahs not memorized, set
 *    aside for review, known by heart, in the recent block (recited daily
 *    anyway) or in today's walk already are not asked for separately.
 *
 * Done. Nothing here tells the server anything. `assignedReady` says when the
 * student's own recitations have covered an assignment (memorize: every ayah
 * memorized; review: every memorized ayah recited since it was set), and the
 * class page then offers "Done": the same call its Done button always made.
 * Until the server says done the entry stays, asking for nothing more.
 */
import { type AyahRange, surahRange, TOTAL_AYAHS } from '@/data/quran';
import type { DatedGoal } from '@/lib/goals';
import { parseJson } from '@/lib/json';
import type { LearnOrder } from '@/lib/order';
import type { Snapshot } from '@/lib/snapshot';
import { AyahState, dayKey } from '@/lib/strength';

export const ASSIGNED_KEY = 'assigned';
/** Entries kept: far more than a class sets at once; the soonest due win. */
export const MAX_ASSIGNED = 40;
/** The `by` of an assignment with no due day: after every dated goal. */
const NO_DUE = '9999-12-31';
/** Ids of assignments among the goals the engine orders new work by. */
export const ASSIGNED_GOAL_PREFIX = 'assigned:';

export type AssignedKind = 'memorize' | 'review';

export type Assigned = {
  /** The assignment's id on the server. One assignment may be both kinds: an entry each. */
  id: string;
  kind: AssignedKind;
  range: AyahRange;
  /** Due by this day (YYYY-MM-DD), that day included; null for none. */
  due: string | null;
  /** The day it was set, or first seen by this phone when that is earlier (YYYY-MM-DD). */
  from: string;
  /** The class's name, when the social layer already had it. Only the "Why?" sheet reads it. */
  className?: string;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (v: unknown): v is string => typeof v === 'string' && DAY.test(v);
const keyOf = (a: Pick<Assigned, 'id' | 'kind'>) => `${a.id}:${a.kind}`;

/** Soonest due first (none last), then the one set first, then by id: one order everywhere. */
const byDue = (a: Assigned, b: Assigned) => {
  const [x, y] = [a.due ?? NO_DUE, b.due ?? NO_DUE];
  return x < y ? -1 : x > y ? 1 : a.from < b.from ? -1 : a.from > b.from ? 1 : keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : 0;
};

/**
 * A list of entries as given (by the social layer, or parsed from storage),
 * checked field by field: a bad entry is dropped, a second of the same
 * assignment and kind too. Sorted, at most MAX_ASSIGNED. Never throws.
 */
export function cleanAssigned(list: unknown): Assigned[] {
  if (!Array.isArray(list)) return [];
  const out: Assigned[] = [];
  const seen = new Set<string>();
  for (const v of list) {
    if (!v || typeof v !== 'object') continue;
    const a = v as Partial<Assigned>;
    if (typeof a.id !== 'string' || !a.id || a.id.length > 64) continue;
    if (a.kind !== 'memorize' && a.kind !== 'review') continue;
    const r = a.range as Partial<AyahRange> | undefined;
    if (!r || !Number.isInteger(r.start) || !Number.isInteger(r.end) || r.start! < 1 || r.end! > TOTAL_AYAHS || r.start! > r.end!) continue;
    if (!isDay(a.from) || (a.due !== null && a.due !== undefined && !isDay(a.due))) continue;
    const key = keyOf(a as Assigned);
    if (seen.has(key)) continue;
    seen.add(key);
    const name = typeof a.className === 'string' ? a.className.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 60) : '';
    out.push({ id: a.id, kind: a.kind, range: { start: r.start!, end: r.end! }, due: a.due ?? null, from: a.from, ...(name ? { className: name } : {}) });
  }
  return out.sort(byDue).slice(0, MAX_ASSIGNED);
}

/** The saved entries; anything missing or malformed reads as none. */
export function readAssigned(text: string | null): Assigned[] {
  const raw = parseJson<unknown>(text, null);
  return cleanAssigned(raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as { assigned?: unknown }).assigned : raw);
}

export const assignedText = (list: Assigned[] | undefined) => JSON.stringify({ assigned: list ?? [] });

/** An open assignment as the social layer reads it (lib/social/assignments): only these fields are used. */
export type OpenAssignment = { id: string; classId: string; memorize: AyahRange | null; review: AyahRange | null; due: string | null; createdDay: string };

/**
 * The entries for a student's open assignments (`assignedWork(...).open`).
 * `from` is the day the assignment was made, never after `today` (the server's
 * day may be ahead of the phone's), and never later than the day this phone
 * already held for it (`previous`), so a recitation made since stays counted.
 */
export function assignedOf(open: OpenAssignment[], today: string, classNames: ReadonlyMap<string, string> = new Map(), previous: Assigned[] = []): Assigned[] {
  const before = new Map(previous.map((a) => [keyOf(a), a.from]));
  const out: Assigned[] = [];
  for (const a of open) {
    const className = classNames.get(a.classId);
    for (const kind of ['memorize', 'review'] as const) {
      const range = a[kind];
      if (!range) continue;
      const made = isDay(a.createdDay) && a.createdDay < today ? a.createdDay : today;
      const held = before.get(keyOf({ id: a.id, kind }));
      out.push({ id: a.id, kind, range, due: a.due, from: held && held < made ? held : made, ...(className ? { className } : {}) });
    }
  }
  return cleanAssigned(out);
}

/** Assigned memorization as the goals new work is ordered by: a `range` target, due on its day (none: after every dated goal). */
export function assignedGoals(list: Assigned[] | undefined): DatedGoal[] {
  return (list ?? [])
    .filter((a) => a.kind === 'memorize')
    .map((a) => ({ id: `${ASSIGNED_GOAL_PREFIX}${a.id}`, target: { unit: 'range' as const, start: a.range.start, end: a.range.end }, by: a.due ?? NO_DUE, from: a.from }));
}

/** Ids of "Memorize next" pins (lib/order) among the goals new work is ordered by. */
export const PIN_GOAL_PREFIX = 'pin:';

/**
 * "Memorize next" pins as goals with no day (lib/order): after every dated goal and
 * assignment, in the order chosen, and in the plan's goal whatever the overall goal says.
 */
export function pinGoals(order: LearnOrder | undefined): DatedGoal[] {
  return (order?.next ?? []).map((n) => {
    const { start, end } = surahRange(n);
    return { id: `${PIN_GOAL_PREFIX}${n}`, target: { unit: 'range' as const, start, end }, by: NO_DUE, from: NO_DUE };
  });
}

/**
 * The goals the order of new work is read from: the reciter's own dated goals
 * with assigned memorization among them, then the surahs pinned "Memorize next".
 * With nothing assigned or pinned it is `goals` itself, untouched.
 */
export function orderGoals(agenda: { goals?: DatedGoal[]; assigned?: Assigned[]; order?: LearnOrder }): DatedGoal[] | undefined {
  const extra = [...assignedGoals(agenda.assigned), ...pinGoals(agenda.order)];
  return extra.length ? [...(agenda.goals ?? []), ...extra] : agenda.goals;
}

/** Assigned review, soonest due first. */
export function assignedReviews(list: Assigned[] | undefined): Assigned[] {
  return (list ?? []).filter((a) => a.kind === 'review').sort(byDue);
}

/** The first entry of `kind` any of `ranges` touches, or null. */
export function assignedIn(list: Assigned[] | undefined, kind: AssignedKind, ranges: AyahRange[]): Assigned | null {
  for (const a of list ?? []) {
    if (a.kind === kind && ranges.some((r) => r.start <= a.range.end && r.end >= a.range.start)) return a;
  }
  return null;
}

/** Local midnight that begins `day`. */
function startOfDay(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

/** True when ayah `id` of an assigned review still waits: memorized, and not recited since the assignment was set. */
export function reviewWaits(snapshot: Snapshot, id: number, since: number): boolean {
  return snapshot.state[id] === AyahState.Memorized && snapshot.reviewedAt[id] < since;
}

/** The moment an assigned review counts recitations from: the start of the day it was set. */
export const sinceOf = (a: Pick<Assigned, 'from'>) => startOfDay(a.from);

/**
 * The student's own recitations have covered it: every ayah memorized
 * (memorize), or every memorized ayah recited since it was set, with at least
 * one of them memorized (review). What the class page offers "Done" on; never sent anywhere.
 */
export function assignedReady(a: Pick<Assigned, 'kind' | 'range' | 'from'>, snapshot: Snapshot): boolean {
  if (a.kind === 'memorize') {
    for (let id = a.range.start; id <= a.range.end; id++) if (snapshot.state[id] !== AyahState.Memorized) return false;
    return true;
  }
  const since = sinceOf(a);
  let any = false;
  for (let id = a.range.start; id <= a.range.end; id++) {
    if (snapshot.state[id] !== AyahState.Memorized) continue;
    if (snapshot.reviewedAt[id] < since) return false;
    any = true;
  }
  return any;
}

/**
 * An assignment as the class page lists it is ready to mark done: each part it has is covered
 * (`assignedReady`), counted from the day the plan holds for it (`held`, the store's
 * `agenda.assigned`) or, before the plan has it, the day it was made.
 */
export function assignmentReady(a: Pick<OpenAssignment, 'id' | 'memorize' | 'review' | 'createdDay'>, snapshot: Snapshot, now: number, held: Assigned[] = []): boolean {
  if (!a.memorize && !a.review) return false;
  const today = dayKey(now);
  const made = isDay(a.createdDay) && a.createdDay < today ? a.createdDay : today;
  for (const kind of ['memorize', 'review'] as const) {
    const range = a[kind];
    if (!range) continue;
    const from = held.find((h) => h.id === a.id && h.kind === kind)?.from ?? made;
    if (!assignedReady({ kind, range, from }, snapshot)) return false;
  }
  return true;
}
