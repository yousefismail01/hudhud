/**
 * Groups: made private or public, joined by code or from the directory, their
 * caps, roles, settings and goals, leaving, removing, banning, handing over and
 * deleting, and the board each member is shown.
 */
import { MESSAGES } from '@/lib/account';
import * as api from '@/lib/social/api';
import { ranked } from '@/lib/social/decode';
import { PROBLEM_WORD } from '@/lib/social/filter';
import { JUZ_SECTIONS } from '@/lib/social/summary';
import { BOARDS, CODE_ALPHABET, LIMITS, SHOW_ALL, withBits, SHOW_MEMORIZED } from '@/lib/social/types';
import { juz } from '@/lib/testing';

import { admin, ok, people, type Person, person, serverDay } from './harness';
import { inWeek, phoneToday, share, shareAll, upload, weekOf } from './scene';

type Made = { id: string; code: string };

async function make(owner: Person, group: Parameters<typeof api.createGroup>[1]): Promise<Made> {
  const made = ok(await api.createGroup(owner.social, group));
  if (made.status !== 'ok') throw new Error(`createGroup: ${made.status}`);
  return made;
}

async function join(who: Person, group: Made): Promise<void> {
  expect(ok(await api.joinGroup(who.social, group.code)).status).toBe('joined');
}

/** Sets a scene: this many more members, who share, added by the database's owner (too many to sign up one by one). */
function fill(group: string, count: number): void {
  admin(`with made as (insert into auth.users (id) select gen_random_uuid() from generate_series(1, ${count}) returning id),
         sharing as (insert into public.share_settings (user_id) select id from made)
         insert into public.group_members (group_id, user_id, role) select '${group}', id, 'member' from made`);
}

const ids = (members: { profile: { id: string } }[] | undefined) => (members ?? []).map((m) => m.profile.id).sort();

describe('making a group', () => {
  it('needs sharing; then it is the maker’s, with a code to pass on', async () => {
    const a = await person('Group Maker');
    expect(ok(await api.createGroup(a.social, { kind: 'group', name: 'Too early' }))).toEqual({ status: 'sharing_off' });
    await share(a);
    const made = await make(a, { kind: 'group', name: '  Fajr   Circle ', emblem: 5, colour: 3, description: 'A page a day' });
    expect(made.code).toHaveLength(LIMITS.groupCodeLength);
    expect([...made.code].every((ch) => CODE_ALPHABET.includes(ch))).toBe(true);
    expect(ok(await api.myGroups(a.social))).toEqual([{ id: made.id, kind: 'group', name: 'Fajr   Circle', emblem: 5, colour: 3, role: 'owner', members: 1 }]);
    const view = ok(await api.groupView(a.social, made.id));
    expect(view).toMatchObject({ role: 'owner', sharing: true, goal: null });
    expect(view?.group).toEqual({
      id: made.id, kind: 'group', name: 'Fajr   Circle', emblem: 5, colour: 3, description: 'A page a day', board: 'noor_week',
      peersVisible: true, joiningOpen: true, goalJuz: null, goalSections: null, goalFrom: null, goalDate: null, createdDay: serverDay(),
    });
    expect(view?.members).toHaveLength(1);
    expect(view?.members[0]).toMatchObject({ role: 'owner', joinedDay: serverDay(), profile: { id: a.id, displayName: 'Group Maker' } });
    expect(ok(await api.groupExtras(a.social, made.id))).toEqual({ public: false, canPost: true, unread: 0, latest: [] });
    expect(ok(await api.myGroupExtras(a.social))).toEqual([{ id: made.id, public: false, unread: 0 }]);
  });

  it('refuses what it cannot keep: no name, a look out of range, a public class', async () => {
    const a = await person('Bad Maker');
    await share(a);
    expect(ok(await api.createGroup(a.social, { kind: 'group', name: '   ' }))).toEqual({ status: 'bad' });
    expect(ok(await api.createGroup(a.social, { kind: 'group', name: 'Emblem', emblem: 64 }))).toEqual({ status: 'bad' });
    expect(ok(await api.createGroup(a.social, { kind: 'group', name: 'Colour', colour: 8 }))).toEqual({ status: 'bad' });
    expect(ok(await api.createGroup(a.social, { kind: 'nonsense' as never, name: 'Kind' }))).toEqual({ status: 'bad' });
    // The app never asks for a public class; a client that did is refused.
    const direct = await a.client.rpc('create_group', { p_kind: 'class', p_name: 'Public class', p_public: true });
    expect(direct.data).toEqual({ status: 'bad' });
    expect(ok(await api.myGroups(a.social))).toEqual([]);
  });

  it('the language filter refuses a name or a description, in the screen’s words', async () => {
    const a = await person('Rude Maker');
    await share(a);
    expect(await api.createGroup(a.social, { kind: 'group', name: 'The shit group' })).toEqual({ ok: false, offline: false, message: PROBLEM_WORD.language });
    expect(await api.createGroup(a.social, { kind: 'group', name: 'Fine', description: 'f.u.c.k all of it' })).toEqual({ ok: false, offline: false, message: PROBLEM_WORD.language });
    expect(await api.createGroup(a.social, { kind: 'group', name: 'Fine', description: 'join us at example.com' })).toEqual({ ok: false, offline: false, message: PROBLEM_WORD.contact });
    expect(await api.createGroup(a.social, { kind: 'group', name: 'Call 0555 123 4567' })).toEqual({ ok: false, offline: false, message: PROBLEM_WORD.contact });
    expect(PROBLEM_WORD.language).toBe(MESSAGES.language);
    expect(PROBLEM_WORD.contact).toBe(MESSAGES.contact);
    // A refusal costs nothing of the day's allowance, and ordinary words pass.
    const made = await make(a, { kind: 'group', name: 'Hassan’s class of Al-Baqara 142', description: 'Juz 30 by Ramadan. Done by 2027.' });
    expect(ok(await api.groupView(a.social, made.id))?.group.description).toBe('Juz 30 by Ramadan. Done by 2027.');
  });

  it('ten groups owned, then “limited”', async () => {
    const a = await person('Prolific');
    await share(a);
    for (let i = 0; i < LIMITS.groupsOwned; i++) await make(a, { kind: 'group', name: `Group ${i + 1}` });
    expect(ok(await api.createGroup(a.social, { kind: 'group', name: 'One too many' }))).toEqual({ status: 'limited' });
    expect(ok(await api.myGroups(a.social))).toHaveLength(LIMITS.groupsOwned);
  });
});

