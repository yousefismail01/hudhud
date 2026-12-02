-- Before 20261202100000_activity_devices.sql is applied: someone who already shares, with two days already uploaded
-- under the old highest-value rule (today, and ten days back). activity_devices_test.sql checks what became of them.
insert into auth.users (id, raw_user_meta_data) values (gen_random_uuid(), jsonb_build_object('name', 'ad_old'));
insert into public.share_settings (user_id, since)
select u.id, current_date - 20 from auth.users u where u.raw_user_meta_data ->> 'name' = 'ad_old';
insert into public.daily_activity (user_id, day, minutes, noor, sections_new, read_lines, recited)
select u.id, d.day, d.minutes, d.noor, d.sections, 0, true
from auth.users u
cross join (values (current_date, 20, 50, 2), (current_date - 10, 15, 60, 3)) as d (day, minutes, noor, sections)
where u.raw_user_meta_data ->> 'name' = 'ad_old';
