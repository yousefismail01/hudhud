-- Profile photos are gone (owner's decision, 2026-11-18). The app no longer
-- shows, picks or uploads them. This deletes every stored one and makes sure
-- none can be added again: app versions up to 1.0.6 still offer the picker, and
-- what they send is refused.
--
--   * Every row of `profile_photos` is deleted, so no view hands out a photo.
--   * Every object in the `avatars` bucket is deleted. On the hosted project,
--     empty the bucket from the dashboard first (Storage → avatars → Empty
--     bucket): that removes the files themselves, which a SQL delete leaves behind.
--   * The insert and update policies are dropped: Storage refuses an upload.
--   * `set_profile_photo()` shows nothing whatever is uploaded.
--
-- Tables, functions and the bucket stay, empty and inert, so nothing that reads
-- them breaks. Safe to run twice.

delete from public.profile_photos;

do $$
begin
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects o where o.bucket_id = 'avatars';
  perform set_config('storage.allow_delete_query', 'false', true);
end;
$$;

drop policy if exists "Avatars: add your own" on storage.objects;
drop policy if exists "Avatars: replace your own" on storage.objects;

-- What older apps call after uploading: there is no photo to show, ever.
create or replace function public.set_profile_photo()
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  return null;
end;
$$;
