/**
 * The social screens' words: what the server's status words mean to a person,
 * and a shared summary as short lines. Short and plain; nothing here explains
 * at length. Pure.
 */
import { type AyahRange } from '@/data/quran';
import { titleOfRanges } from '@/lib/labels';
import type { Ask } from '@/lib/menu';

import type { Assignment } from './assignments';
import type { GoalProgress, GroupInfo, SharedSummary } from './decode';
import { todayOf } from './decode';
import { type Audience, LIMITS, type Rating, type ReportReason, type Role, SHOW, SHOW_MEMORIZED, type SharedGoal, type TodayStatus } from './types';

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

/** "43 sections · 1 juz"; empty when they keep what they have memorized private. */
export function keptWord(summary: Pick<SharedSummary, 'sectionsKept' | 'juzComplete'>): string {
  if (summary.sectionsKept === undefined) return '';
  const sections = count(summary.sectionsKept, 'section', 'sections');
  return summary.juzComplete ? `${sections} · ${summary.juzComplete} juz` : sections;
}

/** A summary with nothing in it to show: every switch for this audience is off. */
export function sharesNothing(summary: SharedSummary | null): boolean {
  return !summary || summary.show === 0;
}

/**
 * A person's row in a list: only what they share, most telling first, never a zero streak or "Not yet today".
 * "12 day streak · Done today · 43 sections · 1 juz". Empty when nothing has come yet.
 */
export function summaryLine(summary: SharedSummary | null, now: number): string {
  if (!summary) return '';
  const parts: string[] = [];
  // Never a zero or a "not yet": a list of people is for encouragement (docs/COMMUNITY_SPEC.md).
  if (summary.streak) parts.push(`${summary.streak.toLocaleString('en-US')} day streak`);
  const today = todayOf(summary, now);
  if (today && today !== 'none') parts.push(TODAY_WORD[today]);
  const kept = keptWord(summary);
  if (kept) parts.push(kept);
  if (parts.length === 0 && summary.level !== undefined) parts.push(`Level ${summary.level}`);
  return parts.join(' · ');
}

export const GOAL_WORD: Record<SharedGoal, string> = {
  all: 'The whole Quran',
  parts: 'Certain juz',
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
      detail: `${Math.min(kept, group.goalSections).toLocaleString('en-US')} memorized so far`,
      share: Math.min(1, kept / group.goalSections),
      by,
    };
  }
  return null;
}

/** When something was posted: "Today", "Yesterday", "Nov 3". */
export function whenWord(at: number, now: number): string {
  const day = (t: number) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const days = dayDiff(day(at), day(now));
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : shortDate(day(at));
}

export function roleWord(role: Role, kind: 'group' | 'class'): string {
  if (kind === 'class') return role === 'owner' ? 'Teacher' : role === 'admin' ? 'Assistant' : 'Student';
  return role === 'owner' ? 'Owner' : role === 'admin' ? 'Admin' : 'Member';
}

export const RATING_WORD: Record<Rating, string> = { solid: 'Solid', shaky: 'Shaky', weak: 'Forgot' };

export const REPORT_WORD: Record<ReportReason, string> = {
  name: 'Name or handle',
  photo: 'Photo',
  harassment: 'Harassment',
  spam: 'Spam',
  impersonation: 'Pretending to be someone',
  child_safety: 'A child’s safety',
  other: 'Something else',
};
/** Every reason the server takes (`report_reason_ok`); 'photo' stays there for photos kept from earlier versions. */
export const REPORT_REASONS: readonly ReportReason[] = ['name', 'photo', 'harassment', 'spam', 'impersonation', 'child_safety', 'other'];
/** The reasons every report menu offers, the same everywhere: the app shows no photos, so not 'photo'. */
export const REPORT_CHOICES: readonly ReportReason[] = REPORT_REASONS.filter((reason) => reason !== 'photo');
/** A report menu's head: "Report Amina", "Report this group". */
export const reportTitle = (what: string) => `Report ${what}`;
export const REPORT_LINE = 'Only Hudhud’s team sees this.';
/** Said once a report went through. */
export const REPORTED = { title: 'Reported', message: 'Thank you.' } as const;


export const AUDIENCE_WORD: Record<Audience, string> = { friends: 'Friends', groups: 'Groups', classes: 'Classmates' };
export const AUDIENCES: readonly Audience[] = ['friends', 'groups', 'classes'];

/**
 * What each switch shares, in the order shown; `bits` go on and off together.
 * "What I've memorized" is the map and the totals as one switch: off, nothing
 * says how much or what is memorized (and they are left off a sections board).
 */
export const SHOW_ROWS: readonly { key: string; bits: number; label: string; hint: string }[] = [
  { key: 'memorized', bits: SHOW_MEMORIZED, label: 'What I’ve memorized', hint: 'Sections, juz, what you’re memorizing, your place' },
  { key: 'noor', bits: SHOW.noor, label: 'Noor and level', hint: 'And the noor board' },
  { key: 'streak', bits: SHOW.streak, label: 'Streak', hint: 'And when you were last active' },
  { key: 'today', bits: SHOW.today, label: 'Today', hint: 'Done, started or not yet' },
  { key: 'minutes', bits: SHOW.minutes, label: 'Minutes', hint: 'Recited today' },
  { key: 'khatm', bits: SHOW.khatm, label: 'Reading', hint: 'Where your khatm is' },
];

