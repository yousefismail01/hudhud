-- Attacks on pooled ratings (20261116300000_pooled_ratings.sql): nobody reads a
-- raw row, nobody reads another phone's records, a signed-in token cannot
-- write, the rate limits hold, and a cell fewer than pooled_k() phones made is
-- never shown.
-- Run by supabase/tests/run.sh against a throwaway local Postgres, never the hosted project.

create schema if not exists test;
grant usage on schema test to anon, authenticated;
create table if not exists test.results (n serial, label text, ok boolean, got text, want text);
truncate test.results;
grant insert, select on test.results to anon, authenticated;
grant usage on sequence test.results_n_seq to anon, authenticated;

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
-- An install key: 32 lowercase hex characters, as the phone makes them.
create or replace function test.key(n int) returns text language sql immutable as $$ select lpad(to_hex(n), 32, '0') $$;
-- One record, as lib/pooled.ts builds it.
create or replace function test.rec(p int, kind text = 'review', gap int = 2, strength int = 3, rating text = 'solid', pace int = null) returns jsonb language sql immutable as $$
  select jsonb_build_object('passage', p, 'kind', kind, 'gap', gap, 'strength', strength, 'rating', rating, 'pace', pace, 'version', '1.0.3')
$$;
create or replace function test.put(n int, recs jsonb) returns text language sql as $$ select public.put_pooled_ratings(test.key(n), recs) $$;
grant execute on all functions in schema test to anon, authenticated;

reset role;
delete from public.pooled_ratings;
delete from public.pooled_quota;
delete from public.pooled_daily;

-- ===========================================================================
-- Who may write.
set role anon;
select test.eq('signed out, a batch is kept', test.put(1, jsonb_build_array(test.rec(10), test.rec(11, 'new', null, null, 'shaky', 7))), 'ok');
set role authenticated;
select set_config('request.jwt.claim.sub', gen_random_uuid()::text, false);
select test.eq('a signed-in token cannot write at all', test.try($$select public.put_pooled_ratings(test.key(2), jsonb_build_array(test.rec(10)))$$), '42501');
select test.eq('nor delete', test.try($$select public.delete_pooled_ratings(array[test.key(1)])$$), '42501');
select test.eq('but may read the aggregate', test.try($$select public.pooled_priors()$$), 'ok');
select set_config('request.jwt.claim.sub', '', false);

-- ===========================================================================
-- Nobody reads a raw row, the quota, or the views behind the aggregate.
set role anon;
select test.eq('anon: no raw rows', test.try('select * from public.pooled_ratings'), '42501');
select test.eq('anon: no quota', test.try('select * from public.pooled_quota'), '42501');
select test.eq('anon: no daily total', test.try('select * from public.pooled_daily'), '42501');
select test.eq('anon: no meta', test.try('select * from public.pooled_meta'), '42501');
select test.eq('anon: no cells view', test.try('select * from public.pooled_cells'), '42501');
select test.eq('anon: no pace view', test.try('select * from public.pooled_pace'), '42501');
select test.eq('anon: no direct insert', test.try($$insert into public.pooled_ratings (contributor, week, passage, kind, rating, version) values (repeat('a', 64), current_date, 1, 'new', 'solid', '1')$$), '42501');
select test.eq('anon: no update', test.try($$update public.pooled_ratings set rating = 'forgot'$$), '42501');
select test.eq('anon: no delete', test.try('delete from public.pooled_ratings'), '42501');
select test.eq('anon: cannot refresh', test.try('select public.pooled_refresh()'), '42501');
select test.eq('anon: cannot hash keys', test.try($$select public.pooled_contributor(test.key(1))$$), '42501');
select test.eq('anon: cannot run the shape check', test.try($$select public.pooled_record_ok('{}')$$), '42501');
set role authenticated;
select test.eq('signed in: no raw rows', test.try('select * from public.pooled_ratings'), '42501');
select test.eq('signed in: no cells view', test.try('select * from public.pooled_cells'), '42501');
select test.eq('signed in: no quota', test.try('select * from public.pooled_quota'), '42501');

-- ===========================================================================
-- What is kept: the key's hash, the week's Monday, the record. Never the key.
reset role;
select test.eq('two rows kept', (select count(*)::text from public.pooled_ratings), '2');
select test.eq('the contributor is the key''s SHA-256',
  (select bool_and(contributor = encode(sha256(convert_to(test.key(1), 'UTF8')), 'hex'))::text from public.pooled_ratings), 'true');
select test.eq('the key itself is nowhere in the row',
  (select bool_or(to_jsonb(r)::text like '%' || test.key(1) || '%')::text from public.pooled_ratings r), 'false');
