-- Profile photos: a person may put a photo of their own in place of the six
-- drawn avatars. The six stay the default, and stay what a class sees.
--
-- Run once, as a whole, in the Supabase SQL editor, after every earlier file
-- (it changes friends_view and group_view as they stand). Safe to run again.
-- It creates the Storage bucket itself: there is no dashboard step.
--
-- The rules:
--   * One object per person, `avatars/<user id>/photo.jpg`, JPEG, at most
--     200 KB (the bucket refuses anything else). A new photo replaces the old
--     one at the same path; nothing accumulates.
--   * The bucket is private. Each person may write, replace and delete only
--     their own object. The bytes can be read by the person, their friends and
--     the members of a plain group they share: never by anyone else, never by
--     a blocked pair, and never by classmates or teachers through a class.
--   * `profile_photos` says a person has a photo and which version (a number
--     that changes with each upload, so apps know when to fetch again). No row
--     means the drawn avatar, and nobody can read the object: deleting the row
--     is what takes a photo down.
--   * The views hand out the version only where the photo may be seen:
--     friends in friends_view, members of a plain group in group_view. Requests,
--     the blocked list, find_profile and every class give the drawn avatar only.
--   * A reported photo: `select public.admin_clear_photo('their_handle');` in
--     the SQL editor puts the person back on their drawn avatar.

-- ---------------------------------------------------------------------------
-- The bucket

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 204800, array['image/jpeg'])
on conflict (id) do update
  set public = false, file_size_limit = 204800, allowed_mime_types = array['image/jpeg'];

-- ---------------------------------------------------------------------------
-- Who has a photo

create table if not exists public.profile_photos (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  version bigint not null check (version > 0),
  updated_at timestamptz not null default now()
);

comment on table public.profile_photos is
  'A row means the person shows a photo of their own (Storage: avatars/<user id>/photo.jpg). Written only by set_profile_photo.';

alter table public.profile_photos enable row level security;
revoke all on table public.profile_photos from anon, authenticated, public;
-- One reads one's own row; everyone else's comes through the views, per audience.
grant select on table public.profile_photos to authenticated;
drop policy if exists "People see their own photo row" on public.profile_photos;
create policy "People see their own photo row" on public.profile_photos for select to authenticated
  using ((select auth.uid()) = user_id);

create or replace function public.photo_path(who uuid)
returns text
language sql
immutable
set search_path = ''
as $$ select who::text || '/photo.jpg'; $$;

