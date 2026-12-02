/**
 * Every function the app calls, by the name and arguments it sends, against
 * what the database declares: the function exists once, takes every argument
 * the app names, needs none the app leaves out, and may be run by a signed-in
 * person and by no one signed out.
 *
 * The app's side is recorded, not copied: each operation in lib/social/api,
 * lib/backup-api and lib/account-api is called once with a client that only
 * writes down what it was asked. An operation added to api.ts without a line
 * here fails the first test, so the list cannot fall behind.
 */
import * as accountApi from '@/lib/account-api';
import * as backupApi from '@/lib/backup-api';
import type { Backup } from '@/lib/backup';
import { PUSH_SWITCHES } from '@/lib/push';
import * as api from '@/lib/social/api';
import type { Activity, Summary } from '@/lib/social/summary';

import { admin } from './harness';

type Recorded = { fn: string; args: string[] };

function recorder() {
  const rpcs: Recorded[] = [];
  const tables: { table: string; columns: string; written: string[]; filter: string | null }[] = [];
  const answer = Promise.resolve({ data: null, error: null });
  const client = {
    rpc: (fn: string, args?: Record<string, unknown>) => {
      rpcs.push({ fn, args: Object.keys(args ?? {}) });
      return answer;
    },
    from: (table: string) => {
      const entry = { table, columns: '', written: [] as string[], filter: null as string | null };
      tables.push(entry);
      const chain: Record<string, unknown> = {
        select: (columns: string) => {
          entry.columns = columns;
          return chain;
        },
        update: (patch: Record<string, unknown>) => {
          entry.written = Object.keys(patch);
          return chain;
        },
        eq: (column: string) => {
          entry.filter = column;
          return chain;
        },
        maybeSingle: () => answer,
        single: () => answer,
        then: (resolve: (v: { data: null; error: null }) => unknown) => answer.then(resolve),
      };
      return chain;
    },
  };
  return { client, rpcs, tables };
}

const ID = '00000000-0000-4000-8000-000000000000';
const SUMMARY: Summary = {
  day: '2026-11-16', juzKept: [], passages: '', streak: 0, bestStreak: 0, noor: 0, today: 'none', todayMinutes: 0,
  khatmPosition: null, khatmCount: 0, lastActive: null, goal: 'all', goalJuz: [], strength: null,
};
const ACTIVITY: Activity = { day: '2026-11-16', minutes: 0, noor: 0, sectionsNew: 0, readLines: 0, recited: false };
const BACKUP: Backup = { app: 'hudhud', v: 1, at: 0, device: 'phone-aaaa', progress: [], log: [], plans: [], settings: [] };

