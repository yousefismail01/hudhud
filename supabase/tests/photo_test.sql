-- Attacks on the profile photo migration, run against a throwaway local
-- Postgres with the stubs of Supabase's auth and storage schemas
-- (supabase/tests/run.sh), never on the hosted project. No image is uploaded
-- anywhere: an object is a row in the stub's storage.objects.
-- Each check prints nothing when it passes; the last line counts them.

create schema if not exists test;
grant usage on schema test to anon, authenticated;
create table if not exists test.results (n serial, label text, ok boolean, got text, want text);
truncate test.results;
grant insert, select on test.results to anon, authenticated;
grant usage on sequence test.results_n_seq to anon, authenticated;
create table if not exists test.ids (name text primary key, id uuid, code text);
grant select, update on test.ids to anon, authenticated;

create or replace function test.eq(label text, got anyelement, want anyelement) returns void language plpgsql as $$
begin
  insert into test.results (label, ok, got, want) values (label, got is not distinct from want, got::text, want::text);
end $$;
create or replace function test.try(q text) returns text language plpgsql as $$
begin
  execute q;
  return 'ok';
exception when others then
  return sqlstate;
end $$;
create or replace function test.val(q text) returns text language plpgsql as $$
declare v text;
begin
  execute q into v;
  return v;
exception when others then
  return 'error ' || sqlstate;
end $$;
create or replace function test.id(n text) returns uuid language sql stable as $$ select id from test.ids where name = n $$;
create or replace function test.as_user(n text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(test.id(n)::text, ''), false);
end $$;
-- As the Storage API does it: an upload is an insert (or an update, replacing), as the caller, under the policies.
create or replace function test.upload(owner_name text) returns text language plpgsql as $$
begin
  insert into storage.objects (bucket_id, name, owner_id) values ('avatars', test.id(owner_name)::text || '/photo.jpg', auth.uid()::text)
  on conflict (bucket_id, name) do update set created_at = now();
  return 'ok';
exception when others then
  return sqlstate;
end $$;
-- How many avatar objects of this person the caller can read.
create or replace function test.reads(owner_name text) returns text language sql as $$
  select count(*)::text from storage.objects o where o.bucket_id = 'avatars' and o.name = test.id(owner_name)::text || '/photo.jpg'
$$;
-- The photo on a person's card in the caller's friends_view / a group_view, or null.
create or replace function test.friend_photo(n text) returns text language sql as $$
  select f -> 'profile' ->> 'photo' from jsonb_array_elements(public.friends_view() -> 'friends') f where f -> 'profile' ->> 'id' = test.id(n)::text
$$;
create or replace function test.member_photo(g text, n text) returns text language sql as $$
  select m -> 'profile' ->> 'photo' from jsonb_array_elements(public.group_view(test.id(g)) -> 'members') m where m -> 'profile' ->> 'id' = test.id(n)::text
$$;
create or replace function test.member_seen(g text, n text) returns text language sql as $$
  select count(*)::text from jsonb_array_elements(public.group_view(test.id(g)) -> 'members') m where m -> 'profile' ->> 'id' = test.id(n)::text
$$;
grant execute on all functions in schema test to anon, authenticated;

-- Alice has the photo. Bob is her friend. Carol is a stranger. Dan shares a
-- plain group with her. Eve is a fellow student in a class where students see
-- each other, and Tom teaches it. Finn is a friend she then blocks.
insert into auth.users (id, raw_user_meta_data)
select gen_random_uuid(), jsonb_build_object('name', n)
from unnest(array['ph_alice','ph_bob','ph_carol','ph_dan','ph_eve','ph_tom','ph_finn']) n;
insert into test.ids (name, id) select u.raw_user_meta_data ->> 'name', u.id from auth.users u
  where u.raw_user_meta_data ->> 'name' like 'ph_%' on conflict (name) do update set id = excluded.id;
update test.ids t set code = (select p.handle from public.profiles p where p.id = t.id) where t.name like 'ph_%';
insert into public.share_settings (user_id) select id from test.ids where name like 'ph_%' on conflict do nothing;

insert into public.friendships (low, high)
select least(test.id('ph_alice'), test.id(n)), greatest(test.id('ph_alice'), test.id(n)) from unnest(array['ph_bob','ph_finn']) n;

