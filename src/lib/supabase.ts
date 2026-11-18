/**
 * The Supabase client, or null when accounts are not set up (no URL or key in
 * the environment). Everything that uses it checks for null first, so without
 * keys the app runs exactly as it always has.
 *
 * Set up as the Expo guide "Using Supabase" (SDK 58) says: the session lives in
 * `expo-sqlite`'s localStorage (its own key-value database, not the app's
 * progress database; no SecureStore size limit to mind), and token refresh runs
 * only while the app is in the foreground. Browser sign-in uses PKCE, so the
 * redirect carries a one-time code rather than tokens.
 *
 * The key read here is the project's publishable key (`sb_publishable_…`). A
 * secret or service-role key bypasses row-level security: the client refuses one.
 */
import 'expo-sqlite/localStorage/install';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import * as Crypto from 'expo-crypto';
import { AppState } from 'react-native';

import { looksLikeSecretKey, supabaseConfig, type SupabaseConfig } from '@/lib/account';

/**
 * Supabase builds its PKCE challenge with WebCrypto and falls back to the
 * weaker "plain" method without it. Hermes has no `crypto.subtle`, so give it
 * SHA-256 (and secure random bytes) from expo-crypto, which Expo Go includes.
 */
function installCrypto() {
  const g = globalThis as unknown as { crypto?: Record<string, unknown> };
  const c = (g.crypto ??= {});
  if (typeof c.getRandomValues !== 'function') {
    c.getRandomValues = (array: Parameters<typeof Crypto.getRandomValues>[0]) => Crypto.getRandomValues(array);
  }
  if (!c.subtle) {
    c.subtle = {
      digest: (algorithm: string | { name: string }, data: BufferSource) => {
        const name = typeof algorithm === 'string' ? algorithm : algorithm.name;
        if (name.toUpperCase() !== 'SHA-256') return Promise.reject(new Error(`Unsupported digest ${name}`));
        return Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, data);
      },
    };
  }
}

function readConfig(): SupabaseConfig | null {
  // Written out in full: Expo inlines EXPO_PUBLIC_ variables only when named literally.
  const config = supabaseConfig(
    {
      url: process.env.EXPO_PUBLIC_SUPABASE_URL,
      // The name in this app's .env, then the name `eas integrations:supabase:connect` writes.
      key: process.env.EXPO_PUBLIC_SUPABASE_KEY || process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    },
    __DEV__,
  );
  if (config && looksLikeSecretKey(config.key)) {
    console.error('EXPO_PUBLIC_SUPABASE_KEY is a secret key. Use the publishable key; accounts are off.');
    return null;
  }
  return config;
}

const config = readConfig();

/** This app's own project (its URL and publishable key), or null when accounts are off. Profile photos are loaded from here and nowhere else. */
export const project: SupabaseConfig | null = config;

function create(): SupabaseClient | null {
  if (!config) return null;
  installCrypto();
  const client = createClient(config.url, config.key, {
    auth: {
      // `globalThis.`: on the web's server render (Node) there is no localStorage at all; undefined lets the client use its own.
      storage: globalThis.localStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
      flowType: 'pkce',
    },
  });
  // Refresh only while the app is in front, as the guide recommends.
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void client.auth.startAutoRefresh();
    else void client.auth.stopAutoRefresh();
  });
  return client;
}

export const supabase: SupabaseClient | null = create();

/** How long the settings may take: a request that never answers would leave the sign-in buttons waiting for good. */
export const AUTH_SETTINGS_TIMEOUT_MS = 10_000;

/** Supabase Auth's public settings (which providers are on), or throws when unreachable or too slow. */
export async function fetchAuthSettings(): Promise<unknown> {
  if (!config) return null;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), AUTH_SETTINGS_TIMEOUT_MS);
  try {
    const response = await fetch(`${config.url}/auth/v1/settings`, { headers: { apikey: config.key }, signal: abort.signal });
    if (!response.ok) throw Object.assign(new Error(`Auth settings ${response.status}`), { status: response.status });
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}
