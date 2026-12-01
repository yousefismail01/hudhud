-- Attacks on the activity feed (20261201110000_activity.sql): what is noted from an upload, who sees it, under
-- which switches, reactions from a fixed list, and what goes with sharing, a friendship and an account.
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
-- A summary with these passages kept (only Juz 1's and Juz 30's are used), a streak and a khatm count.
create or replace function test.upload(kept int[], streak int default 0, khatm int default 0) returns text language plpgsql as $$
declare
  b bytea := decode(repeat('00', 139), 'hex');
  juz smallint[] := array_fill(0::smallint, array[30]);
  p int;
begin
  foreach p in array kept loop
    b := set_byte(b, (p - 1) >> 2, get_byte(b, (p - 1) >> 2) | (2 << (((p - 1) & 3) * 2)));
    if p <= 17 then juz[1] := juz[1] + 1; elsif p >= 518 then juz[30] := juz[30] + 1; end if;
  end loop;
  return public.put_summary(current_date, juz, encode(b, 'hex'), streak, greatest(streak, 1000), 10, 'done', 5, null, khatm,
    current_date, 'all', '{}'::smallint[]);
end $$;
-- The kinds and values in the caller's feed for `who`, as "kind value" sorted.
create or replace function test.seen(who text) returns text language sql as $$
  select coalesce(string_agg((i ->> 'kind') || ' ' || (i ->> 'value'), ', ' order by i ->> 'kind', (i ->> 'value')::int), '')
  from jsonb_array_elements(public.activity_feed() -> 'items') i where i -> 'profile' ->> 'id' = test.id(who)::text
$$;
create or replace function test.item(who text, k text) returns jsonb language sql as $$
  select i from jsonb_array_elements(public.activity_feed() -> 'items') i
  where i -> 'profile' ->> 'id' = test.id(who)::text and i ->> 'kind' = k limit 1
$$;
grant execute on all functions in schema test to anon, authenticated;

insert into auth.users (id, raw_user_meta_data)
select gen_random_uuid(), jsonb_build_object('name', n) from unnest(array['af_a','af_b','af_c','af_d']) n;
insert into test.ids (name, id) select u.raw_user_meta_data ->> 'name', u.id from auth.users u
  where u.raw_user_meta_data ->> 'name' like 'af_%' on conflict (name) do update set id = excluded.id;
update public.profiles p set handle = replace(i.name, 'af_', 'af') || '_h' from test.ids i where i.id = p.id and i.name like 'af_%';

set role authenticated;
select test.as_user('af_a'); select public.set_sharing();
select test.as_user('af_b'); select public.set_sharing();
select test.as_user('af_c'); select public.set_sharing();
select test.as_user('af_d'); select public.set_sharing();
select test.befriend('af_a', 'af_b');
select test.befriend('af_a', 'af_c');

-- ---------------------------------------------------------------- what is noted
select test.as_user('af_a');
select test.eq('the first upload', test.upload(array[1, 556], 6), 'ok');
select test.eq('is a baseline: nothing noted', test.seen('af_a'), '');
select test.eq('An-Nas, Al-Falaq and a 7-day streak', test.upload(array[1, 555, 556], 7), 'ok');
select test.eq('noted: one surah and the streak', test.seen('af_a'), 'streak 7, surah 113');
select test.eq('the same upload again notes nothing new', test.upload(array[1, 555, 556], 7), 'ok');
select test.eq('still the same', test.seen('af_a'), 'streak 7, surah 113');
-- Many surahs at once is an edit, not an achievement; the sections threshold too when it jumps.
select test.eq('ten surahs at once', test.upload(array[1, 545, 546, 547, 548, 549, 550, 551, 552, 553, 554, 555, 556], 8), 'ok');
select test.eq('notes neither the surahs nor the sections', test.seen('af_a'), 'streak 7, surah 113');
select test.eq('a khatm', test.upload(array[1, 545, 546, 547, 548, 549, 550, 551, 552, 553, 554, 555, 556], 8, 1), 'ok');
select test.eq('is noted', test.seen('af_a'), 'khatm 1, streak 7, surah 113');
select test.eq('Juz 30 in full', test.upload(array(select generate_series(518, 556)) || 1, 9, 1), 'ok');
select test.eq('is noted, the jump in sections is not', test.seen('af_a'), 'juz 30, khatm 1, streak 7, surah 113');
-- One section more, past 40: no threshold there; Al-Fatiha's juz goes on, a day's work.
select test.eq('a day''s work past 50', test.upload(array(select generate_series(518, 556)) || array(select generate_series(1, 11)), 10, 1), 'ok');
select test.eq('notes the 50 sections', test.seen('af_a'), 'juz 30, khatm 1, sections 50, streak 7, surah 113');
reset role;
select test.eq('rows are made by the server only', (select count(*)::int from public.milestones where user_id = test.id('af_a')), 5);
set role authenticated;
select test.eq('no one writes one by hand', test.try($$insert into public.milestones (user_id, kind, value, day) values (test.id('af_a'), 'juz', 1, current_date)$$), '42501');

