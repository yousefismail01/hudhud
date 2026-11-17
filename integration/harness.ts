/**
 * What the integration tests stand on: a Supabase client per person, pointed at
 * the local PostgREST with that person's JWT, and a way to make people.
 *
 * The client is `@supabase/supabase-js`'s `createClient`, as in lib/supabase:
 * the same `rpc` and `from` the app calls, the same request it sends. The one
 * difference is the address: Supabase serves PostgREST under /rest/v1, the
 * local one at the root, so the path is rewritten on the way out.
 *
 * People are made as Supabase Auth makes them: a row in auth.users (here by
 * the test's own admin connection, since there is no GoTrue). From there on
 * everything is the app's own path: the trigger makes the profile and
 * lib/account-api reads it.
 *
 * `admin` is psql as the database's owner. It is for setting a scene the API
 * cannot (a new auth user, moving a clock back, seeding thousands of rows) and
 * never for an assertion about what a person may see or do.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import type { AccountProfile } from '@/lib/account';
import { fetchProfile } from '@/lib/account-api';
import type { BackupClient } from '@/lib/backup-api';
import type { SocialClient } from '@/lib/social/api';

import { base64url, createHmac, execFileSync, randomUUID } from './node';

const API = process.env.HUDHUD_IT_API ?? '';
const SECRET = process.env.HUDHUD_IT_JWT_SECRET ?? '';
const DB = process.env.HUDHUD_IT_DB ?? '';

/** A token as Supabase Auth signs them: HS256, `sub` the user, `role` the database role PostgREST switches to. */
export function tokenFor(claims: Record<string, unknown>): string {
  const head = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64url(JSON.stringify({ aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600, ...claims }));
  return `${head}.${body}.${createHmac('sha256', SECRET).update(`${head}.${body}`).digest('base64url')}`;
}

/** Every request the clients have sent, by function or table: for counting round trips. */
export const calls: string[] = [];

const localFetch: typeof fetch = (input, init) => {
  const url = String(input instanceof Request ? input.url : input).replace('/rest/v1/', '/');
  calls.push(new URL(url).pathname.replace(/^\/(rpc\/)?/, ''));
  return fetch(url, init);
};

/** A client with this token, or with none (signed out: the publishable key alone, which is not a token). */
export function clientWith(token: string | null): SupabaseClient {
  return createClient(API, 'local-publishable-key', {
    global: { fetch: token ? localFetch : signedOutFetch },
    ...(token ? { accessToken: async () => token } : { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }),
  });
}

/**
 * Signed out, supabase-js sends the publishable key as the bearer. Supabase's
 * gateway turns that key into the `anon` role before PostgREST sees it; here
 * there is no gateway, so the header is dropped and PostgREST falls to `anon`.
 */
const signedOutFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  headers.delete('Authorization');
  return localFetch(input, { ...init, headers });
};

export function clientFor(userId: string): SupabaseClient {
  return clientWith(tokenFor({ sub: userId, role: 'authenticated' }));
}

/** Runs SQL as the database's owner and returns what it printed (unaligned, tuples only). */
export function admin(sql: string): string {
  return execFileSync('psql', ['-q', '-t', '-A', '-X', '-d', DB, '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }).trim();
}

export type Person = {
  id: string;
  name: string;
  /** The app's client as this person. */
  client: SupabaseClient;
  /** The same client under the narrow types the social and backup layers ask for. */
  social: SocialClient;
  backup: BackupClient;
  /** Their profile as the app first loads it (the handle is the one the trigger made). */
  profile: AccountProfile;
  /** The Expo push token of their phone, registered. */
  pushToken: string;
};

/** A new account, as after a first sign-in with a provider that gave this name. */
export async function person(name: string): Promise<Person> {
  const id = randomUUID();
  admin(`insert into auth.users (id, raw_user_meta_data) values ('${id}', '${JSON.stringify({ full_name: name }).replace(/'/g, "''")}'::jsonb)`);
  const client = clientFor(id);
  const loaded = await fetchProfile(client, id);
  if (!loaded.ok || !loaded.profile) {
    // Say what the server said: the app's words alone ("Something went wrong") do not help fix a harness.
    const raw = await client.from('profiles').select('id').eq('id', id).then((r) => `${r.status} ${JSON.stringify(r.error)} ${String((r.error as { message?: string } | null)?.message)}`, (e) => String(e));
    throw new Error(`No profile for ${name}: ${loaded.ok ? 'none' : loaded.message} (${raw})`);
  }
  // A phone that takes pushes, registered with the call state/push.tsx makes: so every scenario runs with the
  // push triggers queueing for real (announcements, requests, assignments, checks, khatm juz), not as no-ops.
  const pushToken = `ExponentPushToken[${id.replace(/-/g, '').slice(0, 22)}]`;
  const registered = await client.rpc('register_push_device', { p_token: pushToken, p_platform: 'ios', p_version: '1.0.0' });
  if (registered.error || registered.data !== 'ok') throw new Error(`No push device for ${name}: ${JSON.stringify(registered.error ?? registered.data)}`);
  return { id, name, client, social: client as unknown as SocialClient, backup: client, profile: loaded.profile, pushToken };
}

export async function people(...names: string[]): Promise<Person[]> {
  const out: Person[] = [];
  for (const name of names) out.push(await person(name));
  return out;
}

/** The value of a `Result`, or a failed test saying why. */
export function ok<T>(result: { ok: true; value: T } | { ok: false; message: string }): T {
  if (!result.ok) throw new Error(`Expected a value, got: ${result.message}`);
  return result.value;
}

/** The server's own date (UTC), shifted: the day the SQL calls current_date. */
export function serverDay(shift = 0): string {
  return admin(`select (current_date + ${Math.trunc(shift)})::text`);
}
