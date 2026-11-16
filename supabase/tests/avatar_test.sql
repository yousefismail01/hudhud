-- The initial-avatar migration, run against a throwaway local Postgres
-- (supabase/tests/run.sh), never on the hosted project. It has been applied
-- once when this starts (after avatar_before.sql); this file applies it again
-- part way to check that a second run moves nobody.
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
create or replace function test.id(n text) returns uuid language sql stable as $$ select id from test.ids where name = n $$;
create or replace function test.as_user(n text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(test.id(n)::text, ''), false);
end $$;
create or replace function test.avatar(n text) returns text language sql as $$ select avatar::text from public.profiles where id = test.id(n) $$;
grant execute on all functions in schema test to anon, authenticated;

insert into test.ids (name, id) select u.raw_user_meta_data ->> 'name', u.id from auth.users u
  where u.raw_user_meta_data ->> 'name' like 'av_%' on conflict (name) do update set id = excluded.id;

-- ===========================================================================
-- The one-time move
select test.eq('the old default moved to a colour', (test.avatar('av_zero')::int between 6 and 11)::text, 'true');
select test.eq('to the colour of her id', test.avatar('av_zero'), public.default_avatar(test.id('av_zero'))::text);
select test.eq('a chosen illustrated avatar stayed', test.avatar('av_art'), '3');
select test.eq('nobody is left on the old default', (select count(*)::text from public.profiles where avatar = 0), '0');

-- ===========================================================================
-- The default colour
select test.eq('always a colour', (select bool_and(public.default_avatar(gen_random_uuid()) between 6 and 11)::text from generate_series(1, 500)), 'true');
select test.eq('the same for the same person', (public.default_avatar(test.id('av_art')) = public.default_avatar(test.id('av_art')))::text, 'true');
select test.eq('every colour is given to someone', (select count(distinct public.default_avatar(gen_random_uuid()))::text from generate_series(1, 2000)), '6');
select test.eq('blue is the commonest', (
  select (count(*) filter (where a = 6) > count(*) filter (where a = 7))::text
  from (select public.default_avatar(gen_random_uuid()) a from generate_series(1, 4000)) x), 'true');

-- A new account starts on its colour.
insert into auth.users (id, raw_user_meta_data) values (gen_random_uuid(), jsonb_build_object('name', 'av_new'));
insert into test.ids (name, id) select 'av_new', u.id from auth.users u where u.raw_user_meta_data ->> 'name' = 'av_new'
  on conflict (name) do update set id = excluded.id;
select test.eq('a new profile starts on a colour', test.avatar('av_new'), public.default_avatar(test.id('av_new'))::text);

-- ===========================================================================
-- Choosing
set role authenticated;
select test.as_user('av_new');
select test.eq('may choose any colour', test.try('update public.profiles set avatar = 11 where id = auth.uid()'), 'ok');
select test.eq('may choose an illustrated one', test.try('update public.profiles set avatar = 5 where id = auth.uid()'), 'ok');
select test.eq('may choose illustrated 0', test.try('update public.profiles set avatar = 0 where id = auth.uid()'), 'ok');
select test.eq('12 is refused', test.try('update public.profiles set avatar = 12 where id = auth.uid()'), '23514');
select test.eq('-1 is refused', test.try('update public.profiles set avatar = -1 where id = auth.uid()'), '23514');
select test.eq('cannot change someone else''s', test.try($$with u as (update public.profiles set avatar = 7 where id = test.id('av_art') returning 1) select 1 / (select count(*) from u)$$), '22012');
reset role;
select test.eq('illustrated 0 was saved', test.avatar('av_new'), '0');
select test.eq('the card carries the number', (public.social_card(test.id('av_zero')) ->> 'avatar'), test.avatar('av_zero'));

-- ===========================================================================
-- Run again: nobody moves, not even the person who has since chosen illustrated 0.
update public.profiles set avatar = 9 where id = test.id('av_zero');
\i supabase/migrations/20261116240000_initial_avatars.sql
select test.eq('second run leaves a chosen 0 alone', test.avatar('av_new'), '0');
select test.eq('and a chosen colour', test.avatar('av_zero'), '9');
select test.eq('and an illustrated one', test.avatar('av_art'), '3');
select test.eq('one check on avatar, 0 to 11', (
  select string_agg(pg_get_constraintdef(c.oid), ' | ') from pg_constraint c
  where c.conrelid = 'public.profiles'::regclass and c.conname = 'profiles_avatar_check'), 'CHECK (((avatar >= 0) AND (avatar <= 11)))');
select test.eq('one start trigger', (select count(*)::text from pg_trigger where tgrelid = 'public.profiles'::regclass and tgname = 'profiles_start_avatar'), '1');

delete from auth.users where id in (select id from test.ids where name like 'av_%');

select label, got, want from test.results where not ok order by n;
select format('avatars: %s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) as result from test.results;
