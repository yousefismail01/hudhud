-- Push notifications from the server: something happened elsewhere that this
-- person should know about. Local reminders (the daily one, the streak) stay on
-- the phone and have nothing to do with this.
--
-- Run once, as a whole, in the Supabase SQL editor, after every earlier file.
-- Safe to run again. Nothing is sent until the `push-send` Edge Function is
-- deployed (supabase/functions/README.md); until then events are queued for an
-- hour and dropped.
--
-- A push is sent for these and nothing else:
--   * a new announcement in a group or class one belongs to;
--   * a friend request received, and someone becoming one's friend (a request
--     accepted, or one's friend code used);
--   * for a student: a new assignment, and a check recorded by a teacher;
--   * a group khatm juz given to one by someone else.
-- Never for leaderboards, anyone's progress, streaks or marketing.
--
-- What a push says is short and safe on a lock screen: a group's name and the
-- first 80 characters of its announcement (already past the language filter;
-- links are refused there); in a CLASS never the text and never a student's
-- name: "New announcement", "New assignment", "Your teacher recorded a check"
-- (never the rating).
--
-- The rules:
--   * `push_devices`: one row per device token (an Expo push token), unique on
--     the token, so a phone that changes account moves with it. Written only
--     through `register_push_device` / `unregister_push_device`; read by no one
--     through the API. Rows go with the account (cascade).
--   * `push_settings`: four switches a person (Announcements, Friends, Class
--     work, Group khatm), all on until changed.
--   * `push_outbox`: one row per event per recipient, written by triggers on
--     the tables where the events happen, so whatever function made the row,
--     the push follows. Who may be told is asked of the same helpers the social
--     functions use (`social_role`, `social_blocked`), when the event happens
--     AND AGAIN when it is sent: someone removed, banned or blocked in between
--     gets nothing. No API role can read or write it.
--   * `push-send` claims pending rows (`claim_push`), sends them through Expo's
--     push service in batches of 100, and reports back (`finish_push`). A row
--     is sent at most once: a claim that was never reported is dropped, not
--     sent again. A push not sent within the hour is dropped (old news).
--   * At most 20 pushes an hour reach one person, whatever a busy admin does.
--   * Tokens the provider says are dead are deleted (at once from the ticket,
--     or later from the receipt: `push_tickets`, `claim_push_receipts`).
--   * A trigger here never fails the action it watches: an error is a warning.
--
-- The function is asked to look as `report-alert` is (pg_net, a shared secret
-- in `x-alert-secret`, a sweep every 5 minutes that is idle when nothing
-- waits). With nothing more in Vault it uses the report alert's secret and its
-- address with the function's name swapped; `push_send_url` / `push_send_secret`
-- override them.

create table if not exists public.push_devices (
  token text primary key check (token ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_:\-]{10,200}\]$'),
  user_id uuid not null references public.profiles (id) on delete cascade,
  platform text not null check (platform in ('ios', 'android')),
  app_version text check (char_length(app_version) <= 20),
  updated_at timestamptz not null default now()
);
create index if not exists push_devices_user on public.push_devices (user_id);
alter table public.push_devices enable row level security;
revoke all on table public.push_devices from anon, authenticated, public;

create table if not exists public.push_settings (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  announcements boolean not null default true,
  friends boolean not null default true,
  class_work boolean not null default true,
  khatm boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.push_settings enable row level security;
revoke all on table public.push_settings from anon, authenticated, public;

create table if not exists public.push_outbox (
  id uuid primary key default gen_random_uuid(),
  recipient uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('announcement', 'friend_request', 'friend', 'assignment', 'check', 'khatm_juz')),
  category text not null check (category in ('announcements', 'friends', 'class_work', 'khatm')),
  -- The group or class it happened in: the recipient must still belong when it is sent.
  group_id uuid references public.groups (id) on delete cascade,
  -- Who did it: nothing is sent across a block, and nothing from an account since deleted.
  actor uuid references public.profiles (id) on delete cascade,
  -- What it is about (the announcement, the khatm…): one pending push per recipient for each.
  source_id uuid,
  title text not null check (char_length(title) between 1 and 60),
  body text not null check (char_length(body) between 1 and 120),
  data jsonb not null default '{}'::jsonb,
  state text not null default 'pending' check (state in ('pending', 'claimed', 'sent', 'dropped')),
  attempts smallint not null default 0,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz
);
create unique index if not exists push_outbox_once on public.push_outbox (recipient, kind, source_id) where state = 'pending';
create index if not exists push_outbox_pending on public.push_outbox (created_at) where state = 'pending';
create index if not exists push_outbox_recent on public.push_outbox (recipient, sent_at) where state = 'sent';
alter table public.push_outbox enable row level security;
revoke all on table public.push_outbox from anon, authenticated, public;

