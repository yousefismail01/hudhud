-- A streak on a board only while it is current (owner's decision D2, docs/quality/BACKLOG.md Q-004).
--
-- social_metric('streak') read summaries.streak whatever the summary's day, so a friend who stopped uploading kept
-- the last streak they sent, and their place on the Streak board, for good. Now a streak counts only from a summary
-- whose day is the viewer's yesterday or today (social_today(): the phone's date from friends_view_on /
-- group_view_on, believed within a day of the server's, else the server's date). An older summary's streak is 0, so
-- the person is left off the board (the app lists no zeros), never counted as keeping it private: null still means
-- only that the owner hides it. The app reads the summary's own streak the same way (src/lib/social/decode.ts
-- `streakIsCurrent`).
--
-- Only social_metric changes; every other board, RLS and the grants are as 20261202100000_activity_devices.sql left
-- them. Safe to run twice.

create or replace function public.social_metric(who uuid, board text, mask int)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select case board
    when 'streak' then case when mask & 2 <> 0 then (select case when s.day >= p.today - 1 then s.streak else 0 end
                         from public.summaries s where s.user_id = who) end
    when 'noor_week' then case when mask & 64 <> 0 then (select coalesce(sum(a.noor), 0)::int from public.daily_activity a
                            where a.user_id = who and a.day >= p.since and a.day < p.until) end
    when 'sections_month' then case when mask & 32 <> 0 then (select coalesce(sum(a.sections_new), 0)::int from public.daily_activity a
                                 where a.user_id = who and a.day >= p.since and a.day < p.until) end
    when 'days_week' then case when mask & 2 <> 0 then (select count(*)::int from public.daily_activity a
                            where a.user_id = who and a.recited and a.day >= p.since and a.day < p.until) end
  end
  from (select t.today, public.social_period_start(board, t.today) as since, public.social_period_end(board, t.today) as until
        from (select public.social_today() as today) t) p
  where public.social_shares(who);
$$;

revoke execute on function public.social_metric(uuid, text, int) from public, anon, authenticated;
grant execute on function public.social_metric(uuid, text, int) to service_role;
