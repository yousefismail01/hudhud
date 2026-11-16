/**
 * A class's assignments and a teacher's checks, as read from the tables (RLS
 * gives a student only their own and the whole class's; a teacher their
 * class's). Shaped so a later step can drive the plan: `assignedWork()` is
 * "today's assigned new portion and review", and `checkAsRecitation()` turns a
 * teacher's check into what `completeTask`-style recording needs. The plan
 * engine does not read any of this yet. Pure.
 */
import { type AyahRange, TOTAL_AYAHS } from '@/data/quran';
import type { Confidence } from '@/lib/strength';

import type { Rating } from './types';

export type Assignment = {
  id: string;
  classId: string;
  /** Null: the whole class. */
  studentId: string | null;
  memorize: AyahRange | null;
  review: AyahRange | null;
  due: string | null;
  note: string | null;
  createdDay: string;
};

export type AssignmentDone = { assignmentId: string; studentId: string; doneOn: string };

export type Check = {
  id: string;
  classId: string;
  studentId: string;
  teacherId: string | null;
  day: string;
  range: AyahRange;
  rating: Rating;
  note: string | null;
  appliedOn: string | null;
};

export const ASSIGNMENT_COLUMNS = 'id, class_id, student_id, memorize_from, memorize_to, review_from, review_to, due, note, created_at';
export const DONE_COLUMNS = 'assignment_id, student_id, done_on';
export const CHECK_COLUMNS = 'id, class_id, student_id, teacher_id, day, ayah_from, ayah_to, rating, note, applied_on';

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v);
const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
const ayah = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= TOTAL_AYAHS ? v : null);
const note = (v: unknown) => (typeof v === 'string' && v.trim() ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200) : null);

function range(from: unknown, to: unknown): AyahRange | null {
  const start = ayah(from);
  const end = ayah(to);
  return start && end && start <= end ? { start, end } : null;
}

export function readAssignments(rows: unknown): Assignment[] {
  if (!Array.isArray(rows)) return [];
  const out: Assignment[] = [];
  for (const r of rows) {
    if (!isObject(r) || !isId(r.id) || !isId(r.class_id)) continue;
    const memorize = range(r.memorize_from, r.memorize_to);
    const review = range(r.review_from, r.review_to);
    if (!memorize && !review) continue;
    out.push({
      id: r.id,
      classId: r.class_id,
      studentId: isId(r.student_id) ? r.student_id : null,
      memorize,
      review,
      due: isDay(r.due) ? r.due.slice(0, 10) : null,
      note: note(r.note),
      createdDay: isDay(r.created_at) ? r.created_at.slice(0, 10) : '',
    });
  }
  return out;
}

export function readDone(rows: unknown): AssignmentDone[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((r) =>
    isObject(r) && isId(r.assignment_id) && isId(r.student_id) && isDay(r.done_on)
      ? [{ assignmentId: r.assignment_id, studentId: r.student_id, doneOn: r.done_on.slice(0, 10) }]
      : [],
  );
}

const RATINGS: readonly Rating[] = ['solid', 'shaky', 'weak'];

export function readChecks(rows: unknown): Check[] {
  if (!Array.isArray(rows)) return [];
  const out: Check[] = [];
  for (const r of rows) {
    if (!isObject(r) || !isId(r.id) || !isId(r.class_id) || !isId(r.student_id) || !isDay(r.day)) continue;
    const rated = range(r.ayah_from, r.ayah_to);
    const rating = RATINGS.find((x) => x === r.rating);
    if (!rated || !rating) continue;
    out.push({
      id: r.id,
      classId: r.class_id,
      studentId: r.student_id,
      teacherId: isId(r.teacher_id) ? r.teacher_id : null,
      day: r.day.slice(0, 10),
      range: rated,
      rating,
      note: note(r.note),
      appliedOn: isDay(r.applied_on) ? r.applied_on.slice(0, 10) : null,
    });
  }
  return out;
}

export type AssignedWork = {
  /** What is assigned to memorize and not yet done, soonest due first (no due date last). */
  memorize: AyahRange[];
  review: AyahRange[];
  /** The assignments these come from, in the same order. */
  open: Assignment[];
  /** Open assignments past their due day. */
  late: Assignment[];
};

/**
 * What a student has been set and not yet done, as of `today`. For a later
 * step that lets an assignment drive the day's new portion and review.
 */
export function assignedWork(assignments: Assignment[], done: AssignmentDone[], studentId: string, today: string): AssignedWork {
  const finished = new Set(done.filter((d) => d.studentId === studentId).map((d) => d.assignmentId));
  const open = assignments
    .filter((a) => (a.studentId === null || a.studentId === studentId) && !finished.has(a.id))
    .sort((a, b) => (a.due ?? '9999') .localeCompare(b.due ?? '9999') || a.createdDay.localeCompare(b.createdDay));
  return {
    memorize: open.flatMap((a) => (a.memorize ? [a.memorize] : [])),
    review: open.flatMap((a) => (a.review ? [a.review] : [])),
    open,
    late: open.filter((a) => a.due !== null && a.due < today),
  };
}

/** A teacher's check as a recitation to record later: the rating words are the app's own. */
export function checkAsRecitation(check: Check): { range: AyahRange; rating: Confidence; day: string } {
  return { range: check.range, rating: check.rating, day: check.day };
}

/** Checks the student's app has not applied yet, oldest first. */
export function unappliedChecks(checks: Check[], studentId: string): Check[] {
  return checks.filter((c) => c.studentId === studentId && !c.appliedOn).sort((a, b) => a.day.localeCompare(b.day));
}