-- What the provider answered for a message, kept until its receipt is read (a day at most).
create table if not exists public.push_tickets (
  id text primary key check (char_length(id) between 1 and 100),
  token text not null,
  created_at timestamptz not null default now()
);
alter table public.push_tickets enable row level security;
revoke all on table public.push_tickets from anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- The app's side: its own device, its own switches.

-- This phone's token, for the caller. A token already held (by them or by
-- whoever used the phone before) moves to the caller. Ten devices each; the
-- one unused longest goes.
create or replace function public.register_push_device(p_token text, p_platform text, p_version text default null)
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
  if p_token is null or p_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_:\-]{10,200}\]$' or p_platform is null or p_platform not in ('ios', 'android') then
    return 'bad';
  end if;
  if not exists (select 1 from public.profiles p where p.id = me) then return 'bad'; end if;
  insert into public.push_devices as d (token, user_id, platform, app_version)
  values (p_token, me, p_platform, left(p_version, 20))
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, app_version = excluded.app_version, updated_at = now();
  delete from public.push_devices d where d.user_id = me and d.token in (
    select x.token from public.push_devices x where x.user_id = me order by x.updated_at desc, x.token offset 10);
  return 'ok';
end;
$$;

-- Signing out: this phone stops getting the caller's pushes. Only one's own token.
create or replace function public.unregister_push_device(p_token text)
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
  delete from public.push_devices d where d.token = p_token and d.user_id = me;
  return case when found then 'ok' else 'none' end;
end;
$$;

create or replace function public.my_push_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  return coalesce(
    (select jsonb_build_object('announcements', s.announcements, 'friends', s.friends, 'class_work', s.class_work, 'khatm', s.khatm)
     from public.push_settings s where s.user_id = me),
    jsonb_build_object('announcements', true, 'friends', true, 'class_work', true, 'khatm', true));
end;
$$;

-- A null leaves that switch as it is.
create or replace function public.set_push_settings(p_announcements boolean default null, p_friends boolean default null,
  p_class_work boolean default null, p_khatm boolean default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles p where p.id = me) then return null; end if;
  insert into public.push_settings as s (user_id, announcements, friends, class_work, khatm)
  values (me, coalesce(p_announcements, true), coalesce(p_friends, true), coalesce(p_class_work, true), coalesce(p_khatm, true))
  on conflict (user_id) do update set
    announcements = coalesce(p_announcements, s.announcements),
    friends = coalesce(p_friends, s.friends),
    class_work = coalesce(p_class_work, s.class_work),
    khatm = coalesce(p_khatm, s.khatm),
    updated_at = now();
  return public.my_push_settings();
end;
$$;

-- ---------------------------------------------------------------------------
-- Who may be told

create or replace function public.push_wants(who uuid, p_category text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case p_category
      when 'announcements' then s.announcements
      when 'friends' then s.friends
      when 'class_work' then s.class_work
      when 'khatm' then s.khatm
      else false end
    from public.push_settings s where s.user_id = who), p_category in ('announcements', 'friends', 'class_work', 'khatm'));
$$;

