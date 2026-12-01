-- Accountability partners (docs/COMMUNITY_SPEC.md, Phase 2).
--
-- Two friends agree to keep each other going. Each sets their own aim (days a
-- week they mean to recite, 1 to 7); each sees the other's aim, which of th
-- last seven days the other recited, and the encouragement the other sent.
--
--   * Only between friends, and only while both share: a partnership hangs off
--     its friendship (a foreign key, on delete cascade), so removing a friend,
--     blocking them, or deleting an account ends it and every invite and
--     encouragement with it. Turning sharing off deletes daily_activity, so the
--     days are simply gone; the view shows none while either side is not sharing.
--   * The days are the daily_activity rows the phone already sends: nothing new
--     leaves the phone but the aim and the encouragement. A day is shown only
--     when the partner shows their streak to friends (the `streak` bit, 2, which
--     already covers the days board); otherwise the days are absent, never zero.
--   * Encouragement is one of a fixed list of words, never text (no chat), at
--     most one a day from each partner to the other. No push.
--   * At most 3 partners each; 10 invites a day.
--
-- Safe to run again. Needs the social migrations (friendships, daily_activity,
-- share_settings, social_hits, social_card, social_day_ok).

create table if not exists public.partner_invites (
  sender uuid not null references public.profiles (id) on delete cascade,
  recipient uuid not null references public.profiles (id) on delete cascade,
  low uuid generated always as (least(sender, recipient)) stored,
  high uuid generated always as (greatest(sender, recipient)) stored,
  created_at timestamptz not null default now(),
  primary key (sender, recipient),
  check (sender <> recipient),
  foreign key (low, high) references public.friendships (low, high) on delete cascade
);
create index if not exists partner_invites_recipient on public.partner_invites (recipient);
create index if not exists partner_invites_pair on public.partner_invites (low, high);
alter table public.partner_invites enable row level security;
revoke all on table public.partner_invites from anon, authenticated, public;
grant select on table public.partner_invites to authenticated;
drop policy if exists "Own partner invites" on public.partner_invites;
create policy "Own partner invites" on public.partner_invites for select to authenticated
  using (sender = (select auth.uid()) or recipient = (select auth.uid()));

-- One row per pair, the smaller id first, as friendships. Each side's aim in days a week.
create table if not exists public.partnerships (
  low uuid not null,
  high uuid not null,
  since date not null default current_date,
  low_days smallint not null default 5 check (low_days between 1 and 7),
  high_days smallint not null default 5 check (high_days between 1 and 7),
  primary key (low, high),
  check (low < high),
  foreign key (low, high) references public.friendships (low, high) on delete cascade
);
create index if not exists partnerships_high on public.partnerships (high);
alter table public.partnerships enable row level security;
revoke all on table public.partnerships from anon, authenticated, public;
grant select on table public.partnerships to authenticated;
drop policy if exists "Own partnerships" on public.partnerships;
create policy "Own partnerships" on public.partnerships for select to authenticated
  using (low = (select auth.uid()) or high = (select auth.uid()));

create table if not exists public.partner_cheers (
  sender uuid not null references public.profiles (id) on delete cascade,
  recipient uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('mashaallah', 'keep_going', 'dua', 'together')),
  low uuid generated always as (least(sender, recipient)) stored,
  high uuid generated always as (greatest(sender, recipient)) stored,
  primary key (sender, recipient, day),
  check (sender <> recipient),
  foreign key (low, high) references public.partnerships (low, high) on delete cascade
);
create index if not exists partner_cheers_recipient on public.partner_cheers (recipient, day);
create index if not exists partner_cheers_pair on public.partner_cheers (low, high);
alter table public.partner_cheers enable row level security;
revoke all on table public.partner_cheers from anon, authenticated, public;
grant select on table public.partner_cheers to authenticated;
drop policy if exists "Own cheers" on public.partner_cheers;
create policy "Own cheers" on public.partner_cheers for select to authenticated
  using (sender = (select auth.uid()) or recipient = (select auth.uid()));

create or replace function public.social_partners(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from public.partnerships p where p.low = least(a, b) and p.high = greatest(a, b)); $$;

create or replace function public.social_partner_count(who uuid)
returns int
language sql
stable
security definer
set search_path = ''
as $$ select count(*)::int from public.partnerships p where p.low = who or p.high = who; $$;

