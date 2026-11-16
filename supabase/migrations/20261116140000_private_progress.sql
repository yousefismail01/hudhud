-- Keeping what is memorized private.
--
-- Until now a person could hide their map, streak, today, minutes and khatm,
-- but their sections kept, juz complete, goal, noor, level and last active day
-- were always shown. Two new bits put those under the person's control too,
-- per audience, and the definer functions withhold them:
--
--    1  map        per-juz counts and the passage map (their place on a path)
--    2  streak     streak, best streak, last active day, days-recited board
--    4  today
--    8  minutes
--   16  khatm
--   32  kept       sections kept, juz complete, goal, the sections board;
--                  the map (bit 1) is shown only when this is on as well
--   64  noor       noor, level, the noor board
--
-- With every bit off an audience sees a name, a handle and an avatar: nothing else.
-- The exception is unchanged: a class's teachers see their students in full.
--
-- Safe on a database that already has 20261116120000_social.sql, and safe to
-- run again. Existing share_settings rows keep their meaning: what was always
-- shown (totals, goal, noor, level) stays shown for them, because the upgrade
-- below turns the two new bits on once. One thing tightens: the last active day
-- now goes with the streak bit, so a row that hid the streak now hides it too.

-- ---------------------------------------------------------------------------
-- The columns take seven bits. The upgrade of existing rows runs only while the
-- old five-bit check is still there, so running this file again never turns a
-- bit back on that someone has since turned off.

do $$
begin
  if exists (
    select 1 from pg_constraint c
    where c.conrelid = 'public.share_settings'::regclass and c.contype = 'c'
      and pg_get_constraintdef(c.oid) like '%friends_show%' and pg_get_constraintdef(c.oid) like '%31%'
  ) then
    alter table public.share_settings drop constraint if exists share_settings_friends_show_check;
    alter table public.share_settings drop constraint if exists share_settings_groups_show_check;
    alter table public.share_settings drop constraint if exists share_settings_classes_show_check;
    -- What every sharer showed until now stays shown.
    update public.share_settings set
      friends_show = friends_show | 96,
      groups_show = groups_show | 96,
      classes_show = classes_show | 96;
    alter table public.share_settings add constraint share_settings_friends_show_check check (friends_show between 0 and 127);
    alter table public.share_settings add constraint share_settings_groups_show_check check (groups_show between 0 and 127);
    alter table public.share_settings add constraint share_settings_classes_show_check check (classes_show between 0 and 127);
  end if;
end $$;

alter table public.share_settings alter column friends_show set default 127;
alter table public.share_settings alter column groups_show set default 119;
alter table public.share_settings alter column classes_show set default 99;
comment on table public.share_settings is
  'A row means the reciter shares a summary. Bits: 1 map, 2 streak and last active, 4 today, 8 minutes, 16 khatm, 32 what is kept (totals, goal), 64 noor and level.';

-- Turn sharing on (or change what each audience sees). Null keeps.
create or replace function public.set_sharing(friends_show int default null, groups_show int default null, classes_show int default null)
returns public.share_settings
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  row public.share_settings;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if coalesce(friends_show, 0) not between 0 and 127 or coalesce(groups_show, 0) not between 0 and 127
     or coalesce(classes_show, 0) not between 0 and 127 then
    raise exception 'Bad visibility' using errcode = '22023';
  end if;
  insert into public.share_settings as s (user_id, friends_show, groups_show, classes_show)
  values (me, coalesce(friends_show, 127), coalesce(groups_show, 119), coalesce(classes_show, 99))
  on conflict (user_id) do update set
    friends_show = coalesce(set_sharing.friends_show, s.friends_show),
    groups_show = coalesce(set_sharing.groups_show, s.groups_show),
    classes_show = coalesce(set_sharing.classes_show, s.classes_show)
  returning * into row;
  return row;
end;
$$;

-- ---------------------------------------------------------------------------
-- A summary as one audience may see it. A null mask (no settings row) shows nothing.

