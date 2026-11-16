import { Redirect } from 'expo-router';

/**
 * Where a browser sign-in returns (hifzapp://auth/callback). The sign-in
 * itself reads the code from the auth session's result in
 * `src/state/account.tsx`; if the system opens the app on this link instead
 * (Android can), there is nothing to show, so it goes to the account screen.
 */
export default function AuthCallback() {
  return <Redirect href="/account" />;
}
