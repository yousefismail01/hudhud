-- Hudhud social: sharing, friends, groups, classes (teacher mode), leaderboards, reports.
--
-- Run once, as a whole, in the Supabase SQL editor, after 20261116000000_profiles.sql.
-- Safe to run again: tables are "if not exists", functions "or replace", and
-- policies are dropped before they are made.
--
-- The rules, in short (CLAUDE.md "Social" has the long form):
--   * Nothing about progress is here unless its owner turned sharing on
--     (share_settings has their row). Turning it off deletes their summary,
--     teacher detail and daily activity. Friendships and memberships stay, empty.
--   * What is uploaded is a summary (summaries), never the log: per-juz kept
--     sections, a 2-bit state per passage, totals, streak, noor, today's status,
--     khatm, goal. Days only, no finer timestamps are ever shown.
--   * Teachers see more, for their own students only: a coarse strength per
--     passage (teacher_detail), days recited, assignments done.
--   * Other people's data is read only through the security-definer functions
--     below (friends_view, group_view, ...), which apply each reciter's
--     per-audience visibility bits. Tables themselves give each person only
--     their own rows, so a hidden field cannot be read around the functions.
--   * Every function a client may call answers about the caller (auth.uid())
--     only: no function takes two user ids and says how they are related.
--   * Client-reported numbers can be faked by a modified client. The bounds
--     here stop impossible values, back-dating and rewriting old days, not a
--     determined liar. Leaderboards are only among friends, a group or a class.

-- ---------------------------------------------------------------------------
-- Constants

-- Sections (passages, ruku') that begin in each juz: what juzCounts() counts.
-- Mirrored by src/lib/social/summary.ts (JUZ_SECTIONS); a test compares them.
create or replace function public.juz_sections()
returns smallint[]
language sql
immutable
set search_path = ''
as $$
  select array[17,17,17,14,17,14,18,18,18,17,16,16,18,22,22,16,17,17,19,16,18,18,16,20,19,19,19,20,22,39]::smallint[];
$$;

-- Visibility bits (src/lib/social/types.ts SHOW): 1 progress map, 2 streak,
-- 4 today's status, 8 minutes, 16 khatm. Noor, level, sections kept, juz
-- complete, goal and last active day are always shown to an audience.

-- Codes: no 0/O, 1/I/L, so they can be read aloud. 31 letters.
create or replace function public.code_alphabet()
returns text
language sql
immutable
set search_path = ''
as $$ select 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'::text; $$;

-- A random code from gen_random_uuid's 122 random bits (pg_strong_random).
create or replace function public.social_new_code(len int)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet text := public.code_alphabet();
  bytes bytea := uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid());
  out text := '';
begin
  for i in 0..len - 1 loop
    out := out || substr(alphabet, (get_byte(bytes, i) % 31) + 1, 1);
  end loop;
  return out;
end;
$$;

-- What a person typed, as a code: upper case, spaces and dashes gone.
create or replace function public.social_clean_code(input text)
returns text
language sql
immutable
set search_path = ''
as $$ select upper(regexp_replace(coalesce(input, ''), '[\s-]+', '', 'g')); $$;

-- Short text shown to others: control characters out, trimmed, at most max characters.
create or replace function public.social_clean_text(input text, max int)
returns text
language sql
immutable
set search_path = ''
as $$ select nullif(left(btrim(regexp_replace(coalesce(input, ''), '[[:cntrl:]]+', ' ', 'g')), max), ''); $$;

-- ---------------------------------------------------------------------------
-- Rate limits

create table if not exists public.rate_events (
  user_id uuid not null references public.profiles (id) on delete cascade,
  action text not null,
  at timestamptz not null default now()
);
create index if not exists rate_events_lookup on public.rate_events (user_id, action, at);
alter table public.rate_events enable row level security;
revoke all on table public.rate_events from anon, authenticated, public;

-- How many times the caller did `action` within `win`.
create or replace function public.social_hits(who uuid, act text, win interval)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from public.rate_events r
  where r.user_id = who and r.action = act and r.at > now() - win;
$$;

