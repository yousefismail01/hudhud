import {
  appleLinked,
  ART_AVATARS,
  authFailure,
  AVATAR_COLOURS,
  AVATAR_COUNT,
  avatarColour,
  avatarOfColour,
  clampAvatar,
  FALLBACK_AVATAR,
  cleanEmail,
  cleanCode,
  DELETE_WORD,
  deleteConfirmed,
  deletionList,
  cleanName,
  CODE_MAX,
  codeFailure,
  codeLooksRight,
  emailLogin,
  emailLooksRight,
  enabledProviders,
  formProblem,
  handleProblem,
  HANDLE_PROBLEM_TEXT,
  initialOf,
  looksLikeSecretKey,
  MESSAGES,
  nameFromParts,
  normalizeHandle,
  PASSWORD_MIN,
  readProfile,
  readRedirect,
  redirectFailure,
  RESERVED_HANDLES,
  signUpOutcome,
  supabaseConfig,
  redirectFor,
  RESEND_SECONDS,
  resendLabel,
  resendWait,
} from '@/lib/account';

// Jest runs from the project root.
const fs = jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string }>('fs');
const SQL = fs.readFileSync(`${process.cwd()}/supabase/migrations/20261116000000_profiles.sql`, 'utf8');

describe('configuration', () => {
  it('is off without a URL or a key', () => {
    expect(supabaseConfig({})).toBeNull();
    expect(supabaseConfig({ url: '', key: '' })).toBeNull();
    expect(supabaseConfig({ url: 'https://abc.supabase.co', key: '' })).toBeNull();
    expect(supabaseConfig({ url: '  ', key: 'sb_publishable_x' })).toBeNull();
    expect(supabaseConfig({ url: undefined, key: 'sb_publishable_x' })).toBeNull();
  });

  it('takes an https project URL, without a trailing slash', () => {
    expect(supabaseConfig({ url: 'https://abc.supabase.co/', key: ' sb_publishable_x ' })).toEqual({ url: 'https://abc.supabase.co', key: 'sb_publishable_x' });
  });

  it('refuses a URL that is not one, and plain http outside development', () => {
    expect(supabaseConfig({ url: 'abc.supabase.co', key: 'k' })).toBeNull();
    expect(supabaseConfig({ url: 'http://127.0.0.1:54321', key: 'k' })).toBeNull();
    expect(supabaseConfig({ url: 'http://127.0.0.1:54321', key: 'k' }, true)).toEqual({ url: 'http://127.0.0.1:54321', key: 'k' });
  });

  it('spots a secret or service-role key', () => {
    expect(looksLikeSecretKey('sb_secret_abc')).toBe(true);
    expect(looksLikeSecretKey('sb_publishable_abc')).toBe(false);
    const jwt = (role: string) => `x.${btoa(JSON.stringify({ role })).replace(/=+$/, '')}.y`;
    expect(looksLikeSecretKey(jwt('service_role'))).toBe(true);
    expect(looksLikeSecretKey(jwt('anon'))).toBe(false);
    expect(looksLikeSecretKey('a.b.c')).toBe(false);
  });

  it('leaves the client null with no keys, so the app runs as before', () => {
    const saved = { url: process.env.EXPO_PUBLIC_SUPABASE_URL, key: process.env.EXPO_PUBLIC_SUPABASE_KEY, pub: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY };
    delete process.env.EXPO_PUBLIC_SUPABASE_URL;
    delete process.env.EXPO_PUBLIC_SUPABASE_KEY;
    delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    try {
      jest.isolateModules(() => {
        jest.doMock('expo-sqlite/localStorage/install', () => ({}), { virtual: true });
        jest.doMock('expo-crypto', () => ({}));
        const created = jest.fn();
        jest.doMock('@supabase/supabase-js', () => ({ createClient: created }));
        // eslint-disable-next-line @typescript-eslint/no-require-imports -- a fresh module under this test's mocks
        const { supabase } = require('@/lib/supabase') as typeof import('@/lib/supabase');
        expect(supabase).toBeNull();
        expect(created).not.toHaveBeenCalled();
      });
    } finally {
      if (saved.url !== undefined) process.env.EXPO_PUBLIC_SUPABASE_URL = saved.url;
      if (saved.key !== undefined) process.env.EXPO_PUBLIC_SUPABASE_KEY = saved.key;
      if (saved.pub !== undefined) process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = saved.pub;
    }
  });

  it('reads which providers are on from the auth settings', () => {
    expect([...enabledProviders({ external: { email: true, apple: true, google: false } })]).toEqual(['apple']);
    expect([...enabledProviders({ external: { apple: true, google: true } })].sort()).toEqual(['apple', 'google']);
    expect(enabledProviders(null).size).toBe(0);
    expect(enabledProviders({ external: 'yes' }).size).toBe(0);
    expect(enabledProviders({ external: { google: 'true' } }).size).toBe(0);
  });
});

