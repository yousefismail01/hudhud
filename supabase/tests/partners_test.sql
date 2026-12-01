-- Attacks on accountability partners (20261201100000_partners.sql): only friends who share, at most three each,
-- each side's aim theirs alone, days shown only under the streak bit, encouragement from a fixed list once a day,
-- and everything gone with the friendship, a block, or an account.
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
-- The caller's partner entry for `who` in partners_view.
create or replace function test.partner(who text) returns jsonb language sql as $$
  select p from jsonb_array_elements(public.partners_view(current_date) -> 'partners') p where p -> 'profile' ->> 'id' = test.id(who)::text
$$;
create or replace function test.befriend(a text, b text) returns void language plpgsql as $$
begin
  perform test.as_user(a);
  perform public.send_friend_request(test.id(b));
  perform test.as_user(b);
  perform public.respond_friend_request(test.id(a), true);
end $$;
grant execute on all functions in schema test to anon, authenticated;

insert into auth.users (id, raw_user_meta_data)
select gen_random_uuid(), jsonb_build_object('name', n)
from unnest(array['pt_a','pt_b','pt_c','pt_d','pt_e','pt_f','pt_g']) n;
insert into test.ids (name, id) select u.raw_user_meta_data ->> 'name', u.id from auth.users u
  where u.raw_user_meta_data ->> 'name' like 'pt_%' on conflict (name) do update set id = excluded.id;
update public.profiles p set handle = replace(i.name, 'pt_', 'pt') || '_h' from test.ids i where i.id = p.id and i.name like 'pt_%';

set role authenticated;
select test.as_user('pt_a'); select public.set_sharing();
select test.as_user('pt_b'); select public.set_sharing();
select test.as_user('pt_c'); select public.set_sharing();
select test.as_user('pt_d'); select public.set_sharing();
select test.as_user('pt_e'); select public.set_sharing();
select test.as_user('pt_f'); select public.set_sharing();
select test.as_user('pt_g'); select public.set_sharing();
select test.befriend('pt_a', 'pt_b');
select test.befriend('pt_a', 'pt_c');
select test.befriend('pt_a', 'pt_e');
select test.befriend('pt_a', 'pt_f');
select test.befriend('pt_a', 'pt_g');
select test.befriend('pt_b', 'pt_g');
-- pt_c stops sharing; pt_d is no one's friend.
select test.as_user('pt_c'); select public.stop_sharing();

-- ---------------------------------------------------------------- inviting
select test.as_user('pt_a');
select test.eq('a stranger cannot be invited', public.invite_partner(test.id('pt_d')), 'unavailable');
select test.eq('nor oneself', public.invite_partner(test.id('pt_a')), 'unavailable');
select test.eq('nor no one', public.invite_partner(null), 'unavailable');
select test.as_user('pt_c');
select test.eq('someone not sharing cannot invite', public.invite_partner(test.id('pt_a')), 'sharing_off');
select test.as_user('pt_d');
select test.eq('a stranger cannot invite', public.invite_partner(test.id('pt_a')), 'unavailable');
select test.as_user('');
select test.eq('signed out, nothing', test.try($$select public.invite_partner(gen_random_uuid())$$), '42501');

select test.as_user('pt_a');
select test.eq('a friend is invited', public.invite_partner(test.id('pt_b')), 'sent');
select test.eq('twice is pending', public.invite_partner(test.id('pt_b')), 'pending');
select test.eq('the inviter sees it sent', (public.partners_view(current_date) -> 'outgoing' -> 0 -> 'profile' ->> 'id')::uuid, test.id('pt_b'));
select test.as_user('pt_d');
select test.eq('no one else sees an invite', (select count(*)::int from public.partner_invites), 0);
select test.eq('nor in their view', jsonb_array_length(public.partners_view(current_date) -> 'incoming'), 0);
select test.eq('and cannot answer it', public.respond_partner_invite(test.id('pt_a'), true), 'none');
select test.eq('nor write one', test.try($$insert into public.partner_invites (sender, recipient) values (test.id('pt_d'), test.id('pt_a'))$$), '42501');

