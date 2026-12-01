/**
 * A teacher's check applied to the student's own progress, with their consent.
 *
 * A check is a teacher's rating of the student's recitation of a range on a day
 * (lib/social/assignments). Applied, it moves the strength of the ayahs it rated
 * exactly as a review recitation would (`applyRecitation`, kind `old`), credited
 * to the check's day. The owner's rules:
 *
 * - Only memorized ayahs move: a check never marks anything memorized, and an
 *   ayah not memorized on this phone is left as it is.
 * - The student's own recitation is newer: an ayah the student recited on the
 *   check's day or later keeps what that recitation recorded (a check carries a
 *   day, not a time, so the same day goes to the student).
 * - It is not a recitation of the student's: no log row, so no noor, no streak,
 *   no freeze, nothing in History, and no pace sample. It only updates strengths
 *   (and, through them, the plan; a Shaky or Forgot check ends by heart as any
 *   review rated so does).
 * - Nothing applies without consent: the student answers each new check (Apply
 *   to my plan / Not now), or turns on "Apply teacher checks automatically".
 *
 * The phone remembers what it answered in the `teacher_checks` setting (JSON,
 * no schema change; in the backup as every setting is): so a check is applied
 * once even when telling the server (`mark_check_applied`) fails, and is asked
 * about once. Pure.
 */
import type { AyahRange } from '@/data/quran';
import type { ProgressRow } from '@/lib/db';
import type { PlanSettings, Task } from '@/lib/plan';
import { applyRecitation } from '@/lib/recitation';
import type { Check } from '@/lib/social/assignments';
import type { Snapshot } from '@/lib/snapshot';
import { AyahState, type Confidence, dayKey } from '@/lib/strength';

export const TEACHER_CHECKS_KEY = 'teacher_checks';
/** The most answers kept; the oldest go first (a check this old is long applied or declined on the server too). */
export const MAX_ANSWERS = 300;

/** A check as the store applies it: `checkAsRecitation()` with its id. */
export type CheckInput = { id: string; range: AyahRange; rating: Confidence; day: string };

export type CheckAnswer = { id: string; how: 'applied' | 'declined'; on: string };

export type TeacherChecks = {
  /** "Apply teacher checks automatically": off unless the student turned it on. */
  auto: boolean;
  /** What this phone answered, oldest first. */
  answers: CheckAnswer[];
};

export const NO_CHECKS: TeacherChecks = { auto: false, answers: [] };

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** The saved setting, read tolerantly: unreadable is off with nothing answered; a damaged answer is dropped. */
export function readTeacherChecks(text: string | null | undefined): TeacherChecks {
  if (!text) return NO_CHECKS;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return NO_CHECKS;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return NO_CHECKS;
  const v = value as { auto?: unknown; answers?: unknown };
  const answers = (Array.isArray(v.answers) ? v.answers : []).filter(
    (a): a is CheckAnswer => !!a && typeof a === 'object' && typeof a.id === 'string' && a.id.length > 0 && (a.how === 'applied' || a.how === 'declined') && isDay(a.on),
  );
  return { auto: v.auto === true, answers: answers.slice(-MAX_ANSWERS).map(({ id, how, on }) => ({ id, how, on })) };
}

/** What this phone answered for a check, or null. */
export function answerOf(state: TeacherChecks, id: string): CheckAnswer['how'] | null {
  for (let i = state.answers.length - 1; i >= 0; i--) if (state.answers[i].id === id) return state.answers[i].how;
  return null;
}

/** The state with this answer recorded (replacing an earlier one for the same check). */
export function withAnswer(state: TeacherChecks, id: string, how: CheckAnswer['how'], today: string): TeacherChecks {
  const answers = [...state.answers.filter((a) => a.id !== id), { id, how, on: today }].slice(-MAX_ANSWERS);
  return { ...state, answers };
}

/** The moment a check is credited to: noon of its day, never after now (a check dated today, read this morning). */
export function checkTime(day: string, now: number): number {
  const [y, m, d] = day.split('-').map(Number);
  const noon = new Date(y, m - 1, d, 12).getTime();
  return Number.isFinite(noon) ? Math.min(noon, now) : now;
}

export type CheckOutcome = {
  rows: ProgressRow[];
  after: Snapshot;
  /** Ayahs whose strength the check recorded. */
  applied: number;
  /** Memorized ayahs the check rated but left alone: the student's own recitation on the check's day or later is newer. */
  newer: number;
  /** Ayahs the check rated that are not memorized here, left alone. */
  notMemorized: number;
  /** When it was credited (`checkTime`). */
  time: number;
  /** The ayahs it rated Shaky or Forgot (`Recitation.belowSolid`): by heart over them ends. */
  belowSolid: AyahRange[];
};

/**
 * What applying a check changes, through the recitation's own computation (a review of the
 * ayahs it may move, rated as the teacher rated it, at `checkTime`). Writes nothing.
 */
export function applyCheck(input: { snapshot: Snapshot; check: CheckInput; settings: PlanSettings; now: number }): CheckOutcome {
  const { snapshot, check, settings, now } = input;
  const time = checkTime(check.day, now);
  const ranges: AyahRange[] = [];
  let newer = 0;
  let notMemorized = 0;
  for (let id = check.range.start; id <= check.range.end; id++) {
    if (snapshot.state[id] !== AyahState.Memorized) {
      notMemorized++;
      continue;
    }
    const own = snapshot.reviewedAt[id];
    if (own > 0 && (own >= time || dayKey(own) >= check.day)) {
      newer++;
      continue;
    }
    const last = ranges[ranges.length - 1];
    if (last && last.end === id - 1) last.end = id;
    else ranges.push({ start: id, end: id });
  }
  if (!ranges.length) return { rows: [], after: snapshot, applied: 0, newer, notMemorized, time, belowSolid: [] };
  const task: Task = { id: 'check', kind: 'old', title: '', subtitle: '', ranges, noor: 0, done: false };
  const done = applyRecitation({ snapshot, task, rating: check.rating, time, startedAt: time, day: check.day, settings, log: [] });
  // A review never names an ayah that is not memorized, so nothing here becomes memorized.
  const rows = done.rows.filter((row) => snapshot.state[row.ayah_id] === AyahState.Memorized);
  return { rows, after: done.after, applied: rows.length, newer, notMemorized, time, belowSolid: done.belowSolid };
}

/** The checks to ask about: the student's own, in their classes, not applied on the server nor answered on this phone; oldest first. */
export function checksToAsk(checks: readonly Check[], studentId: string, classIds: ReadonlySet<string>, state: TeacherChecks): Check[] {
  return checks
    .filter((c) => c.studentId === studentId && classIds.has(c.classId) && !c.appliedOn && answerOf(state, c.id) === null)
    .sort((a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id));
}

/** Checks this phone applied that the server does not know are applied yet (its `mark_check_applied` failed): tell it again. */
export function checksToMark(checks: readonly Check[], studentId: string, state: TeacherChecks): Check[] {
  return checks.filter((c) => c.studentId === studentId && !c.appliedOn && answerOf(state, c.id) === 'applied');
}

/** Whether a check may still be applied from the class page: the student's, and not applied on either side. */
export function mayApply(check: Check, studentId: string, state: TeacherChecks): boolean {
  return check.studentId === studentId && !check.appliedOn && answerOf(state, check.id) !== 'applied';
}

/** The rating as the app says it. */
export const CHECK_WORD: Record<Confidence, string> = { solid: 'Solid', shaky: 'Shaky', weak: 'Forgot' };
