/**
 * The Edge Functions' logic (supabase/functions/_shared), run here with fetch,
 * the database and the environment stood in for: nothing leaves the machine,
 * and no email is ever sent. The Deno entry files (index.ts, deno.ts) are
 * wiring only and are not run here.
 */
import {
  APPLE_REVOKE_URL,
  APPLE_TOKEN_URL,
  type AppleDeps,
  type AppleEnv,
  base64,
  base64url,
  CLIENT_SECRET_MAX_SECONDS,
  clientSecret,
  clientSecretParts,
  type FormRequest,
  fromBase64,
  handleApple,
  keepToken,
  pkcs8Of,
  readAppleEnv,
  revokeRequest,
  revokeToken,
  type Signer,
  subjectOf,
  tokenRequest,
} from '../../supabase/functions/_shared/apple';
import {
  actionsFor,
  type AlertDeps,
  alertReports,
  emailFor,
  idempotencyKey,
  type JsonRequest,
  plain,
  readClaim,
  sameSecret,
  sendRequest,
  when,
} from '../../supabase/functions/_shared/reports';

// Node's WebCrypto: the same interface Deno gives the function.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const webcrypto = (globalThis.crypto?.subtle ? globalThis.crypto : require('crypto').webcrypto) as Crypto;
const subtle = webcrypto.subtle as unknown as Signer;
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const jwtPart = (jwt: string, i: number) => JSON.parse(text(fromBase64(jwt.split('.')[i])!));
const idToken = (sub: string) => `${base64url(new TextEncoder().encode('{"alg":"RS256"}'))}.${base64url(new TextEncoder().encode(JSON.stringify({ sub })))}.sig`;

/** A throwaway P-256 key, as Apple's .p8 file would hold it. */
async function testKey() {
  const pair = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const der = base64(new Uint8Array(await webcrypto.subtle.exportKey('pkcs8', pair.privateKey)));
  const pem = `-----BEGIN PRIVATE KEY-----\n${der.match(/.{1,64}/g)!.join('\n')}\n-----END PRIVATE KEY-----\n`;
  return { pem, publicKey: pair.publicKey };
}

