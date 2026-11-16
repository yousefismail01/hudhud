/**
 * Profile photos, the database side: the row that says a person shows a photo
 * and its version, and which viewers are handed that version on a card.
 *
 * There is no Storage server here, so the file itself is stood in for by the
 * row Storage would write in storage.objects (put there by the database's
 * owner, as the service does). What cannot be run locally is listed in
 * supabase/tests/README.md: the upload, the bucket's size and type limits, and
 * reading the bytes through Storage under its policies (those policies are
 * attacked directly in supabase/tests/photo_test.sql).
 */
import { MESSAGES } from '@/lib/account';
import { deleteAccountRow, fetchProfile, hidePhoto, showPhoto } from '@/lib/account-api';
import { photoOf, photoPath, photoSource } from '@/lib/photo';
import * as api from '@/lib/social/api';

import { admin, ok, people, type Person, person } from './harness';
import { befriend, shareAll } from './scene';

/** What the Storage service does on an upload to avatars/<id>/photo.jpg. */
function uploaded(who: Person): void {
  admin(`insert into storage.objects (bucket_id, name, owner_id) values ('avatars', '${photoPath(who.id)}', '${who.id}') on conflict (bucket_id, name) do update set created_at = now()`);
}

const mine = async (who: Person) => {
  const loaded = await fetchProfile(who.client, who.id);
  if (!loaded.ok || !loaded.profile) throw new Error('no profile');
  return loaded.profile.photo;
};

describe('showing and removing a photo', () => {
  it('with no file uploaded there is nothing to show', async () => {
    const a = await person('No File');
    expect(await showPhoto(a.client)).toEqual({ result: { status: 'error', message: MESSAGES.photo }, version: null });
    expect(await mine(a)).toBeNull();
  });

  it('after the upload: a version, which the profile then carries and a new upload raises', async () => {
    const a = await person('Has Photo');
    uploaded(a);
    const first = await showPhoto(a.client);
    expect(first.result).toEqual({ status: 'ok' });
    expect(first.version).toBeGreaterThan(1_700_000_000);
    expect(await mine(a)).toBe(first.version);
    uploaded(a);
    const second = await showPhoto(a.client);
    expect(second.version).toBeGreaterThan(first.version!);
    expect(await mine(a)).toBe(second.version);
    // The address the app builds is in the path the database expects, and nowhere else.
    expect(admin(`select public.photo_path('${a.id}')`)).toBe(photoPath(a.id));
    const source = photoSource({ url: 'https://project.example', key: 'k' }, photoOf({ id: a.id, photo: second.version }), 'token');
    expect(source?.uri).toBe(`https://project.example/storage/v1/object/authenticated/avatars/${a.id}/photo.jpg`);
  });

  it('removing it takes the row and the object’s row', async () => {
    const a = await person('Removes Photo');
    uploaded(a);
    expect((await showPhoto(a.client)).result.status).toBe('ok');
    expect(await hidePhoto(a.client)).toEqual({ status: 'ok' });
    expect(await mine(a)).toBeNull();
    expect(admin(`select count(*) from storage.objects where name = '${photoPath(a.id)}'`)).toBe('0');
    // Again is not an error.
    expect(await hidePhoto(a.client)).toEqual({ status: 'ok' });
  });

  it('twenty changes a day, then “wait”', async () => {
    const a = await person('Changes Photo Often');
    uploaded(a);
    admin(`insert into public.rate_events (user_id, action) select '${a.id}', 'photo' from generate_series(1, 20)`);
    expect(await showPhoto(a.client)).toEqual({ result: { status: 'error', message: MESSAGES.rateLimited }, version: null });
  });

  it('nobody writes the row around the function, or reads another’s', async () => {
    const [a, b] = await people('Photo Row Owner', 'Photo Row Snoop');
    uploaded(a);
    expect((await showPhoto(a.client)).result.status).toBe('ok');
    expect((await b.client.from('profile_photos').select('*').eq('user_id', a.id)).data).toEqual([]);
    expect((await b.client.from('profile_photos').insert({ user_id: b.id, version: 5 })).error?.code).toBe('42501');
    expect((await a.client.from('profile_photos').update({ version: 1 }).eq('user_id', a.id)).error?.code).toBe('42501');
    // The owner's tool for a reported photo is not the app's to call.
    expect((await b.client.rpc('admin_clear_photo', { p_handle: a.profile.handle })).error).not.toBeNull();
    expect(await mine(a)).not.toBeNull();
  });
});

