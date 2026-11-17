/**
 * Sign in with Apple, server side: keep the refresh token Apple gives for a
 * person, and revoke it when their account is deleted (App Store Review
 * Guideline 5.1.1(v)).
 *
 * Pure but for what it is handed (`AppleDeps`: the environment, fetch,
 * WebCrypto, the token store), so it runs under Deno in the Edge Function and
 * under Jest in the app's tests (src/lib/server-functions.test.ts). No imports:
 * the app's TypeScript checks this file too.
 *
 * Apple's REST API, as documented (developer.apple.com/documentation/signinwithapplerestapi):
 *   POST https://appleid.apple.com/auth/token   client_id, client_secret, code, grant_type=authorization_code
 *     -> { access_token, refresh_token, id_token, … }; the code is single-use and valid five minutes;
 *        redirect_uri only when the authorisation request had one (a native sign-in has none).
 *   POST https://appleid.apple.com/auth/revoke  client_id, client_secret, token, token_type_hint=refresh_token
 *     -> 200 with no body, also when the token was already invalid; 400 { error } otherwise.
 *   client_secret: an ES256 JWT, header { alg, kid }, claims { iss: team id, iat, exp (at most
 *     15777000 s ahead), aud: https://appleid.apple.com, sub: the client id }.
 *
 * Nothing here ever fails the person: every outcome is a value, and a project
 * without the Apple secrets answers "not configured".
 */

export const APPLE_AUDIENCE = 'https://appleid.apple.com';
export const APPLE_TOKEN_URL = 'https://appleid.apple.com/auth/token';
export const APPLE_REVOKE_URL = 'https://appleid.apple.com/auth/revoke';
/** Apple refuses a client secret that expires more than this far ahead (six months). */
export const CLIENT_SECRET_MAX_SECONDS = 15777000;
/** Ours is made for one request and lives five minutes. */
export const CLIENT_SECRET_SECONDS = 300;
/** How long Apple is waited for. Deleting an account never waits longer. */
export const APPLE_TIMEOUT_MS = 8000;

export type AppleEnv = { teamId: string; keyId: string; privateKey: string; clientId: string };

/** The four secrets, or null when any is missing: the project is then "not configured". */
export function readAppleEnv(get: (name: string) => string | undefined): AppleEnv | null {
  const read = (name: string) => (get(name) ?? '').trim();
  const env = { teamId: read('APPLE_TEAM_ID'), keyId: read('APPLE_KEY_ID'), privateKey: read('APPLE_PRIVATE_KEY'), clientId: read('APPLE_CLIENT_ID') };
  return env.teamId && env.keyId && env.privateKey && env.clientId ? env : null;
}

// ---------------------------------------------------------------------------
// Base64, written out: the same under Deno, Node and Hermes.

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function base64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64[a >> 2] + B64[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? B64[((b & 15) << 2) | (c >> 6)] : '=';
    out += i + 2 < bytes.length ? B64[c & 63] : '=';
  }
  return out;
}

export function base64url(bytes: Uint8Array): string {
  return base64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Standard or URL-safe base64, padded or not. Null when it is not base64. */
export function fromBase64(text: string): Uint8Array | null {
  const clean = text.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  if (!/^[A-Za-z0-9+/]*$/.test(clean) || clean.length % 4 === 1) return null;
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let held = 0;
  let at = 0;
  for (const ch of clean) {
    held = (held << 6) | B64.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[at++] = (held >> bits) & 255;
    }
  }
  return out;
}

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

// ---------------------------------------------------------------------------
// The client secret

/**
 * The .p8 key as bytes (PKCS #8 DER). Takes the file as downloaded, the same
 * with its line breaks typed as "\n" (a secret pasted on one line), or the
 * bare base64. Null when it is none of those.
 */
export function pkcs8Of(pem: string): Uint8Array | null {
  const body = pem
    .replace(/\\r|\\n/g, '\n')
    .replace(/-----[A-Z ]+-----/g, '')
    .replace(/\s+/g, '');
  if (!body) return null;
  const bytes = fromBase64(body);
  return bytes && bytes.length > 0 ? bytes : null;
}

export type ClientSecretParts = {
  header: { alg: 'ES256'; kid: string };
  claims: { iss: string; iat: number; exp: number; aud: string; sub: string };
};

/** What the client secret says, for `clientId` (the App ID a token belongs to) at `nowSeconds`. */
export function clientSecretParts(env: AppleEnv, clientId: string, nowSeconds: number, lifetime = CLIENT_SECRET_SECONDS): ClientSecretParts {
  const iat = Math.floor(nowSeconds);
  const life = Math.max(1, Math.min(Math.floor(lifetime), CLIENT_SECRET_MAX_SECONDS));
  return {
    header: { alg: 'ES256', kid: env.keyId },
    claims: { iss: env.teamId, iat, exp: iat + life, aud: APPLE_AUDIENCE, sub: clientId },
  };
}

