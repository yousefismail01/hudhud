/**
 * Every social operation as a typed call on a Supabase client. Each resolves a
 * `Result` and never throws; what the database answers (a status word such as
 * 'sent', 'limited', 'not_found') is the value. Other people's data comes back
 * through the decoders in ./decode, never as raw rows.
 *
 * The client is passed in (the app's is `supabase` from lib/supabase), so this
 * file has no React and no device code, and tests give it a fake.
 */
import { authFailure, MESSAGES } from '@/lib/account';
import { dayKey } from '@/lib/strength';

import {
  type Assignment,
  ASSIGNMENT_COLUMNS,
  type AssignmentDone,
  type Check,
  CHECK_COLUMNS,
  DONE_COLUMNS,
  readAssignments,
  readChecks,
  readDone,
} from './assignments';
import {
  type AnnouncementsPage,
  type Card,
  type Directory,
  type FriendsView,
  type GroupExtraBrief,
  type GroupExtras,
  type GroupBrief,
  type GroupKhatmView,
  type GroupView,
  readCard,
  readAnnouncements,
  readCards,
  readDirectory,
  readGroupExtraBriefs,
  readGroupExtras,
  readFriendsView,
  readGroupKhatm,
  readGroups,
  readGroupView,
} from './decode';
import { FILTER_CODES, PROBLEM_WORD } from './filter';
import { type Feed, type Reaction, readFeed } from './activity';
import { type Cheer, type PartnersView, readPartnersView } from './partners';
import type { uploadOf } from './ledger';
import { type ClassWeek, readClassWeek } from './report';
import { activityArgs, type Activity, pauseArgs, type Summary, summaryArgs } from './summary';
import { type Board, DEFAULT_SHOW, type GroupKind, type Rating, type ReportReason, type SharedPause, SHOW_ALL, type Visibility } from './types';

/** The parts of a Supabase client used here. */
export type SocialClient = {
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
  from: (table: string) => {
    select: (columns: string) => PromiseLike<{ data: unknown; error: unknown }> & {
      eq: (column: string, value: unknown) => PromiseLike<{ data: unknown; error: unknown }>;
    };
  };
};

export type Failure = { ok: false; offline: boolean; message: string };
export type Result<T> = { ok: true; value: T } | Failure;

const ok = <T>(value: T): Result<T> => ({ ok: true, value });

export function failure(error: unknown): Failure {
  // The server's language filter refused the text (a trigger on the table, whatever function wrote it).
  const code = error && typeof error === 'object' ? (error as { code?: unknown }).code : null;
  if (typeof code === 'string' && FILTER_CODES[code]) return { ok: false, offline: false, message: PROBLEM_WORD[FILTER_CODES[code]] };
  const result = authFailure(error);
  const message = result.status === 'error' ? result.message : MESSAGES.generic;
  return { ok: false, offline: message === MESSAGES.offline, message };
}

async function call<T>(client: SocialClient, fn: string, args: Record<string, unknown> | undefined, read: (data: unknown) => T | null): Promise<Result<T>> {
  try {
    const { data, error } = await client.rpc(fn, args);
    if (error) return failure(error);
    const value = read(data);
    return value === null ? { ok: false, offline: false, message: MESSAGES.generic } : ok(value);
  } catch (error) {
    return failure(error);
  }
}

async function select<T>(client: SocialClient, table: string, columns: string, read: (rows: unknown) => T, filter?: [string, unknown]): Promise<Result<T>> {
  try {
    const query = client.from(table).select(columns);
    const { data, error } = await (filter ? query.eq(filter[0], filter[1]) : query);
    if (error) return failure(error);
    return ok(read(data));
  } catch (error) {
    return failure(error);
  }
}

const word =
  <W extends string>(...words: W[]) =>
  (data: unknown): W | null =>
    typeof data === 'string' && (words as string[]).includes(data) ? (data as W) : null;

type Json = Record<string, unknown>;
const objectOf = (data: unknown): Json | null => (data && typeof data === 'object' && !Array.isArray(data) ? (data as Json) : null);

// ---------------------------------------------------------------- sharing

export type Sharing = { on: boolean; show: Visibility; since: string | null };

