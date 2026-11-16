-- Attacks on the social migration, run against a throwaway local Postgres with
-- a stub of Supabase's auth schema (supabase/tests/auth_stub.sql), never on the
-- hosted project:
--
--   createdb t && psql -d t -f supabase/tests/auth_stub.sql \
--     -f supabase/migrations/20261116000000_profiles.sql \
--     -f supabase/migrations/20261116120000_social.sql \
--     -f supabase/migrations/20261116140000_private_progress.sql \
--     -f supabase/tests/social_test.sql
--
-- Each check prints PASS or FAIL; the last line counts them.

create schema if not exists test;
grant usage on schema test to anon, authenticated;
create table if not exists test.results (n serial, label text, ok boolean, got text, want text);
grant insert, select on test.results to anon, authenticated;
grant usage on sequence test.results_n_seq to anon, authenticated;
create table if not exists test.ids (name text primary key, id uuid, code text);
grant select, update on test.ids to anon, authenticated;

create or replace function test.eq(label text, got anyelement, want anyelement) returns void language plpgsql as $$
begin
  insert into test.results (label, ok, got, want) values (label, got is not distinct from want, got::text, want::text);
end $$;

-- Runs a statement as the current role and says 'ok' or the error's SQLSTATE.
create or replace function test.try(q text) returns text language plpgsql as $$
begin
  execute q;
  return 'ok';
exception when others then
  return sqlstate;
end $$;

-- One value from a query, as text, run as the current role.
create or replace function test.val(q text) returns text language plpgsql as $$
declare v text;
begin
  execute q into v;
  return v;
exception when others then
  return 'error ' || sqlstate;
end $$;

grant execute on all functions in schema test to anon, authenticated;

create or replace function test.id(n text) returns uuid language sql stable as $$ select id from test.ids where name = n $$;
grant execute on function test.id(text) to anon, authenticated;

-- People.
insert into auth.users (id, raw_user_meta_data)
select gen_random_uuid(), jsonb_build_object('name', n) from unnest(array['alice','bob','carol','dave','tina','sam','sara','otto','gina','gus']) n;
insert into test.ids (name, id) select u.raw_user_meta_data ->> 'name', u.id from auth.users u;
update public.profiles p set handle = i.name || '_h' from test.ids i where i.id = p.id;

-- Act as someone (or nobody).
create or replace function test.as_user(n text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(test.id(n)::text, ''), false);
end $$;
grant execute on function test.as_user(text) to anon, authenticated;

-- A valid summary for `who`: `kept` sections kept, all in Juz 30 (39 sections).
create or replace function test.summary_args(kept int, strength boolean default false) returns text language plpgsql as $$
declare
  juz text := '{' || repeat('0,', 29) || kept || '}';
  bytes bytea := '\x'::bytea;
  b int;
  hexmap text;
begin
  -- Passages 518..556 are Juz 30's 39; mark the last `kept` as kept (state 2).
  bytes := decode(repeat('00', 139), 'hex');
  for p in (556 - kept + 1)..556 loop
    b := get_byte(bytes, (p - 1) >> 2);
    bytes := set_byte(bytes, (p - 1) >> 2, b | (2 << (((p - 1) & 3) * 2)));
  end loop;
  hexmap := encode(bytes, 'hex');
  return format($f$current_date, '%s'::smallint[], '%s', 12, 30, 2400, 'done', 25, 100, 1, current_date, 'all', '{}'::smallint[], %s$f$,
    juz, hexmap, case when strength then quote_literal(repeat('ff', 139)) else 'null' end);
end $$;
grant execute on function test.summary_args(int, boolean) to anon, authenticated;

-- ===========================================================================
-- Signed out
set role anon;
select test.as_user(null);
select test.eq('anon cannot read profiles', test.try('select * from public.profiles'), '42501');
select test.eq('anon cannot read summaries', test.try('select * from public.summaries'), '42501');
select test.eq('anon cannot call put_summary', test.try('select public.put_summary(' || test.summary_args(1) || ')'), '42501');
select test.eq('anon cannot find_profile', test.try($$select public.find_profile('alice_h')$$), '42501');
select test.eq('anon cannot join_group', test.try($$select public.join_group('AAAAAAAA')$$), '42501');
select test.eq('anon cannot read groups', test.try('select * from public.groups'), '42501');
select test.eq('anon cannot report', test.try($$select public.report(null, null, 'spam')$$), '42501');
reset role;

