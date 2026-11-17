/**
 * The pure side of accounts: configuration, handle and name rules, the
 * redirect a browser sign-in comes back with, and plain words for failures.
 * Nothing here talks to the network; `src/lib/supabase.ts` and
 * `src/state/account.tsx` do. The handle rules mirror the SQL in
 * `supabase/migrations/` exactly; change both together.
 */

export type SupabaseConfig = { url: string; key: string };

/**
 * The project's URL and publishable key, or null when either is missing or
 * the URL is not https (a local stack on http://127.0.0.1 or a LAN address
 * is allowed in development). Null means accounts are not set up: the app
 * then behaves as it always has.
 */
export function supabaseConfig(env: { url?: string | null; key?: string | null }, dev = false): SupabaseConfig | null {
  const url = env.url?.trim().replace(/\/+$/, '') ?? '';
  const key = env.key?.trim() ?? '';
  if (!url || !key) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol === 'https:') return { url, key };
  if (dev && parsed.protocol === 'http:') return { url, key };
  return null;
}

/** A secret key bypasses row-level security and must never ship in the app. */
export function looksLikeSecretKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true;
  // A legacy JWT key says its role in the payload.
  const parts = key.split('.');
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(base64UrlDecode(parts[1])) as { role?: unknown };
    return payload.role === 'service_role';
  } catch {
    return false;
  }
}

function base64UrlDecode(part: string): string {
  const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  return atob(padded);
}

export type Provider = 'apple' | 'google';

/**
 * Which sign-in providers the project has switched on, from Supabase Auth's
 * public `GET /auth/v1/settings` (`external: { apple: true, … }`). Checked
 * before a sign-in starts: a browser opened on a provider that is off shows
 * only a raw error page, and Apple's sheet would ask for nothing.
 */
export function enabledProviders(settings: unknown): Set<Provider> {
  const on = new Set<Provider>();
  const external = settings && typeof settings === 'object' ? (settings as { external?: unknown }).external : null;
  if (!external || typeof external !== 'object') return on;
  const e = external as Record<string, unknown>;
  if (e.apple === true) on.add('apple');
  if (e.google === true) on.add('google');
  return on;
}

// ---------------------------------------------------------------------------
// Handles and names

export const HANDLE_MIN = 3;
export const HANDLE_MAX = 20;
export const NAME_MAX = 40;
/**
 * `profiles.avatar` is a number. 0 to 5 are the six illustrated avatars (`AVATARS` in
 * src/ui/avatar.tsx). 6 to 11 are the person's initial on a flat colour, in the order of
 * `AVATAR_COLOURS`: the default, given by the server from the person's id
 * (supabase/migrations/20261116240000_initial_avatars.sql). Append, never reorder: the number is
 * what is saved. A photo of one's own is separate (lib/photo) and sits over either.
 */
export const ART_AVATARS = 6;
export const AVATAR_COLOURS = ['blue', 'purple', 'magenta', 'teal', 'amber', 'coral'] as const;
export type AvatarColour = (typeof AVATAR_COLOURS)[number];
export const AVATAR_COUNT = ART_AVATARS + AVATAR_COLOURS.length;
/** What an unknown number is drawn as: the first colour. */
export const FALLBACK_AVATAR = ART_AVATARS;

/** The colour of an initial avatar, or null for an illustrated one (or a number that is neither). */
export function avatarColour(avatar: number): AvatarColour | null {
  return Number.isInteger(avatar) && avatar >= ART_AVATARS ? (AVATAR_COLOURS[avatar - ART_AVATARS] ?? null) : null;
}

/** The number saved for a colour. */
export function avatarOfColour(colour: AvatarColour): number {
  return ART_AVATARS + AVATAR_COLOURS.indexOf(colour);
}

/**
 * Handles nobody may take: they would pass for the app, its staff or a route.
 * Kept in step with `public.reserved_handles()` in the migration.
 */
export const RESERVED_HANDLES: readonly string[] = [
  'admin',
  'administrator',
  'root',
  'system',
  'support',
  'help',
  'staff',
  'team',
  'official',
  'moderator',
  'mod',
  'hudhud',
  'hudhudapp',
  'hifz',
  'hifzapp',
  'quran',
  'allah',
  'api',
  'app',
  'auth',
  'account',
  'settings',
  'friends',
  'friend',
  'groups',
  'group',
  'leaderboard',
  'me',
  'you',
  'null',
  'undefined',
  'anonymous',
  'everyone',
  'deleted',
];

