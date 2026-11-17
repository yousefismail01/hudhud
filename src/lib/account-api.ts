/**
 * The profile's database calls (supabase/migrations/…_profiles.sql and
 * …_profile_photos.sql), out of the React provider so they can be run against
 * a real database (integration/profiles.test.ts). Each resolves a result and
 * never throws. The client is passed in; state/account.tsx gives it the app's.
 *
 * Auth itself (sign-in, codes, sessions) and Storage's bytes are not here:
 * those stay in the provider.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

import {
  type AccountProfile,
  authFailure,
  type AuthResult,
  cleanName,
  clampAvatar,
  failed,
  handleProblem,
  HANDLE_PROBLEM_TEXT,
  MESSAGES,
  normalizeHandle,
  OK,
  PROFILE_COLUMNS,
  readProfile,
} from '@/lib/account';
import { photoFailure, readPhotoVersion } from '@/lib/photo';

/** The parts of a Supabase client used here. */
export type ProfileClient = Pick<SupabaseClient, 'from' | 'rpc'>;

export type ProfileEdit = { displayName?: string; handle?: string; avatar?: number };
export type HandleCheck = { status: 'ok' } | { status: 'mine' } | { status: 'bad'; message: string };

const words = (error: unknown): string => {
  const result = authFailure(error);
  return result.status === 'error' ? result.message : MESSAGES.generic;
};

/** The signed-in person's own profile with their photo's version; `profile` null when the row is not there yet. */
export async function fetchProfile(client: ProfileClient, id: string): Promise<{ ok: true; profile: AccountProfile | null } | { ok: false; message: string }> {
  try {
    const { data, error } = await client.from('profiles').select(PROFILE_COLUMNS).eq('id', id).maybeSingle();
    if (error) return { ok: false, message: words(error) };
    const row = readProfile(data);
    if (!row) return { ok: true, profile: null };
    // Their own photo, if any. A project without the photo tables yet answers an error: no photo.
    const photo = await client.from('profile_photos').select('version').eq('user_id', id).maybeSingle();
    return { ok: true, profile: { ...row, photo: readPhotoVersion((photo?.data as { version?: unknown } | null)?.version) } };
  } catch (error) {
    return { ok: false, message: words(error) };
  }
}

/** Saves a name the provider gave, only while the profile has none. */
export async function keepFirstName(client: ProfileClient, id: string, name: string): Promise<void> {
  if (!name) return;
  await client.from('profiles').update({ display_name: name }).eq('id', id).eq('display_name', '');
}

/** Whether a handle may be taken: the rules first, then the database. `mine` is the caller's current handle. */
export async function checkHandle(client: ProfileClient, input: string, mine: string | null): Promise<HandleCheck> {
  const handle = normalizeHandle(input);
  const problem = handleProblem(handle);
  if (problem) return { status: 'bad', message: HANDLE_PROBLEM_TEXT[problem] };
  if (mine && handle === mine) return { status: 'mine' };
  try {
    const { data, error } = await client.rpc('handle_available', { candidate: handle });
    if (error) return { status: 'bad', message: words(error) };
    return data === true ? { status: 'ok' } : { status: 'bad', message: HANDLE_PROBLEM_TEXT.taken };
  } catch (error) {
    return { status: 'bad', message: words(error) };
  }
}

/** Changes the name, handle or avatar. `profile` is the row as saved (without the photo), or null when nothing was sent. */
export async function saveProfile(client: ProfileClient, id: string, edit: ProfileEdit): Promise<{ result: AuthResult; profile: AccountProfile | null }> {
  const patch: Record<string, string | number> = {};
  if (edit.displayName !== undefined) patch.display_name = cleanName(edit.displayName);
  if (edit.handle !== undefined) {
    const handle = normalizeHandle(edit.handle);
    const problem = handleProblem(handle);
    if (problem) return { result: failed(HANDLE_PROBLEM_TEXT[problem]), profile: null };
    patch.handle = handle;
  }
  if (edit.avatar !== undefined) patch.avatar = clampAvatar(edit.avatar);
  if (!Object.keys(patch).length) return { result: OK, profile: null };
  try {
    const { data, error } = await client.from('profiles').update(patch).eq('id', id).select(PROFILE_COLUMNS).single();
    if (error) return { result: authFailure(error), profile: null };
    return { result: OK, profile: readProfile(data) };
  } catch (error) {
    return { result: authFailure(error), profile: null };
  }
}

/** After the file is in Storage: show it. `version` is the photo's new version. */
export async function showPhoto(client: ProfileClient): Promise<{ result: AuthResult; version: number | null }> {
  try {
    const { data, error } = await client.rpc('set_profile_photo');
    if (error) return { result: photoFailure(error), version: null };
    const version = readPhotoVersion(data);
    return version ? { result: OK, version } : { result: failed(MESSAGES.photo), version: null };
  } catch (error) {
    return { result: photoFailure(error), version: null };
  }
}

/** Back to the drawn avatar: the row goes, which is what hides the photo. */
export async function hidePhoto(client: ProfileClient): Promise<AuthResult> {
  try {
    const { error } = await client.rpc('remove_profile_photo');
    return error ? photoFailure(error) : OK;
  } catch (error) {
    return photoFailure(error);
  }
}

/** Deletes the caller's account on the server: the auth user, and with it everything that hangs off the profile. */
export async function deleteAccountRow(client: ProfileClient): Promise<AuthResult> {
  try {
    const { error } = await client.rpc('delete_my_account');
    return error ? authFailure(error) : OK;
  } catch (error) {
    return authFailure(error);
  }
}
