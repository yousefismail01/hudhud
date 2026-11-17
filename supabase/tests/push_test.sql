-- Attacks on push notifications (devices, switches, the outbox and its
-- fan-out), run against a throwaway local Postgres with the stub of Supabase's
-- auth schema (supabase/tests/run.sh), never on the hosted project. Nothing is
-- sent anywhere: pg_net is a table here. Each check prints nothing when it
-- passes; the last line counts them.

create schema if not exists test;
grant usage on schema test to anon, authenticated, service_role;
create table if not exists test.results (n serial, label text, ok boolean, got text, want text);
truncate test.results;
grant insert, select on test.results to anon, authenticated, service_role;
grant usage on sequence test.results_n_seq to anon, authenticated, service_role;
create table if not exists test.ids (name text primary key, id uuid, code text);
grant select, update on test.ids to anon, authenticated, service_role;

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
create or replace function test.tok(n text) returns text language sql immutable as $$ select 'ExponentPushToken[' || rpad(n, 22, 'x') || ']' $$;
-- Who has a pending push of a kind, by name.
create or replace function test.told(k text) returns text language sql stable as $$
  select coalesce(string_agg(i.name, ',' order by i.name), '') from public.push_outbox o join test.ids i on i.id = o.recipient
  where o.kind = k and o.state = 'pending'
$$;
grant execute on all functions in schema test to anon, authenticated, service_role;

insert into auth.users (id, raw_user_meta_data)
select gen_random_uuid(), jsonb_build_object('name', n)
from unnest(array['pu_owner','pu_amina','pu_bilal','pu_cara','pu_teacher','pu_stu1','pu_stu2','pu_nodevice']) n;
insert into test.ids (name, id) select u.raw_user_meta_data ->> 'name', u.id from auth.users u
  where u.raw_user_meta_data ->> 'name' like 'pu_%' on conflict (name) do update set id = excluded.id;
update public.profiles set display_name = 'Owner O' where id = test.id('pu_owner');
update public.profiles set display_name = 'Amina A' where id = test.id('pu_amina');
update public.profiles set display_name = '' where id = test.id('pu_bilal');

-- ===========================================================================
-- Devices and switches

set role anon;
select test.eq('signed out: no register', test.try($$select public.register_push_device(test.tok('anon'), 'ios')$$), '42501');
select test.eq('signed out: no devices', test.try('select * from public.push_devices'), '42501');
select test.eq('signed out: no outbox', test.try('select * from public.push_outbox'), '42501');
select test.eq('signed out: no settings', test.try('select public.my_push_settings()'), '42501');
reset role;

