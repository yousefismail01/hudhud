/**
 * Push: the device and settings calls state/push.tsx and lib/push-device make
 * (the same function names and arguments, through the same client), what the
 * triggers queue for whom, and that nothing of the queue is a client's to read.
 *
 * Sending itself (the `push-send` Edge Function, Expo's service, receipts) cannot
 * run here: see supabase/tests/README.md.
 */
import { deleteAccountRow } from '@/lib/account-api';
import { PUSH_DEFAULTS, PUSH_SWITCHES, type PushKind, readPush, readPushSettings, routeOfPush, tokenLooksRight } from '@/lib/push';
import * as api from '@/lib/social/api';

import { admin, ok, people, type Person, person, serverDay } from './harness';
import { shareAll } from './scene';

type Queued = { kind: PushKind; category: string; title: string; body: string; data: unknown; actor: string | null; group: string | null };

/** What is waiting to be sent to a person, oldest first (the scene, read by the database's owner). */
const queued = (who: Person): Queued[] =>
  JSON.parse(admin(`select coalesce(json_agg(json_build_object('kind', kind, 'category', category, 'title', title, 'body', body, 'data', data, 'actor', actor, 'group', group_id) order by created_at, id), '[]') from public.push_outbox where recipient = '${who.id}'`)) as Queued[];
const kinds = (who: Person) => queued(who).map((q) => q.kind);
/** The data as the phone receives it: the sender (supabase/functions/_shared/push.ts) adds its id for the message as `push`. */
const delivered = (data: unknown) => readPush({ ...(data as Record<string, unknown>), push: 'outbox-row-id' });

describe('this phone and its switches', () => {
  it('registers, moves with whoever signs in on it, and is released on sign-out', async () => {
    const [a, b] = await people('Push Phone A', 'Push Phone B');
    expect(tokenLooksRight(a.pushToken)).toBe(true);
    expect(admin(`select count(*) from public.push_devices where user_id = '${a.id}'`)).toBe('1');
    // Registered again: still one.
    expect((await a.client.rpc('register_push_device', { p_token: a.pushToken, p_platform: 'ios', p_version: '1.0.0' })).data).toBe('ok');
    expect(admin(`select count(*) from public.push_devices where user_id = '${a.id}'`)).toBe('1');
    // B signs in on A's phone: the token is B's now, and A gets nothing on it.
    expect((await b.client.rpc('register_push_device', { p_token: a.pushToken, p_platform: 'ios', p_version: '1.0.1' })).data).toBe('ok');
    expect(admin(`select user_id from public.push_devices where token = '${a.pushToken}'`)).toBe(b.id);
    // Only one's own token can be released (lib/push-device on sign-out).
    expect((await a.client.rpc('unregister_push_device', { p_token: a.pushToken })).data).toBe('none');
    expect((await b.client.rpc('unregister_push_device', { p_token: a.pushToken })).data).toBe('ok');
    expect(admin(`select count(*) from public.push_devices where token = '${a.pushToken}'`)).toBe('0');
  });

  it('refuses what is not an Expo token or a platform, as the phone’s own check does', async () => {
    const a = await person('Push Bad Token');
    for (const token of ['not a token', 'ExponentPushToken[short]', 'ExponentPushToken[has spaces in the token]', '']) {
      expect(tokenLooksRight(token)).toBe(false);
      expect((await a.client.rpc('register_push_device', { p_token: token, p_platform: 'ios', p_version: '1' })).data).toBe('bad');
    }
    expect((await a.client.rpc('register_push_device', { p_token: 'ExpoPushToken[abcdefghij_KLMNOP-123]', p_platform: 'web', p_version: '1' })).data).toBe('bad');
    expect(tokenLooksRight('ExpoPushToken[abcdefghij_KLMNOP-123]')).toBe(true);
    expect((await a.client.rpc('register_push_device', { p_token: 'ExpoPushToken[abcdefghij_KLMNOP-123]', p_platform: 'android', p_version: '1' })).data).toBe('ok');
  });

  it('ten devices a person: the one unused longest goes', async () => {
    const a = await person('Push Many Phones');
    for (let i = 0; i < 11; i++) {
      expect((await a.client.rpc('register_push_device', { p_token: `ExponentPushToken[device-number-${String(i).padStart(2, '0')}]`, p_platform: 'ios', p_version: '1' })).data).toBe('ok');
    }
    expect(admin(`select count(*) from public.push_devices where user_id = '${a.id}'`)).toBe('10');
  });

  it('every switch on by default; each goes off and on alone, by the argument the screen sends', async () => {
    const a = await person('Push Switches');
    expect(readPushSettings((await a.client.rpc('my_push_settings')).data)).toEqual(PUSH_DEFAULTS);
    for (const row of PUSH_SWITCHES) {
      const off = await a.client.rpc('set_push_settings', { [row.param]: false });
      expect(off.error).toBeNull();
      expect(readPushSettings(off.data)).toEqual({ ...PUSH_DEFAULTS, [row.key]: false });
      expect(readPushSettings((await a.client.rpc('my_push_settings')).data)).toEqual({ ...PUSH_DEFAULTS, [row.key]: false });
      expect(readPushSettings((await a.client.rpc('set_push_settings', { [row.param]: true })).data)).toEqual(PUSH_DEFAULTS);
    }
  });

  it('the queue, the devices and the switches’ rows are not a client’s to read or write', async () => {
    const a = await person('Push Snoop');
    for (const table of ['push_devices', 'push_settings', 'push_outbox', 'push_tickets']) {
      const read = await a.client.from(table).select('*');
      expect(`${table}: ${read.error?.code ?? JSON.stringify(read.data)}`).toBe(`${table}: 42501`);
    }
    expect((await a.client.from('push_outbox').insert({ recipient: a.id, kind: 'friend', category: 'friends', title: 'x', body: 'y' })).error?.code).toBe('42501');
    for (const fn of ['claim_push', 'finish_push', 'claim_push_receipts', 'finish_push_receipts', 'push_kick']) {
      const answer = await a.client.rpc(fn, {});
      expect(`${fn}: ${answer.error ? 'refused' : 'answered'}`).toBe(`${fn}: refused`);
    }
  });
});

