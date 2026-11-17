/**
 * Profiles through lib/account-api, as state/account.tsx calls it: made by the
 * sign-up trigger, read, renamed, handles checked and taken, refusals in the
 * words the screens show, and the account deleted with everything under it.
 */
import { ART_AVATARS, AVATAR_COUNT, avatarColour, FALLBACK_AVATAR, HANDLE_PROBLEM_TEXT, handleProblem, MESSAGES, NAME_MAX, RESERVED_HANDLES } from '@/lib/account';
import { checkHandle, deleteAccountRow, fetchProfile, keepFirstName, saveProfile } from '@/lib/account-api';
import { putBackup } from '@/lib/backup-api';
import * as api from '@/lib/social/api';

import { admin, clientWith, ok, people, person } from './harness';
import { befriend, shareAll, upload } from './scene';

describe('a new account', () => {
  it('takes its name from the provider and gets a handle made from it', async () => {
    const a = await person('Yusuf Ali');
    expect(a.profile).toMatchObject({ id: a.id, displayName: 'Yusuf Ali', photo: null });
    // The first avatar is the person's initial on a colour the server picks from their id: the same one every time.
    expect(a.profile.avatar).toBeGreaterThanOrEqual(ART_AVATARS);
    expect(avatarColour(a.profile.avatar)).not.toBeNull();
    expect(admin(`select public.default_avatar('${a.id}')`)).toBe(String(a.profile.avatar));
    expect(a.profile.handle).toMatch(/^yusufali\d{4}$/);
    expect(handleProblem(a.profile.handle)).toBeNull();
    expect(Date.parse(a.profile.createdAt)).toBeGreaterThan(Date.now() - 60_000);
  });

  it('a name with no Latin letters becomes reciterNNNN, the name itself kept', async () => {
    const a = await person('مريم');
    expect(a.profile.displayName).toBe('مريم');
    expect(a.profile.handle).toMatch(/^reciter\d{4}$/);
  });

  it('a name the language filter refuses starts blank, and the account is still made', async () => {
    const a = await person('fuck this');
    expect(a.profile.displayName).toBe('');
    expect(handleProblem(a.profile.handle)).toBeNull();
    expect(a.profile.handle).not.toMatch(/fuck/);
  });

  it('a long provider name is cut to what a profile holds', async () => {
    const a = await person('A'.repeat(60));
    expect([...a.profile.displayName]).toHaveLength(NAME_MAX);
  });

  it('a name saved from Apple’s first authorisation fills a blank profile only', async () => {
    const blank = await person('');
    expect(blank.profile.displayName).toBe('');
    await keepFirstName(blank.client, blank.id, 'Fatima Noor');
    expect(ok2(await fetchProfile(blank.client, blank.id)).displayName).toBe('Fatima Noor');
    await keepFirstName(blank.client, blank.id, 'Someone Else');
    expect(ok2(await fetchProfile(blank.client, blank.id)).displayName).toBe('Fatima Noor');
  });
});

function ok2(loaded: Awaited<ReturnType<typeof fetchProfile>>) {
  if (!loaded.ok || !loaded.profile) throw new Error('no profile');
  return loaded.profile;
}