set role authenticated;
select test.as_user('pu_amina');
select test.eq('registers her phone', public.register_push_device(test.tok('amina1'), 'ios', '1.0.0'), 'ok');
select test.eq('again is fine', public.register_push_device(test.tok('amina1'), 'ios', '1.0.1'), 'ok');
select test.eq('a second device', public.register_push_device(test.tok('amina2'), 'android'), 'ok');
select test.eq('not a token', public.register_push_device('hello', 'ios'), 'bad');
select test.eq('a raw APNs token is not ours', public.register_push_device(repeat('a', 64), 'ios'), 'bad');
select test.eq('not a platform', public.register_push_device(test.tok('amina3'), 'web'), 'bad');
select test.eq('null token', public.register_push_device(null, 'ios'), 'bad');
select test.eq('cannot read devices, even her own', test.try('select * from public.push_devices'), '42501');
select test.eq('cannot insert a device', test.try($$insert into public.push_devices (token, user_id, platform) values (test.tok('x'), test.id('pu_amina'), 'ios')$$), '42501');
select test.eq('cannot delete devices', test.try('delete from public.push_devices'), '42501');
select test.eq('cannot read the outbox', test.try('select * from public.push_outbox'), '42501');
select test.eq('cannot write the outbox', test.try($$insert into public.push_outbox (recipient, kind, category, title, body) values (test.id('pu_bilal'), 'friend', 'friends', 'Hi', 'spam')$$), '42501');
select test.eq('cannot read tickets', test.try('select * from public.push_tickets'), '42501');
select test.eq('cannot read settings rows', test.try('select * from public.push_settings'), '42501');
select test.eq('cannot queue a push', test.try($$select public.push_queue(array[test.id('pu_bilal')], 'friend', 'friends', null, null, null, 'Hi', 'spam', '{}')$$), '42501');
select test.eq('cannot claim', test.try('select public.claim_push()'), '42501');
select test.eq('cannot finish', test.try($$select public.finish_push('{}', '{}', array[test.tok('bilal1')])$$), '42501');
select test.eq('cannot finish receipts', test.try($$select public.finish_push_receipts('{}', array[test.tok('bilal1')])$$), '42501');
select test.eq('cannot claim receipts', test.try('select public.claim_push_receipts()'), '42501');
select test.eq('cannot kick', test.try('select public.push_kick()'), '42501');
select test.eq('cannot ask who is allowed', test.try($$select public.push_allowed(test.id('pu_bilal'), 'friends', null, null)$$), '42501');
select test.eq('all four on to begin with', public.my_push_settings()::text, '{"khatm": true, "friends": true, "class_work": true, "announcements": true}');
select test.eq('turns one off', public.set_push_settings(p_friends => false) ->> 'friends', 'false');
select test.eq('the others stay', public.my_push_settings() ->> 'announcements', 'true');
select test.eq('and back on', public.set_push_settings(p_friends => true) ->> 'friends', 'true');

select test.as_user('pu_bilal');
select test.eq('bilal registers', public.register_push_device(test.tok('bilal1'), 'ios'), 'ok');
select test.eq('bilal cannot remove her token', public.unregister_push_device(test.tok('amina1')), 'none');
select test.eq('his settings are his own', public.my_push_settings() ->> 'friends', 'true');
reset role;
select test.eq('her token is still hers', (select user_id from public.push_devices where token = test.tok('amina1')), test.id('pu_amina'));
select test.eq('the version was updated', (select app_version from public.push_devices where token = test.tok('amina1')), '1.0.1');

-- A phone that changes account: the token moves, it is not copied.
set role authenticated;
select test.as_user('pu_cara');
select test.eq('cara signs in on amina''s second phone', public.register_push_device(test.tok('amina2'), 'android'), 'ok');
reset role;
select test.eq('one row for that token', (select count(*)::text from public.push_devices where token = test.tok('amina2')), '1');
select test.eq('and it is cara''s now', (select user_id from public.push_devices where token = test.tok('amina2')), test.id('pu_cara'));

-- Ten devices at most.
set role authenticated;
select test.as_user('pu_owner');
select public.register_push_device(test.tok('owner' || i), 'ios') from generate_series(1, 13) i;
reset role;
select test.eq('ten devices each', (select count(*)::text from public.push_devices where user_id = test.id('pu_owner')), '10');

set role authenticated;
select test.as_user('pu_teacher'); select public.register_push_device(test.tok('teacher1'), 'ios');
select test.as_user('pu_stu1'); select public.register_push_device(test.tok('stu1'), 'ios');
select test.as_user('pu_stu2'); select public.register_push_device(test.tok('stu2'), 'ios');
reset role;

select test.eq('row level security on all four', (
  select string_agg(relname, ',' order by relname) from pg_class
  where relnamespace = 'public'::regnamespace and relname like 'push\_%' and relkind = 'r' and relrowsecurity), 'push_devices,push_outbox,push_settings,push_tickets');
select test.eq('no policy on any', (select count(*)::text from pg_policies where schemaname = 'public' and tablename like 'push\_%'), '0');
select test.eq('no privilege for the API roles', (
  select count(*)::text from information_schema.role_table_grants g
  where g.table_schema = 'public' and g.table_name like 'push\_%' and g.grantee in ('anon', 'authenticated', 'PUBLIC')), '0');