/** One call of every social operation. The keys must be every function api.ts exports that takes a client. */
const SOCIAL: Record<string, (c: api.SocialClient) => unknown> = {
  getSharing: (c) => api.getSharing(c),
  setSharing: (c) => api.setSharing(c, { friends: 1 }),
  stopSharing: (c) => api.stopSharing(c),
  putSummary: (c) => api.putSummary(c, SUMMARY),
  recordActivity: (c) => api.recordActivity(c, ACTIVITY),
  putActivity: (c) => api.putActivity(c, 'device0123456789abcdef', [{ day: '2026-11-16', revision: 1, changed_at: 0, minutes: null, noor: 0, sections_new: 0, read_lines: 0, recited: false }]),
  putPause: (c) => api.putPause(c, { from: '2026-11-16', until: '2026-11-19' }),
  findProfile: (c) => api.findProfile(c, 'someone'),
  sendFriendRequest: (c) => api.sendFriendRequest(c, ID),
  respondFriendRequest: (c) => api.respondFriendRequest(c, ID, true),
  cancelFriendRequest: (c) => api.cancelFriendRequest(c, ID),
  removeFriend: (c) => api.removeFriend(c, ID),
  blockUser: (c) => api.blockUser(c, ID),
  unblockUser: (c) => api.unblockUser(c, ID),
  myFriendCode: (c) => api.myFriendCode(c),
  redeemFriendCode: (c) => api.redeemFriendCode(c, 'ABCDEFGHJK'),
  // Both: the viewer's own week and month (friends_view_on), and the old call for a server before it.
  friendsView: (c) => Promise.all([api.friendsView(c), api.friendsView(c, 'noor_week', '2026-11-16')]),
  createGroup: (c) => api.createGroup(c, { kind: 'group', name: 'x' }),
  joinGroup: (c) => api.joinGroup(c, 'ABCDEFGH'),
  groupCode: (c) => api.groupCode(c, ID),
  updateGroup: (c) => api.updateGroup(c, ID, { name: 'x' }),
  setGroupGoal: (c) => api.setGroupGoal(c, ID, {}),
  leaveGroup: (c) => api.leaveGroup(c, ID),
  deleteGroup: (c) => api.deleteGroup(c, ID),
  removeMember: (c) => api.removeMember(c, ID, ID),
  unbanMember: (c) => api.unbanMember(c, ID, ID),
  setMemberRole: (c) => api.setMemberRole(c, ID, ID, 'admin'),
  transferOwnership: (c) => api.transferOwnership(c, ID, ID),
  myGroups: (c) => api.myGroups(c),
  groupView: (c) => Promise.all([api.groupView(c, ID), api.groupView(c, ID, '2026-11-16')]),
  publicGroups: (c) => api.publicGroups(c),
  joinPublicGroup: (c) => api.joinPublicGroup(c, ID),
  setGroupVisibility: (c) => api.setGroupVisibility(c, ID, true),
  reportPublicGroup: (c) => api.reportPublicGroup(c, ID, 'spam'),
  groupExtras: (c) => api.groupExtras(c, ID),
  myGroupExtras: (c) => api.myGroupExtras(c),
  postAnnouncement: (c) => api.postAnnouncement(c, ID, 'x'),
  deleteAnnouncement: (c) => api.deleteAnnouncement(c, ID),
  announcements: (c) => api.announcements(c, ID),
  markAnnouncementsRead: (c) => api.markAnnouncementsRead(c, ID),
  reportAnnouncement: (c) => api.reportAnnouncement(c, ID, 'spam'),
  groupBans: (c) => api.groupBans(c, ID),
  groupKhatmView: (c) => api.groupKhatmView(c, ID),
  startGroupKhatm: (c) => api.startGroupKhatm(c, ID),
  endGroupKhatm: (c) => api.endGroupKhatm(c, ID),
  claimKhatmJuz: (c) => api.claimKhatmJuz(c, ID, 1),
  releaseKhatmJuz: (c) => api.releaseKhatmJuz(c, ID, 1),
  assignKhatmJuz: (c) => api.assignKhatmJuz(c, ID, 1, null),
  shareOutKhatm: (c) => api.shareOutKhatm(c, ID),
  setKhatmJuzDone: (c) => api.setKhatmJuzDone(c, ID, 1, true),
  createAssignment: (c) => api.createAssignment(c, ID, { student: null }),
  deleteAssignment: (c) => api.deleteAssignment(c, ID),
  setAssignmentDone: (c) => api.setAssignmentDone(c, ID, true),
  recordCheck: (c) => api.recordCheck(c, ID, { student: ID, day: '2026-11-16', start: 1, end: 7, rating: 'solid' }),
  deleteCheck: (c) => api.deleteCheck(c, ID),
  markCheckApplied: (c) => api.markCheckApplied(c, ID),
  assignments: (c) => api.assignments(c, ID),
  assignmentsDone: (c) => api.assignmentsDone(c, ID),
  checks: (c) => api.checks(c, ID),
  classWeek: (c) => api.classWeek(c, ID),
  report: (c) => api.report(c, { user: ID }, 'spam'),
  partnersView: (c) => api.partnersView(c, '2026-11-16'),
  invitePartner: (c) => api.invitePartner(c, ID),
  respondPartnerInvite: (c) => api.respondPartnerInvite(c, ID, true),
  cancelPartnerInvite: (c) => api.cancelPartnerInvite(c, ID),
  endPartnership: (c) => api.endPartnership(c, ID),
  setPartnerAim: (c) => api.setPartnerAim(c, ID, 4),
  cheerPartner: (c) => api.cheerPartner(c, ID, 'keep_going', '2026-11-16'),
  activityFeed: (c) => api.activityFeed(c),
  reactMilestone: (c) => api.reactMilestone(c, 1, 'mashaallah'),
  setFeed: (c) => api.setFeed(c, true),
};

