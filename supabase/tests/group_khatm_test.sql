-- Attacks on the group khatm migration (and the banned-members list), run
-- against a throwaway local Postgres with the stub of Supabase's auth schema
-- (supabase/tests/run.sh), never on the hosted project. The last line counts them.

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
-- One juz of the open khatm of a group, as the caller sees it.
create or replace function test.cell(g text, j int) returns jsonb language sql as $$
  select c from jsonb_array_elements(public.group_khatm_view(test.id(g)) -> 'open' -> 'juz') c where (c ->> 'juz')::int = j
$$;
grant execute on all functions in schema test to anon, authenticated;

insert into auth.users (id, raw_user_meta_data)
select gen_random_uuid(), jsonb_build_object('name', n)
from unnest(array['gk_owner','gk_admin','gk_mem','gk_mem2','gk_out','gk_teacher','gk_stu1','gk_stu2']) n;
insert into test.ids (name, id) select u.raw_user_meta_data ->> 'name', u.id from auth.users u
  where u.raw_user_meta_data ->> 'name' like 'gk_%' on conflict (name) do update set id = excluded.id;
update public.profiles p set handle = replace(i.name, 'gk_', 'gk') || '_h' from test.ids i where i.id = p.id and i.name like 'gk_%';
insert into test.ids (name) values ('gk_group'), ('gk_class'), ('gk_khatm'), ('gk_ckhatm') on conflict (name) do nothing;

-- Everyone shares (joining needs it); a group with an admin and two members, a class with two students.
set role authenticated;
select test.as_user('gk_owner');
select public.set_sharing();
update test.ids set (id, code) = (select (r ->> 'id')::uuid, r ->> 'code' from public.create_group('group', 'Khatm circle', 1, 1) r) where name = 'gk_group';
select test.as_user('gk_admin');
select public.set_sharing();
select public.join_group((select code from test.ids where name = 'gk_group'));
select test.as_user('gk_mem');
select public.set_sharing();
select public.join_group((select code from test.ids where name = 'gk_group'));
select test.as_user('gk_mem2');
select public.set_sharing();
select public.join_group((select code from test.ids where name = 'gk_group'));
select test.as_user('gk_out');
select public.set_sharing();
select test.as_user('gk_owner');
select test.eq('admin made', test.val($$select public.set_member_role(test.id('gk_group'), test.id('gk_admin'), 'admin')$$), 'ok');
select test.as_user('gk_teacher');
select public.set_sharing();
update test.ids set (id, code) = (select (r ->> 'id')::uuid, r ->> 'code' from public.create_group('class', 'Khatm class', 1, 2) r) where name = 'gk_class';
select test.as_user('gk_stu1');
select public.set_sharing();
select public.join_group((select code from test.ids where name = 'gk_class'));
select test.as_user('gk_stu2');
select public.set_sharing();
select public.join_group((select code from test.ids where name = 'gk_class'));

-- ===========================================================================
-- Signed out
set role anon;
select test.as_user(null);
select test.eq('anon cannot read khatms', test.try('select * from public.group_khatms'), '42501');
select test.eq('anon cannot read juz', test.try('select * from public.group_khatm_juz'), '42501');
select test.eq('anon cannot view', test.try($$select public.group_khatm_view(test.id('gk_group'))$$), '42501');
select test.eq('anon cannot start', test.try($$select public.start_group_khatm(test.id('gk_group'))$$), '42501');
select test.eq('anon cannot list bans', test.try($$select public.group_bans(test.id('gk_group'))$$), '42501');
reset role;