insert into public.groups (kind, name) values ('group', 'Photo circle'), ('class', 'Photo class');
insert into test.ids (name, id) select 'ph_circle', id from public.groups where name = 'Photo circle' on conflict (name) do update set id = excluded.id;
insert into test.ids (name, id) select 'ph_class', id from public.groups where name = 'Photo class' on conflict (name) do update set id = excluded.id;
update public.groups set peers_visible = true where id = test.id('ph_class');
insert into public.group_members (group_id, user_id, role) values
  (test.id('ph_circle'), test.id('ph_alice'), 'owner'),
  (test.id('ph_circle'), test.id('ph_dan'), 'member'),
  (test.id('ph_class'), test.id('ph_tom'), 'owner'),
  (test.id('ph_class'), test.id('ph_alice'), 'member'),
  (test.id('ph_class'), test.id('ph_eve'), 'member');

-- ===========================================================================
-- The bucket
select test.eq('bucket is private', (select public::text from storage.buckets where id = 'avatars'), 'false');
select test.eq('bucket caps size at 200 KB', (select file_size_limit::text from storage.buckets where id = 'avatars'), '204800');
select test.eq('bucket takes JPEG only', (select array_to_string(allowed_mime_types, ',') from storage.buckets where id = 'avatars'), 'image/jpeg');

-- ===========================================================================
-- Signed out
set role anon;
select test.as_user(null);
select test.eq('anon cannot upload', test.upload('ph_alice'), '42501');
select test.eq('anon reads no objects', test.reads('ph_alice'), '0');
select test.eq('anon cannot read photo rows', test.try('select * from public.profile_photos'), '42501');
select test.eq('anon cannot set a photo', test.try('select public.set_profile_photo()'), '42501');
select test.eq('anon cannot remove a photo', test.try('select public.remove_profile_photo()'), '42501');
select test.eq('anon cannot clear a photo', test.try($$select public.admin_clear_photo('x')$$), '42501');

-- A role but no user id (a broken token).
set role authenticated;
select test.as_user(null);
select test.eq('no uid cannot upload', test.upload('ph_alice'), '42501');
select test.eq('no uid cannot set a photo', test.try('select public.set_profile_photo()'), '42501');

-- ===========================================================================
-- Writing: only one's own object, only at its one path
select test.as_user('ph_carol');
select test.eq('cannot upload as someone else', test.upload('ph_alice'), '42501');
select test.eq('cannot upload under another name', test.try($$insert into storage.objects (bucket_id, name) values ('avatars', auth.uid()::text || '/other.jpg')$$), '42501');
select test.eq('cannot upload into another bucket', test.try($$insert into storage.objects (bucket_id, name) values ('elsewhere', auth.uid()::text || '/photo.jpg')$$), '42501');
select test.eq('set without an upload does nothing', test.val('select public.set_profile_photo()::text'), null::text);
select test.eq('and makes no row', test.val('select count(*)::text from public.profile_photos'), '0');
select test.eq('cannot write a photo row directly', test.try($$insert into public.profile_photos (user_id, version) values (auth.uid(), 1)$$), '42501');

select test.as_user('ph_alice');
select test.eq('alice uploads her own', test.upload('ph_alice'), 'ok');
select test.eq('alice reads her own object', test.reads('ph_alice'), '1');

-- Uploaded but not yet shown: nobody else can read it.
select test.as_user('ph_bob');
select test.eq('a friend cannot read before it is set', test.reads('ph_alice'), '0');
select test.eq('and the card has no photo', test.friend_photo('ph_alice'), null::text);

select test.as_user('ph_alice');
select test.eq('set gives a version', test.val('select (public.set_profile_photo() > 0)::text'), 'true');
select test.eq('alice sees her row', test.val('select count(*)::text from public.profile_photos'), '1');
select test.eq('replacing is allowed', test.upload('ph_alice'), 'ok');
select test.eq('one object, not two', test.val($$select count(*)::text from storage.objects where bucket_id = 'avatars'$$), '1');
select test.eq('a new upload gets a higher version', test.val($$select (public.set_profile_photo() > (select version from public.profile_photos))::text$$), 'true');
select test.eq('cannot edit the version directly', test.try('update public.profile_photos set version = 1'), '42501');

