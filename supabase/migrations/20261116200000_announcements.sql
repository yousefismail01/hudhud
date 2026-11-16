-- Announcements. There is no chat anywhere in the app: members never write to
-- each other. A group's owner and admins, and a class's teachers and
-- assistants, may post short text announcements; everyone else in the group
-- only reads them.
--
--   * Text only, 1 to 500 characters. No links, emails, phone numbers or social
--     handles (HB002), and the language filter applies (HB001): a refused
--     announcement is not saved; the poster fixes it and sends it again.
--   * At most 10 a day in a group. The newest 200 are kept.
--   * The poster may delete their own; the owner may delete any.
--   * Any member may report one: the report keeps its id and its text as it was.
--   * Read only by current members, through the functions here; a removed or
--     banned member reads nothing from that moment.
--   * An announcement shows who posted it (name, handle, avatar) to the group,
--     whatever that person's sharing switches. It is the group's, so it is
--     shown even to a member who has blocked its poster. If the poster deletes
--     their account the announcement stays, without a name.
--   * Each member has a read mark, for an unread count on the Community tab.
--
-- No realtime and no push: the app reads on focus. Not in the backup, not in
-- the social summary. Safe to run again.
-- Needs the social migration, the language filter and public groups.

create table if not exists public.group_announcements (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  group_id uuid not null references public.groups (id) on delete cascade,
  author uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists group_announcements_group on public.group_announcements (group_id, seq desc);
alter table public.group_announcements enable row level security;
revoke all on table public.group_announcements from anon, authenticated, public;

create table if not exists public.group_announcement_reads (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  seen_seq bigint not null default 0,
  primary key (group_id, user_id)
);
alter table public.group_announcement_reads enable row level security;
revoke all on table public.group_announcement_reads from anon, authenticated, public;

-- A report of an announcement keeps what it said, so it survives a delete.
alter table public.reports add column if not exists announcement_id uuid;
alter table public.reports add column if not exists announcement_text text;
-- A report must outlive what it is about. The first social migration required a
-- report to keep its person or its group, so deleting a reported group (or the
-- account of its last member) failed on that check. The name kept in
-- target_name is the record; the check goes.
alter table public.reports drop constraint if exists reports_check;

-- Someone who leaves or is removed takes their read mark with them.
create or replace function public.announcement_member_gone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.group_announcement_reads r where r.group_id = old.group_id and r.user_id = old.user_id;
  return null;
end;
$$;

drop trigger if exists on_group_member_gone_announcements on public.group_members;
create trigger on_group_member_gone_announcements
  after delete on public.group_members
  for each row execute function public.announcement_member_gone();

-- Internal: one announcement as a member sees it.
create or replace function public.announcement_json(a public.group_announcements, me uuid, owner boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', a.id, 'seq', a.seq, 'body', a.body, 'at', a.created_at,
    'author', public.social_card(a.author),
    'mine', a.author = me,
    'can_delete', a.author = me or owner));
$$;

-- Internal: how many announcements a member has not seen (their own never count).
create or replace function public.announcements_unread(g uuid, who uuid)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from public.group_announcements a
  where a.group_id = g and a.author is distinct from who
    and a.seq > coalesce((select r.seen_seq from public.group_announcement_reads r where r.group_id = g and r.user_id = who), 0);
$$;