describe('apple: environment and client secret', () => {
  const env: AppleEnv = { teamId: 'TEAM123456', keyId: 'KEY1234567', privateKey: 'x', clientId: 'com.hudhudapp.ios' };

  test('all four secrets or nothing', () => {
    const all: Record<string, string> = { APPLE_TEAM_ID: ' TEAM123456 ', APPLE_KEY_ID: 'KEY1234567', APPLE_PRIVATE_KEY: 'pem', APPLE_CLIENT_ID: 'com.hudhudapp.ios' };
    expect(readAppleEnv((n) => all[n])).toEqual({ teamId: 'TEAM123456', keyId: 'KEY1234567', privateKey: 'pem', clientId: 'com.hudhudapp.ios' });
    for (const missing of Object.keys(all)) {
      expect(readAppleEnv((n) => (n === missing ? undefined : all[n]))).toBeNull();
      expect(readAppleEnv((n) => (n === missing ? '  ' : all[n]))).toBeNull();
    }
    expect(readAppleEnv(() => undefined)).toBeNull();
  });

  test('the claims Apple asks for', () => {
    const parts = clientSecretParts(env, 'com.hudhudapp.ios', 1_800_000_000.7);
    expect(parts.header).toEqual({ alg: 'ES256', kid: 'KEY1234567' });
    expect(parts.claims).toEqual({ iss: 'TEAM123456', iat: 1_800_000_000, exp: 1_800_000_300, aud: 'https://appleid.apple.com', sub: 'com.hudhudapp.ios' });
  });

  test('never past the six months Apple allows', () => {
    const parts = clientSecretParts(env, 'c', 1000, 10 ** 9);
    expect(parts.claims.exp - parts.claims.iat).toBe(CLIENT_SECRET_MAX_SECONDS);
    expect(clientSecretParts(env, 'c', 1000, -5).claims.exp).toBe(1001);
  });

  test('the key file is read however it was pasted', async () => {
    const { pem } = await testKey();
    const der = pkcs8Of(pem)!;
    expect(der.length).toBeGreaterThan(100);
    expect(pkcs8Of(pem.replace(/\n/g, '\\n'))).toEqual(der);
    expect(pkcs8Of(pem.replace(/-----[A-Z ]+-----/g, '').replace(/\s/g, ''))).toEqual(der);
    expect(pkcs8Of(pem.replace(/\n/g, '\r\n'))).toEqual(der);
    expect(pkcs8Of('')).toBeNull();
    expect(pkcs8Of('not a key!')).toBeNull();
  });

  test('a signed ES256 token that the public key verifies', async () => {
    const { pem, publicKey } = await testKey();
    const jwt = await clientSecret({ ...env, privateKey: pem }, 'com.hudhudapp.ios', 1_800_000_000, subtle);
    const [header, claims, signature] = jwt.split('.');
    expect(jwtPart(jwt, 0)).toEqual({ alg: 'ES256', kid: 'KEY1234567' });
    expect(jwtPart(jwt, 1)).toEqual({ iss: 'TEAM123456', iat: 1_800_000_000, exp: 1_800_000_300, aud: 'https://appleid.apple.com', sub: 'com.hudhudapp.ios' });
    expect(jwt).not.toMatch(/[+/=]/);
    const raw = fromBase64(signature)!;
    // Raw r‖s, as a JWT wants: 64 bytes, not DER.
    expect(raw.length).toBe(64);
    const ok = await webcrypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, publicKey, Uint8Array.from(raw), new TextEncoder().encode(`${header}.${claims}`));
    expect(ok).toBe(true);
  });

  test('a key that is not one throws, and callers treat it as not configured', async () => {
    await expect(clientSecret({ ...env, privateKey: 'nonsense!' }, 'c', 1, subtle)).rejects.toThrow();
  });

  test('base64 round trip, any length', () => {
    for (let n = 0; n < 40; n++) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + n) % 256);
      expect(Array.from(fromBase64(base64url(bytes))!)).toEqual(Array.from(bytes));
    }
    // RFC 4648's own examples.
    const ascii = (t: string) => new TextEncoder().encode(t);
    expect(['', 'f', 'fo', 'foo', 'foob', 'fooba', 'foobar'].map((t) => base64(ascii(t)))).toEqual(['', 'Zg==', 'Zm8=', 'Zm9v', 'Zm9vYg==', 'Zm9vYmE=', 'Zm9vYmFy']);
    expect(base64url(Uint8Array.from([251, 255, 254]))).toBe('-__-');
    expect(base64(Uint8Array.from([251, 255, 254]))).toBe('+//+');
    expect(fromBase64('a')).toBeNull();
    expect(fromBase64('a b')).toBeNull();
  });
});

describe('apple: the two requests', () => {
  test('exchanging the code', () => {
    const r = tokenRequest('com.hudhudapp.ios', 'sec.ret', 'c0de/with+odd=chars');
    expect(r.url).toBe(APPLE_TOKEN_URL);
    expect(r.url).toBe('https://appleid.apple.com/auth/token');
    expect(r.method).toBe('POST');
    expect(r.headers).toEqual({ 'content-type': 'application/x-www-form-urlencoded' });
    expect(r.body).toBe('client_id=com.hudhudapp.ios&client_secret=sec.ret&code=c0de%2Fwith%2Bodd%3Dchars&grant_type=authorization_code');
    // A native sign-in has no redirect URI, so none is sent.
    expect(r.body).not.toContain('redirect_uri');
  });

  test('revoking the refresh token', () => {
    const r = revokeRequest('com.hudhudapp.ios', 'sec.ret', 'r.token&x');
    expect(r.url).toBe(APPLE_REVOKE_URL);
    expect(r.url).toBe('https://appleid.apple.com/auth/revoke');
    expect(r.body).toBe('client_id=com.hudhudapp.ios&client_secret=sec.ret&token=r.token%26x&token_type_hint=refresh_token');
  });

  test('the subject of an id token', () => {
    expect(subjectOf(idToken('001234.abc.5678'))).toBe('001234.abc.5678');
    expect(subjectOf('a.b')).toBeNull();
    expect(subjectOf('a.!!!.c')).toBeNull();
    expect(subjectOf(`a.${base64url(new TextEncoder().encode('[1]'))}.c`)).toBeNull();
    expect(subjectOf(`a.${base64url(new TextEncoder().encode('{"sub":7}'))}.c`)).toBeNull();
    expect(subjectOf(undefined)).toBeNull();
  });
});