create or replace function public.social_hit(who uuid, act text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.rate_events r where r.user_id = who and r.action = act and r.at < now() - interval '2 days';
  insert into public.rate_events (user_id, action) values (who, act);
$$;

-- ---------------------------------------------------------------------------
-- Sharing (the one opt-in) and visibility

create table if not exists public.share_settings (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  friends_show smallint not null default 31 check (friends_show between 0 and 31),
  groups_show smallint not null default 23 check (groups_show between 0 and 31),
  classes_show smallint not null default 3 check (classes_show between 0 and 31),
  since date not null default current_date
);
comment on table public.share_settings is 'A row means the reciter shares a summary. Bits: 1 map, 2 streak, 4 today, 8 minutes, 16 khatm.';
alter table public.share_settings enable row level security;
revoke all on table public.share_settings from anon, authenticated, public;
grant select on table public.share_settings to authenticated;
drop policy if exists "Own sharing settings" on public.share_settings;
create policy "Own sharing settings" on public.share_settings for select to authenticated
  using (user_id = (select auth.uid()));

create table if not exists public.summaries (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  day date not null,
  juz_kept smallint[] not null check (array_length(juz_kept, 1) = 30),
  passages bytea check (passages is null or length(passages) = 139),
  sections_kept smallint not null check (sections_kept between 0 and 556),
  juz_complete smallint not null check (juz_complete between 0 and 30),
  streak int not null check (streak between 0 and 20000),
  best_streak int not null check (best_streak between 0 and 20000 and best_streak >= streak),
  noor int not null check (noor between 0 and 100000000),
  today text not null check (today in ('done', 'started', 'none', 'rest')),
  today_minutes smallint not null check (today_minutes between 0 and 960),
  khatm_position smallint check (khatm_position between 1 and 6236),
  khatm_count smallint not null check (khatm_count between 0 and 10000),
  last_active date,
  goal text not null check (goal in ('all', 'parts', 'keep', 'read')),
  goal_juz smallint[] not null default '{}' check (array_length(goal_juz, 1) is null or array_length(goal_juz, 1) <= 30),
  updated_at timestamptz not null default now()
);
comment on table public.summaries is 'The shared summary of a reciter: never the log. Read by others only through the view functions.';
alter table public.summaries enable row level security;
revoke all on table public.summaries from anon, authenticated, public;
grant select on table public.summaries to authenticated;
drop policy if exists "Own summary" on public.summaries;
create policy "Own summary" on public.summaries for select to authenticated
  using (user_id = (select auth.uid()));

-- Teacher-only: a coarse strength per passage (2 bits: 0 not kept, 1 slipping,
-- 2 shaky, 3 solid). Kept only while the reciter is a student in some class.
create table if not exists public.teacher_detail (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  strength bytea not null check (length(strength) = 139),
  updated_at timestamptz not null default now()
);
alter table public.teacher_detail enable row level security;
revoke all on table public.teacher_detail from anon, authenticated, public;
grant select on table public.teacher_detail to authenticated;
drop policy if exists "Own teacher detail" on public.teacher_detail;
create policy "Own teacher detail" on public.teacher_detail for select to authenticated
  using (user_id = (select auth.uid()));

-- One row per reciter per local day, written by record_activity only.
create table if not exists public.daily_activity (
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  minutes smallint not null default 0 check (minutes between 0 and 960),
  noor int not null default 0 check (noor between 0 and 5000),
  sections_new smallint not null default 0 check (sections_new between 0 and 60),
  read_lines smallint not null default 0 check (read_lines between 0 and 9060),
  recited boolean not null default false,
  primary key (user_id, day),
  check (recited or (minutes = 0 and noor = 0 and sections_new = 0 and read_lines = 0))
);
alter table public.daily_activity enable row level security;
revoke all on table public.daily_activity from anon, authenticated, public;
grant select on table public.daily_activity to authenticated;
drop policy if exists "Own activity" on public.daily_activity;
create policy "Own activity" on public.daily_activity for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.social_shares(who uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from public.share_settings s where s.user_id = who); $$;

-- Turn sharing on (or change what each audience sees). Bits as above; null keeps.
create or replace function public.set_sharing(friends_show int default null, groups_show int default null, classes_show int default null)
returns public.share_settings
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  row public.share_settings;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if coalesce(friends_show, 0) not between 0 and 31 or coalesce(groups_show, 0) not between 0 and 31
     or coalesce(classes_show, 0) not between 0 and 31 then
    raise exception 'Bad visibility' using errcode = '22023';
  end if;
  insert into public.share_settings as s (user_id, friends_show, groups_show, classes_show)
  values (me, coalesce(friends_show, 31), coalesce(groups_show, 23), coalesce(classes_show, 3))
  on conflict (user_id) do update set
    friends_show = coalesce(set_sharing.friends_show, s.friends_show),
    groups_show = coalesce(set_sharing.groups_show, s.groups_show),
    classes_show = coalesce(set_sharing.classes_show, s.classes_show)
  returning * into row;
  return row;
end;
$$;

-- Turn sharing off: everything uploaded about progress is deleted now.
create or replace function public.stop_sharing()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  delete from public.summaries where user_id = me;
  delete from public.teacher_detail where user_id = me;
  delete from public.daily_activity where user_id = me;
  delete from public.share_settings where user_id = me;
end;
$$;

-- Passages whose 2-bit state is kept (2) or settled (3).
create or replace function public.social_kept_in(map bytea)
returns int
language plpgsql
immutable
set search_path = ''
as $$
declare
  n int := 0;
begin
  for p in 0..555 loop
    if ((get_byte(map, p >> 2) >> ((p & 3) * 2)) & 3) >= 2 then n := n + 1; end if;
  end loop;
  return n;
end;
$$;

create or replace function public.social_day_ok(d date)
returns boolean
language sql
stable
set search_path = ''
as $$ select d is not null and d between current_date - 2 and current_date + 1; $$;

-- Upload the caller's summary (sharing must be on). `strength` is the teacher
-- detail, kept only while the caller is a student in a class. Hex strings for bytes.
create or replace function public.put_summary(
  p_day date,
  p_juz_kept smallint[],
  p_passages text,
  p_streak int,
  p_best_streak int,
  p_noor int,
  p_today text,
  p_today_minutes int,
  p_khatm_position int,
  p_khatm_count int,
  p_last_active date,
  p_goal text,
  p_goal_juz smallint[],
  p_strength text default null
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  totals smallint[] := public.juz_sections();
  map bytea;
  kept int := 0;
  complete int := 0;
  student boolean;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if not public.social_shares(me) then return 'sharing_off'; end if;
  if not public.social_day_ok(p_day) then return 'bad_day'; end if;
  if p_last_active is not null and p_last_active > p_day then return 'bad_day'; end if;
  if p_juz_kept is null or array_length(p_juz_kept, 1) <> 30 or array_lower(p_juz_kept, 1) <> 1 then return 'bad'; end if;
  for j in 1..30 loop
    if p_juz_kept[j] is null or p_juz_kept[j] < 0 or p_juz_kept[j] > totals[j] then return 'bad'; end if;
    kept := kept + p_juz_kept[j];
    if p_juz_kept[j] = totals[j] then complete := complete + 1; end if;
  end loop;
  if p_passages is not null then
    if length(p_passages) <> 278 or p_passages ~ '[^0-9a-f]' then return 'bad'; end if;
    map := decode(p_passages, 'hex');
    -- The map and the counts must agree (556 passages x 2 bits fill the 139 bytes exactly).
    if public.social_kept_in(map) <> kept then return 'bad'; end if;
  end if;
  if p_goal_juz is not null and exists (select 1 from unnest(p_goal_juz) j where j is null or j not between 1 and 30) then return 'bad'; end if;
  if p_strength is not null and (length(p_strength) <> 278 or p_strength ~ '[^0-9a-f]') then return 'bad'; end if;
  begin
    insert into public.summaries as s (user_id, day, juz_kept, passages, sections_kept, juz_complete, streak, best_streak, noor,
      today, today_minutes, khatm_position, khatm_count, last_active, goal, goal_juz, updated_at)
    values (me, p_day, p_juz_kept, map, kept, complete, p_streak, p_best_streak, p_noor, p_today, p_today_minutes,
      p_khatm_position, p_khatm_count, p_last_active, p_goal, coalesce(p_goal_juz, '{}'), now())
    on conflict (user_id) do update set
      day = excluded.day, juz_kept = excluded.juz_kept, passages = excluded.passages, sections_kept = excluded.sections_kept,
      juz_complete = excluded.juz_complete, streak = excluded.streak, best_streak = excluded.best_streak, noor = excluded.noor,
      today = excluded.today, today_minutes = excluded.today_minutes, khatm_position = excluded.khatm_position,
      khatm_count = excluded.khatm_count, last_active = excluded.last_active, goal = excluded.goal,
      goal_juz = excluded.goal_juz, updated_at = now()
    -- A summary for an older day never replaces a newer one.
    where s.day <= excluded.day;
  exception when check_violation or not_null_violation or numeric_value_out_of_range then
    return 'bad';
  end;
  student := exists (
    select 1 from public.group_members m join public.groups g on g.id = m.group_id
    where m.user_id = me and m.role = 'member' and g.kind = 'class');
  if student and p_strength is not null then
    insert into public.teacher_detail (user_id, strength, updated_at) values (me, decode(p_strength, 'hex'), now())
    on conflict (user_id) do update set strength = excluded.strength, updated_at = now();
  else
    delete from public.teacher_detail where user_id = me;
  end if;
  return 'ok';
end;
$$;

-- Record the caller's activity for one local day: today, yesterday or the day
-- before (time zones), never older. A null minutes keeps what was recorded.
-- Values only grow within a day, so a replayed older upload cannot lower them,
-- and an old day cannot be rewritten for a leaderboard.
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
  insert into public.daily_activity as a (user_id, day, minutes, noor, sections_new, read_lines, recited)
  values (me, p_day, coalesce(p_minutes, 0), p_noor, p_sections_new, p_read_lines, p_recited)
  on conflict (user_id, day) do update set
    minutes = greatest(a.minutes, coalesce(excluded.minutes, a.minutes)),
    noor = greatest(a.noor, excluded.noor),
    sections_new = greatest(a.sections_new, excluded.sections_new),
    read_lines = greatest(a.read_lines, excluded.read_lines),
    recited = a.recited or excluded.recited;
  return 'ok';
end;
$$;

-- ---------------------------------------------------------------------------
-- Friends

create table if not exists public.blocks (
  blocker uuid not null references public.profiles (id) on delete cascade,
  blocked uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);
create index if not exists blocks_blocked on public.blocks (blocked);
alter table public.blocks enable row level security;
revoke all on table public.blocks from anon, authenticated, public;
grant select on table public.blocks to authenticated;
drop policy if exists "Own blocks" on public.blocks;
create policy "Own blocks" on public.blocks for select to authenticated
  using (blocker = (select auth.uid()));

create table if not exists public.friend_requests (
  sender uuid not null references public.profiles (id) on delete cascade,
  recipient uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (sender, recipient),
  check (sender <> recipient)
);
create index if not exists friend_requests_recipient on public.friend_requests (recipient);
alter table public.friend_requests enable row level security;
revoke all on table public.friend_requests from anon, authenticated, public;
grant select on table public.friend_requests to authenticated;
drop policy if exists "Own requests" on public.friend_requests;
create policy "Own requests" on public.friend_requests for select to authenticated
  using (sender = (select auth.uid()) or recipient = (select auth.uid()));

-- One row per pair, the smaller id first.
create table if not exists public.friendships (
  low uuid not null references public.profiles (id) on delete cascade,
  high uuid not null references public.profiles (id) on delete cascade,
  since date not null default current_date,
  primary key (low, high),
  check (low < high)
);
create index if not exists friendships_high on public.friendships (high);
alter table public.friendships enable row level security;
revoke all on table public.friendships from anon, authenticated, public;
grant select on table public.friendships to authenticated;
drop policy if exists "Own friendships" on public.friendships;
create policy "Own friendships" on public.friendships for select to authenticated
  using (low = (select auth.uid()) or high = (select auth.uid()));

create table if not exists public.friend_codes (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  code text not null unique check (code ~ '^[A-Z2-9]{10}$'),
  created_at timestamptz not null default now()
);
alter table public.friend_codes enable row level security;
revoke all on table public.friend_codes from anon, authenticated, public;
grant select on table public.friend_codes to authenticated;
drop policy if exists "Own friend code" on public.friend_codes;
create policy "Own friend code" on public.friend_codes for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.social_friends(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from public.friendships f where f.low = least(a, b) and f.high = greatest(a, b)); $$;

create or replace function public.social_blocked(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.blocks k where (k.blocker = a and k.blocked = b) or (k.blocker = b and k.blocked = a));
$$;

create or replace function public.social_friend_count(who uuid)
returns int
language sql
stable
security definer
set search_path = ''
as $$ select count(*)::int from public.friendships f where f.low = who or f.high = who; $$;

-- The public card: what anyone the reciter is connected to may see of them.
create or replace function public.social_card(who uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', p.id, 'display_name', p.display_name, 'handle', p.handle, 'avatar', p.avatar)
  from public.profiles p where p.id = who;
$$;

-- Find someone by their exact handle. 30 lookups an hour. A blocked pair finds nothing.
create or replace function public.find_profile(p_handle text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  wanted text := lower(btrim(coalesce(p_handle, '')));
  v_who uuid;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if public.social_hits(me, 'find', interval '1 hour') >= 30 then return jsonb_build_object('status', 'limited'); end if;
  perform public.social_hit(me, 'find');
  select p.id into v_who from public.profiles p where p.handle = wanted;
  if v_who is null or v_who = me or public.social_blocked(me, v_who) then
    return jsonb_build_object('status', case when v_who = me then 'me' else 'none' end);
  end if;
  return jsonb_build_object(
    'status', 'ok',
    'profile', public.social_card(v_who),
    'relation', case
      when public.social_friends(me, v_who) then 'friend'
      when exists (select 1 from public.friend_requests r where r.sender = me and r.recipient = v_who) then 'sent'
      when exists (select 1 from public.friend_requests r where r.sender = v_who and r.recipient = me) then 'received'
      else 'none' end);
end;
$$;

-- Internal: make a friendship, clearing requests both ways.
create or replace function public.social_befriend(a uuid, b uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.friend_requests r where (r.sender = a and r.recipient = b) or (r.sender = b and r.recipient = a);
  insert into public.friendships (low, high) values (least(a, b), greatest(a, b)) on conflict do nothing;
$$;

-- Limits: 200 friends each; 50 requests outstanding; 20 sent a day.
create or replace function public.send_friend_request(p_to uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if not public.social_shares(me) then return 'sharing_off'; end if;
  if p_to is null or p_to = me or not exists (select 1 from public.profiles p where p.id = p_to)
     or public.social_blocked(me, p_to) then
    return 'unavailable';
  end if;
  if public.social_friends(me, p_to) then return 'friends'; end if;
  if exists (select 1 from public.friend_requests r where r.sender = me and r.recipient = p_to) then return 'pending'; end if;
  if public.social_friend_count(me) >= 200 or public.social_friend_count(p_to) >= 200 then return 'full'; end if;
  -- They asked first: this is a yes.
  if exists (select 1 from public.friend_requests r where r.sender = p_to and r.recipient = me) then
    perform public.social_befriend(me, p_to);
    return 'accepted';
  end if;
  if (select count(*) from public.friend_requests r where r.sender = me) >= 50
     or public.social_hits(me, 'request', interval '1 day') >= 20 then
    return 'limited';
  end if;
  perform public.social_hit(me, 'request');
  insert into public.friend_requests (sender, recipient) values (me, p_to);
  return 'sent';
end;
$$;

create or replace function public.respond_friend_request(p_from uuid, p_accept boolean)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if not exists (select 1 from public.friend_requests r where r.sender = p_from and r.recipient = me) then return 'none'; end if;
  if not coalesce(p_accept, false) then
    delete from public.friend_requests r where r.sender = p_from and r.recipient = me;
    return 'declined';
  end if;
  if not public.social_shares(me) then return 'sharing_off'; end if;
  if public.social_friend_count(me) >= 200 or public.social_friend_count(p_from) >= 200 then return 'full'; end if;
  perform public.social_befriend(me, p_from);
  return 'accepted';
end;
$$;

create or replace function public.cancel_friend_request(p_to uuid)
returns text
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.friend_requests r where r.sender = auth.uid() and r.recipient = p_to;
  select 'ok'::text;
$$;

create or replace function public.remove_friend(p_who uuid)
returns text
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.friendships f where f.low = least(auth.uid(), p_who) and f.high = greatest(auth.uid(), p_who);
  select 'ok'::text;
$$;

-- Block: ends the friendship and every request between the two; they cannot
-- find or request each other until unblocked, and see nothing of each other in groups.
create or replace function public.block_user(p_who uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if p_who is null or p_who = me or not exists (select 1 from public.profiles p where p.id = p_who) then return 'unavailable'; end if;
  if (select count(*) from public.blocks k where k.blocker = me) >= 1000 then return 'limited'; end if;
  delete from public.friendships f where f.low = least(me, p_who) and f.high = greatest(me, p_who);
  delete from public.friend_requests r where (r.sender = me and r.recipient = p_who) or (r.sender = p_who and r.recipient = me);
  insert into public.blocks (blocker, blocked) values (me, p_who) on conflict do nothing;
  return 'ok';
end;
$$;

create or replace function public.unblock_user(p_who uuid)
returns text
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.blocks k where k.blocker = auth.uid() and k.blocked = p_who;
  select 'ok'::text;
$$;

-- The caller's add-me code (made the first time), and a new one on request.
create or replace function public.my_friend_code(p_rotate boolean default false)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  v_code text;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if not coalesce(p_rotate, false) then
    select c.code into v_code from public.friend_codes c where c.user_id = me;
    if v_code is not null then return v_code; end if;
  end if;
  loop
    v_code := public.social_new_code(10);
    begin
      insert into public.friend_codes (user_id, code) values (me, v_code)
      on conflict (user_id) do update set code = excluded.code, created_at = now();
      return v_code;
    exception when unique_violation then
      -- That code belongs to someone else: draw again.
    end;
  end loop;
end;
$$;

-- Someone's add-me code sends them a request (or accepts theirs). Wrong codes
-- count toward the join guard: 10 wrong codes of any kind an hour.
create or replace function public.redeem_friend_code(p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  owner uuid;
  result text;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if not public.social_shares(me) then return jsonb_build_object('status', 'sharing_off'); end if;
  if public.social_hits(me, 'bad_code', interval '1 hour') >= 10 then return jsonb_build_object('status', 'limited'); end if;
  select c.user_id into owner from public.friend_codes c where c.code = public.social_clean_code(p_code);
  if owner is null or public.social_blocked(me, owner) then
    perform public.social_hit(me, 'bad_code');
    return jsonb_build_object('status', 'not_found');
  end if;
  if owner = me then return jsonb_build_object('status', 'me'); end if;
  result := public.send_friend_request(owner);
  return jsonb_build_object('status', result, 'profile', public.social_card(owner));
end;
$$;

-- ---------------------------------------------------------------------------
-- Groups and classes

create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('group', 'class')),
  name text not null check (char_length(name) between 1 and 40),
  emblem smallint not null default 0 check (emblem between 0 and 63),
  colour smallint not null default 0 check (colour between 0 and 7),
  description text check (char_length(description) <= 140),
  board text not null default 'noor_week' check (board in ('streak', 'noor_week', 'sections_month', 'days_week')),
  -- Classes: may students see each other? Off by default; groups always do.
  peers_visible boolean not null default false,
  joining_open boolean not null default true,
  goal_juz smallint[] check (goal_juz is null or (array_length(goal_juz, 1) between 1 and 30)),
  goal_sections int check (goal_sections between 1 and 100000),
  goal_from date,
  goal_date date,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.groups enable row level security;
revoke all on table public.groups from anon, authenticated, public;

create table if not exists public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- In a class: owner = lead teacher, admin = teacher or assistant, member = student.
  role text not null check (role in ('owner', 'admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index if not exists group_members_user on public.group_members (user_id);
create unique index if not exists group_members_one_owner on public.group_members (group_id) where role = 'owner';
alter table public.group_members enable row level security;
revoke all on table public.group_members from anon, authenticated, public;

create table if not exists public.group_codes (
  group_id uuid primary key references public.groups (id) on delete cascade,
  code text not null unique check (code ~ '^[A-Z2-9]{8}$')
);
alter table public.group_codes enable row level security;
revoke all on table public.group_codes from anon, authenticated, public;

-- Removed members cannot come back with the code.
create table if not exists public.group_bans (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (group_id, user_id)
);
alter table public.group_bans enable row level security;
revoke all on table public.group_bans from anon, authenticated, public;

create or replace function public.social_role(g uuid, who uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$ select m.role from public.group_members m where m.group_id = g and m.user_id = who; $$;

create or replace function public.social_staff(g uuid, who uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select coalesce(public.social_role(g, who) in ('owner', 'admin'), false); $$;

-- May `viewer` see `target` in group `g` at all (name, role)? Fellow members of
-- a group, yes; in a class with peers hidden, students see only staff and themselves.
create or replace function public.social_sees_member(g uuid, viewer uuid, target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.social_role(g, viewer) is not null
    and public.social_role(g, target) is not null
    and (viewer = target
      or public.social_staff(g, viewer)
      or public.social_staff(g, target)
      or exists (select 1 from public.groups x where x.id = g and (x.kind = 'group' or x.peers_visible)));
$$;

-- Policy helpers: about the caller only.
create or replace function public.i_belong(g uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select public.social_role(g, auth.uid()) is not null; $$;

create or replace function public.i_see_member(g uuid, target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select public.social_sees_member(g, auth.uid(), target); $$;

create or replace function public.i_staff(g uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select public.social_staff(g, auth.uid()); $$;

grant select on table public.groups to authenticated;
drop policy if exists "Members see their groups" on public.groups;
create policy "Members see their groups" on public.groups for select to authenticated
  using (public.i_belong(id));

grant select on table public.group_members to authenticated;
drop policy if exists "Members see who they may" on public.group_members;
create policy "Members see who they may" on public.group_members for select to authenticated
  using (public.i_see_member(group_id, user_id));

-- Profiles: no longer readable by every signed-in person. One sees oneself,
-- friends, anyone with a request either way, people one blocked, members of a
-- shared group one may see, and one's teachers and students.
create or replace function public.i_can_see_profile(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select target = auth.uid()
    or public.social_friends(auth.uid(), target)
    or exists (select 1 from public.friend_requests r
               where (r.sender = auth.uid() and r.recipient = target) or (r.sender = target and r.recipient = auth.uid()))
    or exists (select 1 from public.blocks k where k.blocker = auth.uid() and k.blocked = target)
    or exists (select 1 from public.group_members a join public.group_members b on b.group_id = a.group_id
               where a.user_id = auth.uid() and b.user_id = target
                 and public.social_sees_member(a.group_id, auth.uid(), target));
$$;

drop policy if exists "Signed-in people can read profiles" on public.profiles;
drop policy if exists "People see profiles they are connected to" on public.profiles;
create policy "People see profiles they are connected to" on public.profiles for select to authenticated
  using (public.i_can_see_profile(id));

-- With profiles hidden, "is this handle free?" must look past RLS itself. It
-- says only taken or not, 120 times an hour.
create or replace function public.handle_available(candidate text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if public.social_hits(me, 'handle', interval '1 hour') >= 120 then
    raise exception 'Too many tries' using errcode = '54000';
  end if;
  perform public.social_hit(me, 'handle');
  return public.is_valid_handle(candidate)
    and not exists (select 1 from public.profiles p where p.handle = candidate and p.id <> me);
end;
$$;

-- Caps: a group holds 50 people; a class 100 (at most 10 staff). Each person may
-- belong to 30, own 10 groups and 20 classes.
create or replace function public.social_cap(kind text)
returns int
language sql
immutable
set search_path = ''
as $$ select case kind when 'class' then 100 else 50 end; $$;

create or replace function public.create_group(
  p_kind text,
  p_name text,
  p_emblem int default 0,
  p_colour int default 0,
  p_description text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  clean text := public.social_clean_text(p_name, 40);
  made uuid;
  v_code text;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if p_kind not in ('group', 'class') or clean is null or coalesce(p_emblem, 0) not between 0 and 63
     or coalesce(p_colour, 0) not between 0 and 7 then
    return jsonb_build_object('status', 'bad');
  end if;
  -- A teacher need not share their own progress to make a class.
  if p_kind = 'group' and not public.social_shares(me) then return jsonb_build_object('status', 'sharing_off'); end if;
  if (select count(*) from public.group_members m where m.user_id = me) >= 30
     or (select count(*) from public.group_members m join public.groups g on g.id = m.group_id
         where m.user_id = me and m.role = 'owner' and g.kind = p_kind) >= (case when p_kind = 'class' then 20 else 10 end)
     or public.social_hits(me, 'create_group', interval '1 day') >= 10 then
    return jsonb_build_object('status', 'limited');
  end if;
  perform public.social_hit(me, 'create_group');
  insert into public.groups (kind, name, emblem, colour, description, created_by, peers_visible)
  values (p_kind, clean, coalesce(p_emblem, 0), coalesce(p_colour, 0), public.social_clean_text(p_description, 140), me, p_kind = 'group')
  returning id into made;
  insert into public.group_members (group_id, user_id, role) values (made, me, 'owner');
  loop
    v_code := public.social_new_code(8);
    begin
      insert into public.group_codes (group_id, code) values (made, v_code);
      exit;
    exception when unique_violation then
    end;
  end loop;
  return jsonb_build_object('status', 'ok', 'id', made, 'code', v_code);
end;
$$;

-- Join with a code. 10 wrong codes an hour, shared with friend codes.
create or replace function public.join_group(p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  g public.groups;
  v_group uuid;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if not public.social_shares(me) then return jsonb_build_object('status', 'sharing_off'); end if;
  if public.social_hits(me, 'bad_code', interval '1 hour') >= 10 then return jsonb_build_object('status', 'limited'); end if;
  select c.group_id into v_group from public.group_codes c where c.code = public.social_clean_code(p_code);
  -- A banned person is told the same as a wrong code.
  if v_group is null or exists (select 1 from public.group_bans b where b.group_id = v_group and b.user_id = me) then
    perform public.social_hit(me, 'bad_code');
    return jsonb_build_object('status', 'not_found');
  end if;
  select * into g from public.groups x where x.id = v_group;
  if public.social_role(v_group, me) is not null then return jsonb_build_object('status', 'member', 'id', v_group); end if;
  if not g.joining_open then return jsonb_build_object('status', 'closed'); end if;
  if (select count(*) from public.group_members m where m.group_id = v_group) >= public.social_cap(g.kind) then
    return jsonb_build_object('status', 'full');
  end if;
  if (select count(*) from public.group_members m where m.user_id = me) >= 30 then return jsonb_build_object('status', 'limited'); end if;
  insert into public.group_members (group_id, user_id, role) values (v_group, me, 'member');
  return jsonb_build_object('status', 'joined', 'id', v_group, 'kind', g.kind, 'name', g.name);
end;
$$;

-- The join code: any member of a group may see it (to invite), only staff of a class.
create or replace function public.group_code(p_group uuid, p_rotate boolean default false)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  v_kind text;
  v_code text;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  select g.kind into v_kind from public.groups g where g.id = p_group;
  if public.social_role(p_group, me) is null or (v_kind = 'class' and not public.social_staff(p_group, me))
     or (coalesce(p_rotate, false) and not public.social_staff(p_group, me)) then
    return null;
  end if;
  if not coalesce(p_rotate, false) then
    select c.code into v_code from public.group_codes c where c.group_id = p_group;
    return v_code;
  end if;
  loop
    v_code := public.social_new_code(8);
    begin
      update public.group_codes c set code = v_code where c.group_id = p_group;
      return v_code;
    exception when unique_violation then
    end;
  end loop;
end;
$$;

-- Owner or admin changes the group: any of name, emblem, colour, description,
-- board, joining_open, peers_visible (classes). Absent keys are left alone.
create or replace function public.update_group(p_group uuid, p_patch jsonb)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  clean text;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if not public.social_staff(p_group, me) then return 'forbidden'; end if;
  if p_patch ? 'name' then
    clean := public.social_clean_text(p_patch ->> 'name', 40);
    if clean is null then return 'bad'; end if;
    update public.groups set name = clean where id = p_group;
  end if;
  begin
    if p_patch ? 'emblem' then update public.groups set emblem = (p_patch ->> 'emblem')::smallint where id = p_group; end if;
    if p_patch ? 'colour' then update public.groups set colour = (p_patch ->> 'colour')::smallint where id = p_group; end if;
    if p_patch ? 'description' then
      update public.groups set description = public.social_clean_text(p_patch ->> 'description', 140) where id = p_group;
    end if;
    if p_patch ? 'board' then update public.groups set board = p_patch ->> 'board' where id = p_group; end if;
    if p_patch ? 'joining_open' then update public.groups set joining_open = (p_patch ->> 'joining_open')::boolean where id = p_group; end if;
    if p_patch ? 'peers_visible' then
      update public.groups set peers_visible = (p_patch ->> 'peers_visible')::boolean where id = p_group and kind = 'class';
    end if;
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range or not_null_violation then
    return 'bad';
  end;
  return 'ok';
end;
$$;

-- A goal: every member to keep the sections of these juz by a date, or the
-- group together to keep this many new sections between two dates. Nulls clear it.
create or replace function public.set_group_goal(p_group uuid, p_juz smallint[], p_sections int, p_from date, p_until date)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if not public.social_staff(p_group, me) then return 'forbidden'; end if;
  if p_juz is not null and exists (select 1 from unnest(p_juz) j where j is null or j not between 1 and 30) then return 'bad'; end if;
  if p_juz is not null and array_length(p_juz, 1) is null then p_juz := null; end if;
  if p_juz is not null and p_sections is not null then return 'bad'; end if;
  if p_until is not null and p_from is not null and p_until < p_from then return 'bad'; end if;
  if (p_juz is not null or p_sections is not null) and p_until is null then return 'bad'; end if;
  begin
    update public.groups set
      goal_juz = (select array_agg(distinct j order by j) from unnest(p_juz) j),
      goal_sections = p_sections,
      goal_from = case when p_juz is null and p_sections is null then null else coalesce(p_from, current_date) end,
      goal_date = case when p_juz is null and p_sections is null then null else p_until end
    where id = p_group;
  exception when check_violation then
    return 'bad';
  end;
  return 'ok';
end;
$$;

-- Internal: who takes over when an owner goes. A group goes to its longest-standing
-- admin, else member; a class only to staff (a student must never inherit the
-- class's detail), else it is deleted. An empty group is deleted.
create or replace function public.social_hand_over(g uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  kind text;
  heir uuid;
begin
  select x.kind into kind from public.groups x where x.id = g;
  if kind is null then return; end if;
  if exists (select 1 from public.group_members m where m.group_id = g and m.role = 'owner') then return; end if;
  select m.user_id into heir from public.group_members m
  where m.group_id = g and (m.role = 'admin' or (kind = 'group' and m.role = 'member'))
  order by (m.role = 'admin') desc, m.joined_at, m.user_id limit 1;
  if heir is null then
    delete from public.groups where id = g;
  else
    update public.group_members set role = 'owner' where group_id = g and user_id = heir;
  end if;
end;
$$;

create or replace function public.social_member_gone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'owner' then perform public.social_hand_over(old.group_id); end if;
  if not exists (select 1 from public.group_members m where m.group_id = old.group_id) then
    delete from public.groups where id = old.group_id;
  end if;
  -- No longer a student anywhere: the teacher detail goes.
  if old.role = 'member' and not exists (
    select 1 from public.group_members m join public.groups x on x.id = m.group_id
    where m.user_id = old.user_id and m.role = 'member' and x.kind = 'class') then
    delete from public.teacher_detail where user_id = old.user_id;
  end if;
  return null;
end;
$$;

drop trigger if exists on_group_member_gone on public.group_members;
create trigger on_group_member_gone
  after delete on public.group_members
  for each row execute function public.social_member_gone();

create or replace function public.leave_group(p_group uuid)
returns text
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.group_members m where m.group_id = p_group and m.user_id = auth.uid();
  select 'ok'::text;
$$;

-- Staff remove members; only the owner removes an admin; nobody removes the owner.
-- Removed people cannot rejoin with the code unless `p_ban` is false.
create or replace function public.remove_member(p_group uuid, p_who uuid, p_ban boolean default true)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  mine text := public.social_role(p_group, me);
  theirs text := public.social_role(p_group, p_who);
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if p_who = me then return 'forbidden'; end if;
  if theirs is null then return 'none'; end if;
  if not (mine = 'owner' or (mine = 'admin' and theirs = 'member')) then return 'forbidden'; end if;
  delete from public.group_members m where m.group_id = p_group and m.user_id = p_who;
  if coalesce(p_ban, true) then
    insert into public.group_bans (group_id, user_id) values (p_group, p_who) on conflict do nothing;
  end if;
  return 'ok';
end;
$$;

create or replace function public.unban_member(p_group uuid, p_who uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.social_staff(p_group, auth.uid()) then return 'forbidden'; end if;
  delete from public.group_bans b where b.group_id = p_group and b.user_id = p_who;
  return 'ok';
end;
$$;

-- The owner makes a member an admin (in a class: a teacher) or back. At most 10 staff.
create or replace function public.set_member_role(p_group uuid, p_who uuid, p_role text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  theirs text := public.social_role(p_group, p_who);
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if public.social_role(p_group, me) is distinct from 'owner' then return 'forbidden'; end if;
  if p_role not in ('admin', 'member') or theirs is null or theirs = 'owner' then return 'bad'; end if;
  if p_role = 'admin' and theirs <> 'admin'
     and (select count(*) from public.group_members m where m.group_id = p_group and m.role in ('owner', 'admin')) >= 10 then
    return 'full';
  end if;
  update public.group_members set role = p_role where group_id = p_group and user_id = p_who;
  return 'ok';
end;
$$;

-- The owner hands the group (or class) to another member; in a class only to staff.
create or replace function public.transfer_ownership(p_group uuid, p_who uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  kind text;
  theirs text := public.social_role(p_group, p_who);
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if public.social_role(p_group, me) is distinct from 'owner' then return 'forbidden'; end if;
  select g.kind into kind from public.groups g where g.id = p_group;
  if theirs is null or p_who = me or (kind = 'class' and theirs <> 'admin') then return 'bad'; end if;
  update public.group_members set role = 'admin' where group_id = p_group and user_id = me;
  update public.group_members set role = 'owner' where group_id = p_group and user_id = p_who;
  return 'ok';
end;
$$;

create or replace function public.delete_group(p_group uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if public.social_role(p_group, auth.uid()) is distinct from 'owner' then return 'forbidden'; end if;
  delete from public.groups where id = p_group;
  return 'ok';
end;
$$;

-- ---------------------------------------------------------------------------
-- Assignments and checks (classes)

create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.groups (id) on delete cascade,
  -- Null: the whole class.
  student_id uuid,
  created_by uuid references public.profiles (id) on delete set null,
  memorize_from smallint check (memorize_from between 1 and 6236),
  memorize_to smallint check (memorize_to between 1 and 6236),
  review_from smallint check (review_from between 1 and 6236),
  review_to smallint check (review_to between 1 and 6236),
  due date,
  note text check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  foreign key (class_id, student_id) references public.group_members (group_id, user_id) on delete cascade,
  check ((memorize_from is null) = (memorize_to is null) and memorize_from <= memorize_to),
  check ((review_from is null) = (review_to is null) and review_from <= review_to),
  check (memorize_from is not null or review_from is not null)
);
create index if not exists assignments_class on public.assignments (class_id, student_id);
alter table public.assignments enable row level security;
revoke all on table public.assignments from anon, authenticated, public;

create table if not exists public.assignment_done (
  assignment_id uuid not null references public.assignments (id) on delete cascade,
  class_id uuid not null,
  student_id uuid not null,
  done_on date not null,
  primary key (assignment_id, student_id),
  foreign key (class_id, student_id) references public.group_members (group_id, user_id) on delete cascade
);
alter table public.assignment_done enable row level security;
revoke all on table public.assignment_done from anon, authenticated, public;

create table if not exists public.checks (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null,
  student_id uuid not null,
  teacher_id uuid references public.profiles (id) on delete set null,
  day date not null,
  ayah_from smallint not null check (ayah_from between 1 and 6236),
  ayah_to smallint not null check (ayah_to between 1 and 6236),
  rating text not null check (rating in ('solid', 'shaky', 'weak')),
  note text check (char_length(note) <= 200),
  -- When the student's app applied it as a recitation (a later step).
  applied_on date,
  created_at timestamptz not null default now(),
  foreign key (class_id, student_id) references public.group_members (group_id, user_id) on delete cascade,
  check (ayah_from <= ayah_to)
);
create index if not exists checks_student on public.checks (student_id, class_id);
alter table public.checks enable row level security;
revoke all on table public.checks from anon, authenticated, public;

grant select on table public.assignments to authenticated;
drop policy if exists "Staff and their students see assignments" on public.assignments;
create policy "Staff and their students see assignments" on public.assignments for select to authenticated
  using (public.i_staff(class_id)
    or (public.i_belong(class_id) and (student_id is null or student_id = (select auth.uid()))));

grant select on table public.assignment_done to authenticated;
drop policy if exists "Staff and the student see done" on public.assignment_done;
create policy "Staff and the student see done" on public.assignment_done for select to authenticated
  using (student_id = (select auth.uid()) or public.i_staff(class_id));

grant select on table public.checks to authenticated;
drop policy if exists "Staff and the student see checks" on public.checks;
create policy "Staff and the student see checks" on public.checks for select to authenticated
  using (student_id = (select auth.uid()) or public.i_staff(class_id));

create or replace function public.social_is_class(g uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from public.groups x where x.id = g and x.kind = 'class'); $$;

-- A teacher sets work for one student (p_student) or the whole class (null).
-- At most 1000 assignments in a class.
create or replace function public.create_assignment(
  p_class uuid,
  p_student uuid,
  p_memorize_from int,
  p_memorize_to int,
  p_review_from int,
  p_review_to int,
  p_due date,
  p_note text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  made uuid;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if not public.social_is_class(p_class) or not public.social_staff(p_class, me) then return jsonb_build_object('status', 'forbidden'); end if;
  if p_student is not null and public.social_role(p_class, p_student) is distinct from 'member' then
    return jsonb_build_object('status', 'bad');
  end if;
  if (select count(*) from public.assignments a where a.class_id = p_class) >= 1000 then return jsonb_build_object('status', 'limited'); end if;
  begin
    insert into public.assignments (class_id, student_id, created_by, memorize_from, memorize_to, review_from, review_to, due, note)
    values (p_class, p_student, me, p_memorize_from, p_memorize_to, p_review_from, p_review_to, p_due,
      public.social_clean_text(p_note, 200))
    returning id into made;
  exception when check_violation or numeric_value_out_of_range then
    return jsonb_build_object('status', 'bad');
  end;
  return jsonb_build_object('status', 'ok', 'id', made);
end;
$$;

create or replace function public.delete_assignment(p_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c uuid;
begin
  select a.class_id into c from public.assignments a where a.id = p_id;
  if c is null or not public.social_staff(c, auth.uid()) then return 'forbidden'; end if;
  delete from public.assignments where id = p_id;
  return 'ok';
end;
$$;

-- The student marks their assignment done (or not).
create or replace function public.set_assignment_done(p_id uuid, p_done boolean, p_day date default null)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  a public.assignments;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  select * into a from public.assignments x where x.id = p_id;
  if a.id is null or public.social_role(a.class_id, me) is distinct from 'member'
     or (a.student_id is not null and a.student_id <> me) then
    return 'forbidden';
  end if;
  if coalesce(p_done, false) then
    if p_day is not null and not public.social_day_ok(p_day) then return 'bad_day'; end if;
    insert into public.assignment_done (assignment_id, class_id, student_id, done_on)
    values (p_id, a.class_id, me, coalesce(p_day, current_date))
    on conflict (assignment_id, student_id) do nothing;
  else
    delete from public.assignment_done d where d.assignment_id = p_id and d.student_id = me;
  end if;
  return 'ok';
end;
$$;

-- A teacher records hearing a student. 300 a day per teacher.
create or replace function public.record_check(
  p_class uuid,
  p_student uuid,
  p_day date,
  p_ayah_from int,
  p_ayah_to int,
  p_rating text,
  p_note text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  made uuid;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if not public.social_is_class(p_class) or not public.social_staff(p_class, me) then return jsonb_build_object('status', 'forbidden'); end if;
  if public.social_role(p_class, p_student) is distinct from 'member' then return jsonb_build_object('status', 'bad'); end if;
  if p_day is null or p_day > current_date + 1 or p_day < current_date - 30 then return jsonb_build_object('status', 'bad_day'); end if;
  if public.social_hits(me, 'check', interval '1 day') >= 300 then return jsonb_build_object('status', 'limited'); end if;
  perform public.social_hit(me, 'check');
  begin
    insert into public.checks (class_id, student_id, teacher_id, day, ayah_from, ayah_to, rating, note)
    values (p_class, p_student, me, p_day, p_ayah_from, p_ayah_to, p_rating, public.social_clean_text(p_note, 200))
    returning id into made;
  exception when check_violation or not_null_violation or numeric_value_out_of_range then
    return jsonb_build_object('status', 'bad');
  end;
  return jsonb_build_object('status', 'ok', 'id', made);
end;
$$;

create or replace function public.delete_check(p_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c uuid;
begin
  select k.class_id into c from public.checks k where k.id = p_id;
  if c is null or not public.social_staff(c, auth.uid()) then return 'forbidden'; end if;
  delete from public.checks where id = p_id;
  return 'ok';
end;
$$;

-- The student's app applied a check as a recitation.
create or replace function public.mark_check_applied(p_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.checks k set applied_on = coalesce(k.applied_on, current_date) where k.id = p_id and k.student_id = auth.uid();
  return case when found then 'ok' else 'forbidden' end;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reading other people: the view functions. Every field passes the owner's
-- bits for this audience; a viewer who does not share sees no one's summary.

create or replace function public.social_summary(who uuid, mask int)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'day', s.day,
    'noor', s.noor,
    'level', s.noor / 500 + 1,
    'sections_kept', s.sections_kept,
    'juz_complete', s.juz_complete,
    'goal', s.goal,
    'goal_juz', to_jsonb(s.goal_juz),
    'last_active', s.last_active,
    'juz_kept', case when mask & 1 <> 0 then to_jsonb(s.juz_kept) end,
    'passages', case when mask & 1 <> 0 then encode(s.passages, 'hex') end,
    'streak', case when mask & 2 <> 0 then s.streak end,
    'best_streak', case when mask & 2 <> 0 then s.best_streak end,
    'today', case when mask & 4 <> 0 then s.today end,
    'today_minutes', case when mask & 8 <> 0 then s.today_minutes end,
    'khatm_position', case when mask & 16 <> 0 then s.khatm_position end,
    'khatm_count', case when mask & 16 <> 0 then s.khatm_count end,
    'show', mask))
  from public.summaries s
  where s.user_id = who and exists (select 1 from public.share_settings x where x.user_id = who);
$$;

-- A leaderboard figure, or null when the owner hides what it is made of.
-- Weeks are the last 7 days and months the last 30, by the server's date.
create or replace function public.social_metric(who uuid, board text, mask int)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select case board
    when 'streak' then case when mask & 2 <> 0 then (select s.streak from public.summaries s where s.user_id = who) end
    when 'noor_week' then (select coalesce(sum(a.noor), 0)::int from public.daily_activity a
                            where a.user_id = who and a.day > current_date - 7)
    when 'sections_month' then (select coalesce(sum(a.sections_new), 0)::int from public.daily_activity a
                                 where a.user_id = who and a.day > current_date - 30)
    when 'days_week' then case when mask & 2 <> 0 then (select count(*)::int from public.daily_activity a
                            where a.user_id = who and a.recited and a.day > current_date - 7) end
  end
  where public.social_shares(who);
$$;

-- Friends, requests, blocks and a board among friends (and oneself) by `p_board`.
create or replace function public.friends_view(p_board text default 'noor_week')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  sharing boolean;
  board text := case when p_board in ('streak', 'noor_week', 'sections_month', 'days_week') then p_board else 'noor_week' end;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  sharing := public.social_shares(me);
  return jsonb_build_object(
    'sharing', sharing,
    'board', board,
    'me', case when sharing then public.social_metric(me, board, 31) end,
    'friends', coalesce((
      select jsonb_agg(jsonb_build_object(
        'profile', public.social_card(o.id),
        'since', f.since,
        'summary', case when sharing then public.social_summary(o.id, x.friends_show) end,
        'metric', case when sharing then public.social_metric(o.id, board, x.friends_show) end)
        order by o.id)
      from public.friendships f
      cross join lateral (select case when f.low = me then f.high else f.low end as id) o
      left join public.share_settings x on x.user_id = o.id
      where f.low = me or f.high = me), '[]'::jsonb),
    'incoming', coalesce((
      select jsonb_agg(jsonb_build_object('profile', public.social_card(r.sender), 'day', r.created_at::date) order by r.created_at)
      from public.friend_requests r where r.recipient = me), '[]'::jsonb),
    'outgoing', coalesce((
      select jsonb_agg(jsonb_build_object('profile', public.social_card(r.recipient), 'day', r.created_at::date) order by r.created_at)
      from public.friend_requests r where r.sender = me), '[]'::jsonb),
    'blocked', coalesce((
      select jsonb_agg(public.social_card(k.blocked) order by k.created_at) from public.blocks k where k.blocker = me), '[]'::jsonb));
end;
$$;

-- The caller's groups and classes, briefly.
create or replace function public.my_groups()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', g.id, 'kind', g.kind, 'name', g.name, 'emblem', g.emblem, 'colour', g.colour, 'role', m.role,
    'members', (select count(*) from public.group_members x where x.group_id = g.id)) order by m.joined_at), '[]'::jsonb)
  from public.group_members m join public.groups g on g.id = m.group_id
  where m.user_id = auth.uid();
$$;

-- One group or class as its member sees it: settings, members they may see with
-- each one's summary under that member's bits, the board, the goal's progress.
-- Staff of a class also get each student's teacher detail and record.
create or replace function public.group_view(p_group uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  g public.groups;
  mine text;
  staff boolean;
  sharing boolean;
  totals smallint[] := public.juz_sections();
  needed int;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  mine := public.social_role(p_group, me);
  if mine is null then return null; end if;
  select * into g from public.groups x where x.id = p_group;
  staff := mine in ('owner', 'admin');
  sharing := public.social_shares(me);
  if g.goal_juz is not null then
    select sum(totals[j]) into needed from unnest(g.goal_juz) j;
  end if;
  return jsonb_build_object(
    'group', jsonb_build_object(
      'id', g.id, 'kind', g.kind, 'name', g.name, 'emblem', g.emblem, 'colour', g.colour,
      'description', g.description, 'board', g.board, 'peers_visible', g.kind = 'group' or g.peers_visible,
      'joining_open', g.joining_open, 'goal_juz', to_jsonb(g.goal_juz), 'goal_sections', g.goal_sections,
      'goal_from', g.goal_from, 'goal_date', g.goal_date, 'created_day', g.created_at::date),
    'role', mine,
    'sharing', sharing,
    'members', coalesce((
      select jsonb_agg(r order by case r ->> 'role' when 'owner' then 0 when 'admin' then 1 else 2 end,
                              r -> 'profile' ->> 'display_name', r -> 'profile' ->> 'id')
      from (
        select jsonb_strip_nulls(jsonb_build_object(
          'profile', public.social_card(m.user_id),
          'role', m.role,
          'joined_day', m.joined_at::date,
          'summary', v.summary,
          'metric', v.metric,
          'teacher', case when staff and g.kind = 'class' and m.role = 'member' then jsonb_build_object(
              'strength', (select encode(t.strength, 'hex') from public.teacher_detail t where t.user_id = m.user_id),
              'days_7', (select count(*) from public.daily_activity a where a.user_id = m.user_id and a.recited and a.day > current_date - 7),
              'days_30', (select count(*) from public.daily_activity a where a.user_id = m.user_id and a.recited and a.day > current_date - 30),
              'minutes_7', (select coalesce(sum(a.minutes), 0) from public.daily_activity a where a.user_id = m.user_id and a.day > current_date - 7),
              'assigned', (select count(*) from public.assignments a where a.class_id = g.id and (a.student_id is null or a.student_id = m.user_id)),
              'done', (select count(*) from public.assignment_done d where d.class_id = g.id and d.student_id = m.user_id),
              'last_check', (select max(k.day) from public.checks k where k.class_id = g.id and k.student_id = m.user_id))
            end)) as r
        from public.group_members m
        left join public.share_settings x on x.user_id = m.user_id
        cross join lateral (
          select
            -- Staff of a class see their students in full; otherwise each member's bits for this audience.
            case
              when m.user_id = me then 31
              when staff and g.kind = 'class' then 31
              when g.kind = 'class' then x.classes_show
              else x.groups_show end as mask
        ) k
        cross join lateral (
          select
            case when (sharing or (staff and g.kind = 'class')) and not public.social_blocked(me, m.user_id)
              then public.social_summary(m.user_id, k.mask) end as summary,
            case when (sharing or (staff and g.kind = 'class')) and not public.social_blocked(me, m.user_id)
              then public.social_metric(m.user_id, g.board, k.mask) end as metric
        ) v
        where m.group_id = p_group and public.social_sees_member(p_group, me, m.user_id)
      ) rows), '[]'::jsonb),
    'goal', case
      when g.goal_juz is not null then (
        select jsonb_build_object('kind', 'juz', 'needed', needed,
          'counted', count(*),
          'done', count(*) filter (where kept >= needed),
          'kept', coalesce(sum(kept), 0))
        from (
          select (select sum(s.juz_kept[j]) from unnest(g.goal_juz) j) as kept
          from public.group_members m
          join public.summaries s on s.user_id = m.user_id
          join public.share_settings x on x.user_id = m.user_id
          where m.group_id = p_group and (g.kind = 'group' or m.role = 'member')
            and (x.groups_show & 1 <> 0 or g.kind = 'class')
        ) each_member)
      when g.goal_sections is not null then jsonb_build_object('kind', 'sections', 'needed', g.goal_sections,
        'kept', (select coalesce(sum(a.sections_new), 0) from public.daily_activity a
                 join public.group_members m on m.user_id = a.user_id and m.group_id = p_group
                 where a.day between g.goal_from and g.goal_date))
    end);
end;
$$;

-- ---------------------------------------------------------------------------
-- Reports (read by the owner in the dashboard; no one can read them through the API)

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid references public.profiles (id) on delete set null,
  target_user uuid references public.profiles (id) on delete set null,
  target_group uuid references public.groups (id) on delete set null,
  reason text not null check (reason in ('name', 'harassment', 'spam', 'impersonation', 'child_safety', 'other')),
  note text check (char_length(note) <= 500),
  -- Kept at report time, so a report survives a rename.
  target_name text,
  created_at timestamptz not null default now(),
  check (target_user is not null or target_group is not null)
);
alter table public.reports enable row level security;
revoke all on table public.reports from anon, authenticated, public;

-- Report a person one can see or a group one is in. 10 a day.
create or replace function public.report(p_user uuid, p_group uuid, p_reason text, p_note text default null)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  name text;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if p_reason not in ('name', 'harassment', 'spam', 'impersonation', 'child_safety', 'other') then return 'bad'; end if;
  if (p_user is null) = (p_group is null) then return 'bad'; end if;
  if p_user is not null then
    if p_user = me or not (public.i_can_see_profile(p_user) or exists (select 1 from public.friend_requests r where r.recipient = me and r.sender = p_user)) then
      return 'forbidden';
    end if;
    select p.display_name || ' @' || p.handle into name from public.profiles p where p.id = p_user;
  else
    if public.social_role(p_group, me) is null then return 'forbidden'; end if;
    select g.name into name from public.groups g where g.id = p_group;
  end if;
  if public.social_hits(me, 'report', interval '1 day') >= 10 then return 'limited'; end if;
  perform public.social_hit(me, 'report');
  insert into public.reports (reporter, target_user, target_group, reason, note, target_name)
  values (me, p_user, p_group, p_reason, public.social_clean_text(p_note, 500), name);
  return 'ok';
end;
$$;

-- ---------------------------------------------------------------------------
-- Who may call what. Supabase grants every new function to anon and
-- authenticated by default: take that back, then give signed-in people only
-- the functions they are meant to call. Internal helpers are called only from
-- inside the functions above (which run as their owner).

do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in (
        'juz_sections', 'code_alphabet', 'social_new_code', 'social_clean_code', 'social_clean_text', 'social_hits',
        'social_hit', 'social_shares', 'set_sharing', 'stop_sharing', 'social_kept_in', 'social_day_ok', 'put_summary',
        'record_activity', 'social_friends', 'social_blocked', 'social_friend_count', 'social_card', 'find_profile',
        'social_befriend', 'send_friend_request', 'respond_friend_request', 'cancel_friend_request', 'remove_friend',
        'block_user', 'unblock_user', 'my_friend_code', 'redeem_friend_code', 'social_role', 'social_staff',
        'social_sees_member', 'i_belong', 'i_see_member', 'i_staff', 'i_can_see_profile',
        'handle_available', 'social_cap', 'create_group', 'join_group', 'group_code', 'update_group', 'set_group_goal',
        'social_hand_over', 'social_member_gone', 'leave_group', 'remove_member', 'unban_member', 'set_member_role',
        'transfer_ownership', 'delete_group', 'social_is_class', 'create_assignment', 'delete_assignment',
        'set_assignment_done', 'record_check', 'delete_check', 'mark_check_applied', 'social_summary', 'social_metric',
        'friends_view', 'my_groups', 'group_view', 'report')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname in (
        -- Called by the app.
        'set_sharing', 'stop_sharing', 'put_summary', 'record_activity', 'find_profile', 'send_friend_request',
        'respond_friend_request', 'cancel_friend_request', 'remove_friend', 'block_user', 'unblock_user',
        'my_friend_code', 'redeem_friend_code', 'handle_available', 'create_group', 'join_group', 'group_code',
        'update_group', 'set_group_goal', 'leave_group', 'remove_member', 'unban_member', 'set_member_role',
        'transfer_ownership', 'delete_group', 'create_assignment', 'delete_assignment', 'set_assignment_done',
        'record_check', 'delete_check', 'mark_check_applied', 'friends_view', 'my_groups', 'group_view', 'report',
        -- Used by row-level policies, so run as the caller; each answers about the caller only.
        'i_belong', 'i_see_member', 'i_staff', 'i_can_see_profile',
        -- Pure and harmless; the profiles check constraint needs is_valid_handle, which needs nothing here.
        'juz_sections', 'code_alphabet') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end;
$$;
