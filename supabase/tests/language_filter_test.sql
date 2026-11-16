-- The language filter: what it must catch, what it must leave alone, and that
-- every write of a name or note goes through it. Run by supabase/tests/run.sh
-- against a throwaway local Postgres, never the hosted project.

create schema if not exists test;
grant usage on schema test to anon, authenticated;
create table if not exists test.results (n serial, label text, ok boolean, got text, want text);
truncate test.results;
grant insert, select on test.results to anon, authenticated;
grant usage on sequence test.results_n_seq to anon, authenticated;
create table if not exists test.ids (name text primary key, id uuid, code text);
grant select, update on test.ids to anon, authenticated;

create or replace function test.eq(label text, got anyelement, want anyelement) returns void language plpgsql as $$
begin
  insert into test.results (label, ok, got, want) values (label, got is not distinct from want, got::text, want::text);
end $$;
create or replace function test.try(q text) returns text language plpgsql as $$
begin
  execute q;
  return 'ok';
exception when others then
  return sqlstate;
end $$;
create or replace function test.val(q text) returns text language plpgsql as $$
declare v text;
begin
  execute q into v;
  return v;
exception when others then
  return 'error ' || sqlstate;
end $$;
create or replace function test.id(n text) returns uuid language sql stable as $$ select id from test.ids where name = n $$;
create or replace function test.as_user(n text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(test.id(n)::text, ''), false);
end $$;
grant execute on all functions in schema test to anon, authenticated;

-- ===========================================================================
-- Caught, however it is dressed up
select test.eq('blocked: ' || t, public.social_has_blocked(t), true) from unnest(array[
  'fuck', 'FUCK', 'Fuck you', 'what the fuck?', 'fuuuuck', 'f u c k', 'f.u.c.k', 'f-u-c-k', 'f_u_c_k', 'fück', 'fu' || E'​' || 'ck',
  'fuckyou', 'motherfucker', 'sh1t', 'shit!', 'sh!t', '$hit', 'shiiit', 'bullshit', 'a$$', 'ass', 'asss', 'a55', 'you ass',
  'b1tch', 'biiitch', 'bitches', 'n1gger', 'nigga', 'cunt', 'c u n t', 'd1ck', 'wh0re', 'p0rn', 'sexy', 'send nudes', 'kys',
  'sharmouta', 'ya sharmoota', 'kuss', 'kosomak', 'kuss ummak', 'khara', 'manyak', 'qahba',
  E'كس', E'شرموطة', E'يا شرموط', E'كُسّ', E'قحبة', E'طيز', E'منيوك'
]) t;

-- Left alone: ordinary words, names, and the Quran's own vocabulary
select test.eq('allowed: ' || t, public.social_has_blocked(t), false) from unnest(array[
  'Hassan', 'Hasan', 'assess', 'assessment', 'class', 'classes', 'Sunday class', 'assignment', 'pass', 'passage', 'Abbas', 'bass', 'mass', 'as', 'As-Saff',
  'Al-Kahf', 'Al-Hashr', 'Ash-Shams', 'Ash-Shu''ara', 'An-Nas', 'Al-Kafirun', 'Al-Masad', 'Al-Asr', 'Al-Fatiha', 'Al-Baqara', 'At-Takathur', 'Al-Qasas',
  'Scunthorpe', 'Essex', 'Sussex', 'Middlesex', 'Dickens', 'Dickson', 'Hancock', 'cockpit', 'peacock', 'Shitara', 'Akshit', 'Harshit', 'mishit',
  'cumulative', 'document', 'circumstance', 'title', 'titles', 'analyst', 'therapist', 'grape', 'drape', 'spice', 'spices', 'shoes', 'whose',
  'hello', 'hell', 'the fire of hell', 'kafir', 'kalb', 'Musa', 'Yusuf', 'Maryam', 'Fajr circle', 'Juz 30', 'Read 5 pages', 'Sharm', 'Kuwait', 'Kashif',
  'night', 'Nigeria', 'niger', 'snigger', 'manga', 'Mansour', 'Khadija', 'Zubair', 'Zaynab', 'Nikhil', 'Nike', 'Tizi',
  E'الكهف', E'كسب', E'يكسبون', E'كلبهم', E'الحمار', E'زبور', E'الزبير', E'الناس', E'محمد', E'سورة البقرة', E'خرج', E'نيكولا'
]) t;