/** What is seen whatever the switches say. */
export const ALWAYS_SHARED = 'Your name, handle and avatar.';
/** The one exception to the switches, said wherever someone joins a class. */
export const TEACHERS_SEE = 'A class’s teachers see your progress, weak sections and lighter days, whatever you choose here.';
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

/**
 * The confirmations of the social screens (ui/confirm), each a title of 1–4
 * words (a name counts as one), at most one line, a 1–3 word button.
 * `destructive` marks what deletes, removes, bans, ends or cannot be undone.
 */
export const ASK = {
  removeFriend: (name: string): Ask => ({ title: `Remove ${name}?`, message: 'You stop seeing each other’s progress, and any partnership ends.', confirm: 'Remove', destructive: true }),
  endPartner: (name: string): Ask => ({ title: `End partnership with ${name}?`, message: 'You stay friends. Your aims and encouragement are removed.', confirm: 'End', destructive: true }),
  block: (name: string): Ask => ({ title: `Block ${name}?`, message: 'They can’t find you, add you or see you. Any partnership ends.', confirm: 'Block', destructive: true }),
  leave: (kind: 'group' | 'class', role: Role): Ask => ({
    title: kind === 'class' ? 'Leave this class?' : 'Leave this group?',
    message:
      kind === 'class'
        ? role === 'owner'
          ? 'It passes to an assistant. With none, it is deleted.'
          : role === 'admin'
            ? 'You stop seeing its students.'
            : 'Your teachers stop seeing your progress.'
        : role === 'owner'
          ? 'It passes to the longest-standing admin or member.'
          : 'You can join again with the code.',
    confirm: 'Leave',
    destructive: true,
  }),
  role: (name: string, role: Role, kind: 'group' | 'class'): Ask => ({
    title: `Make ${name} ${roleWord(role, kind).toLowerCase()}?`,
    message: role === 'admin' ? (kind === 'class' ? 'They see every student.' : 'They can change settings and remove members.') : 'They stop helping run it.',
    confirm: `Make ${roleWord(role, kind).toLowerCase()}`,
  }),
  transfer: (name: string, kind: 'group' | 'class'): Ask => ({
    title: `Hand over to ${name}?`,
    message: kind === 'class' ? 'They lead the class. You stay as an assistant.' : 'They own the group. You stay as an admin.',
    confirm: 'Hand over',
    destructive: true,
  }),
  remove: (name: string, ban: boolean): Ask =>
    ban
      ? { title: `Remove and ban ${name}?`, message: 'They can’t join again.', confirm: 'Remove and ban', destructive: true }
      : { title: `Remove ${name}?`, message: 'They can join again with the code.', confirm: 'Remove', destructive: true },
  unban: (name: string): Ask => ({ title: `Unban ${name}?`, message: 'They can join again with the code.', confirm: 'Unban' }),
  deleteGroup: (kind: 'group' | 'class'): Ask => ({
    title: kind === 'class' ? 'Delete this class?' : 'Delete this group?',
    message: kind === 'class' ? 'Assignments and checks go with it.' : 'Everyone is removed. This can’t be undone.',
    confirm: 'Delete',
    destructive: true,
  }),
  deleteAssignment: (wholeClass: boolean): Ask => ({
    title: 'Delete this assignment?',
    message: wholeClass ? 'It goes for the whole class.' : 'It goes for this student.',
    confirm: 'Delete',
    destructive: true,
  }),
  deleteCheck: { title: 'Delete this check?', confirm: 'Delete', destructive: true } as Ask,
  deleteAnnouncement: { title: 'Delete this announcement?', message: 'No one sees it again.', confirm: 'Delete', destructive: true } as Ask,
  newCode: { title: 'Make a new code?', message: 'The old one stops working.', confirm: 'New code', destructive: true } as Ask,
  stopSharing: { title: 'Turn off sharing?', message: STOP_SHARING, confirm: 'Turn off', destructive: true } as Ask,
  handBack: (juz: number): Ask => ({ title: `Hand back Juz ${juz}?`, message: 'It is open for anyone again.', confirm: 'Hand back', destructive: true }),
  reopen: (juz: number, name: string | null): Ask => ({ title: `Reopen Juz ${juz}?`, message: `${name ?? 'Whoever has it'} no longer has it.`, confirm: 'Reopen', destructive: true }),
  shareOut: { title: 'Share out the juz?', message: 'The open juz, evenly among the members.', confirm: 'Share out' } as Ask,
  endKhatm: { title: 'End this khatm?', message: 'What was read is not counted.', confirm: 'End it', destructive: true } as Ask,
} as const;
