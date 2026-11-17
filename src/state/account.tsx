/**
 * Accounts: who the reciter is signed in as, and their public profile. Beside
 * the store, not inside it: the store stays the one writer of local progress,
 * and nothing here reads or uploads progress, ratings or the plan. Signing in
 * creates an account and a profile (by a database trigger), nothing more.
 *
 * Every action resolves an `AuthResult` and never throws; a cancel is its own
 * status. With no Supabase keys, `configured` is false and every action
 * resolves "not set up" without touching the network.
 */
import type { Session, SupabaseClient, User } from '@supabase/supabase-js';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { File } from 'expo-file-system';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { createContext, type ReactNode, use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';

import {
  type AccountProfile,
  authFailure,
  type AuthResult,
  CANCELLED,
  cleanCode,
  cleanEmail,
  cleanName,
  codeFailure,
  clampAvatar,
  enabledProviders,
  failed,
  handleProblem,
  HANDLE_PROBLEM_TEXT,
  MESSAGES,
  nameFromParts,
  normalizeHandle,
  OK,
  PROFILE_COLUMNS,
  type Provider,
  readProfile,
  readRedirect,
  redirectFailure,
  redirectFor,
  signUpOutcome,
  type SignUpResult,
} from '@/lib/account';
import { releasePushDevice } from '@/lib/push-device';
import { PHOTO_BUCKET, PHOTO_MAX_BYTES, PHOTO_TYPE, photoFailure, photoPath, readPhotoVersion } from '@/lib/photo';
import { fetchAuthSettings, supabase } from '@/lib/supabase';

/** Where the browser sign-in returns: hifzapp://auth/callback in a build, exp://…/--/auth/callback in Expo Go. */
export const REDIRECT_PATH = 'auth/callback';

export type ProfileEdit = { displayName?: string; handle?: string; avatar?: number };
export type HandleCheck = { status: 'ok' } | { status: 'mine' } | { status: 'bad'; message: string };

type AccountValue = {
  /** False when there are no Supabase keys: accounts are not set up. */
  configured: boolean;
  /** The saved session has been read (always true when not configured). */
  ready: boolean;
  session: Session | null;
  user: User | null;
  profile: AccountProfile | null;
  /** The profile could not be loaded for a signed-in user. */
  profileError: string | null;
  /** Sign in with Apple can be offered on this device (iOS). */
  appleAvailable: boolean;
  signInWithApple: () => Promise<AuthResult>;
  signInWithGoogle: () => Promise<AuthResult>;
  /** A new account by email: signed in at once, or `confirm` when the project asks for the email to be confirmed first. */
  signUpWithEmail: (email: string, password: string, name: string) => Promise<SignUpResult>;
  signInWithEmail: (email: string, password: string) => Promise<AuthResult>;
  /** The code from the sign-up email, typed into the app: confirms the address and signs in. */
  verifyEmailCode: (email: string, code: string) => Promise<AuthResult>;
  /** Sends the sign-up code again (Supabase allows one email a minute). */
  resendEmailCode: (email: string) => Promise<AuthResult>;
  /** The code from the reset email and a new password: signed in afterwards, with the new password saved. */
  resetWithCode: (email: string, code: string, password: string) => Promise<AuthResult>;
  /** Emails a reset code (and, on older templates, a link that comes back signed in with `recovering` set). */
  resetPassword: (email: string) => Promise<AuthResult>;
  /** Saves a new password for the signed-in user (after a reset link). */
  setPassword: (password: string) => Promise<AuthResult>;
  /** Signed in by a reset link: the Account screen asks for a new password. */
  recovering: boolean;
  /** An emailed link that came back with an error (expired, used), in plain words; null otherwise. */
  linkError: string | null;
  signOut: () => Promise<AuthResult>;
  updateProfile: (edit: ProfileEdit) => Promise<AuthResult>;
  /** Whether a handle may be taken: the rules first, then the database. */
  checkHandle: (input: string) => Promise<HandleCheck>;
  /**
   * Shows a photo of the person's own in place of the drawn avatar: `uri` is a small square JPEG on
   * this phone (components/photo-pick makes it). Uploaded over any earlier one, then switched on.
   */
  setPhoto: (uri: string) => Promise<AuthResult>;
  /** Back to the drawn avatar: the file is deleted. */
  removePhoto: () => Promise<AuthResult>;
  deleteAccount: () => Promise<AuthResult>;
  reloadProfile: () => Promise<void>;
};

const notSetUp = async () => failed(MESSAGES.notSetUp);

const UNCONFIGURED: AccountValue = {
  configured: false,
  ready: true,
  session: null,
  user: null,
  profile: null,
  profileError: null,
  appleAvailable: false,
  signInWithApple: notSetUp,
  signInWithGoogle: notSetUp,
  signUpWithEmail: notSetUp,
  signInWithEmail: notSetUp,
  verifyEmailCode: notSetUp,
  resendEmailCode: notSetUp,
  resetWithCode: notSetUp,
  resetPassword: notSetUp,
  setPassword: notSetUp,
  recovering: false,
  linkError: null,
  signOut: notSetUp,
  updateProfile: notSetUp,
  checkHandle: async () => ({ status: 'bad', message: MESSAGES.notSetUp }),
  setPhoto: notSetUp,
  removePhoto: notSetUp,
  deleteAccount: notSetUp,
  reloadProfile: async () => {},
};

const AccountContext = createContext<AccountValue>(UNCONFIGURED);

export function useAccount(): AccountValue {
  return use(AccountContext);
}

/** Is this provider switched on in the project? A failure to ask is a result. */
async function providerOn(provider: Provider): Promise<AuthResult> {
  try {
    const on = enabledProviders(await fetchAuthSettings());
    return on.has(provider) ? OK : failed(MESSAGES.providerOff);
  } catch (error) {
    return (error as { status?: number }).status ? failed(MESSAGES.generic) : failed(MESSAGES.offline);
  }
}

/** The Edge Function that keeps and revokes the Sign in with Apple token (supabase/functions/apple-token). */
const APPLE_FUNCTION = 'apple-token';

/**
 * Asks the server to keep the Apple token (after a sign-in) or revoke it (before the account is
 * deleted). Resolves whatever happens, within `ms`: a project without the function, Apple being
 * down or no network must never fail a sign-in or stop a deletion.
 */
async function appleToken(client: SupabaseClient, body: { action: 'keep'; code: string } | { action: 'revoke' }, ms: number): Promise<void> {
  try {
    await client.functions.invoke(APPLE_FUNCTION, { body, timeout: ms });
  } catch {
    // Nothing to say: the server logs what it could not do.
  }
}

/** A random nonce, and its SHA-256 in hex: Apple signs the hash into the token, Supabase is given the original to compare. */
async function makeNonce(): Promise<{ raw: string; hashed: string }> {
  const bytes = Crypto.getRandomBytes(32);
  const raw = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, raw, { encoding: Crypto.CryptoEncoding.HEX });
  return { raw, hashed };
}