export type HandleProblem = 'short' | 'long' | 'chars' | 'start' | 'end' | 'reserved';

/** What someone typed, as a handle: no spaces at the ends, no leading @, lower case. */
export function normalizeHandle(input: string): string {
  return input.trim().replace(/^@+/, '').toLowerCase();
}

/**
 * The SQL rule: 3–20 characters of a–z, 0–9 and _, starting with a letter,
 * not ending with _, and not reserved. Checks an already normalised handle.
 */
export function handleProblem(handle: string): HandleProblem | null {
  if (handle.length < HANDLE_MIN) return 'short';
  if (handle.length > HANDLE_MAX) return 'long';
  if (!/^[a-z0-9_]+$/.test(handle)) return 'chars';
  if (!/^[a-z]/.test(handle)) return 'start';
  if (handle.endsWith('_')) return 'end';
  if (RESERVED_HANDLES.includes(handle)) return 'reserved';
  return null;
}

export const HANDLE_PROBLEM_TEXT: Record<HandleProblem | 'taken', string> = {
  short: `At least ${HANDLE_MIN} characters.`,
  long: `At most ${HANDLE_MAX} characters.`,
  chars: 'Letters, numbers and _ only.',
  start: 'Start with a letter.',
  end: 'Can’t end with _.',
  reserved: 'That one is reserved.',
  taken: 'That one is taken.',
};

/** A display name as saved: trimmed, inner runs of space made one, at most NAME_MAX characters. */
export function cleanName(input: string): string {
  return Array.from(input.trim().replace(/\s+/g, ' ')).slice(0, NAME_MAX).join('').trim();
}

/** Apple's name parts, as one display name ("" when Apple gave none). */
export function nameFromParts(parts: { givenName?: string | null; middleName?: string | null; familyName?: string | null } | null | undefined): string {
  if (!parts) return '';
  return cleanName([parts.givenName, parts.familyName].filter((p): p is string => !!p && !!p.trim()).join(' '));
}

/** Marks that belong to the character before them: combining marks, variation selectors, emoji skin tones. */
const JOINS_BACK = /^[\p{M}\uFE00-\uFE0F\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}]$/u;
const ZWJ = '\u200D';
const REGIONAL = /^[\u{1F1E6}-\u{1F1FF}]$/u;
/**
 * Something to stand for a person: a letter or digit in any script, or a pictograph (the emoji
 * blocks by range: Hermes knows the general categories but not every binary property).
 */
const STARTS = /^[\p{L}\p{N}☀-➿\u{1F000}-\u{1FAFF}]$/u;

/** The first whole character of a text worth showing (one grapheme: a letter with its marks, a whole emoji), or ''. */
function firstGrapheme(text: string): string {
  const points = Array.from(text);
  const at = points.findIndex((p) => STARTS.test(p));
  if (at < 0) return '';
  let out = points[at];
  let i = at + 1;
  // A flag is two regional indicators.
  if (REGIONAL.test(out) && i < points.length && REGIONAL.test(points[i])) return out + points[i];
  while (i < points.length) {
    if (JOINS_BACK.test(points[i])) out += points[i++];
    else if (points[i] === ZWJ && i + 1 < points.length) {
      out += points[i] + points[i + 1];
      i += 2;
    } else break;
  }
  return out;
}

/**
 * The initial on an avatar's circle: the first character of the name, in the
 * name's own case ("Sam" is S, "kkNano" is k) and its own script (Arabic,
 * emoji), else of the handle; '' when neither has one, and the circle shows a
 * person glyph instead.
 */
export function initialOf(name: string | null | undefined, handle: string | null | undefined): string {
  return firstGrapheme(name ?? '') || firstGrapheme(handle ?? '');
}

export function clampAvatar(n: unknown): number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < AVATAR_COUNT ? n : FALLBACK_AVATAR;
}

// ---------------------------------------------------------------------------
// The profile row

export type AccountProfile = {
  id: string;
  displayName: string;
  handle: string;
  avatar: number;
  /** The version of their own photo (lib/photo), or null: the drawn avatar. Read from `profile_photos`, not this row. */
  photo: number | null;
  createdAt: string;
};

/** The public columns, the only ones the app ever selects. */
export const PROFILE_COLUMNS = 'id, display_name, handle, avatar, created_at';

