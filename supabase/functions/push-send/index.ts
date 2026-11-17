/**
 * push-send: sends the pushes the database queued, through Expo's push service.
 *
 * Called by the database (pg_net: a trigger on `push_outbox` and a sweep every
 * five minutes, supabase/migrations/20261116250000_push.sql) with the shared
 * secret in `x-alert-secret`: PUSH_SEND_SECRET, or REPORT_ALERT_SECRET when
 * that is not set (one secret for both functions). `verify_jwt` is off
 * (supabase/config.toml): the secret is the check, and without one set the
 * function answers 503 to everyone. The request's body is never read.
 *
 * The logic is ../_shared/push.ts (tested in the app's Jest); this file is the
 * wiring.
 */
import { adminClient, json, post } from '../_shared/deno.ts';
import { PUSH_SECRET_HEADER, type PushDeps, sendPushes } from '../_shared/push.ts';

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const admin = adminClient();
  if (!admin) return json({ error: 'not_configured' }, 500);

  const call = async (name: string, args?: Record<string, unknown>) => {
    const { data, error } = await admin.rpc(name, args);
    if (error) throw new Error(error.message);
    return data as unknown;
  };
  const deps: PushDeps = {
    secret: Deno.env.get('PUSH_SEND_SECRET') || Deno.env.get('REPORT_ALERT_SECRET') || undefined,
    given: req.headers.get(PUSH_SECRET_HEADER),
    accessToken: Deno.env.get('EXPO_ACCESS_TOKEN') || undefined,
    http: post,
    db: {
      claim: () => call('claim_push'),
      finish: async (sent, retry, dead, tickets) => void (await call('finish_push', { p_sent: sent, p_retry: retry, p_dead: dead, p_tickets: tickets })),
      claimReceipts: () => call('claim_push_receipts'),
      finishReceipts: async (checked, dead) => void (await call('finish_push_receipts', { p_checked: checked, p_dead: dead })),
    },
    log: (message) => console.log(message),
  };
  const answer = await sendPushes(deps);
  return json(answer.body, answer.status);
});