-- May this push reach this person now? Asked when the event happens and again
-- when it is sent, of the same helpers the social functions use.
create or replace function public.push_allowed(p_recipient uuid, p_category text, p_group uuid, p_actor uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_recipient is not null
    and p_recipient is distinct from p_actor
    and exists (select 1 from public.push_devices d where d.user_id = p_recipient)
    and public.push_wants(p_recipient, p_category)
    and (p_group is null or public.social_role(p_group, p_recipient) is not null)
    and (p_actor is null or not public.social_blocked(p_actor, p_recipient));
$$;

-- Queue one event for several people, as ONE statement (so the function is
-- asked to look once, however many are told).
create or replace function public.push_queue(p_recipients uuid[], p_kind text, p_category text, p_group uuid, p_actor uuid,
  p_source uuid, p_title text, p_body text, p_data jsonb)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.push_outbox (recipient, kind, category, group_id, actor, source_id, title, body, data)
  select distinct r, p_kind, p_category, p_group, p_actor, p_source,
         left(coalesce(nullif(btrim(p_title), ''), 'Hudhud'), 60), left(btrim(p_body), 120), coalesce(p_data, '{}'::jsonb)
  from unnest(p_recipients) r
  where public.push_allowed(r, p_category, p_group, p_actor)
  on conflict do nothing;
$$;

-- A person's name for a push: their display name, or their handle.
create or replace function public.push_name(who uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(btrim(p.display_name), ''), '@' || p.handle) from public.profiles p where p.id = who;
$$;

-- ---------------------------------------------------------------------------
-- The events. Each trigger swallows its own errors: a push is never worth a
-- failed announcement, friendship or check.

create or replace function public.push_on_announcement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.groups;
begin
  select * into g from public.groups x where x.id = new.group_id;
  perform public.push_queue(
    array(select m.user_id from public.group_members m where m.group_id = new.group_id),
    'announcement', 'announcements', new.group_id, new.author, new.id, g.name,
    -- A class: never the text (it may name a student).
    case when g.kind = 'class' then 'New announcement'
         else left(regexp_replace(new.body, '\s+', ' ', 'g'), 80) || case when char_length(new.body) > 80 then '…' else '' end end,
    jsonb_build_object('kind', 'announcement', 'group', new.group_id, 'in', g.kind));
  return null;
exception when others then
  raise warning 'push not queued (announcement): %', sqlerrm;
  return null;
end;
$$;

-- A deleted announcement is not announced.
create or replace function public.push_on_announcement_gone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.push_outbox o where o.kind = 'announcement' and o.source_id = old.id and o.state = 'pending';
  return null;
exception when others then
  return null;
end;
$$;

create or replace function public.push_on_friend_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.push_queue(array[new.recipient], 'friend_request', 'friends', null, new.sender, new.sender,
    'Friend request', public.push_name(new.sender) || ' wants to be friends', jsonb_build_object('kind', 'friend_request'));
  return null;
exception when others then
  raise warning 'push not queued (friend request): %', sqlerrm;
  return null;
end;
$$;

-- Whoever did not do it is told: the sender of a request that was accepted, or
-- the owner of a friend code that was used.
create or replace function public.push_on_friendship()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  other uuid;
begin
  if me is null or me not in (new.low, new.high) then return null; end if;
  other := case when me = new.low then new.high else new.low end;
  perform public.push_queue(array[other], 'friend', 'friends', null, me, me,
    'New friend', public.push_name(me) || ' is now your friend', jsonb_build_object('kind', 'friend', 'user', me));
  return null;
exception when others then
  raise warning 'push not queued (friendship): %', sqlerrm;
  return null;
end;
$$;

create or replace function public.push_on_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.groups;
begin
  select * into g from public.groups x where x.id = new.class_id;
  perform public.push_queue(
    case when new.student_id is not null then array[new.student_id]
         else array(select m.user_id from public.group_members m where m.group_id = new.class_id and m.role = 'member') end,
    'assignment', 'class_work', new.class_id, new.created_by, new.id, g.name, 'New assignment',
    jsonb_build_object('kind', 'assignment', 'group', new.class_id, 'in', 'class'));
  return null;
exception when others then
  raise warning 'push not queued (assignment): %', sqlerrm;
  return null;
end;
$$;

create or replace function public.push_on_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.push_queue(array[new.student_id], 'check', 'class_work', new.class_id, new.teacher_id, new.id,
    (select g.name from public.groups g where g.id = new.class_id), 'Your teacher recorded a check',
    jsonb_build_object('kind', 'check', 'group', new.class_id, 'in', 'class'));
  return null;
exception when others then
  raise warning 'push not queued (check): %', sqlerrm;
  return null;
end;
$$;

-- A juz given by someone else (an admin handing them out). Taking one oneself says nothing.
create or replace function public.push_on_khatm_juz()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  g public.groups;
begin
  if me is null or me = new.user_id then return null; end if;
  select x.* into g from public.groups x join public.group_khatms k on k.group_id = x.id where k.id = new.khatm_id;
  -- One push for a khatm however many juz were handed over at once, so it does not name the juz.
  perform public.push_queue(array[new.user_id], 'khatm_juz', 'khatm', g.id, me, new.khatm_id, g.name,
    'You have been given a juz to read', jsonb_build_object('kind', 'khatm_juz', 'group', g.id, 'in', g.kind));
  return null;
exception when others then
  raise warning 'push not queued (khatm): %', sqlerrm;
  return null;
end;
$$;

drop trigger if exists push_announcement on public.group_announcements;
create trigger push_announcement after insert on public.group_announcements
  for each row execute function public.push_on_announcement();
drop trigger if exists push_announcement_gone on public.group_announcements;
create trigger push_announcement_gone after delete on public.group_announcements
  for each row execute function public.push_on_announcement_gone();
drop trigger if exists push_friend_request on public.friend_requests;
create trigger push_friend_request after insert on public.friend_requests
  for each row execute function public.push_on_friend_request();
drop trigger if exists push_friendship on public.friendships;
create trigger push_friendship after insert on public.friendships
  for each row execute function public.push_on_friendship();
drop trigger if exists push_assignment on public.assignments;
create trigger push_assignment after insert on public.assignments
  for each row execute function public.push_on_assignment();
drop trigger if exists push_check on public.checks;
create trigger push_check after insert on public.checks
  for each row execute function public.push_on_check();
drop trigger if exists push_khatm_juz on public.group_khatm_juz;
create trigger push_khatm_juz after insert on public.group_khatm_juz
  for each row execute function public.push_on_khatm_juz();

-- ---------------------------------------------------------------------------
-- The function's side

create or replace function public.push_hourly_cap() returns int language sql immutable set search_path = '' as $$ select 20 $$;

-- Claim what is to be sent now. Answers {"messages": [{id, token, title, body,
-- data}, …]}: one message per device of each claimed push. Before claiming,
-- everything pending is asked again whether it may still be sent.
create or replace function public.claim_push(p_limit int default 300)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  taken uuid[];
begin
  perform pg_advisory_xact_lock(hashtextextended('hudhud.push', 0));
  delete from public.push_outbox o where o.created_at < now() - interval '2 days';
  -- Old news, and claims never reported (the function died: not sent again).
  update public.push_outbox o set state = 'dropped'
  where (o.state = 'pending' and o.created_at < now() - interval '1 hour')
     or (o.state = 'claimed' and o.claimed_at < now() - interval '10 minutes');
  -- Still a member, not blocked since, still wanted, still a device; a request since withdrawn.
  update public.push_outbox o set state = 'dropped'
  where o.state = 'pending'
    and (not public.push_allowed(o.recipient, o.category, o.group_id, o.actor)
      or (o.kind = 'friend_request' and not exists (
            select 1 from public.friend_requests r where r.sender = o.actor and r.recipient = o.recipient)));
  -- At most so many an hour to one person: the oldest go, the rest are dropped.
  update public.push_outbox o set state = 'dropped'
  from (
    select p.id,
           row_number() over (partition by p.recipient order by p.created_at, p.id)
           + (select count(*) from public.push_outbox s
              where s.recipient = p.recipient and s.state in ('sent', 'claimed') and coalesce(s.sent_at, s.claimed_at) > now() - interval '1 hour') as place
    from public.push_outbox p where p.state = 'pending'
  ) ranked
  where ranked.id = o.id and ranked.place > public.push_hourly_cap();

  select coalesce(array_agg(x.id), '{}') into taken from (
    select o.id from public.push_outbox o where o.state = 'pending'
    order by o.created_at, o.id limit greatest(1, least(coalesce(p_limit, 300), 1000))
  ) x;
  update public.push_outbox o set state = 'claimed', claimed_at = now() where o.id = any (taken);
  return jsonb_build_object('messages', coalesce((
    select jsonb_agg(jsonb_build_object('id', o.id, 'token', d.token, 'title', o.title, 'body', o.body, 'data', o.data)
                     order by o.created_at, o.id, d.token)
    from public.push_outbox o join public.push_devices d on d.user_id = o.recipient
    where o.id = any (taken)), '[]'::jsonb));
end;
$$;

-- What happened to a claim: `p_sent` reached the provider; `p_retry` did not
-- (the provider refused the whole request): back in line, twice at most;
-- `p_dead` are tokens it says no longer exist; `p_tickets` ([{id, token}]) are
-- kept for their receipts. Only claimed rows move.
create or replace function public.finish_push(p_sent uuid[], p_retry uuid[], p_dead text[], p_tickets jsonb default '[]'::jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.push_outbox o set state = 'sent', sent_at = now() where o.id = any (p_sent) and o.state = 'claimed';
  update public.push_outbox o
  set state = case when o.attempts >= 2 then 'dropped' else 'pending' end, attempts = o.attempts + 1, claimed_at = null
  where o.id = any (p_retry) and o.state = 'claimed';
  delete from public.push_devices d where d.token = any (p_dead);
  insert into public.push_tickets (id, token)
  select left(t ->> 'id', 100), t ->> 'token' from jsonb_array_elements(coalesce(p_tickets, '[]'::jsonb)) t
  where coalesce(t ->> 'id', '') <> '' and coalesce(t ->> 'token', '') <> ''
  on conflict (id) do nothing;
end;
$$;

-- Tickets whose receipts are ready (15 minutes after sending; the provider
-- forgets them after a day, and so do we).
create or replace function public.claim_push_receipts(p_limit int default 1000)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  delete from public.push_tickets t where t.created_at < now() - interval '1 day';
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'token', x.token))
    from (select t.id, t.token from public.push_tickets t where t.created_at < now() - interval '15 minutes'
          order by t.created_at limit greatest(1, least(coalesce(p_limit, 1000), 1000))) x), '[]'::jsonb);