export function AccountProvider({ children }: { children: ReactNode }) {
  if (!supabase) return <AccountContext value={UNCONFIGURED}>{children}</AccountContext>;
  return <ConfiguredAccount>{children}</ConfiguredAccount>;
}

function ConfiguredAccount({ children }: { children: ReactNode }) {
  const client = supabase!;
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [appleAvailable, setAppleAvailable] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  // The signed-in user's id, kept current outside render: a late profile answer for someone who signed out is dropped.
  const current = useRef<string | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    AppleAuthentication.isAvailableAsync()
      .then(setAppleAvailable)
      .catch(() => setAppleAvailable(false));
  }, []);

  const loadProfile = useCallback(
    async (id: string) => {
      try {
        const { data, error } = await client.from('profiles').select(PROFILE_COLUMNS).eq('id', id).maybeSingle();
        if (current.current !== id) return;
        if (error) {
          const result = authFailure(error);
          setProfileError(result.status === 'error' ? result.message : MESSAGES.generic);
          return;
        }
        const row = readProfile(data);
        // Their own photo, if any. A project without the photo tables yet answers an error: no photo.
        const photo = row ? await client.from('profile_photos').select('version').eq('user_id', id).maybeSingle() : null;
        if (current.current !== id) return;
        setProfile(row ? { ...row, photo: readPhotoVersion((photo?.data as { version?: unknown } | null)?.version) } : null);
        setProfileError(row ? null : MESSAGES.noProfile);
      } catch (error) {
        if (current.current !== id) return;
        const result = authFailure(error);
        setProfileError(result.status === 'error' ? result.message : MESSAGES.generic);
      }
    },
    [client],
  );

  useEffect(() => {
    // The first event is the saved session (INITIAL_SESSION), so this also reads it at launch.
    const { data } = client.auth.onAuthStateChange((event, next) => {
      // A reset link exchanged (PKCE remembers it was a recovery): ask for a new password.
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      if (event === 'SIGNED_OUT') setRecovering(false);
      const id = next?.user.id ?? null;
      const changed = id !== current.current;
      current.current = id;
      setSession(next);
      setReady(true);
      if (!id) {
        setProfile(null);
        setProfileError(null);
      } else if (changed) {
        // Supabase asks that its client not be awaited inside this callback: load on the next tick.
        setTimeout(() => void loadProfile(id), 0);
      }
    });
    return () => data.subscription.unsubscribe();
  }, [client, loadProfile]);

  // An emailed link (confirmation, password reset) opens the app at auth/callback with a PKCE code.
  // The browser sign-in catches its own redirect; this is for links opened from Mail.
  useEffect(() => {
    const handled = new Set<string>();
    const take = async (url: string | null) => {
      if (!url || !url.includes(REDIRECT_PATH)) return;
      const back = readRedirect(url);
      const problem = redirectFailure(back);
      if (problem) {
        if (problem.status === 'error') setLinkError(problem.message);
        return;
      }
      // A password reset, handed on by our reset page: the token signs them in, and Account asks for the new password.
      if (back.tokenHash) {
        if (handled.has(back.tokenHash)) return;
        handled.add(back.tokenHash);
        const { error } = await client.auth.verifyOtp({ token_hash: back.tokenHash, type: 'recovery' });
        if (error) setLinkError('That link has expired. Ask for a new one.');
        else {
          setLinkError(null);
          setRecovering(true);
        }
        return;
      }
      if (!back.code || handled.has(back.code)) return;
      handled.add(back.code);
      const { error } = await client.auth.exchangeCodeForSession(back.code);
      if (!error) {
        setLinkError(null);
        return;
      }
      // Already exchanged elsewhere (the browser sign-in) and signed in: nothing to say.
      if ((await client.auth.getSession()).data.session) return;
      const result = authFailure(error);
      // A link opened on another device has no code verifier here: the email is confirmed all the same.
      setLinkError(result.status === 'error' ? (/code verifier/i.test(error.message) ? 'Email confirmed. Sign in below.' : result.message) : null);
    };
    void Linking.getInitialURL().then(take).catch(() => {});
    const subscription = Linking.addEventListener('url', ({ url }) => void take(url).catch(() => {}));
    return () => subscription.remove();
  }, [client]);

  const reloadProfile = useCallback(async () => {
    if (current.current) await loadProfile(current.current);
  }, [loadProfile]);

  /** Saves a name Apple gave on the first authorisation, if the profile has none yet. */
  const keepAppleName = useCallback(
    async (id: string, name: string) => {
      if (!name) return;
      // Also in the auth user's metadata, as Supabase's guide does, so it survives a profile rebuild.
      await client.auth.updateUser({ data: { full_name: name } }).catch(() => {});
      await client.from('profiles').update({ display_name: name }).eq('id', id).eq('display_name', '');
    },
    [client],
  );

  const signInWithApple = useCallback(async (): Promise<AuthResult> => {
    try {
      if (Platform.OS !== 'ios' || !(await AppleAuthentication.isAvailableAsync())) return failed(MESSAGES.appleUnavailable);
      const on = await providerOn('apple');
      if (on.status !== 'ok') return on;
      const nonce = await makeNonce();
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
        nonce: nonce.hashed,
      });
      if (!credential.identityToken) return failed(MESSAGES.generic);
      const { data, error } = await client.auth.signInWithIdToken({ provider: 'apple', token: credential.identityToken, nonce: nonce.raw });
      if (error) return authFailure(error);
      // The one-time code becomes a refresh token on the server, so deleting the account can revoke it
      // at Apple. Not awaited: it never delays the sign-in, and "not stored" is not the person's problem.
      if (credential.authorizationCode) void appleToken(client, { action: 'keep', code: credential.authorizationCode }, 20000);
      // Apple gives the name only the very first time: keep it now or never.
      const name = nameFromParts(credential.fullName);
      if (data.user && name) await keepAppleName(data.user.id, name);
      if (data.user) {
        current.current = data.user.id;
        await loadProfile(data.user.id);
      }
      return OK;
    } catch (error) {
      return authFailure(error);
    }
  }, [client, keepAppleName, loadProfile]);

  const signInWithGoogle = useCallback(async (): Promise<AuthResult> => {
    try {
      const on = await providerOn('google');
      if (on.status !== 'ok') return on;
      const redirectTo = redirectFor(Linking.createURL(REDIRECT_PATH));
      const { data, error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } },
      });
      if (error) return authFailure(error);
      if (!data.url) return failed(MESSAGES.generic);
      const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
      if (result.type !== 'success') return CANCELLED;
      const back = readRedirect(result.url);
      const problem = redirectFailure(back);
      if (problem) return problem;
      if (!back.code) return failed(MESSAGES.generic);
      const exchanged = await client.auth.exchangeCodeForSession(back.code);
      if (exchanged.error) return authFailure(exchanged.error);
      if (exchanged.data.user) {
        current.current = exchanged.data.user.id;
        await loadProfile(exchanged.data.user.id);
      }
      return OK;
    } catch (error) {
      return authFailure(error);
    }
  }, [client, loadProfile]);

  const signUpWithEmail = useCallback(
    async (email: string, password: string, name: string): Promise<SignUpResult> => {
      try {
        const { data, error } = await client.auth.signUp({
          email: cleanEmail(email),
          password,
          // full_name is what the profiles trigger reads for the display name.
          options: { data: { full_name: cleanName(name) }, emailRedirectTo: redirectFor(Linking.createURL(REDIRECT_PATH)) },
        });
        if (error) return authFailure(error);
        const outcome = signUpOutcome(data, email);
        if (outcome.status === 'ok' && data.user) {
          current.current = data.user.id;
          await loadProfile(data.user.id);
        }
        return outcome;
      } catch (error) {
        return authFailure(error);
      }
    },
    [client, loadProfile],
  );

  const signInWithEmail = useCallback(
    async (email: string, password: string): Promise<AuthResult> => {
      try {
        const { data, error } = await client.auth.signInWithPassword({ email: cleanEmail(email), password });
        if (error) return authFailure(error);
        if (data.user) {
          current.current = data.user.id;
          await loadProfile(data.user.id);
        }
        return OK;
      } catch (error) {
        return authFailure(error);
      }
    },
    [client, loadProfile],
  );

  const verifyEmailCode = useCallback(
    async (email: string, code: string): Promise<AuthResult> => {
      try {
        const { data, error } = await client.auth.verifyOtp({ email: cleanEmail(email), token: cleanCode(code), type: 'signup' });
        if (error) return codeFailure(error);
        if (!data.session || !data.user) return failed(MESSAGES.badCode);
        current.current = data.user.id;
        await loadProfile(data.user.id);
        return OK;
      } catch (error) {
        return codeFailure(error);
      }
    },
    [client, loadProfile],
  );

  const resendEmailCode = useCallback(
    async (email: string): Promise<AuthResult> => {
      try {
        const { error } = await client.auth.resend({ type: 'signup', email: cleanEmail(email), options: { emailRedirectTo: redirectFor(Linking.createURL(REDIRECT_PATH)) } });
        return error ? codeFailure(error) : OK;
      } catch (error) {
        return codeFailure(error);
      }
    },
    [client],
  );

  // The address whose reset code was accepted, while its new password is still to be saved: a code works
  // once, so a second try (the password was refused, say) must not check it again.
  const codeAccepted = useRef<string | null>(null);
  const resetWithCode = useCallback(
    async (email: string, code: string, password: string): Promise<AuthResult> => {
      const address = cleanEmail(email);
      try {
        if (codeAccepted.current !== address) {
          const { data, error } = await client.auth.verifyOtp({ email: address, token: cleanCode(code), type: 'recovery' });
          if (error) return codeFailure(error);
          if (!data.session || !data.user) return failed(MESSAGES.badCode);
          codeAccepted.current = address;
          current.current = data.user.id;
        }
        const { error } = await client.auth.updateUser({ password });
        if (error) return codeFailure(error);
        codeAccepted.current = null;
        // Signed in by a recovery, with the password now saved: nothing more to ask.
        setRecovering(false);
        if (current.current) await loadProfile(current.current);
        return OK;
      } catch (error) {
        return codeFailure(error);
      }
    },
    [client, loadProfile],
  );

  const resetPassword = useCallback(
    async (email: string): Promise<AuthResult> => {
      try {
        const { error } = await client.auth.resetPasswordForEmail(cleanEmail(email), { redirectTo: redirectFor(Linking.createURL(REDIRECT_PATH)) });
        return error ? authFailure(error) : OK;
      } catch (error) {
        return authFailure(error);
      }
    },
    [client],
  );

  const setPassword = useCallback(
    async (password: string): Promise<AuthResult> => {
      try {
        const { error } = await client.auth.updateUser({ password });
        if (error) return authFailure(error);
        setRecovering(false);
        return OK;
      } catch (error) {
        return authFailure(error);
      }
    },
    [client],
  );

  const signOut = useCallback(async (): Promise<AuthResult> => {
    try {
      // While still signed in: this phone stops getting the account's pushes.
      await releasePushDevice();
      // This device only: a sign-out elsewhere is not the reciter's intent here.
      const { error } = await client.auth.signOut({ scope: 'local' });
      return error ? authFailure(error) : OK;
    } catch (error) {
      return authFailure(error);
    }
  }, [client]);

  const checkHandle = useCallback(
    async (input: string): Promise<HandleCheck> => {
      const handle = normalizeHandle(input);
      const problem = handleProblem(handle);
      if (problem) return { status: 'bad', message: HANDLE_PROBLEM_TEXT[problem] };
      if (profile && handle === profile.handle) return { status: 'mine' };
      try {
        const { data, error } = await client.rpc('handle_available', { candidate: handle });
        if (error) {
          const result = authFailure(error);
          return { status: 'bad', message: result.status === 'error' ? result.message : MESSAGES.generic };
        }
        return data === true ? { status: 'ok' } : { status: 'bad', message: HANDLE_PROBLEM_TEXT.taken };
      } catch (error) {
        const result = authFailure(error);
        return { status: 'bad', message: result.status === 'error' ? result.message : MESSAGES.generic };
      }
    },
    [client, profile],
  );

  const updateProfile = useCallback(
    async (edit: ProfileEdit): Promise<AuthResult> => {
      const id = current.current;
      if (!id) return failed(MESSAGES.signedOut);
      const patch: Record<string, string | number> = {};
      if (edit.displayName !== undefined) patch.display_name = cleanName(edit.displayName);
      if (edit.handle !== undefined) {
        const handle = normalizeHandle(edit.handle);
        const problem = handleProblem(handle);
        if (problem) return failed(HANDLE_PROBLEM_TEXT[problem]);
        patch.handle = handle;
      }
      if (edit.avatar !== undefined) patch.avatar = clampAvatar(edit.avatar);
      if (!Object.keys(patch).length) return OK;
      try {
        const { data, error } = await client.from('profiles').update(patch).eq('id', id).select(PROFILE_COLUMNS).single();
        if (error) return authFailure(error);
        const row = readProfile(data);
        // The row carries no photo: keep the one shown.
        if (row && current.current === id) setProfile((shown) => ({ ...row, photo: shown?.photo ?? null }));
        return OK;
      } catch (error) {
        return authFailure(error);
      }
    },
    [client],
  );

  const setPhoto = useCallback(
    async (uri: string): Promise<AuthResult> => {
      const id = current.current;
      const path = id ? photoPath(id) : null;
      if (!id || !path) return failed(MESSAGES.signedOut);
      try {
        const bytes = await new File(uri).bytes();
        if (bytes.byteLength === 0) return failed(MESSAGES.photo);
        if (bytes.byteLength > PHOTO_MAX_BYTES) return failed(MESSAGES.photoTooBig);
        // One object per person: a new photo replaces the old one at the same path.
        const upload = await client.storage.from(PHOTO_BUCKET).upload(path, bytes, { upsert: true, contentType: PHOTO_TYPE, cacheControl: '3600' });
        if (upload.error) return photoFailure(upload.error);
        const { data, error } = await client.rpc('set_profile_photo');
        if (error) return photoFailure(error);
        const version = readPhotoVersion(data);
        if (!version) return failed(MESSAGES.photo);
        if (current.current === id) setProfile((shown) => (shown ? { ...shown, photo: version } : shown));
        return OK;
      } catch (error) {
        return photoFailure(error);
      }
    },
    [client],
  );

  const removePhoto = useCallback(async (): Promise<AuthResult> => {
    const id = current.current;
    const path = id ? photoPath(id) : null;
    if (!id || !path) return failed(MESSAGES.signedOut);
    try {
      // The file first, through Storage (which deletes the bytes); then the row, which is what hides it.
      await client.storage.from(PHOTO_BUCKET).remove([path]).catch(() => {});
      const { error } = await client.rpc('remove_profile_photo');
      if (error) return photoFailure(error);
      if (current.current === id) setProfile((shown) => (shown ? { ...shown, photo: null } : shown));
      return OK;
    } catch (error) {
      return photoFailure(error);
    }
  }, [client]);

  const deleteAccount = useCallback(async (): Promise<AuthResult> => {
    try {
      // The photo's file goes through Storage first, so its bytes are deleted too; the server takes its row either way.
      const path = current.current ? photoPath(current.current) : null;
      if (path) await client.storage.from(PHOTO_BUCKET).remove([path]).catch(() => {});
      // Sign in with Apple: take back what they authorised (Apple asks for this when an account is
      // deleted). A no-op for other accounts, and the deletion goes ahead whatever Apple answers.
      await appleToken(client, { action: 'revoke' }, 12000);
      const { error } = await client.rpc('delete_my_account');
      if (error) return authFailure(error);
      // The user is gone on the server; drop the session here. The server may answer 403 now, which is fine.
      await client.auth.signOut({ scope: 'local' }).catch(() => {});
      setSession(null);
      setProfile(null);
      return OK;
    } catch (error) {
      return authFailure(error);
    }
  }, [client]);

  const value = useMemo<AccountValue>(
    () => ({
      configured: true,
      ready,
      session,
      user: session?.user ?? null,
      profile,
      profileError,
      appleAvailable,
      signInWithApple,
      signInWithGoogle,
      signUpWithEmail,
      signInWithEmail,
      verifyEmailCode,
      resendEmailCode,
      resetWithCode,
      resetPassword,
      setPassword,
      recovering,
      linkError,
      signOut,
      updateProfile,
      checkHandle,
      setPhoto,
      removePhoto,
      deleteAccount,
      reloadProfile,
    }),
    [
      ready,
      session,
      profile,
      profileError,
      appleAvailable,
      signInWithApple,
      signInWithGoogle,
      signUpWithEmail,
      signInWithEmail,
      verifyEmailCode,
      resendEmailCode,
      resetWithCode,
      resetPassword,
      setPassword,
      recovering,
      linkError,
      signOut,
      updateProfile,
      checkHandle,
      setPhoto,
      removePhoto,
      deleteAccount,
      reloadProfile,
    ],
  );
  return <AccountContext value={value}>{children}</AccountContext>;
}