describe('handles', () => {
  it('normalises what was typed', () => {
    expect(normalizeHandle('  @Maryam_1 ')).toBe('maryam_1');
    expect(normalizeHandle('@@abc')).toBe('abc');
  });

  it('applies each rule', () => {
    expect(handleProblem('ab')).toBe('short');
    expect(handleProblem('a'.repeat(21))).toBe('long');
    expect(handleProblem('a'.repeat(20))).toBeNull();
    expect(handleProblem('abc')).toBeNull();
    expect(handleProblem('ab-c')).toBe('chars');
    expect(handleProblem('ab c')).toBe('chars');
    expect(handleProblem('Abc')).toBe('chars');
    expect(handleProblem('مريم')).toBe('chars');
    expect(handleProblem('1abc')).toBe('start');
    expect(handleProblem('_abc')).toBe('start');
    expect(handleProblem('abc_')).toBe('end');
    expect(handleProblem('admin')).toBe('reserved');
    expect(handleProblem('hudhud')).toBe('reserved');
    expect(handleProblem('admin1')).toBeNull();
    expect(handleProblem('a_b_2')).toBeNull();
  });

  it('has words for every problem', () => {
    for (const reason of ['short', 'long', 'chars', 'start', 'end', 'reserved', 'taken'] as const) {
      expect(HANDLE_PROBLEM_TEXT[reason].length).toBeGreaterThan(0);
    }
  });

  it('mirrors the SQL: the same reserved words', () => {
    const block = /reserved_handles\(\)[\s\S]*?select array\[([\s\S]*?)\]::text\[\]/.exec(SQL);
    expect(block).not.toBeNull();
    const words = [...block![1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect([...words].sort()).toEqual([...RESERVED_HANDLES].sort());
  });

  it('mirrors the SQL: the same pattern, on a battery of handles', () => {
    const pattern = /candidate ~ '([^']+)'/.exec(SQL)?.[1];
    expect(pattern).toBeDefined();
    const sql = new RegExp(pattern!);
    const samples = ['ab', 'abc', 'a1', 'a_1', 'a__', 'abc_', '_abc', '1abc', 'ab-c', 'Abc', 'a'.repeat(19), 'a'.repeat(20), 'a'.repeat(21), 'z9', 'z99', 'x_y_z', 'é_ab', 'ab c'];
    for (const h of samples) {
      const sqlOk = sql.test(h) && !RESERVED_HANDLES.includes(h);
      expect([h, handleProblem(h) === null]).toEqual([h, sqlOk]);
    }
  });
});

describe('names and profiles', () => {
  it('cleans a display name', () => {
    expect(cleanName('  Maryam   bint  Ali ')).toBe('Maryam bint Ali');
    expect(Array.from(cleanName('م'.repeat(60))).length).toBe(40);
    expect(cleanName('   ')).toBe('');
  });

  it("joins Apple's name parts, which come only the first time", () => {
    expect(nameFromParts({ givenName: 'Maryam', familyName: 'Ali', middleName: 'X' })).toBe('Maryam Ali');
    expect(nameFromParts({ givenName: 'Maryam', familyName: null })).toBe('Maryam');
    expect(nameFromParts({ givenName: null, familyName: null })).toBe('');
    expect(nameFromParts(null)).toBe('');
  });

  it('gives an initial for the avatar', () => {
    // The name's own case, as the reference's "S" and "k".
    expect(initialOf('Sam L', 'x')).toBe('S');
    expect(initialOf('kkNano K', 'x')).toBe('k');
    expect(initialOf('  maryam', 'x')).toBe('m');
    // No name: the handle. Neither: nothing, and the circle shows a person.
    expect(initialOf('', 'bob')).toBe('b');
    expect(initialOf(null, 'bob_1')).toBe('b');
    expect(initialOf('', '')).toBe('');
    expect(initialOf(undefined, undefined)).toBe('');
    expect(initialOf('...', '')).toBe('');
    // Leading marks and spaces are passed over.
    expect(initialOf('@yousef', 'x')).toBe('y');
    expect(initialOf('"Abu Bakr"', 'x')).toBe('A');
    expect(initialOf('9lives', 'x')).toBe('9');
  });

  it('reads a profile row defensively', () => {
    expect(readProfile({ id: 'u', handle: 'abc', display_name: 'A', avatar: 2, created_at: 't' })).toEqual({ id: 'u', handle: 'abc', displayName: 'A', avatar: 2, photo: null, createdAt: 't' });
    expect(readProfile({ id: 'u', handle: 'abc', display_name: null, avatar: 99 })).toEqual({ id: 'u', handle: 'abc', displayName: '', avatar: FALLBACK_AVATAR, photo: null, createdAt: '' });
    // The photo is never taken from the row: it comes from profile_photos.
    expect(readProfile({ id: 'u', handle: 'abc', photo: 9 })!.photo).toBeNull();
    expect(readProfile({ id: 'u' })).toBeNull();
    expect(readProfile(null)).toBeNull();
    expect(readProfile('row')).toBeNull();
  });
});