-- ===========================================================================
-- Starting
set role authenticated;
select test.as_user('gk_out');
select test.eq('non-member cannot start', test.val($$select public.start_group_khatm(test.id('gk_group')) ->> 'status'$$), 'forbidden');
select test.eq('non-member sees no board', test.val($$select public.group_khatm_view(test.id('gk_group'))::text$$), null::text);
select test.as_user('gk_mem');
select test.eq('member cannot start', test.val($$select public.start_group_khatm(test.id('gk_group')) ->> 'status'$$), 'forbidden');
select test.eq('no khatm yet: count 0', test.val($$select public.group_khatm_view(test.id('gk_group')) ->> 'count'$$), '0');
select test.eq('no khatm yet: none open', test.val($$select public.group_khatm_view(test.id('gk_group')) ->> 'open'$$), null::text);
select test.as_user('gk_admin');
select test.eq('finish in the past refused', test.val($$select public.start_group_khatm(test.id('gk_group'), null, current_date - 30) ->> 'status'$$), 'bad');
select test.eq('finish too far refused', test.val($$select public.start_group_khatm(test.id('gk_group'), null, current_date + 5000) ->> 'status'$$), 'bad');
select test.eq('title too long refused', test.val($$select public.start_group_khatm(test.id('gk_group'), repeat('x', 41)) ->> 'status'$$), 'bad');
update test.ids set id = (public.start_group_khatm(test.id('gk_group'), E'  Ramadan\nkhatm  ', current_date + 29) ->> 'id')::uuid where name = 'gk_khatm';
select test.eq('admin starts one', (test.id('gk_khatm') is not null)::text, 'true');
select test.eq('title cleaned', test.val($$select public.group_khatm_view(test.id('gk_group')) -> 'open' ->> 'title'$$), 'Ramadan khatm');
select test.eq('a second open khatm refused', test.val($$select public.start_group_khatm(test.id('gk_group')) ->> 'status'$$), 'open');
select test.as_user('gk_owner');
select test.eq('a second refused for the owner too', test.val($$select public.start_group_khatm(test.id('gk_group')) ->> 'status'$$), 'open');
select test.eq('cannot insert a khatm directly', test.try($$insert into public.group_khatms (group_id) values (test.id('gk_group'))$$), '42501');
select test.eq('cannot read khatms directly', test.try($$select * from public.group_khatms$$), '42501');
select test.eq('cannot call the lock helper', test.try($$select public.group_khatm_lock(test.id('gk_khatm'))$$), '42501');