/** A row from `profiles`, checked field by field; null when it is not one. */
export function readProfile(row: unknown): AccountProfile | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.handle !== 'string') return null;
  return {
    id: r.id,
    handle: r.handle,
    displayName: typeof r.display_name === 'string' ? r.display_name : '',
    avatar: clampAvatar(r.avatar),
    photo: null,
    createdAt: typeof r.created_at === 'string' ? r.created_at : '',
  };
}

// ---------------------------------------------------------------------------
// The browser sign-in's return

export type RedirectResult = {
  code: string | null;
  /** A password reset opened from our own page (hudhudhifz.com/reset → the app): the email's one-time token. */
  tokenHash: string | null;
  error: string | null;
  errorCode: string | null;
  errorDescription: string | null;
};

/**
 * What a sign-in redirect carries, from its query and its fragment (an error
 * can come in either): the PKCE `code`, or an `error` and its description.
 */
export function readRedirect(url: string): RedirectResult {
  const params = new Map<string, string>();
  const take = (part: string) => {
    for (const pair of part.split('&')) {
      if (!pair) continue;
      const at = pair.indexOf('=');
      const name = decode(at < 0 ? pair : pair.slice(0, at));
      const value = at < 0 ? '' : decode(pair.slice(at + 1));
      if (name && !params.has(name)) params.set(name, value);
    }
  };
  const hash = url.indexOf('#');
  const beforeHash = hash < 0 ? url : url.slice(0, hash);
  const query = beforeHash.indexOf('?');
  if (query >= 0) take(beforeHash.slice(query + 1));
  if (hash >= 0) take(url.slice(hash + 1));
  const get = (name: string) => params.get(name) || null;
  return {
    code: get('code'),
    tokenHash: get('type') === 'recovery' ? get('token_hash') : null,
    error: get('error'),
    errorCode: get('error_code'),
    errorDescription: get('error_description'),
  };
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return text;
  }
}

// ---------------------------------------------------------------------------
// Results and failures

export type AuthResult = { status: 'ok' } | { status: 'cancelled' } | { status: 'error'; message: string };

export const OK: AuthResult = { status: 'ok' };
export const CANCELLED: AuthResult = { status: 'cancelled' };
export const failed = (message: string): AuthResult => ({ status: 'error', message });

export const MESSAGES = {
  notSetUp: 'Accounts aren’t set up yet.',
  offline: 'No connection. Try again.',
  appleUnavailable: 'Sign in with Apple isn’t available here.',
  appleUnfinished: 'Apple sign-in didn’t finish. Try again.',
  providerOff: 'This sign-in isn’t switched on yet.',
  wrongApp: 'This app isn’t allowed to sign in yet.',
  noProfile: 'Your profile isn’t ready. Try again soon.',
  notReady: 'Accounts aren’t ready yet.',
  taken: HANDLE_PROBLEM_TEXT.taken,
  invalidHandle: 'That handle isn’t allowed.',
  signedOut: 'You’re signed out. Sign in again.',
  generic: 'Something went wrong. Try again.',
  // The server's language filter (SQLSTATE HB001 / HB002 in 20261116180000_language_filter.sql).
  language: 'Please use other words.',
  contact: 'No links, emails or phone numbers.',
  // Email and password.
  registered: 'That email has an account. Sign in instead.',
  weakPassword: 'Choose a stronger password.',
  wrongPassword: 'Wrong email or password.',
  rateLimited: 'Too many tries. Wait a few minutes.',
  notConfirmed: 'Confirm your email first. Check your inbox.',
  badEmail: 'Check your email address.',
  signupsOff: 'Email sign-up isn’t switched on yet.',
  samePassword: 'Choose a password you haven’t used.',
  linkExpired: 'That link has expired. Ask for a new one.',
  // The code an email carries (sign-up, reset).
  badCode: 'That code is wrong or has expired.',
  codeTries: 'Too many tries. Send a new code.',
  resendSoon: 'Wait a minute, then send again.',
  // Profile photos.
  photo: 'Could not save the photo. Try again.',
  photoTooBig: 'That photo is too large.',
  photosNotReady: 'Photos aren’t ready yet.',
} as const;

/** Codes that mean the reciter backed out: never shown as an error. */
const CANCEL_CODES = new Set(['ERR_REQUEST_CANCELED', 'ERR_CANCELED', 'access_denied']);

