-- After running the migration a second time: nothing a person turned off came back on.
select case when got = want then 'rerun passed: ' else 'rerun FAIL: ' end || name || ' ' || got || ' want ' || want
from (
  select u.raw_user_meta_data ->> 'name' as name,
    s.friends_show || ',' || s.groups_show || ',' || s.classes_show as got,
    case u.raw_user_meta_data ->> 'name' when 'old_all' then '0,0,0' when 'old_some' then '102,98,97' else '96,96,96' end as want
  from public.share_settings s join auth.users u on u.id = s.user_id
  where u.raw_user_meta_data ->> 'name' like 'old_%'
) rows order by name;

select case when (select count(*) from pg_constraint c where c.conrelid = 'public.share_settings'::regclass and c.contype = 'c') = 3
  then 'rerun passed: three checks on share_settings' else 'rerun FAIL: checks on share_settings' end;

delete from auth.users where raw_user_meta_data ->> 'name' like 'old_%';