describe('the sign-in redirect', () => {
  it('finds the PKCE code in a build and in Expo Go', () => {
    expect(readRedirect('hudhud://auth/callback?code=abc-123').code).toBe('abc-123');
    // A reset handed on by the site's page carries the email's token, and only as a recovery.
    expect(readRedirect('hudhud://auth/callback?token_hash=t0k&type=recovery').tokenHash).toBe('t0k');
    expect(readRedirect('hudhud://auth/callback?token_hash=t0k&type=signup').tokenHash).toBeNull();
    expect(readRedirect('hudhud://auth/callback?code=abc-123').tokenHash).toBeNull();
    expect(readRedirect('exp://127.0.0.1:8085/--/auth/callback?code=abc').code).toBe('abc');
    expect(readRedirect('exp://192.168.1.4:8081/--/auth/callback?code=x%2By&sb_flow_id=f').code).toBe('x+y');
  });

  it('finds an error in the query or the fragment', () => {
    const q = readRedirect('hudhud://auth/callback?error=server_error&error_code=unexpected_failure&error_description=Database+error+saving+new+user');
    expect(q).toEqual({ code: null, tokenHash: null, error: 'server_error', errorCode: 'unexpected_failure', errorDescription: 'Database error saving new user' });
    const h = readRedirect('hudhud://auth/callback#error=access_denied&error_description=denied');
    expect(h.error).toBe('access_denied');
    expect(redirectFailure(h)).toEqual({ status: 'cancelled' });
    expect(redirectFailure(q)).toEqual({ status: 'error', message: MESSAGES.generic });
    expect(redirectFailure(readRedirect('hudhud://auth/callback?code=1'))).toBeNull();
  });

  it('survives junk', () => {
    expect(readRedirect('hudhud://auth/callback').code).toBeNull();
    expect(readRedirect('hudhud://auth/callback?code=%E0%A4%A').code).toBe('%E0%A4%A');
    expect(readRedirect('hudhud://auth/callback?&=x&code').code).toBeNull();
  });
});