-- ===========================================================================
-- Claiming, handing back, marking
select test.as_user('gk_out');
select test.eq('non-member cannot claim', test.val($$select public.claim_khatm_juz(test.id('gk_khatm'), 1)$$), 'forbidden');
select test.eq('non-member cannot mark', test.val($$select public.set_khatm_juz_done(test.id('gk_khatm'), 1, true)$$), 'forbidden');
select test.eq('non-member cannot share out', test.val($$select public.share_out_khatm(test.id('gk_khatm'))$$), 'forbidden');
select test.eq('non-member cannot end it', test.val($$select public.end_group_khatm(test.id('gk_khatm'))$$), 'forbidden');
select test.as_user('gk_mem');
select test.eq('member claims', test.val($$select public.claim_khatm_juz(test.id('gk_khatm'), 3)$$), 'ok');
select test.eq('claiming again is still theirs', test.val($$select public.claim_khatm_juz(test.id('gk_khatm'), 3)$$), 'ok');
select test.eq('juz 0 refused', test.val($$select public.claim_khatm_juz(test.id('gk_khatm'), 0)$$), 'bad');
select test.eq('juz 31 refused', test.val($$select public.claim_khatm_juz(test.id('gk_khatm'), 31)$$), 'bad');
select test.eq('unknown khatm refused', test.val($$select public.claim_khatm_juz(gen_random_uuid(), 3)$$), 'forbidden');
select test.eq('cannot write a claim directly', test.try($$insert into public.group_khatm_juz (khatm_id, juz, user_id) values (test.id('gk_khatm'), 9, auth.uid())$$), '42501');
select test.eq('cannot write a claim for another directly', test.try($$insert into public.group_khatm_juz (khatm_id, juz, user_id) values (test.id('gk_khatm'), 9, test.id('gk_mem2'))$$), '42501');
select test.eq('cannot mark done directly', test.try($$update public.group_khatm_juz set done_at = now()$$), '42501');
select test.eq('member cannot assign', test.val($$select public.assign_khatm_juz(test.id('gk_khatm'), 4, test.id('gk_mem2'))$$), 'forbidden');
select test.eq('member cannot assign to self', test.val($$select public.assign_khatm_juz(test.id('gk_khatm'), 4, auth.uid())$$), 'forbidden');
select test.eq('member cannot reopen another''s', test.val($$select public.assign_khatm_juz(test.id('gk_khatm'), 3, null)$$), 'forbidden');
select test.eq('member cannot share out', test.val($$select public.share_out_khatm(test.id('gk_khatm'))$$), 'forbidden');
select test.eq('member cannot end it', test.val($$select public.end_group_khatm(test.id('gk_khatm'))$$), 'forbidden');
select test.as_user('gk_mem2');
select test.eq('the same juz is taken', test.val($$select public.claim_khatm_juz(test.id('gk_khatm'), 3)$$), 'taken');
select test.eq('still the first claimer''s', test.val($$select test.cell('gk_group', 3) -> 'who' ->> 'handle'$$), 'gkmem_h');
select test.eq('not mine', test.val($$select test.cell('gk_group', 3) ->> 'mine'$$), 'false');
select test.eq('cannot mark another''s done', test.val($$select public.set_khatm_juz_done(test.id('gk_khatm'), 3, true)$$), 'none');
select test.eq('it is not done', test.val($$select test.cell('gk_group', 3) ->> 'done'$$), 'false');
select test.eq('cannot hand back another''s', test.val($$select public.release_khatm_juz(test.id('gk_khatm'), 3)$$), 'none');
select test.eq('still claimed', test.val($$select (test.cell('gk_group', 3) is not null)::text$$), 'true');
select test.eq('cannot mark an open juz', test.val($$select public.set_khatm_juz_done(test.id('gk_khatm'), 7, true)$$), 'none');
select test.eq('second member claims another', test.val($$select public.claim_khatm_juz(test.id('gk_khatm'), 4)$$), 'ok');
select test.as_user('gk_mem');
select test.eq('marks own done', test.val($$select public.set_khatm_juz_done(test.id('gk_khatm'), 3, true)$$), 'ok');
select test.eq('done shows', test.val($$select test.cell('gk_group', 3) ->> 'done'$$), 'true');
select test.eq('cannot hand back a read juz', test.val($$select public.release_khatm_juz(test.id('gk_khatm'), 3)$$), 'none');
select test.eq('undo', test.val($$select public.set_khatm_juz_done(test.id('gk_khatm'), 3, false)$$), 'ok');
select test.eq('undone shows', test.val($$select test.cell('gk_group', 3) ->> 'done'$$), 'false');
select test.eq('hand back', test.val($$select public.release_khatm_juz(test.id('gk_khatm'), 3)$$), 'ok');
select test.eq('open again', test.val($$select test.cell('gk_group', 3)::text$$), null::text);
select test.eq('claims again', test.val($$select public.claim_khatm_juz(test.id('gk_khatm'), 3)$$), 'ok');
select test.eq('the key allows one holder a juz', (select string_agg(a.attname, ',' order by a.attnum) from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey) where i.indrelid = 'public.group_khatm_juz'::regclass and i.indisprimary), 'khatm_id,juz');

-- ===========================================================================
-- Staff: reassign, reopen, share out
select test.as_user('gk_admin');
select test.eq('admin reassigns a stuck juz', test.val($$select public.assign_khatm_juz(test.id('gk_khatm'), 4, test.id('gk_mem'))$$), 'ok');
select test.eq('reassigned', test.val($$select test.cell('gk_group', 4) -> 'who' ->> 'handle'$$), 'gkmem_h');
select test.eq('cannot assign to a non-member', test.val($$select public.assign_khatm_juz(test.id('gk_khatm'), 5, test.id('gk_out'))$$), 'bad');
select test.eq('cannot assign juz 31', test.val($$select public.assign_khatm_juz(test.id('gk_khatm'), 31, test.id('gk_mem'))$$), 'bad');
select test.eq('admin reopens', test.val($$select public.assign_khatm_juz(test.id('gk_khatm'), 4, null)$$), 'ok');
select test.eq('reopened', test.val($$select test.cell('gk_group', 4)::text$$), null::text);
select test.as_user('gk_mem');
select public.set_khatm_juz_done(test.id('gk_khatm'), 3, true);
select test.as_user('gk_admin');
select test.eq('a read juz cannot be reassigned', test.val($$select public.assign_khatm_juz(test.id('gk_khatm'), 3, test.id('gk_mem2'))$$), 'done');
select test.eq('share out', test.val($$select public.share_out_khatm(test.id('gk_khatm'))$$), 'ok');
select test.eq('all 30 taken', test.val($$select jsonb_array_length(public.group_khatm_view(test.id('gk_group')) -> 'open' -> 'juz')::text$$), '30');
reset role;
select test.eq('shared evenly among four', (select string_agg(n::text, ',' order by n) from (select count(*) n from public.group_khatm_juz where khatm_id = test.id('gk_khatm') group by user_id) c), '7,7,8,8');
select test.eq('the read juz kept its reader', (select (user_id = test.id('gk_mem'))::text from public.group_khatm_juz where khatm_id = test.id('gk_khatm') and juz = 3), 'true');

