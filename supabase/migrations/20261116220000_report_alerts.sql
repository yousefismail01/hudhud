-- Report alerts: the owner is emailed when a report arrives.
--
-- Run once, as a whole, in the Supabase SQL editor, after every earlier file.
-- Safe to run again. Nothing is sent until the two Vault secrets below exist
-- and the `report-alert` Edge Function is deployed (supabase/functions/README.md).
--
-- How it works:
--   * An insert into `reports` asks the `report-alert` Edge Function to look
--     (one HTTP call through pg_net, made only after the insert commits; a
--     failure here never fails the report).
--   * The function claims the reports not yet told about (`claim_report_alerts`),
--     sends ONE plain-text email holding all of them through Resend, then marks
--     them (`confirm_report_alerts`). If the email fails it hands them back
--     (`release_report_alerts`) and they go with the next try.
--   * At most one email every `report_alert_gap()` (5 minutes), at most 50
--     reports in each: a burst of reports is a handful of emails, never
--     hundreds. What waits is picked up by a pg_cron job every 5 minutes, which
--     does nothing at all while no report is waiting.
--   * The function is told nothing in the call and trusts nothing from it: it
--     reads the rows itself. The call carries a shared secret
--     (`x-alert-secret`) so nobody else can make it send.
--
-- The owner sets, once, in the SQL editor (see the README for the values):
--   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/report-alert', 'report_alert_url');
--   select vault.create_secret('<the same value as the REPORT_ALERT_SECRET function secret>', 'report_alert_secret');

alter table public.reports add column if not exists notified_at timestamptz;
alter table public.reports add column if not exists alert_claimed_at timestamptz;
create index if not exists reports_unnotified on public.reports (created_at) where notified_at is null;

-- The least time between two emails.
create or replace function public.report_alert_gap()
returns interval
language sql
immutable
set search_path = ''
as $$ select interval '5 minutes' $$;

-- ---------------------------------------------------------------------------
-- Claim what has not been told about. Answers {"rows": [...], "waiting": n}:
-- the rows to put in one email (oldest first, at most p_limit) and how many
-- more are left for the next. Empty when an email went out (or is going out)
-- within the gap. A claim that was never confirmed (the function died) is
-- claimed again after the gap, so a report is told about at least once.

create or replace function public.claim_report_alerts(p_limit int default 50)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  taken uuid[];
  result jsonb;
begin
  -- One claim at a time.
  perform pg_advisory_xact_lock(hashtextextended('hudhud.report_alert', 0));
  if exists (select 1 from public.reports r where r.alert_claimed_at > now() - public.report_alert_gap()) then
    return jsonb_build_object('rows', '[]'::jsonb, 'waiting', (select count(*) from public.reports r where r.notified_at is null));
  end if;
  select coalesce(array_agg(x.id), '{}') into taken from (
    select r.id from public.reports r where r.notified_at is null
    order by r.created_at, r.id limit greatest(1, least(coalesce(p_limit, 50), 200))
  ) x;
  update public.reports r set alert_claimed_at = now() where r.id = any (taken);
  select jsonb_build_object(
    'rows', coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id,
      'created_at', r.created_at,
      'reason', r.reason,
      'note', r.note,
      'target_user', r.target_user,
      'target_group', r.target_group,
      'target_name', r.target_name,
      'announcement_id', r.announcement_id,
      'announcement_text', r.announcement_text,
      'reporter', r.reporter,
      'reporter_handle', p.handle
    ) order by r.created_at, r.id), '[]'::jsonb),
    'waiting', (select count(*) from public.reports w where w.notified_at is null and not (w.id = any (taken))))
  into result
  from public.reports r left join public.profiles p on p.id = r.reporter
  where r.id = any (taken);
  return result;
end;
$$;

-- The email went: these are done.
create or replace function public.confirm_report_alerts(p_ids uuid[])
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  n int;
begin
  update public.reports r set notified_at = now() where r.id = any (p_ids) and r.notified_at is null;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- The email failed: hand them back, free to be claimed at once.
create or replace function public.release_report_alerts(p_ids uuid[])
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  n int;
begin
  update public.reports r set alert_claimed_at = null where r.id = any (p_ids) and r.notified_at is null;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Ask the function to look. Answers what it did: 'idle' (nothing waits),
-- 'resting' (an email went within the gap; the sweep will come back),
-- 'not set up' (no pg_net, no Vault, or the two secrets are missing), 'asked',
-- or 'failed'. It never raises: a report must be saved whatever happens here.

create or replace function public.report_alert_kick()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  if not exists (select 1 from public.reports r where r.notified_at is null) then return 'idle'; end if;
  if exists (select 1 from public.reports r where r.alert_claimed_at > now() - public.report_alert_gap()) then return 'resting'; end if;
  if to_regclass('vault.decrypted_secrets') is null
     or not exists (select 1 from pg_catalog.pg_proc f join pg_catalog.pg_namespace n on n.oid = f.pronamespace
                    where n.nspname = 'net' and f.proname = 'http_post') then
    return 'not set up';
  end if;
  execute $q$select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'report_alert_url' limit 1$q$ into v_url;
  execute $q$select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'report_alert_secret' limit 1$q$ into v_secret;
  if coalesce(btrim(v_url), '') = '' or coalesce(btrim(v_secret), '') = '' then return 'not set up'; end if;
  execute $q$select net.http_post(url := $1, headers := $2, body := '{}'::jsonb, timeout_milliseconds := 20000)$q$
    using btrim(v_url), jsonb_build_object('Content-Type', 'application/json', 'x-alert-secret', btrim(v_secret));
  return 'asked';
exception when others then
  raise warning 'report alert not asked for: %', sqlerrm;
  return 'failed';
end;
$$;

create or replace function public.report_alert_on_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.report_alert_kick();
  return null;
end;
$$;

drop trigger if exists on_report_alert on public.reports;
create trigger on_report_alert
  after insert on public.reports
  for each statement execute function public.report_alert_on_insert();

-- ---------------------------------------------------------------------------
-- Who may call what: the Edge Function (service role) and nobody else.

do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('report_alert_gap', 'claim_report_alerts', 'confirm_report_alerts', 'release_report_alerts',
                        'report_alert_kick', 'report_alert_on_insert')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- pg_net (the HTTP call) and pg_cron (the sweep). Both come with a hosted
-- project; where they cannot be made (a plain Postgres), the alert is simply
-- 'not set up' and reports are saved as before.

do $$
begin
  begin
    create extension if not exists pg_net with schema extensions;
  exception when others then
    raise notice 'pg_net not enabled here (%): report alerts are off', sqlerrm;
  end;
  begin
    create extension if not exists pg_cron with schema pg_catalog;
  exception when others then
    raise notice 'pg_cron not enabled here (%): no sweep for waiting reports', sqlerrm;
  end;
  if exists (select 1 from pg_catalog.pg_proc f join pg_catalog.pg_namespace n on n.oid = f.pronamespace
             where n.nspname = 'cron' and f.proname = 'schedule') then
    -- Scheduling a name again replaces the job.
    execute $q$select cron.schedule('report-alert-sweep', '*/5 * * * *', 'select public.report_alert_kick()')$q$;
  end if;
exception when others then
  raise notice 'report alert sweep not scheduled: %', sqlerrm;
end;
$$;
