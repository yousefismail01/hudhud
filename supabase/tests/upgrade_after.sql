-- After the first run of 20261116140000_private_progress.sql: what each old row
-- always showed (totals, goal, noor, level: bits 32 and 64) is on; the five old bits are as they were.
select case when got = want then 'upgrade passed: ' else 'upgrade FAIL: ' end || name || ' ' || got || ' want ' || want
from (
  select u.raw_user_meta_data ->> 'name' as name,
    s.friends_show || ',' || s.groups_show || ',' || s.classes_show as got,
    case u.raw_user_meta_data ->> 'name' when 'old_all' then '127,119,99' when 'old_some' then '102,98,97' else '96,96,96' end as want
  from public.share_settings s join auth.users u on u.id = s.user_id
  where u.raw_user_meta_data ->> 'name' like 'old_%'
) rows order by name;

-- Since the upgrade, one of them makes everything private.
update public.share_settings s set friends_show = 0, groups_show = 0, classes_show = 0
from auth.users u where u.id = s.user_id and u.raw_user_meta_data ->> 'name' = 'old_all';
