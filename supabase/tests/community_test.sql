-- Attacks on public groups (the directory, joining, the cap) and on announcements
-- (who posts, who reads, the filter, limits, reports). Run by supabase/tests/run.sh
-- against a throwaway local Postgres, never the hosted project.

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

-- Find a group in the directory by name, as the caller.
create or replace function test.listed(q text) returns jsonb language sql as $$
  select public.public_groups(q) -> 'groups'
$$;
grant execute on all functions in schema test to anon, authenticated;

insert into auth.users (id, raw_user_meta_data)
select gen_random_uuid(), jsonb_build_object('name', n)
from unnest(array['cm_owner','cm_admin','cm_mem','cm_new','cm_ban','cm_quiet','cm_teacher','cm_stu']) n;
insert into test.ids (name, id) select u.raw_user_meta_data ->> 'name', u.id from auth.users u
  where u.raw_user_meta_data ->> 'name' like 'cm_%' on conflict (name) do update set id = excluded.id;
update public.profiles p set handle = replace(i.name, 'cm_', 'cm') || '_h', display_name = initcap(replace(i.name, 'cm_', '')) from test.ids i where i.id = p.id and i.name like 'cm_%';
insert into test.ids (name) values ('cm_pub'), ('cm_priv'), ('cm_class'), ('cm_a1'), ('cm_a2') on conflict (name) do nothing;

set role authenticated;
select test.as_user('cm_owner');
select public.set_sharing();
update test.ids set (id, code) = (select (r ->> 'id')::uuid, r ->> 'code' from public.create_group('group', 'Open Halaqa', 1, 1, 'Everyone welcome.', true) r) where name = 'cm_pub';
update test.ids set (id, code) = (select (r ->> 'id')::uuid, r ->> 'code' from public.create_group('group', 'Hidden Halaqa', 1, 1, 'Family only.') r) where name = 'cm_priv';
select test.eq('a class cannot be made public', test.val($$select public.create_group('class', 'Open class', 0, 0, null, true) ->> 'status'$$), 'bad');
select test.as_user('cm_teacher');
update test.ids set (id, code) = (select (r ->> 'id')::uuid, r ->> 'code' from public.create_group('class', 'Evening class') r) where name = 'cm_class';
select test.eq('a class cannot be turned public', test.val($$select public.set_group_visibility(test.id('cm_class'), true)$$), 'bad');
reset role;
select test.eq('new groups are private unless asked', (select visibility from public.groups where id = test.id('cm_priv')), 'private');
select test.eq('a class is private', (select visibility from public.groups where id = test.id('cm_class')), 'private');
select test.eq('the table refuses a public class', test.try($$update public.groups set visibility = 'public' where kind = 'class'$$), '23514');

-- ===========================================================================
-- The directory
set role anon;
select test.as_user(null);
select test.eq('anon cannot browse', test.try('select public.public_groups()'), '42501');
select test.eq('anon cannot join', test.try($$select public.join_public_group(test.id('cm_pub'))$$), '42501');
select test.eq('anon cannot read groups', test.try('select * from public.groups'), '42501');
reset role;
set role authenticated;
select test.as_user('cm_quiet');
select test.eq('browsing needs no sharing', test.val($$select public.public_groups() ->> 'status'$$), 'ok');
select test.eq('public group listed', test.val($$select (select count(*) from jsonb_array_elements(test.listed(null)) g where g ->> 'name' = 'Open Halaqa')::text$$), '1');
select test.eq('private group not listed', test.val($$select (select count(*) from jsonb_array_elements(test.listed(null)) g where g ->> 'name' = 'Hidden Halaqa')::text$$), '0');
select test.eq('class not listed', test.val($$select (select count(*) from jsonb_array_elements(test.listed(null)) g where g ->> 'name' = 'Evening class')::text$$), '0');
select test.eq('search finds by part of the name', test.val($$select test.listed('halaq') -> 0 ->> 'name'$$), 'Open Halaqa');
select test.eq('search does not find a private name', test.val($$select jsonb_array_length(test.listed('hidden'))::text$$), '0');
select test.eq('search does not find a class', test.val($$select jsonb_array_length(test.listed('evening'))::text$$), '0');
select test.eq('a wildcard is text, not a pattern', test.val($$select jsonb_array_length(test.listed('%'))::text$$), '0');
select test.eq('an underscore is text too', test.val($$select jsonb_array_length(test.listed('Open_Halaqa'))::text$$), '0');
select test.eq('a listing carries no members', test.val($$select (select string_agg(k, ',' order by k) from jsonb_object_keys(test.listed('halaq') -> 0) k)$$), 'board,colour,description,emblem,full,id,member,members,name,open');
select test.eq('a listing counts members', test.val($$select test.listed('halaq') -> 0 ->> 'members'$$), '1');
select test.eq('non-member cannot view a public group', test.val($$select public.group_view(test.id('cm_pub'))::text$$), null::text);
select test.eq('non-member cannot see its code', test.val($$select public.group_code(test.id('cm_pub'))$$), null::text);
select test.eq('non-member cannot see its khatm', test.val($$select public.group_khatm_view(test.id('cm_pub'))::text$$), null::text);
select test.eq('non-member has no extras', test.val($$select public.group_extras(test.id('cm_pub'))::text$$), null::text);
select test.eq('joining needs sharing', test.val($$select public.join_public_group(test.id('cm_pub')) ->> 'status'$$), 'sharing_off');
select test.eq('reporting from the directory', test.val($$select public.report_public_group(test.id('cm_pub'), 'spam')$$), 'ok');
select test.eq('cannot report a private group from outside', test.val($$select public.report_public_group(test.id('cm_priv'), 'spam')$$), 'forbidden');
select test.eq('cannot report a class from outside', test.val($$select public.report_public_group(test.id('cm_class'), 'spam')$$), 'forbidden');