describe('joining by code', () => {
  let owner: Person;
  let group: Made;

  beforeAll(async () => {
    owner = await person('Code Group Owner');
    await share(owner);
    group = await make(owner, { kind: 'group', name: 'By code' });
  });

  it('needs sharing; a right code joins once; a wrong one says not found', async () => {
    const a = await person('Joiner');
    expect(ok(await api.joinGroup(a.social, group.code))).toEqual({ status: 'sharing_off' });
    await share(a);
    expect(ok(await api.joinGroup(a.social, 'ZZZZZZZZ'))).toEqual({ status: 'not_found' });
    const typed = `${group.code.slice(0, 4).toLowerCase()} - ${group.code.slice(4).toLowerCase()}`;
    expect(ok(await api.joinGroup(a.social, typed))).toEqual({ status: 'joined', id: group.id, kind: 'group', name: 'By code' });
    expect(ok(await api.joinGroup(a.social, group.code))).toEqual({ status: 'member', id: group.id });
    expect(ok(await api.myGroups(a.social))).toEqual([{ id: group.id, kind: 'group', name: 'By code', emblem: 0, colour: 0, role: 'member', members: 2 }]);
    expect(ok(await api.groupView(a.social, group.id))?.role).toBe('member');
  });

  it('any member may read the code to invite; only staff may replace it', async () => {
    const [member, outsider] = await people('Inviting Member', 'Code Outsider');
    await shareAll(member, outsider);
    await join(member, group);
    expect(ok(await api.groupCode(member.social, group.id))).toBe(group.code);
    expect(ok(await api.groupCode(outsider.social, group.id))).toBeNull();
    expect(ok(await api.groupCode(member.social, group.id, true))).toBeNull();
    expect(ok(await api.groupCode(owner.social, group.id))).toBe(group.code);
    const next = ok(await api.groupCode(owner.social, group.id, true));
    expect(next).toMatch(/^[A-Z2-9]{8}$/);
    expect(next).not.toBe(group.code);
    expect(ok(await api.joinGroup(outsider.social, group.code))).toEqual({ status: 'not_found' });
    expect(ok(await api.joinGroup(outsider.social, next!)).status).toBe('joined');
    group = { id: group.id, code: next! };
  });

  it('closed to new members says so; open again lets them in', async () => {
    const a = await person('Shut Out');
    await share(a);
    expect(ok(await api.updateGroup(owner.social, group.id, { joining_open: false }))).toBe('ok');
    expect(ok(await api.groupView(owner.social, group.id))?.group.joiningOpen).toBe(false);
    expect(ok(await api.joinGroup(a.social, group.code))).toEqual({ status: 'closed' });
    expect(ok(await api.updateGroup(owner.social, group.id, { joining_open: true }))).toBe('ok');
    expect(ok(await api.joinGroup(a.social, group.code)).status).toBe('joined');
  });

  it('a private group holds fifty', async () => {
    const [o, last, late] = await people('Fifty Owner', 'Fiftieth', 'Fifty First');
    await shareAll(o, last, late);
    const g = await make(o, { kind: 'group', name: 'Fifty' });
    fill(g.id, LIMITS.groupMembers - 2);
    await join(last, g);
    expect(ok(await api.joinGroup(late.social, g.code))).toEqual({ status: 'full' });
    const view = ok(await api.groupView(o.social, g.id));
    expect(view?.members).toHaveLength(LIMITS.groupMembers);
    expect(ok(await api.myGroups(o.social))[0].members).toBe(LIMITS.groupMembers);
  });

  it('thirty memberships a person, then “limited”', async () => {
    const [o, busy] = await people('Thirty Owner', 'Busy Member');
    await shareAll(o, busy);
    const g = await make(o, { kind: 'group', name: 'The thirty-first' });
    admin(`with made as (insert into public.groups (kind, name) select 'group', 'Filler ' || n from generate_series(1, ${LIMITS.memberships}) n returning id)
           insert into public.group_members (group_id, user_id, role) select id, '${busy.id}', 'member' from made`);
    expect(ok(await api.joinGroup(busy.social, g.code))).toEqual({ status: 'limited' });
    expect(ok(await api.createGroup(busy.social, { kind: 'group', name: 'Nor make one' }))).toEqual({ status: 'limited' });
    expect(ok(await api.myGroups(busy.social))).toHaveLength(LIMITS.memberships);
  });
});