-- Internal: make a partnership, clearing invites both ways.
create or replace function public.social_partner_up(a uuid, b uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.partner_invites i where (i.sender = a and i.recipient = b) or (i.sender = b and i.recipient = a);
  insert into public.partnerships (low, high) values (least(a, b), greatest(a, b)) on conflict do nothing;
$$;

-- Ask a friend to be partners. An invite they already sent is a yes.
create or replace function public.invite_partner(p_to uuid)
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
  if p_to is null or p_to = me or not public.social_friends(me, p_to) or public.social_blocked(me, p_to) then return 'unavailable'; end if;
  if public.social_partners(me, p_to) then return 'partners'; end if;
  if exists (select 1 from public.partner_invites i where i.sender = me and i.recipient = p_to) then return 'pending'; end if;
  if public.social_partner_count(me) >= 3 or public.social_partner_count(p_to) >= 3 then return 'full'; end if;
  if exists (select 1 from public.partner_invites i where i.sender = p_to and i.recipient = me) then
    perform public.social_partner_up(me, p_to);
    return 'accepted';
  end if;
  if public.social_hits(me, 'partner', interval '1 day') >= 10 then return 'limited'; end if;
  perform public.social_hit(me, 'partner');
  insert into public.partner_invites (sender, recipient) values (me, p_to);
  return 'sent';
end;
$$;

create or replace function public.respond_partner_invite(p_from uuid, p_accept boolean)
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
  if not exists (select 1 from public.partner_invites i where i.sender = p_from and i.recipient = me) then return 'none'; end if;
  if not coalesce(p_accept, false) then
    delete from public.partner_invites i where i.sender = p_from and i.recipient = me;
    return 'declined';
  end if;
  if not public.social_shares(me) then return 'sharing_off'; end if;
  if public.social_partner_count(me) >= 3 or public.social_partner_count(p_from) >= 3 then return 'full'; end if;
  perform public.social_partner_up(me, p_from);
  return 'accepted';
end;
$$;

create or replace function public.cancel_partner_invite(p_to uuid)
returns text
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.partner_invites i where i.sender = auth.uid() and i.recipient = p_to;
  select 'ok'::text;
$$;

-- Either partner ends it, quietly: the other is not told beyond it no longer being there.
create or replace function public.end_partnership(p_who uuid)
returns text
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.partnerships p where p.low = least(auth.uid(), p_who) and p.high = greatest(auth.uid(), p_who);
  select 'ok'::text;
$$;

-- The caller's own aim with this partner: days a week, 1 to 7.
create or replace function public.set_partner_aim(p_who uuid, p_days int)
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
  if p_days is null or p_days not between 1 and 7 then return 'bad'; end if;
  if p_who is null or not public.social_partners(me, p_who) then return 'none'; end if;
  if me < p_who then
    update public.partnerships p set low_days = p_days where p.low = me and p.high = p_who;
  else
    update public.partnerships p set high_days = p_days where p.low = p_who and p.high = me;
  end if;
  return 'ok';
end;
$$;

-- A word of encouragement to a partner, once a day (the caller's day, within a day of the server's).
create or replace function public.cheer_partner(p_to uuid, p_kind text, p_day date)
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
  if p_kind is null or p_kind not in ('mashaallah', 'keep_going', 'dua', 'together') or not public.social_day_ok(p_day) then return 'bad'; end if;
  if p_to is null or not public.social_partners(me, p_to) then return 'none'; end if;
  if exists (select 1 from public.partner_cheers c where c.sender = me and c.recipient = p_to and c.day = p_day) then return 'already'; end if;
  insert into public.partner_cheers (sender, recipient, day, kind) values (me, p_to, p_day, p_kind);
  -- Only the last two weeks are ever read.
  delete from public.partner_cheers c where c.sender = me and c.recipient = p_to and c.day < p_day - 14;
  return 'ok';
end;
$$;

-- The days of the seven ending `upto` on which `who` recited, or null when they do not show their streak to friends.
create or replace function public.social_partner_days(who uuid, upto date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when exists (select 1 from public.share_settings s where s.user_id = who and (s.friends_show & 2) <> 0) then
    coalesce((select jsonb_agg(a.day order by a.day) from public.daily_activity a
      where a.user_id = who and a.recited and a.day between upto - 6 and upto), '[]'::jsonb)
  end;
$$;

-- Everything the Partners section shows: the caller's partners (aims, the last
-- seven days of each side, the latest encouragement each way) and invites both
-- ways. `p_today` is the caller's day; one too far from the server's is the server's.
create or replace function public.partners_view(p_today date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  today date := case when public.social_day_ok(p_today) then p_today else current_date end;
  sharing boolean;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  sharing := public.social_shares(me);
  return jsonb_build_object(
    'sharing', sharing,
    'today', today,
    'partners', coalesce((
      select jsonb_agg(jsonb_build_object(
        'profile', public.social_card(o.id),
        'since', p.since,
        'my_days', case when p.low = me then p.low_days else p.high_days end,
        'their_days', case when p.low = me then p.high_days else p.low_days end,
        'my_week', case when sharing then public.social_partner_days(me, today) end,
        'their_week', case when sharing then public.social_partner_days(o.id, today) end,
        'from_them', (select jsonb_build_object('kind', c.kind, 'day', c.day) from public.partner_cheers c
          where c.sender = o.id and c.recipient = me and c.day >= today - 6 order by c.day desc limit 1),
        'from_me', (select jsonb_build_object('kind', c.kind, 'day', c.day) from public.partner_cheers c
          where c.sender = me and c.recipient = o.id and c.day >= today - 6 order by c.day desc limit 1))
        order by p.since, o.id)
      from public.partnerships p
      cross join lateral (select case when p.low = me then p.high else p.low end as id) o
      where p.low = me or p.high = me), '[]'::jsonb),
    'incoming', coalesce((
      select jsonb_agg(jsonb_build_object('profile', public.social_card(i.sender), 'day', i.created_at::date) order by i.created_at)
      from public.partner_invites i where i.recipient = me), '[]'::jsonb),
    'outgoing', coalesce((
      select jsonb_agg(jsonb_build_object('profile', public.social_card(i.recipient), 'day', i.created_at::date) order by i.created_at)
      from public.partner_invites i where i.sender = me), '[]'::jsonb));
end;
$$;

-- As the social migration: no one but service_role by default; the app's calls to signed-in callers.
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('social_partners', 'social_partner_count', 'social_partner_up', 'social_partner_days', 'invite_partner',
        'respond_partner_invite', 'cancel_partner_invite', 'end_partnership', 'set_partner_aim', 'cheer_partner', 'partners_view')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname in ('invite_partner', 'respond_partner_invite', 'cancel_partner_invite', 'end_partnership', 'set_partner_aim',
        'cheer_partner', 'partners_view') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end;
$$;