-- ===========================================================================
-- Leaving, removal and banning reopen what was taken and not read
set role authenticated;
select test.as_user('gk_owner');
select test.eq('remove and ban a member', test.val($$select public.remove_member(test.id('gk_group'), test.id('gk_mem2'), true)$$), 'ok');
reset role;
select test.eq('their unread juz reopened', (select count(*)::text from public.group_khatm_juz where user_id = test.id('gk_mem2')), '0');
set role authenticated;
select test.as_user('gk_mem2');
select test.eq('removed member cannot claim', test.val($$select public.claim_khatm_juz(test.id('gk_khatm'), 30)$$), 'forbidden');
select test.eq('removed member sees no board', test.val($$select public.group_khatm_view(test.id('gk_group'))::text$$), null::text);
select test.eq('removed member cannot mark', test.val($$select public.set_khatm_juz_done(test.id('gk_khatm'), 3, true)$$), 'forbidden');
select test.eq('banned cannot rejoin', test.val($$select public.join_group((select code from test.ids where name = 'gk_group')) ->> 'status'$$), 'not_found');
select test.eq('banned cannot list bans', test.val($$select public.group_bans(test.id('gk_group'))::text$$), null::text);
select test.as_user('gk_mem');
select test.eq('member cannot list bans', test.val($$select public.group_bans(test.id('gk_group'))::text$$), null::text);
select test.eq('cannot read bans directly', test.try($$select * from public.group_bans$$), '42501');
select test.as_user('gk_out');
select test.eq('stranger cannot list bans', test.val($$select public.group_bans(test.id('gk_group'))::text$$), null::text);
select test.as_user('gk_admin');
select test.eq('admin lists bans', test.val($$select public.group_bans(test.id('gk_group')) -> 0 ->> 'handle'$$), 'gkmem2_h');
select test.eq('ban card is a card only', test.val($$select (select string_agg(k, ',' order by k) from jsonb_object_keys(public.group_bans(test.id('gk_group')) -> 0) k)$$), 'avatar,display_name,handle,id');
select test.eq('unban', test.val($$select public.unban_member(test.id('gk_group'), test.id('gk_mem2'))$$), 'ok');
select test.eq('no bans left', test.val($$select public.group_bans(test.id('gk_group'))::text$$), '[]');
-- A member who read a juz and then leaves: it stays read, without their name.
select test.as_user('gk_mem');
select test.eq('member leaves', test.val($$select public.leave_group(test.id('gk_group'))$$), 'ok');
reset role;
select test.eq('their unread juz reopened too', (select count(*)::text from public.group_khatm_juz where user_id = test.id('gk_mem') and done_at is null), '0');
select test.eq('what they read stays read', (select count(*)::text from public.group_khatm_juz where user_id = test.id('gk_mem') and done_at is not null), '1');
set role authenticated;
select test.as_user('gk_admin');
select test.eq('read by someone gone: done', test.val($$select test.cell('gk_group', 3) ->> 'done'$$), 'true');
select test.eq('read by someone gone: no name', test.val($$select test.cell('gk_group', 3) ->> 'who'$$), null::text);
-- A blocked pair do not see each other's name on the board.
select test.eq('owner name shown', test.val($$select (select c -> 'who' ->> 'handle' from jsonb_array_elements(public.group_khatm_view(test.id('gk_group')) -> 'open' -> 'juz') c where c -> 'who' ->> 'handle' = 'gkowner_h' limit 1)$$), 'gkowner_h');
select public.block_user(test.id('gk_owner'));
select test.eq('blocked: no name', test.val($$select (select count(*) from jsonb_array_elements(public.group_khatm_view(test.id('gk_group')) -> 'open' -> 'juz') c where c -> 'who' ->> 'handle' = 'gkowner_h')::text$$), '0');
select public.unblock_user(test.id('gk_owner'));