-- Contact details
select test.eq('contact: ' || t, public.social_has_contact(t), true) from unnest(array[
  'https://example.com', 'http://x.io/y', 'www.example.org', 'see example.com', 'mysite.net now', 'join at foo dot com', 'foo(dot)com',
  'me@example.com', 'mail me a.b@c.co', 'call 0501234567', '+971 50 123 4567', '050-123-4567', '(050) 123.4567', E'٠٥٠١٢٣٤٥٦٧',
  '@my_handle', 'add me @someone', 'my insta is x', 'whatsapp me', 'on Telegram', 'snapchat: abc', 'discord?'
]) t;
select test.eq('no contact: ' || t, public.social_has_contact(t), false) from unnest(array[
  'Done. In sha Allah', 'Read it. Me too', 'ok.de nada', 'A little every morning.', 'Juz 30, Sundays after Asr.', '2026-11-16', 'Al-Baqara 2:255', 'ayah 255 to 286',
  '6236 ayahs in 114 surahs', 'pages 249-252', '10 20 30 40', 'I read 3 juz, 60 pages', 'instant', 'Instagramless'::text, 'email later', 'at 5 pm', 'a@b'
]) t;

-- ===========================================================================
-- The list is the owner's to edit, and only theirs
select test.eq('pattern of a word', (select pattern from public.blocked_terms where term = 'ass'), '^a+s{2,}s?$');
select test.eq('pattern of a part', (select pattern from public.blocked_terms where term = 'fuck'), 'f+u+c+k+');
insert into public.blocked_terms (term, kind) values ('Zzyzx', 'word');
select test.eq('a new term works at once', public.social_has_blocked('you zzyzx'), true);
delete from public.blocked_terms where term = 'zzyzx';
select test.eq('and stops when deleted', public.social_has_blocked('you zzyzx'), false);
select test.eq('a term with a space is refused', test.try($$insert into public.blocked_terms (term) values ('two words')$$), '22023');
insert into auth.users (id, raw_user_meta_data) select gen_random_uuid(), jsonb_build_object('name', n) from unnest(array['lf_amal', 'lf_teach', 'Fuck Face']) n;
insert into test.ids (name, id) select u.raw_user_meta_data ->> 'name', u.id from auth.users u
  where u.raw_user_meta_data ->> 'name' in ('lf_amal', 'lf_teach', 'Fuck Face') on conflict (name) do update set id = excluded.id;
select test.eq('a new account with a blocked name is still made', (select count(*)::text from public.profiles where id = test.id('Fuck Face')), '1');
select test.eq('its name starts blank', (select display_name from public.profiles where id = test.id('Fuck Face')), '');
select test.eq('its handle is clean', (select public.social_has_blocked(handle)::text from public.profiles where id = test.id('Fuck Face')), 'false');
insert into test.ids (name) values ('lf_class'), ('lf_group') on conflict (name) do nothing;

set role authenticated;
select test.as_user('lf_amal');
select test.eq('cannot read the list', test.try('select * from public.blocked_terms'), '42501');
select test.eq('cannot add to the list', test.try($$insert into public.blocked_terms (term) values ('x1')$$), '42501');
select test.eq('cannot call the matcher', test.try($$select public.social_has_blocked('x')$$), '42501');

-- Names and handles
select test.eq('clean name saved', test.try($$update public.profiles set display_name = 'Amal Hassan' where id = auth.uid()$$), 'ok');
select test.eq('blocked name refused', test.try($$update public.profiles set display_name = 'Amal the b1tch' where id = auth.uid()$$), 'HB001');
select test.eq('spelled-apart name refused', test.try($$update public.profiles set display_name = 'f u c k' where id = auth.uid()$$), 'HB001');
select test.eq('zero-width name refused', test.try(format($f$update public.profiles set display_name = 'fu%sck' where id = auth.uid()$f$, E'​')), 'HB001');
select test.eq('arabic name refused', test.try(format($f$update public.profiles set display_name = '%s' where id = auth.uid()$f$, E'شرموطة')), 'HB001');
select test.eq('name unchanged', test.val($$select display_name from public.profiles where id = auth.uid()$$), 'Amal Hassan');
select test.eq('blocked handle refused', test.try($$update public.profiles set handle = 'fuck_you' where id = auth.uid()$$), 'HB001');
select test.eq('leet handle refused', test.try($$update public.profiles set handle = 'big_a55' where id = auth.uid()$$), 'HB001');
select test.eq('clean handle saved', test.try($$update public.profiles set handle = 'amal_hassan' where id = auth.uid()$$), 'ok');
select test.eq('avatar alone is not checked', test.try($$update public.profiles set avatar = 2 where id = auth.uid()$$), 'ok');

