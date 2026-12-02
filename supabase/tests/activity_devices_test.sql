-- Attacks on each phone's daily figures and the calendar boards (20261202100000_activity_devices.sql): corrections and
-- deletions reach friends, stale uploads (a replay, an older revision, a late upload from an out-of-date phone) do
-- not, old days only fall, older apps keep working without overwriting a current phone, and every board counts the
-- viewer's own Monday-to-Sunday week and calendar month.
-- Run by supabase/tests/run.sh against a throwaway local Postgres, never the hosted project, after
-- activity_devices_before.sql and the migration (twice).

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
-- One day from one phone, as the app sends it; answers the day's word (or the call's, when the call is refused).
create or replace function test.put(dev text, d date, rev bigint, changed timestamptz, mins int, noor int, sec int,
  rl int default 0, rec boolean default true) returns text language plpgsql as $$
declare
  r jsonb;
begin
  r := public.put_activity(dev, jsonb_build_array(jsonb_build_object('day', d, 'revision', rev,
    'changed_at', floor(extract(epoch from changed) * 1000), 'minutes', mins, 'noor', noor, 'sections_new', sec,
    'read_lines', rl, 'recited', rec)));
  if r ->> 'status' <> 'ok' then return r ->> 'status'; end if;
  return r -> 'days' ->> to_char(d, 'YYYY-MM-DD');
end $$;
-- What friends read for a day: "minutes noor sections read_lines", or none.
create or replace function test.day(who text, d date) returns text language sql security definer as $$
  select coalesce((select format('%s %s %s %s', a.minutes, a.noor, a.sections_new, a.read_lines)
    from public.daily_activity a where a.user_id = test.id(who) and a.day = d), 'none')
$$;
create or replace function test.device(who text, dev text, d date) returns text language sql security definer as $$
  select coalesce((select format('r%s %s %s', x.revision, x.noor, x.sections_new)
    from public.activity_devices x where x.user_id = test.id(who) and x.device = dev and x.day = d), 'none')
$$;
-- The viewer's board figure for a friend.
create or replace function test.metric(friend text, board text, today date) returns int language sql as $$
  select (f ->> 'metric')::int from jsonb_array_elements(public.friends_view_on(board, today) -> 'friends') f
  where f -> 'profile' ->> 'id' = test.id(friend)::text
$$;
grant execute on all functions in schema test to anon, authenticated;

insert into test.ids (name, id) select u.raw_user_meta_data ->> 'name', u.id from auth.users u
  where u.raw_user_meta_data ->> 'name' = 'ad_old' on conflict (name) do update set id = excluded.id;
insert into auth.users (id, raw_user_meta_data)
select gen_random_uuid(), jsonb_build_object('name', n) from unnest(array['ad_a', 'ad_new', 'ad_v', 'ad_f', 'ad_off']) n;
insert into test.ids (name, id) select u.raw_user_meta_data ->> 'name', u.id from auth.users u
  where u.raw_user_meta_data ->> 'name' like 'ad_%' on conflict (name) do update set id = excluded.id;
update public.profiles p set handle = replace(i.name, 'ad_', 'ad') || '_h' from test.ids i where i.id = p.id and i.name like 'ad_%';
insert into test.ids (name) values ('ad_grp') on conflict (name) do update set id = null, code = null;

-- ---------------------------------------------------------------- the rows from before
select test.eq('the rows from before are unchanged', test.day('ad_old', current_date) || ' / ' || test.day('ad_old', current_date - 10),
  '20 50 2 0 / 15 60 3 0');
select test.eq('and became one legacy row each', (select count(*)::int from public.activity_devices
  where user_id = test.id('ad_old') and device = 'legacy'), 2);
select test.eq('run twice, still one each', (select count(*)::int from public.activity_devices where user_id = test.id('ad_old')), 2);

set role authenticated;
select test.as_user('ad_old');
-- An older app, as it was: values only grow.
select test.eq('an older app is answered as before', public.record_activity(current_date, 25, 70, 2, 0, true), 'ok');
select test.eq('and its figures grow', test.day('ad_old', current_date), '25 70 2 0');
select test.eq('a lower figure from it changes nothing', public.record_activity(current_date, null, 10, 0, 0, true), 'ok');
select test.eq('still the highest', test.day('ad_old', current_date), '25 70 2 0');
select test.eq('an older app still may not write an old day', public.record_activity(current_date - 10, 5, 99, 9, 0, true), 'bad_day');
select test.eq('or a bad figure', public.record_activity(current_date, 5, -1, 0, 0, true), 'bad');