describe('roles and settings', () => {
  let owner: Person;
  let admin1: Person;
  let member: Person;
  let outsider: Person;
  let group: Made;

  beforeAll(async () => {
    [owner, admin1, member, outsider] = await people('Role Owner', 'Role Admin', 'Role Member', 'Role Outsider');
    await shareAll(owner, admin1, member, outsider);
    group = await make(owner, { kind: 'group', name: 'Roles' });
    await join(admin1, group);
    await join(member, group);
  });

  it('only the owner makes and unmakes admins', async () => {
    expect(ok(await api.setMemberRole(admin1.social, group.id, member.id, 'admin'))).toBe('forbidden');
    expect(ok(await api.setMemberRole(owner.social, group.id, admin1.id, 'admin'))).toBe('ok');
    expect(ok(await api.setMemberRole(admin1.social, group.id, member.id, 'admin'))).toBe('forbidden');
    expect(ok(await api.setMemberRole(owner.social, group.id, owner.id, 'member'))).toBe('bad');
    expect(ok(await api.setMemberRole(owner.social, group.id, outsider.id, 'admin'))).toBe('bad');
    expect(ok(await api.setMemberRole(owner.social, group.id, member.id, 'owner' as never))).toBe('bad');
    const view = ok(await api.groupView(member.social, group.id));
    expect(view?.members.map((m) => `${m.role} ${m.profile.displayName}`)).toEqual(['owner Role Owner', 'admin Role Admin', 'member Role Member']);
    expect(ok(await api.myGroups(admin1.social))[0].role).toBe('admin');
    expect(ok(await api.groupExtras(admin1.social, group.id))?.canPost).toBe(true);
    expect(ok(await api.groupExtras(member.social, group.id))?.canPost).toBe(false);
  });

  it('ten staff, then “full”', async () => {
    const o = await person('Staff Cap Owner');
    await share(o);
    const g = await make(o, { kind: 'group', name: 'Staff cap' });
    fill(g.id, LIMITS.staff);
    const members = ok(await api.groupView(o.social, g.id))!.members.filter((m) => m.role === 'member');
    for (const m of members.slice(0, LIMITS.staff - 1)) expect(ok(await api.setMemberRole(o.social, g.id, m.profile.id, 'admin'))).toBe('ok');
    expect(ok(await api.setMemberRole(o.social, g.id, members[LIMITS.staff - 1].profile.id, 'admin'))).toBe('full');
  });

  it('staff change the settings; members and outsiders cannot', async () => {
    expect(ok(await api.updateGroup(member.social, group.id, { name: 'Mine now' }))).toBe('forbidden');
    expect(ok(await api.updateGroup(outsider.social, group.id, { name: 'Mine now' }))).toBe('forbidden');
    expect(ok(await api.updateGroup(admin1.social, group.id, { name: 'Renamed', emblem: 12, colour: 7, description: 'New words', board: 'streak' }))).toBe('ok');
    expect(ok(await api.groupView(member.social, group.id))?.group).toMatchObject({ name: 'Renamed', emblem: 12, colour: 7, description: 'New words', board: 'streak' });
    expect(ok(await api.updateGroup(admin1.social, group.id, { description: null }))).toBe('ok');
    expect(ok(await api.groupView(member.social, group.id))?.group.description).toBeNull();
    // A group always shows its members to each other, whatever is sent.
    expect(ok(await api.updateGroup(owner.social, group.id, { peers_visible: false }))).toBe('ok');
    expect(ok(await api.groupView(member.social, group.id))?.group.peersVisible).toBe(true);
    expect(ok(await api.groupView(member.social, group.id))?.members).toHaveLength(3);
  });

  it('settings it cannot keep are refused, each in the right words', async () => {
    expect(ok(await api.updateGroup(owner.social, group.id, { name: '' }))).toBe('bad');
    expect(ok(await api.updateGroup(owner.social, group.id, { emblem: 99 }))).toBe('bad');
    expect(ok(await api.updateGroup(owner.social, group.id, { board: 'nonsense' as never }))).toBe('bad');
    expect(await api.updateGroup(owner.social, group.id, { name: 'bitches' })).toEqual({ ok: false, offline: false, message: PROBLEM_WORD.language });
    expect(await api.updateGroup(owner.social, group.id, { description: 'whatsapp me' })).toEqual({ ok: false, offline: false, message: PROBLEM_WORD.contact });
    expect(ok(await api.groupView(owner.social, group.id))?.group).toMatchObject({ name: 'Renamed', emblem: 12 });
  });

  it('every board the app offers is one the database keeps', async () => {
    for (const board of BOARDS) {
      expect(ok(await api.updateGroup(owner.social, group.id, { board }))).toBe('ok');
      expect(ok(await api.groupView(owner.social, group.id))?.group.board).toBe(board);
    }
  });

  it('the owner hands the group over and becomes an admin', async () => {
    expect(ok(await api.transferOwnership(admin1.social, group.id, member.id))).toBe('forbidden');
    expect(ok(await api.transferOwnership(owner.social, group.id, owner.id))).toBe('bad');
    expect(ok(await api.transferOwnership(owner.social, group.id, outsider.id))).toBe('bad');
    expect(ok(await api.transferOwnership(owner.social, group.id, member.id))).toBe('ok');
    const view = ok(await api.groupView(owner.social, group.id));
    expect(view?.role).toBe('admin');
    expect(view?.members.find((m) => m.profile.id === member.id)?.role).toBe('owner');
    expect(ok(await api.deleteGroup(owner.social, group.id))).toBe('forbidden');
    expect(ok(await api.transferOwnership(member.social, group.id, owner.id))).toBe('ok');
  });
});