-- ===========================================================================
-- Reading: friends and plain groups, nobody else, never through a class
select test.as_user('ph_bob');
select test.eq('a friend reads the object', test.reads('ph_alice'), '1');
select test.eq('a friend gets the photo on the card', (test.friend_photo('ph_alice') is not null)::text, 'true');
select test.eq('a friend cannot read the row itself', test.val('select count(*)::text from public.profile_photos'), '0');
select test.eq('a friend cannot replace it', test.val($$with u as (update storage.objects set owner_id = 'x' where bucket_id = 'avatars' returning 1) select count(*)::text from u$$), '0');
select set_config('storage.allow_delete_query', 'true', false);
select test.eq('a friend cannot delete it', test.val($$with d as (delete from storage.objects where bucket_id = 'avatars' returning 1) select count(*)::text from d$$), '0');
select set_config('storage.allow_delete_query', 'false', false);

select test.as_user('ph_carol');
select test.eq('a stranger reads nothing', test.reads('ph_alice'), '0');
select test.eq('find_profile finds her', test.val($$select public.find_profile((select code from test.ids where name = 'ph_alice')) ->> 'status'$$), 'ok');
select test.eq('but gives no photo', test.val($$select (public.find_profile((select code from test.ids where name = 'ph_alice')) -> 'profile' ? 'photo')::text$$), 'false');

select test.as_user('ph_dan');
select test.eq('a group member reads the object', test.reads('ph_alice'), '1');
select test.eq('a group member gets the photo', (test.member_photo('ph_circle', 'ph_alice') is not null)::text, 'true');

select test.as_user('ph_eve');
select test.eq('a classmate sees alice in the class', test.member_seen('ph_class', 'ph_alice'), '1');
select test.eq('but gets no photo there', test.member_photo('ph_class', 'ph_alice'), null::text);
select test.eq('and cannot read the object', test.reads('ph_alice'), '0');

select test.as_user('ph_tom');
select test.eq('a teacher sees alice in the class', test.member_seen('ph_class', 'ph_alice'), '1');
select test.eq('but gets no photo there', test.member_photo('ph_class', 'ph_alice'), null::text);
select test.eq('and cannot read the object', test.reads('ph_alice'), '0');

-- A friend who is also in the class: the photo as a friend, never on the class's card.
reset role;
insert into public.group_members (group_id, user_id, role) values (test.id('ph_class'), test.id('ph_bob'), 'member');
set role authenticated;
select test.as_user('ph_bob');
select test.eq('friend and classmate: no photo in the class', test.member_photo('ph_class', 'ph_alice'), null::text);
select test.eq('friend and classmate: photo among friends', (test.friend_photo('ph_alice') is not null)::text, 'true');

-- Requests and the blocked list give the drawn avatar only.
reset role;
insert into public.friend_requests (sender, recipient) values (test.id('ph_alice'), test.id('ph_carol'));
set role authenticated;
select test.as_user('ph_carol');
select test.eq('a request shows no photo', test.val($$select (public.friends_view() -> 'incoming' -> 0 -> 'profile' ? 'photo')::text$$), 'false');
select test.eq('and its sender''s object stays unreadable', test.reads('ph_alice'), '0');

-- Blocking, either way, ends it.
select test.as_user('ph_finn');
select test.eq('finn, a friend, reads it', test.reads('ph_alice'), '1');
select test.as_user('ph_alice');
select public.block_user(test.id('ph_finn'));
select test.as_user('ph_finn');
select test.eq('blocked: reads nothing', test.reads('ph_alice'), '0');
reset role;
insert into public.blocks (blocker, blocked) values (test.id('ph_dan'), test.id('ph_alice'));
set role authenticated;
select test.as_user('ph_dan');
select test.eq('a member who blocked her reads nothing', test.reads('ph_alice'), '0');
select test.eq('and gets no photo in the group', test.member_photo('ph_circle', 'ph_alice'), null::text);
reset role;
delete from public.blocks where blocker = test.id('ph_dan');