select test.as_user('pt_b');
select test.eq('the friend sees it', (public.partners_view(current_date) -> 'incoming' -> 0 -> 'profile' ->> 'id')::uuid, test.id('pt_a'));
select test.eq('and accepts', public.respond_partner_invite(test.id('pt_a'), true), 'accepted');
select test.eq('the invite is gone', (select count(*)::int from public.partner_invites), 0);
select test.eq('they are partners', jsonb_array_length(public.partners_view(current_date) -> 'partners'), 1);
select test.eq('inviting again says so', public.invite_partner(test.id('pt_a')), 'partners');

-- Asking back is a yes; declining removes it; cancelling removes it.
select test.as_user('pt_a');
select test.eq('a invites e', public.invite_partner(test.id('pt_e')), 'sent');
select test.as_user('pt_e');
select test.eq('e asking back is a yes', public.invite_partner(test.id('pt_a')), 'accepted');
select test.as_user('pt_g');
select test.eq('g invites b', public.invite_partner(test.id('pt_b')), 'sent');
select test.as_user('pt_b');
select test.eq('b declines', public.respond_partner_invite(test.id('pt_g'), false), 'declined');
select test.as_user('pt_g');
select test.eq('g invites b again', public.invite_partner(test.id('pt_b')), 'sent');
select test.eq('and cancels', public.cancel_partner_invite(test.id('pt_b')), 'ok');
select test.eq('nothing left of it', jsonb_array_length(public.partners_view(current_date) -> 'outgoing'), 0);

-- ---------------------------------------------------------------- aims
select test.as_user('pt_a');
select test.eq('the default aim is 5', (test.partner('pt_b') ->> 'my_days')::int, 5);
select test.eq('a sets their aim', public.set_partner_aim(test.id('pt_b'), 3), 'ok');
select test.eq('too few', public.set_partner_aim(test.id('pt_b'), 0), 'bad');
select test.eq('too many', public.set_partner_aim(test.id('pt_b'), 8), 'bad');
select test.eq('not a partner', public.set_partner_aim(test.id('pt_f'), 3), 'none');
select test.eq('a sees their own aim', (test.partner('pt_b') ->> 'my_days')::int, 3);
select test.as_user('pt_b');
select test.eq('b sees a''s aim', (test.partner('pt_a') ->> 'their_days')::int, 3);
select test.eq('b''s own is untouched', (test.partner('pt_a') ->> 'my_days')::int, 5);
select test.eq('no one writes the table', test.try($$update public.partnerships set low_days = 1$$), '42501');
select test.eq('or adds to it', test.try($$insert into public.partnerships (low, high) values (least(test.id('pt_b'), test.id('pt_g')), greatest(test.id('pt_b'), test.id('pt_g')))$$), '42501');
select test.as_user('pt_d');
select test.eq('a stranger sees no partnership', (select count(*)::int from public.partnerships), 0);

-- ---------------------------------------------------------------- days
select test.as_user('pt_a');
select public.record_activity(current_date, 10, 20, 0, 0, true);
select public.record_activity(current_date - 1, 0, 0, 0, 0, false);
select test.eq('a sees their own day', test.partner('pt_b') -> 'my_week', jsonb_build_array(current_date));
select test.as_user('pt_b');
select test.eq('b sees a''s recited days only', test.partner('pt_a') -> 'their_week', jsonb_build_array(current_date));
select test.eq('b''s own week is empty, not absent', test.partner('pt_a') -> 'my_week', '[]'::jsonb);
select test.as_user('pt_a');
select public.set_sharing(friends_show => 125);
select test.as_user('pt_b');
select test.eq('without the streak bit the days are absent', test.partner('pt_a') -> 'their_week', 'null'::jsonb);
select test.eq('but the aim is there', (test.partner('pt_a') ->> 'their_days')::int, 3);
select test.as_user('pt_a');
select public.set_sharing(friends_show => 127);
select test.eq('a day too far from the server''s is the server''s', (public.partners_view(current_date + 30) ->> 'today')::date, current_date);