describe('leaving, removing, banning, deleting', () => {
  it('a member leaves; the owner leaving passes it on; the last one out closes it', async () => {
    const [owner, admin1, first, second] = await people('Leaving Owner', 'Leaving Admin', 'First Member', 'Second Member');
    await shareAll(owner, admin1, first, second);
    const g = await make(owner, { kind: 'group', name: 'Leaving' });
    for (const p of [first, second, admin1]) await join(p, g);
    expect(ok(await api.setMemberRole(owner.social, g.id, admin1.id, 'admin'))).toBe('ok');

    expect(ok(await api.leaveGroup(second.social, g.id))).toBe('ok');
    expect(ok(await api.groupView(second.social, g.id))).toBeNull();
    expect(ok(await api.myGroups(second.social))).toEqual([]);
    expect(ids(ok(await api.groupView(owner.social, g.id))?.members)).toEqual([owner.id, admin1.id, first.id].sort());

    // The owner goes: the admin takes over, though the member joined first.
    expect(ok(await api.leaveGroup(owner.social, g.id))).toBe('ok');
    expect(ok(await api.groupView(admin1.social, g.id))?.role).toBe('owner');
    // Then the new owner: the member is all that is left.
    expect(ok(await api.leaveGroup(admin1.social, g.id))).toBe('ok');
    expect(ok(await api.groupView(first.social, g.id))?.role).toBe('owner');
    expect(ok(await api.leaveGroup(first.social, g.id))).toBe('ok');
    expect(ok(await api.myGroups(first.social))).toEqual([]);
    expect(admin(`select count(*) from public.groups where id = '${g.id}'`)).toBe('0');
    // The code died with it.
    expect(ok(await api.joinGroup(second.social, g.code))).toEqual({ status: 'not_found' });
    // Leaving a group one is not in is not an error.
    expect(ok(await api.leaveGroup(second.social, g.id))).toBe('ok');
  });

  it('who may remove whom, and a removed member cannot return until unbanned', async () => {
    const [owner, admin1, admin2, member, other] = await people('Remove Owner', 'Remove Admin', 'Second Admin', 'Removed Member', 'Other Member');
    await shareAll(owner, admin1, admin2, member, other);
    const g = await make(owner, { kind: 'group', name: 'Removing' });
    for (const p of [admin1, admin2, member, other]) await join(p, g);
    for (const p of [admin1, admin2]) expect(ok(await api.setMemberRole(owner.social, g.id, p.id, 'admin'))).toBe('ok');

    expect(ok(await api.removeMember(other.social, g.id, member.id))).toBe('forbidden');
    expect(ok(await api.removeMember(admin1.social, g.id, admin2.id))).toBe('forbidden');
    expect(ok(await api.removeMember(admin1.social, g.id, owner.id))).toBe('forbidden');
    expect(ok(await api.removeMember(owner.social, g.id, owner.id))).toBe('forbidden');
    const stranger = await person('Never A Member');
    expect(ok(await api.removeMember(owner.social, g.id, stranger.id))).toBe('none');

    expect(ok(await api.removeMember(admin1.social, g.id, member.id))).toBe('ok');
    expect(ok(await api.groupView(member.social, g.id))).toBeNull();
    expect(ok(await api.myGroups(member.social))).toEqual([]);
    // Banned: the right code is "not found" to them.
    expect(ok(await api.joinGroup(member.social, g.code))).toEqual({ status: 'not_found' });

    // The banned list: for staff only.
    expect(ok(await api.groupBans(other.social, g.id))).toBeNull();
    expect(ok(await api.groupBans(member.social, g.id))).toBeNull();
    expect(ok(await api.groupBans(admin2.social, g.id))).toEqual([{ id: member.id, displayName: 'Removed Member', handle: member.profile.handle, avatar: member.profile.avatar }]);
    expect(ok(await api.unbanMember(other.social, g.id, member.id))).toBe('forbidden');
    expect(ok(await api.unbanMember(admin2.social, g.id, member.id))).toBe('ok');
    expect(ok(await api.groupBans(owner.social, g.id))).toEqual([]);
    expect(ok(await api.joinGroup(member.social, g.code)).status).toBe('joined');

    // Removed without a ban: free to come back. And the owner may remove an admin.
    expect(ok(await api.removeMember(owner.social, g.id, member.id, false))).toBe('ok');
    expect(ok(await api.joinGroup(member.social, g.code)).status).toBe('joined');
    expect(ok(await api.removeMember(owner.social, g.id, admin2.id))).toBe('ok');
    expect(ok(await api.groupBans(owner.social, g.id))?.map((c) => c.id)).toEqual([admin2.id]);
  });

  it('only the owner deletes it, and then it is gone for everyone', async () => {
    const [owner, member] = await people('Deleting Owner', 'Deleted Member');
    await shareAll(owner, member);
    const g = await make(owner, { kind: 'group', name: 'Deleting' });
    await join(member, g);
    expect(ok(await api.deleteGroup(member.social, g.id))).toBe('forbidden');
    expect(ok(await api.deleteGroup(owner.social, g.id))).toBe('ok');
    expect(ok(await api.myGroups(member.social))).toEqual([]);
    expect(ok(await api.groupView(owner.social, g.id))).toBeNull();
    expect(ok(await api.groupExtras(owner.social, g.id))).toBeNull();
    expect(ok(await api.deleteGroup(owner.social, g.id))).toBe('forbidden');
  });
});