/** The caller's sharing: off when they have no row. */
export function getSharing(client: SocialClient): Promise<Result<Sharing>> {
  return select(client, 'share_settings', 'friends_show, groups_show, classes_show, since', (rows) => {
    const row = Array.isArray(rows) ? objectOf(rows[0]) : null;
    if (!row) return { on: false, show: { ...DEFAULT_SHOW }, since: null };
    return {
      on: true,
      show: { friends: Number(row.friends_show) & SHOW_ALL, groups: Number(row.groups_show) & SHOW_ALL, classes: Number(row.classes_show) & SHOW_ALL },
      since: typeof row.since === 'string' ? row.since : null,
    };
  });
}

/** Turns sharing on, or changes what an audience sees (omitted audiences keep theirs). */
export function setSharing(client: SocialClient, show: Partial<Visibility> = {}): Promise<Result<true>> {
  return call(client, 'set_sharing', { friends_show: show.friends ?? null, groups_show: show.groups ?? null, classes_show: show.classes ?? null }, (d) =>
    d ? true : null,
  );
}

/** Turns sharing off: the summary, teacher detail and activity are deleted on the server. */
export function stopSharing(client: SocialClient): Promise<Result<true>> {
  return call(client, 'stop_sharing', undefined, () => true);
}

export type PutStatus = 'ok' | 'sharing_off' | 'bad_day' | 'bad';

export function putSummary(client: SocialClient, summary: Summary): Promise<Result<PutStatus>> {
  return call(client, 'put_summary', summaryArgs(summary), word('ok', 'sharing_off', 'bad_day', 'bad'));
}

/** The old upload of one day (highest value wins): only for a server from before put_activity. */
export function recordActivity(client: SocialClient, activity: Activity): Promise<Result<PutStatus>> {
  return call(client, 'record_activity', activityArgs(activity), word('ok', 'sharing_off', 'bad_day', 'bad'));
}

/** What put_activity says of one day: kept, an older revision of this phone, a rise outside the recent days, malformed. */
export type DayStatus = 'ok' | 'stale' | 'bad_day' | 'bad';
/** What put_activity answers: each day's word, or the call refused; `unsupported` is a server from before it. */
export type ActivityAnswer = { status: 'ok'; days: Record<string, DayStatus> } | { status: 'sharing_off' | 'bad' | 'unsupported' };
const dayWord = word<DayStatus>('ok', 'stale', 'bad_day', 'bad');

/**
 * This phone's figures for some days (lib/social/ledger `uploadOf`), each counted on the server only while this
 * phone's data for it is the most recently changed (supabase/migrations/20261202100000_activity_devices.sql).
 */
export async function putActivity(client: SocialClient, device: string, days: ReturnType<typeof uploadOf>[]): Promise<Result<ActivityAnswer>> {
  try {
    const { data, error } = await client.rpc('put_activity', { p_device: device, p_days: days });
    if (error) return noSuchFunction(error) ? ok<ActivityAnswer>({ status: 'unsupported' }) : failure(error);
    const d = objectOf(data);
    if (d && (d.status === 'sharing_off' || d.status === 'bad')) return ok<ActivityAnswer>({ status: d.status });
    const words = d && d.status === 'ok' ? objectOf(d.days) : null;
    if (!words) return { ok: false, offline: false, message: MESSAGES.generic };
    const out: Record<string, DayStatus> = {};
    for (const [day, w] of Object.entries(words)) {
      const status = dayWord(w);
      if (status) out[day] = status;
    }
    return ok<ActivityAnswer>({ status: 'ok', days: out });
  } catch (error) {
    return failure(error);
  }
}

/** What put_pause answers; `none` is "not a student, nothing kept", `unsupported` a server from before the function. */
export type PauseStatus = 'ok' | 'none' | 'sharing_off' | 'bad' | 'unsupported';

/** PostgREST's "no such function" (PGRST202; 42883 from Postgres itself): the server has not had the migration yet. */
function noSuchFunction(error: unknown): boolean {
  const code = error && typeof error === 'object' ? (error as { code?: unknown }).code : null;
  return code === 'PGRST202' || code === '42883';
}

/**
 * A student's lighter days, for their teachers (null clears them). The owner
 * applies migrations by hand, so the app may be ahead of the server: a server
 * without put_pause answers `unsupported`, which is not a failure, and the
 * summary's own upload never depends on this call.
 */