-- ===========================================================================
-- The events. A group, a class, and who is in them.

insert into public.groups (id, kind, name, created_by) values (gen_random_uuid(), 'group', 'Fajr Circle', test.id('pu_owner')) returning id \gset grp_
insert into public.groups (id, kind, name, created_by) values (gen_random_uuid(), 'class', 'Year 5', test.id('pu_teacher')) returning id \gset cls_
insert into test.ids (name, id) values ('pu_group', :'grp_id'), ('pu_class', :'cls_id') on conflict (name) do update set id = excluded.id;
insert into public.group_members (group_id, user_id, role) values
  (test.id('pu_group'), test.id('pu_owner'), 'owner'), (test.id('pu_group'), test.id('pu_amina'), 'member'),
  (test.id('pu_group'), test.id('pu_bilal'), 'member'), (test.id('pu_group'), test.id('pu_nodevice'), 'member'),
  (test.id('pu_class'), test.id('pu_teacher'), 'owner'), (test.id('pu_class'), test.id('pu_stu1'), 'member'),
  (test.id('pu_class'), test.id('pu_stu2'), 'member');
select test.eq('nothing queued yet', (select count(*)::text from public.push_outbox), '0');

-- An announcement in a group: every member with a device but the poster; never an outsider.
insert into public.group_announcements (id, group_id, author, body)
values (gen_random_uuid(), test.id('pu_group'), test.id('pu_owner'), E'Class moves to   Friday\nafter Asr. ' || repeat('Bring your mushaf. ', 6)) returning id \gset ann_
select test.eq('members are told, not the poster, not cara, not the phoneless', test.told('announcement'), 'pu_amina,pu_bilal');
select test.eq('titled by the group', (select distinct title from public.push_outbox where kind = 'announcement'), 'Fajr Circle');
select test.eq('the first 80 characters on one line', (select distinct body from public.push_outbox where kind = 'announcement'),
  left('Class moves to Friday after Asr. ' || repeat('Bring your mushaf. ', 6), 80) || '…');
select test.eq('says where to open', (select distinct data::text from public.push_outbox where kind = 'announcement'),
  jsonb_build_object('kind', 'announcement', 'group', test.id('pu_group'), 'in', 'group')::text);
-- Deleted before it went: not announced.
delete from public.group_announcements where id = :'ann_id';
select test.eq('a deleted announcement is not sent', test.told('announcement'), '');
delete from public.push_outbox;

-- Blocks: nothing from someone one has blocked, nor to someone who blocked one.
insert into public.blocks (blocker, blocked) values (test.id('pu_amina'), test.id('pu_owner'));
insert into public.group_announcements (group_id, author, body) values (test.id('pu_group'), test.id('pu_owner'), 'Second');
select test.eq('the blocker hears nothing from the blocked', test.told('announcement'), 'pu_bilal');
delete from public.blocks;
delete from public.push_outbox;

-- A switch off: not queued.
set role authenticated; select test.as_user('pu_bilal'); select public.set_push_settings(p_announcements => false); reset role;
insert into public.group_announcements (group_id, author, body) values (test.id('pu_group'), test.id('pu_owner'), 'Third');
select test.eq('announcements off for bilal', test.told('announcement'), 'pu_amina');
set role authenticated; select test.as_user('pu_bilal'); select public.set_push_settings(p_announcements => true); reset role;
delete from public.push_outbox;

-- A class announcement never carries its text.
insert into public.group_announcements (group_id, author, body) values (test.id('pu_class'), test.id('pu_teacher'), 'Yusuf must repeat Al-Mulk');
select test.eq('students are told', test.told('announcement'), 'pu_stu1,pu_stu2');
select test.eq('without the text', (select distinct body from public.push_outbox where kind = 'announcement'), 'New announcement');
delete from public.push_outbox;