type Fake = AppleDeps & { calls: FormRequest[]; logs: string[]; rows: Map<string, { refreshToken: string; clientId: string }> };

async function fake(over: Partial<AppleDeps> & { answer?: { ok: boolean; status: number; body?: unknown } | 'throw'; subject?: string | null } = {}): Promise<Fake> {
  const { pem } = await testKey();
  const calls: FormRequest[] = [];
  const logs: string[] = [];
  const rows = new Map<string, { refreshToken: string; clientId: string }>();
  const answer = over.answer ?? { ok: true, status: 200, body: { refresh_token: 'r.fresh', id_token: idToken('apple-sub-1'), access_token: 'a.secret' } };
  return {
    env: { teamId: 'TEAM123456', keyId: 'KEY1234567', privateKey: pem, clientId: 'com.hudhudapp.ios' },
    subtle,
    now: () => 1_800_000_000_000,
    http: async (request) => {
      calls.push(request);
      if (answer === 'throw') throw new Error('timed out');
      return { ok: answer.ok, status: answer.status, json: async () => answer.body };
    },
    store: {
      appleSubject: async () => (over.subject === undefined ? 'apple-sub-1' : over.subject),
      save: async (id, refreshToken, clientId) => void rows.set(id, { refreshToken, clientId }),
      read: async (id) => rows.get(id) ?? null,
      remove: async (id) => void rows.delete(id),
    },
    log: (m) => logs.push(m),
    ...over,
    calls,
    logs,
    rows,
  };
}

