/**
 * Reading what the server says about other people: each field checked, and
 * anything malformed dropped (a person's data is shown or not, never trusted
 * blindly). Then what the Quran tab and a juz's path need to draw a friend.
 * Pure.
 */
import { juzOfAyah, passageRange, TOTAL_JUZ, TOTAL_PASSAGES } from '@/data/quran';
import { clampAvatar } from '@/lib/account';
import { levelFor } from '@/lib/game';
import { dayKey, shiftDay } from '@/lib/strength';

import { JUZ_SECTIONS, unpackStates } from './summary';
import {
  type Board,
  BOARDS,
  type GroupKind,
  PassageShare,
  type PassageShareState,
  PassageStrength,
  type PassageStrengthState,
  type Role,
  type SharedGoal,
  type SharedPause,
  SHARED_PAUSE_MAX_DAYS,
  SHOW_ALL,
  type TodayStatus,
} from './types';

/** A person as drawn: name, handle and avatar. The app has no photos; a `photo` field the server still sends is ignored. */
export type Card = { id: string; displayName: string; handle: string; avatar: number };

/**
 * A summary as one audience may see it: hidden fields are absent (undefined),
 * not zero. With everything hidden only `day` and `show` are left.
 */
export type SharedSummary = {
  day: string;
  /** The owner's bits for this audience. */
  show: number;
  /** With the noor bit. */
  noor?: number;
  level?: number;
  /** With the kept bit: how much is memorized, and the goal. */
  sectionsKept?: number;
  juzComplete?: number;
  goal?: SharedGoal;
  goalJuz?: number[];
  /** With the streak bit. */
  lastActive: string | null;
  juzKept?: number[];
  /** 556 states, index 0 = passage 1. */
  passages?: Uint8Array;
  /** With the streak bit, and only while it is current: from a summary sent yesterday or today (`streakIsCurrent`). */
  streak?: number;
  bestStreak?: number;
  today?: TodayStatus;
  todayMinutes?: number;
  khatmPosition?: number;
  khatmCount?: number;
};

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const count = (v: unknown, max: number): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max ? v : undefined;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

function text(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const clean = v.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return [...clean].length <= max ? clean : null;
}

export function readCard(v: unknown): Card | null {
  if (!isObject(v) || !isId(v.id)) return null;
  const handle = text(v.handle, 20);
  if (!handle || !/^[a-z][a-z0-9_]{1,18}[a-z0-9]$/.test(handle)) return null;
  return { id: v.id, displayName: text(v.display_name, 40) ?? '', handle, avatar: clampAvatar(v.avatar) };
}

const GOALS: readonly SharedGoal[] = ['all', 'parts', 'keep', 'read'];
const TODAY: readonly TodayStatus[] = ['done', 'started', 'none', 'rest'];

function juzList(v: unknown): number[] | null {
  if (!Array.isArray(v) || v.length > 30) return null;
  const out = v.filter((j) => count(j, 30) !== undefined && j >= 1) as number[];
  return out.length === v.length ? out : null;
}

/**
 * A streak is current only from a summary sent yesterday or today by the viewer's date (owner, D2): an older summary's
 * streak is the last one uploaded, not today's, so it is left out (absent, never 0) and off the Streak board. A day
 * either side is allowed for time zones, as in `todayOf`. The server's board counts the same way
 * (supabase/migrations/20261203100000_current_streak.sql).
 */
export function streakIsCurrent(day: string, today: string): boolean {
  return day >= shiftDay(today, -1);
}