export async function putPause(client: SocialClient, pause: SharedPause | null): Promise<Result<PauseStatus>> {
  try {
    const { data, error } = await client.rpc('put_pause', pauseArgs(pause));
    if (error) return noSuchFunction(error) ? ok<PauseStatus>('unsupported') : failure(error);
    const value = word('ok', 'none', 'sharing_off', 'bad')(data);
    return value === null ? { ok: false, offline: false, message: MESSAGES.generic } : ok<PauseStatus>(value);
  } catch (error) {
    return failure(error);
  }
}

// ---------------------------------------------------------------- friends

export type Relation = 'friend' | 'sent' | 'received' | 'none';
export type FindResult = { status: 'ok'; profile: Card; relation: Relation } | { status: 'none' | 'me' | 'limited' };

export function findProfile(client: SocialClient, handle: string): Promise<Result<FindResult>> {
  return call(client, 'find_profile', { p_handle: handle.trim().toLowerCase().replace(/^@/, '') }, (data) => {
    const d = objectOf(data);
    if (!d) return null;
    if (d.status === 'none' || d.status === 'me' || d.status === 'limited') return { status: d.status };
    const profile = readCard(d.profile);
    const relation = word('friend', 'sent', 'received', 'none')(d.relation);
    return d.status === 'ok' && profile && relation ? { status: 'ok', profile, relation } : null;
  });
}

export type RequestStatus = 'sent' | 'accepted' | 'pending' | 'friends' | 'full' | 'limited' | 'sharing_off' | 'unavailable';
const requestWord = word<RequestStatus>('sent', 'accepted', 'pending', 'friends', 'full', 'limited', 'sharing_off', 'unavailable');

export function sendFriendRequest(client: SocialClient, to: string): Promise<Result<RequestStatus>> {
  return call(client, 'send_friend_request', { p_to: to }, requestWord);
}

export function respondFriendRequest(client: SocialClient, from: string, accept: boolean) {
  return call(client, 'respond_friend_request', { p_from: from, p_accept: accept }, word('accepted', 'declined', 'none', 'full', 'sharing_off'));
}

export function cancelFriendRequest(client: SocialClient, to: string) {
  return call(client, 'cancel_friend_request', { p_to: to }, word('ok'));
}

export function removeFriend(client: SocialClient, who: string) {
  return call(client, 'remove_friend', { p_who: who }, word('ok'));
}

export function blockUser(client: SocialClient, who: string) {
  return call(client, 'block_user', { p_who: who }, word('ok', 'unavailable', 'limited'));
}

export function unblockUser(client: SocialClient, who: string) {
  return call(client, 'unblock_user', { p_who: who }, word('ok'));
}

/** The caller's add-me code (made the first time); `rotate` replaces it, so old links stop working. */
export function myFriendCode(client: SocialClient, rotate = false): Promise<Result<string>> {
  return call(client, 'my_friend_code', { p_rotate: rotate }, (d) => (typeof d === 'string' && /^[A-Z2-9]{10}$/.test(d) ? d : null));
}

export type RedeemResult = { status: RequestStatus | 'not_found' | 'me'; profile: Card | null };

export function redeemFriendCode(client: SocialClient, code: string): Promise<Result<RedeemResult>> {
  return call(client, 'redeem_friend_code', { p_code: code }, (data) => {
    const d = objectOf(data);
    const status = d && (d.status === 'not_found' || d.status === 'me' ? d.status : requestWord(d.status));
    return status ? { status, profile: readCard(d!.profile) } : null;
  });
}

/**
 * Friends and a board. With `today` (the phone's local date) the board counts the viewer's own Monday-to-Sunday
 * week and calendar month (friends_view_on); without it, or from a server before that, the server's date.
 */
export async function friendsView(client: SocialClient, board: Board = 'noor_week', today?: string): Promise<Result<FriendsView>> {
  // A friend's streak is read against the viewer's date either way (decode `streakIsCurrent`).
  const read = (d: unknown) => readFriendsView(d, today ?? dayKey(Date.now()));
  if (today) {
    const result = await viewOn(client, 'friends_view_on', { p_board: board, p_today: today }, read);
    if (result !== null) return result;
  }
  return call(client, 'friends_view', { p_board: board }, read);
}

