/**
 * Shared words for the social layer (friends, groups, classes). Mirrors
 * supabase/migrations/20261116120000_social.sql and
 * 20261116140000_private_progress.sql (the `kept` and `noor` bits), and
 * 20261116280000_class_pause.sql (a student's lighter days): change them together.
 */

/** What each audience may see, as bits (the database's friends_show / groups_show / classes_show). */
export const SHOW = {
  /** Per-juz kept sections and the passage map: where they are on the Quran tab and a juz's path. Needs `kept` as well. */
  map: 1,
  /** Streak, best streak, last active day, the days board. */
  streak: 2,
  /** Done / started / not yet today. */
  today: 4,
  minutes: 8,
  khatm: 16,
  /** Sections kept, juz complete, goal, the sections board. The map (bit 1) is shown only with this on too. */
  kept: 32,
  /** Noor, level, the noor board. */
  noor: 64,
} as const;
export type ShowKey = keyof typeof SHOW;
export const SHOW_ALL = 127;
/** "What I've memorized": the map and the totals go on and off together. */
export const SHOW_MEMORIZED = SHOW.map | SHOW.kept;

/** Defaults when sharing is first turned on: friends see everything, groups all but minutes, classmates what is memorized, noor and streak. */
export const DEFAULT_SHOW = { friends: 127, groups: 119, classes: 99 } as const;

export type Audience = 'friends' | 'groups' | 'classes';
export type Visibility = Record<Audience, number>;

export function shows(mask: number, key: ShowKey): boolean {
  return (mask & SHOW[key]) !== 0;
}

export function withShow(mask: number, key: ShowKey, on: boolean): number {
  return on ? mask | SHOW[key] : mask & ~SHOW[key] & SHOW_ALL;
}

/** Every one of `bits` is on. */
export function showsAll(mask: number, bits: number): boolean {
  return (mask & bits) === bits;
}

/** Several bits on or off together. */
export function withBits(mask: number, bits: number, on: boolean): number {
  return (on ? mask | bits : mask & ~bits) & SHOW_ALL;
}

/** What a group's board ranks by. Weeks are Monday to Sunday and months calendar months, the viewer's own (lib/social/board). */
export type Board = 'streak' | 'noor_week' | 'sections_month' | 'days_week';
export const BOARDS: readonly Board[] = ['streak', 'noor_week', 'sections_month', 'days_week'];

export type TodayStatus = 'done' | 'started' | 'none' | 'rest';
export type SharedGoal = 'all' | 'parts' | 'keep' | 'read';
export type GroupKind = 'group' | 'class';
/** In a class: owner = lead teacher, admin = teacher or assistant, member = student. */
export type Role = 'owner' | 'admin' | 'member';
export type Rating = 'solid' | 'shaky' | 'weak';
export type ReportReason = 'name' | 'photo' | 'harassment' | 'spam' | 'impersonation' | 'child_safety' | 'other';

/**
 * A student's lighter days (lib/pause) as their teachers are told: the first
 * day and the day after the last, `[from, until)`. Two days and nothing about
 * why; sent only by a student of a class, read only by that class's staff.
 */
export type SharedPause = { from: string; until: string };
/** The longest a pause runs (lib/pause PAUSE_MAX_DAYS, and the database's check). */
export const SHARED_PAUSE_MAX_DAYS = 21;

/** A passage's state in a shared map (2 bits). */
export const PassageShare = { none: 0, learning: 1, kept: 2, settled: 3 } as const;
export type PassageShareState = keyof typeof PassageShare;

/** A passage's coarse strength in the teacher detail (2 bits). */
export const PassageStrength = { none: 0, slipping: 1, shaky: 2, solid: 3 } as const;
export type PassageStrengthState = keyof typeof PassageStrength;

/** Caps and limits the database enforces, for the screens to say before trying. */
export const LIMITS = {
  friends: 200,
  pendingRequests: 50,
  requestsPerDay: 20,
  lookupsPerHour: 30,
  wrongCodesPerHour: 10,
  groupMembers: 50,
  publicGroupMembers: 200,
  announcementLength: 500,
  announcementsPerDay: 10,
  announcementsKept: 200,
  classMembers: 100,
  staff: 10,
  memberships: 30,
  groupsOwned: 10,
  classesOwned: 20,
  nameLength: 40,
  descriptionLength: 140,
  noteLength: 200,
  reportNoteLength: 500,
  groupCodeLength: 8,
  friendCodeLength: 10,
} as const;

/** The letters codes are made of: no 0/O or 1/I/L. */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