/** Exports of api.ts that are not operations on a client. */
const NOT_OPERATIONS = new Set(['failure']);

type Proc = { name: string; args: string[]; defaults: number; authenticated: boolean; anon: boolean };

function procs(): Proc[] {
  return JSON.parse(
    admin(`select coalesce(json_agg(json_build_object(
      'name', p.proname, 'args', coalesce(p.proargnames, '{}'), 'defaults', p.pronargdefaults,
      'authenticated', has_function_privilege('authenticated', p.oid, 'execute'),
      'anon', has_function_privilege('anon', p.oid, 'execute'))), '[]')
    from pg_proc p where p.pronamespace = 'public'::regnamespace`),
  ) as Proc[];
}

function check(all: Proc[], call: Recorded): string | null {
  const found = all.filter((p) => p.name === call.fn);
  if (found.length === 0) return `${call.fn}: no such function`;
  if (found.length > 1) return `${call.fn}: ${found.length} functions by that name (a call by name is ambiguous)`;
  const [proc] = found;
  const unknown = call.args.filter((a) => !proc.args.includes(a));
  if (unknown.length) return `${call.fn}: the app sends ${unknown.join(', ')}; the function takes ${proc.args.join(', ') || 'nothing'}`;
  const required = proc.args.slice(0, proc.args.length - proc.defaults);
  const missing = required.filter((a) => !call.args.includes(a));
  if (missing.length) return `${call.fn}: the app does not send ${missing.join(', ')}, which has no default`;
  if (!proc.authenticated) return `${call.fn}: a signed-in person may not run it`;
  if (proc.anon) return `${call.fn}: a signed-out person may run it`;
  return null;
}

