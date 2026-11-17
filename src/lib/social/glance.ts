/**
 * A class at a glance, for its teachers: each student as on track, slipped or
 * absent, from what the student's app has shared (teacher detail, days
 * recited) and their open assignments. Pure.
 *
 * The thresholds are a teacher's rule of thumb, not the plan engine's: they
 * only sort a list so the teacher looks at the right student first.
 *
 * Lighter days (lib/pause): a student whose pause runs today is `paused`, never
 * absent, and a lighter day is not a day away, so the days after a pause count
 * from its end. A paused day that was recited is a recited day like any other.
 */
import { pauseUntilWord } from '@/lib/pause';
import { shiftDay } from '@/lib/strength';

import type { Assignment, AssignmentDone } from './assignments';
import { assignedWork } from './assignments';
import { type MemberEntry, slippingPassages } from './decode';
import type { SharedPause } from './types';

/** Nothing recited for this many days: absent. */
export const ABSENT_AFTER_DAYS = 4;
/** This many slipping sections, or this share of what is kept: slipped. */
export const SLIPPED_FROM_SECTIONS = 3;
export const SLIPPED_FROM_SHARE = 0.1;

export type StudentStatus = 'on_track' | 'slipped' | 'absent' | 'waiting' | 'paused';

export type StudentGlance = {
  status: StudentStatus;
  /** Why, in a few words: "3 sections slipping", "Away 5 days", "Until Thu". */
  reason: string;
  slipping: number;
  late: number;
  /** Whole days since the student last recited, lighter days left out, or null when never (or unknown). */
  awayDays: number | null;
};

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

/** True when `day` is one of the pause's lighter days. */
export const lighterOn = (pause: SharedPause | null | undefined, day: string): boolean => !!pause && day >= pause.from && day < pause.until;

/** The lighter days among the days after `after` up to `to` (inclusive). */
export function lighterDaysAfter(pause: SharedPause | null | undefined, after: string, to: string): number {
  if (!pause) return 0;
  const first = shiftDay(after, 1);
  const from = pause.from > first ? pause.from : first;
  const end = shiftDay(to, 1);
  const until = pause.until < end ? pause.until : end;
  return until > from ? daysBetween(from, until) : 0;
}

/**
 * One student. `late` is their open assignments past due (see `lateCounts`).
 * Lighter days running today win over everything but "nothing shared": the
 * student said they are away, so neither absent nor slipped is the word.
 * Then absent wins over slipped: a student who is not reciting needs a word
 * before their weak sections do.
 */
export function studentGlance(member: MemberEntry, today: string, late = 0): StudentGlance {
  const detail = member.teacher;
  const pause = detail?.pause ?? null;
  const slipping = detail ? slippingPassages(detail).length : 0;
  const last = member.summary?.lastActive ?? null;
  const awayDays = last ? Math.max(0, daysBetween(last, today) - lighterDaysAfter(pause, last, today)) : null;
  const base = { slipping, late, awayDays };
  // Nothing has come from their app yet (or they turned sharing off).
  if (!member.summary) return { ...base, status: 'waiting', reason: 'Nothing shared yet' };
  if (pause && lighterOn(pause, today)) return { ...base, status: 'paused', reason: `Until ${pauseUntilWord({ lastDay: shiftDay(pause.until, -1) }, today)}` };
  const recitedLately = detail ? detail.days7 > 0 : false;
  if (awayDays === null && !recitedLately) return { ...base, status: 'absent', reason: 'Not started' };
  if (awayDays !== null && awayDays >= ABSENT_AFTER_DAYS) return { ...base, status: 'absent', reason: `Away ${awayDays} days` };
  if (late > 0) return { ...base, status: 'slipped', reason: late === 1 ? '1 assignment late' : `${late} assignments late` };
  const kept = member.summary.sectionsKept ?? 0;
  if (slipping >= SLIPPED_FROM_SECTIONS || (slipping > 0 && kept > 0 && slipping / kept >= SLIPPED_FROM_SHARE)) {
    return { ...base, status: 'slipped', reason: slipping === 1 ? '1 section slipping' : `${slipping} sections slipping` };
  }
  return { ...base, status: 'on_track', reason: detail ? `${detail.days7} of 7 days` : 'On track' };
}

/** Open assignments past their due day, per student. */
export function lateCounts(assignments: Assignment[], done: AssignmentDone[], students: string[], today: string): Map<string, number> {
  return new Map(students.map((id) => [id, assignedWork(assignments, done, id, today).late.length]));
}

export const STATUS_WORD: Record<StudentStatus, string> = {
  on_track: 'On track',
  slipped: 'Slipped',
  absent: 'Absent',
  waiting: 'Waiting',
  paused: 'Lighter days',
};

/** The order a teacher reads the list in: who needs them first. */
const ORDER: StudentStatus[] = ['absent', 'slipped', 'waiting', 'paused', 'on_track'];

export type ClassGlance = { counts: Record<StudentStatus, number>; students: { member: MemberEntry; glance: StudentGlance }[] };

/** The class's students (not its teachers), those needing attention first, then by name. */
export function classGlance(members: MemberEntry[], today: string, late: Map<string, number> = new Map()): ClassGlance {
  const counts: Record<StudentStatus, number> = { on_track: 0, slipped: 0, absent: 0, waiting: 0, paused: 0 };
  const students = members
    .filter((m) => m.role === 'member')
    .map((member) => ({ member, glance: studentGlance(member, today, late.get(member.profile.id) ?? 0) }));
  for (const s of students) counts[s.glance.status]++;
  students.sort(
    (a, b) =>
      ORDER.indexOf(a.glance.status) - ORDER.indexOf(b.glance.status) ||
      a.member.profile.displayName.localeCompare(b.member.profile.displayName) ||
      a.member.profile.id.localeCompare(b.member.profile.id),
  );
  return { counts, students };
}