-- Joining
select test.as_user('cm_new');
select public.set_sharing();
select test.eq('cannot join a private group by id', test.val($$select public.join_public_group(test.id('cm_priv')) ->> 'status'$$), 'not_found');
select test.eq('cannot join a class by id', test.val($$select public.join_public_group(test.id('cm_class')) ->> 'status'$$), 'not_found');
select test.eq('unknown group', test.val($$select public.join_public_group(gen_random_uuid()) ->> 'status'$$), 'not_found');
select test.eq('joins a public group without a code', test.val($$select public.join_public_group(test.id('cm_pub')) ->> 'status'$$), 'joined');
select test.eq('joining again', test.val($$select public.join_public_group(test.id('cm_pub')) ->> 'status'$$), 'member');
select test.eq('now a member', test.val($$select public.group_view(test.id('cm_pub')) ->> 'role'$$), 'member');
select test.eq('marked as joined in the directory', test.val($$select test.listed('halaq') -> 0 ->> 'member'$$), 'true');
select test.eq('member cannot change visibility', test.val($$select public.set_group_visibility(test.id('cm_pub'), false)$$), 'forbidden');
select test.as_user('cm_ban');
select public.set_sharing();
select public.join_public_group(test.id('cm_pub'));
select test.as_user('cm_admin');
select public.set_sharing();
select public.join_public_group(test.id('cm_pub'));
select test.as_user('cm_mem');
select public.set_sharing();
select public.join_public_group(test.id('cm_pub'));
select test.as_user('cm_owner');
select public.set_member_role(test.id('cm_pub'), test.id('cm_admin'), 'admin');
select test.eq('owner bans from a public group', test.val($$select public.remove_member(test.id('cm_pub'), test.id('cm_ban'), true)$$), 'ok');
select test.as_user('cm_admin');
select test.eq('admin cannot change visibility', test.val($$select public.set_group_visibility(test.id('cm_pub'), false)$$), 'forbidden');
select test.as_user('cm_ban');
select test.eq('banned: cannot rejoin', test.val($$select public.join_public_group(test.id('cm_pub')) ->> 'status'$$), 'not_found');
select test.eq('banned: not listed to them', test.val($$select jsonb_array_length(test.listed('halaq'))::text$$), '0');
-- The cap: 200 in a public group.
reset role;
insert into auth.users (id, raw_user_meta_data) select gen_random_uuid(), jsonb_build_object('name', 'cmfill' || i) from generate_series(1, 196) i;
insert into public.group_members (group_id, user_id, role)
select test.id('cm_pub'), u.id, 'member' from auth.users u where u.raw_user_meta_data ->> 'name' like 'cmfill%';
select test.eq('200 members', (select count(*)::text from public.group_members where group_id = test.id('cm_pub')), '200');
set role authenticated;
select test.as_user('cm_teacher');
select public.set_sharing();
select test.eq('full at 200', test.val($$select public.join_public_group(test.id('cm_pub')) ->> 'status'$$), 'full');
select test.eq('full by code too', test.val($$select public.join_group((select code from test.ids where name = 'cm_pub')) ->> 'status'$$), 'full');
select test.eq('shown as full', test.val($$select test.listed('halaq') -> 0 ->> 'full'$$), 'true');
reset role;
delete from auth.users where raw_user_meta_data ->> 'name' like 'cmfill%';
-- A private group still holds 50.
insert into auth.users (id, raw_user_meta_data) select gen_random_uuid(), jsonb_build_object('name', 'cmfill' || i) from generate_series(1, 49) i;
insert into public.group_members (group_id, user_id, role)
select test.id('cm_priv'), u.id, 'member' from auth.users u where u.raw_user_meta_data ->> 'name' like 'cmfill%';
set role authenticated;
select test.as_user('cm_new');
select test.eq('a private group is full at 50', test.val($$select public.join_group((select code from test.ids where name = 'cm_priv')) ->> 'status'$$), 'full');
reset role;
delete from auth.users where raw_user_meta_data ->> 'name' like 'cmfill%';
set role authenticated;
-- Closing and going private
select test.as_user('cm_owner');
select test.eq('owner closes joining', test.val($$select public.update_group(test.id('cm_pub'), '{"joining_open":false}')$$), 'ok');
select test.as_user('cm_teacher');
select test.eq('closed public group cannot be joined', test.val($$select public.join_public_group(test.id('cm_pub')) ->> 'status'$$), 'closed');
select test.as_user('cm_owner');
select public.update_group(test.id('cm_pub'), '{"joining_open":true}');
select test.eq('owner makes it private', test.val($$select public.set_group_visibility(test.id('cm_pub'), false)$$), 'ok');
select test.as_user('cm_teacher');
select test.eq('gone from the directory', test.val($$select jsonb_array_length(test.listed('halaq'))::text$$), '0');
select test.eq('no longer joinable by id', test.val($$select public.join_public_group(test.id('cm_pub')) ->> 'status'$$), 'not_found');
select test.as_user('cm_mem');
select test.eq('members stay', test.val($$select public.group_view(test.id('cm_pub')) ->> 'role'$$), 'member');
select test.eq('extras say private', test.val($$select public.group_extras(test.id('cm_pub')) ->> 'public'$$), 'false');
select test.as_user('cm_owner');
select test.eq('owner makes it public again', test.val($$select public.set_group_visibility(test.id('cm_pub'), true)$$), 'ok');
select test.eq('extras say public', test.val($$select public.group_extras(test.id('cm_pub')) ->> 'public'$$), 'true');
select test.eq('a public group renamed to something blocked is refused', test.try($$select public.update_group(test.id('cm_pub'), '{"name":"F u c k Halaqa"}')$$), 'HB001');
select test.eq('a public group has its khatm', test.val($$select public.start_group_khatm(test.id('cm_pub')) ->> 'status'$$), 'ok');
select test.eq('and its goal', test.val($$select public.set_group_goal(test.id('cm_pub'), '{30}', null, null, current_date + 30)$$), 'ok');
-- The directory is rate limited.
select test.as_user('cm_quiet');
do $$ begin for i in 1..125 loop perform public.public_groups(); end loop; end $$;
select test.eq('directory limited', test.val($$select public.public_groups() ->> 'status'$$), 'limited');

