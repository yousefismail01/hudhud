-- Before 20261116140000_private_progress.sql is applied: three people who
-- already share, under the old five bits. Removed again by upgrade_again.sql.
insert into auth.users (id, raw_user_meta_data)
select gen_random_uuid(), jsonb_build_object('name', n) from unnest(array['old_all', 'old_some', 'old_none']) n;

insert into public.share_settings (user_id, friends_show, groups_show, classes_show)
select u.id,
  case u.raw_user_meta_data ->> 'name' when 'old_all' then 31 when 'old_some' then 6 else 0 end,
  case u.raw_user_meta_data ->> 'name' when 'old_all' then 23 when 'old_some' then 2 else 0 end,
  case u.raw_user_meta_data ->> 'name' when 'old_all' then 3 when 'old_some' then 1 else 0 end
from auth.users u where u.raw_user_meta_data ->> 'name' like 'old_%';