-- ===========================================================================
-- Sharing and the summary
set role authenticated;
select test.as_user('alice');
select test.eq('put_summary needs sharing', test.val('select public.put_summary(' || test.summary_args(3) || ')'), 'sharing_off');
select test.eq('record_activity needs sharing', test.val('select public.record_activity(current_date, 10, 100, 1, 0, true)'), 'sharing_off');
select test.eq('set_sharing defaults', test.val('select (public.set_sharing()).friends_show::text'), '127');
select test.eq('set_sharing group default', test.val('select groups_show::text from public.share_settings'), '119');
select test.eq('set_sharing class default', test.val('select classes_show::text from public.share_settings'), '99');
select test.eq('eighth bit refused', test.try('select public.set_sharing(128)'), '22023');
select test.eq('negative mask refused', test.try('select public.set_sharing(null, -1)'), '22023');
select test.eq('put_summary ok', test.val('select public.put_summary(' || test.summary_args(3) || ')'), 'ok');
select test.eq('sections derived', test.val('select sections_kept::text from public.summaries'), '3');
select test.eq('kept above juz total refused', test.val('select public.put_summary(' || replace(test.summary_args(3), ',3}', ',40}') || ')'), 'bad');
select test.eq('map disagreeing with counts refused', test.val('select public.put_summary(' || replace(test.summary_args(3), ',3}', ',2}') || ')'), 'bad');
select test.eq('old day refused', test.val('select public.put_summary(' || replace(test.summary_args(3), 'current_date,', 'current_date - 5,') || ')'), 'bad_day');
select test.eq('future day refused', test.val('select public.put_summary(' || replace(test.summary_args(3), 'current_date,', 'current_date + 3,') || ')'), 'bad_day');
select test.eq('impossible minutes refused', test.val('select public.put_summary(' || replace(test.summary_args(3), '''done'', 25', '''done'', 5000') || ')'), 'bad');
select test.eq('best below streak refused', test.val('select public.put_summary(' || replace(test.summary_args(3), '12, 30', '12, 3') || ')'), 'bad');
select test.eq('not a student: no teacher detail', test.val('select public.put_summary(' || test.summary_args(3, true) || ')'), 'ok');
select test.eq('teacher detail not stored', test.val('select count(*)::text from public.teacher_detail'), '0');
select test.eq('cannot insert summary directly', test.try($$insert into public.summaries (user_id, day, juz_kept, sections_kept, juz_complete, streak, best_streak, noor, today, today_minutes, khatm_count, goal) values (auth.uid(), current_date, '{}', 0, 0, 0, 0, 0, 'none', 0, 0, 'all')$$), '42501');
select test.eq('cannot update summary directly', test.try($$update public.summaries set noor = 999999$$), '42501');
select test.eq('cannot write share_settings directly', test.try($$update public.share_settings set friends_show = 0$$), '42501');
select test.eq('cannot call internal summary', test.try($$select public.social_summary(auth.uid(), 31)$$), '42501');
select test.eq('cannot call internal hand over', test.try($$select public.social_hand_over(gen_random_uuid())$$), '42501');
select test.eq('cannot call internal friends check', test.try($$select public.social_friends(auth.uid(), auth.uid())$$), '42501');

-- Activity
select test.eq('activity ok', test.val('select public.record_activity(current_date, 20, 150, 1, 30, true)'), 'ok');
select test.eq('activity yesterday ok', test.val('select public.record_activity(current_date - 1, 10, 100, 0, 0, true)'), 'ok');
select test.eq('activity 3 days back refused', test.val('select public.record_activity(current_date - 3, 10, 100, 0, 0, true)'), 'bad_day');
select test.eq('activity tomorrow+2 refused', test.val('select public.record_activity(current_date + 2, 10, 100, 0, 0, true)'), 'bad_day');
select test.eq('activity impossible noor refused', test.val('select public.record_activity(current_date, 10, 99999, 0, 0, true)'), 'bad');
select test.eq('activity impossible sections refused', test.val('select public.record_activity(current_date, 10, 10, 200, 0, true)'), 'bad');
select test.eq('activity noor without recitation refused', test.val('select public.record_activity(current_date, 0, 10, 0, 0, false)'), 'bad');
select test.eq('activity lower replay ok', test.val('select public.record_activity(current_date, 5, 10, 0, 0, true)'), 'ok');
select test.eq('activity never lowered', test.val('select noor::text from public.daily_activity where day = current_date'), '150');
select test.eq('activity null minutes keeps', test.val('select public.record_activity(current_date, null, 150, 1, 30, true)'), 'ok');
select test.eq('activity minutes kept', test.val('select minutes::text from public.daily_activity where day = current_date'), '20');
select test.eq('cannot insert activity directly', test.try($$insert into public.daily_activity (user_id, day, noor, recited) values (auth.uid(), current_date - 10, 5000, true)$$), '42501');
reset role;
-- Back-dating is also stopped below the API: even the owner of an old row cannot rewrite it.
update public.daily_activity set day = current_date - 10 where user_id = test.id('alice') and day = current_date - 1;
set role authenticated;
select test.as_user('alice');
select test.eq('old row not rewritable', test.val($$select public.record_activity(current_date - 10, 10, 5000, 0, 0, true)$$), 'bad_day');

-- ===========================================================================
-- Strangers and enumeration
select test.as_user('carol');
select test.eq('stranger sees no other profile', test.val('select count(*)::text from public.profiles'), '1');
select test.eq('stranger sees no summary', test.val('select count(*)::text from public.summaries'), '0');
select test.eq('stranger sees no activity', test.val('select count(*)::text from public.daily_activity'), '0');
select test.eq('stranger sees no share settings', test.val('select count(*)::text from public.share_settings'), '0');
select test.eq('stranger sees no groups', test.val('select count(*)::text from public.groups'), '0');
select test.eq('reports unreadable', test.try('select * from public.reports'), '42501');
select test.eq('group codes unreadable', test.try('select * from public.group_codes'), '42501');
select test.eq('rate events unreadable', test.try('select * from public.rate_events'), '42501');
select test.eq('find by exact handle', test.val($$select public.find_profile('alice_h') -> 'profile' ->> 'handle'$$), 'alice_h');
select test.eq('no prefix search', test.val($$select public.find_profile('alice') ->> 'status'$$), 'none');
select test.eq('no wildcard search', test.val($$select public.find_profile('%') ->> 'status'$$), 'none');
select test.eq('handle_available sees taken handles', test.val($$select public.handle_available('alice_h')::text$$), 'false');
select test.eq('handle_available own handle free', test.val($$select public.handle_available('carol_h')::text$$), 'true');
do $$ begin for i in 1..26 loop perform public.find_profile('nobody' || i); end loop; end $$;
select test.eq('30th lookup allowed', test.val($$select public.find_profile('nobody') ->> 'status'$$), 'none');
select test.eq('31st lookup limited', test.val($$select public.find_profile('alice_h') ->> 'status'$$), 'limited');

-- ===========================================================================
-- Friends
select test.as_user('bob');
select test.eq('request needs sharing', test.val($$select public.send_friend_request(test.id('alice'))$$), 'sharing_off');
select public.set_sharing();
select test.eq('request sent', test.val($$select public.send_friend_request(test.id('alice'))$$), 'sent');
select test.eq('request again pending', test.val($$select public.send_friend_request(test.id('alice'))$$), 'pending');
select test.eq('requester sees recipient profile', test.val($$select count(*)::text from public.profiles where id = test.id('alice')$$), '1');
select test.eq('cannot accept own request', test.val($$select public.respond_friend_request(test.id('alice'), true)$$), 'none');
select test.eq('cannot insert friendship directly', test.try($$insert into public.friendships (low, high) values (least(auth.uid(), test.id('carol')), greatest(auth.uid(), test.id('carol')))$$), '42501');
select test.eq('not yet a friend: no summary', test.val($$select public.friends_view() -> 'friends' ->> 0$$), null::text);
select test.as_user('carol');
select test.eq('third party cannot accept', test.val($$select public.respond_friend_request(test.id('bob'), true)$$), 'none');
select test.as_user('alice');
select test.eq('incoming request listed', test.val($$select public.friends_view() -> 'incoming' -> 0 -> 'profile' ->> 'handle'$$), 'bob_h');
select test.eq('accept', test.val($$select public.respond_friend_request(test.id('bob'), true)$$), 'accepted');
select test.as_user('bob');
select test.eq('friend sees summary', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'sections_kept'$$), '3');
select test.eq('friend sees streak', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'streak'$$), '12');
select test.eq('friend sees map', test.val($$select length(public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'passages')::text$$), '278');
select test.eq('friend board noor week', test.val($$select public.friends_view('noor_week') -> 'friends' -> 0 ->> 'metric'$$), '150');
select test.eq('friend still cannot read summary table', test.val($$select count(*)::text from public.summaries where user_id = test.id('alice')$$), '0');
select test.eq('friend cannot read teacher detail', test.val($$select count(*)::text from public.teacher_detail$$), '0');
select test.as_user('alice');
select public.set_sharing(0, null, null);
select test.as_user('bob');
select test.eq('hidden streak not shown', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'streak'$$), null::text);
select test.eq('hidden map not shown', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'passages'$$), null::text);
select test.eq('hidden minutes not shown', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'today_minutes'$$), null::text);
select test.eq('streak board hidden', test.val($$select public.friends_view('streak') -> 'friends' -> 0 ->> 'metric'$$), null::text);

