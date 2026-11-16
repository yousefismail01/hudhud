-- A language filter for everything people type that others will read:
-- display names, handles, group names and descriptions, khatm titles, teachers'
-- notes, and (in the announcements migration) announcements.
--
-- The list is a table, `blocked_terms`, so it can be changed from the SQL editor
-- without a migration:
--
--   insert into public.blocked_terms (term, kind) values ('someword', 'word');
--   delete from public.blocked_terms where term = 'someword';
--
-- kind 'word': the whole word (and its plural with s). Use it for anything that
-- also sits inside ordinary words or names ("ass" must not catch "Hassan",
-- "class" or "assess"). kind 'part': anywhere inside a word; only for terms
-- that never occur innocently.
--
-- Before matching, text is folded: lower case, accents and Arabic tashkeel
-- removed, zero-width characters removed, common leetspeak undone (sh1t, a$$),
-- alef/ya/ta-marbuta forms unified; stretched letters match (fuuuck), and
-- letters spaced or dotted apart (f.u.c.k) are joined.
--
-- Names, handles, group names, descriptions, titles and notes that contain a
-- blocked term are refused (SQLSTATE HB001). Descriptions with a link, an
-- email, a phone number or a social handle are refused (HB002). Nothing that
-- already exists is changed by running this. Safe to run again: the seed only
-- adds terms that are missing, so terms the owner deleted since stay deleted
-- only if they are also removed from the seed below.
-- Needs the profiles, social and group khatm migrations.

create table if not exists public.blocked_terms (
  term text primary key check (char_length(term) between 2 and 40),
  kind text not null default 'word' check (kind in ('word', 'part')),
  -- Made from the term by the trigger below; do not set by hand.
  pattern text,
  added_at timestamptz not null default now()
);
alter table public.blocked_terms enable row level security;
revoke all on table public.blocked_terms from anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- Folding: the form text and terms are compared in.

create or replace function public.social_fold(input text)
returns text
language sql
immutable
set search_path = ''
as $$
  select translate(
    regexp_replace(
      regexp_replace(lower(coalesce(input, '')), E'[​-‏⁠-⁤﻿­ً-ٰٟـ]', '', 'g'),
      '([a-z])!(?=[a-z])', '\1i', 'g'),
    E'àáâãäåāçèéêëēìíîïīñòóôõöōùúûüūýÿ@$013457أإآٱىة',
    E'aaaaaaaceeeeeiiiiinoooooouuuuuyyasoieastاااايه');
$$;