-- ---------------------------------------------------------------- who sees it
select test.as_user('af_b');
select test.eq('a friend sees all of it', test.seen('af_a'), 'juz 30, khatm 1, sections 50, streak 7, surah 113');
select test.eq('and does not own it', test.item('af_a', 'juz') ->> 'mine', 'false');
select test.eq('a friend cannot read the table', (select count(*)::int from public.milestones), 0);
select test.as_user('af_d');
select test.eq('a stranger sees nothing', test.seen('af_a'), '');
select test.as_user('af_a');
select public.set_sharing(friends_show => 127 & ~2);
select test.as_user('af_b');
select test.eq('streak hidden: its milestone goes', test.seen('af_a'), 'juz 30, khatm 1, sections 50, surah 113');
select test.as_user('af_a');
select public.set_sharing(friends_show => 127 & ~1);
select test.as_user('af_b');
select test.eq('map hidden: surahs go, juz stay', test.seen('af_a'), 'juz 30, khatm 1, sections 50, streak 7');
select test.as_user('af_a');
select public.set_sharing(friends_show => 127 & ~16);
select test.as_user('af_b');
select test.eq('reading hidden: the khatm goes', test.seen('af_a'), 'juz 30, sections 50, streak 7, surah 113');
select test.as_user('af_a');
select public.set_sharing(friends_show => 127);
select test.eq('the feed switch', public.set_feed(false), 'ok');
select test.eq('null is no answer', public.set_feed(null), 'bad');
select test.eq('the owner still sees their own', test.seen('af_a'), 'juz 30, khatm 1, sections 50, streak 7, surah 113');
select test.eq('and that it is off', (public.activity_feed() ->> 'feed'), 'false');
select test.as_user('af_b');
select test.eq('feed off: friends see none', test.seen('af_a'), '');
select test.as_user('af_a');
select public.set_feed(true);

-- ---------------------------------------------------------------- reactions
select test.as_user('af_b');
select test.eq('a friend reacts', public.react_milestone((test.item('af_a', 'juz') ->> 'id')::bigint, 'mashaallah'), 'ok');
select test.eq('words from the list only', public.react_milestone((test.item('af_a', 'juz') ->> 'id')::bigint, 'nice one'), 'bad');
select test.eq('and changes it', public.react_milestone((test.item('af_a', 'juz') ->> 'id')::bigint, 'barakallah'), 'ok');
select test.eq('one per person', test.item('af_a', 'juz') -> 'reactions', '{"barakallah": 1}'::jsonb);
select test.eq('they see their own', test.item('af_a', 'juz') ->> 'my_reaction', 'barakallah');
select test.eq('others see no names', test.item('af_a', 'juz') -> 'reactors', 'null'::jsonb);
select test.eq('nor write one by hand', test.try($$insert into public.milestone_reactions (milestone_id, reactor, kind) values (1, test.id('af_b'), 'mashaallah')$$), '42501');
select test.as_user('af_c');
select public.react_milestone((test.item('af_a', 'juz') ->> 'id')::bigint, 'mashaallah');
select test.eq('counts add up', test.item('af_a', 'juz') -> 'reactions', '{"barakallah": 1, "mashaallah": 1}'::jsonb);
select test.as_user('af_d');
select test.eq('a stranger cannot react', public.react_milestone((select max(id) from public.milestones), 'mashaallah'), 'none');
select test.as_user('af_a');
select test.eq('nor the owner to their own', public.react_milestone((test.item('af_a', 'juz') ->> 'id')::bigint, 'mashaallah'), 'none');
select test.eq('the owner sees who', jsonb_array_length(test.item('af_a', 'juz') -> 'reactors'), 2);
select test.as_user('af_c');
select test.eq('taking it back', public.react_milestone((test.item('af_a', 'juz') ->> 'id')::bigint, null), 'ok');
select test.eq('leaves one', test.item('af_a', 'juz') -> 'reactions', '{"barakallah": 1}'::jsonb);

-- ---------------------------------------------------------------- what goes with what
select test.as_user('af_a');
select public.remove_friend(test.id('af_b'));
select test.eq('a removed friend still reacted, but is not named', jsonb_array_length(test.item('af_a', 'juz') -> 'reactors'), 0);
select test.as_user('af_b');
select test.eq('and sees nothing now', test.seen('af_a'), '');
select test.eq('nor can react', public.react_milestone((select 1::bigint), 'mashaallah'), 'none');
select test.as_user('af_a');
select public.stop_sharing();
reset role;
select test.eq('sharing off deletes the milestones', (select count(*)::int from public.milestones where user_id = test.id('af_a')), 0);
select test.eq('and the reactions on them', (select count(*)::int from public.milestone_reactions), 0);
set role authenticated;
select test.eq('not sharing: an empty feed', public.activity_feed() -> 'items', '[]'::jsonb);
select test.eq('and no switch to set', public.set_feed(true), 'sharing_off');
select test.as_user('af_c');
select test.upload(array[1], 6);
select test.upload(array[1], 7);
reset role;
delete from auth.users where id = test.id('af_c');
select test.eq('a deleted account takes its milestones', (select count(*)::int from public.milestones where user_id = test.id('af_c')), 0);

-- ---------------------------------------------------------------- who may call what
select test.eq('signed out may not read', has_function_privilege('anon', 'public.activity_feed()', 'execute'), false);
select test.eq('signed out may not react', has_function_privilege('anon', 'public.react_milestone(bigint, text)', 'execute'), false);
select test.eq('the app may not run the trigger''s work', has_function_privilege('authenticated', 'public.social_sees_milestone(uuid, public.milestones)', 'execute'), false);
select test.eq('the feed writes nothing', (select provolatile::text from pg_proc where proname = 'activity_feed'), 's');
select test.eq('rls is on', (select bool_and(relrowsecurity) from pg_class where relname in ('milestones', 'milestone_reactions')), true);
select test.eq('the surah table has 114', (select cardinality(public.surah_first_passages())), 114);
delete from auth.users where raw_user_meta_data ->> 'name' like 'af_%';

-- ===========================================================================
select label, got, want from test.results where not ok order by n;
select format('activity: %s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) as result from test.results;