create or replace function public.social_summary(who uuid, mask int)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'day', s.day,
    'noor', case when mask & 64 <> 0 then s.noor end,
    'level', case when mask & 64 <> 0 then s.noor / 500 + 1 end,
    'sections_kept', case when mask & 32 <> 0 then s.sections_kept end,
    'juz_complete', case when mask & 32 <> 0 then s.juz_complete end,
    'goal', case when mask & 32 <> 0 then s.goal end,
    'goal_juz', case when mask & 32 <> 0 then to_jsonb(s.goal_juz) end,
    'last_active', case when mask & 2 <> 0 then s.last_active end,
    -- The map says what is memorized, so it needs both its own bit and "kept".
    'juz_kept', case when mask & 33 = 33 then to_jsonb(s.juz_kept) end,
    'passages', case when mask & 33 = 33 then encode(s.passages, 'hex') end,
    'streak', case when mask & 2 <> 0 then s.streak end,
    'best_streak', case when mask & 2 <> 0 then s.best_streak end,
    'today', case when mask & 4 <> 0 then s.today end,
    'today_minutes', case when mask & 8 <> 0 then s.today_minutes end,
    'khatm_position', case when mask & 16 <> 0 then s.khatm_position end,
    'khatm_count', case when mask & 16 <> 0 then s.khatm_count end,
    'show', coalesce(mask, 0)))
  from public.summaries s
  where s.user_id = who and exists (select 1 from public.share_settings x where x.user_id = who);
$$;

-- A leaderboard figure, or null when the owner hides what it is made of: a
-- person who keeps something private is left off that board, never shown as zero.
create or replace function public.social_metric(who uuid, board text, mask int)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select case board
    when 'streak' then case when mask & 2 <> 0 then (select s.streak from public.summaries s where s.user_id = who) end
    when 'noor_week' then case when mask & 64 <> 0 then (select coalesce(sum(a.noor), 0)::int from public.daily_activity a
                            where a.user_id = who and a.day > current_date - 7) end
    when 'sections_month' then case when mask & 32 <> 0 then (select coalesce(sum(a.sections_new), 0)::int from public.daily_activity a
                                 where a.user_id = who and a.day > current_date - 30) end
    when 'days_week' then case when mask & 2 <> 0 then (select count(*)::int from public.daily_activity a
                            where a.user_id = who and a.recited and a.day > current_date - 7) end
  end
  where public.social_shares(who);
$$;

-- Friends, requests, blocks and a board among friends (and oneself) by `p_board`.
create or replace function public.friends_view(p_board text default 'noor_week')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  sharing boolean;
  board text := case when p_board in ('streak', 'noor_week', 'sections_month', 'days_week') then p_board else 'noor_week' end;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  sharing := public.social_shares(me);
  return jsonb_build_object(
    'sharing', sharing,
    'board', board,
    'me', case when sharing then public.social_metric(me, board, 127) end,
    'friends', coalesce((
      select jsonb_agg(jsonb_build_object(
        'profile', public.social_card(o.id),
        'since', f.since,
        'summary', case when sharing then public.social_summary(o.id, x.friends_show) end,
        'metric', case when sharing then public.social_metric(o.id, board, x.friends_show) end)
        order by o.id)
      from public.friendships f
      cross join lateral (select case when f.low = me then f.high else f.low end as id) o
      left join public.share_settings x on x.user_id = o.id
      where f.low = me or f.high = me), '[]'::jsonb),
    'incoming', coalesce((
      select jsonb_agg(jsonb_build_object('profile', public.social_card(r.sender), 'day', r.created_at::date) order by r.created_at)
      from public.friend_requests r where r.recipient = me), '[]'::jsonb),
    'outgoing', coalesce((
      select jsonb_agg(jsonb_build_object('profile', public.social_card(r.recipient), 'day', r.created_at::date) order by r.created_at)
      from public.friend_requests r where r.sender = me), '[]'::jsonb),
    'blocked', coalesce((
      select jsonb_agg(public.social_card(k.blocked) order by k.created_at) from public.blocks k where k.blocker = me), '[]'::jsonb));
end;
$$;