select test.eq('the week is the Monday it arrived', (select bool_and(week = date_trunc('week', current_date)::date)::text from public.pooled_ratings), 'true');
select test.eq('no column says when beyond the week, or who',
  (select string_agg(column_name::text, ',' order by ordinal_position) from information_schema.columns where table_schema = 'public' and table_name = 'pooled_ratings'),
  'id,contributor,week,passage,kind,gap,strength,rating,pace,version');
select test.eq('new lines have no gap or strength', (select (gap is null and strength is null and pace = 7)::text from public.pooled_ratings where kind = 'new'), 'true');
select test.eq('rows are under row-level security', (select relrowsecurity::text from pg_class where oid = 'public.pooled_ratings'::regclass), 'true');

-- ===========================================================================
-- Shapes refused whole: nothing of a bad batch is kept.
set role anon;
select test.eq('a key not 32 hex', test.val($$select public.put_pooled_ratings('not-a-key', jsonb_build_array(test.rec(1)))$$), 'bad');
select test.eq('an upper-case key', test.val($$select public.put_pooled_ratings(upper(test.key(255)), jsonb_build_array(test.rec(1)))$$), 'bad');
select test.eq('not an array', test.val($$select test.put(3, test.rec(1))$$), 'bad');
select test.eq('empty', test.val($$select test.put(3, '[]')$$), 'empty');
select test.eq('an extra field (a time)', test.val($$select test.put(3, jsonb_build_array(test.rec(1) || '{"at": 1763300000000}'))$$), 'bad');
select test.eq('an extra field (a user)', test.val($$select test.put(3, jsonb_build_array(test.rec(1) || jsonb_build_object('user', gen_random_uuid())))$$), 'bad');
select test.eq('a missing field', test.val($$select test.put(3, jsonb_build_array(test.rec(1) - 'pace'))$$), 'bad');
select test.eq('passage 0', test.val($$select test.put(3, jsonb_build_array(test.rec(0)))$$), 'bad');
select test.eq('passage 557', test.val($$select test.put(3, jsonb_build_array(test.rec(557)))$$), 'bad');
select test.eq('passage as a string', test.val($$select test.put(3, jsonb_build_array(test.rec(1) || '{"passage": "1"}'))$$), 'bad');
select test.eq('passage not whole', test.val($$select test.put(3, jsonb_build_array(test.rec(1) || '{"passage": 1.5}'))$$), 'bad');
select test.eq('a kind not known', test.val($$select test.put(3, jsonb_build_array(test.rec(1, 'read')))$$), 'bad');
select test.eq('the app''s own rating word', test.val($$select test.put(3, jsonb_build_array(test.rec(1, 'review', 2, 3, 'weak')))$$), 'bad');
select test.eq('gap 6', test.val($$select test.put(3, jsonb_build_array(test.rec(1, 'review', 6)))$$), 'bad');
select test.eq('strength 5', test.val($$select test.put(3, jsonb_build_array(test.rec(1, 'review', 2, 5)))$$), 'bad');
select test.eq('review without a gap', test.val($$select test.put(3, jsonb_build_array(test.rec(1, 'review', null)))$$), 'bad');
select test.eq('new lines with a strength', test.val($$select test.put(3, jsonb_build_array(test.rec(1, 'new', null, 2)))$$), 'bad');
select test.eq('pace 19', test.val($$select test.put(3, jsonb_build_array(test.rec(1, 'review', 2, 3, 'solid', 19)))$$), 'bad');
select test.eq('a version that is not one', test.val($$select test.put(3, jsonb_build_array(test.rec(1) || '{"version": "1.0.3; drop"}'))$$), 'bad');
select test.eq('one bad record spoils the batch', test.val($$select test.put(3, jsonb_build_array(test.rec(1), test.rec(1, 'review', 9)))$$), 'bad');
select test.eq('over 1000 records', test.val($$select test.put(3, (select jsonb_agg(test.rec(1 + i % 556)) from generate_series(1, 1001) i))$$), 'bad');
reset role;
select test.eq('nothing of a refused batch was kept', (select count(*)::text from public.pooled_ratings), '2');
select test.eq('a refused batch does not use up the day', (select count(*)::text from public.pooled_quota where contributor = encode(sha256(convert_to(test.key(3), 'UTF8')), 'hex')), '0');