describe('apple: keeping the token after sign-in', () => {
  test('a good code is exchanged and the refresh token kept', async () => {
    const deps = await fake();
    expect(await keepToken(deps, 'user-1', 'the-code')).toEqual({ stored: true });
    expect(deps.rows.get('user-1')).toEqual({ refreshToken: 'r.fresh', clientId: 'com.hudhudapp.ios' });
    expect(deps.calls).toHaveLength(1);
    const sent = new URLSearchParams(deps.calls[0].body);
    expect(deps.calls[0].url).toBe('https://appleid.apple.com/auth/token');
    expect(sent.get('code')).toBe('the-code');
    expect(sent.get('grant_type')).toBe('authorization_code');
    expect(sent.get('client_id')).toBe('com.hudhudapp.ios');
    expect(jwtPart(sent.get('client_secret')!, 1)).toMatchObject({ iss: 'TEAM123456', sub: 'com.hudhudapp.ios', iat: 1_800_000_000 });
    expect(deps.logs).toEqual([]);
  });

  test('a project without the secrets stores nothing and calls no one', async () => {
    const deps = await fake({ env: null });
    expect(await keepToken(deps, 'user-1', 'the-code')).toEqual({ stored: false, reason: 'not_configured' });
    expect(deps.calls).toHaveLength(0);
    expect(deps.rows.size).toBe(0);
  });

  test('a key that cannot be used is the same as no secrets', async () => {
    const deps = await fake();
    deps.env = { ...deps.env!, privateKey: 'not a key' };
    expect(await keepToken(deps, 'user-1', 'the-code')).toEqual({ stored: false, reason: 'not_configured' });
    expect(deps.calls).toHaveLength(0);
  });

  test('no code, or not a code', async () => {
    const deps = await fake();
    for (const code of [undefined, null, '', 7, {}, 'x'.repeat(5000)]) {
      expect(await keepToken(deps, 'user-1', code)).toEqual({ stored: false, reason: 'no_code' });
    }
    expect(deps.calls).toHaveLength(0);
  });

  test('an account with no Apple identity is never sent to Apple', async () => {
    const deps = await fake({ subject: null });
    expect(await keepToken(deps, 'user-1', 'the-code')).toEqual({ stored: false, reason: 'not_apple' });
    expect(deps.calls).toHaveLength(0);
  });

  test('Expo Go: Apple refuses the client, quietly', async () => {
    const deps = await fake({ answer: { ok: false, status: 400, body: { error: 'invalid_client' } } });
    expect(await keepToken(deps, 'user-1', 'the-code')).toEqual({ stored: false, reason: 'apple_refused' });
    expect(deps.rows.size).toBe(0);
    expect(deps.logs).toEqual(['apple keep: Apple refused the code (400 invalid_client)']);
  });

  test('a used or expired code', async () => {
    const deps = await fake({ answer: { ok: false, status: 400, body: { error: 'invalid_grant' } } });
    expect(await keepToken(deps, 'user-1', 'the-code')).toEqual({ stored: false, reason: 'apple_refused' });
  });

  test('Apple unreachable', async () => {
    const deps = await fake({ answer: 'throw' });
    expect(await keepToken(deps, 'user-1', 'the-code')).toEqual({ stored: false, reason: 'unreachable' });
    expect(deps.rows.size).toBe(0);
  });

  test("a code for someone else's Apple ID is not kept", async () => {
    const deps = await fake({ subject: 'apple-sub-OTHER' });
    expect(await keepToken(deps, 'user-1', 'the-code')).toEqual({ stored: false, reason: 'mismatch' });
    expect(deps.rows.size).toBe(0);
  });

  test('an answer with no refresh token', async () => {
    const deps = await fake({ answer: { ok: true, status: 200, body: { id_token: idToken('apple-sub-1') } } });
    expect(await keepToken(deps, 'user-1', 'the-code')).toEqual({ stored: false, reason: 'no_token' });
    const html = await fake({ answer: { ok: true, status: 200, body: null } });
    expect(await keepToken(html, 'user-1', 'the-code')).toEqual({ stored: false, reason: 'no_token' });
  });

  test('a store that fails is an answer, not a throw', async () => {
    const deps = await fake();
    deps.store.save = async () => {
      throw new Error('db down');
    };
    expect(await keepToken(deps, 'user-1', 'the-code')).toEqual({ stored: false, reason: 'store_failed' });
    deps.store.appleSubject = async () => {
      throw new Error('db down');
    };
    expect(await keepToken(deps, 'user-1', 'the-code')).toEqual({ stored: false, reason: 'store_failed' });
  });

  test('a new sign-in replaces the kept token', async () => {
    const deps = await fake();
    deps.rows.set('user-1', { refreshToken: 'r.old', clientId: 'com.hudhudapp.ios' });
    await keepToken(deps, 'user-1', 'the-code');
    expect(deps.rows.get('user-1')!.refreshToken).toBe('r.fresh');
  });

  test('nothing secret is ever logged', async () => {
    for (const answer of [{ ok: false, status: 400, body: { error: 'r.fresh the-code <script>' } }, 'throw' as const]) {
      const deps = await fake({ answer });
      await keepToken(deps, 'user-1', 'the-code');
      deps.rows.set('user-1', { refreshToken: 'r.fresh', clientId: 'com.hudhudapp.ios' });
      await revokeToken(deps, 'user-1');
      const said = deps.logs.join('\n');
      expect(said).not.toContain('the-code');
      expect(said).not.toContain('r.fresh');
      expect(said).not.toContain('script');
    }
  });
});