describe('failures in plain words', () => {
  it('treats a cancel as a cancel, never an error', () => {
    expect(authFailure({ code: 'ERR_REQUEST_CANCELED', message: 'The user canceled' })).toEqual({ status: 'cancelled' });
    expect(authFailure({ code: 'access_denied' })).toEqual({ status: 'cancelled' });
    expect(authFailure({ code: 'ERR_REQUEST_UNKNOWN' })).toEqual({ status: 'error', message: MESSAGES.appleUnfinished });
  });

  it('maps database errors on a handle', () => {
    expect(authFailure({ code: '23505', message: 'duplicate key value violates unique constraint "profiles_handle_key"' })).toEqual({ status: 'error', message: MESSAGES.taken });
    expect(authFailure({ code: '23514', message: 'violates check constraint' })).toEqual({ status: 'error', message: MESSAGES.invalidHandle });
  });

  it('says when the database has not been set up', () => {
    expect(authFailure({ code: 'PGRST205', message: "Could not find the table 'public.profiles' in the schema cache" })).toEqual({ status: 'error', message: MESSAGES.notReady });
    expect(authFailure({ code: 'PGRST202', message: 'Could not find the function public.handle_available' })).toEqual({ status: 'error', message: MESSAGES.notReady });
  });

  it('maps auth errors', () => {
    expect(authFailure({ code: 'provider_disabled' })).toEqual({ status: 'error', message: MESSAGES.providerOff });
    expect(authFailure({ code: 'validation_failed', message: 'Unsupported provider: provider is not enabled' })).toEqual({ status: 'error', message: MESSAGES.providerOff });
    expect(authFailure({ code: 'unexpected_audience' })).toEqual({ status: 'error', message: MESSAGES.wrongApp });
    expect(authFailure({ message: 'Unacceptable audience in id_token: [host.exp.Exponent]' })).toEqual({ status: 'error', message: MESSAGES.wrongApp });
    expect(authFailure({ name: 'AuthSessionMissingError', message: 'Auth session missing!' })).toEqual({ status: 'error', message: MESSAGES.signedOut });
  });

  it('says when there is no connection', () => {
    expect(authFailure(new TypeError('Network request failed'))).toEqual({ status: 'error', message: MESSAGES.offline });
    expect(authFailure({ name: 'AuthRetryableFetchError', message: '' })).toEqual({ status: 'error', message: MESSAGES.offline });
  });

  it('falls back to a plain line for anything else', () => {
    expect(authFailure(null)).toEqual({ status: 'error', message: MESSAGES.generic });
    expect(authFailure('boom')).toEqual({ status: 'error', message: MESSAGES.generic });
    expect(authFailure({ code: 'weird', message: 'stack trace here' })).toEqual({ status: 'error', message: MESSAGES.generic });
  });
});

describe('email and password', () => {
  const error = (message: string) => ({ status: 'error', message });

  it('maps the email errors Supabase sends', () => {
    expect(authFailure({ code: 'user_already_exists', message: 'User already registered', status: 422 })).toEqual(error(MESSAGES.registered));
    expect(authFailure({ code: 'email_exists', status: 422 })).toEqual(error(MESSAGES.registered));
    expect(authFailure({ code: 'weak_password', message: 'Password should be at least 8 characters.', status: 422 })).toEqual(error(MESSAGES.weakPassword));
    expect(authFailure({ code: 'invalid_credentials', message: 'Invalid login credentials', status: 400 })).toEqual(error(MESSAGES.wrongPassword));
    expect(authFailure({ code: 'email_not_confirmed', status: 400 })).toEqual(error(MESSAGES.notConfirmed));
    expect(authFailure({ code: 'email_address_invalid', message: 'Email address "x@example" is invalid', status: 400 })).toEqual(error(MESSAGES.badEmail));
    expect(authFailure({ code: 'signup_disabled', status: 422 })).toEqual(error(MESSAGES.signupsOff));
    expect(authFailure({ code: 'otp_expired', status: 403 })).toEqual(error(MESSAGES.linkExpired));
  });

  it('says when there were too many tries', () => {
    expect(authFailure({ code: 'over_email_send_rate_limit', message: 'email rate limit exceeded', status: 429 })).toEqual(error(MESSAGES.rateLimited));
    expect(authFailure({ code: 'over_request_rate_limit', status: 429 })).toEqual(error(MESSAGES.rateLimited));
    expect(authFailure({ message: 'Too Many Requests', status: 429 })).toEqual(error(MESSAGES.rateLimited));
  });

  it('reads older servers by their words', () => {
    expect(authFailure({ message: 'User already registered' })).toEqual(error(MESSAGES.registered));
    expect(authFailure({ message: 'Invalid login credentials' })).toEqual(error(MESSAGES.wrongPassword));
    expect(authFailure({ message: 'Password should be at least 6 characters' })).toEqual(error(MESSAGES.weakPassword));
    expect(authFailure({ message: 'Unable to validate email address: invalid format' })).toEqual(error(MESSAGES.badEmail));
  });

  it('says offline for a request that never left', () => {
    expect(authFailure({ name: 'AuthRetryableFetchError', message: 'Network request failed', status: 0 })).toEqual(error(MESSAGES.offline));
  });

  it('checks an address only loosely', () => {
    expect(emailLooksRight(' Maryam@Example.org ')).toBe(true);
    expect(emailLooksRight('a.b+c@mail.co.uk')).toBe(true);
    for (const bad of ['', 'maryam', 'maryam@', '@example.org', 'maryam@example', 'mar yam@example.org', 'maryam@example.o']) expect(emailLooksRight(bad)).toBe(false);
    expect(cleanEmail('  A@B.COM ')).toBe('a@b.com');
  });

  it('keeps Sign up pale until the form can be sent', () => {
    const form = { email: 'a@b.org', password: 'x'.repeat(PASSWORD_MIN), name: 'Maryam' };
    expect(formProblem('signUp', form)).toBeNull();
    expect(formProblem('signUp', { ...form, email: 'a@b' })).toBe('email');
    expect(formProblem('signUp', { ...form, password: 'x'.repeat(PASSWORD_MIN - 1) })).toBe('password');
    expect(formProblem('signUp', { ...form, name: '   ' })).toBe('name');
    // Signing in asks no name and takes an old, shorter password.
    expect(formProblem('signIn', { ...form, password: 'abc', name: '' })).toBeNull();
    expect(formProblem('signIn', { ...form, password: '' })).toBe('password');
  });

  it('tells a sign-up that signed in from one waiting for confirmation', () => {
    expect(signUpOutcome({ session: { access_token: 't' }, user: { identities: [{}] } }, 'a@b.org')).toEqual({ status: 'ok' });
    expect(signUpOutcome({ session: null, user: { identities: [{}] } }, ' A@B.org ')).toEqual({ status: 'confirm', email: 'a@b.org' });
    // Confirmation on and the address already registered: Supabase sends nothing and returns no identities.
    expect(signUpOutcome({ session: null, user: { identities: [] } }, 'a@b.org')).toEqual(error(MESSAGES.registered));
    expect(signUpOutcome({ session: null, user: null }, 'a@b.org')).toEqual(error(MESSAGES.generic));
  });
});