/** A view over the viewer's own periods; null when the server has not had the migration (the caller asks the old one). */
async function viewOn<T>(client: SocialClient, fn: string, args: Record<string, unknown>, read: (data: unknown) => T | null): Promise<Result<T> | null> {
  try {
    const { data, error } = await client.rpc(fn, args);
    if (error) return noSuchFunction(error) ? null : failure(error);
    const value = read(data);
    return value === null ? { ok: false, offline: false, message: MESSAGES.generic } : ok(value);
  } catch (error) {
    return failure(error);
  }
}

// ---------------------------------------------------------------- partners

/**
 * Accountability partners (lib/social/partners). The owner applies migrations by hand, so the app may reach a server
 * without them: `partnersView` answers null then (the section stays hidden), which is not a failure.
 */
export async function partnersView(client: SocialClient, today: string): Promise<Result<PartnersView | null>> {
  try {
    const { data, error } = await client.rpc('partners_view', { p_today: today });
    if (error) return noSuchFunction(error) ? ok<PartnersView | null>(null) : failure(error);
    const value = readPartnersView(data, today);
    return value === null ? { ok: false, offline: false, message: MESSAGES.generic } : ok<PartnersView | null>(value);
  } catch (error) {
    return failure(error);
  }
}

export type PartnerInviteStatus = 'sent' | 'accepted' | 'pending' | 'partners' | 'full' | 'limited' | 'unavailable' | 'sharing_off' | 'unsupported';
const partnerInviteWord = word<PartnerInviteStatus>('sent', 'accepted', 'pending', 'partners', 'full', 'limited', 'unavailable', 'sharing_off');

/** A friend's profile offers this wherever it is opened, so a server from before the partners migration answers `unsupported` (said plainly), not a failure. */
export async function invitePartner(client: SocialClient, to: string): Promise<Result<PartnerInviteStatus>> {
  try {
    const { data, error } = await client.rpc('invite_partner', { p_to: to });
    if (error) return noSuchFunction(error) ? ok<PartnerInviteStatus>('unsupported') : failure(error);
    const value = partnerInviteWord(data);
    return value === null ? { ok: false, offline: false, message: MESSAGES.generic } : ok(value);
  } catch (error) {
    return failure(error);
  }
}

export function respondPartnerInvite(client: SocialClient, from: string, accept: boolean) {
  return call(client, 'respond_partner_invite', { p_from: from, p_accept: accept }, word('accepted', 'declined', 'none', 'full', 'sharing_off'));
}

export function cancelPartnerInvite(client: SocialClient, to: string) {
  return call(client, 'cancel_partner_invite', { p_to: to }, word('ok'));
}

export function endPartnership(client: SocialClient, who: string) {
  return call(client, 'end_partnership', { p_who: who }, word('ok'));
}

export function setPartnerAim(client: SocialClient, who: string, days: number) {
  return call(client, 'set_partner_aim', { p_who: who, p_days: days }, word('ok', 'bad', 'none'));
}

export function cheerPartner(client: SocialClient, to: string, kind: Cheer, day: string) {
  return call(client, 'cheer_partner', { p_to: to, p_kind: kind, p_day: day }, word('ok', 'already', 'bad', 'none'));
}

// ---------------------------------------------------------------- the activity feed

/** Milestones of the caller and their friends (lib/social/activity); null from a server without the migration. */
export async function activityFeed(client: SocialClient): Promise<Result<Feed | null>> {
  try {
    const { data, error } = await client.rpc('activity_feed');
    if (error) return noSuchFunction(error) ? ok<Feed | null>(null) : failure(error);
    const value = readFeed(data);
    return value === null ? { ok: false, offline: false, message: MESSAGES.generic } : ok<Feed | null>(value);
  } catch (error) {
    return failure(error);
  }
}

/** React to a friend's milestone, or take the reaction back (null). */
export function reactMilestone(client: SocialClient, id: number, kind: Reaction | null) {
  return call(client, 'react_milestone', { p_id: id, p_kind: kind }, word('ok', 'none', 'bad', 'limited', 'sharing_off'));
}

/** Whether friends see the caller's milestones. */
export function setFeed(client: SocialClient, on: boolean) {
  return call(client, 'set_feed', { p_on: on }, word('ok', 'bad', 'sharing_off'));
}

