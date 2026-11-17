-- Every way of reporting takes every reason the reports table takes (20261116250000_report_reasons.sql).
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
grant execute on all functions in schema test to anon, authenticated;

insert into auth.users (id, raw_user_meta_data)
select gen_random_uuid(), jsonb_build_object('name', n) from unnest(array['rr_owner', 'rr_member', 'rr_visitor']) n;
insert into test.ids (name, id) select u.raw_user_meta_data ->> 'name', u.id from auth.users u
  where u.raw_user_meta_data ->> 'name' like 'rr_%' on conflict (name) do update set id = excluded.id;
update public.profiles p set handle = replace(i.name, 'rr_', 'rr') || '_h' from test.ids i where i.id = p.id and i.name like 'rr_%';
insert into test.ids (name) values ('rr_group'), ('rr_post') on conflict (name) do nothing;

set role authenticated;
select test.as_user('rr_owner');
select public.set_sharing();
update test.ids set (id, code) = (select (r ->> 'id')::uuid, r ->> 'code' from public.create_group('group', 'Reasons group', 0, 0, null, true) r) where name = 'rr_group';
update test.ids set id = (select (public.post_announcement(test.id('rr_group'), 'Something to report') ->> 'id')::uuid) where name = 'rr_post';
select test.as_user('rr_member');
select public.set_sharing();
select public.join_public_group(test.id('rr_group'));

-- The reasons the table takes are the reasons each function takes: read from the table's own check.
reset role;
create temp table rr_reasons as
  select m[1] as reason
  from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''::text', 'g') m
  where c.conrelid = 'public.reports'::regclass and c.conname = 'reports_reason_check';
grant select on rr_reasons to authenticated;
select test.eq('the table takes seven reasons, photo among them', (select count(*)::int || ' ' || bool_or(reason = 'photo') from rr_reasons), '7 true');
-- Not held to ten a day here: this is about reasons.
create or replace function test.forget_reports() returns void language sql security definer as $$
  delete from public.rate_events where action = 'report'
$$;
grant execute on function test.forget_reports() to authenticated;

set role authenticated;
select test.as_user('rr_member');
select test.eq('an announcement, for ' || reason, test.val(format($$select public.report_announcement(test.id('rr_post'), %L)$$, reason)), 'ok') from rr_reasons;
select test.forget_reports();
select test.eq('a group one is in, for ' || reason, test.val(format($$select public.report(null, test.id('rr_group'), %L)$$, reason)), 'ok') from rr_reasons;
select test.forget_reports();
select test.eq('a person one can see, for ' || reason, test.val(format($$select public.report(test.id('rr_owner'), null, %L)$$, reason)), 'ok') from rr_reasons;
select test.as_user('rr_visitor');
select test.eq('a public group from the directory, for ' || reason, test.val(format($$select public.report_public_group(test.id('rr_group'), %L)$$, reason)), 'ok') from rr_reasons;

-- What is not a reason is still refused, by each.
select test.eq('a made-up reason, on a public group', public.report_public_group(test.id('rr_group'), 'nonsense'), 'bad');
select test.eq('no reason, on a public group', public.report_public_group(test.id('rr_group'), null), 'bad');
select test.as_user('rr_member');
select test.eq('a made-up reason, on an announcement', public.report_announcement(test.id('rr_post'), 'nonsense'), 'bad');
select test.eq('no reason, on an announcement', public.report_announcement(test.id('rr_post'), null), 'bad');
select test.eq('the helper is not for callers', test.val($$select public.report_reason_ok('spam')::text$$), 'error 42501');

reset role;
select test.eq('every report was kept', (select count(*)::int from public.reports r where r.reporter in (test.id('rr_member'), test.id('rr_visitor'))), 28);
delete from auth.users where raw_user_meta_data ->> 'name' like 'rr_%';
drop function test.forget_reports();

-- ===========================================================================
select label, got, want from test.results where not ok order by n;
select format('report reasons: %s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) as result from test.results;