-- A current phone corrects today (an entry deleted): it counts over the legacy row, though lower.
select test.eq('a current phone', test.put('phoneOLDaaaaaaaaaaaa', current_date, 100, now() - interval '1 hour', 10, 40, 1), 'ok');
select test.eq('beats the older app''s highest', test.day('ad_old', current_date), '10 40 1 0');
select test.eq('the older app sends its old figures again', public.record_activity(current_date, 25, 70, 2, 0, true), 'ok');
select test.eq('and cannot overwrite the current phone', test.day('ad_old', current_date), '10 40 1 0');
select test.eq('even with more', public.record_activity(current_date, 60, 900, 9, 0, true), 'ok');
select test.eq('still the current phone''s', test.day('ad_old', current_date), '10 40 1 0');

-- Ten days back: a migrated day may fall (a correction), never rise.
select test.eq('an old day corrected downward', test.put('phoneOLDaaaaaaaaaaaa', current_date - 10, 101, now() - interval '2 hours', null, 30, 1), 'ok');
select test.eq('falls for friends', test.day('ad_old', current_date - 10), '15 30 1 0');
select test.eq('and rising again is refused', test.put('phoneOLDaaaaaaaaaaaa', current_date - 10, 102, now(), null, 60, 3), 'bad_day');
select test.eq('nothing of it is written', test.day('ad_old', current_date - 10) || ' / ' || test.device('ad_old', 'phoneOLDaaaaaaaaaaaa', current_date - 10),
  '15 30 1 0 / r101 30 1');
select test.eq('a lower figure there still goes', test.put('phoneOLDaaaaaaaaaaaa', current_date - 10, 103, now(), null, 20, 1), 'ok');
select test.eq('a past day keeps its minutes when the phone does not know them', test.day('ad_old', current_date - 10), '15 20 1 0');

-- ---------------------------------------------------------------- one phone: revisions
select test.as_user('ad_a');
select public.set_sharing();
reset role;
update public.share_settings set since = current_date - 30 where user_id = test.id('ad_a');
set role authenticated;
select test.as_user('ad_a');
select test.eq('a first upload', test.put('phoneAAAAAAAAAAAAAAAA', current_date, 5, now() - interval '3 hours', 12, 80, 2, 30), 'ok');
select test.eq('is what friends read', test.day('ad_a', current_date), '12 80 2 30');
select test.eq('the same revision again (a retry) is ok', test.put('phoneAAAAAAAAAAAAAAAA', current_date, 5, now() - interval '3 hours', 12, 80, 2, 30), 'ok');
select test.eq('and changes nothing', test.device('ad_a', 'phoneAAAAAAAAAAAAAAAA', current_date), 'r5 80 2');
select test.eq('the same revision saying something else is stale', test.put('phoneAAAAAAAAAAAAAAAA', current_date, 5, now(), 12, 99, 2, 30), 'stale');
select test.eq('an older revision (a delayed upload) is stale', test.put('phoneAAAAAAAAAAAAAAAA', current_date, 4, now(), 12, 999, 9, 30), 'stale');
select test.eq('neither is written', test.day('ad_a', current_date), '12 80 2 30');
select test.eq('a newer revision lowers it (an entry deleted)', test.put('phoneAAAAAAAAAAAAAAAA', current_date, 6, now() - interval '2 hours', 8, 50, 1, 30), 'ok');
select test.eq('friends read the lower figure', test.day('ad_a', current_date), '8 50 1 30');
select test.eq('null minutes keep the phone''s own', test.put('phoneAAAAAAAAAAAAAAAA', current_date, 7, now() - interval '2 hours', null, 55, 1, 30), 'ok');
select test.eq('minutes kept', test.day('ad_a', current_date), '8 55 1 30');
select test.eq('everything deleted: nothing recited', test.put('phoneAAAAAAAAAAAAAAAA', current_date, 8, now() - interval '2 hours', 0, 0, 0, 0, false), 'ok');
select test.eq('the day has no row', test.day('ad_a', current_date), 'none');
select test.eq('days this week do not count it', (public.friends_view_on('days_week', current_date) ->> 'me')::int, 0);

