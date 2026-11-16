-- Hudhud accounts: profiles, the signup trigger, handle checks and account deletion.
--
-- Run once, as a whole, in the Supabase SQL editor (or `supabase db push`).
-- It is written to be safe to run again: every object is created with
-- "if not exists" / "or replace", and policies and triggers are dropped before
-- they are made.
--
-- What is stored: a display name, a handle and an avatar colour. No email,
-- no progress, no ratings. The handle rules are mirrored in src/lib/account.ts
-- (handleProblem, RESERVED_HANDLES); change both together.

-- ---------------------------------------------------------------------------
-- Handle rules

create or replace function public.reserved_handles()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'admin', 'administrator', 'root', 'system', 'support', 'help', 'staff', 'team',
    'official', 'moderator', 'mod', 'hudhud', 'hudhudapp', 'hifz', 'hifzapp', 'quran',
    'allah', 'api', 'app', 'auth', 'account', 'settings', 'friends', 'friend', 'groups',
    'group', 'leaderboard', 'me', 'you', 'null', 'undefined', 'anonymous', 'everyone', 'deleted'
  ]::text[];
$$;

-- 3 to 20 characters of a-z, 0-9 and _, starting with a letter, not ending with _, not reserved.
create or replace function public.is_valid_handle(candidate text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select candidate is not null
    and candidate ~ '^[a-z][a-z0-9_]{1,18}[a-z0-9]$'
    and not (candidate = any (public.reserved_handles()));
$$;

-- The handle check runs as whoever writes a profile, so signed-in people need it; nobody signed out does.
revoke execute on function public.reserved_handles() from public, anon;
revoke execute on function public.is_valid_handle(text) from public, anon;
grant execute on function public.reserved_handles() to authenticated, service_role;
grant execute on function public.is_valid_handle(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Profiles

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 40),
  handle text not null unique check (public.is_valid_handle(handle)),
  avatar smallint not null default 0 check (avatar between 0 and 4),
  created_at timestamptz not null default now()
);

comment on table public.profiles is 'Public profile of each account: what other signed-in people may see.';

alter table public.profiles enable row level security;

-- Nobody signed out sees anything. Signed in, people may read these columns
-- (all of them are public by design) and may change only their own name,
-- handle and avatar. Rows are made by the signup trigger and removed with the
-- auth user, so there is no insert or delete grant at all.
revoke all on table public.profiles from anon, authenticated, public;
grant select (id, display_name, handle, avatar, created_at) on table public.profiles to authenticated;
grant update (display_name, handle, avatar) on table public.profiles to authenticated;

drop policy if exists "Signed-in people can read profiles" on public.profiles;
create policy "Signed-in people can read profiles"
  on public.profiles for select
  to authenticated
  using (true);

drop policy if exists "People can update their own profile" on public.profiles;
create policy "People can update their own profile"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- ---------------------------------------------------------------------------
-- A profile for every new account

-- A free handle made from the name the provider gave (ASCII letters and digits
-- only), else "reciter", plus four digits: "maryam4821", "reciter0193".
create or replace function public.default_handle(name text)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  base text := lower(regexp_replace(coalesce(name, ''), '[^A-Za-z0-9]+', '', 'g'));
  candidate text;
begin
  base := regexp_replace(base, '^[0-9]+', '');
  if char_length(base) < 2 then
    base := 'reciter';
  end if;
  base := left(base, 14);
  for i in 1..25 loop
    candidate := base || lpad(floor(random() * 10000)::int::text, 4, '0');
    if public.is_valid_handle(candidate)
      and not exists (select 1 from public.profiles p where p.handle = candidate) then
      return candidate;
    end if;
  end loop;
  -- Practically unreachable: 25 collisions in a row.
  return 'r' || left(replace(gen_random_uuid()::text, '-', ''), 18);
end;
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  name text := left(btrim(coalesce(
    new.raw_user_meta_data ->> 'full_name',
    new.raw_user_meta_data ->> 'name',
    ''
  )), 40);
begin
  insert into public.profiles (id, display_name, handle)
  values (new.id, name, public.default_handle(name))
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Only the trigger calls these.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.default_handle(text) from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Anyone who signed in before this file was run gets a profile now, one at a
-- time so each default handle sees the ones made before it.
do $$
declare
  u record;
  name text;
begin
  for u in
    select au.id, au.raw_user_meta_data from auth.users au
    where not exists (select 1 from public.profiles p where p.id = au.id)
  loop
    name := left(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', '')), 40);
    insert into public.profiles (id, display_name, handle)
    values (u.id, name, public.default_handle(name))
    on conflict (id) do nothing;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Is a handle free? Runs as the caller, so it sees only what they may see.

create or replace function public.handle_available(candidate text)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select public.is_valid_handle(candidate)
    and not exists (select 1 from public.profiles p where p.handle = candidate);
$$;

revoke execute on function public.handle_available(text) from public, anon;
grant execute on function public.handle_available(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Delete my account (Apple requires deletion in the app). Removes the caller's
-- auth user; their profile (and later their friends, groups and scores, which
-- reference profiles with "on delete cascade") goes with it.

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  delete from auth.users where id = me;
end;
$$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ---------------------------------------------------------------------------
-- Next steps (not created yet). Everything social references profiles(id)
-- with "on delete cascade", so deleting an account removes it everywhere, and
-- every table gets RLS keyed on (select auth.uid()). Sketch:
--
--   friendships (
--     requester uuid references public.profiles (id) on delete cascade,
--     addressee uuid references public.profiles (id) on delete cascade,
--     status text check (status in ('pending', 'accepted')),
--     created_at timestamptz default now(),
--     primary key (requester, addressee),
--     check (requester <> addressee)
--   )  -- readable by either party; insert as requester; update by addressee.
--
--   groups (id uuid primary key default gen_random_uuid(),
--           name text, owner uuid references public.profiles (id) on delete cascade, created_at)
--   group_members (group_id uuid references public.groups (id) on delete cascade,
--                  member uuid references public.profiles (id) on delete cascade,
--                  role text check (role in ('owner', 'member')), joined_at,
--                  primary key (group_id, member))  -- readable by fellow members.
--
--   daily_scores (member uuid references public.profiles (id) on delete cascade,
--                 day date, streak int, noor int, primary key (member, day))
--     -- written only by the member, and only a summary they chose to share;
--     -- read by friends and fellow group members. Leaderboards are views over it.
