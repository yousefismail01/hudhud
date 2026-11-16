/**
 * The social screens' words: what the server's status words mean to a person,
 * and a shared summary as short lines. Short and plain; nothing here explains
 * at length. Pure.
 */
import { type AyahRange } from '@/data/quran';
import { titleOfRanges } from '@/lib/labels';

import type { Assignment } from './assignments';
import type { GoalProgress, GroupInfo, SharedSummary } from './decode';
import { todayOf } from './decode';
import { type Audience, LIMITS, type Rating, type ReportReason, type Role, type ShowKey, type TodayStatus } from './types';

/** A status word the server answered instead of doing the thing, as one short line. Null when it is not a refusal. */
export function refusalOf(status: string, what: 'friend' | 'group' | 'class' | 'other' = 'other'): string | null {
  switch (status) {
    case 'limited':
      return 'Too many tries. Wait a while.';
    case 'sharing_off':
      return 'Turn on sharing first.';
    case 'not_found':
      return what === 'friend' ? 'No one has that code.' : 'No group has that code.';
    case 'none':
      return what === 'friend' ? 'No one has that handle.' : 'Already gone.';
    case 'me':
      return 'That’s you.';
    case 'unavailable':
      return 'They can’t be added.';
    case 'full':
      return what === 'friend' ? `Friends are full (${LIMITS.friends}).` : what === 'class' ? 'This class is full.' : 'This group is full.';
    case 'closed':
      return 'Joining is closed.';
    case 'forbidden':
      return 'You can’t do that here.';
    case 'bad':
      return 'Check and try again.';
    case 'bad_day':
      return 'That day can’t be used.';
    default:
      return null;
  }
}

/** What a friend request came to, when it went through. */
export function requestWord(status: string): string | null {
  if (status === 'sent') return 'Request sent';
  if (status === 'accepted') return 'You’re friends now';
  if (status === 'pending') return 'Already asked';
  if (status === 'friends') return 'Already friends';
  return null;
}

export const TODAY_WORD: Record<TodayStatus, string> = {
  done: 'Done today',
  started: 'Started today',
  none: 'Not yet today',
  rest: 'Rest day',
};

const dayDiff = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

/** "Active today", "Active 3 days ago"; null when they have never recited. */
export function activeWord(lastActive: string | null, today: string): string | null {
  if (!lastActive) return null;
  const days = dayDiff(lastActive, today);
  if (days <= 0) return 'Active today';
  if (days === 1) return 'Active yesterday';
  if (days < 30) return `Active ${days} days ago`;
  return 'Away a while';
}

const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** "43 sections · 1 juz": always shown, whatever else a person hides. */
export function keptWord(summary: Pick<SharedSummary, 'sectionsKept' | 'juzComplete'>): string {
  const sections = count(summary.sectionsKept, 'section', 'sections');
  return summary.juzComplete > 0 ? `${sections} · ${summary.juzComplete} juz` : sections;
}

/**
 * A person's row in a list: only what they share, most telling first.
 * "12 day streak · Done today · 43 sections · 1 juz". Empty when nothing has come yet.
 */
export function summaryLine(summary: SharedSummary | null, now: number): string {
  if (!summary) return '';
  const parts: string[] = [];
  if (summary.streak !== undefined) parts.push(`${summary.streak} day streak`);
  const today = todayOf(summary, now);
  if (today) parts.push(TODAY_WORD[today]);
  parts.push(keptWord(summary));
  return parts.join(' · ');
}

export const GOAL_WORD: Record<SharedSummary['goal'], string> = {
  all: 'The whole Quran',
  parts: 'Chosen juz',
  keep: 'Keeping what they know',
  read: 'Reading',
};

/** "Juz 30", "Juz 29–30", "Juz 1, 29, 30", "5 juz". */
export function juzListWord(juz: number[]): string {
  const sorted = [...new Set(juz)].sort((a, b) => a - b);
  if (sorted.length === 0) return '';
  const runs = sorted.every((j, i) => i === 0 || j === sorted[i - 1] + 1);
  if (sorted.length === 1) return `Juz ${sorted[0]}`;
  if (runs) return `Juz ${sorted[0]}–${sorted[sorted.length - 1]}`;
  if (sorted.length <= 3) return `Juz ${sorted.join(', ')}`;
  return `${sorted.length} juz`;
}

