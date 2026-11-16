-- Public and private communities.
--
-- A group is private (as before: joined by its code only, listed nowhere) or
-- public: listed in a directory inside the app, and anyone signed in and
-- sharing may join without a code, up to 200 members (a private group holds
-- 50). Chosen when the group is made; its owner may change it. A class is
-- always private.
--
-- The directory shows a group's name, look, one-line description, board and
-- member count: never its members. Search is by name, on the server.
--
-- Safe to run again. Needs the social migration and the language filter
-- (names and descriptions are checked by the trigger on public.groups).

alter table public.groups add column if not exists visibility text not null default 'private';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'groups_visibility_check' and conrelid = 'public.groups'::regclass) then
    alter table public.groups add constraint groups_visibility_check
      check (visibility in ('private', 'public') and (kind = 'group' or visibility = 'private'));
  end if;
end $$;
create index if not exists groups_public on public.groups (visibility) where visibility = 'public';

-- How many a group holds: public 200, private 50, a class 100.
create or replace function public.social_group_cap(g public.groups)
returns int
language sql
immutable
set search_path = ''
as $$ select case when g.kind = 'class' then 100 when g.visibility = 'public' then 200 else 50 end; $$;

-- create_group gains p_public. The old five-argument form is dropped so a call
-- by name is never ambiguous; an app that sends no p_public gets a private group.
drop function if exists public.create_group(text, text, int, int, text);
create or replace function public.create_group(
  p_kind text,
  p_name text,
  p_emblem int default 0,
  p_colour int default 0,
  p_description text default null,
  p_public boolean default false
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  clean text := public.social_clean_text(p_name, 40);
  made uuid;
  v_code text;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if p_kind not in ('group', 'class') or clean is null or coalesce(p_emblem, 0) not between 0 and 63
     or coalesce(p_colour, 0) not between 0 and 7 or (p_kind = 'class' and coalesce(p_public, false)) then
    return jsonb_build_object('status', 'bad');
  end if;
  -- A teacher need not share their own progress to make a class.
  if p_kind = 'group' and not public.social_shares(me) then return jsonb_build_object('status', 'sharing_off'); end if;
  if (select count(*) from public.group_members m where m.user_id = me) >= 30
     or (select count(*) from public.group_members m join public.groups g on g.id = m.group_id
         where m.user_id = me and m.role = 'owner' and g.kind = p_kind) >= (case when p_kind = 'class' then 20 else 10 end)
     or public.social_hits(me, 'create_group', interval '1 day') >= 10 then
    return jsonb_build_object('status', 'limited');
  end if;
  perform public.social_hit(me, 'create_group');
  insert into public.groups (kind, name, emblem, colour, description, created_by, peers_visible, visibility)
  values (p_kind, clean, coalesce(p_emblem, 0), coalesce(p_colour, 0), public.social_clean_text(p_description, 140), me, p_kind = 'group',
          case when coalesce(p_public, false) then 'public' else 'private' end)
  returning id into made;
  insert into public.group_members (group_id, user_id, role) values (made, me, 'owner');
  loop
    v_code := public.social_new_code(8);
    begin
      insert into public.group_codes (group_id, code) values (made, v_code);
      exit;
    exception when unique_violation then
    end;
  end loop;
  return jsonb_build_object('status', 'ok', 'id', made, 'code', v_code);
end;
$$;

-- Join with a code: as before, with the cap now by the group's kind and visibility.
create or replace function public.join_group(p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  g public.groups;
  v_group uuid;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if not public.social_shares(me) then return jsonb_build_object('status', 'sharing_off'); end if;
  if public.social_hits(me, 'bad_code', interval '1 hour') >= 10 then return jsonb_build_object('status', 'limited'); end if;
  select c.group_id into v_group from public.group_codes c where c.code = public.social_clean_code(p_code);
  -- A banned person is told the same as a wrong code.
  if v_group is null or exists (select 1 from public.group_bans b where b.group_id = v_group and b.user_id = me) then
    perform public.social_hit(me, 'bad_code');
    return jsonb_build_object('status', 'not_found');
  end if;
  select * into g from public.groups x where x.id = v_group for update;
  if public.social_role(v_group, me) is not null then return jsonb_build_object('status', 'member', 'id', v_group); end if;
  if not g.joining_open then return jsonb_build_object('status', 'closed'); end if;
  if (select count(*) from public.group_members m where m.group_id = v_group) >= public.social_group_cap(g) then
    return jsonb_build_object('status', 'full');
  end if;
  if (select count(*) from public.group_members m where m.user_id = me) >= 30 then return jsonb_build_object('status', 'limited'); end if;
  insert into public.group_members (group_id, user_id, role) values (v_group, me, 'member');
  return jsonb_build_object('status', 'joined', 'id', v_group, 'kind', g.kind, 'name', g.name);
end;
$$;

-- Join a public group without a code. A private group, a class, a group that
-- does not exist and one the caller is banned from all answer the same: not_found.
-- 30 joins a day.
create or replace function public.join_public_group(p_group uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  g public.groups;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if not public.social_shares(me) then return jsonb_build_object('status', 'sharing_off'); end if;
  if public.social_hits(me, 'join_public', interval '1 day') >= 30 then return jsonb_build_object('status', 'limited'); end if;
  select * into g from public.groups x where x.id = p_group and x.visibility = 'public' and x.kind = 'group' for update;
  if g.id is null or exists (select 1 from public.group_bans b where b.group_id = p_group and b.user_id = me) then
    return jsonb_build_object('status', 'not_found');
  end if;
  if public.social_role(p_group, me) is not null then return jsonb_build_object('status', 'member', 'id', p_group); end if;
  if not g.joining_open then return jsonb_build_object('status', 'closed'); end if;
  if (select count(*) from public.group_members m where m.group_id = p_group) >= public.social_group_cap(g) then
    return jsonb_build_object('status', 'full');
  end if;
  if (select count(*) from public.group_members m where m.user_id = me) >= 30 then return jsonb_build_object('status', 'limited'); end if;
  perform public.social_hit(me, 'join_public');
  insert into public.group_members (group_id, user_id, role) values (p_group, me, 'member');
  return jsonb_build_object('status', 'joined', 'id', p_group, 'kind', g.kind, 'name', g.name);
end;
$$;

-- The owner makes a group public or private. A class cannot be public.
-- Going private keeps everyone who is in; only new joins need the code again.
create or replace function public.set_group_visibility(p_group uuid, p_public boolean)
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
  if public.social_role(p_group, me) is distinct from 'owner' then return 'forbidden'; end if;
  if p_public is null or (p_public and public.social_is_class(p_group)) then return 'bad'; end if;
  update public.groups set visibility = case when p_public then 'public' else 'private' end where id = p_group;
  return 'ok';
end;
$$;

-- The directory: public groups, 20 a page, most members first; with p_query,
-- those whose name contains it. Never a member's name. 120 pages an hour.
create or replace function public.public_groups(p_query text default null, p_offset int default 0)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  q text := public.social_clean_text(p_query, 40);
  skip int := least(greatest(coalesce(p_offset, 0), 0), 1000);
  rows jsonb;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if public.social_hits(me, 'directory', interval '1 hour') >= 120 then return jsonb_build_object('status', 'limited'); end if;
  perform public.social_hit(me, 'directory');
  -- What was typed is matched as text, never as a pattern.
  if q is not null then q := '%' || replace(replace(replace(lower(q), '\', '\\'), '%', '\%'), '_', '\_') || '%'; end if;
  select coalesce(jsonb_agg(r order by (r ->> 'members')::int desc, r ->> 'name', r ->> 'id'), '[]'::jsonb) into rows
  from (
    select jsonb_build_object(
      'id', g.id, 'name', g.name, 'emblem', g.emblem, 'colour', g.colour, 'description', g.description, 'board', g.board,
      'open', g.joining_open,
      'members', n.members,
      'full', n.members >= public.social_group_cap(g),
      'member', public.social_role(g.id, me) is not null) as r
    from public.groups g
    cross join lateral (select count(*)::int as members from public.group_members m where m.group_id = g.id) n
    where g.visibility = 'public' and g.kind = 'group'
      and (q is null or lower(g.name) like q escape '\')
      and not exists (select 1 from public.group_bans b where b.group_id = g.id and b.user_id = me)
    order by n.members desc, g.name, g.id
    offset skip limit 21
  ) page;
  return jsonb_build_object(
    'status', 'ok',
    'groups', (select coalesce(jsonb_agg(e.value order by e.ord), '[]'::jsonb) from jsonb_array_elements(rows) with ordinality as e(value, ord) where e.ord <= 20),
    'more', jsonb_array_length(rows) > 20);
end;
$$;

-- Report a public group from the directory, without being in it. Shares the 10 reports a day.
create or replace function public.report_public_group(p_group uuid, p_reason text, p_note text default null)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  v_name text;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if p_reason not in ('name', 'harassment', 'spam', 'impersonation', 'child_safety', 'other') then return 'bad'; end if;
  select g.name into v_name from public.groups g where g.id = p_group and g.visibility = 'public';
  if v_name is null then return 'forbidden'; end if;
  if public.social_hits(me, 'report', interval '1 day') >= 10 then return 'limited'; end if;
  perform public.social_hit(me, 'report');
  insert into public.reports (reporter, target_group, reason, note, target_name)
  values (me, p_group, p_reason, public.social_clean_text(p_note, 500), v_name);
  return 'ok';
end;
$$;

do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('social_group_cap', 'create_group', 'join_group', 'join_public_group', 'set_group_visibility', 'public_groups', 'report_public_group')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname <> 'social_group_cap' then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end;
$$;