-- ===========================================================================
-- Reports and the owner's clear
set role authenticated;
select test.as_user('ph_bob');
select test.eq('photo is a report reason', test.val($$select public.report(test.id('ph_alice'), null, 'photo')$$), 'ok');
select test.eq('an unknown reason is still refused', test.val($$select public.report(test.id('ph_alice'), null, 'picture')$$), 'bad');
select test.eq('signed-in people cannot clear a photo', test.try($$select public.admin_clear_photo((select handle from public.profiles where id = test.id('ph_alice')))$$), '42501');
reset role;
select test.eq('the report is kept', (select count(*)::text from public.reports where reason = 'photo'), '1');
select test.eq('clear: unknown handle', public.admin_clear_photo('nobody_here_at_all'), 'no such handle');
select test.eq('clear: someone without a photo', public.admin_clear_photo((select handle from public.profiles where id = test.id('ph_bob'))), 'no photo');
select test.eq('clear: alice', public.admin_clear_photo((select handle from public.profiles where id = test.id('ph_alice'))), 'cleared');
select test.eq('her row is gone', (select count(*)::text from public.profile_photos), '0');
select test.eq('and the object with it', (select count(*)::text from storage.objects where bucket_id = 'avatars'), '0');
set role authenticated;
select test.as_user('ph_bob');
select test.eq('after a clear a friend gets no photo', test.friend_photo('ph_alice'), null::text);

-- ===========================================================================
-- Remove, and deleting the account
select test.as_user('ph_alice');
select test.upload('ph_alice');
select public.set_profile_photo();
select public.remove_profile_photo();
select test.eq('remove takes the row', test.val('select count(*)::text from public.profile_photos'), '0');
select test.eq('and the object', test.reads('ph_alice'), '0');
select test.upload('ph_alice');
select public.set_profile_photo();
select test.as_user('ph_dan');
select test.eq('back again: the group reads it', test.reads('ph_alice'), '1');
select test.as_user('ph_alice');
-- She was reported above: that must not stand in the way (it used to).
select test.eq('a reported person can delete their account', test.try('select public.delete_my_account()'), 'ok');
reset role;
select test.eq('the report outlives her, by name', (select (target_user is null and target_name is not null)::text from public.reports where reason = 'photo'), 'true');
select test.eq('deleting the account takes the row', (select count(*)::text from public.profile_photos), '0');
select test.eq('and the object', (select count(*)::text from storage.objects where bucket_id = 'avatars'), '0');

-- Where Storage will not let SQL delete, the account still goes, and what is left cannot be read.
select test.as_user('ph_dan');
set role authenticated;
select test.upload('ph_dan');
select public.set_profile_photo();
reset role;
create or replace function storage.protect_delete() returns trigger language plpgsql as $$
begin raise exception 'no deletes at all' using errcode = '42501'; end $$;
set role authenticated;
select test.eq('account deletion survives a refused object delete', test.try('select public.delete_my_account()'), 'ok');
reset role;
select test.eq('the user is gone', (select count(*)::text from auth.users where id = test.id('ph_dan')), '0');
select test.eq('the leftover object exists', (select count(*)::text from storage.objects where bucket_id = 'avatars'), '1');
set role authenticated;
select test.as_user('ph_bob');
select test.eq('and nobody can read it', test.val($$select count(*)::text from storage.objects where bucket_id = 'avatars'$$), '0');
reset role;

-- ===========================================================================
-- The shape of things
select test.eq('row level security is on', (select relrowsecurity::text from pg_class where oid = 'public.profile_photos'::regclass), 'true');
select test.eq('one policy on photo rows, select only', (select string_agg(cmd, ',') from pg_policies where schemaname = 'public' and tablename = 'profile_photos'), 'SELECT');
select test.eq('five storage policies', (select count(*)::text from pg_policies where schemaname = 'storage' and tablename = 'objects'), '5');
select test.eq('group_view carries the class rule', (position($s$g.kind = 'group' and not public.social_blocked(me, m.user_id) then public.social_photo_card$s$ in pg_get_functiondef('public.group_view(uuid)'::regprocedure)) > 0)::text, 'true');
select test.eq('friends_view gives photos to friends only', (select (length(d) - length(replace(d, 'social_photo_card', ''))) / length('social_photo_card') from (select pg_get_functiondef('public.friends_view(text)'::regprocedure) d) x)::text, '1');

select label, got, want from test.results where not ok order by n;
select format('photos: %s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) as result from test.results;
