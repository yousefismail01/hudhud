import * as AppleAuthentication from 'expo-apple-authentication';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import {
  type AccountProfile,
  AVATAR_COUNT,
  type AuthResult,
  cleanName,
  HANDLE_MAX,
  initialOf,
  MESSAGES,
  NAME_MAX,
  normalizeHandle,
  OK,
} from '@/lib/account';
import { type HandleCheck, useAccount } from '@/state/account';
import { Bird, BirdStage } from '@/ui/bird';
import { Button, Card, feel, Lipped, NavBar } from '@/ui/core';
import { Choice, Sheet } from '@/ui/sheet';
import { color, hue, type HueName, margin, outline, radius, space } from '@/ui/tokens';
import { Txt, useType } from '@/ui/type';

/** The avatar choices: a colour each, in the app's own hues. */
const AVATAR_TONES: HueName[] = ['emerald', 'gold', 'blue', 'coral', 'sand'];
const toneOf = (avatar: number): HueName => AVATAR_TONES[avatar % AVATAR_COUNT] ?? 'emerald';
const BUTTON_HEIGHT = 50;

type Account = ReturnType<typeof useAccount>;

/**
 * Account: sign in with Apple or Google, then a name and a handle people can
 * find you by. Nothing about the plan or progress depends on it, and nothing
 * of the reciter's progress is sent anywhere.
 */
