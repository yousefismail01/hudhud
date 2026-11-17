-- Lighter days, for a student's teachers.
--
-- A reciter may turn on "Lighter days" for travel or illness. Their friends
-- already see an unrecited lighter day as a rest day (the summary's `today`),
-- but a class's teachers work out "absent" from the days a student's app
-- uploaded, which knew nothing of it: a student on lighter days was called
-- absent after four days.
--
-- What goes up is the least that lets a teacher's page be right: the first day
-- and the day after the last of the student's current (or just ended) pause.
-- Two dates, nothing about why. The start is needed as well as the end: without
-- it the days recited before the pause could not be told from the lighter days,
-- and the week after a pause would count them as missed.
--
--   * Kept in teacher_detail, the row that exists only while the caller is a
--     student in a class and shares: put_summary deletes that row when they are
--     no longer a student, stop_sharing and delete_my_account delete it too.
--     Someone who is in no class uploads nothing (the app does not send it,
--     and this function keeps nothing for them).
--   * Read only by a class's owner and admins, for their students, inside the
--     `teacher` object group_view already gives them and no one else. Friends,
--     group members, classmates and other classes' teachers get nothing new.
--     The student reads their own row, as before.
--
-- Safe to run again. Needs the social migration; runs before or after any
-- other file that patches group_view where it stands (profile photos).

alter table public.teacher_detail add column if not exists pause_from date;
alter table public.teacher_detail add column if not exists pause_until date;
alter table public.teacher_detail drop constraint if exists teacher_detail_pause_check;
alter table public.teacher_detail add constraint teacher_detail_pause_check check (
  (pause_from is null and pause_until is null)
  or (pause_from is not null and pause_until is not null and pause_until > pause_from and pause_until - pause_from <= 21));
comment on column public.teacher_detail.pause_from is 'Lighter days: the first day of the student''s current or last pause. Seen by their teachers only.';
comment on column public.teacher_detail.pause_until is 'Lighter days: the day after the last. Never more than 21 days after pause_from.';

-- The caller's lighter days, or none (both null). Kept only on the teacher
-- detail row put_summary made, so only for a sharing student of a class:
-- 'none' otherwise, and nothing is stored. A pause is at most 21 days, begins
-- no later than tomorrow (time zones), and one that ended more than two weeks
-- ago is of no use to a weekly report: 'bad'.
create or replace function public.put_pause(p_from date default null, p_until date default null)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if not public.social_shares(me) then return 'sharing_off'; end if;
  if (p_from is null) <> (p_until is null) then return 'bad'; end if;
  if p_from is not null and (
       p_until <= p_from or p_until - p_from > 21
       or p_from > current_date + 1 or p_until < current_date - 15) then
    return 'bad';
  end if;
  update public.teacher_detail set pause_from = p_from, pause_until = p_until
  where user_id = me
    and exists (
      select 1 from public.group_members m join public.groups g on g.id = m.group_id
      where m.user_id = me and m.role = 'member' and g.kind = 'class');
  if not found then return 'none'; end if;
  return 'ok';
end;
$$;

revoke execute on function public.put_pause(date, date) from public, anon, authenticated;
grant execute on function public.put_pause(date, date) to service_role, authenticated;

-- group_view: the two days go in the `teacher` object, which only a class's
-- staff are given and only for its students. Patched where it stands (one line
-- of the live definition), so every earlier patch of the view is kept. Not to
-- a blocked pair, as with the summary.
do $$
declare
  def text;
  old_line text;
  new_line text;
begin
  def := pg_get_functiondef('public.group_view(uuid)'::regprocedure);
  old_line := $s$'last_check', (select max(k.day) from public.checks k where k.class_id = g.id and k.student_id = m.user_id))$s$;
  new_line := $s$'pause_from', (select t.pause_from from public.teacher_detail t where t.user_id = m.user_id and not public.social_blocked(me, m.user_id)),
              'pause_until', (select t.pause_until from public.teacher_detail t where t.user_id = m.user_id and not public.social_blocked(me, m.user_id)),
              $s$ || old_line;
  if position($s$'pause_from'$s$ in def) = 0 then
    if position(old_line in def) = 0 then
      raise exception 'group_view no longer has the line lighter days are added at';
    end if;
    execute replace(def, old_line, new_line);
  end if;
end $$;
