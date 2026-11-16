-- Attacks on the Apple token table and the report alerts, run against a
-- throwaway local Postgres with the stub of Supabase's auth schema
-- (supabase/tests/run.sh), never on the hosted project. pg_net and Vault are
-- stood in for here by a table that records what would have been called.
-- Each check prints nothing when it passes; the last line counts them.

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
grant execute on all functions in schema test to anon, authenticated, service_role;

insert into auth.users (id, raw_user_meta_data)
select gen_random_uuid(), jsonb_build_object('name', n) from unnest(array['sv_amina','sv_bilal','sv_cara']) n;
insert into test.ids (name, id) select u.raw_user_meta_data ->> 'name', u.id from auth.users u
  where u.raw_user_meta_data ->> 'name' like 'sv_%' on conflict (name) do update set id = excluded.id;

-- ===========================================================================
-- Apple tokens: the function (service role) writes; nobody else sees a thing.

set role service_role;
select test.eq('the service role saves a token', test.try($$insert into public.apple_tokens (user_id, refresh_token, client_id) values (test.id('sv_amina'), 'r.amina', 'com.hudhudapp.ios')$$), 'ok');
select test.eq('and another', test.try($$insert into public.apple_tokens (user_id, refresh_token, client_id) values (test.id('sv_bilal'), 'r.bilal', 'com.hudhudapp.ios')$$), 'ok');
select test.eq('and reads it back', test.val($$select refresh_token from public.apple_tokens where user_id = test.id('sv_amina')$$), 'r.amina');
select test.eq('one token a person', test.try($$insert into public.apple_tokens (user_id, refresh_token, client_id) values (test.id('sv_amina'), 'again', 'com.hudhudapp.ios')$$), '23505');
select test.eq('an empty token is refused', test.try($$update public.apple_tokens set refresh_token = '' where user_id = test.id('sv_amina')$$), '23514');
select test.eq('a token for nobody is refused', test.try($$insert into public.apple_tokens (user_id, refresh_token, client_id) values (gen_random_uuid(), 'x', 'c')$$), '23503');
reset role;

set role anon;
select test.eq('signed out: no read', test.try('select * from public.apple_tokens'), '42501');
select test.eq('signed out: no count', test.try('select count(*) from public.apple_tokens'), '42501');
select test.eq('signed out: no insert', test.try($$insert into public.apple_tokens (user_id, refresh_token, client_id) values (test.id('sv_cara'), 'x', 'c')$$), '42501');
select test.eq('signed out: no update', test.try($$update public.apple_tokens set refresh_token = 'x'$$), '42501');
select test.eq('signed out: no delete', test.try('delete from public.apple_tokens'), '42501');
select test.eq('signed out: no truncate', test.try('truncate public.apple_tokens'), '42501');
reset role;

set role authenticated;
select test.as_user('sv_amina');
select test.eq('signed in: cannot read her own', test.try($$select refresh_token from public.apple_tokens where user_id = test.id('sv_amina')$$), '42501');
select test.eq('signed in: cannot read anyone''s', test.try('select * from public.apple_tokens'), '42501');
select test.eq('signed in: cannot count', test.try('select count(*) from public.apple_tokens'), '42501');
select test.eq('signed in: cannot save her own', test.try($$insert into public.apple_tokens (user_id, refresh_token, client_id) values (test.id('sv_amina'), 'x', 'c')$$), '42501');
select test.eq('signed in: cannot save for another', test.try($$insert into public.apple_tokens (user_id, refresh_token, client_id) values (test.id('sv_cara'), 'x', 'c')$$), '42501');
select test.eq('signed in: cannot change one', test.try($$update public.apple_tokens set refresh_token = 'stolen' where user_id = test.id('sv_bilal')$$), '42501');
select test.eq('signed in: cannot delete one', test.try($$delete from public.apple_tokens where user_id = test.id('sv_bilal')$$), '42501');
select test.eq('signed in: cannot truncate', test.try('truncate public.apple_tokens'), '42501');
select test.eq('signed in: cannot lock', test.try('lock table public.apple_tokens'), '42501');
reset role;