export default function AccountScreen() {
  const real = useAccount();
  const params = useLocalSearchParams<{ preview?: string }>();
  // A development-only look at each state without keys or a sign-in: never in a release build.
  const account = __DEV__ && params.preview ? previewOf(params.preview, real) : real;
  return (
    <BirdStage>
      <SafeAreaView style={styles.screen}>
        <NavBar title="Account" onBack={() => router.back()} />
        <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {!account.configured ? (
              <NotSetUp />
            ) : !account.ready ? (
              <ActivityIndicator style={styles.loading} color={color.muted} />
            ) : account.user ? (
              <SignedIn account={account} />
            ) : (
              <SignedOut account={account} />
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </BirdStage>
  );
}

function NotSetUp() {
  return (
    <View style={styles.hero}>
      <Bird mood="idle" size={150} arrive label="Hudhud" />
      <Txt variant="title" center accessibilityRole="header">
        Accounts are coming
      </Txt>
      <Txt variant="body" tone="muted" center>
        Accounts aren’t set up yet. Everything works without one.
      </Txt>
    </View>
  );
}

function SignedOut({ account }: { account: Account }) {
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
    <>
      <View style={styles.hero}>
        <Bird mood="idle" size={150} arrive label="Hudhud" />
        <Txt variant="title" center accessibilityRole="header">
          Your account
        </Txt>
        <Txt variant="body" tone="muted" center>
          For friends and groups, coming soon.
        </Txt>
      </View>
      <View style={styles.buttons}>
        {account.appleAvailable ? (
          <AppleAuthentication.AppleAuthenticationButton
            buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
            buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
            cornerRadius={BUTTON_HEIGHT / 2}
            style={[styles.apple, busy && styles.dim]}
            onPress={() => void run('apple')}
          />
        ) : null}
        <GoogleButton busy={busy === 'google'} disabled={busy !== null} onPress={() => void run('google')} />
      </View>
      {error ? (
        <Txt variant="caption" tone="coral" center accessibilityLiveRegion="polite" accessibilityRole="alert">
          {error}
        </Txt>
      ) : null}
      <Txt variant="caption" center>
        The app works the same without one.
      </Txt>
    </>
  );
}

/** Google's button: white, outlined, the four-colour G, "Continue with Google" (Google's branding guidelines). */
function GoogleButton({ onPress, busy, disabled }: { onPress: () => void; busy: boolean; disabled: boolean }) {
  return (
    <Lipped
      accessibilityRole="button"
      accessibilityLabel="Continue with Google"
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
      faceStyle={styles.google}>
      {busy ? (
        <ActivityIndicator color={color.text} />
      ) : (
        <View style={styles.googleRow}>
          <Svg width={18} height={18} viewBox="0 0 48 48" accessible={false}>
            <Path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
            <Path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
            <Path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
            <Path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
          </Svg>
          <Txt variant="label" style={styles.googleLabel}>
            Continue with Google
          </Txt>
        </View>
      )}
    </Lipped>
  );
}

function SignedIn({ account }: { account: Account }) {
  const { profile, profileError } = account;
  if (!profile) {
    return (
      <View style={styles.hero}>
        {profileError ? (
          <>
            <Txt variant="body" tone="muted" center>
              {profileError}
            </Txt>
            <Button kind="outline" label="Try again" onPress={() => void account.reloadProfile()} />
            <SignOutButton account={account} />
          </>
        ) : (
          <ActivityIndicator style={styles.loading} color={color.muted} />
        )}
      </View>
    );
  }
  return <ProfileView account={account} profile={profile} />;
}

function ProfileView({ account, profile }: { account: Account; profile: AccountProfile }) {
  const { faces } = useType();
  const [name, setName] = useState(profile.displayName);
  const [handle, setHandle] = useState(profile.handle);
  const [check, setCheck] = useState<HandleCheck | 'checking'>({ status: 'mine' });
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ tone: 'coral' | 'emerald'; text: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // A new profile from the server (after a save) resets the fields to it.
  const [seen, setSeen] = useState(profile);
  if (seen !== profile) {
    setSeen(profile);
    setName(profile.displayName);
    setHandle(profile.handle);
    setCheck({ status: 'mine' });
  }

  const normalized = normalizeHandle(handle);
  const { checkHandle } = account;
  // Check the handle a moment after typing stops; a later answer replaces an earlier one.
  useEffect(() => {
    if (normalized === profile.handle) return;
    let live = true;
    const timer = setTimeout(() => {
      void checkHandle(normalized).then((result) => {
        if (live) setCheck(result);
      });
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [normalized, profile.handle, checkHandle]);

  const nameChanged = cleanName(name) !== profile.displayName;
  const handleChanged = normalized !== profile.handle;
  const handleOk = !handleChanged || (check !== 'checking' && check.status === 'ok');
  const canSave = (nameChanged || handleChanged) && handleOk && !saving;
  const handleLine =
    !handleChanged ? null : check === 'checking' ? 'Checking…' : check.status === 'ok' ? 'Available' : check.status === 'bad' ? check.message : null;

  const save = async () => {
    setSaving(true);
    setNote(null);
    const result = await account.updateProfile({
      ...(nameChanged ? { displayName: name } : {}),
      ...(handleChanged ? { handle: normalized } : {}),
    });
    setSaving(false);
    if (result.status === 'error') {
      feel.error();
      setNote({ tone: 'coral', text: result.message });
    } else {
      feel.success();
      setNote({ tone: 'emerald', text: 'Saved' });
    }
  };

  const pickAvatar = async (avatar: number) => {
    if (avatar === profile.avatar) return;
    feel.select();
    const result = await account.updateProfile({ avatar });
    if (result.status === 'error') setNote({ tone: 'coral', text: result.message });
  };

  const tone = toneOf(profile.avatar);
  const shownName = profile.displayName || profile.handle;

  return (
    <>
      <View style={styles.hero}>
        <View style={[styles.avatar, { backgroundColor: hue[tone].solid }]} accessible accessibilityLabel={`${shownName}, @${profile.handle}`}>
          <Txt variant="display" style={[styles.avatarText, { color: hue[tone].ink }]}>
            {initialOf(profile.displayName, profile.handle)}
          </Txt>
        </View>
        <Txt variant="title" center numberOfLines={1}>
          {shownName}
        </Txt>
        <Txt variant="body" tone="muted" center>
          @{profile.handle}
        </Txt>
        <View style={styles.swatches} accessibilityRole="radiogroup" accessibilityLabel="Colour">
          {AVATAR_TONES.map((t, i) => {
            const on = i === profile.avatar;
            return (
              <Lipped
                key={t}
                accessibilityRole="radio"
                accessibilityLabel={`Colour ${i + 1}`}
                accessibilityState={{ selected: on }}
                onPress={() => void pickAvatar(i)}
                face={hue[t].solid}
                edge={hue[t].deep}
                depth={3}
                faceStyle={[styles.swatch, on && styles.swatchOn]}>
                <View />
              </Lipped>
            );
          })}
        </View>
      </View>

      <Card style={styles.form}>
        <Txt variant="micro" tone="muted">
          Name
        </Txt>
        <TextInput
          value={name}
          onChangeText={(text) => {
            setName(text);
            setNote(null);
          }}
          placeholder="Your name"
          placeholderTextColor={color.faint}
          maxLength={NAME_MAX}
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="done"
          selectionColor={color.text}
          accessibilityLabel="Name"
          style={[styles.input, { fontFamily: faces.serif }]}
        />
        <View style={styles.rule} />
        <Txt variant="micro" tone="muted">
          Handle
        </Txt>
        <View style={styles.handleRow}>
          <Txt variant="body" tone="muted" style={styles.at}>
            @
          </Txt>
          <TextInput
            value={handle}
            onChangeText={(input) => {
              // Shown as it will be saved: lower case, no spaces.
              const text = input.toLowerCase().replace(/\s+/g, '');
              setHandle(text);
              setNote(null);
              if (normalizeHandle(text) !== profile.handle) setCheck('checking');
            }}
            placeholder="handle"
            placeholderTextColor={color.faint}
            maxLength={HANDLE_MAX + 1}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            spellCheck={false}
            returnKeyType="done"
            selectionColor={color.text}
            accessibilityLabel="Handle"
            accessibilityHint="How friends find you"
            style={[styles.input, styles.flex, { fontFamily: faces.serif }]}
          />
        </View>
        {handleLine ? (
          <Txt variant="caption" tone={check !== 'checking' && check.status === 'ok' ? 'emerald' : check === 'checking' ? 'muted' : 'coral'} accessibilityLiveRegion="polite">
            {handleLine}
          </Txt>
        ) : (
          <Txt variant="caption">How friends find you.</Txt>
        )}
        <Button label="Save" busy={saving} disabled={!canSave} onPress={() => void save()} style={styles.save} />
        {note ? (
          <Txt variant="caption" tone={note.tone} center accessibilityLiveRegion="polite">
            {note.text}
          </Txt>
        ) : null}
      </Card>

      <View style={styles.buttons}>
        <SignOutButton account={account} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Delete account"
          hitSlop={8}
          onPress={() => {
            feel.select();
            setDeleteError(null);
            setConfirm(true);
          }}
          style={({ pressed }) => [styles.deleteButton, pressed && styles.dim]}>
          <Txt variant="label" tone="coral" style={styles.deleteLabel}>
            Delete account
          </Txt>
        </Pressable>
      </View>
      <Txt variant="caption" center>
        Your progress stays on this phone.
      </Txt>

      <Sheet
        visible={confirm}
        title="Delete account?"
        message="This removes your account, name and handle for good. Your progress on this phone stays."
        onClose={() => !deleting && setConfirm(false)}>
        <Choice
          danger
          label={deleting ? 'Deleting…' : 'Delete account'}
          disabled={deleting}
          onPress={async () => {
            setDeleting(true);
            setDeleteError(null);
            const result = await account.deleteAccount();
            setDeleting(false);
            if (result.status === 'error') {
              feel.error();
              setDeleteError(result.message);
            } else {
              setConfirm(false);
            }
          }}
        />
        <Choice label="Keep it" disabled={deleting} onPress={() => setConfirm(false)} />
        {deleteError ? (
          <Txt variant="caption" tone="coral" center>
            {deleteError}
          </Txt>
        ) : null}
      </Sheet>
    </>
  );
}

function SignOutButton({ account }: { account: Account }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Button
        kind="outline"
        label="Sign out"
        busy={busy}
        onPress={async () => {
          setBusy(true);
          setError(null);
          const result = await account.signOut();
          setBusy(false);
          if (result.status === 'error') setError(result.message);
        }}
      />
      {error ? (
        <Txt variant="caption" tone="coral" center>
          {error}
        </Txt>
      ) : null}
    </>
  );
}

/**
 * Development only (`/account?preview=off|out|in`): the screen in each state,
 * with actions that answer after a moment and change nothing.
 */
function previewOf(which: string, real: Account): Account {
  const wait = (result: AuthResult) => new Promise<AuthResult>((resolve) => setTimeout(() => resolve(result), 700));
  const profile: AccountProfile = { id: 'preview', displayName: 'Maryam', handle: 'maryam_hifz', avatar: 0, createdAt: '' };
  const base: Account = {
    ...real,
    configured: which !== 'off',
    ready: true,
    session: null,
    user: null,
    profile: null,
    profileError: null,
    appleAvailable: real.appleAvailable || which === 'out',
    signInWithApple: () => wait({ status: 'cancelled' }),
    signInWithGoogle: () => wait({ status: 'error', message: MESSAGES.providerOff }),
    signOut: () => wait(OK),
    updateProfile: () => wait(OK),
    checkHandle: async (input) => (normalizeHandle(input) === 'taken' ? { status: 'bad', message: 'That one is taken.' } : { status: 'ok' }),
    deleteAccount: () => wait(OK),
    reloadProfile: async () => {},
  };
  if (which !== 'in') return base;
  return { ...base, user: { id: 'preview' } as Account['user'], profile };
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  fill: { flex: 1 },
  flex: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: margin.screen, paddingBottom: space.xxl, gap: space.xl },
  loading: { marginTop: space.xxxl },
  hero: { alignItems: 'center', gap: space.s, paddingTop: space.l },
  buttons: { gap: space.m },
  apple: { height: BUTTON_HEIGHT, width: '100%' },
  dim: { opacity: 0.5 },
  google: {
    minHeight: BUTTON_HEIGHT - 3,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: outline,
    borderColor: color.hairline,
  },
  googleRow: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  googleLabel: { fontSize: 17, fontFamily: 'HankenGrotesk_700Bold' },
  avatar: { width: 88, height: 88, borderRadius: 44, alignItems: 'center', justifyContent: 'center', marginBottom: space.s },
  avatarText: { fontSize: 38, lineHeight: 44 },
  swatches: { flexDirection: 'row', gap: space.m, marginTop: space.m },
  swatch: { width: 32, height: 32, borderRadius: radius.full },
  swatchOn: { borderWidth: 3, borderColor: color.raised, outlineWidth: 2, outlineColor: color.text },
  form: { gap: space.s },
  input: { fontSize: 20, lineHeight: 26, color: color.text, paddingVertical: space.s, minHeight: 44 },
  handleRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  at: { fontSize: 20, lineHeight: 26 },
  rule: { height: 1, backgroundColor: '#F0EFF2', marginVertical: space.s },
  save: { marginTop: space.s },
  deleteButton: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: space.l },
  deleteLabel: { fontSize: 17, fontFamily: 'HankenGrotesk_700Bold' },
});
