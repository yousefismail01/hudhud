-- Attacks on the backup migration, run against a throwaway local Postgres with
-- the stub of Supabase's auth schema (supabase/tests/run.sh), never on the
-- hosted project. Each check prints nothing when it passes; the last line counts them.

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
grant execute on all functions in schema test to anon, authenticated;

-- A valid document with `n` log rows, and a call that saves it.
create or replace function test.doc(n int default 1) returns jsonb language sql as $$
  select jsonb_build_object('app', 'hudhud', 'v', 1, 'at', 1, 'device', 'phone-aaaa',
    'progress', '[[1,7,2,0.9,1,1,1]]'::jsonb,
    'log', (select coalesce(jsonb_agg(jsonb_build_array('2026-11-16', 'old', 'Juz 30', 'solid', 40, i)), '[]'::jsonb) from generate_series(1, n) i),
    'plans', '[]'::jsonb,
    'settings', '[["onboarded","1"]]'::jsonb)
$$;
create or replace function test.put(seen bigint, device text default 'phone-aaaa', hash text default 'aaaaaaaaaaaaaaaa', n int default 1) returns text language sql as $$
  select public.put_backup(test.doc(n), hash, device, seen, 12, 3, current_date) ->> 'status'
$$;
grant execute on all functions in schema test to anon, authenticated;

insert into auth.users (id, raw_user_meta_data)
select gen_random_uuid(), jsonb_build_object('name', n) from unnest(array['bk_alice','bk_bob']) n;
insert into test.ids (name, id) select u.raw_user_meta_data ->> 'name', u.id from auth.users u
  where u.raw_user_meta_data ->> 'name' like 'bk_%' on conflict (name) do update set id = excluded.id;

-- ===========================================================================
-- Signed out
set role anon;
select test.as_user(null);
select test.eq('anon cannot read backups', test.try('select * from public.backups'), '42501');
select test.eq('anon cannot call put_backup', test.try($$select test.put(0)$$), '42501');
select test.eq('anon cannot call get_backup', test.try('select public.get_backup()'), '42501');
select test.eq('anon cannot call backup_head', test.try('select public.backup_head()'), '42501');

-- Signed in as a role but with no user id (a broken token): refused by the functions themselves.
set role authenticated;
select test.as_user(null);
select test.eq('no uid cannot put', test.try($$select test.put(0)$$), '42501');
select test.eq('no uid cannot get', test.try('select public.get_backup()'), '42501');
select test.eq('no uid reads no rows', test.val('select count(*)::text from public.backups'), '0');

-- ===========================================================================
-- The owner
select test.as_user('bk_alice');
select test.eq('no backup yet: head is null', test.val('select public.backup_head()::text'), null::text);
select test.eq('no backup yet: get is null', test.val('select public.get_backup()::text'), null::text);
select test.eq('first write', test.put(0), 'ok');
select test.eq('first write is rev 1', test.val($$select public.backup_head() ->> 'rev'$$), '1');
select test.eq('head carries the facts', test.val($$select public.backup_head() -> 'facts' ->> 'sections'$$), '12');
select test.eq('head carries the device', test.val($$select public.backup_head() ->> 'device'$$), 'phone-aaaa');
select test.eq('head has no document', test.val($$select (public.backup_head() ? 'doc')::text$$), 'false');
select test.eq('get returns the document', test.val($$select public.get_backup() -> 'doc' -> 'progress' -> 0 ->> 1$$), '7');
select test.eq('the document comes back as sent', test.val($$select (public.get_backup() -> 'doc' = test.doc(1))::text$$), 'true');
select test.eq('owner reads own row', test.val('select count(*)::text from public.backups'), '1');