-- Groups: name and description
select public.set_sharing();
select test.eq('blocked group name refused', test.try($$select public.create_group('group', 'Sh1t circle')$$), 'HB001');
select test.eq('no group was made', test.val($$select count(*)::text from public.my_groups() g, jsonb_array_elements(g)$$), '0');
select test.eq('blocked description refused', test.try($$select public.create_group('group', 'Circle', 0, 0, 'for a s s only')$$), 'HB001');
select test.eq('link in description refused', test.try($$select public.create_group('group', 'Circle', 0, 0, 'join us at example.com')$$), 'HB002');
select test.eq('phone in description refused', test.try($$select public.create_group('group', 'Circle', 0, 0, 'call 050 123 4567')$$), 'HB002');
update test.ids set id = (public.create_group('group', 'Hassan''s class', 0, 0, 'Al-Kahf on Fridays. In sha Allah.') ->> 'id')::uuid where name = 'lf_group';
select test.eq('an ordinary group is made', (test.id('lf_group') is not null)::text, 'true');
select test.eq('rename to blocked refused', test.try($$select public.update_group(test.id('lf_group'), '{"name":"c u n t s"}')$$), 'HB001');
select test.eq('description with email refused', test.try($$select public.update_group(test.id('lf_group'), '{"description":"write to me@example.com"}')$$), 'HB002');
select test.eq('other settings still change', test.val($$select public.update_group(test.id('lf_group'), '{"board":"streak"}')$$), 'ok');
select test.eq('name kept', test.val($$select public.group_view(test.id('lf_group')) -> 'group' ->> 'name'$$), 'Hassan''s class');
select test.eq('blocked khatm title refused', test.try($$select public.start_group_khatm(test.id('lf_group'), 'the f.u.c.k khatm')$$), 'HB001');
select test.eq('clean khatm title fine', test.val($$select public.start_group_khatm(test.id('lf_group'), 'Ramadan khatm') ->> 'status'$$), 'ok');

-- A teacher's notes
select test.as_user('lf_teach');
update test.ids set (id, code) = (select (r ->> 'id')::uuid, r ->> 'code' from public.create_group('class', 'Sunday class') r) where name = 'lf_class';
select test.as_user('lf_amal');
select public.join_group((select code from test.ids where name = 'lf_class'));
select test.as_user('lf_teach');
select test.eq('blocked assignment note refused', test.try($$select public.create_assignment(test.id('lf_class'), null, 1, 7, null, null, null, 'do it you ass')$$), 'HB001');
select test.eq('contact in a note refused', test.try($$select public.create_assignment(test.id('lf_class'), null, 1, 7, null, null, null, 'whatsapp me after')$$), 'HB001');
select test.eq('clean assignment note fine', test.val($$select public.create_assignment(test.id('lf_class'), null, 1, 7, null, null, null, 'Slowly, with tajwid.') ->> 'status'$$), 'ok');
select test.eq('blocked check note refused', test.try($$select public.record_check(test.id('lf_class'), test.id('lf_amal'), current_date, 1, 7, 'shaky', 'sh!t recitation')$$), 'HB001');
select test.eq('clean check note fine', test.val($$select public.record_check(test.id('lf_class'), test.id('lf_amal'), current_date, 1, 7, 'solid', 'Well done. Mind the madd in 6.') ->> 'status'$$), 'ok');

reset role;
delete from auth.users where id in (test.id('lf_amal'), test.id('lf_teach'), test.id('Fuck Face'));

-- ===========================================================================
select label, got, want from test.results where not ok order by n;
select format('language filter: %s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) as result from test.results;