-- ---------------------------------------------------------------- encouragement
select test.as_user('pt_b');
select test.eq('b cheers a', public.cheer_partner(test.id('pt_a'), 'keep_going', current_date), 'ok');
select test.eq('once a day', public.cheer_partner(test.id('pt_a'), 'dua', current_date), 'already');
select test.eq('words from the list only', public.cheer_partner(test.id('pt_a'), 'hello there', current_date), 'bad');
select test.eq('no text at all', public.cheer_partner(test.id('pt_a'), null, current_date), 'bad');
select test.eq('not a far day', public.cheer_partner(test.id('pt_a'), 'dua', current_date + 9), 'bad');
select test.eq('not to a non-partner', public.cheer_partner(test.id('pt_g'), 'dua', current_date), 'none');
select test.eq('b sees what they sent', test.partner('pt_a') -> 'from_me' ->> 'kind', 'keep_going');
select test.eq('nor written by hand', test.try($$insert into public.partner_cheers (sender, recipient, day, kind) values (test.id('pt_b'), test.id('pt_a'), current_date - 1, 'dua')$$), '42501');
select test.as_user('pt_a');
select test.eq('a receives it', test.partner('pt_b') -> 'from_them' ->> 'kind', 'keep_going');
select test.as_user('pt_d');
select test.eq('no one else reads it', (select count(*)::int from public.partner_cheers), 0);

-- ---------------------------------------------------------------- at most three
select test.as_user('pt_a');
select test.eq('a partners with f', public.invite_partner(test.id('pt_f')), 'sent');
select test.as_user('pt_f');
select test.eq('f accepts', public.respond_partner_invite(test.id('pt_a'), true), 'accepted');
select test.as_user('pt_g');
select test.eq('a fourth is refused', public.invite_partner(test.id('pt_a')), 'full');
select test.as_user('pt_a');
select test.eq('and a cannot ask a fourth', public.invite_partner(test.id('pt_g')), 'full');

-- ---------------------------------------------------------------- endings
select test.as_user('pt_a');
select test.eq('ending a partnership', public.end_partnership(test.id('pt_f')), 'ok');
select test.eq('leaves two', jsonb_array_length(public.partners_view(current_date) -> 'partners'), 2);
select test.eq('removing the friend ends it', public.remove_friend(test.id('pt_b')), 'ok');
select test.eq('so one is left', jsonb_array_length(public.partners_view(current_date) -> 'partners'), 1);
reset role;
select test.eq('with its encouragement', (select count(*)::int from public.partner_cheers where test.id('pt_b') in (sender, recipient)), 0);
set role authenticated;
select test.as_user('pt_e');
select test.eq('blocking ends it', public.block_user(test.id('pt_a')), 'ok');
select test.as_user('pt_a');
select test.eq('none left', jsonb_array_length(public.partners_view(current_date) -> 'partners'), 0);
select test.eq('an invite to a friend', public.invite_partner(test.id('pt_g')), 'sent');
reset role;
delete from auth.users where id = test.id('pt_g');
select test.eq('a deleted account takes its invites', (select count(*)::int from public.partner_invites where test.id('pt_a') in (sender, recipient)), 0);

-- ---------------------------------------------------------------- who may call what
select test.eq('signed out may not read', has_function_privilege('anon', 'public.partners_view(date)', 'execute'), false);
select test.eq('signed out may not invite', has_function_privilege('anon', 'public.invite_partner(uuid)', 'execute'), false);
select test.eq('the app may not run the internals', has_function_privilege('authenticated', 'public.social_partner_up(uuid, uuid)', 'execute'), false);
select test.eq('nor read days directly', has_function_privilege('authenticated', 'public.social_partner_days(uuid, date)', 'execute'), false);
select test.eq('the view writes nothing', (select provolatile::text from pg_proc where proname = 'partners_view'), 's');
select test.eq('rls is on everywhere', (select bool_and(relrowsecurity) from pg_class where relname in ('partner_invites', 'partnerships', 'partner_cheers')), true);
delete from auth.users where raw_user_meta_data ->> 'name' like 'pt_%';

-- ===========================================================================
select label, got, want from test.results where not ok order by n;
select format('partners: %s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) as result from test.results;