// ---------------------------------------------------------------- groups and classes

export type CreateResult = { status: 'ok'; id: string; code: string } | { status: 'bad' | 'sharing_off' | 'limited' };

export function createGroup(
  client: SocialClient,
  group: { kind: GroupKind; name: string; emblem?: number; colour?: number; description?: string | null; public?: boolean },
): Promise<Result<CreateResult>> {
  return call(
    client,
    'create_group',
    { p_kind: group.kind, p_name: group.name, p_emblem: group.emblem ?? 0, p_colour: group.colour ?? 0, p_description: group.description ?? null, p_public: group.kind === 'group' && group.public === true },
    (data) => {
      const d = objectOf(data);
      if (!d) return null;
      if (d.status === 'ok' && typeof d.id === 'string' && typeof d.code === 'string') return { status: 'ok', id: d.id, code: d.code };
      return d.status === 'bad' || d.status === 'sharing_off' || d.status === 'limited' ? { status: d.status } : null;
    },
  );
}

export type JoinResult =
  | { status: 'joined'; id: string; kind: GroupKind; name: string }
  | { status: 'member'; id: string }
  | { status: 'not_found' | 'limited' | 'closed' | 'full' | 'sharing_off' };

export function joinGroup(client: SocialClient, code: string): Promise<Result<JoinResult>> {
  return call(client, 'join_group', { p_code: code }, (data) => {
    const d = objectOf(data);
    if (!d) return null;
    if (d.status === 'joined' && typeof d.id === 'string' && (d.kind === 'group' || d.kind === 'class') && typeof d.name === 'string')
      return { status: 'joined', id: d.id, kind: d.kind, name: d.name };
    if (d.status === 'member' && typeof d.id === 'string') return { status: 'member', id: d.id };
    return d.status === 'not_found' || d.status === 'limited' || d.status === 'closed' || d.status === 'full' || d.status === 'sharing_off'
      ? { status: d.status }
      : null;
  });
}

/** The join code, for those allowed to see it (any member of a group, staff of a class); null otherwise. */
export function groupCode(client: SocialClient, group: string, rotate = false): Promise<Result<string | null>> {
  return call(client, 'group_code', { p_group: group, p_rotate: rotate }, (d) => ({ code: typeof d === 'string' ? d : null })).then(
    (r) => (r.ok ? ok(r.value.code) : r),
  );
}

export type GroupPatch = Partial<{
  name: string;
  emblem: number;
  colour: number;
  description: string | null;
  board: Board;
  joining_open: boolean;
  /** Classes only: may students see each other? */
  peers_visible: boolean;
}>;

export function updateGroup(client: SocialClient, group: string, patch: GroupPatch) {
  return call(client, 'update_group', { p_group: group, p_patch: patch }, word('ok', 'bad', 'forbidden'));
}

/** Every member to keep these juz by `until`, or the group together to keep `sections` new sections from `from` to `until`. Nulls clear it. */
export function setGroupGoal(client: SocialClient, group: string, goal: { juz?: number[] | null; sections?: number | null; from?: string | null; until?: string | null }) {
  return call(
    client,
    'set_group_goal',
    { p_group: group, p_juz: goal.juz ?? null, p_sections: goal.sections ?? null, p_from: goal.from ?? null, p_until: goal.until ?? null },
    word('ok', 'bad', 'forbidden'),
  );
}

export const leaveGroup = (client: SocialClient, group: string) => call(client, 'leave_group', { p_group: group }, word('ok'));
export const deleteGroup = (client: SocialClient, group: string) => call(client, 'delete_group', { p_group: group }, word('ok', 'forbidden'));
export const removeMember = (client: SocialClient, group: string, who: string, ban = true) =>
  call(client, 'remove_member', { p_group: group, p_who: who, p_ban: ban }, word('ok', 'none', 'forbidden'));
export const unbanMember = (client: SocialClient, group: string, who: string) =>
  call(client, 'unban_member', { p_group: group, p_who: who }, word('ok', 'forbidden'));
/** Owner only: make a member an admin (a teacher, in a class) or back. */
export const setMemberRole = (client: SocialClient, group: string, who: string, role: 'admin' | 'member') =>
  call(client, 'set_member_role', { p_group: group, p_who: who, p_role: role }, word('ok', 'bad', 'full', 'forbidden'));
