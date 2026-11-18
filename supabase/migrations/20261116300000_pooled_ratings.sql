-- Pooled ratings: opt-in, anonymous, so every new reciter can start from better
-- defaults than one person's history gives (how hard each passage is, and how
-- long a line takes). Collected, not used yet: the app's USE_POOLED_PRIORS is
-- false until there is enough data (src/lib/pooled.ts says what is enough).
--
-- Anonymous by construction, not by promise:
--   * Sent signed out, always. The app calls these functions with the
--     publishable key and no session, so the request carries no account; the
--     write function may be run by `anon` only, so a signed-in token is refused
--     outright (42501) rather than trusted to be ignored.
--   * Each phone makes a random 128-bit install key (never the account id, the
--     backup's install id or anything about the device), and makes a new one
--     each year. Only its SHA-256 is kept, as `contributor`: enough to count
--     distinct phones for k-anonymity, to rate-limit, and for "Delete what I
--     sent" (the phone sends its keys again), and nothing else. No profile,
--     table or function joins it to anything.
--   * A record is a passage number, a kind, a bucketed gap, a bucketed
--     strength, the rating, a bucketed pace (one record per timed recitation)
--     and the app version. The client sends no time at all: the server stamps
--     the Monday of the week the batch arrived.
--   * The raw rows are read by no API role (RLS on, no policy, no grant). What
--     anyone may read is `pooled_priors()`: counts per cell, and only cells at
--     least `pooled_k()` (20) distinct phones contributed to.
--
-- Rate limits: a batch is at most 1000 records; a phone at most 3 batches and
-- 1500 records a day; all phones together at most 200,000 records a day.
-- Raw rows are kept 730 days, then deleted by the weekly refresh.
--
-- The aggregate is a materialized view, refreshed weekly by pg_cron where it
-- exists. Without pg_cron (a plain Postgres) nothing is scheduled; run
--   select public.pooled_refresh();
-- by hand. A materialized view cannot have row-level security: it is protected
-- by having no grant to any API role.
--
-- Safe to run again. Needs nothing from the other migrations.

-- ---------------------------------------------------------------------------
-- The raw records.

create table if not exists public.pooled_ratings (
  id bigint generated always as identity primary key,
  contributor text not null check (contributor ~ '^[0-9a-f]{64}$'),
  week date not null,
  passage smallint not null check (passage between 1 and 556),
  kind text not null check (kind in ('new', 'review', 'relearn')),
  gap smallint check (gap between 0 and 5),
  strength smallint check (strength between 0 and 4),
  rating text not null check (rating in ('solid', 'shaky', 'forgot')),
  pace smallint check (pace between 0 and 18),
  version text not null check (version ~ '^[0-9]{1,3}(\.[0-9]{1,3}){0,3}$'),
  -- New lines have no "before": no gap and no strength.
  check (kind <> 'new' or (gap is null and strength is null))
);
create index if not exists pooled_ratings_contributor on public.pooled_ratings (contributor);
create index if not exists pooled_ratings_week on public.pooled_ratings (week);
comment on table public.pooled_ratings is 'Anonymous, opt-in ratings. Written only by put_pooled_ratings(); read by no API role.';

alter table public.pooled_ratings enable row level security;
revoke all on table public.pooled_ratings from public, anon, authenticated;

-- Per phone per day, for the rate limit. Pruned after two days.
create table if not exists public.pooled_quota (
  contributor text not null,
  day date not null,
  calls int not null default 0,
  records int not null default 0,
  primary key (contributor, day)
);
alter table public.pooled_quota enable row level security;
revoke all on table public.pooled_quota from public, anon, authenticated;

-- All phones together per day.
create table if not exists public.pooled_daily (
  day date primary key,
  records int not null default 0
);
alter table public.pooled_daily enable row level security;
revoke all on table public.pooled_daily from public, anon, authenticated;

-- When the aggregate was last refreshed (one row).
create table if not exists public.pooled_meta (
  one boolean primary key default true check (one),
  refreshed_at timestamptz
);
alter table public.pooled_meta enable row level security;
revoke all on table public.pooled_meta from public, anon, authenticated;
insert into public.pooled_meta (one, refreshed_at) values (true, null) on conflict (one) do nothing;

-- The limits, as functions so the tests and the app's copy read one number.
create or replace function public.pooled_k() returns int language sql immutable set search_path = '' as $$ select 20 $$;
create or replace function public.pooled_batch_max() returns int language sql immutable set search_path = '' as $$ select 1000 $$;
create or replace function public.pooled_calls_per_day() returns int language sql immutable set search_path = '' as $$ select 3 $$;
create or replace function public.pooled_records_per_day() returns int language sql immutable set search_path = '' as $$ select 1500 $$;
create or replace function public.pooled_global_per_day() returns int language sql immutable set search_path = '' as $$ select 200000 $$;
create or replace function public.pooled_keep_days() returns int language sql immutable set search_path = '' as $$ select 730 $$;
revoke execute on function public.pooled_k(), public.pooled_batch_max(), public.pooled_calls_per_day(),
  public.pooled_records_per_day(), public.pooled_global_per_day(), public.pooled_keep_days() from public, anon, authenticated;

-- The contributor an install key stands for. Keys are 32 lowercase hex characters (128 random bits).
create or replace function public.pooled_contributor(p_install text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_install ~ '^[0-9a-f]{32}$' then encode(sha256(convert_to(p_install, 'UTF8')), 'hex') end
$$;
revoke execute on function public.pooled_contributor(text) from public, anon, authenticated;

-- One record, exactly in shape (src/lib/pooled.ts `PooledRecord`): every field
-- present, of its JSON type and range, and nothing else in it.
create or replace function public.pooled_record_ok(r jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  k text;
  kind text;
  small text := '^[0-9]{1,3}$';
begin
  if r is null or jsonb_typeof(r) <> 'object' then return false; end if;
  for k in select jsonb_object_keys(r) loop
    if k not in ('passage', 'kind', 'gap', 'strength', 'rating', 'pace', 'version') then return false; end if;
  end loop;
  if (select count(*) from jsonb_object_keys(r)) <> 7 then return false; end if;
  if jsonb_typeof(r -> 'passage') <> 'number' or (r ->> 'passage') !~ small or (r ->> 'passage')::int not between 1 and 556 then return false; end if;
  if jsonb_typeof(r -> 'kind') <> 'string' or jsonb_typeof(r -> 'rating') <> 'string' or jsonb_typeof(r -> 'version') <> 'string' then return false; end if;
  kind := r ->> 'kind';
  if kind not in ('new', 'review', 'relearn') then return false; end if;
  if (r ->> 'rating') not in ('solid', 'shaky', 'forgot') then return false; end if;
  if (r ->> 'version') !~ '^[0-9]{1,3}(\.[0-9]{1,3}){0,3}$' then return false; end if;
  if kind = 'new' then
    if jsonb_typeof(r -> 'gap') <> 'null' or jsonb_typeof(r -> 'strength') <> 'null' then return false; end if;
  else
    if jsonb_typeof(r -> 'gap') <> 'number' or (r ->> 'gap') !~ '^[0-5]$' then return false; end if;
    if jsonb_typeof(r -> 'strength') <> 'number' or (r ->> 'strength') !~ '^[0-4]$' then return false; end if;
  end if;
  if jsonb_typeof(r -> 'pace') = 'null' then return true; end if;
  return jsonb_typeof(r -> 'pace') = 'number' and (r ->> 'pace') ~ '^([0-9]|1[0-8])$';
end;
$$;
revoke execute on function public.pooled_record_ok(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Writing: one batch from one phone.
--
-- Answers 'ok', 'bad' (a key or record not in the shape above: nothing is
-- kept), 'limit' (this phone's day is used up: nothing is kept; try tomorrow),
-- 'busy' (all phones' day is used up), or 'empty'.

create or replace function public.put_pooled_ratings(p_install text, p_records jsonb)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  who text := public.pooled_contributor(p_install);
  n int;
  bad int;
  used public.pooled_quota;
  total int;
begin
  if who is null then return 'bad'; end if;
  if p_records is null or jsonb_typeof(p_records) <> 'array' then return 'bad'; end if;
  n := jsonb_array_length(p_records);
  if n = 0 then return 'empty'; end if;
  if n > public.pooled_batch_max() then return 'bad'; end if;

  -- Every record whole and in shape, with no other field, or nothing is kept.
  select count(*) into bad from jsonb_array_elements(p_records) r where not public.pooled_record_ok(r);
  if bad > 0 then return 'bad'; end if;

  -- This phone's day: taken under the row's lock, so two batches at once cannot both slip under it.
  insert into public.pooled_quota (contributor, day) values (who, current_date) on conflict do nothing;
  select * into used from public.pooled_quota where contributor = who and day = current_date for update;
  if used.calls >= public.pooled_calls_per_day() or used.records + n > public.pooled_records_per_day() then
    return 'limit';
  end if;
  insert into public.pooled_daily (day) values (current_date) on conflict do nothing;
  select records into total from public.pooled_daily where day = current_date for update;
  if total + n > public.pooled_global_per_day() then return 'busy'; end if;

  insert into public.pooled_ratings (contributor, week, passage, kind, gap, strength, rating, pace, version)
  select who, date_trunc('week', current_date)::date,
         (r ->> 'passage')::smallint, r ->> 'kind', (r ->> 'gap')::smallint, (r ->> 'strength')::smallint,
         r ->> 'rating', (r ->> 'pace')::smallint, r ->> 'version'
  from jsonb_array_elements(p_records) r;
  update public.pooled_quota set calls = calls + 1, records = records + n where contributor = who and day = current_date;
  update public.pooled_daily set records = records + n where day = current_date;
  return 'ok';
end;
$$;
revoke execute on function public.put_pooled_ratings(text, jsonb) from public, anon, authenticated;
-- Signed out only: a request with an account's token cannot write here.
grant execute on function public.put_pooled_ratings(text, jsonb) to anon;

-- "Delete what I sent": every row from the install keys the phone still holds
-- (this year's and last year's). Knowing a key is the only proof there is;
-- 128 random bits cannot be guessed. Answers how many rows went, or -1 when a
-- key is not in shape (nothing is deleted then).
create or replace function public.delete_pooled_ratings(p_installs text[])
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  whos text[];
  gone int;
begin
  if p_installs is null or cardinality(p_installs) = 0 or cardinality(p_installs) > 4 then return -1; end if;
  select array_agg(public.pooled_contributor(k)) into whos from unnest(p_installs) k;
  if array_position(whos, null) is not null then return -1; end if;
  delete from public.pooled_ratings where contributor = any (whos);
  get diagnostics gone = row_count;
  delete from public.pooled_quota where contributor = any (whos);
  return gone;
end;
$$;
revoke execute on function public.delete_pooled_ratings(text[]) from public, anon, authenticated;
grant execute on function public.delete_pooled_ratings(text[]) to anon;

-- ---------------------------------------------------------------------------
-- The aggregate: counts per passage x kind x gap x strength, with how many
-- distinct phones made each cell; and the pace histogram per kind. Over every
-- week kept. Read by no API role directly.

create materialized view if not exists public.pooled_cells as
  select passage, kind, gap, strength,
         count(*) filter (where rating = 'solid')::int as solid,
         count(*) filter (where rating = 'shaky')::int as shaky,
         count(*) filter (where rating = 'forgot')::int as forgot,
         count(distinct contributor)::int as installs
  from public.pooled_ratings
  group by passage, kind, gap, strength;
revoke all on public.pooled_cells from public, anon, authenticated;

create materialized view if not exists public.pooled_pace as
  select kind, pace, count(*)::int as n, count(distinct contributor)::int as installs
  from public.pooled_ratings
  where pace is not null
  group by kind, pace;
revoke all on public.pooled_pace from public, anon, authenticated;

-- Prunes what is past keeping, then refreshes both views. Run weekly by pg_cron, or by hand.
create or replace function public.pooled_refresh()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  delete from public.pooled_ratings where week < current_date - public.pooled_keep_days();
  delete from public.pooled_quota where day < current_date - 2;
  delete from public.pooled_daily where day < current_date - 30;
  refresh materialized view public.pooled_cells;
  refresh materialized view public.pooled_pace;
  update public.pooled_meta set refreshed_at = now() where one;
end;
$$;
revoke execute on function public.pooled_refresh() from public, anon, authenticated;
grant execute on function public.pooled_refresh() to service_role;

-- What anyone may read: only cells at least pooled_k() phones contributed to.
-- Cells are arrays to keep the answer small:
--   cells: [passage, kind, gap, strength, solid, shaky, forgot]
--   pace:  [kind, pace bucket, recitations]
create or replace function public.pooled_priors()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'v', 1,
    'k', public.pooled_k(),
    'asOf', (select refreshed_at from public.pooled_meta where one),
    'cells', coalesce((
      select jsonb_agg(jsonb_build_array(c.passage, c.kind, c.gap, c.strength, c.solid, c.shaky, c.forgot)
                       order by c.passage, c.kind, c.gap, c.strength)
      from public.pooled_cells c where c.installs >= public.pooled_k()), '[]'::jsonb),
    'pace', coalesce((
      select jsonb_agg(jsonb_build_array(p.kind, p.pace, p.n) order by p.kind, p.pace)
      from public.pooled_pace p where p.installs >= public.pooled_k()), '[]'::jsonb)
  )
$$;
revoke execute on function public.pooled_priors() from public, anon, authenticated;
grant execute on function public.pooled_priors() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- The weekly refresh, where pg_cron exists (a hosted project has it).

do $$
begin
  begin
    create extension if not exists pg_cron with schema pg_catalog;
  exception when others then
    raise notice 'pg_cron not enabled here (%): run select public.pooled_refresh(); by hand', sqlerrm;
  end;
  if exists (select 1 from pg_catalog.pg_proc f join pg_catalog.pg_namespace n on n.oid = f.pronamespace
             where n.nspname = 'cron' and f.proname = 'schedule') then
    -- Scheduling a name again replaces the job. Mondays 03:17 UTC.
    execute $q$select cron.schedule('pooled-refresh', '17 3 * * 1', 'select public.pooled_refresh()')$q$;
  end if;
exception when others then
  raise notice 'pooled refresh not scheduled: %', sqlerrm;
end;
$$;