-- ---------------------------------------------------------------------------
-- Post (owner and admins; a class's teachers and assistants).

create or replace function public.post_announcement(p_group uuid, p_body text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  clean text := btrim(regexp_replace(coalesce(p_body, ''), '[[:cntrl:]]+', ' ', 'g'));
  made public.group_announcements;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if not public.social_staff(p_group, me) then return jsonb_build_object('status', 'forbidden'); end if;
  if char_length(clean) not between 1 and 500 then return jsonb_build_object('status', 'bad'); end if;
  if public.social_has_contact(clean) then return jsonb_build_object('status', 'contact'); end if;
  if public.social_has_blocked(clean) then return jsonb_build_object('status', 'language'); end if;
  -- One at a time in a group, so the day's ten cannot be passed by posting at once.
  perform 1 from public.groups g where g.id = p_group for update;
  if (select count(*) from public.group_announcements a where a.group_id = p_group and a.created_at > now() - interval '1 day') >= 10 then
    return jsonb_build_object('status', 'limited');
  end if;
  insert into public.group_announcements (group_id, author, body) values (p_group, me, clean) returning * into made;
  -- Keep the newest 200.
  delete from public.group_announcements a
  where a.group_id = p_group
    and a.seq <= (select x.seq from public.group_announcements x where x.group_id = p_group order by x.seq desc offset 200 limit 1);
  return jsonb_build_object('status', 'ok', 'id', made.id, 'seq', made.seq);
end;
$$;

-- Delete: one's own (while still staff or not), or any as the owner.
create or replace function public.delete_announcement(p_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  a public.group_announcements;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  select * into a from public.group_announcements x where x.id = p_id;
  if a.id is null or public.social_role(a.group_id, me) is null then return 'forbidden'; end if;
  if not (a.author = me or public.social_role(a.group_id, me) = 'owner') then return 'forbidden'; end if;
  delete from public.group_announcements where id = a.id;
  return 'ok';
end;
$$;

-- Read: newest first, 20 a page; p_before is the seq of the oldest one already
-- shown. Null for anyone who is not a member now.
create or replace function public.group_announcements_view(p_group uuid, p_before bigint default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  mine text;
  rows jsonb;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  mine := public.social_role(p_group, me);
  if mine is null then return null; end if;
  select coalesce(jsonb_agg(public.announcement_json(a, me, mine = 'owner') order by a.seq desc), '[]'::jsonb) into rows
  from (
    select * from public.group_announcements x
    where x.group_id = p_group and (p_before is null or x.seq < p_before)
    order by x.seq desc limit 21
  ) a;
  return jsonb_build_object(
    'items', (select coalesce(jsonb_agg(e.value order by e.ord), '[]'::jsonb) from jsonb_array_elements(rows) with ordinality as e(value, ord) where e.ord <= 20),
    'more', jsonb_array_length(rows) > 20,
    'can_post', mine in ('owner', 'admin'),
    'unread', public.announcements_unread(p_group, me));
end;
$$;

-- The member has seen everything posted so far.
create or replace function public.mark_announcements_read(p_group uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  top bigint;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if public.social_role(p_group, me) is null then return 'forbidden'; end if;
  select coalesce(max(a.seq), 0) into top from public.group_announcements a where a.group_id = p_group;
  insert into public.group_announcement_reads as r (group_id, user_id, seen_seq) values (p_group, me, top)
  on conflict (group_id, user_id) do update set seen_seq = greatest(r.seen_seq, excluded.seen_seq);
  return 'ok';
end;
$$;

-- Report one (any current member). Shares the 10 reports a day.
create or replace function public.report_announcement(p_id uuid, p_reason text, p_note text default null)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  a public.group_announcements;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if p_reason not in ('name', 'harassment', 'spam', 'impersonation', 'child_safety', 'other') then return 'bad'; end if;
  select * into a from public.group_announcements x where x.id = p_id;
  if a.id is null or public.social_role(a.group_id, me) is null then return 'forbidden'; end if;
  if public.social_hits(me, 'report', interval '1 day') >= 10 then return 'limited'; end if;
  perform public.social_hit(me, 'report');
  insert into public.reports (reporter, target_user, target_group, reason, note, target_name, announcement_id, announcement_text)
  values (me, a.author, a.group_id, p_reason, public.social_clean_text(p_note, 500),
          (select g.name from public.groups g where g.id = a.group_id), a.id, a.body);
  return 'ok';
end;
$$;

-- ---------------------------------------------------------------------------
-- What a group's page needs beside group_view: is it public, may the viewer
-- post, how many are unread, and the latest two. Null for a non-member.
create or replace function public.group_extras(p_group uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  mine text;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  mine := public.social_role(p_group, me);
  if mine is null then return null; end if;
  return jsonb_build_object(
    'public', (select g.visibility = 'public' from public.groups g where g.id = p_group),
    'can_post', mine in ('owner', 'admin'),
    'unread', public.announcements_unread(p_group, me),
    'latest', coalesce((
      select jsonb_agg(public.announcement_json(a, me, mine = 'owner') order by a.seq desc)
      from (select * from public.group_announcements x where x.group_id = p_group order by x.seq desc limit 2) a), '[]'::jsonb));
end;
$$;

-- For the Community tab: each of the caller's groups, whether it is public and how many announcements are unread.
create or replace function public.my_group_extras()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', g.id, 'public', g.visibility = 'public', 'unread', public.announcements_unread(g.id, m.user_id))), '[]'::jsonb)
  from public.group_members m join public.groups g on g.id = m.group_id
  where m.user_id = auth.uid();
$$;

do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('announcement_member_gone', 'announcement_json', 'announcements_unread', 'post_announcement', 'delete_announcement',
                        'group_announcements_view', 'mark_announcements_read', 'report_announcement', 'group_extras', 'my_group_extras')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname not in ('announcement_member_gone', 'announcement_json', 'announcements_unread') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end;
$$;