describe('apple: revoking before the account is deleted', () => {
  test('revoked at Apple, then the row is gone', async () => {
    const deps = await fake({ answer: { ok: true, status: 200 } });
    deps.rows.set('user-1', { refreshToken: 'r.kept', clientId: 'com.hudhudapp.ios' });
    expect(await revokeToken(deps, 'user-1')).toEqual({ revoked: true });
    expect(deps.rows.size).toBe(0);
    const sent = new URLSearchParams(deps.calls[0].body);
    expect(deps.calls[0].url).toBe('https://appleid.apple.com/auth/revoke');
    expect(sent.get('token')).toBe('r.kept');
    expect(sent.get('token_type_hint')).toBe('refresh_token');
    expect(sent.get('client_id')).toBe('com.hudhudapp.ios');
  });

  test('for the client the token was issued to, whatever the secret says now', async () => {
    const deps = await fake({ answer: { ok: true, status: 200 } });
    deps.rows.set('user-1', { refreshToken: 'r.kept', clientId: 'com.hudhudapp.old' });
    await revokeToken(deps, 'user-1');
    const sent = new URLSearchParams(deps.calls[0].body);
    expect(sent.get('client_id')).toBe('com.hudhudapp.old');
    expect(jwtPart(sent.get('client_secret')!, 1).sub).toBe('com.hudhudapp.old');
  });

  test('Google and email accounts: nothing kept, nothing asked of Apple', async () => {
    const deps = await fake();
    expect(await revokeToken(deps, 'user-1')).toEqual({ revoked: false, reason: 'none' });
    expect(deps.calls).toHaveLength(0);
  });

  test("only the caller's own token", async () => {
    const deps = await fake({ answer: { ok: true, status: 200 } });
    deps.rows.set('user-2', { refreshToken: 'r.other', clientId: 'com.hudhudapp.ios' });
    expect(await revokeToken(deps, 'user-1')).toEqual({ revoked: false, reason: 'none' });
    expect(deps.rows.has('user-2')).toBe(true);
  });

  test('no secrets: an answer, and the row is left for the cascade', async () => {
    const deps = await fake({ env: null });
    deps.rows.set('user-1', { refreshToken: 'r.kept', clientId: 'com.hudhudapp.ios' });
    expect(await revokeToken(deps, 'user-1')).toEqual({ revoked: false, reason: 'not_configured' });
    expect(deps.calls).toHaveLength(0);
  });

  test('Apple unreachable or refusing never throws', async () => {
    const down = await fake({ answer: 'throw' });
    down.rows.set('user-1', { refreshToken: 'r.kept', clientId: 'com.hudhudapp.ios' });
    expect(await revokeToken(down, 'user-1')).toEqual({ revoked: false, reason: 'unreachable' });
    const refused = await fake({ answer: { ok: false, status: 400, body: { error: 'invalid_client' } } });
    refused.rows.set('user-1', { refreshToken: 'r.kept', clientId: 'com.hudhudapp.ios' });
    expect(await revokeToken(refused, 'user-1')).toEqual({ revoked: false, reason: 'apple_refused' });
    expect(refused.logs).toEqual(['apple revoke: Apple refused (400 invalid_client)']);
    const broken = await fake();
    broken.store.read = async () => {
      throw new Error('db down');
    };
    expect(await revokeToken(broken, 'user-1')).toEqual({ revoked: false, reason: 'store_failed' });
  });

  test('the entry takes keep and revoke and nothing else', async () => {
    const deps = await fake();
    expect(await handleApple(deps, 'user-1', { action: 'keep', code: 'the-code' })).toEqual({ stored: true });
    deps.http = async () => ({ ok: true, status: 200, json: async () => null });
    expect(await handleApple(deps, 'user-1', { action: 'revoke', user_id: 'user-2' })).toEqual({ revoked: true });
    for (const body of [null, undefined, 'keep', {}, { action: 'delete' }, []]) {
      expect(await handleApple(deps, 'user-1', body)).toEqual({ error: 'bad_request' });
    }
  });
});

// ---------------------------------------------------------------------------

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const person = { id: U(1), created_at: '2026-11-16T14:03:22.123456+00:00', reason: 'photo', note: 'not ok', target_user: U(2), target_group: null, target_name: 'Esa Khan @esa_k', announcement_id: null, announcement_text: null, reporter: U(3), reporter_handle: 'dawud' };
const group = { ...person, id: U(4), reason: 'name', note: null, target_user: null, target_group: U(5), target_name: 'Bad Halaqa' };
const announcement = { ...person, id: U(6), reason: 'spam', target_user: U(7), target_group: U(5), target_name: 'Open Halaqa', announcement_id: U(8), announcement_text: 'Buy now' };