-- Keeping what is memorized private (20261116140000_private_progress.sql).
-- Everything off: a friend gets a name, a handle and an avatar, and nothing else.
select test.eq('all off: still a friend with a card', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'profile' ->> 'handle'$$), 'alice_h');
select test.eq('all off: card is id, name, handle, avatar only', test.val($$select (select string_agg(k, ',' order by k) from jsonb_object_keys(public.friends_view() -> 'friends' -> 0 -> 'profile') k)$$), 'avatar,display_name,handle,id');
select test.eq('all off: summary is day and show only', test.val($$select (select string_agg(k, ',' order by k) from jsonb_object_keys(public.friends_view() -> 'friends' -> 0 -> 'summary') k)$$), 'day,show');
select test.eq('all off: no sections kept', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'sections_kept'$$), null::text);
select test.eq('all off: no juz complete', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'juz_complete'$$), null::text);
select test.eq('all off: no per-juz counts', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'juz_kept'$$), null::text);
select test.eq('all off: no map', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'passages'$$), null::text);
select test.eq('all off: no goal', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'goal'$$), null::text);
select test.eq('all off: no noor', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'noor'$$), null::text);
select test.eq('all off: no level', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'level'$$), null::text);
select test.eq('all off: no last active', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'last_active'$$), null::text);
select test.eq('all off: no figure on board noor_week', test.val($$select public.friends_view('noor_week') -> 'friends' -> 0 ->> 'metric'$$), null::text);
select test.eq('all off: no figure on board sections_month', test.val($$select public.friends_view('sections_month') -> 'friends' -> 0 ->> 'metric'$$), null::text);
select test.eq('all off: no figure on board days_week', test.val($$select public.friends_view('days_week') -> 'friends' -> 0 ->> 'metric'$$), null::text);
select test.eq('all off: no figure on board streak', test.val($$select public.friends_view('streak') -> 'friends' -> 0 ->> 'metric'$$), null::text);
select test.eq('all off: no figure on board sections_kept', test.val($$select public.friends_view('sections_kept') -> 'friends' -> 0 ->> 'metric'$$), null::text);
select test.eq('all off: summary table still closed', test.val($$select count(*)::text from public.summaries where user_id = test.id('alice')$$), '0');
select test.eq('all off: activity table still closed', test.val($$select count(*)::text from public.daily_activity where user_id = test.id('alice')$$), '0');
select test.eq('all off: another person settings closed', test.val($$select count(*)::text from public.share_settings where user_id = test.id('alice')$$), '0');
select test.eq('all off: internal summary not callable', test.try($$select public.social_summary(test.id('alice'), 127)$$), '42501');
select test.eq('all off: internal metric not callable', test.try($$select public.social_metric(test.id('alice'), 'sections_month', 127)$$), '42501');
select test.eq('set_sharing only ever writes the caller', test.val($$select ((public.set_sharing(127)).user_id = test.id('bob'))::text$$), 'true');
select test.eq('all off: still hidden after the viewer sets their own bits', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'sections_kept'$$), null::text);
-- The old five bits alone no longer show what is memorized: the map needs "kept" too.
select test.as_user('alice');
select public.set_sharing(31, null, null);
select test.as_user('bob');
select test.eq('kept off: map hidden though its bit is on', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'passages'$$), null::text);
select test.eq('kept off: per-juz counts hidden', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'juz_kept'$$), null::text);
select test.eq('kept off: totals hidden', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'sections_kept'$$), null::text);
select test.eq('kept off: goal hidden', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'goal'$$), null::text);
select test.eq('kept off: noor hidden', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'noor'$$), null::text);
select test.eq('kept off: streak still shown', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'streak'$$), '12');
select test.eq('kept off: last active goes with the streak', test.val($$select ((public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'last_active') is not null)::text$$), 'true');
select test.eq('kept off: khatm still shown', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'khatm_position'$$), '100');
select test.eq('kept off: sections board hidden', test.val($$select public.friends_view('sections_month') -> 'friends' -> 0 ->> 'metric'$$), null::text);
select test.eq('kept off: streak board shown', test.val($$select public.friends_view('streak') -> 'friends' -> 0 ->> 'metric'$$), '12');
-- Kept and noor on, the rest off.
select test.as_user('alice');
select public.set_sharing(96, null, null);
select test.as_user('bob');
select test.eq('kept on: totals shown', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'sections_kept'$$), '3');
select test.eq('kept on: goal shown', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'goal'$$), 'all');
select test.eq('kept on, map off: map hidden', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'passages'$$), null::text);
select test.eq('noor on: noor shown', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'noor'$$), '2400');
select test.eq('noor on: noor board shown', test.val($$select public.friends_view('noor_week') -> 'friends' -> 0 ->> 'metric'$$), '150');
select test.eq('streak off: no last active', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'last_active'$$), null::text);
-- Noor alone off.
select test.as_user('alice');
select public.set_sharing(63, null, null);
select test.as_user('bob');
select test.eq('noor off: noor hidden', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'noor'$$), null::text);
select test.eq('noor off: level hidden', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'level'$$), null::text);
select test.eq('noor off: map shown', test.val($$select length(public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'passages')::text$$), '278');
select test.eq('own figure always there', test.val($$select ((public.friends_view('noor_week') ->> 'me') is not null)::text$$), 'true');
select test.as_user('alice');
select public.set_sharing(127, null, null);