end;
$$;

create or replace function public.finish_push_receipts(p_checked text[], p_dead text[])
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  delete from public.push_tickets t where t.id = any (p_checked);
  delete from public.push_devices d where d.token = any (p_dead);
end;
$$;

-- ---------------------------------------------------------------------------
-- Ask the function to look: as report_alert_kick() does, and as quiet.

create or replace function public.push_kick()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
  v_alert text;
begin
  if not exists (select 1 from public.push_outbox o where o.state = 'pending')
     and not exists (select 1 from public.push_tickets t where t.created_at < now() - interval '15 minutes') then
    return 'idle';
  end if;
  if to_regclass('vault.decrypted_secrets') is null
     or not exists (select 1 from pg_catalog.pg_proc f join pg_catalog.pg_namespace n on n.oid = f.pronamespace
                    where n.nspname = 'net' and f.proname = 'http_post') then
    return 'not set up';
  end if;
  execute $q$select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'push_send_url' limit 1$q$ into v_url;
  execute $q$select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'push_send_secret' limit 1$q$ into v_secret;
  if coalesce(btrim(v_url), '') = '' then
    -- The same project: the report alert's address with the function's name swapped.
    execute $q$select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'report_alert_url' limit 1$q$ into v_alert;
    if btrim(coalesce(v_alert, '')) ~ '/report-alert$' then v_url := regexp_replace(btrim(v_alert), '/report-alert$', '/push-send'); end if;
  end if;
  if coalesce(btrim(v_secret), '') = '' then
    execute $q$select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'report_alert_secret' limit 1$q$ into v_secret;
  end if;
  if coalesce(btrim(v_url), '') = '' or coalesce(btrim(v_secret), '') = '' then return 'not set up'; end if;
  execute $q$select net.http_post(url := $1, headers := $2, body := '{}'::jsonb, timeout_milliseconds := 30000)$q$
    using btrim(v_url), jsonb_build_object('Content-Type', 'application/json', 'x-alert-secret', btrim(v_secret));
  return 'asked';
