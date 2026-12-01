-- The friends' activity feed (docs/COMMUNITY_SPEC.md, Phase 2): milestones and fixed-word reactions.
--
-- A milestone is noted by the server when a reciter's shared summary crosses one: a surah or a juz completed,
-- sections kept (10, 25, 50, 100, 150, 200, 300, 400, 500, 556), a streak (7, 30, 100, 365, 1000), a khatm.
-- Nothing new leaves the phone: milestones are differences between two summaries the phone already uploads.
--
--   * The first summary is a baseline (nothing noted), and one upload that completes more than three surahs or
--     two juz is an edit of what is memorized, not an achievement: nothing of that kind is noted for it, and no
--     sections milestone either (which also needs a jump of at most 10 sections).
--   * Who sees one: the reciter's friends, while the reciter shows that kind to friends (surah: the map and kept
--     bits, 33; juz and sections: kept, 32; streak: 2; khatm: 16) and has the feed on (share_settings.feed,
--     default on, as sharing itself). A hidden milestone is absent, never a gap.
--   * Reactions are one of three fixed words, never text (no chat): one per person per milestone, changeable,
--     removable. The reciter sees who reacted (their current friends only); others see counts.
--   * Kept 60 days. Turning sharing off deletes the reciter's milestones (and the reactions on them); deleting an
--     account deletes everything by cascade. No push.
--
-- Safe to run again. Needs the social migrations (summaries, share_settings, friendships, social_hits,
-- social_card, juz_sections).

alter table public.share_settings add column if not exists feed boolean not null default true;
comment on column public.share_settings.feed is 'Friends see the reciter''s milestones (each still under its SHOW bit).';

create table if not exists public.milestones (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('surah', 'juz', 'sections', 'streak', 'khatm')),
  value int not null check (value between 1 and 20000),
  day date not null,
  created_at timestamptz not null default now(),
  unique (user_id, kind, value, day)
);
create index if not exists milestones_user_day on public.milestones (user_id, day desc);
alter table public.milestones enable row level security;
revoke all on table public.milestones from anon, authenticated, public;
grant select on table public.milestones to authenticated;
drop policy if exists "Own milestones" on public.milestones;
create policy "Own milestones" on public.milestones for select to authenticated
  using (user_id = (select auth.uid()));

create table if not exists public.milestone_reactions (
  milestone_id bigint not null references public.milestones (id) on delete cascade,
  reactor uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('mashaallah', 'barakallah', 'keep_going')),
  created_at timestamptz not null default now(),
  primary key (milestone_id, reactor)
);
create index if not exists milestone_reactions_reactor on public.milestone_reactions (reactor);
alter table public.milestone_reactions enable row level security;
revoke all on table public.milestone_reactions from anon, authenticated, public;
grant select on table public.milestone_reactions to authenticated;
drop policy if exists "Own reactions" on public.milestone_reactions;
create policy "Own reactions" on public.milestone_reactions for select to authenticated
  using (reactor = (select auth.uid()));

-- The first passage (1-based) of each surah: surah s holds passages first[s] .. first[s + 1] - 1 (src/data/quran).
create or replace function public.surah_first_passages()
returns smallint[]
language sql
immutable
set search_path = ''
as $$
  select '{1,2,42,62,86,102,122,146,156,172,183,193,205,211,218,224,240,252,264,270,278,285,295,301,310,316,327,334,342,349,355,358,361,370,376,381,386,391,396,404,413,419,424,431,434,438,442,446,450,452,455,458,460,463,466,469,472,476,479,482,484,486,488,490,492,494,496,498,500,502,504,506,508,510,512,514,516,518,520,522,523,524,525,526,527,528,529,530,531,532,533,534,535,536,537,538,539,540,541,542,543,544,545,546,547,548,549,550,551,552,553,554,555,556}'::smallint[];
$$;

-- Every passage of surah `s` kept (2-bit state 2 or 3) in a passage map.
create or replace function public.social_surah_kept(map bytea, s int)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  first smallint[] := public.surah_first_passages();
  last int := case when s = 114 then 556 else first[s + 1] - 1 end;
begin
  if map is null then return false; end if;
  for p in first[s]..last loop
    if ((get_byte(map, (p - 1) >> 2) >> (((p - 1) & 3) * 2)) & 3) < 2 then return false; end if;
  end loop;
  return true;
end;
$$;

-- Notes what an upload achieved: run after a summary changes (never for the first one).
create or replace function public.social_note_milestones()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.summaries := old;
  n public.summaries := new;
  totals smallint[] := public.juz_sections();
  surahs int[] := '{}';
  juz int[] := '{}';
  t int;
  -- An upload that completes many at once is an edit of what is memorized: no progress milestone for it.
  edit boolean := false;