-- A term as a pattern over folded words: each letter may be stretched
-- ("fuuuck"), a doubled letter must stay at least doubled ("ass" is not "as").
create or replace function public.social_term_pattern(term text, kind text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  t text := public.social_fold(term);
  body text := '';
  i int := 1;
  n int;
  c text;
begin
  if t !~ E'^[a-z0-9ء-ي]+$' then return null; end if;
  while i <= char_length(t) loop
    c := substr(t, i, 1);
    n := 1;
    while substr(t, i + n, 1) = c loop n := n + 1; end loop;
    body := body || c || case when n = 1 then '+' else '{' || n || ',}' end;
    i := i + n;
  end loop;
  return case when kind = 'part' then body else '^' || body || 's?$' end;
end;
$$;

create or replace function public.blocked_term_ready()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.term := btrim(lower(new.term));
  new.pattern := public.social_term_pattern(new.term, new.kind);
  if new.pattern is null then
    raise exception 'A blocked term is letters and digits only, no spaces: %', new.term using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists on_blocked_term on public.blocked_terms;
create trigger on_blocked_term
  before insert or update on public.blocked_terms
  for each row execute function public.blocked_term_ready();

-- ---------------------------------------------------------------------------
-- Does this text contain a blocked term?

create or replace function public.social_has_blocked(input text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with toks as (
    select s.tok, s.ord
    from regexp_split_to_table(public.social_fold(input), E'[^a-z0-9ء-ي]+') with ordinality as s(tok, ord)
    where s.tok <> ''
  ),
  -- Letters set apart ("f u c k", "f.u.c.k") read as one word.
  spelled as (
    select string_agg(x.tok, '' order by x.ord) as tok
    from (select t.tok, t.ord, t.ord - row_number() over (order by t.ord) as run from toks t where char_length(t.tok) = 1) x
    group by x.run having count(*) >= 3
  ),
  words as (select tok from toks union all select tok from spelled)
  select exists (select 1 from words w join public.blocked_terms b on w.tok ~ b.pattern);
$$;

-- A way to reach someone outside the app: a link, an email, a phone number, a
-- social handle. Not allowed in descriptions, notes or announcements.
create or replace function public.social_has_contact(input text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  with t as (
    select translate(lower(coalesce(input, '')), E'٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789') as s
  )
  select t.s ~ '(https?://|www\.)'
      -- No space after the dot, and no two-letter endings: "Done. In sha Allah" is not an address.
      or t.s ~ '[a-z0-9-]{2,}\.(com|net|org|app|info|xyz|link|site|online|live|chat)($|[^a-z])'
      or t.s ~ '[a-z0-9-]{2,} ?(\(dot\)|\[dot\]| dot ) ?(com|net|org)($|[^a-z])'
      or t.s ~ '[^\s@]+@[^\s@]+\.[a-z]{2,}'
      or t.s ~ '(^|\s)@[a-z0-9_.]{3,}'
      or t.s ~ '(^|[^a-z])(whatsapp|whats app|telegram|snapchat|instagram|insta|discord|tiktok|facebook|messenger|skype|kik|wechat)($|[^a-z])'
      -- Nine or more digits in a row, singly spaced, dotted or dashed: a phone number, not a date or an ayah.
      or t.s ~ '[0-9](?:[ ().-]{0,2}[0-9]){8,}'
  from t;
$$;

-- ---------------------------------------------------------------------------
-- Every write of a name passes through here, whatever function or policy made it.

create or replace function public.profile_language()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    -- A new account must never fail to be made over the name its provider sent: start it blank instead.
    if public.social_has_blocked(new.display_name) then new.display_name := ''; end if;
    if public.social_has_blocked(new.handle) then new.handle := public.default_handle(''); end if;
    return new;
  end if;
  if (new.display_name is distinct from old.display_name and public.social_has_blocked(new.display_name))
     or (new.handle is distinct from old.handle and public.social_has_blocked(new.handle)) then
    raise exception 'blocked_language' using errcode = 'HB001';
  end if;
  return new;
end;
$$;

drop trigger if exists on_profile_language on public.profiles;
create trigger on_profile_language
  before insert or update of display_name, handle on public.profiles
  for each row execute function public.profile_language();

create or replace function public.group_language()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.name is not distinct from old.name and new.description is not distinct from old.description then
    return new;
  end if;
  if public.social_has_blocked(new.name) or public.social_has_blocked(new.description) then
    raise exception 'blocked_language' using errcode = 'HB001';
  end if;
  if public.social_has_contact(new.name) or public.social_has_contact(new.description) then
    raise exception 'blocked_contact' using errcode = 'HB002';
  end if;
  return new;
end;
$$;

drop trigger if exists on_group_language on public.groups;
create trigger on_group_language
  before insert or update of name, description on public.groups
  for each row execute function public.group_language();

-- One short free text on a row (a khatm's title, a teacher's note): the column is the trigger's argument.
create or replace function public.note_language()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  value text := to_jsonb(new) ->> tg_argv[0];
begin
  if value is not null and (public.social_has_blocked(value) or public.social_has_contact(value)) then
    raise exception 'blocked_language' using errcode = 'HB001';
  end if;
  return new;
end;
$$;

drop trigger if exists on_khatm_language on public.group_khatms;
create trigger on_khatm_language
  before insert or update of title on public.group_khatms
  for each row execute function public.note_language('title');

drop trigger if exists on_assignment_language on public.assignments;
create trigger on_assignment_language
  before insert or update of note on public.assignments
  for each row execute function public.note_language('note');

drop trigger if exists on_check_language on public.checks;
create trigger on_check_language
  before insert or update of note on public.checks
  for each row execute function public.note_language('note');

-- Nothing here is called by the app directly.
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('social_fold', 'social_term_pattern', 'blocked_term_ready', 'social_has_blocked', 'social_has_contact',
                        'profile_language', 'group_language', 'note_language')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- The starting list. English, Arabic, and Arabic written in Latin letters.
-- Words that are also Quranic or everyday vocabulary are deliberately absent
-- (hell, kafir, kalb, himar, zina and the like): this app talks about them.
-- BEGIN SEED (mirrored in src/lib/social/filter.ts; a test compares them)
insert into public.blocked_terms (term, kind) values
  ('fuck', 'part'), ('fuk', 'word'), ('fck', 'word'), ('phuck', 'part'), ('motherfucker', 'part'),
  ('shit', 'word'), ('shitty', 'word'), ('bullshit', 'word'), ('shite', 'word'), ('shithead', 'part'),
  ('bitch', 'part'), ('bastard', 'part'), ('asshole', 'part'), ('arsehole', 'part'), ('ass', 'word'), ('arse', 'word'),
  ('dick', 'word'), ('dickhead', 'part'), ('cock', 'word'), ('cocksucker', 'part'), ('cunt', 'word'), ('twat', 'word'),
  ('pussy', 'word'), ('whore', 'part'), ('slut', 'word'), ('slutty', 'word'), ('hoe', 'word'), ('skank', 'word'),
  ('wanker', 'part'), ('wank', 'word'), ('jerkoff', 'part'), ('douche', 'word'), ('douchebag', 'part'), ('prick', 'word'),
  ('piss', 'word'), ('pissed', 'word'), ('crap', 'word'), ('bollocks', 'word'), ('bugger', 'word'),
  ('porn', 'word'), ('porno', 'word'), ('pornhub', 'part'), ('sex', 'word'), ('sexy', 'word'), ('sexting', 'part'),
  ('nude', 'word'), ('nudes', 'word'), ('naked', 'word'), ('horny', 'word'), ('boobs', 'word'), ('tits', 'word'), ('titties', 'word'),
  ('penis', 'word'), ('vagina', 'word'), ('cum', 'word'), ('blowjob', 'part'), ('handjob', 'part'), ('dildo', 'part'),
  ('masturbate', 'part'), ('orgasm', 'part'), ('rape', 'word'), ('raped', 'word'), ('rapist', 'word'), ('molest', 'part'), ('pedo', 'word'), ('pedophile', 'part'),
  ('nigger', 'word'), ('nigga', 'word'), ('niga', 'word'), ('negro', 'word'), ('faggot', 'part'), ('fag', 'word'), ('dyke', 'word'), ('tranny', 'word'),
  ('retard', 'word'), ('retarded', 'word'), ('kike', 'word'), ('chink', 'word'), ('spic', 'word'), ('gook', 'word'), ('wetback', 'part'),
  ('raghead', 'part'), ('towelhead', 'part'), ('sandnigger', 'part'), ('cameljockey', 'part'),
  ('kys', 'word'), ('stfu', 'word'), ('gtfo', 'word'), ('wtf', 'word'),
  ('sharmouta', 'part'), ('sharmuta', 'part'), ('sharmoota', 'part'), ('sharmota', 'part'), ('charmouta', 'part'),
  ('kuss', 'word'), ('koss', 'word'), ('kess', 'word'), ('kosomak', 'part'), ('kusomak', 'part'), ('kusumak', 'part'), ('kosomk', 'part'),
  ('khara', 'word'), ('khawal', 'word'), ('manyak', 'part'), ('manyouk', 'part'), ('manyok', 'part'), ('metnak', 'part'), ('mitnak', 'part'),
  ('qahba', 'part'), ('kahba', 'part'), ('gahba', 'part'), ('ahbal', 'word'), ('zamel', 'word'), ('zebi', 'word'), ('zobi', 'word'), ('zubi', 'word'),
  ('neek', 'word'), ('nikomak', 'part'), ('ayre', 'word'), ('ayri', 'word'), ('tiz', 'word'), ('teez', 'word'), ('labwa', 'word'),
  ('كس', 'word'), ('كسمك', 'part'), ('كسامك', 'part'), ('كسختك', 'part'), ('شرموط', 'part'), ('قحبه', 'part'), ('قحاب', 'part'),
  ('زب', 'word'), ('زبي', 'word'), ('خرا', 'word'), ('خره', 'word'), ('منيوك', 'part'), ('منيك', 'part'), ('متناك', 'part'), ('نيك', 'word'), ('انيك', 'word'),
  ('عرص', 'word'), ('خول', 'word'), ('طيز', 'word'), ('طيزك', 'word'), ('لبوه', 'word'), ('عاهره', 'part'), ('ديوث', 'part'), ('زامل', 'word'), ('ايري', 'word')
on conflict (term) do nothing;
-- END SEED