export const transferOwnership = (client: SocialClient, group: string, who: string) =>
  call(client, 'transfer_ownership', { p_group: group, p_who: who }, word('ok', 'bad', 'forbidden'));

export function myGroups(client: SocialClient): Promise<Result<GroupBrief[]>> {
  return call(client, 'my_groups', undefined, readGroups);
}

/** A group or class as the caller may see it; null value when they are not a member. */
export async function groupView(client: SocialClient, group: string, today?: string): Promise<Result<GroupView | null>> {
  const read = (d: unknown) => ({ view: d === null ? null : readGroupView(d, today ?? dayKey(Date.now())) });
  const result = (today ? await viewOn(client, 'group_view_on', { p_group: group, p_today: today }, read) : null) ?? (await call(client, 'group_view', { p_group: group }, read));
  return result.ok ? ok(result.value.view) : result;
}

// ---------------------------------------------------------------- public groups

export type DirectoryResult = { status: 'ok'; directory: Directory } | { status: 'limited' };

/** Public groups, 20 a page, by name when `query` is given. Never members. */
export function publicGroups(client: SocialClient, query: string | null = null, offset = 0): Promise<Result<DirectoryResult>> {
  return call(client, 'public_groups', { p_query: query, p_offset: offset }, (data) => {
    const d = objectOf(data);
    if (!d) return null;
    if (d.status === 'limited') return { status: 'limited' };
    const directory = readDirectory(d);
    return d.status === 'ok' && directory ? { status: 'ok', directory } : null;
  });
}

/** Join a public group without a code. */
export function joinPublicGroup(client: SocialClient, group: string): Promise<Result<JoinResult>> {
  return call(client, 'join_public_group', { p_group: group }, (data) => {
    const d = objectOf(data);
    if (!d) return null;
    if (d.status === 'joined' && typeof d.id === 'string' && typeof d.name === 'string') return { status: 'joined', id: d.id, kind: 'group', name: d.name };
    if (d.status === 'member' && typeof d.id === 'string') return { status: 'member', id: d.id };
    return d.status === 'not_found' || d.status === 'limited' || d.status === 'closed' || d.status === 'full' || d.status === 'sharing_off' ? { status: d.status } : null;
  });
}

/** The owner makes a group public (listed, joined without a code) or private. A class is always private. */
export const setGroupVisibility = (client: SocialClient, group: string, isPublic: boolean) =>
  call(client, 'set_group_visibility', { p_group: group, p_public: isPublic }, word('ok', 'bad', 'forbidden'));

/** Report a public group from the directory, without being in it. */
export const reportPublicGroup = (client: SocialClient, group: string, reason: ReportReason, note: string | null = null) =>
  call(client, 'report_public_group', { p_group: group, p_reason: reason, p_note: note }, word('ok', 'bad', 'forbidden', 'limited'));

/** Beside a group's view: public or private, may the viewer post, unread, the latest two announcements. Null for a non-member. */
export function groupExtras(client: SocialClient, group: string): Promise<Result<GroupExtras | null>> {
  return call(client, 'group_extras', { p_group: group }, (d) => ({ extras: d === null ? null : readGroupExtras(d) })).then((r) => (r.ok ? ok(r.value.extras) : r));
}

export function myGroupExtras(client: SocialClient): Promise<Result<GroupExtraBrief[]>> {
  return call(client, 'my_group_extras', undefined, readGroupExtraBriefs);
}

// ---------------------------------------------------------------- announcements (there is no chat)

export type PostResult = { status: 'ok'; id: string } | { status: 'forbidden' | 'bad' | 'contact' | 'language' | 'limited' };

/** Owner or admin (a class's teacher) posts to the group. Text only; the server refuses links, numbers and blocked words. */
export function postAnnouncement(client: SocialClient, group: string, body: string): Promise<Result<PostResult>> {
  return call(client, 'post_announcement', { p_group: group, p_body: body }, (data) => {
    const d = objectOf(data);
    if (!d) return null;
    if (d.status === 'ok' && typeof d.id === 'string') return { status: 'ok', id: d.id };
    return d.status === 'forbidden' || d.status === 'bad' || d.status === 'contact' || d.status === 'language' || d.status === 'limited' ? { status: d.status } : null;
  });
}