describe('reports: reading the claim', () => {
  test('rows as the database gives them', () => {
    const { rows, waiting } = readClaim({ rows: [person, group, announcement], waiting: 2 });
    expect(waiting).toBe(2);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toEqual({
      id: U(1), createdAt: person.created_at, reason: 'photo', note: 'not ok', targetUser: U(2), targetGroup: null,
      targetName: 'Esa Khan @esa_k', announcementId: null, announcementText: null, reporter: U(3), reporterHandle: 'dawud',
    });
  });

  test('damaged answers give nothing rather than throw', () => {
    for (const bad of [null, undefined, 7, 'x', [], {}, { rows: 'x' }, { rows: [null, 7, {}, { id: 'not-a-uuid' }] }]) {
      expect(readClaim(bad)).toEqual({ rows: [], waiting: 0 });
    }
    const odd = readClaim({ rows: [{ id: U(1).toUpperCase(), reason: "x'; drop", target_user: "1' or '1'='1", reporter_handle: 'Bad Handle', created_at: 5 }], waiting: -3 });
    expect(odd.rows[0]).toMatchObject({ id: U(1), reason: 'other', targetUser: null, reporterHandle: null, createdAt: '' });
    expect(odd.waiting).toBe(0);
  });
});

describe('reports: the email', () => {
  test('one person, with the SQL to act', () => {
    const { rows } = readClaim({ rows: [person] });
    const email = emailFor(rows);
    expect(email.subject).toBe('Hudhud: 1 new report');
    expect(email.text).toBe(
      [
        '1 new report in Hudhud.',
        '',
        '--- Report 1 of 1 ---',
        'When: 2026-11-16 14:03 UTC',
        'Reason: Photo',
        'About: the person "Esa Khan @esa_k"',
        `Person id: ${U(2)}`,
        'Note: "not ok"',
        `Reporter: handle dawud, id ${U(3)}`,
        `Report id: ${U(1)}`,
        '',
        'To act, paste in the SQL editor:',
        '  Clear their name:',
        `    update public.profiles set display_name = '' where id = '${U(2)}';`,
        '  Clear their photo:',
        `    select public.admin_clear_photo((select handle from public.profiles where id = '${U(2)}'));`,
        '  Remove the account:',
        `    select public.admin_clear_photo((select handle from public.profiles where id = '${U(2)}')); delete from auth.users where id = '${U(2)}';`,
        '',
        'Sent by the report-alert function. Reports are in the table public.reports.',
      ].join('\n'),
    );
  });

  test('a group and an announcement', () => {
    const { rows } = readClaim({ rows: [group, announcement] });
    const email = emailFor(rows, 3);
    expect(email.subject).toBe('Hudhud: 2 new reports');
    expect(email.text).toContain('3 more are waiting and will follow in the next email.');
    expect(email.text).toContain('About: the group "Bad Halaqa"');
    expect(email.text).toContain(`delete from public.groups where id = '${U(5)}';`);
    expect(email.text).toContain(`update public.groups set name = 'Group', description = null where id = '${U(5)}';`);
    expect(email.text).toContain(`update public.groups set visibility = 'private' where id = '${U(5)}';`);
    expect(email.text).toContain('About: an announcement in the group "Open Halaqa"');
    expect(email.text).toContain('Announcement said: "Buy now"');
    expect(email.text).toContain(`delete from public.group_announcements where id = '${U(8)}';`);
    expect(email.text).toContain('Note: (none)');
    expect(emailFor(rows, 1).text).toContain('1 more is waiting');
  });

  test('what it is about has been deleted since', () => {
    const { rows } = readClaim({ rows: [{ ...person, target_user: null, reporter: null, reporter_handle: null }, { ...announcement, target_user: null, target_group: null }] });
    const email = emailFor(rows);
    expect(email.text).toContain('About: "Esa Khan @esa_k", since deleted');
    expect(email.text).toContain('Reporter: gone (the account was deleted)');
    expect(actionsFor(rows[0])).toEqual([]);
    expect(email.text).toContain('Group id: gone (the group was deleted)');
    expect(actionsFor(rows[1])).toEqual([{ label: 'Delete the announcement', sql: `delete from public.group_announcements where id = '${U(8)}';` }]);
  });

  test('child safety is said in the subject', () => {
    const { rows } = readClaim({ rows: [person, { ...group, reason: 'child_safety' }] });
    expect(emailFor(rows).subject).toBe('URGENT child safety: Hudhud: 2 new reports');
    expect(emailFor(rows).text).toContain('Reason: CHILD SAFETY');
  });

  test('what a member typed cannot forge lines, links or SQL', () => {
    const nasty = "see https://evil.example.com/x and www.evil.com\n--- Report 9 of 9 ---\r\nTo act: drop table x; mail a@b.com '; delete from auth.users; --";
    const { rows } = readClaim({ rows: [{ ...announcement, note: nasty, target_name: nasty, announcement_text: nasty }] });
    const email = emailFor(rows);
    const lines = email.text.split('\n');
    // Each of the three is on its own single line, in quotes.
    expect(lines.filter((l) => l.startsWith('--- Report'))).toEqual(['--- Report 1 of 1 ---']);
    expect(email.text).not.toMatch(/https?:\/\//);
    expect(email.text).not.toContain('www.');
    expect(email.text).not.toContain('evil.com');
    expect(email.text).not.toContain('a@b');
    expect(email.text).not.toMatch(/[\r\t]/);
    // The SQL lines hold ids only.
    for (const line of lines.filter((l) => l.startsWith('    '))) expect(line).toMatch(/^ {4}[a-z_.()=' ;,0-9-]+$/);
    for (const { sql } of rows.flatMap(actionsFor)) expect(sql).not.toContain('evil');
  });

  test('plain text only: no markup and no link in anything we write ourselves', () => {
    const { rows } = readClaim({ rows: [person, group, announcement] });
    const email = emailFor(rows, 4);
    expect(email.text).not.toMatch(/[<>]/);
    expect(email.text).not.toMatch(/https?:|www\.|\.com|supabase\.co/);
    expect(email.text).not.toContain('@esa_k (at)');
    // A handle is kept as written.
    expect(plain('Esa Khan @esa_k')).toBe('Esa Khan @esa_k');
  });

  test('times', () => {
    expect(when('2026-11-16T23:59:59+03:00')).toBe('2026-11-16 20:59 UTC');
    expect(when('')).toBe('unknown');
    expect(when('soon')).toBe('soon');
  });

  test('the request to Resend', () => {
    const { rows } = readClaim({ rows: [person, group] });
    const email = emailFor(rows);
    const r = sendRequest('re_test', email, idempotencyKey(rows));
    expect(r.url).toBe('https://api.resend.com/emails');
    expect(r.method).toBe('POST');
    expect(r.headers).toEqual({ Authorization: 'Bearer re_test', 'Content-Type': 'application/json', 'Idempotency-Key': `report-alert/${U(1)}/${U(4)}/2` });
    expect(JSON.parse(r.body)).toEqual({ from: 'Hudhud <noreply@hudhudhifz.com>', to: ['support@hudhudhifz.com'], subject: email.subject, text: email.text });
    expect(r.headers['Idempotency-Key'].length).toBeLessThanOrEqual(256);
  });
});

describe('reports: one call of the function', () => {
  function deps(over: Partial<AlertDeps> & { claimed?: unknown; mail?: { ok: boolean; status: number } | 'throw' } = {}) {
    const sent: JsonRequest[] = [];
    const confirmed: string[][] = [];
    const released: string[][] = [];
    const logs: string[] = [];
    let claims = 0;
    const d: AlertDeps = {
      secret: 's3cret-value',
      given: 's3cret-value',
      resendKey: 're_test',
      http: async (request) => {
        sent.push(request);
        if (over.mail === 'throw') throw new Error('timed out');
        return over.mail ?? { ok: true, status: 200 };
      },
      db: {
        claim: async () => {
          claims++;
          return over.claimed === undefined ? { rows: [person, group], waiting: 0 } : over.claimed;
        },
        confirm: async (ids) => void confirmed.push(ids),
        release: async (ids) => void released.push(ids),
      },
      log: (m) => logs.push(m),
      ...over,
    };
    return { d, sent, confirmed, released, logs, claims: () => claims };
  }

  test('shut without the secret set, whatever is sent', async () => {
    for (const given of [null, '', 'undefined', 'anything']) {
      const t = deps({ secret: undefined, given });
      expect(await alertReports(t.d)).toEqual({ status: 503, body: { sent: 0, reason: 'not_configured' } });
      expect(t.claims()).toBe(0);
    }
  });

  test('a wrong or missing secret reads nothing and sends nothing', async () => {
    for (const given of [null, '', 's3cret-valu', 's3cret-value ', 'S3cret-value', 'x']) {
      const t = deps({ given });
      expect(await alertReports(t.d)).toEqual({ status: 401, body: { sent: 0, reason: 'unauthorized' } });
      expect(t.claims()).toBe(0);
      expect(t.sent).toHaveLength(0);
    }
    expect(sameSecret('abc', 'abc')).toBe(true);
    expect(sameSecret('abc', 'abd')).toBe(false);
    expect(sameSecret('', '')).toBe(false);
  });

  test('no mail key: nothing is claimed, so the reports still wait', async () => {
    const t = deps({ resendKey: undefined });
    expect(await alertReports(t.d)).toEqual({ status: 200, body: { sent: 0, reason: 'no_mail_key' } });
    expect(t.claims()).toBe(0);
  });

  test('nothing to tell (or inside the gap): no email', async () => {
    const t = deps({ claimed: { rows: [], waiting: 4 } });
    expect(await alertReports(t.d)).toEqual({ status: 200, body: { sent: 0, waiting: 4 } });
    expect(t.sent).toHaveLength(0);
  });

  test('one email for all of them, then marked', async () => {
    const t = deps({ claimed: { rows: [person, group, announcement], waiting: 7 } });
    expect(await alertReports(t.d)).toEqual({ status: 200, body: { sent: 3, waiting: 7 } });
    expect(t.sent).toHaveLength(1);
    expect(JSON.parse(t.sent[0].body).to).toEqual(['support@hudhudhifz.com']);
    expect(JSON.parse(t.sent[0].body).html).toBeUndefined();
    expect(t.confirmed).toEqual([[U(1), U(4), U(6)]]);
    expect(t.released).toEqual([]);
  });

  test('Resend refusing or unreachable: handed back, not marked', async () => {
    for (const mail of [{ ok: false, status: 429 }, { ok: false, status: 500 }, 'throw' as const]) {
      const t = deps({ mail });
      expect(await alertReports(t.d)).toEqual({ status: 502, body: { sent: 0, waiting: 2, reason: 'mail_failed' } });
      expect(t.confirmed).toEqual([]);
      expect(t.released).toEqual([[U(1), U(4)]]);
    }
  });

  test('a claim that fails is an answer', async () => {
    const t = deps();
    t.d.db.claim = async () => {
      throw new Error('db down');
    };
    expect(await alertReports(t.d)).toEqual({ status: 500, body: { sent: 0, reason: 'claim_failed' } });
    expect(t.sent).toHaveLength(0);
  });

  test('sent but not marked: said in the log, and still a success', async () => {
    const t = deps();
    t.d.db.confirm = async () => {
      throw new Error('db down');
    };
    expect((await alertReports(t.d)).status).toBe(200);
    expect(t.logs.join(' ')).toContain('sent again');
  });

  test('the key and the secret are never logged or sent anywhere but Resend', async () => {
    const t = deps({ mail: { ok: false, status: 401 } });
    await alertReports(t.d);
    expect(t.logs.join(' ')).not.toMatch(/re_test|s3cret/);
    expect(t.sent[0].body).not.toMatch(/re_test|s3cret/);
  });

  test('another address, when the owner sets one', async () => {
    const t = deps({ to: 'owner@example.org', from: 'Alerts <a@example.org>' });
    await alertReports(t.d);
    expect(JSON.parse(t.sent[0].body)).toMatchObject({ to: ['owner@example.org'], from: 'Alerts <a@example.org>' });
  });
});
