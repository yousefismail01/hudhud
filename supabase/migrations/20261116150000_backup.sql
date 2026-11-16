-- Backup: a signed-in reciter's own data, kept on their account so a lost or
-- replaced phone loses nothing. One row per person, private to them.
--
-- This is not sharing. Nobody else can read a backup: there is no function
-- that returns another person's, the table's only policy is "own row", and it
-- has nothing to do with share_settings (turning sharing on or off does not
-- touch it). Deleting the account deletes it (profiles cascade).
--
-- One row, one jsonb document: a whole Quran of progress is a few hundred runs
-- and two years of log about 3,000 short rows, some 300-450 kB in all
-- (measured in src/lib/backup.test.ts), so there is nothing to gain from
-- chunks and one row makes a write all or nothing. The cap is 4 MB.
--
-- Writes are ordered by `rev`, which counts up by one with each. A write names
-- the revision it has seen (`p_seen`); if the row has moved on, the write is
-- refused ('stale') and answered with what is there now, so one phone can
-- never overwrite another's newer backup without having looked at it. The app
-- decides what to do then (src/lib/backup.ts `decide`): it asks the reciter.
--
-- Safe to run more than once. Run after the profiles migration.

create table if not exists public.backups (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  rev bigint not null default 1 check (rev >= 1),
  -- The document's own format number (its "v"), so a reader can refuse a newer one without opening it.
  format int not null check (format >= 1),
  -- The install that wrote it: a random id made on the phone, nothing about the device itself.
  device text not null check (device ~ '^[0-9A-Za-z-]{8,64}$'),
  -- The content's fingerprint as the app computed it (for "has anything changed"), not a security measure.
  hash text not null check (hash ~ '^[0-9a-f]{16,64}$'),
  doc jsonb not null check (jsonb_typeof(doc) = 'object'),
  bytes int not null check (bytes between 1 and 4000000),
  -- Three facts shown when the reciter is asked which side to keep, so the document need not be fetched for that.
  sections int not null default 0 check (sections between 0 and 556),
  streak int not null default 0 check (streak between 0 and 100000),
  last_day date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.backups is 'One private backup of a reciter''s own data per account. Written only through put_backup().';

alter table public.backups enable row level security;
revoke all on table public.backups from anon, authenticated, public;
grant select on table public.backups to authenticated;
drop policy if exists "Own backup" on public.backups;
create policy "Own backup" on public.backups for select to authenticated
  using ((select auth.uid()) = user_id);

-- The row without its document, as the app reads it.
create or replace function public.backup_head_of(b public.backups)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'rev', b.rev,
    'format', b.format,
    'device', b.device,
    'hash', b.hash,
    'bytes', b.bytes,
    'at', floor(extract(epoch from b.updated_at) * 1000)::bigint,
    'facts', jsonb_build_object('sections', b.sections, 'streak', b.streak, 'lastDay', b.last_day)
  );
$$;
revoke execute on function public.backup_head_of(public.backups) from public, anon;
grant execute on function public.backup_head_of(public.backups) to authenticated;

-- What the caller's backup is (no document), or null when there is none.
create or replace function public.backup_head()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  row public.backups;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  select * into row from public.backups b where b.user_id = me;
  if not found then return null; end if;
  return public.backup_head_of(row);
end;
$$;
revoke execute on function public.backup_head() from public, anon;
grant execute on function public.backup_head() to authenticated;

-- The caller's backup with its document, or null.
create or replace function public.get_backup()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  row public.backups;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  select * into row from public.backups b where b.user_id = me;
  if not found then return null; end if;
  return public.backup_head_of(row) || jsonb_build_object('doc', row.doc);
end;
$$;
revoke execute on function public.get_backup() from public, anon;
grant execute on function public.get_backup() to authenticated;

-- Save the caller's backup. `p_seen` is the revision this phone last saw (0 or
-- null: it believes there is none). Answers
--   { status: 'ok', head }      saved; head.rev is the new revision
--   { status: 'stale', head }   someone wrote since: nothing saved, head is what is there
--   { status: 'too_big' }       over the cap: nothing saved
--   { status: 'bad' }           not a backup document: nothing saved
create or replace function public.put_backup(
  p_doc jsonb,
  p_hash text,
  p_device text,
  p_seen bigint default 0,
  p_sections int default 0,
  p_streak int default 0,
  p_last_day date default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  seen bigint := coalesce(p_seen, 0);
  size int;
  row public.backups;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if p_doc is null or jsonb_typeof(p_doc) <> 'object' then return jsonb_build_object('status', 'bad'); end if;
  size := octet_length(p_doc::text);
  if size > 4000000 then return jsonb_build_object('status', 'too_big'); end if;
  if p_doc ->> 'app' is distinct from 'hudhud'
    or jsonb_typeof(p_doc -> 'v') is distinct from 'number'
    or (p_doc ->> 'v') !~ '^[0-9]{1,6}$'
    or (p_doc ->> 'v')::int < 1
    or jsonb_typeof(p_doc -> 'progress') is distinct from 'array'
    or jsonb_typeof(p_doc -> 'log') is distinct from 'array'
    or jsonb_typeof(p_doc -> 'plans') is distinct from 'array'
    or jsonb_typeof(p_doc -> 'settings') is distinct from 'array'
    -- An ayah has at most one row, a day one plan (the app sends two days), and settings are a few dozen keys.
    or jsonb_array_length(p_doc -> 'progress') > 6236
    or jsonb_array_length(p_doc -> 'plans') > 8
    or jsonb_array_length(p_doc -> 'settings') > 500
  then return jsonb_build_object('status', 'bad'); end if;
  if p_hash is null or p_hash !~ '^[0-9a-f]{16,64}$' or p_device is null or p_device !~ '^[0-9A-Za-z-]{8,64}$' then
    return jsonb_build_object('status', 'bad');
  end if;
  if p_sections is null or p_sections not between 0 and 556 or p_streak is null or p_streak not between 0 and 100000
    or (p_last_day is not null and p_last_day > current_date + 1) then
    return jsonb_build_object('status', 'bad');
  end if;

  -- The row is locked from here, so two phones writing at once are answered one after the other.
  select * into row from public.backups b where b.user_id = me for update;
  if found then
    if row.rev <> seen then return jsonb_build_object('status', 'stale', 'head', public.backup_head_of(row)); end if;
    update public.backups b set
      rev = b.rev + 1, format = (p_doc ->> 'v')::int, device = p_device, hash = p_hash, doc = p_doc, bytes = size,
      sections = p_sections, streak = p_streak, last_day = p_last_day, updated_at = now()
    where b.user_id = me
    returning * into row;
    return jsonb_build_object('status', 'ok', 'head', public.backup_head_of(row));
  end if;

  insert into public.backups (user_id, rev, format, device, hash, doc, bytes, sections, streak, last_day)
  values (me, 1, (p_doc ->> 'v')::int, p_device, p_hash, p_doc, size, p_sections, p_streak, p_last_day)
  on conflict (user_id) do nothing
  returning * into row;
  if not found then
    -- Another phone's first backup landed between the look and the insert.
    select * into row from public.backups b where b.user_id = me;
    return jsonb_build_object('status', 'stale', 'head', public.backup_head_of(row));
  end if;
  return jsonb_build_object('status', 'ok', 'head', public.backup_head_of(row));
end;
$$;
revoke execute on function public.put_backup(jsonb, text, text, bigint, int, int, date) from public, anon;
grant execute on function public.put_backup(jsonb, text, text, bigint, int, int, date) to authenticated;