-- ---------------------------------------------------------------- two phones
select test.eq('recited again on the first phone', test.put('phoneAAAAAAAAAAAAAAAA', current_date, 9, now() - interval '1 hour', 10, 60, 1), 'ok');
-- The second phone uploads late what it held before that change (it was offline): it is kept, and does not count.
select test.eq('a late upload from another phone', test.put('phoneBBBBBBBBBBBBBBBB', current_date, 1, now() - interval '5 hours', 30, 200, 4), 'ok');
select test.eq('does not undo the newer change', test.day('ad_a', current_date), '10 60 1 0');
select test.eq('re-uploading the same old figures later still does not', test.put('phoneBBBBBBBBBBBBBBBB', current_date, 2, now() - interval '5 hours', 30, 200, 4), 'ok');
select test.eq('still the first phone''s', test.day('ad_a', current_date), '10 60 1 0');
select test.eq('a real change on the second phone counts', test.put('phoneBBBBBBBBBBBBBBBB', current_date, 3, now() - interval '30 minutes', 30, 90, 2), 'ok');
select test.eq('the most recent change wins', test.day('ad_a', current_date), '30 90 2 0');
-- A phone that says its data changed tomorrow is held to the server's now: a later real change still beats it.
select test.eq('a change dated in the future', test.put('phoneBBBBBBBBBBBBBBBB', current_date, 4, now() + interval '1 day', 30, 95, 2), 'ok');
reset role;
select test.eq('is held to now', (select changed_at <= now() from public.activity_devices x where x.user_id = test.id('ad_a') and x.device = 'phoneBBBBBBBBBBBBBBBB' and x.day = current_date), true);
set role authenticated;
select test.eq('and a later change on the other phone beats it', test.put('phoneAAAAAAAAAAAAAAAA', current_date, 10, now() + interval '1 hour', 11, 65, 1), 'ok');
select test.eq('the first phone''s again', test.day('ad_a', current_date), '11 65 1 0');
-- Two phones in one transaction (as two uploads at once are made to): each settles in turn, the last change counts.
begin;
select test.put('phoneAAAAAAAAAAAAAAAA', current_date - 1, 11, now() - interval '20 hours', 5, 30, 0);
select test.eq('an upload holds the reciter''s lock until it ends', (select count(*)::int from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()) >= 1, true);
select test.put('phoneBBBBBBBBBBBBBBBB', current_date - 1, 5, now() - interval '19 hours', 7, 45, 1);
commit;
select test.eq('two at once: the later change', test.day('ad_a', current_date - 1), '7 45 1 0');
-- A winner that does not know the day's minutes takes what another phone recorded.
select test.eq('a phone without the minutes', test.put('phoneCCCCCCCCCCCCCCCC', current_date - 1, 1, now() - interval '1 hour', null, 46, 1), 'ok');
select test.eq('takes the minutes another phone recorded', test.day('ad_a', current_date - 1), '7 46 1 0');

-- ---------------------------------------------------------------- a deletion on a day this phone never sent
-- (a) Upgraded: three days back exists only as the legacy row (the old app sent it); its only entry is deleted.
reset role;
insert into public.daily_activity (user_id, day, minutes, noor, sections_new, read_lines, recited)
  values (test.id('ad_a'), current_date - 3, 5, 40, 1, 0, true);
insert into public.activity_devices (user_id, device, day, minutes, noor, sections_new, read_lines, recited, revision, changed_at)
  values (test.id('ad_a'), 'legacy', current_date - 3, 5, 40, 1, 0, true, 0, '-infinity');
set role authenticated;
select test.as_user('ad_a');
select test.eq('emptied on this phone, which never sent the day', test.put('phoneAAAAAAAAAAAAAAAA', current_date - 3, 20, now(), 0, 0, 0, 0, false), 'ok');
select test.eq('friends no longer see the legacy day', test.day('ad_a', current_date - 3), 'none');
select test.eq('the phone''s nothing is kept', test.device('ad_a', 'phoneAAAAAAAAAAAAAAAA', current_date - 3), 'r20 0 0');
-- (b) Phone A uploaded a day; phone B, restored from a backup, never sent it, then deletes its entries.
select test.eq('phone A uploads a day', test.put('phoneAAAAAAAAAAAAAAAA', current_date - 1, 21, now() - interval '3 hours', 9, 70, 1), 'ok');
select test.eq('phone B, restored, empties it later', test.put('phoneRRRRRRRRRRRRRRRR', current_date - 1, 1, now() - interval '1 hour', 0, 0, 0, 0, false), 'ok');
select test.eq('the later deletion wins', test.day('ad_a', current_date - 1), 'none');
select test.eq('A sending its older figures again does not bring it back', test.put('phoneAAAAAAAAAAAAAAAA', current_date - 1, 22, now() - interval '3 hours', 9, 70, 1), 'ok');
select test.eq('still none', test.day('ad_a', current_date - 1), 'none');
select test.eq('a real change on A afterwards counts', test.put('phoneAAAAAAAAAAAAAAAA', current_date - 1, 23, now() - interval '10 minutes', 9, 75, 1), 'ok');
select test.eq('A''s later change', test.day('ad_a', current_date - 1), '9 75 1 0');
-- Nothing anywhere for the day: still nothing written.
select test.eq('nothing recited on a day nobody holds', test.put('phoneRRRRRRRRRRRRRRRR', current_date - 4, 2, now(), 0, 0, 0, 0, false), 'ok');
select test.eq('writes nothing', test.device('ad_a', 'phoneRRRRRRRRRRRRRRRR', current_date - 4), 'none');

