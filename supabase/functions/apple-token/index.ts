/**
 * apple-token: keeps and revokes a person's Sign in with Apple refresh token.
 *
 *   POST { "action": "keep", "code": "<authorizationCode>" }  right after an Apple sign-in
 *   POST { "action": "revoke" }                               just before the account is deleted
 *
 * The caller is whoever the JWT in `Authorization` says (checked by the
 * platform, `verify_jwt` on, and again here with the Auth server): a user id in
 * the body is never read. It always answers 200 with what happened
 * (`{ stored }` / `{ revoked }` and a reason), because nothing here may fail a
 * sign-in or hold up a deletion. Without the four APPLE_ secrets it answers
 * "not_configured" and stores and revokes nothing.
 *
 * The logic is ../_shared/apple.ts (tested in the app's Jest); this file is
 * the wiring. No CORS: the only caller is the native app.
 */
import { type AppleDeps, handleApple, readAppleEnv, type Signer } from '../_shared/apple.ts';
import { adminClient, json, post } from '../_shared/deno.ts';

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const admin = adminClient();
  if (!admin) return json({ error: 'not_configured' }, 500);

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'unauthorized' }, 401);
  const { data, error } = await admin.auth.getUser(token);
  const user = data?.user;
  if (error || !user) return json({ error: 'unauthorized' }, 401);

  const deps: AppleDeps = {
    env: readAppleEnv((name) => Deno.env.get(name)),
    http: post,
    subtle: crypto.subtle as unknown as Signer,
    now: () => Date.now(),
    log: (message) => console.log(message),
    store: {
      // From the user the Auth server just returned for this JWT: their Apple identity's `sub`.
      appleSubject: async () => {
        const apple = (user.identities ?? []).find((identity) => identity.provider === 'apple');
        const sub = apple?.identity_data?.sub ?? apple?.id;
        return typeof sub === 'string' && sub ? sub : null;
      },
      save: async (userId, refreshToken, clientId) => {
        const { error } = await admin
          .from('apple_tokens')
          .upsert({ user_id: userId, refresh_token: refreshToken, client_id: clientId, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
        if (error) throw new Error(error.message);
      },
      read: async (userId) => {
        const { data, error } = await admin.from('apple_tokens').select('refresh_token, client_id').eq('user_id', userId).maybeSingle();
        if (error) throw new Error(error.message);
        return data ? { refreshToken: data.refresh_token as string, clientId: data.client_id as string } : null;
      },
      remove: async (userId) => {
        const { error } = await admin.from('apple_tokens').delete().eq('user_id', userId);
        if (error) throw new Error(error.message);
      },
    },
  };

  const body = await req.json().catch(() => null);
  const result = await handleApple(deps, user.id, body);
  return json(result, 'error' in result ? 400 : 200);
});