-- A viewer who does not share sees nobody.
select test.as_user('gina');
select test.eq('non-sharer request refused', test.val($$select public.send_friend_request(test.id('alice'))$$), 'sharing_off');

-- Blocks
select test.as_user('dave');
select public.set_sharing();
select test.eq('dave requests alice', test.val($$select public.send_friend_request(test.id('alice'))$$), 'sent');
select test.as_user('alice');
select test.eq('alice blocks dave', test.val($$select public.block_user(test.id('dave'))$$), 'ok');
select test.eq('block clears request', test.val($$select jsonb_array_length(public.friends_view() -> 'incoming')::text$$), '0');
select test.as_user('dave');
select test.eq('blocked cannot find', test.val($$select public.find_profile('alice_h') ->> 'status'$$), 'none');
select test.eq('blocked cannot request', test.val($$select public.send_friend_request(test.id('alice'))$$), 'unavailable');
select test.eq('blocked cannot see profile', test.val($$select count(*)::text from public.profiles where id = test.id('alice')$$), '0');
select test.eq('blocked cannot see block list', test.val($$select count(*)::text from public.blocks$$), '0');
select test.eq('blocked cannot unblock self', test.val($$select public.unblock_user(test.id('dave'))$$), 'ok');
select test.as_user('alice');
select test.eq('block holds', test.val($$select count(*)::text from public.blocks$$), '1');

-- Friend codes
select test.as_user('alice');
update test.ids set code = public.my_friend_code() where name = 'alice';
select test.eq('code is stable', test.val($$select (public.my_friend_code() = (select code from test.ids where name = 'alice'))::text$$), 'true');
select test.as_user('carol');
select public.set_sharing();
select test.eq('redeem code sends request', test.val($$select public.redeem_friend_code(lower((select code from test.ids where name = 'alice'))) ->> 'status'$$), 'sent');
select test.as_user('dave');
select test.eq('blocked cannot redeem', test.val($$select public.redeem_friend_code((select code from test.ids where name = 'alice')) ->> 'status'$$), 'not_found');
select test.as_user('alice');
select test.eq('rotated code differs', test.val($$select (public.my_friend_code(true) <> (select code from test.ids where name = 'alice'))::text$$), 'true');

-- ===========================================================================
-- Groups
select test.as_user('alice');
update test.ids set code = (select public.create_group('group', '  Halaqa  ', 3, 2) ->> 'code') where name = 'alice';
update test.ids set id = (select id from public.groups where name = 'Halaqa') where name = 'alice';
reset role;
insert into test.ids (name, id, code) select 'halaqa', g.id, c.code from public.groups g join public.group_codes c on c.group_id = g.id where g.name = 'Halaqa';
update test.ids set id = (select id from auth.users where raw_user_meta_data ->> 'name' = 'alice'), code = null where name = 'alice';
set role authenticated;
select test.as_user('alice');
select test.eq('owner sees code', test.val($$select (public.group_code(test.id('halaqa')) = (select code from test.ids where name = 'halaqa'))::text$$), 'true');

