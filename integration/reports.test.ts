/**
 * Reports and blocks across everything: who may report whom and for what, the
 * day's limit shared by every way of reporting, that no one can read a report,
 * and what a block hides wherever two people meet.
 */
import { deleteAccountRow, saveProfile } from '@/lib/account-api';
import * as api from '@/lib/social/api';
import { LIMITS } from '@/lib/social/types';
import { REPORT_REASONS } from '@/lib/social/words';

import { admin, ok, people, person } from './harness';
import { befriend, shareAll, upload } from './scene';

const reportsBy = (id: string) => JSON.parse(admin(`select coalesce(json_agg(json_build_object('reason', reason, 'note', note, 'name', target_name, 'user', target_user, 'group', target_group) order by created_at), '[]') from public.reports where reporter = '${id}'`)) as { reason: string; note: string | null; name: string; user: string | null; group: string | null }[];
const forget = (id: string) => admin(`delete from public.rate_events where user_id = '${id}' and action = 'report'`);

describe('reporting', () => {
  it('a person one can see, for every reason the sheet offers', async () => {
    const [me, friend] = await people('Reporter', 'Reported Friend');
    await shareAll(me, friend);
    await befriend(me, friend);
    for (const reason of REPORT_REASONS) expect(`${reason}: ${ok(await api.report(me.social, { user: friend.id }, reason))}`).toBe(`${reason}: ok`);
    const filed = reportsBy(me.id);
    expect(filed.map((r) => r.reason)).toEqual([...REPORT_REASONS]);
    expect(filed[0]).toMatchObject({ user: friend.id, group: null, name: `Reported Friend @${friend.profile.handle}` });
    expect(ok(await api.report(me.social, { user: friend.id }, 'nonsense' as never))).toBe('bad');
  });

  it('keeps the name as it was when reported, whatever it is changed to', async () => {
    const [me, friend] = await people('Name Reporter', 'Offensive Name');
    await shareAll(me, friend);
    await befriend(me, friend);
    expect(ok(await api.report(me.social, { user: friend.id }, 'name', '  It was\tworse before  '))).toBe('ok');
    expect((await saveProfile(friend.client, friend.id, { displayName: 'Innocent Now' })).result.status).toBe('ok');
    expect(reportsBy(me.id)).toEqual([{ reason: 'name', note: 'It was worse before', name: `Offensive Name @${friend.profile.handle}`, user: friend.id, group: null }]);
  });

  it('someone who sent a request can be reported; a stranger and oneself cannot', async () => {
    const [me, asker, stranger] = await people('Careful', 'Unwanted Asker', 'Report Stranger');
    await shareAll(me, asker);
    expect(ok(await api.sendFriendRequest(asker.social, me.id))).toBe('sent');
    expect(ok(await api.report(me.social, { user: asker.id }, 'harassment'))).toBe('ok');
    expect(ok(await api.report(me.social, { user: stranger.id }, 'spam'))).toBe('forbidden');
    expect(ok(await api.report(me.social, { user: me.id }, 'spam'))).toBe('forbidden');
    expect(ok(await api.report(me.social, { user: '00000000-0000-4000-8000-00000000dead' }, 'spam'))).toBe('forbidden');
  });

  it('someone one has blocked can still be reported', async () => {
    const [me, pest] = await people('Blocked Then Reported', 'A Pest');
    await shareAll(me, pest);
    await befriend(me, pest);
    expect(ok(await api.blockUser(me.social, pest.id))).toBe('ok');
    expect(ok(await api.report(me.social, { user: pest.id }, 'harassment'))).toBe('ok');
    // The blocked person cannot report back: they no longer see the blocker.
    expect(ok(await api.report(pest.social, { user: me.id }, 'spam'))).toBe('forbidden');
  });

  it('a group or class one is in; not one one is not', async () => {
    const [owner, member, outsider] = await people('Reported Owner', 'Reporting Member', 'Reporting Outsider');
    await shareAll(owner, member);
    const group = ok(await api.createGroup(owner.social, { kind: 'group', name: 'Reported group' }));
    const cls = ok(await api.createGroup(owner.social, { kind: 'class', name: 'Reported class' }));
    if (group.status !== 'ok' || cls.status !== 'ok') throw new Error('make');
    for (const g of [group, cls]) expect(ok(await api.joinGroup(member.social, g.code)).status).toBe('joined');
    for (const reason of REPORT_REASONS) expect(`${reason}: ${ok(await api.report(member.social, { group: group.id }, reason))}`).toBe(`${reason}: ok`);
    expect(ok(await api.report(member.social, { group: cls.id }, 'other', 'x'.repeat(600)))).toBe('ok');
    const filed = reportsBy(member.id);
    expect(filed).toHaveLength(8);
    expect(filed[0]).toMatchObject({ group: group.id, user: null, name: 'Reported group' });
    expect(filed[7].note).toHaveLength(LIMITS.reportNoteLength);
    expect(ok(await api.report(outsider.social, { group: group.id }, 'spam'))).toBe('forbidden');
  });

  it('a public group from the directory, for every reason the sheet offers', async () => {
    const [owner, visitor] = await people('Public Reported Owner', 'Directory Report Visitor');
    await shareAll(owner);
    const group = ok(await api.createGroup(owner.social, { kind: 'group', name: 'Public reported', public: true }));
    if (group.status !== 'ok') throw new Error(group.status);
    for (const reason of REPORT_REASONS) expect(`${reason}: ${ok(await api.reportPublicGroup(visitor.social, group.id, reason))}`).toBe(`${reason}: ok`);
    expect(reportsBy(visitor.id)).toHaveLength(REPORT_REASONS.length);
  });

  it('ten a day across every way of reporting, then “limited”', async () => {
    const [owner, me] = await people('Limit Target', 'Limit Reporter');
    await shareAll(owner, me);
    const group = ok(await api.createGroup(owner.social, { kind: 'group', name: 'Limit group', public: true }));
    if (group.status !== 'ok') throw new Error(group.status);
    expect(ok(await api.joinPublicGroup(me.social, group.id)).status).toBe('joined');
    const post = ok(await api.postAnnouncement(owner.social, group.id, 'Something'));
    if (post.status !== 'ok') throw new Error(post.status);
    const ways = [
      () => api.report(me.social, { user: owner.id }, 'spam'),
      () => api.report(me.social, { group: group.id }, 'spam'),
      () => api.reportPublicGroup(me.social, group.id, 'spam'),
      () => api.reportAnnouncement(me.social, post.id, 'spam'),
    ];
    for (let i = 0; i < 10; i++) expect(ok(await ways[i % 4]())).toBe('ok');
    for (const way of ways) expect(ok(await way())).toBe('limited');
    expect(reportsBy(me.id)).toHaveLength(10);
    forget(me.id);
    expect(ok(await ways[0]())).toBe('ok');
  });

  it('nobody can read, change or file a report around the functions', async () => {
    const [me, friend] = await people('Report Reader', 'Report Subject');
    await shareAll(me, friend);
    await befriend(me, friend);
    expect(ok(await api.report(me.social, { user: friend.id }, 'spam'))).toBe('ok');
    for (const who of [me, friend]) {
      expect((await who.client.from('reports').select('*')).error?.code).toBe('42501');
      expect((await who.client.from('reports').insert({ reason: 'spam', target_user: friend.id })).error?.code).toBe('42501');
      expect((await who.client.from('reports').delete().eq('reporter', me.id)).error?.code).toBe('42501');
    }
    // Nor the owner's own tools for them.
    for (const fn of ['claim_report_alerts', 'confirm_report_alerts', 'release_report_alerts']) {
      const answer = await me.client.rpc(fn, {});
      expect(`${fn}: ${answer.error ? 'refused' : 'answered'}`).toBe(`${fn}: refused`);
    }
    expect(reportsBy(me.id)).toHaveLength(1);
  });

  it('the server’s own tables give a signed-in person nothing: Apple’s tokens, the blocked words, the rate log', async () => {
    const me = await person('Curious About The Server');
    admin(`insert into public.apple_tokens (user_id, refresh_token, client_id) values ('${me.id}', 'secret-refresh-token', 'com.hudhudapp.app')`);
    for (const table of ['apple_tokens', 'blocked_terms', 'rate_events', 'group_codes', 'group_bans', 'group_khatms', 'group_khatm_juz', 'group_announcements', 'group_announcement_reads']) {
      const read = await me.client.from(table).select('*');
      expect(`${table}: ${read.error?.code ?? JSON.stringify(read.data)}`).toBe(`${table}: 42501`);
    }
    // Even their own Apple token is not theirs to read, change or remove through the API.
    expect((await me.client.from('apple_tokens').update({ refresh_token: 'x' }).eq('user_id', me.id)).error?.code).toBe('42501');
    expect((await me.client.from('apple_tokens').delete().eq('user_id', me.id)).error?.code).toBe('42501');
    expect(admin(`select refresh_token from public.apple_tokens where user_id = '${me.id}'`)).toBe('secret-refresh-token');
    // It goes with the account.
    expect(await deleteAccountRow(me.client)).toEqual({ status: 'ok' });
    expect(admin(`select count(*) from public.apple_tokens where user_id = '${me.id}'`)).toBe('0');
  });
});