describe('who is handed the photo on a card', () => {
  let me: Person;
  let friend: Person;
  let groupmate: Person;
  let classmate: Person;
  let teacher: Person;
  let asker: Person;
  let groupId: string;
  let classId: string;
  let version: number;

  beforeAll(async () => {
    [me, friend, groupmate, classmate, teacher, asker] = await people('Photographed', 'Photo Friend', 'Photo Groupmate', 'Photo Classmate', 'Photo Teacher', 'Photo Asker');
    await shareAll(me, friend, groupmate, classmate, asker);
    await befriend(me, friend);
    const group = ok(await api.createGroup(me.social, { kind: 'group', name: 'Photo group' }));
    const cls = ok(await api.createGroup(teacher.social, { kind: 'class', name: 'Photo class' }));
    if (group.status !== 'ok' || cls.status !== 'ok') throw new Error('make');
    groupId = group.id;
    classId = cls.id;
    expect(ok(await api.joinGroup(groupmate.social, group.code)).status).toBe('joined');
    for (const p of [me, classmate]) expect(ok(await api.joinGroup(p.social, cls.code)).status).toBe('joined');
    expect(ok(await api.updateGroup(teacher.social, classId, { peers_visible: true }))).toBe('ok');
    expect(ok(await api.sendFriendRequest(asker.social, me.id))).toBe('sent');
    uploaded(me);
    version = (await showPhoto(me.client)).version!;
  });

  const inGroup = async (viewer: Person, group: string) => ok(await api.groupView(viewer.social, group))?.members.find((m) => m.profile.id === me.id)?.profile;

  it('a friend, and a member of a plain group', async () => {
    expect(ok(await api.friendsView(friend.social)).friends[0].profile).toMatchObject({ id: me.id, photo: version });
    expect(await inGroup(groupmate, groupId)).toMatchObject({ id: me.id, photo: version });
    expect(photoOf((await inGroup(groupmate, groupId))!)).toEqual({ id: me.id, version });
  });

  it('never in a class: not classmates, not the teacher', async () => {
    expect(await inGroup(classmate, classId)).toMatchObject({ id: me.id, photo: null });
    expect(await inGroup(teacher, classId)).toMatchObject({ id: me.id, photo: null });
    // And the server does not send it there at all (the decoder's own strip is the second lock).
    const raw = await teacher.client.rpc('group_view', { p_group: classId });
    expect(JSON.stringify(raw.data)).not.toContain('"photo"');
  });

  it('not on a request, a lookup by handle, an add-me code, a banned list or a khatm', async () => {
    expect(ok(await api.friendsView(me.social)).incoming[0].profile.photo).toBeNull();
    uploaded(asker);
    expect((await showPhoto(asker.client)).result.status).toBe('ok');
    expect(ok(await api.friendsView(me.social)).incoming[0].profile).toMatchObject({ id: asker.id, photo: null });
    const found = ok(await api.findProfile(groupmate.social, me.profile.handle));
    expect(found.status === 'ok' && found.profile.photo).toBeNull();
    const code = ok(await api.myFriendCode(me.social));
    expect(ok(await api.redeemFriendCode(groupmate.social, code)).profile?.photo).toBeNull();
    const khatm = ok(await api.startGroupKhatm(me.social, groupId));
    if (khatm.status !== 'ok') throw new Error(khatm.status);
    expect(ok(await api.claimKhatmJuz(me.social, khatm.id, 1))).toBe('ok');
    expect(ok(await api.groupKhatmView(groupmate.social, groupId))?.open?.juz[0].who).toMatchObject({ id: me.id, photo: null });
  });

  it('not to a member who is blocked, either way', async () => {
    expect(ok(await api.blockUser(groupmate.social, me.id))).toBe('ok');
    expect(await inGroup(groupmate, groupId)).toMatchObject({ id: me.id, photo: null });
    expect(ok(await api.unblockUser(groupmate.social, me.id))).toBe('ok');
    expect(ok(await api.blockUser(me.social, groupmate.id))).toBe('ok');
    expect(await inGroup(groupmate, groupId)).toMatchObject({ id: me.id, photo: null });
    expect(ok(await api.unblockUser(me.social, groupmate.id))).toBe('ok');
    expect(await inGroup(groupmate, groupId)).toMatchObject({ photo: version });
  });

  it('removed, it is gone from every card at once', async () => {
    expect(await hidePhoto(me.client)).toEqual({ status: 'ok' });
    expect(ok(await api.friendsView(friend.social)).friends[0].profile.photo).toBeNull();
    expect((await inGroup(groupmate, groupId))?.photo).toBeNull();
  });

  it('deleting the account takes the photo’s row and the object’s row', async () => {
    uploaded(me);
    expect((await showPhoto(me.client)).result.status).toBe('ok');
    expect(await deleteAccountRow(me.client)).toEqual({ status: 'ok' });
    expect(admin(`select count(*) from public.profile_photos where user_id = '${me.id}'`)).toBe('0');
    expect(admin(`select count(*) from storage.objects where name = '${photoPath(me.id)}'`)).toBe('0');
  });
});