/**
 * Any failure from Apple, the browser, Supabase or Postgres, as a result the
 * screen can show. A cancel is its own status, not an error.
 */
export function authFailure(error: unknown): AuthResult {
  if (!error) return failed(MESSAGES.generic);
  const e = (typeof error === 'object' ? error : { message: String(error) }) as {
    code?: unknown;
    message?: unknown;
    name?: unknown;
    status?: unknown;
  };
  const code = typeof e.code === 'string' ? e.code : '';
  const message = typeof e.message === 'string' ? e.message : '';
  const name = typeof e.name === 'string' ? e.name : '';

  if (CANCEL_CODES.has(code)) return CANCELLED;
  if (code === 'HB001') return failed(MESSAGES.language);
  if (code === 'HB002') return failed(MESSAGES.contact);
  // Apple's "unknown" (1000): what iOS answers when no Apple Account is signed in and the prompt is closed.
  if (code === 'ERR_REQUEST_UNKNOWN') return failed(MESSAGES.appleUnfinished);
  // Postgres, through PostgREST.
  if (code === '23505') return failed(MESSAGES.taken);
  if (code === '23514' || code === '22001') return failed(MESSAGES.invalidHandle);
  if (code === 'PGRST116') return failed(MESSAGES.noProfile);
  // The tables or functions are not there: the migration has not been run.
  if (code === 'PGRST205' || code === 'PGRST202' || code === '42P01' || code === '42883') return failed(MESSAGES.notReady);
  // Supabase Auth, email and password (codes from supabase.com/docs/guides/auth/debugging/error-codes).
  if (code === 'user_already_exists' || code === 'email_exists' || code === 'identity_already_exists') return failed(MESSAGES.registered);
  if (code === 'weak_password') return failed(MESSAGES.weakPassword);
  if (code === 'invalid_credentials') return failed(MESSAGES.wrongPassword);
  if (code === 'email_not_confirmed') return failed(MESSAGES.notConfirmed);
  if (code === 'email_address_invalid' || code === 'email_address_not_authorized') return failed(MESSAGES.badEmail);
  if (code === 'signup_disabled' || code === 'email_provider_disabled') return failed(MESSAGES.signupsOff);
  if (code === 'same_password') return failed(MESSAGES.samePassword);
  if (code === 'otp_expired' || code === 'flow_state_expired' || code === 'flow_state_not_found') return failed(MESSAGES.linkExpired);
  if (code.startsWith('over_') || e.status === 429) return failed(MESSAGES.rateLimited);
  // Supabase Auth.
  if (code === 'provider_disabled' || code === 'oauth_provider_not_supported') return failed(MESSAGES.providerOff);
  if (code === 'unexpected_audience') return failed(MESSAGES.wrongApp);
  if (code === 'session_not_found' || code === 'refresh_token_not_found' || code === 'bad_jwt' || name === 'AuthSessionMissingError')
    return failed(MESSAGES.signedOut);
  if (name === 'AuthRetryableFetchError' || /network request failed|failed to fetch|network error|timed? ?out/i.test(message))
    return failed(MESSAGES.offline);
  if (/unsupported provider|provider is not enabled/i.test(message)) return failed(MESSAGES.providerOff);
  if (/audience/i.test(message)) return failed(MESSAGES.wrongApp);
  // Older servers send no code: their messages, as Supabase words them.
  if (/already (been )?registered|already exists/i.test(message)) return failed(MESSAGES.registered);
  if (/invalid login credentials/i.test(message)) return failed(MESSAGES.wrongPassword);
  if (/password should|weak password/i.test(message)) return failed(MESSAGES.weakPassword);
  if (/email not confirmed/i.test(message)) return failed(MESSAGES.notConfirmed);
  if (/rate limit|too many/i.test(message)) return failed(MESSAGES.rateLimited);
  if (/email address .*invalid|invalid email|unable to validate email/i.test(message)) return failed(MESSAGES.badEmail);
  return failed(MESSAGES.generic);
}

/** A redirect's error as a result: access_denied (the reciter said no) is a cancel. */
export function redirectFailure(r: RedirectResult): AuthResult | null {
  if (!r.error && !r.errorCode) return null;
  return authFailure({ code: r.error === 'access_denied' ? 'access_denied' : (r.errorCode ?? r.error), message: r.errorDescription ?? '' });
}

// ---------------------------------------------------------------------------
// Email and password