-- Ordered writes
select test.eq('write that has seen rev 1', test.put(1), 'ok');
select test.eq('now rev 2', test.val($$select public.backup_head() ->> 'rev'$$), '2');
select test.eq('stale write (seen 1) refused', test.put(1, 'phone-bbbb', 'bbbbbbbbbbbbbbbb'), 'stale');
select test.eq('stale write (seen nothing) refused', test.put(0, 'phone-bbbb', 'bbbbbbbbbbbbbbbb'), 'stale');
select test.eq('stale write (seen null) refused', test.put(null, 'phone-bbbb', 'bbbbbbbbbbbbbbbb'), 'stale');
select test.eq('stale write (a revision from the future) refused', test.put(9, 'phone-bbbb', 'bbbbbbbbbbbbbbbb'), 'stale');
select test.eq('a refused write changed nothing', test.val($$select public.backup_head() ->> 'device'$$), 'phone-aaaa');
select test.eq('a refused write left the revision', test.val($$select public.backup_head() ->> 'rev'$$), '2');
select test.eq('stale answers with what is there', test.val($$select public.put_backup(test.doc(1), 'bbbbbbbbbbbbbbbb', 'phone-bbbb', 1) -> 'head' ->> 'rev'$$), '2');
select test.eq('the other phone, having seen rev 2, may write', test.put(2, 'phone-bbbb', 'bbbbbbbbbbbbbbbb'), 'ok');
select test.eq('and is now the writer', test.val($$select public.backup_head() ->> 'device'$$), 'phone-bbbb');
select test.eq('the first phone is stale in turn', test.put(2), 'stale');

-- Direct writes are closed: only put_backup writes.
select test.eq('owner cannot insert directly', test.try($$insert into public.backups (user_id, format, device, hash, doc, bytes) values (test.id('bk_alice'), 1, 'phone-aaaa', 'aaaaaaaaaaaaaaaa', '{}', 2)$$), '42501');
select test.eq('owner cannot update directly', test.try($$update public.backups set rev = 99$$), '42501');
select test.eq('owner cannot delete directly', test.try('delete from public.backups'), '42501');

-- Refused documents
select test.eq('not an object', test.val($$select public.put_backup('[]'::jsonb, 'aaaaaaaaaaaaaaaa', 'phone-aaaa', 3) ->> 'status'$$), 'bad');
select test.eq('null document', test.val($$select public.put_backup(null, 'aaaaaaaaaaaaaaaa', 'phone-aaaa', 3) ->> 'status'$$), 'bad');
select test.eq('another app''s document', test.val($$select public.put_backup(test.doc(1) || '{"app":"other"}', 'aaaaaaaaaaaaaaaa', 'phone-aaaa', 3) ->> 'status'$$), 'bad');
select test.eq('no version', test.val($$select public.put_backup(test.doc(1) - 'v', 'aaaaaaaaaaaaaaaa', 'phone-aaaa', 3) ->> 'status'$$), 'bad');
select test.eq('version not a whole number', test.val($$select public.put_backup(test.doc(1) || '{"v":1.5}', 'aaaaaaaaaaaaaaaa', 'phone-aaaa', 3) ->> 'status'$$), 'bad');
select test.eq('version a string', test.val($$select public.put_backup(test.doc(1) || '{"v":"1"}', 'aaaaaaaaaaaaaaaa', 'phone-aaaa', 3) ->> 'status'$$), 'bad');
select test.eq('log not a list', test.val($$select public.put_backup(test.doc(1) || '{"log":{}}', 'aaaaaaaaaaaaaaaa', 'phone-aaaa', 3) ->> 'status'$$), 'bad');
select test.eq('more progress rows than ayahs', test.val($$select public.put_backup(test.doc(1) || jsonb_build_object('progress', (select jsonb_agg(i) from generate_series(1, 6237) i)), 'aaaaaaaaaaaaaaaa', 'phone-aaaa', 3) ->> 'status'$$), 'bad');
select test.eq('bad hash', test.val($$select public.put_backup(test.doc(1), 'nope', 'phone-aaaa', 3) ->> 'status'$$), 'bad');
select test.eq('bad device', test.val($$select public.put_backup(test.doc(1), 'aaaaaaaaaaaaaaaa', 'a b', 3) ->> 'status'$$), 'bad');
select test.eq('impossible sections', test.val($$select public.put_backup(test.doc(1), 'aaaaaaaaaaaaaaaa', 'phone-aaaa', 3, 557) ->> 'status'$$), 'bad');
select test.eq('negative streak', test.val($$select public.put_backup(test.doc(1), 'aaaaaaaaaaaaaaaa', 'phone-aaaa', 3, 1, -1) ->> 'status'$$), 'bad');
select test.eq('a last day in the future', test.val($$select public.put_backup(test.doc(1), 'aaaaaaaaaaaaaaaa', 'phone-aaaa', 3, 1, 1, current_date + 3) ->> 'status'$$), 'bad');
-- About 46 bytes a log row: 100,000 rows is over the 4 MB cap, 60,000 under it.
select test.eq('oversized refused', test.put(3, 'phone-aaaa', 'aaaaaaaaaaaaaaaa', 100000), 'too_big');
select test.eq('refusals changed nothing', test.val($$select public.backup_head() ->> 'rev'$$), '3');
select test.eq('large but under the cap accepted', test.put(3, 'phone-aaaa', 'aaaaaaaaaaaaaaaa', 60000), 'ok');
select test.eq('its size is recorded', test.val($$select ((public.backup_head() ->> 'bytes')::int between 2000000 and 4000000)::text$$), 'true');

