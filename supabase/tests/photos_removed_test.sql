-- Attacks on 20261118100000_remove_photos.sql, after photos_removed_before.sql
-- and the migration (twice), on a throwaway local Postgres (run.sh), never on
-- the hosted project. Every photo is gone and none can come back.

create schema if not exists test;
create table if not exists test.results (n serial, label text, ok boolean, got text, want text);
truncate test.results;
grant insert, select on test.results to anon, authenticated;
grant usage on sequence test.results_n_seq to anon, authenticated;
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
create or replace function test.upload_own(n text) returns text language plpgsql as $$
begin
  insert into storage.objects (bucket_id, name, owner_id) values ('avatars', public.photo_path(test.id(n)), auth.uid()::text);
  return 'ok';
exception when others then
  return sqlstate;
end $$;
create or replace function test.friend_photo(n text) returns text language sql as $$
  select f -> 'profile' ->> 'photo' from jsonb_array_elements(public.friends_view() -> 'friends') f where f -> 'profile' ->> 'id' = test.id(n)::text
$$;
grant execute on all functions in schema test to anon, authenticated;

-- Everything stored is gone.
select test.eq('no photo rows left', (select count(*)::text from public.profile_photos), '0');
select test.eq('no objects left in the bucket', (select count(*)::text from storage.objects where bucket_id = 'avatars'), '0');
select test.eq('only read and delete policies left', (select string_agg(cmd, ',' order by cmd) from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'Avatars:%'), 'DELETE,SELECT,SELECT');

-- A friend sees no photo.
set role authenticated;
select test.as_user('rp_bob');
select test.eq('a friend is handed no photo', test.friend_photo('rp_alice'), null::text);

-- An older app uploads and asks to show it: refused, and nothing shown.
select test.as_user('rp_alice');
select test.eq('an upload is refused', test.upload_own('rp_alice'), '42501');
select test.eq('setting a photo shows nothing', (select public.set_profile_photo())::text, null::text);
reset role;
select test.eq('still no photo rows', (select count(*)::text from public.profile_photos), '0');

-- Signed out is still refused.
set role anon;
select test.as_user(null);
select test.eq('anon cannot set a photo', test.try('select public.set_profile_photo()'), '42501');
reset role;

select label, got, want from test.results where not ok order by n;
select format('photos removed: %s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) as result from test.results;