-- ===========================================================================
-- Rate limits.
set role anon;
select test.eq('first batch of the day', test.put(4, jsonb_build_array(test.rec(1))), 'ok');
select test.eq('second', test.put(4, jsonb_build_array(test.rec(1))), 'ok');
select test.eq('third', test.put(4, jsonb_build_array(test.rec(1))), 'ok');
select test.eq('a fourth is refused', test.put(4, jsonb_build_array(test.rec(1))), 'limit');
select test.eq('another phone is not held by it', test.put(5, (select jsonb_agg(test.rec(1 + i % 556)) from generate_series(1, 1000) i)), 'ok');
select test.eq('but past 1500 records in a day is refused', test.put(5, (select jsonb_agg(test.rec(1 + i % 556)) from generate_series(1, 501) i)), 'limit');
select test.eq('up to 1500 is not', test.put(5, (select jsonb_agg(test.rec(1 + i % 556)) from generate_series(1, 500) i)), 'ok');
reset role;
select test.eq('a refused batch kept nothing', (select count(*)::text from public.pooled_ratings where contributor = encode(sha256(convert_to(test.key(4), 'UTF8')), 'hex')), '3');
update public.pooled_daily set records = public.pooled_global_per_day() - 1 where day = current_date;
set role anon;
select test.eq('all phones'' day used up', test.put(6, jsonb_build_array(test.rec(1), test.rec(2))), 'busy');
reset role;
update public.pooled_daily set records = 0 where day = current_date;
delete from public.pooled_ratings;
delete from public.pooled_quota;

-- ===========================================================================
-- k-anonymity: 20 phones made passage 100's cell, 19 passage 200's.
set role anon;
select test.put(1000 + i, jsonb_build_array(test.rec(100, 'review', 3, 2, case when i % 4 = 0 then 'forgot' else 'solid' end, 5)))
  from generate_series(1, 20) i;
select test.put(2000 + i, jsonb_build_array(test.rec(200, 'review', 3, 2, 'shaky', 6))) from generate_series(1, 19) i;
-- One phone sending many records of a cell is still one phone.
select test.put(3000, (select jsonb_agg(test.rec(300, 'relearn', 1, 0, 'shaky', 9)) from generate_series(1, 50)));
reset role;
select public.pooled_refresh();
set role anon;
create temp table seen as select public.pooled_priors() p;
select test.eq('a cell 20 phones made is shown', (select (p -> 'cells')::text from seen), '[[100, "review", 3, 2, 15, 0, 5]]');
select test.eq('k is said', (select (p ->> 'k') from seen), '20');
select test.eq('when it was worked out is said', (select ((p ->> 'asOf') is not null)::text from seen), 'true');
select test.eq('pace: only the bucket 20 phones made', (select (p -> 'pace')::text from seen), '[["review", 5, 20]]');
select test.eq('the answer names no phone', (select (p::text like '%contributor%' or p::text like '%' || encode(sha256(convert_to(test.key(1001), 'UTF8')), 'hex') || '%')::text from seen), 'false');

-- Delete what I sent: only one's own, and the cell falls under k again.
select test.eq('a key not in shape deletes nothing', test.val($$select public.delete_pooled_ratings(array['nope'])$$), '-1');
select test.eq('no keys', test.val($$select public.delete_pooled_ratings(array[]::text[])$$), '-1');
select test.eq('too many keys at once', test.val($$select public.delete_pooled_ratings(array[test.key(1), test.key(2), test.key(3), test.key(4), test.key(5)])$$), '-1');
select test.eq('a key that sent nothing deletes nothing', test.val($$select public.delete_pooled_ratings(array[test.key(999999)])$$), '0');
select test.eq('this year''s and last year''s keys', test.val($$select public.delete_pooled_ratings(array[test.key(1001), test.key(3000)])$$), '51');
reset role;
select test.eq('another phone''s rows are untouched', (select count(*)::text from public.pooled_ratings where passage = 100), '19');
select public.pooled_refresh();
set role anon;
select test.eq('19 phones left: the cell is hidden', (select (public.pooled_priors() -> 'cells')::text), '[]');
select test.eq('and so is its pace', (select (public.pooled_priors() -> 'pace')::text), '[]');

-- ===========================================================================
-- Keeping: raw rows go after pooled_keep_days().
reset role;
insert into public.pooled_ratings (contributor, week, passage, kind, gap, strength, rating, pace, version)
values (repeat('b', 64), current_date - 800, 1, 'review', 0, 4, 'solid', null, '1.0.0');
select public.pooled_refresh();
select test.eq('rows past keeping are deleted by the refresh', (select count(*)::text from public.pooled_ratings where week < current_date - 730), '0');
select test.eq('the views are not readable by the API roles', (select (has_table_privilege('anon', 'public.pooled_cells', 'select') or has_table_privilege('authenticated', 'public.pooled_cells', 'select'))::text), 'false');
select test.eq('only anon may write', (select has_function_privilege('authenticated', 'public.put_pooled_ratings(text, jsonb)', 'execute')::text), 'false');
delete from public.pooled_ratings;
delete from public.pooled_quota;
delete from public.pooled_daily;

-- ===========================================================================
select label, got, want from test.results where not ok order by n;
select format('pooled ratings: %s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) as result from test.results;