describe('the board and the goal', () => {
  let owner: Person;
  let strong: Person;
  let modest: Person;
  let hidden: Person;
  let group: Made;

  beforeAll(async () => {
    [owner, strong, modest, hidden] = await people('Goal Owner', 'Goal Strong', 'Goal Modest', 'Goal Hidden');
    await shareAll(owner, strong, modest, hidden);
    group = await make(owner, { kind: 'group', name: 'Goals' });
    for (const p of [strong, modest, hidden]) await join(p, group);
    const kept = (n: number) => ({ ranges: [juz(n)], strength: 0.9, reviewedDaysAgo: 1, learnedDaysAgo: 0 });
    await upload(owner, { parts: [kept(30)], recited: [100], streak: 5 });
    await upload(strong, { parts: [kept(30), kept(29)], recited: [400, 100], streak: 30 });
    await upload(modest, { parts: [], recited: [20], streak: 1 });
    await upload(hidden, { parts: [kept(30), kept(29), kept(28)], recited: [999, 999], streak: 200 });
    // Hides what is memorized from groups.
    await share(hidden, { groups: withBits(SHOW_ALL, SHOW_MEMORIZED, false) });
  });

  const board = async (viewer: Person, kind: (typeof BOARDS)[number]) => {
    expect(ok(await api.updateGroup(owner.social, group.id, { board: kind }))).toBe('ok');
    return ranked(ok(await api.groupView(viewer.social, group.id, phoneToday()))!.members)
      .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || a.profile.displayName.localeCompare(b.profile.displayName))
      .map((m) => `${m.rank ?? '-'} ${m.profile.displayName.replace('Goal ', '')} ${m.metric ?? 'hidden'}`);
  };

  it('each metric ranks the members, and a member who hides it is left off', async () => {
    // This week is Monday to Sunday, the viewer's: yesterday counts unless today is a Monday.
    expect(await board(modest, 'noor_week')).toEqual([`1 Hidden ${weekOf([999, 999])}`, `2 Strong ${weekOf([400, 100])}`, '3 Owner 100', '4 Modest 20']);
    expect(await board(modest, 'streak')).toEqual(['1 Hidden 200', '2 Strong 30', '3 Owner 5', '4 Modest 1']);
    expect(await board(modest, 'days_week')).toEqual(inWeek(1) ? ['1 Hidden 2', '1 Strong 2', '3 Modest 1', '3 Owner 1'] : ['1 Hidden 1', '1 Modest 1', '1 Owner 1', '1 Strong 1']);
    // Sections kept today by recitation: the uploader caps a day at 60.
    expect(await board(modest, 'sections_month')).toEqual([`1 Strong ${Math.min(60, JUZ_SECTIONS[29] + JUZ_SECTIONS[28])}`, `2 Owner ${JUZ_SECTIONS[29]}`, '3 Modest 0', '- Hidden hidden']);
    // One sees oneself in full on the board, whatever one hides from the group.
    expect((await board(hidden, 'sections_month'))[0]).toBe('1 Hidden 60');
  });

  it('a goal of juz counts each member who shows what they keep', async () => {
    expect(ok(await api.setGroupGoal(modest.social, group.id, { juz: [30], until: serverDay(30) }))).toBe('forbidden');
    expect(ok(await api.setGroupGoal(owner.social, group.id, { juz: [30, 29, 30], until: serverDay(30) }))).toBe('ok');
    const view = ok(await api.groupView(modest.social, group.id));
    expect(view?.group).toMatchObject({ goalJuz: [29, 30], goalSections: null, goalFrom: serverDay(), goalDate: serverDay(30) });
    const needed = JUZ_SECTIONS[28] + JUZ_SECTIONS[29];
    // Three are counted (the fourth hides what they keep); one has both juz.
    expect(view?.goal).toEqual({ kind: 'juz', needed, counted: 3, done: 1, kept: needed + JUZ_SECTIONS[29] });
  });

  it('a goal of sections adds up what the group kept between two days', async () => {
    expect(ok(await api.setGroupGoal(owner.social, group.id, { sections: 500, from: serverDay(-1), until: serverDay(10) }))).toBe('ok');
    const view = ok(await api.groupView(strong.social, group.id));
    expect(view?.group).toMatchObject({ goalJuz: null, goalSections: 500, goalFrom: serverDay(-1), goalDate: serverDay(10) });
    expect(view?.goal).toEqual({ kind: 'sections', needed: 500, kept: Math.min(60, JUZ_SECTIONS[29] + JUZ_SECTIONS[28]) + JUZ_SECTIONS[29] });
  });

  it('goals it cannot keep are refused; nulls clear it', async () => {
    expect(ok(await api.setGroupGoal(owner.social, group.id, { juz: [31], until: serverDay(5) }))).toBe('bad');
    expect(ok(await api.setGroupGoal(owner.social, group.id, { juz: [1], sections: 5, until: serverDay(5) }))).toBe('bad');
    expect(ok(await api.setGroupGoal(owner.social, group.id, { sections: 5 }))).toBe('bad');
    expect(ok(await api.setGroupGoal(owner.social, group.id, { sections: 5, from: serverDay(5), until: serverDay(1) }))).toBe('bad');
    expect(ok(await api.setGroupGoal(owner.social, group.id, { sections: 0, until: serverDay(5) }))).toBe('bad');
    expect(ok(await api.groupView(owner.social, group.id))?.group.goalSections).toBe(500);
    expect(ok(await api.setGroupGoal(owner.social, group.id, {}))).toBe('ok');
    const view = ok(await api.groupView(owner.social, group.id));
    expect(view?.goal).toBeNull();
    expect(view?.group).toMatchObject({ goalJuz: null, goalSections: null, goalFrom: null, goalDate: null });
  });
});