begin
  if tg_op <> 'UPDATE' then return new; end if;
  -- Surahs newly complete, when both maps are known.
  if o.passages is not null and n.passages is not null and o.passages <> n.passages then
    for s in 1..114 loop
      if public.social_surah_kept(n.passages, s) and not public.social_surah_kept(o.passages, s) then surahs := surahs || s; end if;
    end loop;
    edit := cardinality(surahs) > 3;
    if cardinality(surahs) between 1 and 3 then
      insert into public.milestones (user_id, kind, value, day) select n.user_id, 'surah', v, n.day from unnest(surahs) v on conflict do nothing;
    end if;
  end if;
  -- Juz newly complete.
  for j in 1..30 loop
    if n.juz_kept[j] >= totals[j] and o.juz_kept[j] < totals[j] then juz := juz || j; end if;
  end loop;
  edit := edit or cardinality(juz) > 2;
  if cardinality(juz) between 1 and 2 then
    insert into public.milestones (user_id, kind, value, day) select n.user_id, 'juz', v, n.day from unnest(juz) v on conflict do nothing;
  end if;
  -- Thresholds crossed upward (the largest only).
  select max(x) into t from unnest(array[10, 25, 50, 100, 150, 200, 300, 400, 500, 556]) x where o.sections_kept < x and n.sections_kept >= x;
  if t is not null and not edit and n.sections_kept - o.sections_kept <= 10 then
    insert into public.milestones (user_id, kind, value, day) values (n.user_id, 'sections', t, n.day) on conflict do nothing;
  end if;
  select max(x) into t from unnest(array[7, 30, 100, 365, 1000]) x where o.streak < x and n.streak >= x;
  if t is not null then
    insert into public.milestones (user_id, kind, value, day) values (n.user_id, 'streak', t, n.day) on conflict do nothing;
  end if;
  if n.khatm_count > o.khatm_count and n.khatm_count - o.khatm_count = 1 then
    insert into public.milestones (user_id, kind, value, day) values (n.user_id, 'khatm', n.khatm_count, n.day) on conflict do nothing;
  end if;
  delete from public.milestones m where m.user_id = n.user_id and m.day < n.day - 60;
  return new;
end;
$$;

drop trigger if exists summaries_milestones on public.summaries;
create trigger summaries_milestones after update on public.summaries
  for each row execute function public.social_note_milestones();

-- Turning sharing off deletes the reciter's milestones, as it deletes the summary.
create or replace function public.social_forget_milestones()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.milestones m where m.user_id = old.user_id;
  return old;
end;
$$;

drop trigger if exists share_settings_forget_milestones on public.share_settings;
create trigger share_settings_forget_milestones after delete on public.share_settings
  for each row execute function public.social_forget_milestones();

-- May `viewer` see this milestone? Their own always; a friend's under the kind's bit and the feed switch.
create or replace function public.social_sees_milestone(viewer uuid, m public.milestones)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id = viewer or (
    public.social_friends(viewer, m.user_id) and not public.social_blocked(viewer, m.user_id)
    and exists (select 1 from public.share_settings s where s.user_id = m.user_id and s.feed
      and (s.friends_show & case m.kind when 'surah' then 33 when 'juz' then 32 when 'sections' then 32 when 'streak' then 2 else 16 end)
        = case m.kind when 'surah' then 33 when 'juz' then 32 when 'sections' then 32 when 'streak' then 2 else 16 end));
$$;

-- The feed: the caller's milestones and their friends' of the last 14 days, newest first, at most 60.
create or replace function public.activity_feed()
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
  if not public.social_shares(me) then return jsonb_build_object('sharing', false, 'feed', false, 'items', '[]'::jsonb); end if;
  return jsonb_build_object(
    'sharing', true,
    'feed', (select s.feed from public.share_settings s where s.user_id = me),
    'items', coalesce((
      select jsonb_agg(item order by created desc)
      from (
        select m.created_at as created, jsonb_build_object(
          'id', m.id,
          'profile', public.social_card(m.user_id),
          'mine', m.user_id = me,
          'kind', m.kind,
          'value', m.value,
          'day', m.day,
          'reactions', (select coalesce(jsonb_object_agg(r.kind, r.n), '{}'::jsonb)
            from (select x.kind, count(*)::int as n from public.milestone_reactions x where x.milestone_id = m.id group by x.kind) r),
          'my_reaction', (select x.kind from public.milestone_reactions x where x.milestone_id = m.id and x.reactor = me),
          'reactors', case when m.user_id = me then (
            select coalesce(jsonb_agg(public.social_card(x.reactor) order by x.created_at), '[]'::jsonb)
            from public.milestone_reactions x where x.milestone_id = m.id and public.social_friends(me, x.reactor)) end) as item
        from public.milestones m
        where m.day >= current_date - 14
          and (m.user_id = me or m.user_id in (select case when f.low = me then f.high else f.low end from public.friendships f where f.low = me or f.high = me))
          and public.social_sees_milestone(me, m)
        order by m.created_at desc
        limit 60
      ) q), '[]'::jsonb));
end;
$$;

-- React to a friend's milestone with one of the words, or take the reaction back (null).
create or replace function public.react_milestone(p_id bigint, p_kind text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  m public.milestones;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if p_kind is not null and p_kind not in ('mashaallah', 'barakallah', 'keep_going') then return 'bad'; end if;
  select * into m from public.milestones x where x.id = p_id;
  if m.id is null or m.user_id = me or not public.social_sees_milestone(me, m) then return 'none'; end if;
  if p_kind is null then
    delete from public.milestone_reactions r where r.milestone_id = p_id and r.reactor = me;
    return 'ok';
  end if;
  if not public.social_shares(me) then return 'sharing_off'; end if;
  if public.social_hits(me, 'react', interval '1 day') >= 200 then return 'limited'; end if;
  perform public.social_hit(me, 'react');
  insert into public.milestone_reactions as r (milestone_id, reactor, kind) values (p_id, me, p_kind)
  on conflict (milestone_id, reactor) do update set kind = excluded.kind;
  return 'ok';
end;
$$;

-- The caller's feed switch.
create or replace function public.set_feed(p_on boolean)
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
  if p_on is null then return 'bad'; end if;
  update public.share_settings s set feed = p_on where s.user_id = me;
  return case when found then 'ok' else 'sharing_off' end;
end;
$$;

do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('surah_first_passages', 'social_surah_kept', 'social_note_milestones', 'social_forget_milestones',
        'social_sees_milestone', 'activity_feed', 'react_milestone', 'set_feed')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname in ('activity_feed', 'react_milestone', 'set_feed') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end;
$$;