-- ---------------------------------------------------------------- the window
select test.eq('a rise on an old day with no row', test.put('phoneAAAAAAAAAAAAAAAA', current_date - 5, 12, now(), 5, 10, 0), 'bad_day');
select test.eq('is not written', test.day('ad_a', current_date - 5) || ' / ' || test.device('ad_a', 'phoneAAAAAAAAAAAAAAAA', current_date - 5), 'none / none');
select test.eq('two days back is still recent', test.put('phoneAAAAAAAAAAAAAAAA', current_date - 2, 13, now(), 5, 10, 0), 'ok');
select test.eq('a day past the correction window', test.put('phoneAAAAAAAAAAAAAAAA', current_date - 46, 14, now(), 0, 0, 0, 0, false), 'bad_day');
select test.eq('a day after tomorrow', test.put('phoneAAAAAAAAAAAAAAAA', current_date + 2, 15, now(), 5, 10, 0), 'bad_day');
reset role;
select test.eq('the correction window', public.social_correct_days(), 45);
update public.share_settings set since = current_date where user_id = test.id('ad_a');
set role authenticated;
select test.as_user('ad_a');
select test.eq('a rise before sharing began', test.put('phoneAAAAAAAAAAAAAAAA', current_date - 2, 16, now(), 5, 50, 0), 'bad_day');
select test.eq('a fall before sharing began still goes', test.put('phoneAAAAAAAAAAAAAAAA', current_date - 2, 17, now(), 5, 5, 0), 'ok');
select test.eq('and is read', test.day('ad_a', current_date - 2), '5 5 0 0');

-- ---------------------------------------------------------------- refused shapes
select test.eq('a device id that is not one', test.put('short', current_date, 1, now(), 1, 1, 0), 'bad');
select test.eq('the legacy name is not a device id', test.put('legacy', current_date, 1, now(), 1, 1, 0), 'bad');
select test.eq('not a list', public.put_activity('phoneAAAAAAAAAAAAAAAA', '{"day": "x"}'::jsonb) ->> 'status', 'bad');
select test.eq('more than 40 days', public.put_activity('phoneAAAAAAAAAAAAAAAA',
  (select jsonb_agg(jsonb_build_object('day', current_date, 'revision', 1, 'noor', 0, 'sections_new', 0, 'read_lines', 0, 'recited', false)) from generate_series(1, 41))) ->> 'status', 'bad');
select test.eq('a figure out of bounds', test.put('phoneAAAAAAAAAAAAAAAA', current_date, 99, now(), 1, 6000, 0), 'bad');
select test.eq('figures on a day with nothing recited', test.put('phoneAAAAAAAAAAAAAAAA', current_date, 99, now(), 0, 5, 0, 0, false), 'bad');
select test.eq('a day that is not a date', public.put_activity('phoneAAAAAAAAAAAAAAAA',
  '[{"day": "2026-02-31", "revision": 1, "noor": 0, "sections_new": 0, "read_lines": 0, "recited": false}]'::jsonb) -> 'days', '{}'::jsonb);
select test.eq('a negative revision', test.put('phoneAAAAAAAAAAAAAAAA', current_date, -1, now(), 1, 1, 0), 'bad');
select test.eq('none of it written', test.day('ad_a', current_date), '11 65 1 0');

-- ---------------------------------------------------------------- at most eight phones a day
-- Each written after the last, each with an older change: the one just written is always kept.
select test.eq('a ninth phone', (select string_agg(test.put('phone' || i || 'xxxxxxxxxxxxxxx', current_date - 1, 1, now() - interval '30 hours' - i * interval '1 minute', 1, i, 0), ',')
  from generate_series(1, 9) i), 'ok,ok,ok,ok,ok,ok,ok,ok,ok');
