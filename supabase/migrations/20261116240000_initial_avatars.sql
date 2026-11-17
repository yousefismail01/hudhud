-- The default avatar becomes an initial on a coloured circle.
--
-- `profiles.avatar` keeps its numbers: 0 to 5 are the six illustrated avatars,
-- as before. 6 to 11 are new: the person's initial in white on a flat colour,
--    6 blue, 7 purple, 8 magenta, 9 teal, 10 amber, 11 coral
-- (drawn by the app: `AVATAR_COLOURS` in src/lib/avatar.ts, in this order;
-- append, never reorder). The app draws the letter from the name; nothing new
-- is stored.
--
-- Run once, as a whole, in the Supabase SQL editor, after every earlier file.
-- Safe to run again.
--
-- What it changes for people who already have a profile: anyone still on
-- avatar 0 is moved to a colour, ONCE. There is no record of whether 0 was
-- chosen or only never changed (it was the default), and so far there are only
-- test accounts. The move happens only while the old 0-to-5 check is still on
-- the table; this file then replaces that check, so running it again moves
-- nobody, and someone who later picks illustrated avatar 0 keeps it.

-- The colour a profile starts on, from its id: the same every time, varied
-- across people. Blue is three of eight, as the commonest in the reference.
create or replace function public.default_avatar(who uuid)
returns smallint
language sql
immutable
set search_path = ''
as $$
  select (array[6, 6, 6, 7, 8, 9, 10, 11])[1 + (get_byte(decode(md5(who::text), 'hex'), 0) % 8)]::smallint;
$$;

revoke execute on function public.default_avatar(uuid) from public, anon;
grant execute on function public.default_avatar(uuid) to authenticated, service_role;

do $$
begin
  if exists (
    select 1 from pg_constraint c
    where c.conrelid = 'public.profiles'::regclass and c.conname = 'profiles_avatar_check'
      and pg_get_constraintdef(c.oid) not like '%11%'
  ) then
    alter table public.profiles drop constraint profiles_avatar_check;
    -- The one-time move off the old default.
    update public.profiles set avatar = public.default_avatar(id) where avatar = 0;
    alter table public.profiles add constraint profiles_avatar_check check (avatar between 0 and 11);
  elsif not exists (
    select 1 from pg_constraint c
    where c.conrelid = 'public.profiles'::regclass and c.conname = 'profiles_avatar_check'
  ) then
    alter table public.profiles add constraint profiles_avatar_check check (avatar between 0 and 11);
  end if;
end $$;

-- A new profile starts on its colour. A trigger on the table rather than a
-- change to the sign-up trigger, so it holds whoever makes the row. (Rows are
-- only ever made by sign-up; people change their avatar by update, which this
-- does not touch, so illustrated avatar 0 can still be chosen.)
create or replace function public.profiles_start_avatar()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.avatar = 0 then
    new.avatar := public.default_avatar(new.id);
  end if;
  return new;
end;
$$;

revoke execute on function public.profiles_start_avatar() from public, anon, authenticated;

drop trigger if exists profiles_start_avatar on public.profiles;
create trigger profiles_start_avatar
  before insert on public.profiles
  for each row execute function public.profiles_start_avatar();