describe('public groups and the directory', () => {
  const tag = `Dir${Date.now().toString(36)}`;
  let owner: Person;
  let visitor: Person;
  let open: Made;
  let hidden: Made;

  beforeAll(async () => {
    [owner, visitor] = await people('Directory Owner', 'Directory Visitor');
    await shareAll(owner, visitor);
    open = await make(owner, { kind: 'group', name: `${tag} Open 100%`, description: 'Everyone welcome', emblem: 9, colour: 2, public: true });
    hidden = await make(owner, { kind: 'group', name: `${tag} Private` });
  });

  const find = async (who: Person, query: string | null = tag, offset = 0) => {
    const result = ok(await api.publicGroups(who.social, query, offset));
    if (result.status !== 'ok') throw new Error(result.status);
    return result.directory;
  };

  it('lists public groups by name, never private ones, never members', async () => {
    const page = await find(visitor);
    expect(page).toEqual({
      more: false,
      groups: [{ id: open.id, name: `${tag} Open 100%`, emblem: 9, colour: 2, description: 'Everyone welcome', board: 'noor_week', members: 1, joinable: true, full: false, member: false }],
    });
    expect((await find(owner)).groups[0].member).toBe(true);
    expect(ok(await api.groupExtras(owner.social, open.id))?.public).toBe(true);
    expect(ok(await api.myGroupExtras(owner.social)).find((g) => g.id === open.id)?.public).toBe(true);
    // What the server sends has no member in it at all.
    const raw = await visitor.client.rpc('public_groups', { p_query: tag, p_offset: 0 });
    expect(JSON.stringify(raw.data)).not.toMatch(/Directory Owner|handle|display_name/);
  });

  it('search is by the words typed, any case, never as a pattern', async () => {
    expect((await find(visitor, `${tag.toLowerCase()} OPEN`)).groups.map((g) => g.id)).toEqual([open.id]);
    expect((await find(visitor, '100%')).groups.map((g) => g.id)).toContain(open.id);
    expect((await find(visitor, `${tag} Open 1_0`)).groups).toEqual([]);
    expect((await find(visitor, `${tag}%Open`)).groups).toEqual([]);
    expect((await find(visitor, 'no group is called this')).groups).toEqual([]);
    // No query: everything public, this one among them.
    expect((await find(visitor, null)).groups.length).toBeGreaterThan(0);
  });

  it('joined without a code; a private group, a class and a missing one are all “not found”', async () => {
    const teacher = await person('Directory Teacher');
    const cls = await make(teacher, { kind: 'class', name: `${tag} Class` });
    expect(ok(await api.joinPublicGroup(visitor.social, hidden.id))).toEqual({ status: 'not_found' });
    expect(ok(await api.joinPublicGroup(visitor.social, cls.id))).toEqual({ status: 'not_found' });
    expect(ok(await api.joinPublicGroup(visitor.social, '00000000-0000-4000-8000-00000000dead'))).toEqual({ status: 'not_found' });
    expect(ok(await api.joinPublicGroup(visitor.social, open.id))).toEqual({ status: 'joined', id: open.id, kind: 'group', name: `${tag} Open 100%` });
    expect(ok(await api.joinPublicGroup(visitor.social, open.id))).toEqual({ status: 'member', id: open.id });
    expect((await find(visitor)).groups[0]).toMatchObject({ members: 2, member: true });
    const quiet = await person('Directory Not Sharing');
    expect(ok(await api.joinPublicGroup(quiet.social, open.id))).toEqual({ status: 'sharing_off' });
    // Someone who does not share may still look.
    expect((await find(quiet)).groups).toHaveLength(1);
  });

  it('closed shows as not joinable; a banned person neither sees it nor joins', async () => {
    const [shut, banned] = await people('Directory Shut Out', 'Directory Banned');
    await shareAll(shut, banned);
    expect(ok(await api.joinPublicGroup(banned.social, open.id)).status).toBe('joined');
    expect(ok(await api.removeMember(owner.social, open.id, banned.id))).toBe('ok');
    expect((await find(banned)).groups).toEqual([]);
    expect(ok(await api.joinPublicGroup(banned.social, open.id))).toEqual({ status: 'not_found' });
    expect(ok(await api.updateGroup(owner.social, open.id, { joining_open: false }))).toBe('ok');
    expect((await find(shut)).groups[0]).toMatchObject({ joinable: false, full: false });
    expect(ok(await api.joinPublicGroup(shut.social, open.id))).toEqual({ status: 'closed' });
    expect(ok(await api.updateGroup(owner.social, open.id, { joining_open: true }))).toBe('ok');
  });

  it('only the owner makes it private or public; private again, it leaves the directory and keeps its members', async () => {
    expect(ok(await api.setGroupVisibility(visitor.social, open.id, false))).toBe('forbidden');
    expect(ok(await api.setGroupVisibility(owner.social, open.id, false))).toBe('ok');
    expect((await find(visitor)).groups).toEqual([]);
    expect(ok(await api.groupExtras(visitor.social, open.id))?.public).toBe(false);
    expect(ok(await api.groupView(visitor.social, open.id))?.members).toHaveLength(2);
    const late = await person('Directory Late');
    await share(late);
    expect(ok(await api.joinPublicGroup(late.social, open.id))).toEqual({ status: 'not_found' });
    expect(ok(await api.setGroupVisibility(owner.social, open.id, true))).toBe('ok');
    expect((await find(late)).groups).toHaveLength(1);
    const teacher = await person('Visibility Teacher');
    const cls = await make(teacher, { kind: 'class', name: 'Never public' });
    expect(ok(await api.setGroupVisibility(teacher.social, cls.id, true))).toBe('bad');
    expect(ok(await api.setGroupVisibility(teacher.social, cls.id, false))).toBe('ok');
  });

  it('a public group holds two hundred', async () => {
    const [o, last, late] = await people('Big Owner', 'Two Hundredth', 'Two Hundred First');
    await shareAll(o, last, late);
    const big = await make(o, { kind: 'group', name: `${tag} Big`, public: true });
    fill(big.id, LIMITS.publicGroupMembers - 2);
    expect(ok(await api.joinPublicGroup(last.social, big.id)).status).toBe('joined');
    expect(ok(await api.joinPublicGroup(late.social, big.id))).toEqual({ status: 'full' });
    expect(ok(await api.joinGroup(late.social, big.code))).toEqual({ status: 'full' });
    const listed = (await find(late)).groups;
    // Most members first.
    expect(listed[0]).toMatchObject({ id: big.id, members: LIMITS.publicGroupMembers, full: true, joinable: false });
    // The whole group still decodes: two hundred members, each one read.
    expect(ok(await api.groupView(last.social, big.id))?.members).toHaveLength(LIMITS.publicGroupMembers);
    // Made private at two hundred, it keeps them all.
    expect(ok(await api.setGroupVisibility(o.social, big.id, false))).toBe('ok');
    expect(ok(await api.groupView(o.social, big.id))?.members).toHaveLength(LIMITS.publicGroupMembers);
  });

  it('twenty a page, and a next page when there is one', async () => {
    const pageTag = `Page${Date.now().toString(36)}`;
    admin(`insert into public.groups (kind, name, visibility) select 'group', '${pageTag} ' || lpad(n::text, 2, '0'), 'public' from generate_series(1, 45) n`);
    admin(`insert into public.group_members (group_id, user_id, role) select id, '${owner.id}', 'member' from public.groups where name like '${pageTag} 0%' limit 3`);
    const first = await find(visitor, pageTag);
    expect(first.groups).toHaveLength(20);
    expect(first.more).toBe(true);
    const second = await find(visitor, pageTag, 20);
    expect(second.groups).toHaveLength(20);
    expect(second.more).toBe(true);
    const third = await find(visitor, pageTag, 40);
    expect(third.groups).toHaveLength(5);
    expect(third.more).toBe(false);
    const all = [...first.groups, ...second.groups, ...third.groups];
    expect(new Set(all.map((g) => g.id)).size).toBe(45);
    // Those with a member come before the empty ones; then by name.
    expect(all.slice(0, 3).every((g) => g.members === 1)).toBe(true);
    expect(all.slice(3).map((g) => g.name)).toEqual([...all.slice(3).map((g) => g.name)].sort());
  });

  it('a public group can be reported from the directory; a private one cannot', async () => {
    const reporter = await person('Directory Reporter');
    expect(ok(await api.reportPublicGroup(reporter.social, open.id, 'spam', 'selling things'))).toBe('ok');
    expect(ok(await api.reportPublicGroup(reporter.social, hidden.id, 'spam'))).toBe('forbidden');
    expect(ok(await api.reportPublicGroup(reporter.social, open.id, 'nonsense' as never))).toBe('bad');
    expect(admin(`select reason || ':' || note || ':' || target_name from public.reports where reporter = '${reporter.id}'`)).toBe(`spam:selling things:${tag} Open 100%`);
  });

  it('a hundred and twenty pages an hour, then “limited”', async () => {
    const a = await person('Directory Scraper');
    admin(`insert into public.rate_events (user_id, action) select '${a.id}', 'directory' from generate_series(1, 120)`);
    expect(ok(await api.publicGroups(a.social))).toEqual({ status: 'limited' });
  });
});
