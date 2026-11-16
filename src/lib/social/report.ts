/**
 * A class's week, for its teachers: each student's last 7 days beside the 7
 * before, and the class on top. Everything is what a teacher may already see
 * (the days their students' apps uploaded, their summaries and weak sections,
 * the class's assignments). How a student stands is `studentGlance()`, the
 * same rule as the tags on the class page, so the two never disagree. Pure.
 */
import { shiftDay } from '@/lib/strength';

import type { Assignment, AssignmentDone } from './assignments';
import { assignedWork } from './assignments';
import type { MemberEntry } from './decode';
import { STATUS_WORD, type StudentGlance, studentGlance, type StudentStatus } from './glance';

/** One day a student's app uploaded. A day with no row was not recited (or the app was not opened within two days of it). */
export type ActivityDay = { day: string; recited: boolean; minutes: number; sections: number };

/** The server's answer: its own date, and each student's days in the last 14. */
export type ClassWeek = { today: string; students: Map<string, ActivityDay[]> };

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const whole = (v: unknown, max: number) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max ? v : 0);

export function readClassWeek(v: unknown): ClassWeek | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (!isDay(o.today)) return null;
  const students = new Map<string, ActivityDay[]>();
  for (const s of Array.isArray(o.students) ? o.students : []) {
    if (!s || typeof s !== 'object') continue;
    const row = s as Record<string, unknown>;
    if (typeof row.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(row.id)) continue;
    const days: ActivityDay[] = [];
    const seen = new Set<string>();
    for (const d of Array.isArray(row.days) ? row.days : []) {
      const day = d as Record<string, unknown> | null;
      if (!day || !isDay(day.day) || seen.has(day.day)) continue;
      seen.add(day.day);
      days.push({ day: day.day, recited: day.recited === true, minutes: whole(day.minutes, 960), sections: whole(day.sections, 60) });
    }
    students.set(row.id, days);
  }
  return { today: o.today, students };
}

export type WeekTotals = { days: number; minutes: number; sections: number };

/** The 7 days ending on `end` (inclusive). */
export function weekTotals(days: ActivityDay[], end: string): WeekTotals {
  const start = shiftDay(end, -6);
  const out = { days: 0, minutes: 0, sections: 0 };
  for (const d of days) {
    if (d.day < start || d.day > end) continue;
    if (d.recited) out.days++;
    out.minutes += d.minutes;
    out.sections += d.sections;
  }
  return out;
}

export type StudentWeek = {
  member: MemberEntry;
  /** How they stand now: the class page's own rule. */
  glance: StudentGlance;
  thisWeek: WeekTotals;
  lastWeek: WeekTotals;
  /** Assignments that fell due in the last 7 days, and how many of those are done. */
  due: number;
  done: number;
  /** Days recited this week against last: more, fewer or the same. */
  trend: 'up' | 'down' | 'same';
};

export type ReportSort = 'attention' | 'name' | 'days';

export type ClassReport = {
  /** The week shown: its first and last day. */
  from: string;
  to: string;
  counts: Record<StudentStatus, number>;
  thisWeek: WeekTotals;
  lastWeek: WeekTotals;
  /** Students in the order a teacher should look: absent, slipped, waiting, on track. */
  students: StudentWeek[];
  /** Those who are absent or slipped, most pressing first. */
  attention: StudentWeek[];
};

const ORDER: StudentStatus[] = ['absent', 'slipped', 'waiting', 'on_track'];
const nameOf = (m: MemberEntry) => m.profile.displayName || `@${m.profile.handle}`;

