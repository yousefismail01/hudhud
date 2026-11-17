/**
 * Invite links: a group or class code, or a friend code, as a link that opens
 * the app on the screen that asks before anything is joined or sent.
 *
 *   https://hudhudhifz.com/join/QURAN234      a group or class (8 letters)
 *   https://hudhudhifz.com/add/HUDHUD2345     a friend (10 letters)
 *   hifzapp://join/QURAN234                   the same, by the app's own scheme
 *
 * The code is the whole of it: the link names no one and no group, so nothing
 * is told to someone who is not signed in. Code shapes mirror the checks in
 * supabase/migrations/20261116120000_social.sql (the test reads the SQL).
 * An invite that cannot be acted on yet (signed out, still in setup) waits on
 * the phone for a day (`PENDING_TTL_MS`). Pure.
 */
import { LIMITS } from './types';

export type InviteKind = 'join' | 'add';
export type Invite = { kind: InviteKind; code: string };

/** The site that serves the links (site/join.html, site/add.html) and is the app's associated domain. */
export const INVITE_HOST = 'hudhudhifz.com';
/** The app's own scheme (`expo.scheme` in app.json): the fallback where Universal Links are not set up. */
export const INVITE_SCHEME = 'hifzapp';

export const CODE_LENGTH: Record<InviteKind, number> = { join: LIMITS.groupCodeLength, add: LIMITS.friendCodeLength };
/** The tables' own check: `code ~ '^[A-Z2-9]{n}$'`. */
const SHAPE: Record<InviteKind, RegExp> = { join: /^[A-Z2-9]{8}$/, add: /^[A-Z2-9]{10}$/ };

/** What a person typed or a link carried, as a code: upper case, spaces and dashes gone (the server's `social_clean_code`). */
export function cleanCode(input: string | null | undefined): string {
  return (input ?? '').replace(/[\s-]+/g, '').toUpperCase();
}

/** Whether a cleaned code could be one of this kind. A code the right shape may still belong to no one. */
export function codeFits(kind: InviteKind, code: string): boolean {
  return SHAPE[kind].test(code);
}

/** A kind and a raw code as an invite; null when the code could never be one. */
export function inviteOf(kind: InviteKind, raw: string | null | undefined): Invite | null {
  const code = cleanCode(raw);
  return codeFits(kind, code) ? { kind, code } : null;
}

/** The link to pass on. */
export function inviteLink(kind: InviteKind, code: string): string {
  return `https://${INVITE_HOST}/${kind}/${code}`;
}

/** The same invite by the app's scheme: what the site's "Open Hudhud" button uses. */
export function inviteSchemeLink(kind: InviteKind, code: string): string {
  return `${INVITE_SCHEME}://${kind}/${code}`;
}

/** The route in the app. */
export function invitePath(invite: Invite): `/join/${string}` | `/add/${string}` {
  return `/${invite.kind}/${invite.code}`;
}

const safeDecode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/**
 * A link or a path as an invite: the site's link (with or without www), the
 * app's scheme, an Expo Go link (`exp://host/--/join/CODE`), or a bare path.
 * Anything after the code (a query, a fragment, a trailing slash) is ignored.
 * Null for any other link, another site, or a code of the wrong shape.
 */
export function parseInvite(link: string | null | undefined): Invite | null {
  if (typeof link !== 'string') return null;
  let rest = link.trim();
  if (!rest || rest.length > 300) return null;
  rest = rest.split('#')[0].split('?')[0];
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(rest);
  if (scheme) {
    const name = scheme[1].toLowerCase();
    rest = rest.slice(scheme[0].length);
    if (name === 'https' || name === 'http') {
      const slash = rest.indexOf('/');
      const host = (slash < 0 ? rest : rest.slice(0, slash)).toLowerCase();
      if (host !== INVITE_HOST && host !== `www.${INVITE_HOST}`) return null;
      rest = slash < 0 ? '' : rest.slice(slash);
    } else if (name === 'exp' || name === 'exps') {
      // Expo Go: the app's path follows "/--/".
      const at = rest.indexOf('/--/');
      if (at < 0) return null;
      rest = rest.slice(at + 3);
    } else if (name !== INVITE_SCHEME) {
      return null;
    }
  }
  const parts = rest.split('/').filter(Boolean);
  if (parts.length !== 2) return null;
  const kind = parts[0].toLowerCase();
  if (kind !== 'join' && kind !== 'add') return null;
  return inviteOf(kind, safeDecode(parts[1]));
}

/** The words that go out with a link: the link first, the code after it for typing. */
export function inviteMessage(kind: InviteKind, code: string, what?: { name?: string; isClass?: boolean; handle?: string }): string {
  const link = inviteLink(kind, code);
  if (kind === 'add') return `Add me on Hudhud: ${link}\nOr type my code: ${code}${what?.handle ? ` (or @${what.handle})` : ''}`;
  const whom = what?.name ? `${what.isClass ? 'my class ' : ''}“${what.name}”` : what?.isClass ? 'my class' : 'me';
  return `Join ${whom} on Hudhud: ${link}\nOr type the code: ${code}`;
}

// ---------------------------------------------------------------- an invite that waits

/** An invite is kept for a day while its reader signs in or finishes setup. */
export const PENDING_TTL_MS = 24 * 60 * 60 * 1000;
/** Where it waits: the session's key-value store, on the phone only. */
export const PENDING_KEY = 'hudhud.pendingInvite';

/** What is saved while an invite waits. */
export function pendingText(invite: Invite, now: number): string {
  return JSON.stringify({ kind: invite.kind, code: invite.code, at: now });
}

/** The waiting invite, if it is readable, well formed and less than a day old. */
export function readPending(text: string | null | undefined, now: number): Invite | null {
  if (!text) return null;
  try {
    const saved: unknown = JSON.parse(text);
    if (!saved || typeof saved !== 'object') return null;
    const { kind, code, at } = saved as { kind?: unknown; code?: unknown; at?: unknown };
    if (kind !== 'join' && kind !== 'add') return null;
    if (typeof at !== 'number' || !Number.isFinite(at) || at > now + 60_000 || now - at >= PENDING_TTL_MS) return null;
    return inviteOf(kind, typeof code === 'string' ? code : null);
  } catch {
    return null;
  }
}