-- Friends.
insert into public.friend_requests (sender, recipient) values (test.id('pu_amina'), test.id('pu_bilal'));
select test.eq('a request tells its recipient only', test.told('friend_request'), 'pu_bilal');
select test.eq('with the sender''s name', (select body from public.push_outbox where kind = 'friend_request'), 'Amina A wants to be friends');
select test.as_user('pu_bilal');
select public.social_befriend(test.id('pu_amina'), test.id('pu_bilal'));
select test.eq('accepting tells the one who asked', test.told('friend'), 'pu_amina');
select test.eq('by handle when there is no name', (select body from public.push_outbox where kind = 'friend'),
  '@' || (select handle from public.profiles where id = test.id('pu_bilal')) || ' is now your friend');
select test.eq('and opens that friend', (select data ->> 'user' from public.push_outbox where kind = 'friend'), test.id('pu_bilal')::text);
-- A request across a block is never told (whoever let it in).
insert into public.blocks (blocker, blocked) values (test.id('pu_cara'), test.id('pu_amina'));
insert into public.friend_requests (sender, recipient) values (test.id('pu_amina'), test.id('pu_cara'));
select test.eq('no request push across a block', test.told('friend_request'), 'pu_bilal');
delete from public.blocks;
delete from public.friend_requests;
delete from public.push_outbox;
-- A friendship made by nobody signed in (the owner, in SQL) tells no one.
select test.as_user('nobody');
select public.social_befriend(test.id('pu_owner'), test.id('pu_cara'));
select test.eq('no actor, no push', test.told('friend'), '');

-- Class work.
insert into public.assignments (class_id, student_id, created_by, memorize_from, memorize_to) values (test.id('pu_class'), null, test.id('pu_teacher'), 1, 7);
select test.eq('a class assignment tells every student, not the teacher', test.told('assignment'), 'pu_stu1,pu_stu2');
delete from public.push_outbox;
insert into public.assignments (class_id, student_id, created_by, review_from, review_to) values (test.id('pu_class'), test.id('pu_stu1'), test.id('pu_teacher'), 1, 7);
select test.eq('one student''s assignment tells that student', test.told('assignment'), 'pu_stu1');
select test.eq('in the class''s name, nothing else', (select title || '|' || body from public.push_outbox where kind = 'assignment'), 'Year 5|New assignment');
insert into public.checks (class_id, student_id, teacher_id, day, ayah_from, ayah_to, rating, note)
values (test.id('pu_class'), test.id('pu_stu2'), test.id('pu_teacher'), current_date, 1, 7, 'weak', 'needs work');
select test.eq('a check tells the student', test.told('check'), 'pu_stu2');
select test.eq('never the rating or the note', (select body from public.push_outbox where kind = 'check'), 'Your teacher recorded a check');
select test.eq('no class push holds a rating, a note or a name', (
  select count(*)::text from public.push_outbox o
  where o.group_id = test.id('pu_class') and (o.body ~* 'weak|needs work|pu_stu|solid|shaky' or o.data::text ~* 'weak|needs work')), '0');
delete from public.push_outbox;

-- Group khatm: a juz given by someone else; taking one's own says nothing.
insert into public.group_khatms (id, group_id, started_by) values (gen_random_uuid(), test.id('pu_group'), test.id('pu_owner')) returning id \gset kh_
select test.as_user('pu_amina');
insert into public.group_khatm_juz (khatm_id, juz, user_id) values (:'kh_id', 1, test.id('pu_amina'));
select test.eq('taking a juz oneself is silent', test.told('khatm_juz'), '');
select test.as_user('pu_owner');
insert into public.group_khatm_juz (khatm_id, juz, user_id) values (:'kh_id', 2, test.id('pu_bilal')), (:'kh_id', 3, test.id('pu_bilal')), (:'kh_id', 4, test.id('pu_amina'));
select test.eq('given juz tell their readers', test.told('khatm_juz'), 'pu_amina,pu_bilal');
select test.eq('once each, however many', (select count(*)::text from public.push_outbox where kind = 'khatm_juz'), '2');
delete from public.push_outbox;