select test.as_user('bob');
select test.eq('stranger cannot read code', test.val($$select public.group_code(test.id('halaqa'))$$), null::text);
select test.eq('stranger cannot view group', test.val($$select public.group_view(test.id('halaqa'))::text$$), null::text);
do $$ begin for i in 1..10 loop perform public.join_group('WRONG' || i); end loop; end $$;
select test.eq('code guessing limited', test.val($$select public.join_group((select code from test.ids where name = 'halaqa')) ->> 'status'$$), 'limited');
reset role;
delete from public.rate_events where user_id = test.id('bob');
set role authenticated;
select test.as_user('bob');
select test.eq('join with code', test.val($$select public.join_group(lower((select code from test.ids where name = 'halaqa'))) ->> 'status'$$), 'joined');
select test.eq('member sees owner summary', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('halaqa')) -> 'members') m where m -> 'profile' ->> 'handle' = 'alice_h') -> 'summary' ->> 'streak'$$), '12');
select test.eq('group default hides minutes', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('halaqa')) -> 'members') m where m -> 'profile' ->> 'handle' = 'alice_h') -> 'summary' ->> 'today_minutes'$$), null::text);
select test.eq('board metric', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('halaqa')) -> 'members') m where m -> 'profile' ->> 'handle' = 'alice_h') ->> 'metric'$$), '150');
-- A member who keeps what they memorized private from groups (friends still see it).
select test.eq('group default shows totals', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('halaqa')) -> 'members') m where m -> 'profile' ->> 'handle' = 'alice_h') -> 'summary' ->> 'sections_kept'$$), '3');
select test.as_user('alice');
select public.set_sharing(null, 2, null);
select test.as_user('bob');
select test.eq('group: totals hidden', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('halaqa')) -> 'members') m where m -> 'profile' ->> 'handle' = 'alice_h') -> 'summary' ->> 'sections_kept'$$), null::text);
select test.eq('group: map hidden', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('halaqa')) -> 'members') m where m -> 'profile' ->> 'handle' = 'alice_h') -> 'summary' ->> 'passages'$$), null::text);
select test.eq('group: per-juz counts hidden', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('halaqa')) -> 'members') m where m -> 'profile' ->> 'handle' = 'alice_h') -> 'summary' ->> 'juz_kept'$$), null::text);
select test.eq('group: goal hidden', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('halaqa')) -> 'members') m where m -> 'profile' ->> 'handle' = 'alice_h') -> 'summary' ->> 'goal'$$), null::text);
select test.eq('group: noor hidden', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('halaqa')) -> 'members') m where m -> 'profile' ->> 'handle' = 'alice_h') -> 'summary' ->> 'noor'$$), null::text);
select test.eq('group: left off the noor board', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('halaqa')) -> 'members') m where m -> 'profile' ->> 'handle' = 'alice_h') ->> 'metric'$$), null::text);
select test.eq('group: streak still shown', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('halaqa')) -> 'members') m where m -> 'profile' ->> 'handle' = 'alice_h') -> 'summary' ->> 'streak'$$), '12');
select test.eq('group: still a member with a card', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('halaqa')) -> 'members') m where m -> 'profile' ->> 'handle' = 'alice_h') -> 'profile' ->> 'handle'$$), 'alice_h');
select test.eq('friends audience unaffected', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'sections_kept'$$), '3');
select test.as_user('alice');
select test.eq('goal set while private', test.val($$select public.set_group_goal(test.id('halaqa'), '{30}', null, null, current_date + 90)$$), 'ok');
select test.eq('private member not counted in a juz goal', test.val($$select public.group_view(test.id('halaqa')) -> 'goal' ->> 'kept'$$), '0');
select test.eq('sections goal set', test.val($$select public.set_group_goal(test.id('halaqa'), null, 100, current_date - 1, current_date + 90)$$), 'ok');
select test.eq('private member not counted in a sections goal', test.val($$select public.group_view(test.id('halaqa')) -> 'goal' ->> 'kept'$$), '0');
select public.set_sharing(null, 119, null);
select test.eq('counted once shown', test.val($$select public.group_view(test.id('halaqa')) -> 'goal' ->> 'kept'$$), '1');
select test.eq('goal cleared', test.val($$select public.set_group_goal(test.id('halaqa'), null, null, null, null)$$), 'ok');
select test.as_user('bob');
select test.eq('member cannot update group', test.val($$select public.update_group(test.id('halaqa'), '{"name":"Mine"}')$$), 'forbidden');
select test.eq('member cannot promote self', test.val($$select public.set_member_role(test.id('halaqa'), auth.uid(), 'admin')$$), 'forbidden');
select test.eq('member cannot remove owner', test.val($$select public.remove_member(test.id('halaqa'), test.id('alice'))$$), 'forbidden');
select test.eq('member cannot rotate code', test.val($$select public.group_code(test.id('halaqa'), true)$$), null::text);
select test.eq('member cannot write members', test.try($$update public.group_members set role = 'owner' where user_id = auth.uid()$$), '42501');
select test.eq('member cannot insert members', test.try($$insert into public.group_members (group_id, user_id, role) values (test.id('halaqa'), test.id('carol'), 'admin')$$), '42501');
select test.eq('member cannot write groups', test.try($$update public.groups set name = 'x'$$), '42501');
select test.eq('member cannot delete group', test.val($$select public.delete_group(test.id('halaqa'))$$), 'forbidden');

select test.as_user('alice');
select test.eq('owner sets board', test.val($$select public.update_group(test.id('halaqa'), '{"board":"days_week","colour":5}')$$), 'ok');
select test.eq('bad board refused', test.val($$select public.update_group(test.id('halaqa'), '{"board":"global"}')$$), 'bad');
select test.eq('goal set', test.val($$select public.set_group_goal(test.id('halaqa'), '{30}', null, null, current_date + 90)$$), 'ok');
select test.eq('goal progress', test.val($$select public.group_view(test.id('halaqa')) -> 'goal' ->> 'kept'$$), '3');
select test.eq('goal needs juz sections', test.val($$select public.group_view(test.id('halaqa')) -> 'goal' ->> 'needed'$$), '39');