/** The least a new password may be. Supabase's own default is 6: set 8 in the dashboard to match. */
export const PASSWORD_MIN = 8;

/** An address as it is sent: no spaces at the ends, lower case. */
export function cleanEmail(input: string): string {
  return input.trim().toLowerCase();
}

/** Looks like an address (something @ a domain with a dot, no spaces). Only to keep Sign up pale: the server has the last word. */
export function emailLooksRight(input: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(cleanEmail(input));
}

export type EmailForm = { email: string; password: string; name: string };
export type EmailMode = 'signUp' | 'signIn';

/** What still stops the form, or null when it can be sent. Sign-in asks no name and no length: old passwords stand. */
export function formProblem(mode: EmailMode, form: EmailForm): 'email' | 'password' | 'name' | null {
  if (!emailLooksRight(form.email)) return 'email';
  if (mode === 'signIn') return form.password.length > 0 ? null : 'password';
  if (form.password.length < PASSWORD_MIN) return 'password';
  if (!cleanName(form.name)) return 'name';
  return null;
}

/** A sign-up: signed in at once, a confirmation email on its way, or a failure. */
export type SignUpResult = AuthResult | { status: 'confirm'; email: string };

/**
 * What `auth.signUp` answered. A session means signed in at once (confirmation
 * off). No session means a confirmation email was sent, unless the user has no
 * identities: with confirmation on, Supabase answers an address that already
 * has an account that way rather than with an error, so that nobody learns who
 * is registered. Nothing is sent then, so the person is told to sign in.
 */
export function signUpOutcome(data: { session?: unknown; user?: { identities?: unknown[] | null } | null } | null, email: string): SignUpResult {
  if (data?.session) return OK;
  const user = data?.user;
  if (!user) return failed(MESSAGES.generic);
  if (Array.isArray(user.identities) && user.identities.length === 0) return failed(MESSAGES.registered);
  return { status: 'confirm', email: cleanEmail(email) };
}

/**
 * The address a person signs in with by email and password, or null when they
 * signed in with Apple or Google only: those have no password here to change,
 * and their address is the provider's to show (Apple's may be a relay).
 */
export function emailLogin(
  user: { email?: string | null; app_metadata?: { provider?: unknown; providers?: unknown } | null; identities?: { provider?: unknown }[] | null } | null | undefined,
): string | null {
  if (!user?.email) return null;
  const listed = Array.isArray(user.app_metadata?.providers) ? user.app_metadata.providers : [];
  const byEmail =
    listed.includes('email') || user.app_metadata?.provider === 'email' || (Array.isArray(user.identities) && user.identities.some((i) => i?.provider === 'email'));
  return byEmail ? user.email : null;
}

/**
 * Supabase refuses to return to an address whose host is a raw IP (it falls back to its Site URL,
 * localhost), and Expo Go's own address is usually one (exp://192.168.x.x:8081). The sign-in sheet
 * hands the app whatever comes back on its scheme, so a named host does as well: swap an IP for one.
 */
export function redirectFor(url: string): string {
  return url.replace(/^(exp:\/\/)(\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-fA-F:]+\])(?=[:/]|$)/, '$1expo-go.local');
}

// ---------------------------------------------------------------------------
// The code an email carries
//
// Sign-up and password reset are confirmed by a code typed into the app, not a
// link: a link only comes back on the phone that asked (and in Expo Go only
// while the dev server is up), mail scanners open links and use them up, and a
// link on another domain with an app-scheme redirect inside it is what a
// content filter refused. The templates (supabase/templates) show `{{ .Token }}`.

/** Supabase issues six digits unless the project's "Email OTP length" says more (up to ten). */
export const CODE_MIN = 6;
export const CODE_MAX = 10;
/** Supabase sends at most one email to an address a minute. */
export const RESEND_SECONDS = 60;

/** What was typed or pasted, as a code: its digits only (a pasted "123 456" or "123-456" is fine), at most `CODE_MAX`. */
export function cleanCode(input: string): string {
  return input.replace(/\D+/g, '').slice(0, CODE_MAX);
}

/** Long enough to try: the server decides whether it is right. */
export function codeLooksRight(input: string): boolean {
  const code = cleanCode(input);
  return code.length >= CODE_MIN && code.length <= CODE_MAX;
}

/** Whole seconds until another code may be asked for; 0 when it may. */
export function resendWait(sentAt: number | null, now: number): number {
  if (!sentAt) return 0;
  return Math.min(RESEND_SECONDS, Math.max(0, Math.ceil((sentAt + RESEND_SECONDS * 1000 - now) / 1000)));
}

