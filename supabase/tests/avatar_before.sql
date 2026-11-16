-- Before 20261116240000_initial_avatars.sql is applied: people from the time
-- when avatars were the six illustrated ones. One never changed hers (0, the old
-- default); one chose illustrated avatar 3.
insert into auth.users (id, raw_user_meta_data)
select gen_random_uuid(), jsonb_build_object('name', n) from unnest(array['av_zero', 'av_art']) n;
update public.profiles p set avatar = 3
from auth.users u where u.id = p.id and u.raw_user_meta_data ->> 'name' = 'av_art';