/** The slice of WebCrypto this needs (Deno's `crypto.subtle`, Node's `webcrypto.subtle`). */
export type Signer = {
  importKey: (format: 'pkcs8', key: Uint8Array, algorithm: { name: 'ECDSA'; namedCurve: 'P-256' }, extractable: boolean, usages: 'sign'[]) => Promise<unknown>;
  sign: (algorithm: { name: 'ECDSA'; hash: 'SHA-256' }, key: never, data: Uint8Array) => Promise<ArrayBuffer>;
};

/**
 * The signed client secret: header.claims.signature, ES256. WebCrypto's ECDSA
 * signature is already the raw r‖s a JWT wants (64 bytes), not DER.
 * Throws when the key cannot be read: callers treat that as "not configured".
 */
export async function clientSecret(env: AppleEnv, clientId: string, nowSeconds: number, subtle: Signer): Promise<string> {
  const der = pkcs8Of(env.privateKey);
  if (!der) throw new Error('APPLE_PRIVATE_KEY is not a .p8 key');
  const parts = clientSecretParts(env, clientId, nowSeconds);
  const signing = `${base64url(utf8(JSON.stringify(parts.header)))}.${base64url(utf8(JSON.stringify(parts.claims)))}`;
  const key = await subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const signature = await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key as never, utf8(signing));
  return `${signing}.${base64url(new Uint8Array(signature))}`;
}

// ---------------------------------------------------------------------------
// The two requests

export type FormRequest = { url: string; method: 'POST'; headers: { 'content-type': string }; body: string };

function form(url: string, fields: [string, string][]): FormRequest {
  const body = fields.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  return { url, method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body };
}

/** Exchange a one-time authorisation code. No redirect_uri: the native sign-in had none. */
export function tokenRequest(clientId: string, secret: string, code: string): FormRequest {
  return form(APPLE_TOKEN_URL, [
    ['client_id', clientId],
    ['client_secret', secret],
    ['code', code],
    ['grant_type', 'authorization_code'],
  ]);
}

export function revokeRequest(clientId: string, secret: string, refreshToken: string): FormRequest {
  return form(APPLE_REVOKE_URL, [
    ['client_id', clientId],
    ['client_secret', secret],
    ['token', refreshToken],
    ['token_type_hint', 'refresh_token'],
  ]);
}

/**
 * The `sub` (Apple's id for the person) of an id token. Not verified: it is
 * read only from Apple's own answer to our request, over TLS.
 */
export function subjectOf(idToken: unknown): string | null {
  if (typeof idToken !== 'string') return null;
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  const bytes = fromBase64(parts[1]);
  if (!bytes) return null;
  try {
    const claims = JSON.parse(new TextDecoder().decode(bytes)) as { sub?: unknown };
    return typeof claims.sub === 'string' && claims.sub ? claims.sub : null;
  } catch {
    return null;
  }
}

/** Apple's `{ "error": "invalid_grant" }`, as a short word for the log. Never the body itself. */
export function appleErrorOf(body: unknown): string {
  const error = (body as { error?: unknown } | null)?.error;
  return typeof error === 'string' && /^[a-z_]{1,40}$/.test(error) ? error : 'unknown';
}

// ---------------------------------------------------------------------------
// Keeping and revoking

export type HttpAnswer = { ok: boolean; status: number; json: () => Promise<unknown> };
export type Http = (request: FormRequest, timeoutMs: number) => Promise<HttpAnswer>;

export type TokenStore = {
  /** Apple's id for this user (their Apple identity's `sub`), or null when they have no Apple identity. */
  appleSubject: (userId: string) => Promise<string | null>;
  save: (userId: string, refreshToken: string, clientId: string) => Promise<void>;
  read: (userId: string) => Promise<{ refreshToken: string; clientId: string } | null>;
  remove: (userId: string) => Promise<void>;
};

export type AppleDeps = {
  env: AppleEnv | null;
  http: Http;
  subtle: Signer;
  /** Milliseconds. */
  now: () => number;
  store: TokenStore;
  /** For the function's log: short words, never a token or a code. */
  log: (message: string) => void;
};

export type KeepResult =
  | { stored: true }
  | { stored: false; reason: 'not_configured' | 'no_code' | 'not_apple' | 'apple_refused' | 'unreachable' | 'mismatch' | 'no_token' | 'store_failed' };

/**
 * Right after an Apple sign-in: exchange the authorisation code and keep the
 * refresh token. Anything short of that is "not stored", said quietly: a
 * project without the secrets, Expo Go (whose client id is host.exp.Exponent,
 * which our key cannot speak for: Apple answers invalid_client), a used or
 * expired code, Apple being down. The sign-in itself has already happened.
 */