describe('handles', () => {
  it('the phone’s rules and the database’s agree on every candidate', () => {
    const candidates = [
      'abc', 'ab', 'a', '', 'abcdefghijklmnopqrst', 'abcdefghijklmnopqrstu', 'maryam_1', 'maryam_', '_maryam', '1maryam', 'maryam1',
      'Maryam', 'mar yam', 'mar-yam', 'mar.yam', 'maryam!', 'مريم', 'a_b', 'a__b', 'a1', 'ab1', 'x_y_z', 'zz9', 'q2w', 'user_name_here_ok',
      ...RESERVED_HANDLES,
      ...RESERVED_HANDLES.map((h) => `${h}1`),
    ];
    const quoted = candidates.map((c) => `'${c.replace(/'/g, "''")}'`).join(', ');
    const server = JSON.parse(admin(`select json_agg(public.is_valid_handle(c) order by ord) from unnest(array[${quoted}]::text[]) with ordinality as t(c, ord)`)) as boolean[];
    const disagree = candidates.filter((c, i) => (handleProblem(c) === null) !== server[i]);
    expect(disagree).toEqual([]);
    expect(server.filter(Boolean).length).toBeGreaterThan(10);
    // The reserved list is the same list.
    const reserved = JSON.parse(admin('select to_json(public.reserved_handles())')) as string[];
    expect([...reserved].sort()).toEqual([...RESERVED_HANDLES].sort());
  });

  it('free, mine, taken and not allowed, each in the screen’s words', async () => {
    const [a, b] = await people('Handle A', 'Handle B');
    const free = `free_${Date.now().toString(36)}`;
    expect(await checkHandle(a.client, free, a.profile.handle)).toEqual({ status: 'ok' });
    expect(await checkHandle(a.client, `@${a.profile.handle.toUpperCase()} `, a.profile.handle)).toEqual({ status: 'mine' });
    // Someone else's: taken, though a stranger's profile row cannot be read.
    expect(ok2(await fetchProfile(b.client, b.id)).handle).toBe(b.profile.handle);
    expect((await fetchProfile(a.client, b.id))).toEqual({ ok: true, profile: null });
    expect(await checkHandle(a.client, b.profile.handle, a.profile.handle)).toEqual({ status: 'bad', message: HANDLE_PROBLEM_TEXT.taken });
    expect(await checkHandle(a.client, 'ab', a.profile.handle)).toEqual({ status: 'bad', message: HANDLE_PROBLEM_TEXT.short });
    expect(await checkHandle(a.client, 'admin', a.profile.handle)).toEqual({ status: 'bad', message: HANDLE_PROBLEM_TEXT.reserved });
  });

  it('checking too often says to wait, not that something broke', async () => {
    const a = await person('Handle Often');
    admin(`insert into public.rate_events (user_id, action) select '${a.id}', 'handle' from generate_series(1, 120)`);
    expect(await checkHandle(a.client, 'anything_free', null)).toEqual({ status: 'bad', message: MESSAGES.rateLimited });
  });
});

describe('editing a profile', () => {
  it('name, handle and avatar are saved and read back', async () => {
    const a = await person('Before');
    const handle = `after_${Date.now().toString(36)}`;
    const saved = await saveProfile(a.client, a.id, { displayName: '  After   The  Edit ', handle: `@${handle.toUpperCase()}`, avatar: AVATAR_COUNT - 1 });
    expect(saved.result).toEqual({ status: 'ok' });
    expect(saved.profile).toMatchObject({ id: a.id, displayName: 'After The Edit', handle, avatar: AVATAR_COUNT - 1 });
    expect(ok2(await fetchProfile(a.client, a.id))).toMatchObject({ displayName: 'After The Edit', handle, avatar: AVATAR_COUNT - 1 });
  });

  it('every avatar the app offers is one the database takes', async () => {
    const a = await person('Avatars');
    for (let avatar = 0; avatar < AVATAR_COUNT; avatar++) {
      const saved = await saveProfile(a.client, a.id, { avatar });
      expect(saved.result).toEqual({ status: 'ok' });
      expect(saved.profile?.avatar).toBe(avatar);
    }
    // One past the end is not sent at all: the phone clamps it.
    expect((await saveProfile(a.client, a.id, { avatar: AVATAR_COUNT })).profile?.avatar).toBe(FALLBACK_AVATAR);
    // And the database refuses it from anyone who skips the app.
    const direct = await a.client.from('profiles').update({ avatar: AVATAR_COUNT }).eq('id', a.id);
    expect(direct.error?.code).toBe('23514');
  });

  it('a taken handle says so', async () => {
    const [a, b] = await people('Taker', 'Holder');
    const saved = await saveProfile(a.client, a.id, { handle: b.profile.handle });
    expect(saved.result).toEqual({ status: 'error', message: MESSAGES.taken });
    expect(ok2(await fetchProfile(a.client, a.id)).handle).toBe(a.profile.handle);
  });

  it('the language filter refuses a name or a handle, in its own words', async () => {
    const a = await person('Polite');
    expect((await saveProfile(a.client, a.id, { displayName: 'what the fuck' })).result).toEqual({ status: 'error', message: MESSAGES.language });
    expect((await saveProfile(a.client, a.id, { displayName: 'sh1t happens' })).result).toEqual({ status: 'error', message: MESSAGES.language });
    expect((await saveProfile(a.client, a.id, { displayName: 'كس' })).result).toEqual({ status: 'error', message: MESSAGES.language });
    expect((await saveProfile(a.client, a.id, { handle: 'big_shit_1' })).result).toEqual({ status: 'error', message: MESSAGES.language });
    // Ordinary names that contain a blocked word's letters pass.
    for (const name of ['Hassan', 'Scunthorpe Class', 'Cassandra', 'Dick Van Dyke'.replace('Dick', 'Rick').replace('Dyke', 'Dijk')]) {
      expect((await saveProfile(a.client, a.id, { displayName: name })).result).toEqual({ status: 'ok' });
    }
    expect(ok2(await fetchProfile(a.client, a.id)).handle).toBe(a.profile.handle);
  });

  it('nobody can change someone else’s profile', async () => {
    const [a, b] = await people('Intruder', 'Victim');
    await shareAll(a, b);
    await befriend(a, b);
    // Friends: a can read b's row, and still cannot write it.
    expect(ok2(await fetchProfile(a.client, b.id)).handle).toBe(b.profile.handle);
    const saved = await saveProfile(a.client, b.id, { displayName: 'Changed' });
    expect(saved.result.status).toBe('error');
    expect(ok2(await fetchProfile(b.client, b.id)).displayName).toBe('Victim');
  });

  it('an edit with nothing in it sends nothing', async () => {
    const a = await person('Nothing');
    expect(await saveProfile(a.client, a.id, {})).toEqual({ result: { status: 'ok' }, profile: null });
  });
});