/** The words on the resend control: "Send again", or "Send again in 42 s" while it waits. */
export function resendLabel(wait: number): string {
  return wait > 0 ? `Send again in ${wait} s` : 'Send again';
}

/**
 * A failure while checking or sending a code, in words. Supabase answers a
 * wrong code and an expired one alike (`otp_expired`), so they share a line;
 * a send too soon after the last is told apart from too many tries.
 */
export function codeFailure(error: unknown): AuthResult {
  const e = (error && typeof error === 'object' ? error : {}) as { code?: unknown; message?: unknown; status?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const message = typeof e.message === 'string' ? e.message : '';
  if (code === 'otp_expired' || /token has expired or is invalid|invalid otp/i.test(message)) return failed(MESSAGES.badCode);
  if (code === 'over_email_send_rate_limit' || /you can only request this after/i.test(message)) return failed(MESSAGES.resendSoon);
  if (code === 'over_request_rate_limit') return failed(MESSAGES.codeTries);
  const known = authFailure(error);
  // A code is never "cancelled", and an expired link is the wrong word here.
  if (known.status !== 'error') return failed(MESSAGES.generic);
  return known.message === MESSAGES.linkExpired ? failed(MESSAGES.badCode) : known;
}

// ---------------------------------------------------------------------------
// Deleting the account
//
// A full page, not one button: what goes, what stays, the alternatives, a typed
// word, a last "can't be undone". All of it on one page and done in well under
// a minute: Apple asks that deletion be easy to find and not obstructed.

/**
 * The word typed before the final button enables. A fixed word rather than the
 * person's handle: it is the same for everyone, short, has no underscore or
 * digits to hunt for, and VoiceOver can say "type DELETE" (a handle is read
 * letter by letter). Both would need a Latin keyboard: handles are a to z.
 */
export const DELETE_WORD = 'DELETE';

/** Typed in any case, with stray spaces: "delete ", "Delete" and "DELETE" all count. */
export function deleteConfirmed(typed: string): boolean {
  return typed.trim().toUpperCase() === DELETE_WORD;
}

/** Does this person sign in with Apple (so deleting revokes that link)? */
export function appleLinked(
  user: { app_metadata?: { provider?: unknown; providers?: unknown } | null; identities?: { provider?: unknown }[] | null } | null | undefined,
): boolean {
  if (!user) return false;
  const listed = Array.isArray(user.app_metadata?.providers) ? user.app_metadata.providers : [];
  return listed.includes('apple') || user.app_metadata?.provider === 'apple' || (Array.isArray(user.identities) && user.identities.some((i) => i?.provider === 'apple'));
}

export type DeletionFacts = {
  handle: string;
  /** Their groups and classes, as `my_groups` gives them (role and kind are all that is read). */
  groups: readonly { kind: 'group' | 'class'; role: 'owner' | 'admin' | 'member' }[];
  /** A backup exists (they are signed in, so one is kept). */
  backup: boolean;
  photo: boolean;
  apple: boolean;
};

/**
 * What deleting the account removes for good, one short line each, only what
 * applies to this person. What the server does with an owned group is
 * `social_hand_over` in the social migration: a group goes to its
 * longest-standing admin, else member; a class only to another teacher; with
 * nobody to take it, it is deleted.
 */
export function deletionList(facts: DeletionFacts): string[] {
  const owns = (kind: 'group' | 'class') => facts.groups.some((g) => g.kind === kind && g.role === 'owner');
  const posts = facts.groups.some((g) => g.role !== 'member');
  return [
    `Your profile, name and @${facts.handle}`,
    'Friends, memberships and all you share',
    ...(owns('group') ? ['Groups you own pass to a member, or close if you are alone'] : []),
    ...(owns('class') ? ['Classes you lead pass to another teacher, or close if there is none'] : []),
    ...(posts ? ['Announcements you posted stay, without your name'] : []),
    ...(facts.backup ? ['Your backup'] : []),
    ...(facts.photo ? ['Your profile photo'] : []),
    ...(facts.apple ? ['The link to Sign in with Apple'] : []),
  ];
}

/** What stays, and how to remove that too. */
export const DELETION_KEEPS = 'Your progress on this phone stays. To remove it too, use Start over in Settings, or delete the app.';