/** A summary as the viewer reads it on `today` (their local date): the streak only while it is current. */
export function readSummary(v: unknown, today: string): SharedSummary | null {
  if (!isObject(v) || !isDay(v.day)) return null;
  const show = count(v.show, SHOW_ALL);
  if (show === undefined) return null;
  // A field that is there must be right; one that is absent is hidden.
  const noor = v.noor === undefined ? undefined : count(v.noor, 100_000_000);
  const sectionsKept = v.sections_kept === undefined ? undefined : count(v.sections_kept, TOTAL_PASSAGES);
  const juzComplete = v.juz_complete === undefined ? undefined : count(v.juz_complete, TOTAL_JUZ);
  if ((v.noor !== undefined && noor === undefined) || (v.sections_kept !== undefined && sectionsKept === undefined) || (v.juz_complete !== undefined && juzComplete === undefined)) return null;
  const out: SharedSummary = { day: v.day, show, lastActive: isDay(v.last_active) ? v.last_active : null };
  if (noor !== undefined) {
    out.noor = noor;
    out.level = levelFor(noor).level;
  }
  // Totals come together or not at all.
  if (sectionsKept !== undefined && juzComplete !== undefined) {
    out.sectionsKept = sectionsKept;
    out.juzComplete = juzComplete;
    const goal = GOALS.find((g) => g === v.goal);
    if (goal) {
      out.goal = goal;
      out.goalJuz = (v.goal_juz === undefined ? [] : juzList(v.goal_juz)) ?? [];
    }
  }
  if (out.sectionsKept !== undefined && Array.isArray(v.juz_kept) && v.juz_kept.length === TOTAL_JUZ && v.juz_kept.every((n, j) => count(n, JUZ_SECTIONS[j]) !== undefined)) {
    out.juzKept = v.juz_kept as number[];
  }
  const states = out.sectionsKept !== undefined ? unpackStates(v.passages) : null;
  if (states) out.passages = states;
  const streak = count(v.streak, 20000);
  const best = count(v.best_streak, 20000);
  if (streak !== undefined && streakIsCurrent(v.day, today)) out.streak = streak;
  if (best !== undefined) out.bestStreak = best;
  const status = TODAY.find((t) => t === v.today);
  if (status) out.today = status;
  const minutes = count(v.today_minutes, 960);
  if (minutes !== undefined) out.todayMinutes = minutes;
  const position = count(v.khatm_position, 6236);
  if (position) out.khatmPosition = position;
  const khatms = count(v.khatm_count, 10000);
  if (khatms !== undefined) out.khatmCount = khatms;
  return out;
}

/**
 * Today's status as the viewer should read it: a summary from an older day says
 * nothing about today. A day either side is allowed for time zones.
 */
export function todayOf(summary: SharedSummary, now: number): TodayStatus | undefined {
  if (summary.today === undefined) return undefined;
  const here = dayKey(now);
  return summary.day >= shiftDay(here, -1) ? summary.today : 'none';
}

// ---------------------------------------------------------------- drawing a friend

const KEY_OF: Record<number, PassageShareState> = {
  [PassageShare.none]: 'none',
  [PassageShare.learning]: 'learning',
  [PassageShare.kept]: 'kept',
  [PassageShare.settled]: 'settled',
};

/** A passage of a friend's map (1 to 556), or null when they do not show their map. */
export function passageStateOf(summary: SharedSummary, passage: number): PassageShareState | null {
  if (!summary.passages || passage < 1 || passage > TOTAL_PASSAGES) return null;
  return KEY_OF[summary.passages[passage - 1]];
}

export type JuzPosition = { juz: number; kept: number; total: number; learning: number; complete: boolean };

/** Each juz as the Quran tab draws a friend there: kept of total sections (passages counted in the juz they begin in), and how many are being learnt. */
export function juzPositions(summary: SharedSummary): JuzPosition[] | null {
  if (!summary.juzKept) return null;
  const learning = new Array<number>(TOTAL_JUZ).fill(0);
  if (summary.passages) {
    for (let p = 1; p <= TOTAL_PASSAGES; p++) {
      if (summary.passages[p - 1] === PassageShare.learning) learning[juzOfAyah(passageRange(p).start) - 1]++;
    }
  }
  return summary.juzKept.map((kept, j) => ({
    juz: j + 1,
    kept,
    total: JUZ_SECTIONS[j],
    learning: learning[j],
    complete: kept === JUZ_SECTIONS[j],
  }));
}

/**
 * Where a friend is now, to place them on the path: the passage they are
 * learning (the lowest-numbered one begun, which is where a juz's path puts
 * "up next"), else null. The juz is `juzOfAyah(passageRange(p).start)`.
 */