reset role;
select test.eq('keeps eight, dropping the oldest change', (select count(*)::int from public.activity_devices where user_id = test.id('ad_a') and day = current_date - 1 and device <> 'legacy'), 8);
select test.eq('the phone just written is kept, though its change is the oldest', test.device('ad_a', 'phone9xxxxxxxxxxxxxxx', current_date - 1) <> 'none', true);
select test.eq('the figure that counts is untouched', test.day('ad_a', current_date - 1), '9 75 1 0');
set role authenticated;

-- ---------------------------------------------------------------- sharing off, signed out, privileges
select test.as_user('ad_off');
select test.eq('sharing off', test.put('phoneAAAAAAAAAAAAAAAA', current_date, 1, now(), 1, 1, 0), 'sharing_off');
select test.as_user('ad_a');
select public.stop_sharing();
reset role;
select test.eq('turning sharing off deletes the phones'' rows', (select count(*)::int from public.activity_devices where user_id = test.id('ad_a')), 0);
set role authenticated;
select test.as_user('nobody');
select test.eq('signed out', test.try($$ select public.put_activity('phoneAAAAAAAAAAAAAAAA', '[]') $$) <> 'ok', true);
select test.eq('the rows are not readable', test.try('select * from public.activity_devices'), '42501');
select test.eq('the settling is not callable', has_function_privilege('authenticated', 'public.social_settle_activity(uuid, date)', 'execute'), false);
select test.eq('anon may not upload', has_function_privilege('anon', 'public.put_activity(text, jsonb)', 'execute'), false);
select test.eq('anon may not read a board', has_function_privilege('anon', 'public.friends_view_on(text, date)', 'execute'), false);
select test.eq('rls is on', (select relrowsecurity from pg_class where oid = 'public.activity_devices'::regclass), true);
reset role;
delete from auth.users where id = test.id('ad_old');
select test.eq('a deleted account takes its rows', (select count(*)::int from public.activity_devices where user_id = test.id('ad_old')), 0);

-- ---------------------------------------------------------------- the periods
select test.eq('a month', public.social_period_start('sections_month', date '2026-12-02')::text || ' ' || public.social_period_end('sections_month', date '2026-12-02')::text, '2026-12-01 2027-01-01');
select test.eq('the year''s last day', public.social_period_start('sections_month', date '2026-12-31')::text || ' ' || public.social_period_end('sections_month', date '2026-12-31')::text, '2026-12-01 2027-01-01');
select test.eq('the new year''s first', public.social_period_start('sections_month', date '2027-01-01')::text, '2027-01-01');
select test.eq('a leap day', public.social_period_start('sections_month', date '2028-02-29')::text || ' ' || public.social_period_end('sections_month', date '2028-02-29')::text, '2028-02-01 2028-03-01');
select test.eq('February in a leap year ends after the 29th', public.social_period_end('sections_month', date '2028-02-01')::text, '2028-03-01');
select test.eq('the week of a leap day starts Monday', public.social_period_start('noor_week', date '2028-02-29')::text || ' ' || public.social_period_end('days_week', date '2028-02-29')::text, '2028-02-28 2028-03-06');
select test.eq('a week across the new year', public.social_period_start('days_week', date '2027-01-03')::text || ' ' || public.social_period_start('days_week', date '2027-01-04')::text, '2026-12-28 2027-01-04');
select test.eq('a Sunday is the week''s last day', public.social_period_start('noor_week', date '2026-12-06')::text, '2026-11-30');
select test.eq('a Monday its first', public.social_period_start('noor_week', date '2026-12-07')::text, '2026-12-07');
select test.eq('the streak has no period', public.social_period_start('streak', date '2026-12-07'), null::date);
-- The viewer's today: taken within a day of the server's date either way, the server's date otherwise.
select test.eq('no viewer: the server''s date', public.social_today(), current_date);
select set_config('hudhud.viewer_today', to_char(current_date + 1, 'YYYY-MM-DD'), false);
select test.eq('a viewer ahead of UTC', public.social_today(), current_date + 1);
select set_config('hudhud.viewer_today', to_char(current_date - 1, 'YYYY-MM-DD'), false);
select test.eq('a viewer behind UTC', public.social_today(), current_date - 1);
select set_config('hudhud.viewer_today', to_char(current_date + 2, 'YYYY-MM-DD'), false);
select test.eq('two days ahead is not believed', public.social_today(), current_date);
select set_config('hudhud.viewer_today', 'nonsense', false);
select test.eq('nor anything else', public.social_today(), current_date);
select set_config('hudhud.viewer_today', '', false);