describe('emailLogin', () => {
  it('is the address of someone who signs in by email', () => {
    expect(emailLogin({ email: 'a@b.org', app_metadata: { provider: 'email', providers: ['email'] } })).toBe('a@b.org');
    expect(emailLogin({ email: 'a@b.org', app_metadata: { provider: 'google', providers: ['google', 'email'] } })).toBe('a@b.org');
    expect(emailLogin({ email: 'a@b.org', identities: [{ provider: 'email' }] })).toBe('a@b.org');
  });

  it('is null for Apple or Google alone, and with no user or address', () => {
    expect(emailLogin({ email: 'x@privaterelay.appleid.com', app_metadata: { provider: 'apple', providers: ['apple'] }, identities: [{ provider: 'apple' }] })).toBeNull();
    expect(emailLogin({ email: 'a@gmail.com', app_metadata: { provider: 'google' } })).toBeNull();
    expect(emailLogin({ email: null, app_metadata: { provider: 'email' } })).toBeNull();
    expect(emailLogin(null)).toBeNull();
    expect(emailLogin({ email: 'a@b.org' })).toBeNull();
  });
});

describe('redirectFor', () => {
  it('swaps a raw IP host in Expo Go for a named one, and leaves the rest alone', () => {
    expect(redirectFor('exp://192.168.2.181:8081/--/auth/callback')).toBe('exp://expo-go.local:8081/--/auth/callback');
    expect(redirectFor('exp://MacBook-Pro.local:8081/--/auth/callback')).toBe('exp://MacBook-Pro.local:8081/--/auth/callback');
    expect(redirectFor('hudhud://auth/callback')).toBe('hudhud://auth/callback');
  });
});