-- May `viewer` see `target`'s photo? Oneself; a friend; a fellow member of a
-- plain group. Not a blocked pair, and a class never counts.
create or replace function public.social_sees_photo(viewer uuid, target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select viewer is not null
    and exists (select 1 from public.profile_photos p where p.user_id = target)
    and (viewer = target
      or (not public.social_blocked(viewer, target)
        and (public.social_friends(viewer, target)
          or exists (select 1 from public.group_members a
                     join public.group_members b on b.group_id = a.group_id
                     join public.groups g on g.id = a.group_id
                     where a.user_id = viewer and b.user_id = target and g.kind = 'group'))));
$$;

-- For the Storage policy: may the caller read the object with this name?
create or replace function public.i_can_see_photo(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profile_photos p
    where public.photo_path(p.user_id) = object_name
      and public.social_sees_photo(auth.uid(), p.user_id));
$$;

-- The card with the photo's version, for audiences that may see it.
create or replace function public.social_photo_card(who uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select public.social_card(who)
    || coalesce((select jsonb_build_object('photo', p.version) from public.profile_photos p where p.user_id = who), '{}'::jsonb);
$$;

-- Internal: take the object's row out of Storage. Storage refuses direct
-- deletes unless told otherwise, and may not let this role delete at all; a
-- failure is swallowed, because the photo row is what hides a photo and the app
-- removes the file through the Storage API first. What is left behind then is
-- an object nobody can read, to delete in the dashboard (Storage > avatars).
create or replace function public.social_drop_photo_object(who uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects o where o.bucket_id = 'avatars' and o.name = public.photo_path(who);
  perform set_config('storage.allow_delete_query', 'false', true);
exception when others then
  null;
end;
$$;

-- After uploading avatars/<me>/photo.jpg: show it. Returns the new version, or
-- null when there is no such object (nothing was uploaded). 20 changes a day.
create or replace function public.set_profile_photo()
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  v bigint;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'avatars' and o.name = public.photo_path(me)) then
    return null;
  end if;
  if public.social_hits(me, 'photo', interval '1 day') >= 20 then
    raise exception 'Too many tries' using errcode = '54000';
  end if;
  perform public.social_hit(me, 'photo');
  insert into public.profile_photos as p (user_id, version)
  values (me, floor(extract(epoch from clock_timestamp()))::bigint)
  on conflict (user_id) do update
    set version = greatest(p.version + 1, excluded.version), updated_at = now()
  returning p.version into v;
  return v;
end;
$$;

-- Back to the drawn avatar. The app deletes the file through the Storage API
-- first; this takes the row away (so nobody can read it) and tries the object too.
create or replace function public.remove_profile_photo()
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
  delete from public.profile_photos p where p.user_id = me;
  perform public.social_drop_photo_object(me);
end;
$$;

-- For the owner, from the SQL editor, after a report:
--   select public.admin_clear_photo('their_handle');
-- The person is back on their drawn avatar at once (they may upload another;
-- block or delete the account if they persist). Answers 'cleared', 'no photo'
-- or 'no such handle'. Not callable through the API by anyone signed in.
create or replace function public.admin_clear_photo(p_handle text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_who uuid;
  had boolean;
begin
  select p.id into v_who from public.profiles p where p.handle = lower(btrim(coalesce(p_handle, '')));
  if v_who is null then return 'no such handle'; end if;
  delete from public.profile_photos p where p.user_id = v_who returning true into had;
  perform public.social_drop_photo_object(v_who);
  return case when had then 'cleared' else 'no photo' end;
end;
$$;

-- Deleting the account takes the photo with it.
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
  perform public.social_drop_photo_object(me);
  delete from auth.users where id = me;
end;
$$;

-- ---------------------------------------------------------------------------
-- Storage policies: one's own object to write; the audience above to read.

drop policy if exists "Avatars: read your own" on storage.objects;
create policy "Avatars: read your own" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and name = public.photo_path((select auth.uid())));

drop policy if exists "Avatars: add your own" on storage.objects;
create policy "Avatars: add your own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and name = public.photo_path((select auth.uid())));

drop policy if exists "Avatars: replace your own" on storage.objects;
create policy "Avatars: replace your own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and name = public.photo_path((select auth.uid())))
  with check (bucket_id = 'avatars' and name = public.photo_path((select auth.uid())));

drop policy if exists "Avatars: delete your own" on storage.objects;
create policy "Avatars: delete your own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and name = public.photo_path((select auth.uid())));

drop policy if exists "Avatars: friends and group members read" on storage.objects;
create policy "Avatars: friends and group members read" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and public.i_can_see_photo(name));

-- ---------------------------------------------------------------------------
-- The views. friends_view and group_view are changed where they stand, not
-- written out again, so that this file and any other that changes them can be
-- run in either order: the one line that makes a member's or a friend's card
-- is swapped for one that adds the photo where it may be seen. If that line is
-- no longer there (a later file rewrote the view from an older copy), this
-- stops with an error instead of leaving photos silently off.

do $$
declare
  def text;
  old_line text;
  new_line text;
begin
  -- Friends: the photo. (Requests and the blocked list keep the drawn avatar.)
  def := pg_get_functiondef('public.friends_view(text)'::regprocedure);
  old_line := $s$'profile', public.social_card(o.id),$s$;
  new_line := $s$'profile', public.social_photo_card(o.id),$s$;
  if position(new_line in def) = 0 then
    if position(old_line in def) = 0 then
      raise exception 'friends_view no longer has the line profile photos are added at';
    end if;
    execute replace(def, old_line, new_line);
  end if;

  -- Groups: the photo in a plain group, to people not blocked. A class: never.
  def := pg_get_functiondef('public.group_view(uuid)'::regprocedure);
  old_line := $s$'profile', public.social_card(m.user_id),$s$;
  new_line := $s$'profile', case when g.kind = 'group' and not public.social_blocked(me, m.user_id) then public.social_photo_card(m.user_id) else public.social_card(m.user_id) end,$s$;
  if position(new_line in def) = 0 then
    if position(old_line in def) = 0 then
      raise exception 'group_view no longer has the line profile photos are added at';
    end if;
    execute replace(def, old_line, new_line);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Reports: "photo" is a reason.

-- A fault found on the way: reports keep `target_user ... on delete set null`
-- beside a check that a target is set, so a person who had been reported could
-- not delete their account (the delete failed on the check). report() already
-- insists on exactly one target, and target_name keeps who it was about, so the
-- check goes and a report outlives the account.
alter table public.reports drop constraint if exists reports_check;

alter table public.reports drop constraint if exists reports_reason_check;
alter table public.reports add constraint reports_reason_check
  check (reason in ('name', 'photo', 'harassment', 'spam', 'impersonation', 'child_safety', 'other'));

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
  if p_reason not in ('name', 'photo', 'harassment', 'spam', 'impersonation', 'child_safety', 'other') then return 'bad'; end if;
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
-- Who may call what.

do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('photo_path', 'social_sees_photo', 'i_can_see_photo', 'social_photo_card', 'social_drop_photo_object',
                        'set_profile_photo', 'remove_profile_photo', 'admin_clear_photo', 'delete_my_account', 'report',
                        'friends_view', 'group_view')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname in (
        -- Called by the app.
        'set_profile_photo', 'remove_profile_photo', 'delete_my_account', 'report', 'friends_view', 'group_view',
        -- Used by the Storage policies, as the caller; they answer about the caller only.
        'photo_path', 'i_can_see_photo') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end;
$$;