-- ===========================================================================
-- Finishing
select test.eq('share out the reopened', test.val($$select public.share_out_khatm(test.id('gk_khatm'))$$), 'ok');
reset role;
-- Everyone reads theirs but one (set here as the database owner; the functions were tried above).
update public.group_khatm_juz set done_at = now() where khatm_id = test.id('gk_khatm') and juz <> (select max(juz) from public.group_khatm_juz where khatm_id = test.id('gk_khatm') and user_id = test.id('gk_owner'));
set role authenticated;
select test.as_user('gk_owner');
select test.eq('29 of 30: still open', test.val($$select (public.group_khatm_view(test.id('gk_group')) -> 'open' is not null)::text$$), 'true');
select test.eq('the thirtieth completes it', test.val($$select public.set_khatm_juz_done(test.id('gk_khatm'), (select (c ->> 'juz')::int from jsonb_array_elements(public.group_khatm_view(test.id('gk_group')) -> 'open' -> 'juz') c where c ->> 'done' = 'false'), true)$$), 'complete');
select test.eq('count goes up', test.val($$select public.group_khatm_view(test.id('gk_group')) ->> 'count'$$), '1');
select test.eq('none open', test.val($$select public.group_khatm_view(test.id('gk_group')) ->> 'open'$$), null::text);
select test.eq('last is it', test.val($$select public.group_khatm_view(test.id('gk_group')) -> 'last' ->> 'id'$$), test.id('gk_khatm')::text);
select test.eq('no undo once complete', test.val($$select public.set_khatm_juz_done(test.id('gk_khatm'), 1, false)$$), 'forbidden');
select test.eq('no claim once complete', test.val($$select public.claim_khatm_juz(test.id('gk_khatm'), 1)$$), 'forbidden');
select test.eq('no reassign once complete', test.val($$select public.assign_khatm_juz(test.id('gk_khatm'), 1, null)$$), 'forbidden');
select test.eq('a finished khatm cannot be ended', test.val($$select public.end_group_khatm(test.id('gk_khatm'))$$), 'forbidden');
select test.eq('still counted', test.val($$select public.group_khatm_view(test.id('gk_group')) ->> 'count'$$), '1');
select test.eq('the next can start', test.val($$select public.start_group_khatm(test.id('gk_group')) ->> 'status'$$), 'ok');
select test.eq('owner ends the new one', test.val($$select public.end_group_khatm((public.group_khatm_view(test.id('gk_group')) -> 'open' ->> 'id')::uuid)$$), 'ok');
select test.eq('ending does not count', test.val($$select public.group_khatm_view(test.id('gk_group')) ->> 'count'$$), '1');
select test.eq('third start today', test.val($$select public.start_group_khatm(test.id('gk_group')) ->> 'status'$$), 'ok');
select public.end_group_khatm((public.group_khatm_view(test.id('gk_group')) -> 'open' ->> 'id')::uuid);
-- Ended ones are deleted, so only what exists counts toward the day's five: fill it.
reset role;
insert into public.group_khatms (group_id, completed_at) select test.id('gk_group'), now() from generate_series(1, 4);
set role authenticated;
select test.as_user('gk_owner');
select test.eq('sixth in a day limited', test.val($$select public.start_group_khatm(test.id('gk_group')) ->> 'status'$$), 'limited');