export function currentPassage(summary: SharedSummary): number | null {
  if (!summary.passages) return null;
  for (let p = 1; p <= TOTAL_PASSAGES; p++) if (summary.passages[p - 1] === PassageShare.learning) return p;
  return null;
}

/** The juz a friend is working in: where they are learning, else their least complete begun juz. Null when hidden or nothing begun. */
export function currentJuz(summary: SharedSummary): number | null {
  const passage = currentPassage(summary);
  if (passage) return juzOfAyah(passageRange(passage).start);
  const positions = juzPositions(summary);
  const begun = positions?.filter((p) => p.kept > 0 && !p.complete);
  if (!begun?.length) return null;
  return begun.reduce((a, b) => (b.kept / b.total < a.kept / a.total ? b : a)).juz;
}

// ---------------------------------------------------------------- views

export type FriendEntry = { profile: Card; since: string | null; summary: SharedSummary | null; metric: number | null };
export type RequestEntry = { profile: Card; day: string | null };
export type FriendsView = {
  sharing: boolean;
  board: Board;
  /** The caller's own figure on the board. */
  me: number | null;
  friends: FriendEntry[];
  incoming: RequestEntry[];
  outgoing: RequestEntry[];
  blocked: Card[];
};

const metricOf = (v: unknown) => count(v, 100_000_000) ?? null;

/**
 * A board figure as the viewer reads it: on the Streak board a streak that is not current counts as none, so the
 * person is left off the board (hub `standingOf` lists no zeros), not counted as keeping it private. A server before
 * 20261203100000_current_streak.sql still sends the last uploaded streak.
 */
function boardMetric(board: Board, summary: SharedSummary | null, metric: number | null, today: string): number | null {
  if (board !== 'streak' || metric === null || !summary) return metric;
  return streakIsCurrent(summary.day, today) ? metric : 0;
}

function list<T>(v: unknown, read: (item: unknown) => T | null): T[] {
  if (!Array.isArray(v)) return [];
  const out: T[] = [];
  for (const item of v) {
    const read1 = read(item);
    if (read1) out.push(read1);
  }
  return out;
}

/** The friends view as the viewer reads it on `today`, their local date. */
export function readFriendsView(v: unknown, today: string): FriendsView | null {
  if (!isObject(v)) return null;
  const board = BOARDS.find((b) => b === v.board) ?? 'noor_week';
  return {
    sharing: v.sharing === true,
    board,
    me: metricOf(v.me),
    friends: list(v.friends, (item) => {
      if (!isObject(item)) return null;
      const profile = readCard(item.profile);
      if (!profile) return null;
      const summary = readSummary(item.summary, today);
      return { profile, since: isDay(item.since) ? item.since : null, summary, metric: boardMetric(board, summary, metricOf(item.metric), today) };
    }),
    incoming: list(v.incoming, (item) => readRequest(item)),
    outgoing: list(v.outgoing, (item) => readRequest(item)),
    blocked: list(v.blocked, readCard),
  };
}

export function readRequest(item: unknown): RequestEntry | null {
  if (!isObject(item)) return null;
  const profile = readCard(item.profile);
  return profile ? { profile, day: isDay(item.day) ? item.day : null } : null;
}

export type GroupBrief = { id: string; kind: GroupKind; name: string; emblem: number; colour: number; role: Role; members: number };

const ROLES: readonly Role[] = ['owner', 'admin', 'member'];
const KINDS: readonly GroupKind[] = ['group', 'class'];

export function readGroups(v: unknown): GroupBrief[] {
  return list(v, (item) => {
    if (!isObject(item) || !isId(item.id)) return null;
    const kind = KINDS.find((k) => k === item.kind);
    const role = ROLES.find((r) => r === item.role);
    const name = text(item.name, 40);
    if (!kind || !role || !name) return null;
    return { id: item.id, kind, name, emblem: count(item.emblem, 63) ?? 0, colour: count(item.colour, 7) ?? 0, role, members: count(item.members, 1000) ?? 0 };
  });
}

