import * as AppleAuthentication from 'expo-apple-authentication';
import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useAccount } from '@/state/account';
import { feel } from '@/ui/core';
import { radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * The providers' own colours, as their guidelines fix them: never app tokens.
 * Google's light button: white fill, a 1 pt #747775 stroke, #1F1F1F words.
 * (developers.google.com/identity/branding-guidelines)
 */
const GOOGLE = { fill: '#FFFFFF', stroke: '#747775', text: '#1F1F1F' } as const;
/** Apple's white-outline button (black outline and words on white), for the cover drawn while it waits. */
const APPLE_BUSY = { fill: '#FFFFFF', stroke: '#000000', text: '#000000' } as const;
/**
 * One height for both, so they read as a pair. Apple sets its own title at 43%
 * of the button's height; Google's words are matched to it.
 */
const HEIGHT = 50;

/**
 * Continue with Google and with Apple, stacked, with the error line under them.
 * Used by the Account screen and onboarding (inside `AuthPanel`).
 *
 * Why words and not the reference's logo-only pills: Apple allows a logo-only
 * button only square (1:1) and only with its own downloaded artwork, never the
 * mark alone in a wide pill (HIG, Sign in with Apple). So Apple's button is the
 * system one (white, outlined, a capsule), and Google's is drawn to match with
 * its standard full-colour G on white, as Google's guidelines allow.
 */
export function SignInButtons({ onDone, account: given }: { onDone?: () => void; account?: ReturnType<typeof useAccount> } = {}) {
  const real = useAccount();
  const account = given ?? real;
  const [busy, setBusy] = useState<null | 'apple' | 'google'>(null);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);

  const run = async (which: 'apple' | 'google') => {
    if (running.current) return;
    running.current = true;
    setBusy(which);
    setError(null);
    const result = await (which === 'apple' ? account.signInWithApple() : account.signInWithGoogle());
    running.current = false;
    setBusy(null);
    if (result.status === 'error') {
      feel.error();
      setError(result.message);
    } else if (result.status === 'ok') {
      feel.success();
      onDone?.();
    }
  };

  return (
    <View style={styles.buttons}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Continue with Google"
        accessibilityState={{ disabled: busy !== null, busy: busy === 'google' }}
        disabled={busy !== null}
        onPress={() => {
          feel.press();
          void run('google');
        }}
        style={({ pressed }) => [styles.google, (pressed || (busy !== null && busy !== 'google')) && styles.dim]}>
        {busy === 'google' ? (
          <ActivityIndicator color={GOOGLE.text} />
        ) : (
          <View style={styles.row}>
            <Svg width={20} height={20} viewBox="0 0 48 48" accessible={false}>
              <Path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
              <Path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
              <Path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
              <Path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
            </Svg>
            <Txt variant="label" allowFontScaling={false} style={styles.googleLabel}>
              Continue with Google
            </Txt>
          </View>
        )}
      </Pressable>
      {account.appleAvailable ? (
        <View style={[busy !== null && busy !== 'apple' && styles.dim]} pointerEvents={busy !== null ? 'none' : 'auto'}>
          {busy === 'apple' ? (
            // Shown at once, so the tap is seen while Apple's sheet is on its way.
            <View style={styles.appleBusy} accessibilityLabel="Signing in with Apple" accessible>
              <ActivityIndicator color={APPLE_BUSY.text} />
            </View>
          ) : null}
          <AppleAuthentication.AppleAuthenticationButton
            buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
            buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE_OUTLINE}
            cornerRadius={HEIGHT / 2}
            style={styles.apple}
            onPress={() => {
              feel.press();
              void run('apple');
            }}
          />
        </View>
      ) : null}
      {error ? (
        <Txt variant="caption" tone="coral" center accessibilityLiveRegion="polite" accessibilityRole="alert">
          {error}
        </Txt>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  buttons: { gap: space.m, alignSelf: 'stretch' },
  dim: { opacity: 0.5 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  google: {
    height: HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: GOOGLE.stroke,
    backgroundColor: GOOGLE.fill,
  },
  // Apple's title is 43% of the button's height; Google's words match it.
  // Apple's button draws its title in the system font at 43% of its height and does not follow the text-size
  // setting; Google's words use the same face, weight and size, and do not scale either, so the pair match.
  googleLabel: { color: GOOGLE.text, fontFamily: 'System', fontWeight: '500', fontSize: Math.round(HEIGHT * 0.43), lineHeight: Math.round(HEIGHT * 0.54), letterSpacing: 0 },
  apple: { height: HEIGHT, width: '100%' },
  // Over Apple's own button while it waits: its white-outline look, so nothing jumps.
  appleBusy: { position: 'absolute', zIndex: 1, left: 0, right: 0, top: 0, height: HEIGHT, alignItems: 'center', justifyContent: 'center', borderRadius: HEIGHT / 2, borderWidth: 1, borderColor: APPLE_BUSY.stroke, backgroundColor: APPLE_BUSY.fill },
});