-- A broken push never breaks the action: a group whose name cannot be a title still announces.
alter table public.push_outbox add constraint test_break check (kind <> 'check');
set client_min_messages = error;
select test.eq('a check is saved though its push cannot be', test.try($$insert into public.checks (class_id, student_id, teacher_id, day, ayah_from, ayah_to, rating)
  values (test.id('pu_class'), test.id('pu_stu1'), test.id('pu_teacher'), current_date, 1, 2, 'solid')$$), 'ok');
reset client_min_messages;
alter table public.push_outbox drop constraint test_break;
select test.eq('and nothing was queued for it', (select count(*)::text from public.push_outbox), '0');

-- ===========================================================================
-- Sending: asked again at send time, at most once, capped.

insert into public.group_announcements (group_id, author, body) values (test.id('pu_group'), test.id('pu_owner'), 'Fourth');
select test.eq('two queued', test.told('announcement'), 'pu_amina,pu_bilal');
-- Bilal is removed before it is sent; amina blocks the poster... no: only bilal goes.
delete from public.group_members where group_id = test.id('pu_group') and user_id = test.id('pu_bilal');
create table test.claim (doc jsonb);
grant all on test.claim to service_role;
set role service_role;
insert into test.claim select public.claim_push();
select test.eq('only the member still in is sent to', (select string_agg(m ->> 'token', ',' order by m ->> 'token') from test.claim, jsonb_array_elements(doc -> 'messages') m), test.tok('amina1'));
select test.eq('a message holds what the provider needs and no more', (select string_agg(k, ',' order by k) from test.claim, jsonb_object_keys(doc -> 'messages' -> 0) k), 'body,data,id,title,token');
select test.eq('claimed once: a second claim is empty', (select jsonb_array_length(public.claim_push() -> 'messages')::text), '0');
reset role;
select test.eq('the removed member''s push was dropped', (select state from public.push_outbox where recipient = test.id('pu_bilal')), 'dropped');
set role service_role;
select public.finish_push(array(select (m ->> 'id')::uuid from test.claim, jsonb_array_elements(doc -> 'messages') m), '{}', '{}',
  jsonb_build_array(jsonb_build_object('id', 'ticket-1', 'token', test.tok('amina1'))));
reset role;
select test.eq('marked sent', (select state from public.push_outbox where recipient = test.id('pu_amina')), 'sent');
select test.eq('its ticket is kept', (select count(*)::text from public.push_tickets), '1');
set role service_role;
select test.eq('finishing twice changes nothing', test.try($$select public.finish_push(array(select id from public.push_outbox), array(select id from public.push_outbox), '{}')$$), 'ok');
reset role;
select test.eq('sent stays sent, dropped stays dropped', (select string_agg(state, ',' order by state) from public.push_outbox), 'dropped,sent');

-- Blocked between the event and the send.
delete from public.push_outbox;
insert into public.group_announcements (group_id, author, body) values (test.id('pu_group'), test.id('pu_owner'), 'Fifth');
insert into public.blocks (blocker, blocked) values (test.id('pu_amina'), test.id('pu_owner'));
set role service_role;
select test.eq('blocked since: nothing to send', (select jsonb_array_length(public.claim_push() -> 'messages')::text), '0');
reset role;
delete from public.blocks;
-- A switch turned off between the event and the send.
delete from public.push_outbox;
insert into public.group_announcements (group_id, author, body) values (test.id('pu_group'), test.id('pu_owner'), 'Sixth');
set role authenticated; select test.as_user('pu_amina'); select public.set_push_settings(p_announcements => false); reset role;
set role service_role;
select test.eq('switched off since: nothing to send', (select jsonb_array_length(public.claim_push() -> 'messages')::text), '0');
reset role;
set role authenticated; select test.as_user('pu_amina'); select public.set_push_settings(p_announcements => true); reset role;
-- A request withdrawn before it was sent.
delete from public.push_outbox;
insert into public.friend_requests (sender, recipient) values (test.id('pu_cara'), test.id('pu_stu1'));
delete from public.friend_requests;
set role service_role;
select test.eq('a withdrawn request is not sent', (select jsonb_array_length(public.claim_push() -> 'messages')::text), '0');
reset role;