-- ===========================================================================
-- Someone else
select test.as_user('bk_bob');
select test.eq('another user sees no rows', test.val('select count(*)::text from public.backups'), '0');
select test.eq('another user has no head', test.val('select public.backup_head()::text'), null::text);
select test.eq('another user gets nothing', test.val('select public.get_backup()::text'), null::text);
select test.eq('another user cannot update the row', test.try($$update public.backups set rev = 1 where user_id = test.id('bk_alice')$$), '42501');
select test.eq('another user cannot delete the row', test.try($$delete from public.backups where user_id = test.id('bk_alice')$$), '42501');
select test.eq('another user cannot insert as the owner', test.try($$insert into public.backups (user_id, format, device, hash, doc, bytes) values (test.id('bk_alice'), 1, 'phone-cccc', 'cccccccccccccccc', '{}', 2)$$), '42501');
-- Their write is their own first backup, whatever revision they claim to have seen: it never touches the other row.
select test.eq('another user writing creates their own', test.put(4, 'phone-cccc', 'cccccccccccccccc'), 'ok');
select test.eq('their own is rev 1', test.val($$select public.backup_head() ->> 'rev'$$), '1');
select test.as_user('bk_alice');
select test.eq('the first user''s backup is untouched', test.val($$select public.backup_head() ->> 'rev'$$), '4');
select test.eq('and still theirs', test.val($$select public.backup_head() ->> 'device'$$), 'phone-aaaa');

-- Sharing has nothing to do with it: no other function returns a backup.
reset role;
select test.eq('only the three functions touch backups', (
  select string_agg(p.proname, ',' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosrc ilike '%backups%'), 'backup_head,get_backup,put_backup');
select test.eq('row level security is on', (select relrowsecurity::text from pg_class where oid = 'public.backups'::regclass), 'true');
select test.eq('one policy, select only', (select string_agg(cmd, ',') from pg_policies where schemaname = 'public' and tablename = 'backups'), 'SELECT');

-- ===========================================================================
-- Deleting the account deletes the backup.
set role authenticated;
select test.as_user('bk_bob');
select public.delete_my_account();
reset role;
select test.eq('deleted account leaves no backup', (select count(*)::text from public.backups where user_id = test.id('bk_bob')), '0');
select test.eq('the other backup remains', (select count(*)::text from public.backups), '1');
delete from auth.users where id = test.id('bk_alice');
select test.eq('deleting the auth user cascades', (select count(*)::text from public.backups), '0');

-- ===========================================================================
select label, got, want from test.results where not ok order by n;
select format('backup: %s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) as result from test.results;
