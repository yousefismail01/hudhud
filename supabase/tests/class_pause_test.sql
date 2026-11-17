-- Attacks on lighter days for teachers (put_pause, and the two days in group_view's teacher detail):
-- only a class's own staff are told, and only of their students.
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
-- The `teacher` object the caller is given for someone in a group's view (null when there is none).
create or replace function test.teacher_of(g text, who text) returns jsonb language sql as $$
  select m -> 'teacher' from jsonb_array_elements(public.group_view(test.id(g)) -> 'members') m where m -> 'profile' ->> 'id' = test.id(who)::text
$$;
-- A summary with the teacher detail, as a student's app uploads it.
create or replace function test.put_plain_summary() returns text language sql as $$
  select public.put_summary(current_date, ('{' || repeat('0,', 29) || '0}')::smallint[], repeat('00', 139), 1, 1, 10, 'rest', 0, null, 0,
    current_date - 6, 'all', '{}'::smallint[], repeat('ff', 139))
$$;
grant execute on all functions in schema test to anon, authenticated;

insert into auth.users (id, raw_user_meta_data)
select gen_random_uuid(), jsonb_build_object('name', n)
from unnest(array['cp_teacher','cp_assist','cp_stu','cp_mate','cp_other','cp_friend','cp_gowner','cp_loner']) n;
insert into test.ids (name, id) select u.raw_user_meta_data ->> 'name', u.id from auth.users u
  where u.raw_user_meta_data ->> 'name' like 'cp_%' on conflict (name) do update set id = excluded.id;
update public.profiles p set handle = replace(i.name, 'cp_', 'cp') || '_h' from test.ids i where i.id = p.id and i.name like 'cp_%';
insert into test.ids (name) values ('cp_class'), ('cp_class2'), ('cp_group') on conflict (name) do nothing;

set role authenticated;
select test.as_user('cp_teacher');
update test.ids set (id, code) = (select (r ->> 'id')::uuid, r ->> 'code' from public.create_group('class', 'Lighter class') r) where name = 'cp_class';
select test.as_user('cp_other');
update test.ids set (id, code) = (select (r ->> 'id')::uuid, r ->> 'code' from public.create_group('class', 'Another class') r) where name = 'cp_class2';
select test.as_user('cp_gowner');
select public.set_sharing();
update test.ids set (id, code) = (select (r ->> 'id')::uuid, r ->> 'code' from public.create_group('group', 'A plain group') r) where name = 'cp_group';
select test.as_user('cp_assist');
select public.set_sharing();
select public.join_group((select code from test.ids where name = 'cp_class'));
select test.as_user('cp_mate');
select public.set_sharing();
select public.join_group((select code from test.ids where name = 'cp_class'));
select test.as_user('cp_friend');
select public.set_sharing();
select test.as_user('cp_teacher');
select public.set_member_role(test.id('cp_class'), test.id('cp_assist'), 'admin');
-- Classmates may see each other here: the most a classmate is ever shown.
select public.update_group(test.id('cp_class'), '{"peers_visible": true}'::jsonb);

-- ===========================================================================
-- Writing it.
set role anon;
select test.as_user(null);
select test.eq('anon cannot call put_pause', test.try($$select public.put_pause(current_date, current_date + 7)$$), '42501');
reset role;
set role authenticated;
select test.as_user('cp_loner');
select test.eq('without sharing: refused', test.val($$select public.put_pause(current_date, current_date + 7)$$), 'sharing_off');
select test.as_user('cp_friend');
select test.put_plain_summary();
select test.eq('someone in no class: nothing kept', test.val($$select public.put_pause(current_date, current_date + 7)$$), 'none');
select test.as_user('cp_stu');
select public.set_sharing();
select public.join_group((select code from test.ids where name = 'cp_class'));
select public.join_group((select code from test.ids where name = 'cp_group'));
select public.send_friend_request(test.id('cp_friend'));
select test.as_user('cp_friend');
select public.respond_friend_request(test.id('cp_stu'), true);
select test.as_user('cp_stu');
select test.eq('a student before their first upload: nothing to keep it on', test.val($$select public.put_pause(current_date, current_date + 7)$$), 'none');
select test.eq('the student uploads', test.val($$select test.put_plain_summary()$$), 'ok');
select test.eq('only the end: refused', test.val($$select public.put_pause(null, current_date + 7)$$), 'bad');
select test.eq('only the start: refused', test.val($$select public.put_pause(current_date, null)$$), 'bad');
select test.eq('ending before it begins: refused', test.val($$select public.put_pause(current_date, current_date)$$), 'bad');
select test.eq('longer than three weeks: refused', test.val($$select public.put_pause(current_date, current_date + 22)$$), 'bad');
select test.eq('beginning next week: refused', test.val($$select public.put_pause(current_date + 5, current_date + 8)$$), 'bad');
select test.eq('one over long ago: refused', test.val($$select public.put_pause(current_date - 30, current_date - 20)$$), 'bad');
select test.eq('nothing was kept by the refusals', test.val($$select count(*)::text from public.teacher_detail where user_id = auth.uid() and pause_from is not null$$), '0');
select test.eq('a student''s pause is kept', test.val($$select public.put_pause(current_date - 2, current_date + 5)$$), 'ok');
select test.eq('three weeks is allowed', test.val($$select public.put_pause(current_date - 2, current_date + 19)$$), 'ok');
select test.eq('and replaced', test.val($$select public.put_pause(current_date - 2, current_date + 5)$$), 'ok');
select test.eq('the next summary keeps it', test.val($$select test.put_plain_summary()$$), 'ok');
select test.eq('the student reads their own', test.val($$select pause_until::text from public.teacher_detail where user_id = auth.uid()$$), (current_date + 5)::text);

-- ===========================================================================
-- Reading it: the class's staff, and no one else.
select test.as_user('cp_teacher');
select test.eq('the teacher sees the first day', test.val($$select test.teacher_of('cp_class', 'cp_stu') ->> 'pause_from'$$), (current_date - 2)::text);
select test.eq('and the day it ends', test.val($$select test.teacher_of('cp_class', 'cp_stu') ->> 'pause_until'$$), (current_date + 5)::text);
select test.eq('a student with no pause: the field is absent', test.val($$select (test.teacher_of('cp_class', 'cp_mate') ? 'pause_until')::text$$), 'false');
select test.eq('the teacher cannot read the table itself', test.val($$select count(*)::text from public.teacher_detail where user_id <> auth.uid()$$), '0');
select test.eq('nor write it', test.try($$update public.teacher_detail set pause_until = null$$), '42501');
select test.as_user('cp_assist');
select test.eq('an assistant sees it too', test.val($$select test.teacher_of('cp_class', 'cp_stu') ->> 'pause_until'$$), (current_date + 5)::text);

select test.as_user('cp_stu');
select test.eq('the student''s own view carries no teacher detail', test.val($$select position('pause' in public.group_view(test.id('cp_class'))::text)::text$$), '0');
select test.eq('a student cannot write the table directly', test.try($$update public.teacher_detail set pause_until = current_date + 300$$), '42501');
select test.as_user('cp_mate');
select test.eq('a classmate sees the student', test.val($$select (test.teacher_of('cp_class', 'cp_stu') is null and exists (select 1 from jsonb_array_elements(public.group_view(test.id('cp_class')) -> 'members') m where m -> 'profile' ->> 'id' = test.id('cp_stu')::text))::text$$), 'true');
select test.eq('but nothing of the pause', test.val($$select position('pause' in public.group_view(test.id('cp_class'))::text)::text$$), '0');
select test.eq('a classmate cannot read the table', test.val($$select count(*)::text from public.teacher_detail where user_id <> auth.uid()$$), '0');
select test.as_user('cp_friend');
select test.eq('a friend sees the student', test.val($$select jsonb_array_length(public.friends_view() -> 'friends')::text$$), '1');
select test.eq('but nothing of the pause', test.val($$select position('pause' in public.friends_view()::text)::text$$), '0');
select test.as_user('cp_gowner');
select test.eq('a plain group''s owner sees the student', test.val($$select jsonb_array_length(public.group_view(test.id('cp_group')) -> 'members')::text$$), '2');
select test.eq('but nothing of the pause', test.val($$select position('pause' in public.group_view(test.id('cp_group'))::text)::text$$), '0');
select test.as_user('cp_other');
select test.eq('a teacher of another class gets nothing', test.val($$select public.group_view(test.id('cp_class'))::text$$), null::text);
select test.eq('and their own class says nothing of someone else''s student', test.val($$select position('pause' in public.group_view(test.id('cp_class2'))::text)::text$$), '0');
select test.as_user('cp_teacher');
select test.eq('the weekly report''s days carry no pause', test.val($$select position('pause' in public.class_week(test.id('cp_class'))::text)::text$$), '0');

-- A demoted assistant is a student from that moment.
select public.set_member_role(test.id('cp_class'), test.id('cp_assist'), 'member');
select test.as_user('cp_assist');
select test.eq('a demoted assistant sees nothing of the pause', test.val($$select position('pause' in public.group_view(test.id('cp_class'))::text)::text$$), '0');
select test.as_user('cp_teacher');
select public.remove_member(test.id('cp_class'), test.id('cp_assist'), false);
select test.as_user('cp_assist');
select test.eq('a removed one gets nothing at all', test.val($$select public.group_view(test.id('cp_class'))::text$$), null::text);

-- A student who blocked a teacher: not that teacher.
select test.as_user('cp_stu');
select public.block_user(test.id('cp_teacher'));
select test.as_user('cp_teacher');
select test.eq('a blocked teacher is not told', test.val($$select position('pause' in public.group_view(test.id('cp_class'))::text)::text$$), '0');
select test.as_user('cp_stu');
select public.unblock_user(test.id('cp_teacher'));
select test.as_user('cp_teacher');
select test.eq('unblocked, told again', test.val($$select test.teacher_of('cp_class', 'cp_stu') ->> 'pause_until'$$), (current_date + 5)::text);

-- Ended or taken back: gone.
select test.as_user('cp_stu');
select test.eq('clearing it', test.val($$select public.put_pause()$$), 'ok');
select test.as_user('cp_teacher');
select test.eq('a cleared pause is not shown', test.val($$select (test.teacher_of('cp_class', 'cp_stu') ? 'pause_from')::text$$), 'false');
select test.eq('the rest of the detail is still there', test.val($$select (test.teacher_of('cp_class', 'cp_stu') ? 'days_7')::text$$), 'true');

-- It goes with the teacher detail: leaving the class, and turning sharing off.
select test.as_user('cp_stu');
select public.put_pause(current_date, current_date + 3);
select public.leave_group(test.id('cp_class'));
select test.eq('after leaving the class nothing is kept', test.val($$select public.put_pause(current_date, current_date + 3)$$), 'none');
select test.put_plain_summary();
reset role;
select test.eq('and the next upload removes the row', (select count(*)::text from public.teacher_detail where user_id = test.id('cp_stu')), '0');
set role authenticated;
select test.as_user('cp_mate');
select test.put_plain_summary();
select test.eq('a second student pauses', test.val($$select public.put_pause(current_date, current_date + 3)$$), 'ok');
select public.stop_sharing();
reset role;
select test.eq('sharing off deletes it', (select count(*)::text from public.teacher_detail where user_id = test.id('cp_mate')), '0');

-- The view was patched once, and the earlier patch (profile photos) is still in it.
select test.eq('group_view names the pause once', (select ((length(d) - length(replace(d, $s$'pause_from'$s$, ''))) / length($s$'pause_from'$s$))::text
  from pg_get_functiondef('public.group_view(uuid)'::regprocedure) d), '1');
select test.eq('group_view still carries the photo', (select (position('social_photo_card' in pg_get_functiondef('public.group_view(uuid)'::regprocedure)) > 0)::text), 'true');
select test.eq('group_view still writes nothing', (select provolatile::text from pg_proc where proname = 'group_view'), 's');
select test.eq('a signed-out person may not run put_pause', (select has_function_privilege('anon', 'public.put_pause(date, date)', 'execute')::text), 'false');
delete from auth.users where raw_user_meta_data ->> 'name' like 'cp_%';

-- ===========================================================================
select label, got, want from test.results where not ok order by n;
select format('class pause: %s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) as result from test.results;