-- The provider refused the whole request: back in line twice, then dropped.
delete from public.push_outbox;
insert into public.group_announcements (group_id, author, body) values (test.id('pu_group'), test.id('pu_owner'), 'Seventh');
set role service_role;
select public.claim_push();
select public.finish_push('{}', array(select id from public.push_outbox), '{}');
select test.eq('retry 1 comes back', (select jsonb_array_length(public.claim_push() -> 'messages')::text), '1');
select public.finish_push('{}', array(select id from public.push_outbox), '{}');
select test.eq('retry 2 comes back', (select jsonb_array_length(public.claim_push() -> 'messages')::text), '1');
select public.finish_push('{}', array(select id from public.push_outbox), '{}');
select test.eq('then it is dropped', (select jsonb_array_length(public.claim_push() -> 'messages')::text), '0');
reset role;
-- The function died after claiming: never sent again.
delete from public.push_outbox;
insert into public.group_announcements (group_id, author, body) values (test.id('pu_group'), test.id('pu_owner'), 'Eighth');
set role service_role; select public.claim_push(); reset role;
update public.push_outbox set claimed_at = now() - interval '11 minutes';
set role service_role;
select test.eq('an unreported claim is not sent again', (select jsonb_array_length(public.claim_push() -> 'messages')::text), '0');
reset role;
select test.eq('it is dropped', (select distinct state from public.push_outbox), 'dropped');
-- Old news.
delete from public.push_outbox;
insert into public.group_announcements (group_id, author, body) values (test.id('pu_group'), test.id('pu_owner'), 'Ninth');
update public.push_outbox set created_at = now() - interval '61 minutes';
set role service_role;
select test.eq('older than an hour is not sent', (select jsonb_array_length(public.claim_push() -> 'messages')::text), '0');
reset role;

-- A busy admin: twenty an hour reach one person.
delete from public.push_outbox;
insert into public.group_announcements (group_id, author, body) select test.id('pu_group'), test.id('pu_owner'), 'Burst ' || i from generate_series(1, 30) i;
select test.eq('thirty queued for amina', (select count(*)::text from public.push_outbox where recipient = test.id('pu_amina')), '30');
truncate test.claim;
set role service_role;
insert into test.claim select public.claim_push();
select test.eq('twenty are sent', (select jsonb_array_length(doc -> 'messages')::text from test.claim), '20');
reset role;
select test.eq('the other ten were dropped', (select count(*)::text from public.push_outbox where recipient = test.id('pu_amina') and state = 'dropped'), '10');
set role service_role;
select public.finish_push(array(select (m ->> 'id')::uuid from test.claim, jsonb_array_elements(doc -> 'messages') m), '{}', '{}');
reset role;
insert into public.group_announcements (group_id, author, body) values (test.id('pu_group'), test.id('pu_owner'), 'One more');
set role service_role;
select test.eq('and no more within the hour', (select jsonb_array_length(public.claim_push() -> 'messages')::text), '0');
reset role;
update public.push_outbox set sent_at = now() - interval '61 minutes' where state = 'sent';
insert into public.group_announcements (group_id, author, body) values (test.id('pu_group'), test.id('pu_owner'), 'An hour on');
set role service_role;
select test.eq('an hour on, again', (select jsonb_array_length(public.claim_push() -> 'messages')::text), '1');
reset role;