select test.eq('row level security is on', (select relrowsecurity::text from pg_class where oid = 'public.apple_tokens'::regclass), 'true');
select test.eq('no policy at all', (select count(*)::text from pg_policies where schemaname = 'public' and tablename = 'apple_tokens'), '0');
select test.eq('no privilege for the API roles', (
  select count(*)::text from information_schema.role_table_grants g
  where g.table_schema = 'public' and g.table_name = 'apple_tokens' and g.grantee in ('anon', 'authenticated', 'PUBLIC')), '0');
select test.eq('no function in public touches it', (
  select count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosrc ilike '%apple_tokens%'), '0');
select test.eq('tokens are untouched', (select string_agg(refresh_token, ',' order by refresh_token) from public.apple_tokens), 'r.amina,r.bilal');

-- Deleting the account takes the token with it.
set role authenticated;
select test.as_user('sv_bilal');
select public.delete_my_account();
reset role;
select test.eq('a deleted account leaves no token', (select count(*)::text from public.apple_tokens where user_id = test.id('sv_bilal')), '0');
select test.eq('the other token remains', (select count(*)::text from public.apple_tokens), '1');
delete from auth.users where id = test.id('sv_amina');
select test.eq('deleting the auth user cascades', (select count(*)::text from public.apple_tokens), '0');

-- ===========================================================================
-- Report alerts. Earlier tests left reports behind: start clean.

delete from public.reports;
insert into auth.users (id, raw_user_meta_data)
select gen_random_uuid(), jsonb_build_object('name', n) from unnest(array['sv_dawud','sv_esa']) n;
insert into test.ids (name, id) select u.raw_user_meta_data ->> 'name', u.id from auth.users u
  where u.raw_user_meta_data ->> 'name' like 'sv_%' on conflict (name) do update set id = excluded.id;
-- Esa asked Dawud to be friends, so Dawud may report him.
insert into public.friend_requests (sender, recipient) values (test.id('sv_esa'), test.id('sv_dawud'));

-- Without pg_net and Vault (this plain Postgres), a report is saved as before.
drop schema if exists net cascade;
drop schema if exists vault cascade;
set role authenticated;
select test.as_user('sv_dawud');
select test.eq('a report is saved without pg_net', test.val($$select public.report(test.id('sv_esa'), null, 'name', 'rude name')$$), 'ok');
reset role;
select test.eq('it waits to be told about', (select count(*)::text from public.reports where notified_at is null), '1');
select test.eq('the kick says so', public.report_alert_kick(), 'not set up');

-- Stand-ins for pg_net and Vault.
create schema net;
create table net.calls (n serial, url text, headers jsonb, body jsonb, timeout_ms int);
create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds int default 2000)
returns bigint language plpgsql as $$
begin
  if url like '%explode%' then raise exception 'network down'; end if;
  insert into net.calls (url, headers, body, timeout_ms) values (url, headers, body, timeout_milliseconds);
  return 1;
end $$;
create schema vault;
create table vault.decrypted_secrets (name text primary key, decrypted_secret text);

select test.eq('no secrets yet: not set up', public.report_alert_kick(), 'not set up');
insert into vault.decrypted_secrets values ('report_alert_url', 'https://ref.supabase.co/functions/v1/report-alert');
select test.eq('one secret is not enough', public.report_alert_kick(), 'not set up');
insert into vault.decrypted_secrets values ('report_alert_secret', 's3cret');
select test.eq('nothing was called so far', (select count(*)::text from net.calls), '0');

select test.eq('set up: the kick asks', public.report_alert_kick(), 'asked');
select test.eq('at the function''s address', (select url from net.calls order by n desc limit 1), 'https://ref.supabase.co/functions/v1/report-alert');
select test.eq('with the shared secret', (select headers ->> 'x-alert-secret' from net.calls order by n desc limit 1), 's3cret');
select test.eq('and nothing about the report', (select body::text from net.calls order by n desc limit 1), '{}');
truncate net.calls;