-- ===========================================================================
-- Announcements: only staff post, only members read
select test.as_user('cm_mem');
select test.eq('member cannot post', test.val($$select public.post_announcement(test.id('cm_pub'), 'Hello all') ->> 'status'$$), 'forbidden');
select test.eq('cannot insert directly', test.try($$insert into public.group_announcements (group_id, author, body) values (test.id('cm_pub'), auth.uid(), 'hi')$$), '42501');
select test.eq('cannot read the table', test.try($$select * from public.group_announcements$$), '42501');
select test.eq('cannot read the read marks', test.try($$select * from public.group_announcement_reads$$), '42501');
select test.as_user('cm_quiet');
select test.eq('non-member cannot post', test.val($$select public.post_announcement(test.id('cm_pub'), 'Hello') ->> 'status'$$), 'forbidden');
select test.eq('non-member reads nothing', test.val($$select public.group_announcements_view(test.id('cm_pub'))::text$$), null::text);
select test.as_user('cm_admin');
select test.eq('empty refused', test.val($$select public.post_announcement(test.id('cm_pub'), '   ') ->> 'status'$$), 'bad');
select test.eq('too long refused', test.val($$select public.post_announcement(test.id('cm_pub'), repeat('a ', 251)) ->> 'status'$$), 'bad');
select test.eq('500 allowed', test.val($$select public.post_announcement(test.id('cm_pub'), repeat('ab ', 166) || 'ab') ->> 'status'$$), 'ok');
select test.eq('link refused', test.val($$select public.post_announcement(test.id('cm_pub'), 'Join at https://example.com tonight') ->> 'status'$$), 'contact');
select test.eq('bare domain refused', test.val($$select public.post_announcement(test.id('cm_pub'), 'see example.com') ->> 'status'$$), 'contact');
select test.eq('email refused', test.val($$select public.post_announcement(test.id('cm_pub'), 'write to me@example.com') ->> 'status'$$), 'contact');
select test.eq('phone refused', test.val($$select public.post_announcement(test.id('cm_pub'), 'call +971 50 123 4567') ->> 'status'$$), 'contact');
select test.eq('spaced phone refused', test.val($$select public.post_announcement(test.id('cm_pub'), 'call 0 5 0 1 2 3 4 5 6 7') ->> 'status'$$), 'contact');
select test.eq('handle refused', test.val($$select public.post_announcement(test.id('cm_pub'), 'follow @my_handle') ->> 'status'$$), 'contact');
select test.eq('whatsapp refused', test.val($$select public.post_announcement(test.id('cm_pub'), 'WhatsApp group tonight') ->> 'status'$$), 'contact');
select test.eq('blocked word refused', test.val($$select public.post_announcement(test.id('cm_pub'), 'that was shit') ->> 'status'$$), 'language');
select test.eq('spaced letters refused', test.val($$select public.post_announcement(test.id('cm_pub'), 'f u c k this') ->> 'status'$$), 'language');
select test.eq('leet refused', test.val($$select public.post_announcement(test.id('cm_pub'), 'you b1tch') ->> 'status'$$), 'language');
select test.eq('diacritics refused', test.val($$select public.post_announcement(test.id('cm_pub'), 'fück') ->> 'status'$$), 'language');
select test.eq('zero-width refused', test.val(format($f$select public.post_announcement(test.id('cm_pub'), 'fu%sck') ->> 'status'$f$, E'​')), 'language');
select test.eq('arabic refused', test.val(format($f$select public.post_announcement(test.id('cm_pub'), '%s') ->> 'status'$f$, E'يا شرموط')), 'language');
update test.ids set id = (public.post_announcement(test.id('cm_pub'), E'Class on  Friday.\nAl-Kahf, in sha Allah. Hassan will assess.') ->> 'id')::uuid where name = 'cm_a1';
select test.eq('an ordinary one is posted', (test.id('cm_a1') is not null)::text, 'true');
select test.as_user('cm_owner');
update test.ids set id = (public.post_announcement(test.id('cm_pub'), 'Khatm starts on the 1st. 30 juz, 2:255 first.') ->> 'id')::uuid where name = 'cm_a2';
select test.eq('owner posts', (test.id('cm_a2') is not null)::text, 'true');