-- ---------------------------------------------------------------- the boards count the viewer's week and month
select test.as_user('ad_v');
set role authenticated;
select public.set_sharing();
select test.as_user('ad_f');
select public.set_sharing();
select test.befriend('ad_v', 'ad_f');
reset role;
-- The friend's days around the viewer's month and week (for today, yesterday and tomorrow as the viewer's today):
-- one section and ten noor each day from 40 days back to 8 ahead.
insert into public.daily_activity (user_id, day, minutes, noor, sections_new, read_lines, recited)
select test.id('ad_f'), current_date + i, 1, 10, 1, 0, true from generate_series(-40, 8) i;
create or replace function test.expected(board text, today date) returns int language sql as $$
  select case board
    when 'sections_month' then (select count(*)::int from generate_series(-40, 8) i
      where current_date + i >= date_trunc('month', today::timestamp)::date and current_date + i < (date_trunc('month', today::timestamp) + interval '1 month')::date)
    when 'noor_week' then 10 * (select count(*)::int from generate_series(-40, 8) i
      where current_date + i between date_trunc('week', today::timestamp)::date and date_trunc('week', today::timestamp)::date + 6)
    when 'days_week' then (select count(*)::int from generate_series(-40, 8) i
      where current_date + i between date_trunc('week', today::timestamp)::date and date_trunc('week', today::timestamp)::date + 6)
  end
$$;
grant execute on function test.expected(text, date) to authenticated;
set role authenticated;
select test.as_user('ad_v');
select test.eq('sections this month (the viewer''s today)', test.metric('ad_f', 'sections_month', current_date), test.expected('sections_month', current_date));
select test.eq('a month is more than 7 and at most 31 days', test.metric('ad_f', 'sections_month', current_date) between 1 and 31, true);
select test.eq('a viewer ahead of UTC counts their own month', test.metric('ad_f', 'sections_month', current_date + 1), test.expected('sections_month', current_date + 1));
select test.eq('a viewer behind UTC counts their own month', test.metric('ad_f', 'sections_month', current_date - 1), test.expected('sections_month', current_date - 1));
select test.eq('noor this week, Monday to Sunday', test.metric('ad_f', 'noor_week', current_date), test.expected('noor_week', current_date));
select test.eq('a full week of days is 7', test.metric('ad_f', 'days_week', current_date), 7);
select test.eq('a viewer ahead, their own week', test.metric('ad_f', 'noor_week', current_date + 1), test.expected('noor_week', current_date + 1));
select test.eq('a today that is not believed counts the server''s', test.metric('ad_f', 'sections_month', current_date + 5), test.expected('sections_month', current_date));
select test.eq('the old call counts the server''s month', (select (f ->> 'metric')::int from jsonb_array_elements(public.friends_view('sections_month') -> 'friends') f),
  test.expected('sections_month', current_date));
select test.eq('the viewer''s own figure too', (public.friends_view_on('sections_month', current_date) ->> 'me')::int, 0);
select test.eq('the viewer''s today does not outlive the call', current_setting('hudhud.viewer_today', true), '');
-- A group's board, the same way.
with g as (select public.create_group('group', 'Month board') as r)
update test.ids set id = (g.r ->> 'id')::uuid, code = g.r ->> 'code' from g where name = 'ad_grp';
select test.eq('its board by the month', public.update_group(test.id('ad_grp'), '{"board": "sections_month"}'), 'ok');
select test.as_user('ad_f');
select test.eq('the friend joins', public.join_group((select code from test.ids where name = 'ad_grp')) ->> 'status', 'joined');
select test.as_user('ad_v');
select test.eq('a group''s board counts the viewer''s month', (select (m ->> 'metric')::int from jsonb_array_elements(
  public.group_view_on(test.id('ad_grp'), current_date + 1) -> 'members') m
  where m -> 'profile' ->> 'id' = test.id('ad_f')::text), test.expected('sections_month', current_date + 1));
reset role;
delete from auth.users where raw_user_meta_data ->> 'name' like 'ad_%';

-- ===========================================================================
select label, got, want from test.results where not ok order by n;
select format('activity devices: %s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) as result from test.results;