-- A new report asks by itself.
set role authenticated;
select test.as_user('sv_dawud');
select test.eq('a second report', test.val($$select public.report(test.id('sv_esa'), null, 'photo', null)$$), 'ok');
reset role;
select test.eq('asked once', (select count(*)::text from net.calls), '1');
truncate net.calls;
-- Many rows in one statement ask once.
insert into public.reports (reporter, target_user, reason, target_name)
select test.id('sv_dawud'), test.id('sv_esa'), 'spam', 'Esa @sv_esa' from generate_series(1, 3);
select test.eq('one statement, one call', (select count(*)::text from net.calls), '1');
truncate net.calls;

-- The API roles can do none of it.
set role anon;
select test.eq('signed out: no claim', test.try('select public.claim_report_alerts()'), '42501');
select test.eq('signed out: no kick', test.try('select public.report_alert_kick()'), '42501');
reset role;
set role authenticated;
select test.as_user('sv_esa');
select test.eq('signed in: no claim', test.try('select public.claim_report_alerts()'), '42501');
select test.eq('signed in: no confirm', test.try($$select public.confirm_report_alerts(array(select gen_random_uuid()))$$), '42501');
select test.eq('signed in: no release', test.try($$select public.release_report_alerts(array(select gen_random_uuid()))$$), '42501');
select test.eq('signed in: no kick', test.try('select public.report_alert_kick()'), '42501');
select test.eq('signed in: reports still unreadable', test.try('select notified_at from public.reports'), '42501');
select test.eq('the reported cannot mark it told', test.try('update public.reports set notified_at = now()'), '42501');
reset role;
select test.eq('nothing was claimed by them', (select count(*)::text from public.reports where alert_claimed_at is not null), '0');

-- The function's side.
create table test.claim (doc jsonb);
grant all on test.claim to service_role;
set role service_role;
insert into test.claim select public.claim_report_alerts();
select test.eq('the claim holds all five', (select jsonb_array_length(doc -> 'rows')::text from test.claim), '5');
select test.eq('none left waiting', (select doc ->> 'waiting' from test.claim), '0');
select test.eq('oldest first, with the reason', (select doc -> 'rows' -> 0 ->> 'reason' from test.claim), 'name');
select test.eq('the note', (select doc -> 'rows' -> 0 ->> 'note' from test.claim), 'rude name');
select test.eq('the name as it was', (select doc -> 'rows' -> 0 ->> 'target_name' from test.claim), 'sv_esa @' || (select handle from public.profiles where id = test.id('sv_esa')));
select test.eq('who was reported', (select doc -> 'rows' -> 0 ->> 'target_user' from test.claim), test.id('sv_esa')::text);
select test.eq('the reporter''s handle', (select doc -> 'rows' -> 0 ->> 'reporter_handle' from test.claim), (select handle from public.profiles where id = test.id('sv_dawud')));
select test.eq('only what the row holds, and that handle', (select string_agg(k, ',' order by k) from test.claim, jsonb_object_keys(doc -> 'rows' -> 0) k),
  'announcement_id,announcement_text,created_at,id,note,reason,reporter,reporter_handle,target_group,target_name,target_user');
select test.eq('a second claim at once is empty', (select jsonb_array_length(public.claim_report_alerts() -> 'rows')::text), '0');
select test.eq('and says how many wait', (select public.claim_report_alerts() ->> 'waiting'), '5');
reset role;
select test.eq('a kick inside the gap rests', public.report_alert_kick(), 'resting');
select test.eq('and calls nothing', (select count(*)::text from net.calls), '0');
-- A report arriving inside the gap is saved and waits for the sweep.
insert into public.reports (reporter, target_user, reason, target_name) values (test.id('sv_dawud'), test.id('sv_esa'), 'other', 'Esa @sv_esa');
select test.eq('a report inside the gap calls nothing', (select count(*)::text from net.calls), '0');