describe('what is queued, for whom', () => {
  it('a friend request, and the yes', async () => {
    const [a, b] = await people('Push Asker', 'Push Asked');
    await shareAll(a, b);
    expect(ok(await api.sendFriendRequest(a.social, b.id))).toBe('sent');
    expect(kinds(b)).toEqual(['friend_request']);
    expect(kinds(a)).toEqual([]);
    const first = queued(b)[0];
    expect(first).toMatchObject({ category: 'friends', actor: a.id, group: null });
    expect(first.body).toContain('Push Asker');
    // The payload opens the right page (lib/push).
    const payload = delivered(first.data);
    expect(readPush(first.data)).toBeNull();
    expect(payload).toMatchObject({ kind: 'friend_request' });
    expect(routeOfPush(payload!)).toMatch(/^\//);
    expect(ok(await api.respondFriendRequest(b.social, a.id, true))).toBe('accepted');
    expect(kinds(a)).toEqual(['friend']);
  });

  it('an announcement: every member but its poster; withdrawn if deleted before it is sent', async () => {
    const [owner, member, quiet] = await people('Push Poster', 'Push Member', 'Push Quiet Member');
    await shareAll(owner, member, quiet);
    const g = ok(await api.createGroup(owner.social, { kind: 'group', name: 'Push group' }));
    if (g.status !== 'ok') throw new Error(g.status);
    for (const p of [member, quiet]) expect(ok(await api.joinGroup(p.social, g.code)).status).toBe('joined');
    expect((await quiet.client.rpc('set_push_settings', { p_announcements: false })).error).toBeNull();
    const post = ok(await api.postAnnouncement(owner.social, g.id, 'Circle after Maghrib today'));
    if (post.status !== 'ok') throw new Error(post.status);
    expect(kinds(member)).toEqual(['announcement']);
    expect(queued(member)[0]).toMatchObject({ category: 'announcements', group: g.id });
    expect(delivered(queued(member)[0].data)).toMatchObject({ kind: 'announcement', group: g.id });
    expect(kinds(owner)).toEqual([]);
    expect(kinds(quiet)).toEqual([]);
    expect(ok(await api.deleteAnnouncement(owner.social, post.id))).toBe('ok');
    expect(admin(`select count(*) from public.push_outbox where recipient = '${member.id}' and state = 'pending'`)).toBe('0');
  });

  it('class work: an assignment to one student or all, and a check', async () => {
    const [teacher, amina, bilal] = await people('Push Teacher', 'Push Amina', 'Push Bilal');
    await shareAll(amina, bilal);
    const c = ok(await api.createGroup(teacher.social, { kind: 'class', name: 'Push class' }));
    if (c.status !== 'ok') throw new Error(c.status);
    for (const p of [amina, bilal]) expect(ok(await api.joinGroup(p.social, c.code)).status).toBe('joined');
    expect(ok(await api.createAssignment(teacher.social, c.id, { student: amina.id, review: { start: 1, end: 7 } })).status).toBe('ok');
    expect(kinds(amina)).toEqual(['assignment']);
    expect(kinds(bilal)).toEqual([]);
    expect(ok(await api.createAssignment(teacher.social, c.id, { student: null, memorize: { start: 5673, end: 5682 } })).status).toBe('ok');
    expect(kinds(amina)).toEqual(['assignment', 'assignment']);
    expect(kinds(bilal)).toEqual(['assignment']);
    expect(kinds(teacher)).toEqual([]);
    expect(ok(await api.recordCheck(teacher.social, c.id, { student: bilal.id, day: serverDay(), start: 1, end: 7, rating: 'solid' })).status).toBe('ok');
    expect(kinds(bilal)).toEqual(['assignment', 'check']);
    expect(delivered(queued(bilal)[1].data)).toMatchObject({ kind: 'check', group: c.id, in: 'class' });
    // A teacher's note never rides in a push.
    expect(ok(await api.recordCheck(teacher.social, c.id, { student: amina.id, day: serverDay(), start: 1, end: 7, rating: 'weak', note: 'Private words for Amina' })).status).toBe('ok');
    expect(JSON.stringify(queued(amina))).not.toContain('Private words');
  });

  it('a khatm juz given to someone; not one they took themselves', async () => {
    const [owner, reader] = await people('Push Khatm Owner', 'Push Khatm Reader');
    await shareAll(owner, reader);
    const g = ok(await api.createGroup(owner.social, { kind: 'group', name: 'Push khatm' }));
    if (g.status !== 'ok') throw new Error(g.status);
    expect(ok(await api.joinGroup(reader.social, g.code)).status).toBe('joined');
    const k = ok(await api.startGroupKhatm(owner.social, g.id));
    if (k.status !== 'ok') throw new Error(k.status);
    expect(ok(await api.claimKhatmJuz(reader.social, k.id, 1))).toBe('ok');
    expect(kinds(reader)).toEqual([]);
    expect(ok(await api.assignKhatmJuz(owner.social, k.id, 2, reader.id))).toBe('ok');
    expect(kinds(reader)).toEqual(['khatm_juz']);
    expect(delivered(queued(reader)[0].data)).toMatchObject({ kind: 'khatm_juz', group: g.id });
    // Shared out: the rest of the juz handed over at once, and still the one push waiting for this khatm.
    expect(ok(await api.shareOutKhatm(owner.social, k.id))).toBe('ok');
    expect(Number(admin(`select count(*) from public.group_khatm_juz where khatm_id = '${k.id}' and user_id = '${reader.id}'`))).toBeGreaterThan(2);
    expect(kinds(reader)).toEqual(['khatm_juz']);
    expect(kinds(owner)).toEqual([]);
  });

  it('nothing across a block, nothing to a phone signed out, and the queue goes with the account', async () => {
    const [a, b, c] = await people('Push Blocker', 'Push Blocked', 'Push Signed Out');
    await shareAll(a, b, c);
    expect(ok(await api.blockUser(a.social, b.id))).toBe('ok');
    expect(ok(await api.sendFriendRequest(b.social, a.id))).toBe('unavailable');
    expect(kinds(a)).toEqual([]);
    expect((await c.client.rpc('unregister_push_device', { p_token: c.pushToken })).data).toBe('ok');
    expect(ok(await api.sendFriendRequest(a.social, c.id))).toBe('sent');
    expect(kinds(c)).toEqual([]);
    expect(ok(await api.sendFriendRequest(c.social, a.id))).toBe('accepted');
    expect(kinds(a)).toEqual(['friend']);
    expect(await deleteAccountRow(a.client)).toEqual({ status: 'ok' });
    expect(admin(`select count(*) from public.push_outbox where recipient = '${a.id}' or actor = '${a.id}'`)).toBe('0');
    expect(admin(`select count(*) from public.push_devices where user_id = '${a.id}'`)).toBe('0');
  });
});