-- ===========================================================================
-- A class: teachers start and assign; students claim and mark their own; hidden classmates stay hidden
select test.as_user('gk_stu1');
select test.eq('student cannot start', test.val($$select public.start_group_khatm(test.id('gk_class')) ->> 'status'$$), 'forbidden');
select test.as_user('gk_teacher');
update test.ids set id = (public.start_group_khatm(test.id('gk_class')) ->> 'id')::uuid where name = 'gk_ckhatm';
select test.eq('teacher assigns', test.val($$select public.assign_khatm_juz(test.id('gk_ckhatm'), 1, test.id('gk_stu1'))$$), 'ok');
select test.as_user('gk_stu2');
select test.eq('student cannot assign', test.val($$select public.assign_khatm_juz(test.id('gk_ckhatm'), 2, test.id('gk_stu1'))$$), 'forbidden');
select test.eq('student cannot assign to self', test.val($$select public.assign_khatm_juz(test.id('gk_ckhatm'), 2, auth.uid())$$), 'forbidden');
select test.eq('student cannot take a classmate''s', test.val($$select public.claim_khatm_juz(test.id('gk_ckhatm'), 1)$$), 'taken');
select test.eq('student cannot reopen a classmate''s', test.val($$select public.assign_khatm_juz(test.id('gk_ckhatm'), 1, null)$$), 'forbidden');
select test.eq('student cannot mark a classmate''s', test.val($$select public.set_khatm_juz_done(test.id('gk_ckhatm'), 1, true)$$), 'none');
select test.eq('student cannot share out', test.val($$select public.share_out_khatm(test.id('gk_ckhatm'))$$), 'forbidden');
select test.eq('student claims an open juz', test.val($$select public.claim_khatm_juz(test.id('gk_ckhatm'), 2)$$), 'ok');
select test.eq('hidden classmate: taken, no name', test.val($$select test.cell('gk_class', 1) ->> 'who'$$), null::text);
select test.eq('hidden classmate: cell is there', test.val($$select test.cell('gk_class', 1) ->> 'done'$$), 'false');
select test.eq('own name shown', test.val($$select test.cell('gk_class', 2) -> 'who' ->> 'handle'$$), 'gkstu2_h');
select test.as_user('gk_teacher');
select test.eq('teacher sees the student''s name', test.val($$select test.cell('gk_class', 1) -> 'who' ->> 'handle'$$), 'gkstu1_h');
select test.eq('teacher shares out', test.val($$select public.share_out_khatm(test.id('gk_ckhatm'))$$), 'ok');
reset role;
select test.eq('a class''s juz go to its students', (select count(*)::text from public.group_khatm_juz where khatm_id = test.id('gk_ckhatm') and user_id = test.id('gk_teacher')), '0');
select test.eq('15 each', (select string_agg(n::text, ',') from (select count(*) n from public.group_khatm_juz where khatm_id = test.id('gk_ckhatm') group by user_id) c), '15,15');
set role authenticated;
select test.as_user('gk_out');
select test.eq('another group''s admin cannot touch it', test.val($$select public.assign_khatm_juz(test.id('gk_ckhatm'), 1, null)$$), 'forbidden');
select test.as_user('gk_admin');
select test.eq('a group admin is not this class''s staff', test.val($$select public.share_out_khatm(test.id('gk_ckhatm'))$$), 'forbidden');

-- ===========================================================================
-- Deleting accounts and groups leaves nothing behind
reset role;
select test.eq('row level security on khatms', (select relrowsecurity::text from pg_class where oid = 'public.group_khatms'::regclass), 'true');
select test.eq('row level security on juz', (select relrowsecurity::text from pg_class where oid = 'public.group_khatm_juz'::regclass), 'true');
select test.eq('no policies: functions only', (select count(*)::text from pg_policies where schemaname = 'public' and tablename in ('group_khatms', 'group_khatm_juz')), '0');
delete from auth.users where id = test.id('gk_stu1');
select test.eq('deleted student''s juz reopen', (select count(*)::text from public.group_khatm_juz where khatm_id = test.id('gk_ckhatm')), '15');
delete from auth.users where id = test.id('gk_teacher');
select test.eq('class gone, its khatm gone', (select count(*)::text from public.group_khatms where group_id = test.id('gk_class')), '0');
select test.eq('and its juz', (select count(*)::text from public.group_khatm_juz where khatm_id = test.id('gk_ckhatm')), '0');
delete from auth.users where raw_user_meta_data ->> 'name' like 'gk_%';
select test.eq('nothing left', ((select count(*) from public.group_khatms) + (select count(*) from public.group_khatm_juz))::text, '0');

-- ===========================================================================
select label, got, want from test.results where not ok order by n;
select format('group khatm: %s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) as result from test.results;