-- The email failed: handed back, claimable at once.
set role service_role;
select test.eq('release hands back the five', (select public.release_report_alerts(array(select (r ->> 'id')::uuid from test.claim, jsonb_array_elements(doc -> 'rows') r)))::text, '5');
truncate test.claim;
insert into test.claim select public.claim_report_alerts();
select test.eq('claimed again, with the late one', (select jsonb_array_length(doc -> 'rows')::text from test.claim), '6');
-- The email went.
select test.eq('confirm marks the six', (select public.confirm_report_alerts(array(select (r ->> 'id')::uuid from test.claim, jsonb_array_elements(doc -> 'rows') r)))::text, '6');
select test.eq('confirming twice marks none', (select public.confirm_report_alerts(array(select (r ->> 'id')::uuid from test.claim, jsonb_array_elements(doc -> 'rows') r)))::text, '0');
select test.eq('a told report cannot be handed back', (select public.release_report_alerts(array(select (r ->> 'id')::uuid from test.claim, jsonb_array_elements(doc -> 'rows') r)))::text, '0');
reset role;
select test.eq('nothing waits', (select count(*)::text from public.reports where notified_at is null), '0');
select test.eq('the kick is idle', public.report_alert_kick(), 'idle');

-- A burst: one email's worth at a time, the rest wait.
update public.reports set alert_claimed_at = now() - interval '6 minutes';
insert into public.reports (reporter, target_user, reason, target_name)
select test.id('sv_dawud'), test.id('sv_esa'), 'spam', 'Esa @sv_esa' from generate_series(1, 60);
select test.eq('a burst of sixty asks once', (select count(*)::text from net.calls), '1');
truncate test.claim;
set role service_role;
insert into test.claim select public.claim_report_alerts();
select test.eq('fifty in one email', (select jsonb_array_length(doc -> 'rows')::text from test.claim), '50');
select test.eq('ten wait', (select doc ->> 'waiting' from test.claim), '10');
select test.eq('and no second email inside the gap', (select jsonb_array_length(public.claim_report_alerts() -> 'rows')::text), '0');
reset role;
-- The function died before confirming: after the gap the same reports are claimed again.
update public.reports set alert_claimed_at = now() - interval '6 minutes' where alert_claimed_at is not null;
set role service_role;
select test.eq('an unconfirmed claim comes round again', (select jsonb_array_length(public.claim_report_alerts() -> 'rows')::text), '50');
select test.eq('a told report never does', (select count(*)::text from public.reports where notified_at is not null and alert_claimed_at > now() - interval '1 minute'), '0');
reset role;

-- pg_net failing never fails the report.
update public.reports set notified_at = now(), alert_claimed_at = now() - interval '6 minutes';
update vault.decrypted_secrets set decrypted_secret = 'https://explode' where name = 'report_alert_url';
set client_min_messages = error;
set role authenticated;
select test.as_user('sv_dawud');
select test.eq('a report is saved though the call fails', test.val($$select public.report(test.id('sv_esa'), null, 'harassment', null)$$), 'ok');
reset role;
select test.eq('the kick says it failed', public.report_alert_kick(), 'failed');
reset client_min_messages;
select test.eq('and the report waits', (select count(*)::text from public.reports where notified_at is null), '1');

-- A report outlives its reporter, and is still told about.
delete from auth.users where id = test.id('sv_dawud');
update vault.decrypted_secrets set decrypted_secret = 'https://ref.supabase.co/functions/v1/report-alert' where name = 'report_alert_url';
set role service_role;
select test.eq('a report whose reporter left has no handle', (select public.claim_report_alerts() -> 'rows' -> 0 ->> 'reporter_handle'), null::text);
reset role;

drop table test.claim;
drop schema net cascade;
drop schema vault cascade;

-- ===========================================================================
select label, got, want from test.results where not ok order by n;
select format('apple tokens and report alerts: %s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) as result from test.results;
