import { type AccountProfile, type AuthResult, MESSAGES, normalizeHandle, OK } from '@/lib/account';
import type { useAccount } from '@/state/account';

type Account = ReturnType<typeof useAccount>;

/**
 * Development only (`/account?preview=off|out|in`): the screen in each state,
 * with actions that answer after a moment and change nothing.
 */
export function previewOf(which: string, real: Account): Account {
  const wait = (result: AuthResult) => new Promise<AuthResult>((resolve) => setTimeout(() => resolve(result), 700));
  const profile: AccountProfile = { id: 'preview', displayName: 'Maryam', handle: 'maryam_hifz', avatar: 7, photo: null, createdAt: '' };
  const base: Account = {
    ...real,
    configured: which !== 'off',
    ready: true,
    session: null,
    user: null,
    profile: null,
    profileError: null,
    recovering: false,
    appleAvailable: real.appleAvailable || which === 'out',
    signInWithApple: () => wait({ status: 'cancelled' }),
    signInWithGoogle: () => wait({ status: 'error', message: MESSAGES.providerOff }),
    // Sends nothing: a sign-up waits for its (unsent) email, a sign-in is refused, a reset "goes".
    signUpWithEmail: (email) => wait(OK).then(() => ({ status: 'confirm' as const, email })),
    signInWithEmail: () => wait({ status: 'error', message: MESSAGES.wrongPassword }),
    resetPassword: () => wait(OK),
    // No email exists: any code of the right shape is accepted, except 000000, which is refused to show the error.
    verifyEmailCode: (_email, code) => wait(code === '000000' ? { status: 'error', message: MESSAGES.badCode } : OK),
    resendEmailCode: () => wait(OK),
    resetWithCode: (_email, code) => wait(code === '000000' ? { status: 'error', message: MESSAGES.badCode } : OK),
    setPassword: () => wait(OK),
    signOut: () => wait(OK),
    updateProfile: () => wait(OK),
    // The picker and the crop are real; nothing is uploaded.
    setPhoto: () => wait(OK),
    removePhoto: () => wait(OK),
    checkHandle: async (input) => (normalizeHandle(input) === 'taken' ? { status: 'bad', message: 'That one is taken.' } : { status: 'ok' }),
    deleteAccount: () => wait(OK),
    reloadProfile: async () => {},
  };
  if (which !== 'in') return base;
  // Signed in by email, so the Email and Password rows show.
  return { ...base, user: { id: 'preview', email: 'maryam@example.com', app_metadata: { provider: 'email' } } as unknown as Account['user'], profile };
}