describe('email codes', () => {
  it('keeps the digits of what was typed or pasted', () => {
    expect(cleanCode(' 123 456 ')).toBe('123456');
    expect(cleanCode('123-456')).toBe('123456');
    expect(cleanCode('Your code is 482913.')).toBe('482913');
    expect(cleanCode('abc')).toBe('');
    expect(cleanCode('1'.repeat(40))).toHaveLength(CODE_MAX);
  });

  it('takes six to ten digits, as a project may be set', () => {
    expect(codeLooksRight('12345')).toBe(false);
    expect(codeLooksRight('123456')).toBe(true);
    expect(codeLooksRight('12345678')).toBe(true);
    expect(codeLooksRight('1234567890')).toBe(true);
    expect(codeLooksRight('')).toBe(false);
    expect(codeLooksRight('12 34 56')).toBe(true);
  });

  it('counts down a minute before another may be sent', () => {
    const sent = 1_000_000;
    expect(resendWait(null, sent)).toBe(0);
    expect(resendWait(sent, sent)).toBe(RESEND_SECONDS);
    expect(resendWait(sent, sent + 1)).toBe(RESEND_SECONDS);
    expect(resendWait(sent, sent + 18_000)).toBe(42);
    expect(resendWait(sent, sent + 59_999)).toBe(1);
    expect(resendWait(sent, sent + 60_000)).toBe(0);
    expect(resendWait(sent, sent + 600_000)).toBe(0);
    // A clock set back never waits longer than the minute.
    expect(resendWait(sent, sent - 500_000)).toBe(RESEND_SECONDS);
  });

  it('words the resend control', () => {
    expect(resendLabel(0)).toBe('Send again');
    expect(resendLabel(42)).toBe('Send again in 42 s');
  });

  it('says a wrong or expired code, a resend too soon and too many tries apart', () => {
    const said = (e: unknown) => {
      const r = codeFailure(e);
      return r.status === 'error' ? r.message : r.status;
    };
    expect(said({ code: 'otp_expired', message: 'Token has expired or is invalid', status: 403 })).toBe(MESSAGES.badCode);
    expect(said({ message: 'Token has expired or is invalid' })).toBe(MESSAGES.badCode);
    expect(said({ code: 'over_email_send_rate_limit', status: 429 })).toBe(MESSAGES.resendSoon);
    expect(said({ message: 'For security purposes, you can only request this after 37 seconds.', status: 429 })).toBe(MESSAGES.resendSoon);
    expect(said({ code: 'over_request_rate_limit', status: 429 })).toBe(MESSAGES.codeTries);
    expect(said({ code: 'weak_password' })).toBe(MESSAGES.weakPassword);
    expect(said({ code: 'same_password' })).toBe(MESSAGES.samePassword);
    expect(said(new TypeError('Network request failed'))).toBe(MESSAGES.offline);
    expect(said({ code: 'flow_state_expired' })).toBe(MESSAGES.badCode);
    expect(said({ code: 'ERR_CANCELED' })).toBe(MESSAGES.generic);
    expect(said(null)).toBe(MESSAGES.generic);
  });
});

describe('avatars', () => {
  // Jest runs from the project root.
  const AVATAR_SQL = fs.readFileSync(`${process.cwd()}/supabase/migrations/20261116240000_initial_avatars.sql`, 'utf8');

  it('takes one whole character in any script', () => {
    expect(initialOf('محمد', 'x')).toBe('م');
    expect(initialOf('  عائشة', 'x')).toBe('ع');
    // A letter keeps its marks.
    expect(initialOf('أحمد', 'x')).toBe('أ');
    expect(initialOf('e\u0301ric', 'x')).toBe('e\u0301');
    expect(initialOf('Élodie', 'x')).toBe('É');
    expect(initialOf('中村', 'x')).toBe('中');
    expect(initialOf('Ωmega', 'x')).toBe('Ω');
  });

  it('takes a whole emoji, not half of one', () => {
    expect(initialOf('🌙 Layla', 'x')).toBe('🌙');
    expect(initialOf('👍🏽 ok', 'x')).toBe('👍🏽');
    expect(initialOf('👨‍👩‍👧 family', 'x')).toBe('👨‍👩‍👧');
    expect(initialOf('🇵🇸 Sami', 'x')).toBe('🇵🇸');
    expect(initialOf('☀️ Noor', 'x')).toBe('☀️');
  });

  it('numbers the illustrated avatars 0 to 5 and the colours after them, as the migration does', () => {
    expect(ART_AVATARS).toBe(6);
    expect(AVATAR_COUNT).toBe(12);
    expect(AVATAR_COLOURS.map(avatarOfColour)).toEqual([6, 7, 8, 9, 10, 11]);
    expect(AVATAR_SQL).toContain(`check (avatar between 0 and ${AVATAR_COUNT - 1})`);
    expect(AVATAR_SQL).toContain(`--    ${AVATAR_COLOURS.map((c, i) => `${ART_AVATARS + i} ${c}`).join(', ')}`);
    // Every colour the server may give by default is one the app draws.
    const given = /array\[([\d, ]+)\]/.exec(AVATAR_SQL)![1].split(',').map((n) => Number(n.trim()));
    expect(given).toHaveLength(8);
    for (const n of given) expect(avatarColour(n)).not.toBeNull();
    expect(new Set(given).size).toBe(AVATAR_COLOURS.length);
  });

  it('tells a colour from an illustrated avatar', () => {
    for (let n = 0; n < ART_AVATARS; n++) expect(avatarColour(n)).toBeNull();
    expect(avatarColour(6)).toBe('blue');
    expect(avatarColour(11)).toBe('coral');
    for (const bad of [12, -1, 6.5, NaN]) expect(avatarColour(bad)).toBeNull();
  });

  it('draws anything out of range as the first colour', () => {
    for (const ok of [0, 5, 6, 11]) expect(clampAvatar(ok)).toBe(ok);
    for (const bad of [12, -1, 2.5, '3', null, undefined, NaN, {}]) expect(clampAvatar(bad)).toBe(FALLBACK_AVATAR);
    expect(avatarColour(FALLBACK_AVATAR)).toBe('blue');
  });
});