describe('a block, everywhere two people meet', () => {
  it('hides each from the other in a class’s weekly report and board, and gives no way round', async () => {
    const [teacher, student] = await people('Blocking Teacher', 'Blocked Student');
    await shareAll(student);
    const cls = ok(await api.createGroup(teacher.social, { kind: 'class', name: 'Block class' }));
    if (cls.status !== 'ok') throw new Error(cls.status);
    expect(ok(await api.joinGroup(student.social, cls.code)).status).toBe('joined');
    await upload(student, { recited: [50], over: { forTeacher: true, plan: [{ done: true, minutes: 12 }] } });
    expect(ok(await api.classWeek(teacher.social, cls.id))?.students.get(student.id)).toHaveLength(1);
    expect(ok(await api.groupView(teacher.social, cls.id))?.members.find((m) => m.profile.id === student.id)?.summary).not.toBeNull();

    expect(ok(await api.blockUser(student.social, teacher.id))).toBe('ok');
    expect(ok(await api.classWeek(teacher.social, cls.id))?.students.get(student.id)).toEqual([]);
    const row = ok(await api.groupView(teacher.social, cls.id))?.members.find((m) => m.profile.id === student.id);
    expect(row?.summary).toBeNull();
    expect(row?.metric).toBeNull();
    // Only the blocker's list knows; the other side sees no "blocked" entry.
    expect(ok(await api.friendsView(teacher.social)).blocked).toEqual([]);
    expect(ok(await api.friendsView(student.social)).blocked.map((c) => c.id)).toEqual([teacher.id]);
    // The blocked side cannot lift it.
    expect(ok(await api.unblockUser(teacher.social, student.id))).toBe('ok');
    expect(ok(await api.classWeek(teacher.social, cls.id))?.students.get(student.id)).toEqual([]);
  });

  it('a thousand blocks, then “limited”', async () => {
    const [me, last] = await people('Blocks Everyone', 'One More');
    admin(`with made as (insert into auth.users (id) select gen_random_uuid() from generate_series(1, 1000) returning id)
           insert into public.blocks (blocker, blocked) select '${me.id}', id from made`);
    expect(ok(await api.blockUser(me.social, last.id))).toBe('limited');
    expect(ok(await api.friendsView(me.social)).blocked).toHaveLength(1000);
  });

  it('survives neither account: deleting either side clears it', async () => {
    const [me, other] = await people('Blocker Leaving', 'Blocked Staying');
    expect(ok(await api.blockUser(me.social, other.id))).toBe('ok');
    expect(await deleteAccountRow(me.client)).toEqual({ status: 'ok' });
    expect(admin(`select count(*) from public.blocks where blocked = '${other.id}'`)).toBe('0');
    const third = await person('After The Block');
    expect(ok(await api.findProfile(third.social, other.profile.handle)).status).toBe('ok');
  });
});