select test.as_user('gus');
select public.set_sharing();
select test.eq('gus joins', test.val($$select public.join_group((select code from test.ids where name = 'halaqa')) ->> 'status'$$), 'joined');
select test.as_user('alice');
select test.eq('owner removes gus', test.val($$select public.remove_member(test.id('halaqa'), test.id('gus'))$$), 'ok');
select test.as_user('gus');
select test.eq('removed sees nothing', test.val($$select public.group_view(test.id('halaqa'))::text$$), null::text);
select test.eq('removed sees no group row', test.val($$select count(*)::text from public.groups$$), '0');
select test.eq('removed sees no members', test.val($$select count(*)::text from public.group_members$$), '0');
select test.eq('removed cannot rejoin', test.val($$select public.join_group((select code from test.ids where name = 'halaqa')) ->> 'status'$$), 'not_found');

-- Blocks hide summaries inside groups too.
select test.as_user('dave');
select test.eq('dave joins halaqa', test.val($$select public.join_group((select code from test.ids where name = 'halaqa')) ->> 'status'$$), 'joined');
select test.eq('blocked member sees no summary', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('halaqa')) -> 'members') m where m -> 'profile' ->> 'handle' = 'alice_h') ->> 'summary'$$), null::text);

-- ===========================================================================
-- Classes
select test.as_user('tina');
reset role;
set role authenticated;
select test.as_user('tina');
select test.eq('teacher makes class without sharing', test.val($$select public.create_group('class', 'Juz Amma') ->> 'status'$$), 'ok');
reset role;
insert into test.ids (name, id, code) select 'class', g.id, c.code from public.groups g join public.group_codes c on c.group_id = g.id where g.name = 'Juz Amma';
set role authenticated;
select test.as_user('otto');
select public.create_group('class', 'Other class');
reset role;
insert into test.ids (name, id) select 'other', g.id from public.groups g where g.name = 'Other class';
set role authenticated;

select test.as_user('sam');
select public.set_sharing(null, null, 0);
select test.eq('sam joins', test.val($$select public.join_group((select code from test.ids where name = 'class')) ->> 'status'$$), 'joined');
select test.eq('student detail stored', test.val('select public.put_summary(' || test.summary_args(5, true) || ')'), 'ok');
select test.eq('student reads own detail', test.val($$select count(*)::text from public.teacher_detail$$), '1');
select public.record_activity(current_date, 15, 90, 1, 0, true);
select test.eq('student cannot see class code', test.val($$select public.group_code(test.id('class'))$$), null::text);
select test.eq('student cannot record check', test.val($$select public.record_check(test.id('class'), auth.uid(), current_date, 1, 7, 'solid', 'me') ->> 'status'$$), 'forbidden');
select test.eq('student cannot assign', test.val($$select public.create_assignment(test.id('class'), null, 6222, 6236, null, null, null, null) ->> 'status'$$), 'forbidden');

select test.as_user('sara');
select public.set_sharing();
select test.eq('sara joins', test.val($$select public.join_group((select code from test.ids where name = 'class')) ->> 'status'$$), 'joined');
select test.eq('classmate hidden in view', test.val($$select (select count(*) from jsonb_array_elements(public.group_view(test.id('class')) -> 'members') m where m -> 'profile' ->> 'handle' = 'sam_h')::text$$), '0');
select test.eq('student sees teacher', test.val($$select (select count(*) from jsonb_array_elements(public.group_view(test.id('class')) -> 'members') m where m -> 'profile' ->> 'handle' = 'tina_h')::text$$), '1');
select test.eq('classmate hidden in table', test.val($$select count(*)::text from public.group_members where user_id = test.id('sam')$$), '0');
select test.eq('classmate profile hidden', test.val($$select count(*)::text from public.profiles where id = test.id('sam')$$), '0');
select test.eq('classmate detail hidden', test.val($$select count(*)::text from public.teacher_detail where user_id = test.id('sam')$$), '0');

select test.as_user('tina');
select test.eq('teacher sees student summary in full', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('class')) -> 'members') m where m -> 'profile' ->> 'handle' = 'sam_h') -> 'summary' ->> 'streak'$$), '12');
select test.eq('teacher sees totals though the student hides everything from classmates', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('class')) -> 'members') m where m -> 'profile' ->> 'handle' = 'sam_h') -> 'summary' ->> 'sections_kept'$$), '5');
select test.eq('teacher sees the map regardless', test.val($$select length((select m from jsonb_array_elements(public.group_view(test.id('class')) -> 'members') m where m -> 'profile' ->> 'handle' = 'sam_h') -> 'summary' ->> 'passages')::text$$), '278');
select test.eq('teacher sees noor regardless', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('class')) -> 'members') m where m -> 'profile' ->> 'handle' = 'sam_h') -> 'summary' ->> 'noor'$$), '2400');
select test.eq('teacher sees strength', test.val($$select length((select m from jsonb_array_elements(public.group_view(test.id('class')) -> 'members') m where m -> 'profile' ->> 'handle' = 'sam_h') -> 'teacher' ->> 'strength')::text$$), '278');
select test.eq('teacher sees days recited', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('class')) -> 'members') m where m -> 'profile' ->> 'handle' = 'sam_h') -> 'teacher' ->> 'days_7'$$), '1');
select test.eq('teacher still cannot read detail table', test.val($$select count(*)::text from public.teacher_detail$$), '0');
reset role;
insert into test.ids (name, id) values ('a_sam', null), ('a_all', null), ('c_sam', null);
set role authenticated;
select test.as_user('tina');
update test.ids set id = (public.create_assignment(test.id('class'), test.id('sam'), 6222, 6236, 6126, 6221, current_date + 7, 'Al-Mutaffifin, slowly') ->> 'id')::uuid where name = 'a_sam';
update test.ids set id = (public.create_assignment(test.id('class'), null, null, null, 6205, 6236, current_date + 7, null) ->> 'id')::uuid where name = 'a_all';
select test.eq('assignment made', test.val($$select (test.id('a_sam') is not null and test.id('a_all') is not null)::text$$), 'true');
select test.eq('assignment needs a range', test.val($$select public.create_assignment(test.id('class'), null, null, null, null, null, null, null) ->> 'status'$$), 'bad');
select test.eq('assignment range bounds', test.val($$select public.create_assignment(test.id('class'), null, 6300, 6400, null, null, null, null) ->> 'status'$$), 'bad');
select test.eq('assignment backwards range', test.val($$select public.create_assignment(test.id('class'), null, 20, 10, null, null, null, null) ->> 'status'$$), 'bad');
select test.eq('not to a non-member', test.val($$select public.create_assignment(test.id('class'), test.id('bob'), 1, 7, null, null, null, null) ->> 'status'$$), 'bad');
update test.ids set id = (public.record_check(test.id('class'), test.id('sam'), current_date, 6222, 6236, 'shaky', 'Watch ayah 14') ->> 'id')::uuid where name = 'c_sam';
select test.eq('check made', test.val($$select (test.id('c_sam') is not null)::text$$), 'true');
select test.eq('check rating bounded', test.val($$select public.record_check(test.id('class'), test.id('sam'), current_date, 1, 7, 'perfect', null) ->> 'status'$$), 'bad');
select public.record_check(test.id('class'), test.id('sam'), current_date, 1, 7, 'solid', repeat('x', 900) || E'\n\u0007');
select test.eq('note clipped', test.val($$select max(length(note))::text from public.checks$$), '200');
select test.eq('control characters stripped', test.val($$select count(*)::text from public.checks where note ~ '[[:cntrl:]]'$$), '0');