exception when others then
  raise warning 'push send not asked for: %', sqlerrm;
  return 'failed';
end;
$$;

create or replace function public.push_on_outbox()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.push_kick();
  return null;
end;
$$;

drop trigger if exists push_outbox_kick on public.push_outbox;
create trigger push_outbox_kick after insert on public.push_outbox
  for each statement execute function public.push_on_outbox();

-- ---------------------------------------------------------------------------
-- Who may call what: the app its own four; the Edge Function the rest.

do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('register_push_device', 'unregister_push_device', 'my_push_settings', 'set_push_settings',
                        'push_wants', 'push_allowed', 'push_queue', 'push_name', 'push_hourly_cap',
                        'push_on_announcement', 'push_on_announcement_gone', 'push_on_friend_request', 'push_on_friendship',
                        'push_on_assignment', 'push_on_check', 'push_on_khatm_juz', 'push_on_outbox',
                        'claim_push', 'finish_push', 'claim_push_receipts', 'finish_push_receipts', 'push_kick')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname in ('register_push_device', 'unregister_push_device', 'my_push_settings', 'set_push_settings') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end;
$$;

-- The sweep: retries, and receipts. Idle while nothing waits.
do $$
begin
  if exists (select 1 from pg_catalog.pg_proc f join pg_catalog.pg_namespace n on n.oid = f.pronamespace
             where n.nspname = 'cron' and f.proname = 'schedule') then
    execute $q$select cron.schedule('push-send-sweep', '*/5 * * * *', 'select public.push_kick()')$q$;
  end if;
exception when others then
  raise notice 'push sweep not scheduled: %', sqlerrm;
end;
$$;
