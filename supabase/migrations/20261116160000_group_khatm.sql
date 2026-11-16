-- Group khatm: a group or a class reads the whole Quran together by sharing
-- out the 30 juz. Also here: a list of a group's banned members for its staff.
--
-- One open khatm per group. A juz is open (no row), claimed (a row), or done
-- (the row's done_at). Members claim, hand back and mark their own; the owner
-- and admins (a class's teachers) start it, share the juz out, reassign a
-- stuck one, and may end it. When all 30 are done it completes by itself and
-- the group's count goes up. Nothing here touches a person's own khatm or
-- their progress, and no one's sharing switches apply: taking a juz is seen
-- by the group, which is the point of the board (the app says so on claiming).
--
-- Everything is written through the definer functions below; the tables give
-- signed-in people nothing directly. Safe to run again.
-- Needs 20261116120000_social.sql (groups, members, bans, the social_* helpers).

create table if not exists public.group_khatms (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  title text check (char_length(title) between 1 and 40),
  finish_by date,
  started_by uuid references public.profiles (id) on delete set null,
  started_at timestamptz not null default now(),
  -- Null while it is being read.
  completed_at timestamptz
);
create unique index if not exists group_khatms_one_open on public.group_khatms (group_id) where completed_at is null;
create index if not exists group_khatms_group on public.group_khatms (group_id, completed_at);
alter table public.group_khatms enable row level security;
revoke all on table public.group_khatms from anon, authenticated, public;

create table if not exists public.group_khatm_juz (
  khatm_id uuid not null references public.group_khatms (id) on delete cascade,
  juz smallint not null check (juz between 1 and 30),
  user_id uuid not null references public.profiles (id) on delete cascade,
  claimed_at timestamptz not null default now(),
  done_at timestamptz,
  primary key (khatm_id, juz)
);
create index if not exists group_khatm_juz_user on public.group_khatm_juz (user_id);
alter table public.group_khatm_juz enable row level security;
revoke all on table public.group_khatm_juz from anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- Someone leaves, or is removed or banned: the juz they had taken and not yet
-- read reopen. What they had read stays read (without their name on the board).

create or replace function public.group_khatm_member_gone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.group_khatm_juz j
  using public.group_khatms k
  where k.id = j.khatm_id and k.group_id = old.group_id and k.completed_at is null
    and j.user_id = old.user_id and j.done_at is null;
  return null;
end;
$$;

drop trigger if exists on_group_member_gone_khatm on public.group_members;
create trigger on_group_member_gone_khatm
  after delete on public.group_members
  for each row execute function public.group_khatm_member_gone();

-- Internal: the open khatm a write is about, locked so two writes cannot both
-- take the same juz or both be "the last one". Null when it is not open.
create or replace function public.group_khatm_lock(p_khatm uuid)
returns public.group_khatms
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  k public.group_khatms;
begin
  select * into k from public.group_khatms x where x.id = p_khatm and x.completed_at is null for update;
  return k;
end;
$$;

-- ---------------------------------------------------------------------------
-- Start one (owner or admin; in a class, its teachers). An optional short title
-- and finish day. One open khatm per group; at most 5 started in a group a day.

create or replace function public.start_group_khatm(p_group uuid, p_title text default null, p_finish date default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  clean text := public.social_clean_text(p_title, 40);
  v_id uuid;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if not public.social_staff(p_group, me) then return jsonb_build_object('status', 'forbidden'); end if;
  if char_length(btrim(coalesce(p_title, ''))) > 40 then return jsonb_build_object('status', 'bad'); end if;
  if p_finish is not null and (p_finish < current_date - 1 or p_finish > current_date + 1100) then
    return jsonb_build_object('status', 'bad');
  end if;
  if (select count(*) from public.group_khatms k where k.group_id = p_group and k.started_at > now() - interval '1 day') >= 5 then
    return jsonb_build_object('status', 'limited');
  end if;
  begin
    insert into public.group_khatms (group_id, title, finish_by, started_by)
    values (p_group, clean, p_finish, me) returning id into v_id;
  exception when unique_violation then
    return jsonb_build_object('status', 'open');
  end;
  return jsonb_build_object('status', 'ok', 'id', v_id);
end;
$$;

-- End an open khatm without finishing it (owner or admin). It is deleted; the count does not move.
create or replace function public.end_group_khatm(p_khatm uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  k public.group_khatms;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  k := public.group_khatm_lock(p_khatm);
  if k.id is null or not public.social_staff(k.group_id, me) then return 'forbidden'; end if;
  delete from public.group_khatms where id = k.id;
  return 'ok';
end;
$$;

-- A member takes an open juz for themselves.
create or replace function public.claim_khatm_juz(p_khatm uuid, p_juz int)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  k public.group_khatms;
  holder uuid;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  k := public.group_khatm_lock(p_khatm);
  if k.id is null or public.social_role(k.group_id, me) is null then return 'forbidden'; end if;
  if p_juz is null or p_juz not between 1 and 30 then return 'bad'; end if;
  if public.social_hits(me, 'khatm_claim', interval '1 hour') >= 120 then return 'limited'; end if;
  perform public.social_hit(me, 'khatm_claim');
  insert into public.group_khatm_juz (khatm_id, juz, user_id) values (k.id, p_juz, me)
  on conflict (khatm_id, juz) do nothing;
  select j.user_id into holder from public.group_khatm_juz j where j.khatm_id = k.id and j.juz = p_juz;
  return case when holder = me then 'ok' else 'taken' end;
end;
$$;

-- A member hands back a juz they took and have not read.
create or replace function public.release_khatm_juz(p_khatm uuid, p_juz int)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  k public.group_khatms;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  k := public.group_khatm_lock(p_khatm);
  if k.id is null or public.social_role(k.group_id, me) is null then return 'forbidden'; end if;
  delete from public.group_khatm_juz j where j.khatm_id = k.id and j.juz = p_juz and j.user_id = me and j.done_at is null;
  return case when found then 'ok' else 'none' end;
end;
$$;

-- Owner or admin gives a juz not yet read to a member, or (p_who null) reopens it.
create or replace function public.assign_khatm_juz(p_khatm uuid, p_juz int, p_who uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  k public.group_khatms;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  k := public.group_khatm_lock(p_khatm);
  if k.id is null or not public.social_staff(k.group_id, me) then return 'forbidden'; end if;
  if p_juz is null or p_juz not between 1 and 30 then return 'bad'; end if;
  if p_who is not null and public.social_role(k.group_id, p_who) is null then return 'bad'; end if;
  if exists (select 1 from public.group_khatm_juz j where j.khatm_id = k.id and j.juz = p_juz and j.done_at is not null) then
    return 'done';
  end if;
  delete from public.group_khatm_juz j where j.khatm_id = k.id and j.juz = p_juz;
  if p_who is not null then
    insert into public.group_khatm_juz (khatm_id, juz, user_id) values (k.id, p_juz, p_who);
  end if;
  return 'ok';
end;
$$;

-- Owner or admin shares out every open juz, evenly: each goes to whoever holds
-- the fewest so far (longest-standing first). In a class the students read;
-- with no students yet, its teachers do.
create or replace function public.share_out_khatm(p_khatm uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  k public.group_khatms;
  is_class boolean;
  students boolean;
  j int;
  pick uuid;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  k := public.group_khatm_lock(p_khatm);
  if k.id is null or not public.social_staff(k.group_id, me) then return 'forbidden'; end if;
  select g.kind = 'class' into is_class from public.groups g where g.id = k.group_id;
  students := is_class and exists (select 1 from public.group_members m where m.group_id = k.group_id and m.role = 'member');
  for j in 1..30 loop
    if not exists (select 1 from public.group_khatm_juz x where x.khatm_id = k.id and x.juz = j) then
      select m.user_id into pick
      from public.group_members m
      where m.group_id = k.group_id and (not students or m.role = 'member')
      order by (select count(*) from public.group_khatm_juz x where x.khatm_id = k.id and x.user_id = m.user_id), m.joined_at, m.user_id
      limit 1;
      insert into public.group_khatm_juz (khatm_id, juz, user_id) values (k.id, j, pick);
    end if;
  end loop;
  return 'ok';
end;
$$;

-- A member marks their own juz read, or not read again while the khatm is open.
-- The thirtieth completes the khatm: 'complete'.
create or replace function public.set_khatm_juz_done(p_khatm uuid, p_juz int, p_done boolean)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  k public.group_khatms;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  k := public.group_khatm_lock(p_khatm);
  if k.id is null or public.social_role(k.group_id, me) is null then return 'forbidden'; end if;
  update public.group_khatm_juz j set done_at = case when coalesce(p_done, true) then coalesce(j.done_at, now()) end
  where j.khatm_id = k.id and j.juz = p_juz and j.user_id = me;
  if not found then return 'none'; end if;
  if (select count(*) from public.group_khatm_juz j where j.khatm_id = k.id and j.done_at is not null) = 30 then
    update public.group_khatms set completed_at = now() where id = k.id;
    return 'complete';
  end if;
  return 'ok';
end;
$$;

-- ---------------------------------------------------------------------------
-- The board, for the group's members: how many the group has completed, the
-- open khatm with each taken juz, and the last one completed (for the moment
-- a member sees once). A name goes with a juz only when the viewer may see
-- that member (a class may hide classmates), they are still in the group, and
-- neither has blocked the other; otherwise the juz shows as taken or read by
-- someone. Null for a non-member.

create or replace function public.group_khatm_view(p_group uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  k public.group_khatms;
  last public.group_khatms;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if public.social_role(p_group, me) is null then return null; end if;
  select * into k from public.group_khatms x where x.group_id = p_group and x.completed_at is null;
  select * into last from public.group_khatms x where x.group_id = p_group and x.completed_at is not null
    order by x.completed_at desc limit 1;
  return jsonb_build_object(
    'count', (select count(*) from public.group_khatms x where x.group_id = p_group and x.completed_at is not null),
    'staff', public.social_staff(p_group, me),
    'open', case when k.id is not null then jsonb_build_object(
      'id', k.id, 'title', k.title, 'finish_by', k.finish_by, 'started_day', k.started_at::date,
      'juz', coalesce((
        select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'juz', j.juz,
          'done', j.done_at is not null,
          'mine', j.user_id = me,
          'who', case when public.social_sees_member(p_group, me, j.user_id) and not public.social_blocked(me, j.user_id)
                   then public.social_card(j.user_id) end)) order by j.juz)
        from public.group_khatm_juz j where j.khatm_id = k.id), '[]'::jsonb)) end,
    'last', case when last.id is not null then jsonb_build_object(
      'id', last.id, 'title', last.title, 'completed_day', last.completed_at::date,
      'mine', (select count(*) from public.group_khatm_juz j where j.khatm_id = last.id and j.user_id = me)) end);
end;
$$;

-- ---------------------------------------------------------------------------
-- Who is banned from a group, for its owner and admins (so they can unban).
-- Null for anyone else.

create or replace function public.group_bans(p_group uuid)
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
  if not public.social_staff(p_group, me) then return null; end if;
  return coalesce((
    select jsonb_agg(public.social_card(b.user_id) order by p.display_name, p.id)
    from public.group_bans b join public.profiles p on p.id = b.user_id
    where b.group_id = p_group), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Who may call what, as in the social migration: nothing by default, then the
-- functions the app calls to signed-in people only.

do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in (
        'group_khatm_member_gone', 'group_khatm_lock', 'start_group_khatm', 'end_group_khatm', 'claim_khatm_juz',
        'release_khatm_juz', 'assign_khatm_juz', 'share_out_khatm', 'set_khatm_juz_done', 'group_khatm_view', 'group_bans')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname not in ('group_khatm_member_gone', 'group_khatm_lock') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end;
$$;