/** What a teacher sees of one of their students, beyond the summary. */
export type TeacherDetail = {
  /** 556 coarse strengths (index 0 = passage 1), or null before the student's app has sent them. */
  strength: Uint8Array | null;
  days7: number;
  days30: number;
  minutes7: number;
  assigned: number;
  done: number;
  lastCheck: string | null;
  /** Their lighter days, current or just ended (lib/pause), or null: also null from a server that does not send them. */
  pause: SharedPause | null;
};

export type MemberEntry = {
  profile: Card;
  role: Role;
  joinedDay: string | null;
  summary: SharedSummary | null;
  metric: number | null;
  teacher?: TeacherDetail;
};

export type GoalProgress =
  | { kind: 'juz'; needed: number; counted: number; done: number; kept: number }
  | { kind: 'sections'; needed: number; kept: number };

export type GroupInfo = {
  id: string;
  kind: GroupKind;
  name: string;
  emblem: number;
  colour: number;
  description: string | null;
  board: Board;
  peersVisible: boolean;
  joiningOpen: boolean;
  goalJuz: number[] | null;
  goalSections: number | null;
  goalFrom: string | null;
  goalDate: string | null;
  createdDay: string | null;
};

export type GroupView = { group: GroupInfo; role: Role; sharing: boolean; members: MemberEntry[]; goal: GoalProgress | null };

function readTeacher(v: unknown): TeacherDetail | undefined {
  if (!isObject(v)) return undefined;
  return {
    strength: unpackStates(v.strength),
    days7: count(v.days_7, 7) ?? 0,
    days30: count(v.days_30, 30) ?? 0,
    minutes7: count(v.minutes_7, 7 * 960) ?? 0,
    assigned: count(v.assigned, 100000) ?? 0,
    done: count(v.done, 100000) ?? 0,
    lastCheck: isDay(v.last_check) ? v.last_check : null,
    pause: readSharedPause(v.pause_from, v.pause_until),
  };
}

