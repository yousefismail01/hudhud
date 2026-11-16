import * as WebBrowser from 'expo-web-browser';
import { SymbolView } from 'expo-symbols';
import { type RefObject, useRef, useState } from 'react';
import { type HostInstance, Pressable, type ScrollViewInstance, StyleSheet, TextInput, type TextInputInstance, type TextInputProps, View } from 'react-native';

import { Rise } from '@/components/motion';
import { PRIVACY_URL, TERMS_URL } from '@/constants/links';
import { type EmailMode, emailLooksRight, formProblem, NAME_MAX, PASSWORD_MIN } from '@/lib/account';
import { useAccount } from '@/state/account';
import { Button, feel } from '@/ui/core';
import { SignInButtons } from '@/ui/sign-in';
import { color, hue, outline, radius, space } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

type Props = {
  /** The heading in each mode (reference #21, #130). */
  titles: Record<EmailMode, string>;
  /** Signed in, by any of the ways offered. */
  onDone?: () => void;
  /**
   * Shown when a sign-up waits for its email to be confirmed: onboarding passes
   * Continue, so the plan is not held up. Without it the panel offers Sign in.
   */
  pendingAction?: { label: string; onPress: () => void };
  /** The scroll view the panel sits in, so a focused field can be brought above the keyboard. */
  scroll?: RefObject<ScrollViewInstance | null>;
  initialMode?: EmailMode;
  /** The account to act on; the Account screen's development preview passes a fake that sends nothing. */
  account?: Account;
};

type Account = ReturnType<typeof useAccount>;

/**
 * Sign up or sign in, as the reference lays it out (#21–#23, #130–#131): the
 * heading, Google and Apple, an "or" between hairlines, then email. Signing up,
 * the form grows once an email is typed (password, then name) and Sign up
 * stays pale until it can be sent. Below: the terms line and the switch to the
 * other mode, on the same screen.
 */
export function AuthPanel({ titles, onDone, pendingAction, scroll, initialMode = 'signUp', account: given }: Props) {
  const real = useAccount();
  const account = given ?? real;
  const [mode, setMode] = useState<EmailMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const nameRef = useRef<TextInputInstance>(null);

  const signingUp = mode === 'signUp';
  // Signing up, the rest of the form appears once an email is started; signing in shows both fields (#130).
  const open = !signingUp || email.trim().length > 0;
  const ready = formProblem(mode, { email, password, name }) === null;

  const bringIntoView = (field: HostInstance | null) => {
    const view = scroll?.current;
    if (!field || !view) return;
    // After the keyboard has risen and the scroll view has taken its inset.
    setTimeout(() => {
      const inner = view.getInnerViewRef?.();
      if (!inner) return;
      field.measureLayout(inner, (_x, y) => view.scrollTo({ y: Math.max(0, y - space.xxxl * 2), animated: true }), () => {});
    }, 280);
  };

  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    setNote(null);
    if (signingUp) {
      const result = await account.signUpWithEmail(email, password, name);
      setBusy(false);
      if (result.status === 'confirm') {
        feel.success();
        setPending(result.email);
      } else if (result.status === 'ok') {
        feel.success();
        onDone?.();
      } else if (result.status === 'error') {
        feel.error();
        setError(result.message);
      }
      return;
    }
    const result = await account.signInWithEmail(email, password);
    setBusy(false);
    if (result.status === 'ok') {
      feel.success();
      onDone?.();
    } else if (result.status === 'error') {
      feel.error();
      setError(result.message);
    }
  };

  const forgot = async () => {
    setError(null);
    setNote(null);
    if (!emailLooksRight(email)) {
      setError('Type your email first.');
      return;
    }
    setBusy(true);
    const result = await account.resetPassword(email);
    setBusy(false);
    if (result.status === 'error') setError(result.message);
    else setNote('Reset link sent. Check your inbox.');
  };

  const switchMode = () => {
    setMode(signingUp ? 'signIn' : 'signUp');
    setError(null);
    setNote(null);
  };

  if (pending) {
    return (
      <View style={styles.panel}>
        <SymbolView accessible={false} name="envelope.badge" size={56} tintColor={hue.emerald.solid} style={styles.mail} />
        <Txt variant="display" center accessibilityRole="header">
          Check your email
        </Txt>
        <Txt variant="body" tone="muted" center accessibilityLiveRegion="polite">
          Open the link we sent to {pending}, then sign in.
        </Txt>
        {pendingAction ? (
          <Button label={pendingAction.label} onPress={pendingAction.onPress} />
        ) : (
          <Button
            label="Sign in"
            onPress={() => {
              setPending(null);
              setPassword('');
              setMode('signIn');
            }}
          />
        )}
      </View>
    );
  }

  return (
    <View style={styles.panel}>
      <Txt variant="display" center accessibilityRole="header" lineBreakStrategyIOS="push-out" style={styles.title}>
        {titles[mode]}
      </Txt>
      <SignInButtons onDone={onDone} account={account} />
      <Or />
      <Field
        value={email}
        onChangeText={(text) => {
          setEmail(text);
          setError(null);
        }}
        placeholder="Email"
        accessibilityLabel="Email"
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        // "username" ties the address to the password for iOS to save and fill.
        textContentType="username"
        autoComplete="email"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordRef.current?.focus()}
        onFocusField={bringIntoView}
      />
      {open ? (
        <Rise distance={8}>
          <Field
            ref={passwordRef}
            value={password}
            onChangeText={(text) => {
              setPassword(text);
              setError(null);
            }}
            placeholder={signingUp ? `Password, ${PASSWORD_MIN}+ characters` : 'Password'}
            accessibilityLabel="Password"
            secret
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            textContentType={signingUp ? 'newPassword' : 'password'}
            autoComplete={signingUp ? 'new-password' : 'current-password'}
            passwordRules={signingUp ? `minlength: ${PASSWORD_MIN};` : undefined}
            returnKeyType={signingUp ? 'next' : 'go'}
            submitBehavior={signingUp ? 'submit' : 'blurAndSubmit'}
            onSubmitEditing={() => (signingUp ? nameRef.current?.focus() : void submit())}
            onFocusField={bringIntoView}
          />
        </Rise>
      ) : null}
      {open && signingUp ? (
        <Rise distance={8} delay={60}>
          <Field
            ref={nameRef}
            value={name}
            onChangeText={setName}
            placeholder="Name"
            accessibilityLabel="Name"
            accessibilityHint="Shown to friends"
            maxLength={NAME_MAX}
            autoCapitalize="words"
            autoCorrect={false}
            textContentType="name"
            autoComplete="name"
            returnKeyType="go"
            submitBehavior="blurAndSubmit"
            onSubmitEditing={() => void submit()}
            onFocusField={bringIntoView}
          />
        </Rise>
      ) : null}
      {error ? (
        <Txt variant="caption" tone="coral" center accessibilityRole="alert" accessibilityLiveRegion="polite">
          {error}
        </Txt>
      ) : note ? (
        <Txt variant="caption" tone="emerald" center accessibilityLiveRegion="polite">
          {note}
        </Txt>
      ) : account.linkError ? (
        <Txt variant="caption" center accessibilityLiveRegion="polite">
          {account.linkError}
        </Txt>
      ) : null}
      <Button label={signingUp ? 'Sign up' : 'Sign in'} disabled={!ready} busy={busy} onPress={() => void submit()} />
      {signingUp ? (
        <Txt variant="caption" center style={styles.legal}>
          By signing up you agree to the{' '}
          <Txt variant="caption" accessibilityRole="link" style={styles.link} onPress={() => void WebBrowser.openBrowserAsync(TERMS_URL).catch(() => {})}>
            Terms
          </Txt>{' '}
          and{' '}
          <Txt variant="caption" accessibilityRole="link" style={styles.link} onPress={() => void WebBrowser.openBrowserAsync(PRIVACY_URL).catch(() => {})}>
            Privacy Policy
          </Txt>
          .
        </Txt>
      ) : (
        <Button kind="text" label="Forgot password?" disabled={busy} onPress={() => void forgot()} />
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={signingUp ? 'Have an account? Sign in' : 'New here? Sign up'}
        hitSlop={8}
        onPress={() => {
          feel.select();
          switchMode();
        }}
        style={({ pressed }) => [styles.switch, pressed && styles.pressed]}>
        <Txt variant="body" center>
          {signingUp ? 'Have an account? ' : 'New here? '}
          <Txt variant="label" style={styles.link}>
            {signingUp ? 'Sign in' : 'Sign up'}
          </Txt>
        </Txt>
      </Pressable>
    </View>
  );
}