select test.as_user('otto');
select test.eq('other teacher cannot view class', test.val($$select public.group_view(test.id('class'))::text$$), null::text);
select test.eq('other teacher sees no assignments', test.val($$select count(*)::text from public.assignments where class_id = test.id('class')$$), '0');
select test.eq('other teacher sees no checks', test.val($$select count(*)::text from public.checks$$), '0');
select test.eq('other teacher cannot assign', test.val($$select public.create_assignment(test.id('class'), test.id('sam'), 1, 7, null, null, null, null) ->> 'status'$$), 'forbidden');
select test.eq('other teacher cannot check', test.val($$select public.record_check(test.id('class'), test.id('sam'), current_date, 1, 7, 'weak', null) ->> 'status'$$), 'forbidden');
select test.eq('other teacher cannot check into own class', test.val($$select public.record_check(test.id('other'), test.id('sam'), current_date, 1, 7, 'weak', null) ->> 'status'$$), 'bad');
select test.eq('other teacher cannot delete assignment', test.val($$select public.delete_assignment(test.id('a_sam'))$$), 'forbidden');

select test.as_user('sara');
select test.eq('student sees class-wide only', test.val($$select count(*)::text from public.assignments$$), '1');
select test.eq('student sees no other checks', test.val($$select count(*)::text from public.checks$$), '0');
select test.eq('student cannot mark another done', test.val($$select public.set_assignment_done(test.id('a_sam'), true)$$), 'forbidden');
select test.eq('student cannot apply another check', test.val($$select public.mark_check_applied(test.id('c_sam'))$$), 'forbidden');
select test.eq('student marks class work done', test.val($$select public.set_assignment_done(test.id('a_all'), true)$$), 'ok');

select test.as_user('sam');
select test.eq('student sees own and class-wide', test.val($$select count(*)::text from public.assignments$$), '2');
select test.eq('student sees own checks', test.val($$select count(*)::text from public.checks$$), '2');
select test.eq('student marks own done', test.val($$select public.set_assignment_done(test.id('a_sam'), true)$$), 'ok');
select test.eq('student applies own check', test.val($$select public.mark_check_applied(test.id('c_sam'))$$), 'ok');
select test.eq('student sees others done? no', test.val($$select count(*)::text from public.assignment_done$$), '1');
select test.eq('student cannot remove teacher', test.val($$select public.remove_member(test.id('class'), test.id('tina'))$$), 'forbidden');

select test.as_user('tina');
select test.eq('teacher sees done', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('class')) -> 'members') m where m -> 'profile' ->> 'handle' = 'sam_h') -> 'teacher' ->> 'done'$$), '1');
select test.eq('teacher sees all done', test.val($$select count(*)::text from public.assignment_done$$), '2');
select test.eq('peers visible on', test.val($$select public.update_group(test.id('class'), '{"peers_visible":true}')$$), 'ok');
select test.as_user('sara');
select test.eq('classmate visible when allowed', test.val($$select (select count(*) from jsonb_array_elements(public.group_view(test.id('class')) -> 'members') m where m -> 'profile' ->> 'handle' = 'sam_h')::text$$), '1');
select test.eq('classmate summary under their class bits (0)', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('class')) -> 'members') m where m -> 'profile' ->> 'handle' = 'sam_h') -> 'summary' ->> 'streak'$$), null::text);
select test.eq('classmate: totals hidden under class bits (0)', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('class')) -> 'members') m where m -> 'profile' ->> 'handle' = 'sam_h') -> 'summary' ->> 'sections_kept'$$), null::text);
select test.eq('classmate: map hidden', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('class')) -> 'members') m where m -> 'profile' ->> 'handle' = 'sam_h') -> 'summary' ->> 'passages'$$), null::text);
select test.eq('classmate: noor hidden', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('class')) -> 'members') m where m -> 'profile' ->> 'handle' = 'sam_h') -> 'summary' ->> 'noor'$$), null::text);
select test.eq('classmate: no figure on the board', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('class')) -> 'members') m where m -> 'profile' ->> 'handle' = 'sam_h') ->> 'metric'$$), null::text);
select test.eq('classmate never gets teacher detail', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('class')) -> 'members') m where m -> 'profile' ->> 'handle' = 'sam_h') ->> 'teacher'$$), null::text);
select test.eq('classmate still cannot read checks', test.val($$select count(*)::text from public.checks$$), '0');
select test.as_user('tina');
select public.update_group(test.id('class'), '{"peers_visible":false}');

