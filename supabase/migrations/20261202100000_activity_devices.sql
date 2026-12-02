-- Friends' daily figures that follow corrections, and boards over calendar periods (owner, 2026-12-02).
--
-- Before: record_activity kept the highest value ever sent for each day (greatest per column), so an entry deleted or
-- corrected on the phone never lowered what friends saw. Now:
--
--   * Each phone keeps its own row per day (activity_devices): its figures, a revision and when its data for that day
--     last changed. A phone's row takes only a strictly higher revision. The same revision again with the same
--     figures (a retry whose answer was lost, a replay) is 'ok' and changes nothing; an older revision, or the same one
--     with other figures, is 'stale' and changes nothing.
--   * daily_activity stays what every reader reads (social_metric's boards, partners_view, group_view's teacher
--     figures and sections goal, class_week). Each day is the figures of the phone whose data for that day changed
--     most recently (changed_at as the phone says, never later than the server's now). It is not last write wins:
--     the order uploads arrive in means nothing, so a phone that re-uploads old figures late (offline, a retry, an
--     out-of-date second phone) cannot undo a newer correction made on another phone.
--   * Anti-cheat as before: a day's figures may rise only on the recent days social_day_ok allows, and not before
--     sharing began; they may fall (an entry deleted or corrected) up to social_correct_days() (45) back, which covers
--     the calendar month with room for time zones and a phone that was offline. A day that would rise outside that is
--     refused ('bad_day') and nothing of it is written.
--   * Older app versions still call record_activity (same arguments, same answers). Their figures go into one
--     'legacy' row per day under the old highest-value rule, and the legacy row counts only on a day no current phone
--     has uploaded: an older app can never overwrite a current phone's figures. The rows already on the server become
--     legacy rows, so nothing anyone sees changes until a current phone uploads that day.
--   * A day whose figures say nothing was recited has no daily_activity row (no row is the same as an empty one).
--   * The device id is a random string the phone makes for itself (not the account, the hardware or anything else):
--     it only tells one phone's rows from another's. At most social_device_cap() (8) phones a day; the oldest goes.
--     Turning sharing off deletes the rows with daily_activity; deleting the account deletes them by cascade.
--
-- Comparison periods (the boards). Day keys are each reciter's own local calendar days: what the phone uploads. A
-- board compares everyone over the same dates, the viewer's: friends_view_on / group_view_on take the viewer's local
-- today (used when within a day of the server's date, the server's date otherwise) and every figure on that board is
-- counted over the same dates. "This week" is Monday to Sunday (the app's week, lib/calendar), "this month" the
-- calendar month, each the one holding the viewer's today; a day after the viewer's today in that period (a friend
-- ahead of the viewer's time zone) counts, a day of the next period does not. friends_view / group_view are unchanged
-- and keep working for older apps, over the periods holding the server's date. Teachers' rolling figures (days_7,
-- days_30, minutes_7) and class_week are rolling windows by design and stay so.
--
-- Safe to run again. Needs the social migrations (profiles, share_settings, daily_activity, social_day_ok,
-- social_shares, summaries, friends_view, group_view).

-- ---------------------------------------------------------------------------
-- Each phone's figures per day

create table if not exists public.activity_devices (
  user_id uuid not null references public.profiles (id) on delete cascade,
  device text not null check (device = 'legacy' or device ~ '^[A-Za-z0-9_-]{16,64}$'),
  day date not null,
  -- Null: not known to this phone (a past day's minutes are known only on the day); the day's other rows say.
  minutes smallint check (minutes between 0 and 960),
  noor int not null default 0 check (noor between 0 and 5000),
  sections_new smallint not null default 0 check (sections_new between 0 and 60),
  read_lines smallint not null default 0 check (read_lines between 0 and 9060),
  recited boolean not null default false,
  revision bigint not null default 0 check (revision >= 0),
  changed_at timestamptz not null,
  received_at timestamptz not null default now(),
  primary key (user_id, day, device),
  check (recited or (coalesce(minutes, 0) = 0 and noor = 0 and sections_new = 0 and read_lines = 0))
);
comment on table public.activity_devices is 'Each phone''s figures per day; daily_activity holds the one that counts (put_activity).';
alter table public.activity_devices enable row level security;
revoke all on table public.activity_devices from anon, authenticated, public;
-- Nobody reads it through the API: daily_activity is the figure that counts, and the reciter can read their own there.

-- What the server held before: one legacy row per day, so nothing anyone sees changes until a current phone uploads.
insert into public.activity_devices (user_id, device, day, minutes, noor, sections_new, read_lines, recited, revision, changed_at)
select a.user_id, 'legacy', a.day, a.minutes, a.noor, a.sections_new, a.read_lines, a.recited, 0, '-infinity'
from public.daily_activity a
where not exists (select 1 from public.activity_devices d where d.user_id = a.user_id and d.day = a.day);

-- How far back a day's figures may still fall (a deletion or correction); rises stay with social_day_ok.
create or replace function public.social_correct_days()
returns int
language sql
immutable
set search_path = ''
as $$ select 45; $$;

-- Phones kept per reciter per day (a reinstall makes a new id); past it the one whose data changed longest ago goes.
create or replace function public.social_device_cap()
returns int
language sql
immutable
set search_path = ''
as $$ select 8; $$;

-- The row that counts for a day: a current phone's before the legacy row, then the most recent change.
create or replace function public.social_activity_winner(who uuid, d date)
returns public.activity_devices
language sql
stable
security definer
set search_path = ''
as $$
  select x.* from public.activity_devices x
  where x.user_id = who and x.day = d
  order by (x.device = 'legacy'), x.changed_at desc, x.received_at desc, x.device
  limit 1;
$$;

-- daily_activity for one day from the phones' rows: the winner's figures, or no row when it recited nothing.
-- A winner that does not know the day's minutes (a past day on that phone) takes the most another phone recorded.
create or replace function public.social_settle_activity(who uuid, d date)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  w public.activity_devices;
  mins int;
begin
  w := public.social_activity_winner(who, d);
  if w.user_id is null or not w.recited then
    delete from public.daily_activity a where a.user_id = who and a.day = d;
    return;
  end if;
  mins := coalesce(w.minutes,
    (select max(x.minutes) from public.activity_devices x where x.user_id = who and x.day = d and x.recited), 0);
  insert into public.daily_activity as a (user_id, day, minutes, noor, sections_new, read_lines, recited)
  values (who, d, mins, w.noor, w.sections_new, w.read_lines, true)
  on conflict (user_id, day) do update set
    minutes = excluded.minutes, noor = excluded.noor, sections_new = excluded.sections_new,
    read_lines = excluded.read_lines, recited = true
  where (a.minutes, a.noor, a.sections_new, a.read_lines, a.recited)
    is distinct from (excluded.minutes, excluded.noor, excluded.sections_new, excluded.read_lines, true);
end;
$$;

-- One phone's figures for some days: [{day, revision, changed_at (ms since 1970), minutes (null keeps), noor,
-- sections_new, read_lines, recited}], at most 40. Answers {status: 'ok', days: {day: word}} with each day 'ok'
-- (kept, or the same revision again), 'stale' (an older revision of this phone), 'bad_day' (a rise outside the
-- recent days, or a day outside the window) or 'bad' (malformed); or {status: 'sharing_off' | 'bad'} for the call.
create or replace function public.put_activity(p_device text, p_days jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  since date;
  e jsonb;
  out jsonb := '{}'::jsonb;
  d date;
  rev bigint;
  changed timestamptz;
  mins int;
  n int;
  sec int;
  rl int;
  rec boolean;
  mine public.activity_devices;
  had boolean;
  prior public.daily_activity;
  settled public.daily_activity;
  status text;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  select s.since into since from public.share_settings s where s.user_id = me;
  if since is null then return jsonb_build_object('status', 'sharing_off'); end if;
  if p_device is null or p_device !~ '^[A-Za-z0-9_-]{16,64}$' or p_days is null or jsonb_typeof(p_days) <> 'array'
     or jsonb_array_length(p_days) > 40 then
    return jsonb_build_object('status', 'bad');
  end if;
  -- One upload per reciter at a time: two phones uploading together settle one after the other.
  perform pg_advisory_xact_lock(hashtextextended('activity:' || me::text, 0));
  for e in select * from jsonb_array_elements(p_days) loop
    d := null;
    status := null;
    begin
      d := (e ->> 'day')::date;
      rev := (e ->> 'revision')::bigint;
      changed := least(coalesce(to_timestamp((e ->> 'changed_at')::double precision / 1000), now()), now());
      mins := (e ->> 'minutes')::int;
      n := (e ->> 'noor')::int;
      sec := (e ->> 'sections_new')::int;
      rl := (e ->> 'read_lines')::int;
      rec := (e ->> 'recited')::boolean;
    exception when others then
      status := 'bad';
    end;
    if status is null and (d is null or rev is null or rev < 0 or rec is null or jsonb_typeof(e) <> 'object'
       or coalesce(mins, 0) not between 0 and 960 or coalesce(n, -1) not between 0 and 5000
       or coalesce(sec, -1) not between 0 and 60 or coalesce(rl, -1) not between 0 and 9060
       or (not rec and (coalesce(mins, 0) > 0 or n > 0 or sec > 0 or rl > 0))) then
      status := 'bad';
    end if;
    if status is null and (d > current_date + 1 or d < current_date - public.social_correct_days()) then
      status := 'bad_day';
    end if;
    if status is null then
      select * into mine from public.activity_devices x where x.user_id = me and x.day = d and x.device = p_device;
      had := found;
      if not rec then mins := 0; elsif mins is null and had then mins := mine.minutes; end if;
      if had and rev < mine.revision then
        status := 'stale';
      elsif had and rev = mine.revision then
        -- The same upload again: idempotent when it says the same, refused when it does not.
        status := case when (mine.minutes, mine.noor, mine.sections_new, mine.read_lines, mine.recited)
                            is not distinct from (mins, n, sec, rl, rec) then 'ok' else 'stale' end;
      elsif not had and not rec and not exists (select 1 from public.activity_devices x where x.user_id = me and x.day = d) then
        -- Nothing on the server for the day, and nothing now: nothing to correct.
        status := 'ok';
      end if;
      -- Nothing recited on a day another row holds (the legacy row, another phone's): written like any change, so a
      -- deletion made here after theirs counts (a fall, always allowed in the window).
    end if;
    if status is null then
      begin
        select * into prior from public.daily_activity a where a.user_id = me and a.day = d;
        insert into public.activity_devices as x (user_id, device, day, minutes, noor, sections_new, read_lines, recited,
          revision, changed_at, received_at)
        values (me, p_device, d, mins, n, sec, rl, rec, rev, changed, now())
        on conflict (user_id, day, device) do update set
          minutes = excluded.minutes, noor = excluded.noor, sections_new = excluded.sections_new,
          read_lines = excluded.read_lines, recited = excluded.recited, revision = excluded.revision,
          -- A phone's own changes only move forward in time.
          changed_at = greatest(x.changed_at, excluded.changed_at), received_at = now();
        if not had then
          delete from public.activity_devices x
          where x.user_id = me and x.day = d and x.device <> 'legacy' and x.device <> p_device and x.device in (
            -- The phone just written always stays: the others keep their most recent changes, up to the cap with it.
            select y.device from public.activity_devices y
            where y.user_id = me and y.day = d and y.device <> 'legacy' and y.device <> p_device
            order by y.changed_at desc, y.received_at desc, y.device
            offset public.social_device_cap() - 1);
        end if;
        perform public.social_settle_activity(me, d);
        -- Outside the recent days (or before sharing began) a day may only fall: a rise there is refused whole.
        if not public.social_day_ok(d) or d < since - 1 then
          select * into settled from public.daily_activity a where a.user_id = me and a.day = d;
          if settled.user_id is not null and (prior.user_id is null or settled.noor > prior.noor
              or settled.sections_new > prior.sections_new or settled.read_lines > prior.read_lines
              or settled.minutes > prior.minutes) then
            raise exception 'A rise on an old day' using errcode = 'HDA01';
          end if;
        end if;
        status := 'ok';
      exception
        when sqlstate 'HDA01' then status := 'bad_day';
        when check_violation or not_null_violation or numeric_value_out_of_range then status := 'bad';
      end;
    end if;
    if d is not null then out := out || jsonb_build_object(to_char(d, 'YYYY-MM-DD'), status); end if;
  end loop;
  return jsonb_build_object('status', 'ok', 'days', out);
end;
$$;

-- Older apps: same arguments and answers as before. Their figures are the 'legacy' row of the day, kept under the old
-- rule (values only grow, a null minutes keeps), and count only on a day no current phone has uploaded.
create or replace function public.record_activity(
  p_day date,
  p_minutes int,
  p_noor int,
  p_sections_new int,
  p_read_lines int,
  p_recited boolean
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  since date;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  select s.since into since from public.share_settings s where s.user_id = me;
  if since is null then return 'sharing_off'; end if;
  -- Not before sharing began (a day's slack for time zones), and only recent days.
  if not public.social_day_ok(p_day) or p_day < since - 1 then return 'bad_day'; end if;
  if coalesce(p_minutes, 0) not between 0 and 960 or coalesce(p_noor, -1) not between 0 and 5000
     or coalesce(p_sections_new, -1) not between 0 and 60 or coalesce(p_read_lines, -1) not between 0 and 9060
     or p_recited is null
     or (not p_recited and (coalesce(p_minutes, 0) > 0 or p_noor > 0 or p_sections_new > 0 or p_read_lines > 0)) then
    return 'bad';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('activity:' || me::text, 0));
  insert into public.activity_devices as x (user_id, device, day, minutes, noor, sections_new, read_lines, recited, revision, changed_at)
  values (me, 'legacy', p_day, coalesce(p_minutes, 0), p_noor, p_sections_new, p_read_lines, p_recited, 1, now())
  on conflict (user_id, day, device) do update set
    minutes = greatest(coalesce(x.minutes, 0), coalesce(excluded.minutes, x.minutes, 0)),
    noor = greatest(x.noor, excluded.noor),
    sections_new = greatest(x.sections_new, excluded.sections_new),
    read_lines = greatest(x.read_lines, excluded.read_lines),
    recited = x.recited or excluded.recited,
    revision = x.revision + 1,
    received_at = now();
  perform public.social_settle_activity(me, p_day);
  return 'ok';
end;
$$;

-- Turning sharing off (stop_sharing deletes share_settings and daily_activity): the phones' rows go too.
create or replace function public.social_forget_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.activity_devices x where x.user_id = old.user_id;
  return old;
end;
$$;

drop trigger if exists share_settings_forget_activity on public.share_settings;
create trigger share_settings_forget_activity after delete on public.share_settings
  for each row execute function public.social_forget_activity();

-- ---------------------------------------------------------------------------
-- Boards over calendar periods, the viewer's

-- The viewer's local today for this request (friends_view_on / group_view_on), or the server's date.
create or replace function public.social_today()
returns date
language sql
stable
set search_path = ''
as $$
  select case when v ~ '^\d{4}-\d{2}-\d{2}$'
    then case when v::date between current_date - 1 and current_date + 1 then v::date else current_date end
    else current_date end
  from (select coalesce(current_setting('hudhud.viewer_today', true), '') as v) s;
$$;

-- The first day of a board's period holding `today`: Monday of its week (ISO), the 1st of its month; null for streak.
create or replace function public.social_period_start(board text, today date)
returns date
language sql
immutable
set search_path = ''
as $$
  select case board
    when 'sections_month' then date_trunc('month', today::timestamp)::date
    when 'noor_week' then date_trunc('week', today::timestamp)::date
    when 'days_week' then date_trunc('week', today::timestamp)::date
  end;
$$;

-- The day after a board's period holding `today` (the end, exclusive).
create or replace function public.social_period_end(board text, today date)
returns date
language sql
immutable
set search_path = ''
as $$
  select case board
    when 'sections_month' then (date_trunc('month', today::timestamp) + interval '1 month')::date
    when 'noor_week' then date_trunc('week', today::timestamp)::date + 7
    when 'days_week' then date_trunc('week', today::timestamp)::date + 7
  end;
$$;

-- A leaderboard figure over the viewer's period, or null when the owner hides what it is made of: a person who keeps
-- something private is left off that board, never shown as zero. Bits as in 20261116140000_private_progress.sql.
create or replace function public.social_metric(who uuid, board text, mask int)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select case board
    when 'streak' then case when mask & 2 <> 0 then (select s.streak from public.summaries s where s.user_id = who) end
    when 'noor_week' then case when mask & 64 <> 0 then (select coalesce(sum(a.noor), 0)::int from public.daily_activity a
                            where a.user_id = who and a.day >= p.since and a.day < p.until) end
    when 'sections_month' then case when mask & 32 <> 0 then (select coalesce(sum(a.sections_new), 0)::int from public.daily_activity a
                                 where a.user_id = who and a.day >= p.since and a.day < p.until) end
    when 'days_week' then case when mask & 2 <> 0 then (select count(*)::int from public.daily_activity a
                            where a.user_id = who and a.recited and a.day >= p.since and a.day < p.until) end
  end
  from (select public.social_period_start(board, t.today) as since, public.social_period_end(board, t.today) as until
        from (select public.social_today() as today) t) p
  where public.social_shares(who);
$$;

-- friends_view over the viewer's own week and month. `p_today` is the phone's local date.
create or replace function public.friends_view_on(p_board text default 'noor_week', p_today date default null)
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  r jsonb;
begin
  perform set_config('hudhud.viewer_today', coalesce(to_char(p_today, 'YYYY-MM-DD'), ''), true);
  r := public.friends_view(p_board);
  perform set_config('hudhud.viewer_today', '', true);
  return r;
end;
$$;

-- group_view over the viewer's own week and month. `p_today` is the phone's local date.
create or replace function public.group_view_on(p_group uuid, p_today date default null)
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  r jsonb;
begin
  perform set_config('hudhud.viewer_today', coalesce(to_char(p_today, 'YYYY-MM-DD'), ''), true);
  r := public.group_view(p_group);
  perform set_config('hudhud.viewer_today', '', true);
  return r;
end;
$$;

do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('social_correct_days', 'social_device_cap', 'social_activity_winner', 'social_settle_activity',
        'put_activity', 'record_activity', 'social_forget_activity', 'social_today', 'social_period_start',
        'social_period_end', 'social_metric', 'friends_view_on', 'group_view_on')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname in ('put_activity', 'record_activity', 'friends_view_on', 'group_view_on') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end;
$$;