export async function keepToken(deps: AppleDeps, userId: string, code: unknown): Promise<KeepResult> {
  if (!deps.env) return { stored: false, reason: 'not_configured' };
  if (typeof code !== 'string' || code.length === 0 || code.length > 4096) return { stored: false, reason: 'no_code' };
  let subject: string | null;
  try {
    subject = await deps.store.appleSubject(userId);
  } catch {
    deps.log('apple keep: could not read the user');
    return { stored: false, reason: 'store_failed' };
  }
  if (!subject) return { stored: false, reason: 'not_apple' };

  let secret: string;
  try {
    secret = await clientSecret(deps.env, deps.env.clientId, deps.now() / 1000, deps.subtle);
  } catch {
    deps.log('apple keep: the private key could not be used');
    return { stored: false, reason: 'not_configured' };
  }
  let answer: HttpAnswer;
  let body: unknown;
  try {
    answer = await deps.http(tokenRequest(deps.env.clientId, secret, code), APPLE_TIMEOUT_MS);
    body = await answer.json().catch(() => null);
  } catch {
    deps.log('apple keep: Apple could not be reached');
    return { stored: false, reason: 'unreachable' };
  }
  if (!answer.ok) {
    deps.log(`apple keep: Apple refused the code (${answer.status} ${appleErrorOf(body)})`);
    return { stored: false, reason: 'apple_refused' };
  }
  const tokens = body as { refresh_token?: unknown; id_token?: unknown } | null;
  const refresh = tokens?.refresh_token;
  if (typeof refresh !== 'string' || !refresh || refresh.length > 4096) return { stored: false, reason: 'no_token' };
  // The code must be this person's own: a token for someone else's Apple ID is never kept under their account.
  if (subjectOf(tokens?.id_token) !== subject) {
    deps.log('apple keep: the code was for another Apple ID');
    return { stored: false, reason: 'mismatch' };
  }
  try {
    await deps.store.save(userId, refresh, deps.env.clientId);
  } catch {
    deps.log('apple keep: the token could not be saved');
    return { stored: false, reason: 'store_failed' };
  }
  return { stored: true };
}

export type RevokeResult =
  | { revoked: true }
  | { revoked: false; reason: 'none' | 'not_configured' | 'apple_refused' | 'unreachable' | 'store_failed' };

/**
 * Before the account is deleted: revoke the kept token at Apple. "none" for an
 * account that never signed in with Apple (or whose token was never kept). It
 * never throws and never waits on Apple past `APPLE_TIMEOUT_MS`: the caller
 * deletes the account whatever this answers.
 */
export async function revokeToken(deps: AppleDeps, userId: string): Promise<RevokeResult> {
  let kept: { refreshToken: string; clientId: string } | null;
  try {
    kept = await deps.store.read(userId);
  } catch {
    deps.log('apple revoke: the token could not be read');
    return { revoked: false, reason: 'store_failed' };
  }
  if (!kept) return { revoked: false, reason: 'none' };
  if (!deps.env) {
    deps.log('apple revoke: a token is kept but the Apple secrets are not set');
    return { revoked: false, reason: 'not_configured' };
  }
  let answer: HttpAnswer;
  let body: unknown = null;
  try {
    // For the client the token was issued to: Apple revokes for no other.
    const secret = await clientSecret(deps.env, kept.clientId, deps.now() / 1000, deps.subtle);
    answer = await deps.http(revokeRequest(kept.clientId, secret, kept.refreshToken), APPLE_TIMEOUT_MS);
    if (!answer.ok) body = await answer.json().catch(() => null);
  } catch {
    deps.log('apple revoke: Apple could not be reached');
    return { revoked: false, reason: 'unreachable' };
  }
  if (!answer.ok) {
    deps.log(`apple revoke: Apple refused (${answer.status} ${appleErrorOf(body)})`);
    return { revoked: false, reason: 'apple_refused' };
  }
  // Revoked (or already invalid, which Apple also answers 200 for): the token is of no more use.
  await deps.store.remove(userId).catch(() => deps.log('apple revoke: revoked, but the row could not be removed'));
  return { revoked: true };
}

/** The function's one entry: `{ action: 'keep', code }` or `{ action: 'revoke' }`, for the signed-in caller only. */
export async function handleApple(deps: AppleDeps, userId: string, body: unknown): Promise<KeepResult | RevokeResult | { error: 'bad_request' }> {
  const request = (body ?? {}) as { action?: unknown; code?: unknown };
  if (request.action === 'keep') return keepToken(deps, userId, request.code);
  if (request.action === 'revoke') return revokeToken(deps, userId);
  return { error: 'bad_request' };
}