const shortDate = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
export const dateWord = shortDate;

export type GoalWords = { title: string; detail: string; share: number; by: string | null };

/** A group's shared goal and how far along it is. Null when there is none. */
export function goalWords(group: Pick<GroupInfo, 'goalJuz' | 'goalSections' | 'goalDate'>, progress: GoalProgress | null): GoalWords | null {
  const by = group.goalDate ? `By ${shortDate(group.goalDate)}` : null;
  if (group.goalJuz?.length) {
    const p = progress?.kind === 'juz' ? progress : null;
    const all = p ? p.needed * p.counted : 0;
    return {
      title: `Keep ${juzListWord(group.goalJuz)}`,
      detail: p ? `${p.done} of ${p.counted} there` : 'Everyone keeps it',
      share: all > 0 ? Math.min(1, p!.kept / all) : 0,
      by,
    };
  }
  if (group.goalSections) {
    const kept = progress?.kind === 'sections' ? progress.kept : 0;
    return {
      title: `${group.goalSections.toLocaleString('en-US')} sections together`,
      detail: `${Math.min(kept, group.goalSections).toLocaleString('en-US')} kept so far`,
      share: Math.min(1, kept / group.goalSections),
      by,
    };
  }
  return null;
}

export function roleWord(role: Role, kind: 'group' | 'class'): string {
  if (kind === 'class') return role === 'owner' ? 'Teacher' : role === 'admin' ? 'Assistant' : 'Student';
  return role === 'owner' ? 'Owner' : role === 'admin' ? 'Admin' : 'Member';
}

export const RATING_WORD: Record<Rating, string> = { solid: 'Solid', shaky: 'Shaky', weak: 'Forgot' };

export const REPORT_WORD: Record<ReportReason, string> = {
  name: 'Name or handle',
  harassment: 'Harassment',
  spam: 'Spam',
  impersonation: 'Pretending to be someone',
  child_safety: 'A child’s safety',
  other: 'Something else',
};
export const REPORT_REASONS: readonly ReportReason[] = ['name', 'harassment', 'spam', 'impersonation', 'child_safety', 'other'];

export const AUDIENCE_WORD: Record<Audience, string> = { friends: 'Friends', groups: 'Groups', classes: 'Classmates' };
export const AUDIENCES: readonly Audience[] = ['friends', 'groups', 'classes'];

/** What each switch shares, in the order shown. */
export const SHOW_ROWS: readonly { key: ShowKey; label: string; hint: string }[] = [
  { key: 'map', label: 'Your place', hint: 'Sections kept, and where you are' },
  { key: 'streak', label: 'Streak', hint: 'And days recited' },
  { key: 'today', label: 'Today', hint: 'Done, started or not yet' },
  { key: 'minutes', label: 'Minutes', hint: 'Recited today' },
  { key: 'khatm', label: 'Reading', hint: 'Where your khatm is' },
];

/** What always goes with sharing on, whatever the switches say. */
export const ALWAYS_SHARED = 'Your name, level, noor, totals kept, goal and last active day.';
/** What never leaves the phone. */
export const NEVER_SHARED = 'Never your ratings, history or times of day.';
/** What turning sharing off does. */
export const STOP_SHARING = 'Deletes what you shared. Friends and groups stay, empty.';

/** An assignment's title: what to memorize, what to review, or both. */
export function assignmentTitle(a: Pick<Assignment, 'memorize' | 'review'>): string {
  const name = (r: AyahRange) => titleOfRanges([r]);
  if (a.memorize && a.review) return `${name(a.memorize)}, review ${name(a.review)}`;
  if (a.memorize) return name(a.memorize);
  if (a.review) return name(a.review);
  return '';
}

export function assignmentKind(a: Pick<Assignment, 'memorize' | 'review'>): 'Memorize' | 'Review' | 'Memorize and review' {
  return a.memorize && a.review ? 'Memorize and review' : a.memorize ? 'Memorize' : 'Review';
}

/** "Due today", "Due Mar 3", "Late since Mar 1", or "No due date". */
export function dueWord(due: string | null, today: string): string {
  if (!due) return 'No due date';
  if (due < today) return `Late since ${shortDate(due)}`;
  if (due === today) return 'Due today';
  if (dayDiff(today, due) === 1) return 'Due tomorrow';
  return `Due ${shortDate(due)}`;
}
