/**
 * The Deno side the two functions share: the service-role client and fetch
 * with a time limit. Not checked by the app's TypeScript or lint (it imports
 * by `npm:` specifier and uses the `Deno` global); the logic it serves is in
 * apple.ts and reports.ts, which are.
 */
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

/**
 * The project's secret key: the `default` of SUPABASE_SECRET_KEYS (a JSON
 * object of named keys, what the platform provides now), or the legacy
 * SUPABASE_SERVICE_ROLE_KEY. Both are set by the platform, never by us.
 */
function secretKey(): string | null {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, unknown>;
    if (typeof keys.default === 'string' && keys.default) return keys.default;
  } catch {
    // Fall through to the legacy key.
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || null;
}

/** A client that bypasses row level security, or null when the platform gave no key. */
export function adminClient(): SupabaseClient | null {
  const url = Deno.env.get('SUPABASE_URL');
  const key = secretKey();
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}

/** POST with a time limit; the answer's JSON is read only when asked for. */
export async function post(request: { url: string; method: string; headers: Record<string, string>; body: string }, timeoutMs: number) {
  const answer = await fetch(request.url, {
    method: request.method,
    headers: request.headers,
    body: request.body,
    signal: AbortSignal.timeout(timeoutMs),
  });
  return { ok: answer.ok, status: answer.status, json: () => answer.json() as Promise<unknown> };
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