-- Dead tokens go: from a ticket at once, from a receipt later.
set role service_role;
select public.finish_push('{}', '{}', array[test.tok('stu2')]);
reset role;
select test.eq('a token the provider calls dead is deleted', (select count(*)::text from public.push_devices where token = test.tok('stu2')), '0');
update public.push_tickets set created_at = now() - interval '20 minutes';
set role service_role;
select test.eq('a ticket is due after 15 minutes', (select public.claim_push_receipts() -> 0 ->> 'id'), 'ticket-1');
select public.finish_push_receipts(array['ticket-1'], array[test.tok('amina1')]);
reset role;
select test.eq('the ticket is done', (select count(*)::text from public.push_tickets), '0');
select test.eq('and the dead device is gone', (select count(*)::text from public.push_devices where token = test.tok('amina1')), '0');
select test.eq('with no device left she is not queued', (select public.push_allowed(test.id('pu_amina'), 'friends', null, null))::text, 'false');

-- ===========================================================================
-- Asking the function to look (pg_net and Vault stood in for).

delete from public.push_outbox;
drop schema if exists net cascade;
drop schema if exists vault cascade;
select test.eq('idle with nothing waiting', public.push_kick(), 'idle');
insert into public.assignments (class_id, student_id, created_by, review_from, review_to) values (test.id('pu_class'), test.id('pu_stu1'), test.id('pu_teacher'), 1, 7);
select test.eq('without pg_net the event is still saved and queued', test.told('assignment'), 'pu_stu1');
select test.eq('and the kick says so', public.push_kick(), 'not set up');
create schema net;
create table net.calls (n serial, url text, headers jsonb, body jsonb);
create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb, timeout_milliseconds int default 2000)
returns bigint language plpgsql as $$
begin
  insert into net.calls (url, headers, body) values (url, headers, body);
  return 1;
end $$;
create schema vault;
create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
select test.eq('no secrets: not set up', public.push_kick(), 'not set up');
insert into vault.decrypted_secrets values ('report_alert_url', 'https://ref.supabase.co/functions/v1/report-alert'), ('report_alert_secret', 's3cret');
select test.eq('the report alert''s secrets are enough', public.push_kick(), 'asked');
select test.eq('at push-send', (select url from net.calls order by n desc limit 1), 'https://ref.supabase.co/functions/v1/push-send');
select test.eq('with the shared secret', (select headers ->> 'x-alert-secret' from net.calls order by n desc limit 1), 's3cret');
select test.eq('and nothing about anyone', (select body::text from net.calls order by n desc limit 1), '{}');
insert into vault.decrypted_secrets values ('push_send_url', 'https://other/functions/v1/push-send'), ('push_send_secret', 'own');
select public.push_kick();
select test.eq('its own address and secret win', (select url || '|' || (headers ->> 'x-alert-secret') from net.calls order by n desc limit 1), 'https://other/functions/v1/push-send|own');
truncate net.calls;
-- A whole class told in one statement asks once.
insert into public.assignments (class_id, student_id, created_by, memorize_from, memorize_to) values (test.id('pu_class'), null, test.id('pu_teacher'), 8, 20);
select test.eq('one event, one call', (select count(*)::text from net.calls), '1');
drop schema net cascade;
drop schema vault cascade;

-- ===========================================================================
-- Signing out, and deleting the account.

set role authenticated;
select test.as_user('pu_bilal');
select test.eq('signing out removes his token', public.unregister_push_device(test.tok('bilal1')), 'ok');
select test.as_user('pu_stu1');
select public.set_push_settings(p_khatm => false);
select public.delete_my_account();
reset role;
select test.eq('a deleted account leaves no device', (select count(*)::text from public.push_devices where user_id = test.id('pu_stu1')), '0');
select test.eq('no settings', (select count(*)::text from public.push_settings where user_id = test.id('pu_stu1')), '0');
select test.eq('and nothing in the outbox', (select count(*)::text from public.push_outbox where recipient = test.id('pu_stu1') or actor = test.id('pu_stu1')), '0');
delete from auth.users where id = test.id('pu_teacher');
select test.eq('pushes from a deleted account are gone too', (select count(*)::text from public.push_outbox where kind in ('assignment', 'check')), '0');

drop table test.claim;
delete from public.push_outbox;

-- ===========================================================================
select label, got, want from test.results where not ok order by n;
select format('push: %s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) as result from test.results;
