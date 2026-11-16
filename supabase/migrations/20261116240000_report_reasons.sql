-- Reports: one list of reasons everywhere.
--
-- Found by the integration suite (integration/announcements.test.ts and
-- reports.test.ts): the app's report sheet offers the same reasons wherever it
-- opens (src/lib/social/words.ts REPORT_REASONS), and "Photo" was added to
-- them with profile photos. report() and the reports table took it; the two
-- functions written beside it did not:
--
--   * report_announcement()  (announcements migration)
--   * report_public_group()  (public groups migration)
--
-- so choosing "Photo" on an announcement or on a group in the directory was
-- answered 'bad' and no report was filed. Both now take every reason the table
-- takes, through one function, so a reason added later is added in one place.
--
-- The two functions are changed where they stand (the line that checks the
-- reason is swapped), not written out again, so this file and any later one
-- that changes them can be run in either order. Safe to run again.
-- Needs the profile photos, public groups and announcements migrations.

create or replace function public.report_reason_ok(p_reason text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_reason is not null
    and p_reason in ('name', 'photo', 'harassment', 'spam', 'impersonation', 'child_safety', 'other');
$$;

do $$
declare
  f regprocedure;
  def text;
  old_line text := $s$if p_reason not in ('name', 'harassment', 'spam', 'impersonation', 'child_safety', 'other') then return 'bad'; end if;$s$;
  new_line text := $s$if not public.report_reason_ok(p_reason) then return 'bad'; end if;$s$;
begin
  foreach f in array array['public.report_announcement(uuid, text, text)'::regprocedure, 'public.report_public_group(uuid, text, text)'::regprocedure] loop
    def := pg_get_functiondef(f);
    if position(new_line in def) = 0 then
      if position(old_line in def) = 0 then
        raise exception '% no longer has the line that checks the reason', f;
      end if;
      execute replace(def, old_line, new_line);
    end if;
  end loop;
end $$;

-- Internal: called only from inside the two functions (which run as their owner).
revoke execute on function public.report_reason_ok(text) from public, anon, authenticated;
grant execute on function public.report_reason_ok(text) to service_role;
