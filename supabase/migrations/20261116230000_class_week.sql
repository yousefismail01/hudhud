-- A class's last two weeks, day by day, for its teachers' weekly report.
--
-- group_view already gives a teacher each student's summary, weak sections and
-- counts over 7 and 30 days; the report also compares this week with the one
-- before, so it needs the days themselves. This returns, for each student of
-- a class, the days of activity their app has uploaded in the last 14 days
-- (recited or not, minutes, sections newly kept), and the server's date so
-- the phone cuts the weeks where the server would.
--
-- Only a class's owner and admins (its teachers and assistants) get anything:
-- null for a student, a classmate, a teacher of another class, someone removed,
-- and for a group that is not a class. Nothing new is stored. A student who
-- turned sharing off has no rows (stop_sharing deletes them), and a blocked
-- pair see nothing of each other, as in group_view.
--
-- Safe to run again. Needs the social migration.

create or replace function public.class_week(p_class uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if not public.social_staff(p_class, me) or not public.social_is_class(p_class) then return null; end if;
  return jsonb_build_object(
    'today', current_date,
    'students', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.user_id,
        'days', case when public.social_blocked(me, m.user_id) then '[]'::jsonb else coalesce((
          select jsonb_agg(jsonb_build_object('day', a.day, 'recited', a.recited, 'minutes', a.minutes, 'sections', a.sections_new) order by a.day)
          from public.daily_activity a
          where a.user_id = m.user_id and a.day > current_date - 14 and a.day <= current_date + 1), '[]'::jsonb) end)
        order by m.user_id)
      from public.group_members m
      where m.group_id = p_class and m.role = 'member'), '[]'::jsonb));
end;
$$;

revoke execute on function public.class_week(uuid) from public, anon, authenticated;
grant execute on function public.class_week(uuid) to service_role, authenticated;