describe('deleting the account', () => {
  it('takes the word in any case, with stray spaces, and nothing else', () => {
    expect(DELETE_WORD).toBe('DELETE');
    for (const ok of ['DELETE', 'delete', 'Delete', ' delete ', 'dElEtE\n']) expect(deleteConfirmed(ok)).toBe(true);
    for (const no of ['', 'DELET', 'DELETE!', 'DELETE account', 'D E L E T E', 'حذف', 'удалить']) expect(deleteConfirmed(no)).toBe(false);
  });

  it('knows an Apple sign-in', () => {
    expect(appleLinked({ app_metadata: { provider: 'apple', providers: ['apple'] } })).toBe(true);
    expect(appleLinked({ app_metadata: { provider: 'email', providers: ['email', 'apple'] } })).toBe(true);
    expect(appleLinked({ identities: [{ provider: 'apple' }] })).toBe(true);
    expect(appleLinked({ app_metadata: { provider: 'google', providers: ['google'] } })).toBe(false);
    expect(appleLinked({ app_metadata: { provider: 'email' } })).toBe(false);
    expect(appleLinked(null)).toBe(false);
  });

  const bare = { handle: 'maryam_h', groups: [], backup: false, photo: false, apple: false };

  it('always names the profile and what is shared', () => {
    expect(deletionList(bare)).toEqual(['Your profile, name and @maryam_h', 'Friends, memberships and all you share']);
  });

  it('adds only what applies', () => {
    expect(deletionList({ ...bare, backup: true, photo: true, apple: true }).slice(2)).toEqual(['Your backup', 'Your profile photo', 'The link to Sign in with Apple']);
    // A plain member owns nothing and posts nothing.
    expect(deletionList({ ...bare, groups: [{ kind: 'group', role: 'member' }, { kind: 'class', role: 'member' }] })).toHaveLength(2);
  });

  it('says what happens to groups and classes they own, as the server does it', () => {
    const groupOwner = deletionList({ ...bare, groups: [{ kind: 'group', role: 'owner' }] });
    expect(groupOwner).toContain('Groups you own pass to a member, or close if you are alone');
    expect(groupOwner.join(' ')).not.toContain('Classes');
    const teacher = deletionList({ ...bare, groups: [{ kind: 'class', role: 'owner' }] });
    expect(teacher).toContain('Classes you lead pass to another teacher, or close if there is none');
    // An admin posts announcements but owns nothing.
    const admin = deletionList({ ...bare, groups: [{ kind: 'group', role: 'admin' }] });
    expect(admin).toContain('Announcements you posted stay, without your name');
    expect(admin.join(' ')).not.toContain('pass to');
    // The server's rule, read from the SQL: an owner gone, the group is handed over, or deleted with no heir; an author gone, the post keeps no name.
    const social = fs.readFileSync(`${process.cwd()}/supabase/migrations/20261116120000_social.sql`, 'utf8');
    expect(social).toContain("where m.group_id = g and (m.role = 'admin' or (kind = 'group' and m.role = 'member'))");
    expect(social).toContain('if heir is null then\n    delete from public.groups where id = g;');
    const posts = fs.readFileSync(`${process.cwd()}/supabase/migrations/20261116200000_announcements.sql`, 'utf8');
    expect(posts).toContain('author uuid references public.profiles (id) on delete set null');
  });

  it('keeps every line short', () => {
    const all = deletionList({ handle: 'a_twenty_char_handle', groups: [{ kind: 'group', role: 'owner' }, { kind: 'class', role: 'owner' }], backup: true, photo: true, apple: true });
    expect(all).toHaveLength(8);
    for (const line of all) expect(line.length).toBeLessThanOrEqual(70);
  });
});
