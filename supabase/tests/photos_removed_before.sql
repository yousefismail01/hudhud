-- Before 20261118100000_remove_photos.sql: two friends, one with a photo shown
-- (an object in the bucket and its row), as the hosted project has them.
-- photo_test.sql ends with Storage refusing every delete: put Storage's own rule back.
create or replace function storage.protect_delete() returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('storage.allow_delete_query', true), 'false') != 'true' then
    raise exception 'Direct deletion from storage tables is not allowed. Use the Storage API instead.' using errcode = '42501';
  end if;
  return null;
end $$;
insert into auth.users (id, raw_user_meta_data)
select gen_random_uuid(), jsonb_build_object('name', n) from unnest(array['rp_alice', 'rp_bob']) n;
insert into test.ids (name, id) select u.raw_user_meta_data ->> 'name', u.id from auth.users u
  where u.raw_user_meta_data ->> 'name' like 'rp_%' on conflict (name) do update set id = excluded.id;
insert into public.share_settings (user_id) select id from test.ids where name like 'rp_%' on conflict do nothing;
insert into public.friendships (low, high)
select least(test.id('rp_alice'), test.id('rp_bob')), greatest(test.id('rp_alice'), test.id('rp_bob'));
insert into storage.objects (bucket_id, name, owner_id) values ('avatars', public.photo_path(test.id('rp_alice')), test.id('rp_alice')::text)
  on conflict (bucket_id, name) do nothing;
insert into public.profile_photos (user_id, version) values (test.id('rp_alice'), 1) on conflict (user_id) do nothing;
