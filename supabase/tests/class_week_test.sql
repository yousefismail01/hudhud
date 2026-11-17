-- Attacks on class_week (the teachers' weekly report): only a class's own staff get anything.
-- Run by supabase/tests/run.sh against a throwaway local Postgres, never the hosted project.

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
from unnest(array['cw_teacher','cw_assist','cw_stu','cw_mate','cw_other','cw_gowner']) n;
insert into test.ids (name, id) select u.raw_user_meta_data ->> 'name', u.id from auth.users u
  where u.raw_user_meta_data ->> 'name' like 'cw_%' on conflict (name) do update set id = excluded.id;
update public.profiles p set handle = replace(i.name, 'cw_', 'cw') || '_h' from test.ids i where i.id = p.id and i.name like 'cw_%';
insert into test.ids (name) values ('cw_class'), ('cw_class2'), ('cw_group') on conflict (name) do nothing;

set role authenticated;
select test.as_user('cw_teacher');
update test.ids set (id, code) = (select (r ->> 'id')::uuid, r ->> 'code' from public.create_group('class', 'Week class') r) where name = 'cw_class';
select test.as_user('cw_other');
update test.ids set (id, code) = (select (r ->> 'id')::uuid, r ->> 'code' from public.create_group('class', 'Other class') r) where name = 'cw_class2';
select test.as_user('cw_gowner');
select public.set_sharing();
update test.ids set (id, code) = (select (r ->> 'id')::uuid, r ->> 'code' from public.create_group('group', 'A group') r) where name = 'cw_group';
select test.as_user('cw_assist');
select public.set_sharing();
select public.join_group((select code from test.ids where name = 'cw_class'));
select test.as_user('cw_stu');
select public.set_sharing();
select public.join_group((select code from test.ids where name = 'cw_class'));
select public.join_group((select code from test.ids where name = 'cw_group'));
select public.record_activity(current_date, 20, 80, 2, 0, true);
select public.record_activity(current_date - 1, null, 60, 1, 0, true);
select test.as_user('cw_mate');
select public.set_sharing();
select public.join_group((select code from test.ids where name = 'cw_class'));
select test.as_user('cw_teacher');
select public.set_member_role(test.id('cw_class'), test.id('cw_assist'), 'admin');
reset role;
-- Older days, as the student's app uploaded them at the time.
insert into public.daily_activity (user_id, day, minutes, noor, sections_new, read_lines, recited)
select test.id('cw_stu'), current_date - d, 10, 40, 1, 0, true from unnest(array[3, 8, 9, 13, 14, 20]) d;

-- ===========================================================================
set role anon;
select test.as_user(null);
select test.eq('anon gets nothing', test.try($$select public.class_week(test.id('cw_class'))$$), '42501');
reset role;
set role authenticated;
select test.as_user('cw_stu');
select test.eq('a student gets nothing', test.val($$select public.class_week(test.id('cw_class'))::text$$), null::text);
select test.eq('a student cannot read another''s activity', test.val($$select count(*)::text from public.daily_activity where user_id <> auth.uid()$$), '0');
select test.as_user('cw_mate');
select test.eq('a classmate gets nothing', test.val($$select public.class_week(test.id('cw_class'))::text$$), null::text);
select test.as_user('cw_other');
select test.eq('a teacher of another class gets nothing', test.val($$select public.class_week(test.id('cw_class'))::text$$), null::text);
select test.eq('but their own class answers', test.val($$select jsonb_array_length(public.class_week(test.id('cw_class2')) -> 'students')::text$$), '0');
select test.as_user('cw_gowner');
select test.eq('a group is not a class: nothing for its owner', test.val($$select public.class_week(test.id('cw_group'))::text$$), null::text);
select test.eq('an unknown class', test.val($$select public.class_week(gen_random_uuid())::text$$), null::text);

select test.as_user('cw_teacher');
select test.eq('the teacher gets the server''s day', test.val($$select public.class_week(test.id('cw_class')) ->> 'today'$$), current_date::text);
select test.eq('students only, not staff', test.val($$select jsonb_array_length(public.class_week(test.id('cw_class')) -> 'students')::text$$), '2');
select test.eq('fourteen days back, no further', test.val($$select (select jsonb_array_length(s -> 'days') from jsonb_array_elements(public.class_week(test.id('cw_class')) -> 'students') s where s ->> 'id' = test.id('cw_stu')::text)::text$$), '6');
select test.eq('oldest day is 13 days ago', test.val($$select (select s -> 'days' -> 0 ->> 'day' from jsonb_array_elements(public.class_week(test.id('cw_class')) -> 'students') s where s ->> 'id' = test.id('cw_stu')::text)$$), (current_date - 13)::text);
select test.eq('a day carries only these', test.val($$select (select string_agg(k, ',' order by k) from jsonb_object_keys((select s -> 'days' -> 0 from jsonb_array_elements(public.class_week(test.id('cw_class')) -> 'students') s where s ->> 'id' = test.id('cw_stu')::text)) k)$$), 'day,minutes,recited,sections');
select test.eq('today''s minutes', test.val($$select (select s -> 'days' -> 5 ->> 'minutes' from jsonb_array_elements(public.class_week(test.id('cw_class')) -> 'students') s where s ->> 'id' = test.id('cw_stu')::text)$$), '20');
select test.eq('a student with nothing uploaded has no days', test.val($$select (select jsonb_array_length(s -> 'days') from jsonb_array_elements(public.class_week(test.id('cw_class')) -> 'students') s where s ->> 'id' = test.id('cw_mate')::text)::text$$), '0');
select test.as_user('cw_assist');
select test.eq('an assistant gets it too', test.val($$select jsonb_array_length(public.class_week(test.id('cw_class')) -> 'students')::text$$), '2');
-- A student who turns sharing off: their days are gone.
select test.as_user('cw_stu');
select public.stop_sharing();
select test.as_user('cw_assist');
select test.eq('sharing off: no days', test.val($$select (select jsonb_array_length(s -> 'days') from jsonb_array_elements(public.class_week(test.id('cw_class')) -> 'students') s where s ->> 'id' = test.id('cw_stu')::text)::text$$), '0');
-- A removed assistant gets nothing from that moment; a demoted one neither.
select test.as_user('cw_teacher');
select public.set_member_role(test.id('cw_class'), test.id('cw_assist'), 'member');
select test.as_user('cw_assist');
select test.eq('a demoted assistant gets nothing', test.val($$select public.class_week(test.id('cw_class'))::text$$), null::text);
select test.as_user('cw_teacher');
select public.set_member_role(test.id('cw_class'), test.id('cw_assist'), 'admin');
select public.remove_member(test.id('cw_class'), test.id('cw_assist'), false);
select test.as_user('cw_assist');
select test.eq('a removed assistant gets nothing', test.val($$select public.class_week(test.id('cw_class'))::text$$), null::text);
reset role;
select test.eq('the function writes nothing', (select provolatile::text from pg_proc where proname = 'class_week'), 's');
delete from auth.users where raw_user_meta_data ->> 'name' like 'cw_%';

-- ===========================================================================
select label, got, want from test.results where not ok order by n;
select format('class week: %s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) as result from test.results;