-- Removing a student takes their per-student work and teacher detail with them.
select test.eq('teacher removes sam', test.val($$select public.remove_member(test.id('class'), test.id('sam'))$$), 'ok');
select test.eq('student checks gone', test.val($$select count(*)::text from public.checks$$), '0');
select test.eq('student assignment gone', test.val($$select count(*)::text from public.assignments where student_id = test.id('sam')$$), '0');
reset role;
select test.eq('teacher detail gone', (select count(*)::text from public.teacher_detail where user_id = test.id('sam')), '0');
set role authenticated;

-- Promotion: only the owner; a student made teacher sees the class.
select test.as_user('tina');
select test.eq('owner promotes sara', test.val($$select public.set_member_role(test.id('class'), test.id('sara'), 'admin')$$), 'ok');
select test.as_user('sara');
select test.eq('admin cannot promote', test.val($$select public.set_member_role(test.id('class'), test.id('tina'), 'member')$$), 'forbidden');
select test.eq('admin cannot remove owner', test.val($$select public.remove_member(test.id('class'), test.id('tina'))$$), 'forbidden');
select test.as_user('tina');
select public.set_member_role(test.id('class'), test.id('sara'), 'member');

-- More: students cannot change the class; random ids reveal nothing.
select test.as_user('sara');
select test.eq('student cannot unhide peers', test.val($$select public.update_group(test.id('class'), '{"peers_visible":true}')$$), 'forbidden');
select test.eq('student cannot set goal', test.val($$select public.set_group_goal(test.id('class'), '{30}', null, null, current_date + 9)$$), 'forbidden');
select test.eq('random group view', test.val($$select public.group_view(gen_random_uuid())::text$$), null::text);
select test.eq('random group code', test.val($$select public.group_code(gen_random_uuid())$$), null::text);
select test.eq('my groups lists only mine', test.val($$select jsonb_array_length(public.my_groups())::text$$), '1');

-- A viewer who stops sharing sees no one's summary (reciprocity).
select test.as_user('bob');
select public.stop_sharing();
select test.eq('non-sharing viewer sees no friend summary', test.val($$select public.friends_view() -> 'friends' -> 0 ->> 'summary'$$), null::text);
select test.eq('non-sharing viewer sees no group summary', test.val($$select (select m from jsonb_array_elements(public.group_view(test.id('halaqa')) -> 'members') m where m -> 'profile' ->> 'handle' = 'alice_h') ->> 'summary'$$), null::text);
select public.set_sharing();
select test.eq('sharing back on restores view', test.val($$select public.friends_view() -> 'friends' -> 0 -> 'summary' ->> 'sections_kept'$$), '3');

-- ===========================================================================
-- Reports
select test.as_user('bob');
select test.eq('report a friend', test.val($$select public.report(test.id('alice'), null, 'name', 'test')$$), 'ok');
select test.eq('cannot report a stranger', test.val($$select public.report(test.id('otto'), null, 'spam')$$), 'forbidden');
select test.eq('report a group one is in', test.val($$select public.report(null, test.id('halaqa'), 'other')$$), 'ok');
select test.eq('cannot report a group one is not in', test.val($$select public.report(null, test.id('class'), 'other')$$), 'forbidden');
select test.eq('bad reason refused', test.val($$select public.report(test.id('alice'), null, 'because')$$), 'bad');

-- ===========================================================================
-- Stop sharing, leave, delete
select test.as_user('alice');
select public.stop_sharing();
select test.eq('stop sharing deletes summary', test.val($$select count(*)::text from public.summaries$$), '0');
select test.eq('stop sharing deletes activity', test.val($$select count(*)::text from public.daily_activity$$), '0');
select test.as_user('bob');
select test.eq('friend sees nothing after stop', test.val($$select public.friends_view() -> 'friends' -> 0 ->> 'summary'$$), null::text);
select test.eq('friendship remains', test.val($$select jsonb_array_length(public.friends_view() -> 'friends')::text$$), '1');

-- An owner leaving hands the group on; a class's last teacher leaving ends it.
select test.as_user('alice');
select test.eq('owner leaves', test.val($$select public.leave_group(test.id('halaqa'))$$), 'ok');
reset role;
select test.eq('group handed on', (select p.handle from public.group_members m join public.profiles p on p.id = m.user_id where m.group_id = test.id('halaqa') and m.role = 'owner'), 'bob_h');
delete from auth.users where id = test.id('tina');
select test.eq('class without teachers ends', (select count(*)::text from public.groups where id = test.id('class')), '0');
select test.eq('its assignments go', (select count(*)::text from public.assignments where class_id = test.id('class')), '0');
delete from auth.users where id = test.id('bob');
select test.eq('deleted owner hands on', (select p.handle from public.group_members m join public.profiles p on p.id = m.user_id where m.group_id = test.id('halaqa') and m.role = 'owner'), 'dave_h');
select test.eq('deleted account leaves nothing', (
  select (select count(*) from public.friendships where test.id('bob') is null) + 0), 0::bigint);
select test.eq('no rows left for bob', (
  (select count(*) from public.profiles where handle = 'bob_h') + (select count(*) from public.friend_requests r join public.profiles p on p.id in (r.sender, r.recipient) where p.handle = 'bob_h')
  + (select count(*) from public.summaries s left join public.profiles p on p.id = s.user_id where p.id is null)
  + (select count(*) from public.group_members m left join public.profiles p on p.id = m.user_id where p.id is null)
  + (select count(*) from public.daily_activity a left join public.profiles p on p.id = a.user_id where p.id is null)), 0::bigint);

-- ===========================================================================
select label, got, want from test.results where not ok order by n;
select format('%s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) as result from test.results;
