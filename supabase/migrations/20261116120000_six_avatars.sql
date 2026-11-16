-- Avatars are now six drawn pictures (0 to 5) instead of five colours (0 to 4).
-- Numbers already saved keep their meaning; only the upper bound grows.
-- The first migration's inline check has Postgres's default name.

alter table public.profiles drop constraint if exists profiles_avatar_check;
alter table public.profiles add constraint profiles_avatar_check check (avatar between 0 and 5);
