/**
 * report-alert: emails the owner the reports not yet told about.
 *
 * Called by the database (pg_net: a trigger on `reports` and a sweep every
 * five minutes, supabase/migrations/20261116220000_report_alerts.sql) with the
 * shared secret in `x-alert-secret`. `verify_jwt` is off for this function
 * (supabase/config.toml): the secret is the check, and without
 * REPORT_ALERT_SECRET set the function answers 503 to everyone. The request's
 * body is never read: the rows come from the database.
 *
 * The logic is ../_shared/reports.ts (tested in the app's Jest); this file is
 * the wiring.
 */
import { adminClient, json, post } from '../_shared/deno.ts';
import { ALERT_SECRET_HEADER, type AlertDeps, alertReports } from '../_shared/reports.ts';

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const admin = adminClient();
  if (!admin) return json({ error: 'not_configured' }, 500);

  const call = async (name: string, args?: Record<string, unknown>) => {
    const { data, error } = await admin.rpc(name, args);
    if (error) throw new Error(error.message);
    return data as unknown;
  };
  const deps: AlertDeps = {
    secret: Deno.env.get('REPORT_ALERT_SECRET') || undefined,
    given: req.headers.get(ALERT_SECRET_HEADER),
    resendKey: Deno.env.get('RESEND_API_KEY') || undefined,
    to: Deno.env.get('REPORT_ALERT_TO') || undefined,
    from: Deno.env.get('REPORT_ALERT_FROM') || undefined,
    http: post,
    db: {
      claim: () => call('claim_report_alerts'),
      confirm: async (ids) => void (await call('confirm_report_alerts', { p_ids: ids })),
      release: async (ids) => void (await call('release_report_alerts', { p_ids: ids })),
    },
    log: (message) => console.log(message),
  };
  const answer = await alertReports(deps);
  return json(answer.body, answer.status);
});