/** One's own announcement, or any as the group's owner. */
export const deleteAnnouncement = (client: SocialClient, id: string) => call(client, 'delete_announcement', { p_id: id }, word('ok', 'forbidden'));

/** A group's announcements, newest first, 20 a page (`before`: the seq of the oldest shown). Null for a non-member. */
export function announcements(client: SocialClient, group: string, before: number | null = null): Promise<Result<AnnouncementsPage | null>> {
  return call(client, 'group_announcements_view', { p_group: group, p_before: before }, (d) => ({ page: d === null ? null : readAnnouncements(d) })).then((r) =>
    r.ok ? ok(r.value.page) : r,
  );
}

export const markAnnouncementsRead = (client: SocialClient, group: string) => call(client, 'mark_announcements_read', { p_group: group }, word('ok', 'forbidden'));

export const reportAnnouncement = (client: SocialClient, id: string, reason: ReportReason, note: string | null = null) =>
  call(client, 'report_announcement', { p_id: id, p_reason: reason, p_note: note }, word('ok', 'bad', 'forbidden', 'limited'));

/** A group's banned members, for its owner and admins; null for anyone else. */
export function groupBans(client: SocialClient, group: string): Promise<Result<Card[] | null>> {
  return call(client, 'group_bans', { p_group: group }, (d) => ({ list: d === null ? null : readCards(d) })).then((r) => (r.ok ? ok(r.value.list) : r));
}

// ---------------------------------------------------------------- group khatm

/** A group's khatm board as the caller may see it; null value when they are not a member. */
export function groupKhatmView(client: SocialClient, group: string): Promise<Result<GroupKhatmView | null>> {
  return call(client, 'group_khatm_view', { p_group: group }, (d) => ({ view: d === null ? null : readGroupKhatm(d) })).then((r) =>
    r.ok ? ok(r.value.view) : r,
  );
}

export type StartKhatmResult = { status: 'ok'; id: string } | { status: 'forbidden' | 'open' | 'bad' | 'limited' };

/** Owner or admin starts the group's khatm: an optional short title and finish day. 'open' when one is already going. */
export function startGroupKhatm(client: SocialClient, group: string, options: { title?: string | null; finish?: string | null } = {}): Promise<Result<StartKhatmResult>> {
  return call(client, 'start_group_khatm', { p_group: group, p_title: options.title ?? null, p_finish: options.finish ?? null }, (data) => {
    const d = objectOf(data);
    if (!d) return null;
    if (d.status === 'ok' && typeof d.id === 'string') return { status: 'ok', id: d.id };
    return d.status === 'forbidden' || d.status === 'open' || d.status === 'bad' || d.status === 'limited' ? { status: d.status } : null;
  });
}

/** Owner or admin ends an open khatm without finishing it. */
export const endGroupKhatm = (client: SocialClient, khatm: string) => call(client, 'end_group_khatm', { p_khatm: khatm }, word('ok', 'forbidden'));
/** Take an open juz: 'taken' when someone got there first. */
export const claimKhatmJuz = (client: SocialClient, khatm: string, juz: number) =>
  call(client, 'claim_khatm_juz', { p_khatm: khatm, p_juz: juz }, word('ok', 'taken', 'forbidden', 'bad', 'limited'));
/** Hand back a juz of one's own that is not read yet. */
export const releaseKhatmJuz = (client: SocialClient, khatm: string, juz: number) =>
  call(client, 'release_khatm_juz', { p_khatm: khatm, p_juz: juz }, word('ok', 'none', 'forbidden'));
/** Owner or admin gives an unread juz to a member, or reopens it (`who` null). */
export const assignKhatmJuz = (client: SocialClient, khatm: string, juz: number, who: string | null) =>
  call(client, 'assign_khatm_juz', { p_khatm: khatm, p_juz: juz, p_who: who }, word('ok', 'forbidden', 'bad', 'done'));
/** Owner or admin shares out every open juz evenly. */
export const shareOutKhatm = (client: SocialClient, khatm: string) => call(client, 'share_out_khatm', { p_khatm: khatm }, word('ok', 'forbidden'));
/** Mark one's own juz read, or not read again; 'complete' when it was the thirtieth. */
export const setKhatmJuzDone = (client: SocialClient, khatm: string, juz: number, done: boolean) =>
  call(client, 'set_khatm_juz_done', { p_khatm: khatm, p_juz: juz, p_done: done }, word('ok', 'complete', 'none', 'forbidden'));