/** "or" between two hairlines (reference #21). */
function Or() {
  return (
    <View style={styles.or} accessible={false} importantForAccessibility="no-hide-descendants">
      <View style={styles.hairline} />
      <Txt variant="micro" tone="muted">
        or
      </Txt>
      <View style={styles.hairline} />
    </View>
  );
}

type FieldProps = TextInputProps & {
  ref?: RefObject<TextInputInstance | null>;
  /** A password: hidden, with a control to show it. */
  secret?: boolean;
  onFocusField?: (field: HostInstance | null) => void;
};

/** An outlined field; focused, its outline turns thick and dark (reference #21). */
function Field({ ref, secret, onFocusField, onFocus, onBlur, style, ...rest }: FieldProps) {
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(false);
  const box = useRef<HostInstance>(null);
  return (
    <View ref={box} style={[styles.field, focused && styles.fieldFocused]}>
      <TextInput
        ref={ref}
        {...rest}
        secureTextEntry={secret && !shown}
        placeholderTextColor={color.muted}
        selectionColor={color.text}
        onFocus={(event) => {
          setFocused(true);
          onFocusField?.(box.current);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        style={[styles.input, style]}
      />
      {secret ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={shown ? 'Hide password' : 'Show password'}
          hitSlop={8}
          onPress={() => {
            feel.select();
            setShown((on) => !on);
          }}
          style={({ pressed }) => [styles.eye, pressed && styles.pressed]}>
          <SymbolView accessible={false} name={shown ? 'eye.slash' : 'eye'} size={20} tintColor={color.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: space.m, alignSelf: 'stretch' },
  title: { marginBottom: space.s },
  mail: { alignSelf: 'center', width: 56, height: 56 },
  or: { flexDirection: 'row', alignItems: 'center', gap: space.m, marginVertical: space.xs },
  hairline: { flex: 1, height: 1, backgroundColor: color.hairline },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 54,
    borderRadius: 12,
    borderWidth: outline,
    borderColor: color.hairline,
    backgroundColor: color.raised,
    paddingHorizontal: space.l - outline,
  },
  fieldFocused: { borderColor: color.text },
  input: { flex: 1, fontSize: 17, color: color.text, paddingVertical: space.m, fontFamily: face.regular },
  eye: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginRight: -space.s },
  legal: { paddingHorizontal: space.l },
  link: { textDecorationLine: 'underline', color: color.text },
  switch: { minHeight: 44, justifyContent: 'center', marginTop: space.s, borderRadius: radius.tile },
  pressed: { opacity: 0.5 },
});
