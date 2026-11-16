import {
  authFailure,
  cleanName,
  enabledProviders,
  handleProblem,
  HANDLE_PROBLEM_TEXT,
  initialOf,
  looksLikeSecretKey,
  MESSAGES,
  nameFromParts,
  normalizeHandle,
  readProfile,
  readRedirect,
  redirectFailure,
  RESERVED_HANDLES,
  supabaseConfig,
  redirectFor,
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
    expect(initialOf('maryam', 'x')).toBe('M');
    expect(initialOf('', 'bob')).toBe('B');
    expect(initialOf('', '')).toBe('?');
  });

  it('reads a profile row defensively', () => {
    expect(readProfile({ id: 'u', handle: 'abc', display_name: 'A', avatar: 2, created_at: 't' })).toEqual({ id: 'u', handle: 'abc', displayName: 'A', avatar: 2, createdAt: 't' });
    expect(readProfile({ id: 'u', handle: 'abc', display_name: null, avatar: 99 })).toEqual({ id: 'u', handle: 'abc', displayName: '', avatar: 0, createdAt: '' });
    expect(readProfile({ id: 'u' })).toBeNull();
    expect(readProfile(null)).toBeNull();
    expect(readProfile('row')).toBeNull();
  });
});

describe('the sign-in redirect', () => {
  it('finds the PKCE code in a build and in Expo Go', () => {
    expect(readRedirect('hifzapp://auth/callback?code=abc-123').code).toBe('abc-123');
    expect(readRedirect('exp://127.0.0.1:8085/--/auth/callback?code=abc').code).toBe('abc');
    expect(readRedirect('exp://192.168.1.4:8081/--/auth/callback?code=x%2By&sb_flow_id=f').code).toBe('x+y');
  });

  it('finds an error in the query or the fragment', () => {
    const q = readRedirect('hifzapp://auth/callback?error=server_error&error_code=unexpected_failure&error_description=Database+error+saving+new+user');
    expect(q).toEqual({ code: null, error: 'server_error', errorCode: 'unexpected_failure', errorDescription: 'Database error saving new user' });
    const h = readRedirect('hifzapp://auth/callback#error=access_denied&error_description=denied');
    expect(h.error).toBe('access_denied');
    expect(redirectFailure(h)).toEqual({ status: 'cancelled' });
    expect(redirectFailure(q)).toEqual({ status: 'error', message: MESSAGES.generic });
    expect(redirectFailure(readRedirect('hifzapp://auth/callback?code=1'))).toBeNull();
  });

  it('survives junk', () => {
    expect(readRedirect('hifzapp://auth/callback').code).toBeNull();
    expect(readRedirect('hifzapp://auth/callback?code=%E0%A4%A').code).toBe('%E0%A4%A');
    expect(readRedirect('hifzapp://auth/callback?&=x&code').code).toBeNull();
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

describe('redirectFor', () => {
  it('swaps a raw IP host in Expo Go for a named one, and leaves the rest alone', () => {
    expect(redirectFor('exp://192.168.2.181:8081/--/auth/callback')).toBe('exp://expo-go.local:8081/--/auth/callback');
    expect(redirectFor('exp://MacBook-Pro.local:8081/--/auth/callback')).toBe('exp://MacBook-Pro.local:8081/--/auth/callback');
    expect(redirectFor('hifzapp://auth/callback')).toBe('hifzapp://auth/callback');
  });
});