/** Two real days in order, no more than the longest pause apart: anything else is no pause. */
export function readSharedPause(from: unknown, until: unknown): SharedPause | null {
  if (!isDay(from) || !isDay(until)) return null;
  const a = Date.parse(`${from}T12:00:00Z`);
  const b = Date.parse(`${until}T12:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const days = Math.round((b - a) / 86_400_000);
  return days >= 1 && days <= SHARED_PAUSE_MAX_DAYS ? { from, until } : null;
}

function readGoal(v: unknown): GoalProgress | null {
  if (!isObject(v)) return null;
  const needed = count(v.needed, 100_000_000);
  const kept = count(v.kept, 100_000_000);
  if (needed === undefined || kept === undefined) return null;
  if (v.kind === 'juz') return { kind: 'juz', needed, kept, counted: count(v.counted, 1000) ?? 0, done: count(v.done, 1000) ?? 0 };
  if (v.kind === 'sections') return { kind: 'sections', needed, kept };
  return null;
}

/** A group as the viewer reads it on `today`, their local date. */
export function readGroupView(v: unknown, today: string): GroupView | null {
  if (!isObject(v) || !isObject(v.group)) return null;
  const g = v.group;
  const kind = KINDS.find((k) => k === g.kind);
  const role = ROLES.find((r) => r === v.role);
  const name = text(g.name, 40);
  if (!isId(g.id) || !kind || !role || !name) return null;
  const group: GroupInfo = {
    id: g.id,
    kind,
    name,
    emblem: count(g.emblem, 63) ?? 0,
    colour: count(g.colour, 7) ?? 0,
    description: text(g.description, 140) || null,
    board: BOARDS.find((b) => b === g.board) ?? 'noor_week',
    peersVisible: g.peers_visible === true,
    joiningOpen: g.joining_open !== false,
    goalJuz: g.goal_juz == null ? null : juzList(g.goal_juz),
    goalSections: count(g.goal_sections, 100000) ?? null,
    goalFrom: isDay(g.goal_from) ? g.goal_from : null,
    goalDate: isDay(g.goal_date) ? g.goal_date : null,
    createdDay: isDay(g.created_day) ? g.created_day : null,
  };
  const members = list(v.members, (item): MemberEntry | null => {
    if (!isObject(item)) return null;
    const profile = readCard(item.profile);
    const memberRole = ROLES.find((r) => r === item.role);
    if (!profile || !memberRole) return null;
    const summary = readSummary(item.summary, today);
    const entry: MemberEntry = {
      profile,
      role: memberRole,
      joinedDay: isDay(item.joined_day) ? item.joined_day : null,
      summary,
      metric: boardMetric(group.board, summary, metricOf(item.metric), today),
    };
    const teacher = readTeacher(item.teacher);
    if (teacher) entry.teacher = teacher;
    return entry;
  });
  return { group, role, sharing: v.sharing === true, members, goal: readGoal(v.goal) };
}

/** Ranks a board: highest first, hidden figures last; ties share a rank. */
export function ranked<T extends { metric: number | null }>(entries: T[]): (T & { rank: number | null })[] {
  const sorted = [...entries].sort((a, b) => (b.metric ?? -1) - (a.metric ?? -1));
  let rank = 0;
  let last: number | null = null;
  return sorted.map((entry, i) => {
    if (entry.metric === null) return { ...entry, rank: null };
    if (entry.metric !== last) {
      rank = i + 1;
      last = entry.metric;
    }
    return { ...entry, rank };
  });
}

const STRENGTH_KEY: Record<number, PassageStrengthState> = {
  [PassageStrength.none]: 'none',
  [PassageStrength.slipping]: 'slipping',
  [PassageStrength.shaky]: 'shaky',
  [PassageStrength.solid]: 'solid',
};

/** A student's coarse strength for one passage (teachers only). */
export function strengthOf(detail: TeacherDetail, passage: number): PassageStrengthState | null {
  if (!detail.strength || passage < 1 || passage > TOTAL_PASSAGES) return null;
  return STRENGTH_KEY[detail.strength[passage - 1]];
}

/** A student's slipping passages, for a teacher's list (name them with labelOf). */
export function slippingPassages(detail: TeacherDetail): number[] {
  if (!detail.strength) return [];
  const out: number[] = [];
  for (let p = 1; p <= TOTAL_PASSAGES; p++) if (detail.strength[p - 1] === PassageStrength.slipping) out.push(p);
  return out;
}

// ---------------------------------------------------------------- group khatm

/** One juz of a group's khatm that someone has taken: read or not, by whom when the viewer may know. */
export type KhatmJuz = { juz: number; done: boolean; mine: boolean; who: Card | null };

export type OpenKhatm = { id: string; title: string | null; finishBy: string | null; startedDay: string | null; juz: KhatmJuz[] };

export type GroupKhatmView = {
  /** Khatms the group has completed. */
  count: number;
  /** The viewer may start, share out, reassign and end. */
  staff: boolean;
  open: OpenKhatm | null;
  /** The last one completed, for the moment each member sees once; `mine` is how many juz the viewer read in it. */
  last: { id: string; title: string | null; completedDay: string | null; mine: number } | null;
};

export function readGroupKhatm(v: unknown): GroupKhatmView | null {
  if (!isObject(v)) return null;
  let open: OpenKhatm | null = null;
  if (isObject(v.open) && isId(v.open.id)) {
    const seen = new Set<number>();
    const juz = list(v.open.juz, (item): KhatmJuz | null => {
      if (!isObject(item)) return null;
      const n = count(item.juz, TOTAL_JUZ);
      // A juz out of range, or listed twice, is dropped: one holder a juz.
      if (!n || seen.has(n)) return null;
      seen.add(n);
      return { juz: n, done: item.done === true, mine: item.mine === true, who: readCard(item.who) };
    });
    open = {
      id: v.open.id,
      title: text(v.open.title, 40) || null,
      finishBy: isDay(v.open.finish_by) ? v.open.finish_by : null,
      startedDay: isDay(v.open.started_day) ? v.open.started_day : null,
      juz,
    };
  }
  const last =
    isObject(v.last) && isId(v.last.id)
      ? { id: v.last.id, title: text(v.last.title, 40) || null, completedDay: isDay(v.last.completed_day) ? v.last.completed_day : null, mine: count(v.last.mine, TOTAL_JUZ) ?? 0 }
      : null;
  return { count: count(v.count, 100000) ?? 0, staff: v.staff === true, open, last };
}

/** A list of cards (a group's banned members, for its staff). */
export function readCards(v: unknown): Card[] {
  return list(v, readCard);
}

// ---------------------------------------------------------------- public groups

/** A public group as the directory lists it: never its members. */
export type PublicGroup = {
  id: string;
  name: string;
  emblem: number;
  colour: number;
  description: string | null;
  board: Board;
  members: number;
  /** Joining is open and there is room. */
  joinable: boolean;
  full: boolean;
  /** The viewer is already in it. */
  member: boolean;
};

export type Directory = { groups: PublicGroup[]; more: boolean };

export function readDirectory(v: unknown): Directory | null {
  if (!isObject(v)) return null;
  const groups = list(v.groups, (item): PublicGroup | null => {
    if (!isObject(item) || !isId(item.id)) return null;
    const name = text(item.name, 40);
    if (!name) return null;
    const full = item.full === true;
    return {
      id: item.id,
      name,
      emblem: count(item.emblem, 63) ?? 0,
      colour: count(item.colour, 7) ?? 0,
      description: text(item.description, 140) || null,
      board: BOARDS.find((b) => b === item.board) ?? 'noor_week',
      members: count(item.members, 1000) ?? 0,
      joinable: item.open !== false && !full,
      full,
      member: item.member === true,
    };
  });
  return { groups, more: v.more === true };
}

// ---------------------------------------------------------------- announcements

/** One announcement: posted by a group's owner or admin (a class's teacher), read by its members. */
export type Announcement = {
  id: string;
  /** Its place in the group's order: the cursor for older pages. */
  seq: number;
  body: string;
  /** When it was posted, as a time. */
  at: number;
  /** Who posted it; null when their account is gone. */
  author: Card | null;
  mine: boolean;
  canDelete: boolean;
};

export function readAnnouncement(item: unknown): Announcement | null {
  if (!isObject(item) || !isId(item.id)) return null;
  const seq = count(item.seq, Number.MAX_SAFE_INTEGER);
  const body = typeof item.body === 'string' ? item.body.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : '';
  const at = typeof item.at === 'string' ? Date.parse(item.at) : NaN;
  if (!seq || !body || [...body].length > 500 || !Number.isFinite(at)) return null;
  return { id: item.id, seq, body, at, author: readCard(item.author), mine: item.mine === true, canDelete: item.can_delete === true };
}

export type AnnouncementsPage = { items: Announcement[]; more: boolean; canPost: boolean; unread: number };

export function readAnnouncements(v: unknown): AnnouncementsPage | null {
  if (!isObject(v)) return null;
  return { items: list(v.items, readAnnouncement), more: v.more === true, canPost: v.can_post === true, unread: count(v.unread, 1000) ?? 0 };
}

/** What a group's page needs beside its view: public or private, may the viewer post, what is unread, the latest two. */
export type GroupExtras = { public: boolean; canPost: boolean; unread: number; latest: Announcement[] };

export function readGroupExtras(v: unknown): GroupExtras | null {
  if (!isObject(v)) return null;
  return { public: v.public === true, canPost: v.can_post === true, unread: count(v.unread, 1000) ?? 0, latest: list(v.latest, readAnnouncement).slice(0, 2) };
}

/** For the hub, per group: public or private, and how many announcements are unread. */
export type GroupExtraBrief = { id: string; public: boolean; unread: number };

export function readGroupExtraBriefs(v: unknown): GroupExtraBrief[] {
  return list(v, (item) => (isObject(item) && isId(item.id) ? { id: item.id, public: item.public === true, unread: count(item.unread, 1000) ?? 0 } : null));
}
