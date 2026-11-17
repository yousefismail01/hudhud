/**
 * The push token this phone last registered with the signed-in account, so
 * signing out can take it back. Apart from `state/push` (which registers) and
 * `state/account` (which signs out) so neither imports the other.
 */
import { supabase } from '@/lib/supabase';

let held: string | null = null;

export function holdPushDevice(token: string): void {
  held = token;
}

/**
 * Before signing out: this phone stops getting the account's pushes. Resolves
 * whatever happens, within four seconds: a sign-out never waits on it or fails
 * for it. (Deleting the account needs nothing: its device rows go with it.)
 */
export async function releasePushDevice(): Promise<void> {
  const token = held;
  held = null;
  if (!token || !supabase) return;
  try {
    await Promise.race([supabase.rpc('unregister_push_device', { p_token: token }), new Promise((resolve) => setTimeout(resolve, 4000))]);
  } catch {
    // Offline: the server drops the token when the provider says it is dead, or when another account registers it.
  }
}