-- One group or class as its member sees it. Each member's summary and figure
-- go under that member's bits for the audience; staff of a class see their
-- students in full (that is what a class is for), with the teacher detail.
-- A shared goal counts only members who show what it is made of.
create or replace function public.group_view(p_group uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  g public.groups;
  mine text;
  staff boolean;
  sharing boolean;
  totals smallint[] := public.juz_sections();
  needed int;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  mine := public.social_role(p_group, me);
  if mine is null then return null; end if;
  select * into g from public.groups x where x.id = p_group;
  staff := mine in ('owner', 'admin');
  sharing := public.social_shares(me);
  if g.goal_juz is not null then
    select sum(totals[j]) into needed from unnest(g.goal_juz) j;
  end if;
  return jsonb_build_object(
    'group', jsonb_build_object(
      'id', g.id, 'kind', g.kind, 'name', g.name, 'emblem', g.emblem, 'colour', g.colour,
      'description', g.description, 'board', g.board, 'peers_visible', g.kind = 'group' or g.peers_visible,
      'joining_open', g.joining_open, 'goal_juz', to_jsonb(g.goal_juz), 'goal_sections', g.goal_sections,
      'goal_from', g.goal_from, 'goal_date', g.goal_date, 'created_day', g.created_at::date),
    'role', mine,
    'sharing', sharing,
    'members', coalesce((
      select jsonb_agg(r order by case r ->> 'role' when 'owner' then 0 when 'admin' then 1 else 2 end,
                              r -> 'profile' ->> 'display_name', r -> 'profile' ->> 'id')
      from (
        select jsonb_strip_nulls(jsonb_build_object(
          'profile', public.social_card(m.user_id),
          'role', m.role,
          'joined_day', m.joined_at::date,
          'summary', v.summary,
          'metric', v.metric,
          'teacher', case when staff and g.kind = 'class' and m.role = 'member' then jsonb_build_object(
              'strength', (select encode(t.strength, 'hex') from public.teacher_detail t where t.user_id = m.user_id),
              'days_7', (select count(*) from public.daily_activity a where a.user_id = m.user_id and a.recited and a.day > current_date - 7),
              'days_30', (select count(*) from public.daily_activity a where a.user_id = m.user_id and a.recited and a.day > current_date - 30),
              'minutes_7', (select coalesce(sum(a.minutes), 0) from public.daily_activity a where a.user_id = m.user_id and a.day > current_date - 7),
              'assigned', (select count(*) from public.assignments a where a.class_id = g.id and (a.student_id is null or a.student_id = m.user_id)),
              'done', (select count(*) from public.assignment_done d where d.class_id = g.id and d.student_id = m.user_id),
              'last_check', (select max(k.day) from public.checks k where k.class_id = g.id and k.student_id = m.user_id))
            end)) as r
        from public.group_members m
        left join public.share_settings x on x.user_id = m.user_id
        cross join lateral (
          select
            case
              when m.user_id = me then 127
              -- A class's teachers see their students in full, whatever the switches say.
              when staff and g.kind = 'class' then 127
              when g.kind = 'class' then x.classes_show
              else x.groups_show end as mask
        ) k
        cross join lateral (
          select
            case when (sharing or (staff and g.kind = 'class')) and not public.social_blocked(me, m.user_id)
              then public.social_summary(m.user_id, k.mask) end as summary,
            case when (sharing or (staff and g.kind = 'class')) and not public.social_blocked(me, m.user_id)
              then public.social_metric(m.user_id, g.board, k.mask) end as metric
        ) v
        where m.group_id = p_group and public.social_sees_member(p_group, me, m.user_id)
      ) rows), '[]'::jsonb),
    'goal', case
      when g.goal_juz is not null then (
        select jsonb_build_object('kind', 'juz', 'needed', needed,
          'counted', count(*),
          'done', count(*) filter (where kept >= needed),
          'kept', coalesce(sum(kept), 0))
        from (
          select (select sum(s.juz_kept[j]) from unnest(g.goal_juz) j) as kept
          from public.group_members m
          join public.summaries s on s.user_id = m.user_id
          join public.share_settings x on x.user_id = m.user_id
          where m.group_id = p_group and (g.kind = 'group' or m.role = 'member')
            and (x.groups_show & 33 = 33 or g.kind = 'class')
        ) each_member)
      when g.goal_sections is not null then jsonb_build_object('kind', 'sections', 'needed', g.goal_sections,
        'kept', (select coalesce(sum(a.sections_new), 0) from public.daily_activity a
                 join public.group_members m on m.user_id = a.user_id and m.group_id = p_group
                 join public.share_settings x on x.user_id = m.user_id
                 where a.day between g.goal_from and g.goal_date
                   and (x.groups_show & 32 <> 0 or g.kind = 'class')))
    end);
end;
$$;
