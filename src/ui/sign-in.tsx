import { SymbolView } from 'expo-symbols';
import { type ReactNode, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useAccount } from '@/state/account';
import { feel, Lipped } from '@/ui/core';
import { color, outline, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** Continue with Apple and with Google, with the error line under them. Used by the Account screen and onboarding. */
export function SignInButtons() {
  const account = useAccount();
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
    }
  };

  return (
    <View style={styles.buttons}>
      <LogoButton label="Continue with Google" busy={busy === 'google'} disabled={busy !== null} onPress={() => void run('google')}>
        <Svg width={26} height={26} viewBox="0 0 48 48" accessible={false}>
          <Path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
          <Path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
          <Path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
          <Path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
        </Svg>
      </LogoButton>
      {account.appleAvailable ? (
        <LogoButton label="Continue with Apple" busy={busy === 'apple'} disabled={busy !== null} onPress={() => void run('apple')}>
          <SymbolView accessible={false} name="apple.logo" size={28} tintColor={color.text} />
        </LogoButton>
      ) : null}
      {error ? (
        <Txt variant="caption" tone="coral" center accessibilityLiveRegion="polite" accessibilityRole="alert">
          {error}
        </Txt>
      ) : null}
    </View>
  );
}

/** A sign-in choice as the reference draws it: a wide outlined pill with the provider's mark alone. */
function LogoButton({ label, onPress, busy, disabled, children }: { label: string; onPress: () => void; busy: boolean; disabled: boolean; children: ReactNode }) {
  return (
    <Lipped
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={() => {
        feel.press();
        onPress();
      }}
      face={color.raised}
      edge={color.hairline}
      depth={3}
      style={disabled && !busy && styles.dim}
      faceStyle={styles.pill}>
      {busy ? <ActivityIndicator color={color.text} /> : children}
    </Lipped>
  );
}

const styles = StyleSheet.create({
  buttons: { gap: space.m, alignSelf: 'stretch' },
  dim: { opacity: 0.5 },
  pill: { minHeight: 58, alignItems: 'center', justifyContent: 'center', borderWidth: outline, borderColor: color.hairline, borderRadius: radius.full },
});