// ---------------------------------------------------------------- assignments and checks

export type AssignmentInput = {
  /** Null for the whole class. */
  student: string | null;
  memorize?: { start: number; end: number } | null;
  review?: { start: number; end: number } | null;
  due?: string | null;
  note?: string | null;
};

export function createAssignment(client: SocialClient, classId: string, a: AssignmentInput) {
  return call(
    client,
    'create_assignment',
    {
      p_class: classId,
      p_student: a.student,
      p_memorize_from: a.memorize?.start ?? null,
      p_memorize_to: a.memorize?.end ?? null,
      p_review_from: a.review?.start ?? null,
      p_review_to: a.review?.end ?? null,
      p_due: a.due ?? null,
      p_note: a.note ?? null,
    },
    statusWithId,
  );
}

function statusWithId(data: unknown): { status: 'ok'; id: string } | { status: 'bad' | 'forbidden' | 'limited' | 'bad_day' } | null {
  const d = objectOf(data);
  if (!d) return null;
  if (d.status === 'ok' && typeof d.id === 'string') return { status: 'ok', id: d.id };
  return d.status === 'bad' || d.status === 'forbidden' || d.status === 'limited' || d.status === 'bad_day' ? { status: d.status } : null;
}

export const deleteAssignment = (client: SocialClient, id: string) => call(client, 'delete_assignment', { p_id: id }, word('ok', 'forbidden'));

/** The student marks an assignment done (on `day`, default today on the server) or not. */
export const setAssignmentDone = (client: SocialClient, id: string, done: boolean, day: string | null = null) =>
  call(client, 'set_assignment_done', { p_id: id, p_done: done, p_day: day }, word('ok', 'forbidden', 'bad_day'));

export function recordCheck(client: SocialClient, classId: string, check: { student: string; day: string; start: number; end: number; rating: Rating; note?: string | null }) {
  return call(
    client,
    'record_check',
    { p_class: classId, p_student: check.student, p_day: check.day, p_ayah_from: check.start, p_ayah_to: check.end, p_rating: check.rating, p_note: check.note ?? null },
    statusWithId,
  );
}

export const deleteCheck = (client: SocialClient, id: string) => call(client, 'delete_check', { p_id: id }, word('ok', 'forbidden'));
export const markCheckApplied = (client: SocialClient, id: string) => call(client, 'mark_check_applied', { p_id: id }, word('ok', 'forbidden'));

/** Assignments the caller may see: a student's own and their classes' whole-class ones; a teacher's classes'. Optionally one class. */
export function assignments(client: SocialClient, classId?: string): Promise<Result<Assignment[]>> {
  return select(client, 'assignments', ASSIGNMENT_COLUMNS, readAssignments, classId ? ['class_id', classId] : undefined);
}

export function assignmentsDone(client: SocialClient, classId?: string): Promise<Result<AssignmentDone[]>> {
  return select(client, 'assignment_done', `${DONE_COLUMNS}, class_id`, readDone, classId ? ['class_id', classId] : undefined);
}

export function checks(client: SocialClient, classId?: string): Promise<Result<Check[]>> {
  return select(client, 'checks', CHECK_COLUMNS, readChecks, classId ? ['class_id', classId] : undefined);
}

/** A class's last 14 days of activity per student, for its teachers' weekly report. Null for anyone else. */
export function classWeek(client: SocialClient, classId: string): Promise<Result<ClassWeek | null>> {
  return call(client, 'class_week', { p_class: classId }, (d) => ({ week: d === null ? null : readClassWeek(d) })).then((r) => (r.ok ? ok(r.value.week) : r));
}

// ---------------------------------------------------------------- reports

/** Report a person (one the caller can see) or a group they are in. Read by the app's owner only. */
export function report(client: SocialClient, target: { user: string } | { group: string }, reason: ReportReason, note: string | null = null) {
  return call(
    client,
    'report',
    { p_user: 'user' in target ? target.user : null, p_group: 'group' in target ? target.group : null, p_reason: reason, p_note: note },
    word('ok', 'bad', 'forbidden', 'limited'),
  );
}
