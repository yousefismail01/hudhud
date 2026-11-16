import * as WebBrowser from 'expo-web-browser';
import { SymbolView } from 'expo-symbols';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { type HostInstance, Pressable, type ScrollViewInstance, StyleSheet, TextInput, type TextInputInstance, type TextInputProps, View } from 'react-native';

import { Rise } from '@/components/motion';
import { PRIVACY_URL, TERMS_URL } from '@/constants/links';
import {
  cleanCode,
  CODE_MAX,
  codeLooksRight,
  type EmailMode,
  emailLooksRight,
  formProblem,
  MESSAGES,
  NAME_MAX,
  PASSWORD_MIN,
  resendLabel,
  resendWait,
} from '@/lib/account';
import { useAccount } from '@/state/account';
import { Button, feel } from '@/ui/core';
import { SignInButtons } from '@/ui/sign-in';
import { color, outline, radius, space } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

type Props = {
  /** The heading in each mode (reference #21, #130). */
  titles: Record<EmailMode, string>;
  /** Signed in, by any of the ways offered. */
  onDone?: () => void;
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
 * other mode, on the same screen. A sign-up that must confirm its email, and a
 * forgotten password, go on to `CodeStep` in the same place: the email carries
 * a code to type here, never a link.
 */
export function AuthPanel({ titles, onDone, scroll, initialMode = 'signUp', account: given }: Props) {
  const real = useAccount();
  const account = given ?? real;
  const [mode, setMode] = useState<EmailMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // Waiting for the code an email carries: to confirm a new account, or to reset a password.
  const [code, setCode] = useState<{ kind: 'confirm' | 'reset'; email: string } | null>(null);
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
        setCode({ kind: 'confirm', email: result.email });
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
    if (result.status === 'error' && result.message === MESSAGES.notConfirmed) {
      // Signed up earlier and never confirmed: send the code again and ask for it here.
      await account.resendEmailCode(email);
      setBusy(false);
      setCode({ kind: 'confirm', email: email.trim() });
      return;
    }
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
    // The owner's choice: a reset is a link, not a code. The link is on our own domain (hudhudhifz.com/reset,
    // `site/reset.html`), where the new password is chosen in the browser; then they sign in here.
    else setNote('Reset link sent. Check your email.');
  };

  const switchMode = () => {
    setMode(signingUp ? 'signIn' : 'signUp');
    setError(null);
    setNote(null);
  };

  if (code) {
    return (
      <CodeStep
        key={`${code.kind}:${code.email}`}
        kind={code.kind}
        email={code.email}
        account={account}
        onFocusField={bringIntoView}
        onDone={() => {
          setCode(null);
          setPassword('');
          onDone?.();
        }}
        onBack={() => {
          setCode(null);
          setError(null);
          setNote(null);
        }}
      />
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

type CodeStepProps = {
  /** confirm: a new account's address. reset: a forgotten password, with the new one asked for here. */
  kind: 'confirm' | 'reset';
  email: string;
  account: Account;
  onDone: () => void;
  /** Back to the form, to change the address. */
  onBack: () => void;
  onFocusField?: (field: HostInstance | null) => void;
};

/**
 * "Enter the code": the digits from the email (iOS offers them above the
 * keyboard), Verify, Send again once a minute has passed, and a way back to
 * change the address. Resetting a password asks for the new one here too.
 */
function CodeStep({ kind, email, account, onDone, onBack, onFocusField }: CodeStepProps) {
  const [digits, setDigits] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<'verify' | 'send' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // When the last code was sent (the one that brought us here, at first), and a clock for the countdown.
  const [sentAt, setSentAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const wait = resendWait(sentAt, now);
  const waiting = wait > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [waiting]);

  const reset = kind === 'reset';
  const ready = codeLooksRight(digits) && (!reset || password.length >= PASSWORD_MIN);

  const verify = async () => {
    if (!ready || busy) return;
    setBusy('verify');
    setError(null);
    setNote(null);
    const result = reset ? await account.resetWithCode(email, digits, password) : await account.verifyEmailCode(email, digits);
    setBusy(null);
    if (result.status === 'ok') {
      feel.success();
      onDone();
    } else {
      feel.error();
      setError(result.status === 'error' ? result.message : MESSAGES.generic);
    }
  };

  const again = async () => {
    if (busy || waiting) return;
    setBusy('send');
    setError(null);
    setNote(null);
    const result = reset ? await account.resetPassword(email) : await account.resendEmailCode(email);
    setBusy(null);
    if (result.status === 'error') {
      setError(result.message);
      return;
    }
    setSentAt(Date.now());
    setNow(Date.now());
    setDigits('');
    setNote('Sent. Use the newest code.');
  };

  return (
    <View style={styles.panel}>
      <Txt variant="display" center accessibilityRole="header" style={styles.title}>
        Enter the code
      </Txt>
      <Txt variant="body" tone="muted" center>
        We emailed it to {email}.
      </Txt>
      <Field
        value={digits}
        onChangeText={(text) => {
          setDigits(cleanCode(text));
          setError(null);
        }}
        placeholder="Code"
        accessibilityLabel="Code"
        accessibilityHint="The digits from the email"
        keyboardType="number-pad"
        inputMode="numeric"
        // iOS offers a code from a new email above the keyboard.
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        // Room for a pasted "123 456": only the digits are kept.
        maxLength={CODE_MAX + 6}
        autoCorrect={false}
        autoFocus
        onFocusField={onFocusField}
        style={styles.code}
      />
      {/* The new password is asked for once the code is in: with both on screen from the start, iOS takes the pair for a sign-up form and offers a strong password over the code. */}
      {reset && codeLooksRight(digits) ? (
        <Field
          value={password}
          onChangeText={(text) => {
            setPassword(text);
            setError(null);
          }}
          placeholder={`New password, ${PASSWORD_MIN}+ characters`}
          accessibilityLabel="New password"
          secret
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          textContentType="newPassword"
          autoComplete="new-password"
          passwordRules={`minlength: ${PASSWORD_MIN};`}
          returnKeyType="go"
          submitBehavior="blurAndSubmit"
          onSubmitEditing={() => void verify()}
          onFocusField={onFocusField}
        />
      ) : null}
      {error ? (
        <Txt variant="caption" tone="coral" center accessibilityRole="alert" accessibilityLiveRegion="polite">
          {error}
        </Txt>
      ) : note ? (
        <Txt variant="caption" tone="emerald" center accessibilityLiveRegion="polite">
          {note}
        </Txt>
      ) : null}
      <Button label={reset ? 'Save password' : 'Verify'} disabled={!ready || busy === 'send'} busy={busy === 'verify'} onPress={() => void verify()} />
      <Button kind="text" label={resendLabel(wait)} disabled={waiting || busy === 'verify'} busy={busy === 'send'} onPress={() => void again()} />
      <Button kind="text" label="Change email" disabled={!!busy} onPress={onBack} />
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
  // No letter spacing: iOS keeps a field's spacing on the next field shown in its place, so the email came out spaced too.
  code: { fontSize: 26, textAlign: 'center', fontFamily: face.bold, fontVariant: ['tabular-nums'] },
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
