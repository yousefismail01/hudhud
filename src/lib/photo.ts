/**
 * The pure side of profile photos: where one lives, what a version is, and the
 * one address the app will ever load one from.
 *
 * A photo is a single object in the project's own private Storage bucket,
 * `avatars/<user id>/photo.jpg` (supabase/migrations/20261116170000_profile_photos.sql).
 * The server never sends an address: a profile card carries only a version
 * number, and the address is built here from this app's own project URL and
 * the person's id. So nothing in other people's data can point the app at
 * another host. The bytes are read with the viewer's own session, and Storage
 * refuses anyone who may not see them (friends and plain groups may; a class
 * never does).
 */
import { authFailure, type AuthResult, failed, MESSAGES, type SupabaseConfig } from '@/lib/account';

export const PHOTO_BUCKET = 'avatars';
/** A square this many pixels a side: sharp at the largest size an avatar is drawn (104 pt at 3x), and small. */
export const PHOTO_SIZE = 384;
/** JPEG quality on the phone; a 384-pixel square comes to roughly 20 to 50 KB. */
export const PHOTO_QUALITY = 0.8;
/** What the bucket accepts. Checked on the phone first so a refusal has words. */
export const PHOTO_MAX_BYTES = 200 * 1024;
export const PHOTO_TYPE = 'image/jpeg';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The object's name in the bucket, or null when the id is not a user id. */
export function photoPath(userId: string): string | null {
  return UUID.test(userId) ? `${userId.toLowerCase()}/photo.jpg` : null;
}

/** A version as the server sends it: a positive whole number, or null (no photo, or not one). */
export function readPhotoVersion(v: unknown): number | null {
  return typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null;
}

/** A person's photo: someone else's (or one's own) on the server, or one just picked on this phone. */
export type PhotoRef = { id: string; version: number } | { uri: string };

/** The photo of a profile or card, for `Avatar`; null when they show a drawn avatar. */
export function photoOf(person: { id: string; photo?: number | null } | null | undefined): PhotoRef | null {
  return person && person.photo ? { id: person.id, version: person.photo } : null;
}

/** A file on this phone (the picker's result), and nothing else. */
export function isLocalPhoto(uri: string): boolean {
  return uri.startsWith('file:///');
}

export type PhotoSource = { uri: string; headers?: Record<string, string>; cacheKey: string };

/**
 * What to hand the image view, or null when there is nothing to load: no
 * project, no session, or a reference that is not what it should be.
 * The cache key leaves the session out, so a refreshed token does not fetch again.
 */
export function photoSource(config: SupabaseConfig | null, photo: PhotoRef | null | undefined, token: string | null | undefined): PhotoSource | null {
  if (!photo) return null;
  if ('uri' in photo) return isLocalPhoto(photo.uri) ? { uri: photo.uri, cacheKey: photo.uri } : null;
  const path = photoPath(photo.id);
  const version = readPhotoVersion(photo.version);
  if (!config || !token || !path || !version) return null;
  return {
    uri: `${config.url}/storage/v1/object/authenticated/${PHOTO_BUCKET}/${path}`,
    headers: { Authorization: `Bearer ${token}`, apikey: config.key },
    cacheKey: `photo:${path}:${version}`,
  };
}

/**
 * A failed upload or save, in words. No connection, too many tries and a lost
 * session say so; a bucket or function that is not there yet (the migration
 * has not been run) says photos are not ready; anything else is one plain line.
 */
export function photoFailure(error: unknown): AuthResult {
  const e = (error && typeof error === 'object' ? error : {}) as { message?: unknown; status?: unknown; statusCode?: unknown };
  const message = typeof e.message === 'string' ? e.message : '';
  const status = Number(e.statusCode ?? e.status);
  if (/bucket not found/i.test(message)) return failed(MESSAGES.photosNotReady);
  if (status === 413 || /exceeded the maximum allowed size|too large/i.test(message)) return failed(MESSAGES.photoTooBig);
  const known = authFailure(error);
  if (known.status !== 'error') return failed(MESSAGES.photo);
  if (known.message === MESSAGES.notReady) return failed(MESSAGES.photosNotReady);
  const kept: readonly string[] = [MESSAGES.offline, MESSAGES.rateLimited, MESSAGES.signedOut];
  return kept.includes(known.message) ? known : failed(MESSAGES.photo);
}
