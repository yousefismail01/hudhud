-- Checks for 20261203100000_current_streak.sql (owner's decision D2): a friend's streak counts on the Streak board
-- only from a summary sent on the viewer's yesterday or today; an older one is 0 (off the board), never null (which
-- still means only that the owner hides it), and the other boards are unchanged.
-- Run by supabase/tests/run.sh against a throwaway local Postgres, never the hosted project, after the migration
-- (twice). Scenes are set as the table owner; every assertion reads friends_view_on / group_view_on as a member.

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
create or replace function test.id(n text) returns uuid language sql stable as $$ select id from test.ids where name = n $$;
create or replace function test.as_user(n text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(test.id(n)::text, ''), false);
end $$;
create or replace function test.befriend(a text, b text) returns void language plpgsql as $$
begin
  perform test.as_user(a);
  perform public.send_friend_request(test.id(b));
  perform test.as_user(b);
  perform public.respond_friend_request(test.id(a), true);
end $$;
-- The viewer's board figure for a friend on `today`, as text ('null' when absent).
create or replace function test.streak_metric(friend text, board text, today date) returns text language sql as $$
  select coalesce((select f ->> 'metric' from jsonb_array_elements(public.friends_view_on(board, today) -> 'friends') f
    where f -> 'profile' ->> 'id' = test.id(friend)::text), 'null')
$$;
grant execute on all functions in schema test to anon, authenticated;

insert into auth.users (id, raw_user_meta_data)
select gen_random_uuid(), jsonb_build_object('name', n) from unnest(array['cs_v', 'cs_f']) n;
insert into test.ids (name, id) select u.raw_user_meta_data ->> 'name', u.id from auth.users u
  where u.raw_user_meta_data ->> 'name' like 'cs_%' on conflict (name) do update set id = excluded.id;
update public.profiles p set handle = replace(i.name, 'cs_', 'cs') || '_h' from test.ids i where i.id = p.id and i.name like 'cs_%';
insert into test.ids (name) values ('cs_grp') on conflict (name) do update set id = null, code = null;

set role authenticated;
select test.as_user('cs_v'); select public.set_sharing();
select test.as_user('cs_f'); select public.set_sharing();
select test.befriend('cs_v', 'cs_f');
select test.as_user('cs_f');
select test.eq('the friend sends a 12 day streak today', public.put_summary(current_date, array_fill(0::smallint, array[30]), repeat('00', 139),
  12, 20, 10, 'done', 5, null, 0, current_date, 'all', '{}'::smallint[]), 'ok');
reset role;

-- The summary's day, set as the owner of the table (a scene, not an assertion).
create or replace function test.summary_on(d date) returns void language sql as $$
  update public.summaries set day = d where user_id = test.id('cs_f')
$$;

set role authenticated;
select test.as_user('cs_v');
select test.eq('sent today: on the board', test.streak_metric('cs_f', 'streak', current_date), '12');
reset role; select test.summary_on(current_date - 1); set role authenticated; select test.as_user('cs_v');
select test.eq('sent yesterday: still on the board', test.streak_metric('cs_f', 'streak', current_date), '12');
select test.eq('the old call (server date) agrees', (select f ->> 'metric' from jsonb_array_elements(public.friends_view('streak') -> 'friends') f
  where f -> 'profile' ->> 'id' = test.id('cs_f')::text), '12');
select test.eq('a viewer a day ahead: two days old, off the board', test.streak_metric('cs_f', 'streak', current_date + 1), '0');
reset role; select test.summary_on(current_date - 2); set role authenticated; select test.as_user('cs_v');
select test.eq('two days old: 0, off the board', test.streak_metric('cs_f', 'streak', current_date), '0');
select test.eq('a viewer a day behind: yesterday for them, on the board', test.streak_metric('cs_f', 'streak', current_date - 1), '12');
reset role; select test.summary_on(current_date - 3); set role authenticated; select test.as_user('cs_v');
select test.eq('three days old: 0, never null (not private)', test.streak_metric('cs_f', 'streak', current_date), '0');
select test.eq('a today that is not believed counts the server''s', test.streak_metric('cs_f', 'streak', current_date + 5), '0');
select test.eq('the friend is still listed with their summary', (select count(*)::int from jsonb_array_elements(
  public.friends_view_on('streak', current_date) -> 'friends') f where f -> 'profile' ->> 'id' = test.id('cs_f')::text and f ? 'summary'), 1);
-- A group's Streak board, the same way.
with g as (select public.create_group('group', 'Streak board') as r)
update test.ids set id = (g.r ->> 'id')::uuid, code = g.r ->> 'code' from g where name = 'cs_grp';
select test.eq('its board by the streak', public.update_group(test.id('cs_grp'), '{"board": "streak"}'), 'ok');
select test.as_user('cs_f');
select test.eq('the friend joins', public.join_group((select code from test.ids where name = 'cs_grp')) ->> 'status', 'joined');
select test.as_user('cs_v');
select test.eq('a group''s Streak board leaves an old streak off', (select m ->> 'metric' from jsonb_array_elements(
  public.group_view_on(test.id('cs_grp'), current_date) -> 'members') m where m -> 'profile' ->> 'id' = test.id('cs_f')::text), '0');
reset role; select test.summary_on(current_date); set role authenticated; select test.as_user('cs_v');
select test.eq('and counts a current one', (select m ->> 'metric' from jsonb_array_elements(
  public.group_view_on(test.id('cs_grp'), current_date) -> 'members') m where m -> 'profile' ->> 'id' = test.id('cs_f')::text), '12');
reset role;
-- Hidden is still null, current or not.
update public.share_settings set friends_show = friends_show & ~2 where user_id = test.id('cs_f');
set role authenticated; select test.as_user('cs_v');
select test.eq('a streak kept private is null, not 0', test.streak_metric('cs_f', 'streak', current_date), 'null');
reset role;
select test.eq('social_metric is still not callable by members', has_function_privilege('authenticated', 'public.social_metric(uuid, text, int)', 'execute'), false);
select test.eq('nor by anon', has_function_privilege('anon', 'public.social_metric(uuid, text, int)', 'execute'), false);
delete from auth.users where raw_user_meta_data ->> 'name' like 'cs_%';

-- ===========================================================================
select label, got, want from test.results where not ok order by n;
select format('current streak: %s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) as result from test.results;