select test.as_user('cm_mem');
select test.eq('member reads, newest first', test.val($$select public.group_announcements_view(test.id('cm_pub')) -> 'items' -> 0 ->> 'body'$$), 'Khatm starts on the 1st. 30 juz, 2:255 first.');
select test.eq('control characters became spaces', test.val($$select public.group_announcements_view(test.id('cm_pub')) -> 'items' -> 1 ->> 'body'$$), 'Class on  Friday. Al-Kahf, in sha Allah. Hassan will assess.');
select test.eq('poster shown', test.val($$select public.group_announcements_view(test.id('cm_pub')) -> 'items' -> 1 -> 'author' ->> 'handle'$$), 'cmadmin_h');
select test.eq('member cannot post flag', test.val($$select public.group_announcements_view(test.id('cm_pub')) ->> 'can_post'$$), 'false');
select test.eq('three unread', test.val($$select public.group_announcements_view(test.id('cm_pub')) ->> 'unread'$$), '3');
select test.eq('unread on the hub', test.val($$select (select e ->> 'unread' from jsonb_array_elements(public.my_group_extras()) e where e ->> 'id' = test.id('cm_pub')::text)$$), '3');
select test.eq('latest two on the page', test.val($$select jsonb_array_length(public.group_extras(test.id('cm_pub')) -> 'latest')::text$$), '2');
select test.eq('mark read', test.val($$select public.mark_announcements_read(test.id('cm_pub'))$$), 'ok');
select test.eq('none unread', test.val($$select public.group_extras(test.id('cm_pub')) ->> 'unread'$$), '0');
select test.eq('member cannot delete', test.val($$select public.delete_announcement(test.id('cm_a1'))$$), 'forbidden');
select test.eq('member cannot delete flag', test.val($$select public.group_announcements_view(test.id('cm_pub')) -> 'items' -> 0 ->> 'can_delete'$$), 'false');
select test.eq('member reports one', test.val($$select public.report_announcement(test.id('cm_a1'), 'other', 'not appropriate')$$), 'ok');
select test.eq('a blocked poster is still shown', test.val($$select public.block_user(test.id('cm_admin'))$$), 'ok');
select test.eq('still two items', test.val($$select jsonb_array_length(public.group_announcements_view(test.id('cm_pub')) -> 'items')::text$$), '3');
select public.unblock_user(test.id('cm_admin'));
select test.as_user('cm_quiet');
select test.eq('non-member cannot report', test.val($$select public.report_announcement(test.id('cm_a1'), 'other')$$), 'forbidden');
select test.eq('non-member cannot delete', test.val($$select public.delete_announcement(test.id('cm_a1'))$$), 'forbidden');
select test.eq('non-member cannot mark read', test.val($$select public.mark_announcements_read(test.id('cm_pub'))$$), 'forbidden');
select test.as_user('cm_admin');
select test.eq('own posts do not count as unread', test.val($$select public.group_extras(test.id('cm_pub')) ->> 'unread'$$), '1');
select test.eq('admin cannot delete the owner''s', test.val($$select public.delete_announcement(test.id('cm_a2'))$$), 'forbidden');
select test.eq('admin sees can_post', test.val($$select public.group_announcements_view(test.id('cm_pub')) ->> 'can_post'$$), 'true');
reset role;
select test.eq('the report keeps the text', (select announcement_text from public.reports where announcement_id = test.id('cm_a1')), 'Class on  Friday. Al-Kahf, in sha Allah. Hassan will assess.');
select test.eq('and names the poster and group', (select (target_user = test.id('cm_admin') and target_group = test.id('cm_pub'))::text from public.reports where announcement_id = test.id('cm_a1')), 'true');
set role authenticated;
select test.as_user('cm_admin');
select test.eq('admin deletes own', test.val($$select public.delete_announcement(test.id('cm_a1'))$$), 'ok');
reset role;
select test.eq('the report survives the delete', (select count(*)::text from public.reports where announcement_id = test.id('cm_a1')), '1');
set role authenticated;
-- Removed and banned members lose access at once.
select test.as_user('cm_owner');
select test.eq('owner removes a member', test.val($$select public.remove_member(test.id('cm_pub'), test.id('cm_mem'), true)$$), 'ok');
select test.as_user('cm_mem');
select test.eq('removed: reads nothing', test.val($$select public.group_announcements_view(test.id('cm_pub'))::text$$), null::text);
select test.eq('removed: no extras', test.val($$select public.group_extras(test.id('cm_pub'))::text$$), null::text);
select test.eq('removed: not on the hub', test.val($$select (select count(*) from jsonb_array_elements(public.my_group_extras()) e where e ->> 'id' = test.id('cm_pub')::text)::text$$), '0');
select test.eq('removed: cannot report', test.val($$select public.report_announcement(test.id('cm_a2'), 'other')$$), 'forbidden');
reset role;
select test.eq('removed: read mark gone', (select count(*)::text from public.group_announcement_reads where user_id = test.id('cm_mem')), '0');
set role authenticated;
-- A demoted admin can no longer post, but may delete what they posted.
select test.as_user('cm_admin');
update test.ids set id = (public.post_announcement(test.id('cm_pub'), 'Second from the admin') ->> 'id')::uuid where name = 'cm_a1';
select test.as_user('cm_owner');
select public.set_member_role(test.id('cm_pub'), test.id('cm_admin'), 'member');
select test.as_user('cm_admin');
select test.eq('demoted: cannot post', test.val($$select public.post_announcement(test.id('cm_pub'), 'Still me') ->> 'status'$$), 'forbidden');
select test.eq('demoted: deletes own', test.val($$select public.delete_announcement(test.id('cm_a1'))$$), 'ok');
-- Ten a day in a group; the newest 200 kept.
select test.as_user('cm_owner');
do $$ begin for i in 1..8 loop perform public.post_announcement(test.id('cm_pub'), 'Note ' || i); end loop; end $$;
select test.eq('eleventh in a day limited', test.val($$select public.post_announcement(test.id('cm_pub'), 'One more') ->> 'status'$$), 'limited');
reset role;
insert into public.group_announcements (group_id, author, body, created_at)
select test.id('cm_pub'), test.id('cm_owner'), 'Old ' || i, now() - interval '3 days' from generate_series(1, 230) i;
update public.group_announcements set created_at = now() - interval '2 days' where group_id = test.id('cm_pub');
set role authenticated;
select test.as_user('cm_owner');
select test.eq('posts again after a day', test.val($$select public.post_announcement(test.id('cm_pub'), 'Newest') ->> 'status'$$), 'ok');
reset role;
select test.eq('the newest 200 kept', (select count(*)::text from public.group_announcements where group_id = test.id('cm_pub')), '200');
set role authenticated;
select test.as_user('cm_new');
select test.eq('a page is 20', test.val($$select jsonb_array_length(public.group_announcements_view(test.id('cm_pub')) -> 'items')::text$$), '20');
select test.eq('and says there is more', test.val($$select public.group_announcements_view(test.id('cm_pub')) ->> 'more'$$), 'true');
select test.eq('the next page is older', test.val($$select ((public.group_announcements_view(test.id('cm_pub'), (public.group_announcements_view(test.id('cm_pub')) -> 'items' -> 19 ->> 'seq')::bigint) -> 'items' -> 0 ->> 'seq')::bigint < (public.group_announcements_view(test.id('cm_pub')) -> 'items' -> 19 ->> 'seq')::bigint)::text$$), 'true');