describe('deleting the account', () => {
  it('takes everything of theirs with it, and leaves everyone else whole', async () => {
    const [gone, friend, member] = await people('Going Away', 'Staying Friend', 'Staying Member');
    await shareAll(gone, friend, member);
    await befriend(gone, friend);
    await upload(gone, { recited: [40, 30], streak: 2 });
    const group = ok(await api.createGroup(gone.social, { kind: 'group', name: 'Outlives its owner' }));
    if (group.status !== 'ok') throw new Error(group.status);
    expect(ok(await api.joinGroup(member.social, group.code)).status).toBe('joined');
    expect(ok(await api.myFriendCode(gone.social))).toMatch(/^[A-Z2-9]{10}$/);
    ok(await putBackup(gone.backup, { backup: { app: 'hudhud', v: 1, at: 1, device: 'phone-gone', progress: [], log: [], plans: [], settings: [['onboarded', '1']] }, hash: 'a'.repeat(16), seen: 0, facts: { sections: 0, streak: 0, lastDay: null } }));
    // Reported, too: a report about someone must not stop them leaving.
    expect(ok(await api.report(friend.social, { user: gone.id }, 'name'))).toBe('ok');
    expect(ok(await api.report(member.social, { group: group.id }, 'spam'))).toBe('ok');

    expect(await deleteAccountRow(gone.client)).toEqual({ status: 'ok' });

    for (const table of ['profiles where id', 'share_settings where user_id', 'summaries where user_id', 'daily_activity where user_id', 'backups where user_id', 'friend_codes where user_id', 'group_members where user_id', 'rate_events where user_id']) {
      expect(`${table}: ${admin(`select count(*) from public.${table} = '${gone.id}'`)}`).toBe(`${table}: 0`);
    }
    expect(admin(`select count(*) from auth.users where id = '${gone.id}'`)).toBe('0');
    expect(admin(`select count(*) from public.friendships where low = '${gone.id}' or high = '${gone.id}'`)).toBe('0');
    // The reports outlive the account, with the name they were made about.
    expect(admin(`select count(*) from public.reports where target_name like 'Going Away @%' and target_user is null`)).toBe('1');
    // Their friend's list is simply shorter; the group passed to its remaining member.
    expect(ok(await api.friendsView(friend.social)).friends).toEqual([]);
    const view = ok(await api.groupView(member.social, group.id));
    expect(view?.role).toBe('owner');
    expect(view?.members.map((m) => m.profile.id)).toEqual([member.id]);
    // Their token still verifies (it has not expired) but there is no one behind it.
    expect(await fetchProfile(gone.client, gone.id)).toEqual({ ok: true, profile: null });
    expect(ok(await api.friendsView(gone.social)).friends).toEqual([]);
    expect((await api.setSharing(gone.social)).ok).toBe(false);
  });

  it('the last member of a reported group can delete their account', async () => {
    const [owner, visitor] = await people('Sole Owner', 'Passing Reporter');
    await shareAll(owner, visitor);
    const group = ok(await api.createGroup(owner.social, { kind: 'group', name: 'Reported and public', public: true }));
    if (group.status !== 'ok') throw new Error(group.status);
    expect(ok(await api.reportPublicGroup(visitor.social, group.id, 'spam', 'advertising'))).toBe('ok');
    expect(await deleteAccountRow(owner.client)).toEqual({ status: 'ok' });
    expect(admin(`select count(*) from public.groups where id = '${group.id}'`)).toBe('0');
    expect(admin(`select count(*) from public.reports where target_name = 'Reported and public' and target_group is null`)).toBe('1');
  });

  it('signed out, it is refused', async () => {
    const result = await deleteAccountRow(clientWith(null));
    expect(result.status).toBe('error');
  });
});