/** `glanceDay` is the day the class page judges standing by (the phone's today), so a tag here is the tag there. */
export function classReport(members: MemberEntry[], week: ClassWeek, assignments: Assignment[], done: AssignmentDone[], glanceDay: string = week.today): ClassReport {
  const to = week.today;
  const from = shiftDay(to, -6);
  const before = shiftDay(to, -7);
  const counts: Record<StudentStatus, number> = { on_track: 0, slipped: 0, absent: 0, waiting: 0 };
  const students = members
    .filter((m) => m.role === 'member')
    .map((member): StudentWeek => {
      const id = member.profile.id;
      const days = week.students.get(id) ?? [];
      const mine = assignments.filter((a) => a.studentId === null || a.studentId === id);
      const work = assignedWork(mine, done, id, glanceDay);
      const open = new Set(work.open.map((a) => a.id));
      const dueNow = mine.filter((a) => a.due !== null && a.due >= from && a.due <= to);
      const thisWeek = weekTotals(days, to);
      const lastWeek = weekTotals(days, before);
      const glance = studentGlance(member, glanceDay, work.late.length);
      counts[glance.status]++;
      return {
        member,
        glance,
        thisWeek,
        lastWeek,
        due: dueNow.length,
        done: dueNow.filter((a) => !open.has(a.id)).length,
        trend: thisWeek.days > lastWeek.days ? 'up' : thisWeek.days < lastWeek.days ? 'down' : 'same',
      };
    });
  const sorted = sortReport(students, 'attention');
  const sum = (pick: (s: StudentWeek) => WeekTotals): WeekTotals =>
    students.reduce((t, s) => ({ days: t.days + pick(s).days, minutes: t.minutes + pick(s).minutes, sections: t.sections + pick(s).sections }), { days: 0, minutes: 0, sections: 0 });
  return {
    from,
    to,
    counts,
    thisWeek: sum((s) => s.thisWeek),
    lastWeek: sum((s) => s.lastWeek),
    students: sorted,
    attention: sorted.filter((s) => s.glance.status === 'absent' || s.glance.status === 'slipped'),
  };
}

export function sortReport(students: StudentWeek[], by: ReportSort): StudentWeek[] {
  const byName = (a: StudentWeek, b: StudentWeek) => nameOf(a.member).localeCompare(nameOf(b.member)) || a.member.profile.id.localeCompare(b.member.profile.id);
  return [...students].sort((a, b) =>
    by === 'name'
      ? byName(a, b)
      : by === 'days'
        ? b.thisWeek.days - a.thisWeek.days || b.thisWeek.sections - a.thisWeek.sections || byName(a, b)
        : ORDER.indexOf(a.glance.status) - ORDER.indexOf(b.glance.status) || a.thisWeek.days - b.thisWeek.days || byName(a, b),
  );
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A student's week in one line: "5 of 7 days · 56 min · 3 sections · 1 of 2 done". */
export function weekLine(s: StudentWeek): string {
  const parts = [`${s.thisWeek.days} of 7 days`];
  if (s.thisWeek.minutes) parts.push(`${s.thisWeek.minutes} min`);
  if (s.thisWeek.sections) parts.push(count(s.thisWeek.sections, 'section', 'sections'));
  if (s.due) parts.push(`${s.done} of ${s.due} done`);
  return parts.join(' · ');
}

/** Against the week before: "2 more days than last week", "Same as last week". */
export function trendLine(s: Pick<StudentWeek, 'thisWeek' | 'lastWeek'>): string {
  const diff = s.thisWeek.days - s.lastWeek.days;
  if (diff === 0) return 'Same as last week';
  return `${count(Math.abs(diff), 'day', 'days')} ${diff > 0 ? 'more' : 'fewer'} than last week`;
}

/** The class's sections this week against last: "12 sections kept · 9 last week". */
export function sectionsLine(report: Pick<ClassReport, 'thisWeek' | 'lastWeek'>): string {
  return `${count(report.thisWeek.sections, 'section', 'sections')} kept · ${report.lastWeek.sections} last week`;
}

const shortDate = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
export const rangeWord = (report: Pick<ClassReport, 'from' | 'to'>) => `${shortDate(report.from)} to ${shortDate(report.to)}`;

/** A first name, or the handle when there is none: all a shared report says of who someone is. */
export function firstName(member: MemberEntry): string {
  const first = member.profile.displayName.trim().split(/\s+/)[0];
  return first || `@${member.profile.handle}`;
}

/**
 * The report as plain text for the share sheet: the class, the week, the
 * counts, then a line a student. First names or handles only; no ratings and
 * no weak sections (how someone stands is said in a word).
 */
export function reportText(report: ClassReport, className: string): string {
  const lines = [
    `${className}: ${rangeWord(report)}`,
    `${report.counts.on_track} on track, ${report.counts.slipped} slipped, ${report.counts.absent} absent${report.counts.waiting ? `, ${report.counts.waiting} waiting` : ''}`,
    sectionsLine(report),
  ];
  if (report.attention.length) lines.push(`Needs attention: ${report.attention.map((s) => firstName(s.member)).join(', ')}`);
  lines.push('');
  for (const s of report.students) lines.push(`${firstName(s.member)}: ${STATUS_WORD[s.glance.status]}. ${weekLine(s).replace(/ · /g, ', ')}.`);
  return lines.join('\n');
}