-- A class: teachers post, students read
select test.as_user('cm_stu');
select public.set_sharing();
select public.join_group((select code from test.ids where name = 'cm_class'));
select test.eq('student cannot post', test.val($$select public.post_announcement(test.id('cm_class'), 'Hi teacher') ->> 'status'$$), 'forbidden');
select test.as_user('cm_teacher');
select test.eq('teacher posts', test.val($$select public.post_announcement(test.id('cm_class'), 'No class this Sunday.') ->> 'status'$$), 'ok');
select test.as_user('cm_stu');
select test.eq('student reads it', test.val($$select public.group_announcements_view(test.id('cm_class')) -> 'items' -> 0 ->> 'body'$$), 'No class this Sunday.');
select test.eq('student sees the teacher', test.val($$select public.group_announcements_view(test.id('cm_class')) -> 'items' -> 0 -> 'author' ->> 'handle'$$), 'cmteacher_h');
select test.as_user('cm_owner');
select test.eq('another group''s owner cannot read a class', test.val($$select public.group_announcements_view(test.id('cm_class'))::text$$), null::text);
select test.eq('nor post to it', test.val($$select public.post_announcement(test.id('cm_class'), 'Hello') ->> 'status'$$), 'forbidden');

-- ===========================================================================
-- Accounts and groups going
reset role;
select test.eq('row level security on announcements', (select relrowsecurity::text from pg_class where oid = 'public.group_announcements'::regclass), 'true');
select test.eq('row level security on read marks', (select relrowsecurity::text from pg_class where oid = 'public.group_announcement_reads'::regclass), 'true');
select test.eq('no policies: functions only', (select count(*)::text from pg_policies where schemaname = 'public' and tablename in ('group_announcements', 'group_announcement_reads')), '0');
select test.eq('no function lets members write to each other', (select count(*)::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname ~ '(message|chat|mute)'), '0');
delete from auth.users where id = test.id('cm_teacher');
select test.eq('a class and its announcements go with its teacher', (select count(*)::text from public.group_announcements where group_id = test.id('cm_class')), '0');
delete from auth.users where id = test.id('cm_owner');
select test.eq('a deleted poster''s announcements stay, unnamed', (select count(*)::text from public.group_announcements where group_id = test.id('cm_pub') and author is null), '200');
delete from auth.users where raw_user_meta_data ->> 'name' like 'cm_%';
select test.eq('nothing left', (select count(*)::text from public.group_announcements), '0');
select test.eq('reports outlive the group and the people', (select count(*)::text from public.reports where target_name = 'Open Halaqa' and target_group is null), '2');

-- ===========================================================================
select label, got, want from test.results where not ok order by n;
select format('communities and announcements: %s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) as result from test.results;