describe('what the app calls is what the database declares', () => {
  const all = procs();

  it('every social operation is listed here', () => {
    const exported = Object.entries(api)
      .filter(([name, value]) => typeof value === 'function' && !NOT_OPERATIONS.has(name))
      .map(([name]) => name)
      .sort();
    expect(Object.keys(SOCIAL).sort()).toEqual(exported);
  });

  it('every social function exists with the arguments the app sends, for signed-in people only', async () => {
    const { client, rpcs, tables } = recorder();
    for (const run of Object.values(SOCIAL)) await run(client as unknown as api.SocialClient);
    expect(rpcs.length).toBeGreaterThan(45);
    expect(rpcs.map((call) => check(all, call)).filter(Boolean)).toEqual([]);
    // The four tables read directly: each column the app selects is one a signed-in person is granted.
    expect(tables.map((t) => t.table).sort()).toEqual(['assignment_done', 'assignments', 'checks', 'share_settings']);
    for (const t of tables) {
      for (const column of [...t.columns.split(','), ...(t.filter ? [t.filter] : [])].map((c) => c.trim())) {
        expect(`${t.table}.${column}: ${admin(`select has_column_privilege('authenticated', 'public.${t.table}', '${column}', 'select')`)}`).toBe(`${t.table}.${column}: t`);
      }
    }
  });

  it('the backup’s three functions', async () => {
    const { client, rpcs } = recorder();
    await backupApi.getHead(client);
    await backupApi.getBackup(client);
    await backupApi.putBackup(client, { backup: BACKUP, hash: 'a'.repeat(16), seen: 0, facts: { sections: 0, streak: 0, lastDay: null } });
    expect(rpcs.map((c) => c.fn)).toEqual(['backup_head', 'get_backup', 'put_backup']);
    expect(rpcs.map((call) => check(all, call)).filter(Boolean)).toEqual([]);
  });

  it('the profile’s functions and columns', async () => {
    const { client, rpcs, tables } = recorder();
    const c = client as unknown as accountApi.ProfileClient;
    await accountApi.fetchProfile(c, ID);
    await accountApi.keepFirstName(c, ID, 'Name');
    await accountApi.checkHandle(c, 'a_handle', null);
    await accountApi.saveProfile(c, ID, { displayName: 'Name', handle: 'a_handle', avatar: 1 });
    await accountApi.deleteAccountRow(c);
    expect(rpcs.map((r) => r.fn)).toEqual(['handle_available', 'delete_my_account']);
    expect(rpcs.map((call) => check(all, call)).filter(Boolean)).toEqual([]);
    // Read: the public columns. Written: name, handle and avatar, nothing else.
    for (const column of ['id', 'display_name', 'handle', 'avatar', 'created_at']) {
      expect(admin(`select has_column_privilege('authenticated', 'public.profiles', '${column}', 'select')`)).toBe('t');
    }
    const written = new Set(tables.filter((t) => t.table === 'profiles').flatMap((t) => t.written));
    expect([...written].sort()).toEqual(['avatar', 'display_name', 'handle']);
    for (const column of written) expect(admin(`select has_column_privilege('authenticated', 'public.profiles', '${column}', 'update')`)).toBe('t');
    expect(admin(`select has_column_privilege('authenticated', 'public.profiles', 'id', 'update')`)).toBe('f');
  });

  it('the push device and settings functions, by the arguments state/push.tsx and lib/push-device send', () => {
    const sent: Recorded[] = [
      { fn: 'register_push_device', args: ['p_token', 'p_platform', 'p_version'] },
      { fn: 'unregister_push_device', args: ['p_token'] },
      { fn: 'my_push_settings', args: [] },
      // One switch at a time: each argument the screen's rows name.
      ...PUSH_SWITCHES.map((row) => ({ fn: 'set_push_settings', args: [row.param] })),
    ];
    expect(sent.map((call) => check(all, call)).filter(Boolean)).toEqual([]);
    // What only the sender may run is closed to a signed-in person.
    for (const fn of ['claim_push', 'finish_push', 'claim_push_receipts', 'finish_push_receipts', 'claim_report_alerts', 'confirm_report_alerts', 'release_report_alerts']) {
      expect(`${fn}: ${all.filter((p) => p.name === fn).map((p) => p.authenticated).join()}`).toBe(`${fn}: false`);
    }
  });

  it('nothing in public can be run or read signed out', () => {
    // Trigger functions cannot be called through the API whatever their grants; everything else must be closed.
    const open = JSON.parse(
      admin(`select coalesce(json_agg(p.proname), '[]') from pg_proc p
             where p.pronamespace = 'public'::regnamespace and p.prorettype <> 'trigger'::regtype
               and has_function_privilege('anon', p.oid, 'execute')`),
    ) as string[];
    // The one exception: pooled ratings are written, deleted and read signed out on purpose, so no account can
    // be joined to them (20261116300000_pooled_ratings.sql). Their attacks are supabase/tests/pooled_test.sql.
    expect(open.sort()).toEqual(['delete_pooled_ratings', 'pooled_priors', 'put_pooled_ratings']);
    const readable = JSON.parse(
      admin(`select coalesce(json_agg(c.relname), '[]') from pg_class c
             where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v')
               and (has_table_privilege('anon', c.oid, 'select') or has_any_column_privilege('anon', c.oid, 'select'))`),
    ) as string[];
    expect(readable).toEqual([]);
  });

  it('every table in public has row level security on', () => {
    const off = JSON.parse(
      admin(`select coalesce(json_agg(c.relname), '[]') from pg_class c
             where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity`),
    ) as string[];
    expect(off).toEqual([]);
  });
});
