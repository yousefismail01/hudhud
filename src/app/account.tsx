import { router, useLocalSearchParams } from 'expo-router';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, type ScrollViewInstance, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  type AccountProfile,
  type AuthResult,
  cleanName,
  HANDLE_MAX,
  MESSAGES,
  NAME_MAX,
  normalizeHandle,
  OK,
  PASSWORD_MIN,
} from '@/lib/account';
import { type HandleCheck, useAccount } from '@/state/account';
import { Avatar, AVATARS } from '@/ui/avatar';
import { Bird, BirdStage } from '@/ui/bird';
import { Button, Card, feel, NavBar } from '@/ui/core';
import { Choice, Sheet } from '@/ui/sheet';
import { AuthPanel } from '@/ui/email-auth';
import { color, margin, outline, radius, space } from '@/ui/tokens';
import { Txt, useType } from '@/ui/type';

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
  const scroll = useRef<ScrollViewInstance>(null);
  return (
    <BirdStage>
      <SafeAreaView style={styles.screen}>
        <NavBar title="Account" onBack={() => router.back()} />
        <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {!account.configured ? (
              <NotSetUp />
            ) : !account.ready ? (
              <ActivityIndicator style={styles.loading} color={color.muted} />
            ) : account.user ? (
              <>
                {account.recovering ? <NewPassword account={account} /> : null}
                <SignedIn account={account} />
              </>
            ) : (
              <SignedOut account={account} scroll={scroll} />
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

function SignedOut({ account, scroll }: { account: Account; scroll: RefObject<ScrollViewInstance | null> }) {
  return (
    <>
      <View style={styles.hero}>
        <Bird mood="idle" size={120} arrive label="Hudhud" />
        <Txt variant="body" tone="muted" center>
          For friends and groups, coming soon.
        </Txt>
      </View>
      <AuthPanel account={account} titles={{ signUp: 'Create a free profile', signIn: 'Sign in' }} scroll={scroll} />
      <Txt variant="caption" center>
        The app works the same without one.
      </Txt>
    </>
  );
}

/** Back from a reset link, signed in: a new password before anything else. */
function NewPassword({ account }: { account: Account }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Card style={styles.form}>
      <Txt variant="label" accessibilityRole="header" style={styles.newTitle}>
        Choose a new password
      </Txt>
      <TextInput
        value={password}
        onChangeText={(text) => {
          setPassword(text);
          setError(null);
        }}
        placeholder={`${PASSWORD_MIN}+ characters`}
        placeholderTextColor={color.muted}
        secureTextEntry
        textContentType="newPassword"
        autoComplete="new-password"
        passwordRules={`minlength: ${PASSWORD_MIN};`}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="done"
        accessibilityLabel="New password"
        selectionColor={color.text}
        style={styles.input}
      />
      {error ? (
        <Txt variant="caption" tone="coral" accessibilityRole="alert">
          {error}
        </Txt>
      ) : null}
      <Button
        label="Save password"
        busy={busy}
        disabled={password.length < PASSWORD_MIN}
        onPress={async () => {
          setBusy(true);
          const result = await account.setPassword(password);
          setBusy(false);
          if (result.status === 'error') setError(result.message);
          else feel.success();
        }}
      />
    </Card>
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
  // The avatar just tapped, shown at once while it saves.
  const [picked, setPicked] = useState<number | null>(null);

  // A new profile from the server (after a save) resets the fields to it.
  const [seen, setSeen] = useState(profile);
  if (seen !== profile) {
    setSeen(profile);
    setPicked(null);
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

  const avatar = picked ?? profile.avatar;
  const pickAvatar = async (next: number) => {
    if (next === avatar) return;
    feel.select();
    setPicked(next);
    const result = await account.updateProfile({ avatar: next });
    if (result.status === 'error') {
      setPicked(null);
      setNote({ tone: 'coral', text: result.message });
    }
  };

  const shownName = profile.displayName || profile.handle;

  return (
    <>
      <View style={styles.hero}>
        <View style={styles.avatar} accessible accessibilityLabel={`${shownName}, @${profile.handle}`}>
          <Avatar avatar={avatar} size={96} />
        </View>
        <Txt variant="title" center numberOfLines={1}>
          {shownName}
        </Txt>
        <Txt variant="body" tone="muted" center>
          @{profile.handle}
        </Txt>
        <View style={styles.swatches} accessibilityLabel="Avatar">
          {AVATARS.map((a, i) => {
            const on = i === avatar;
            return (
              <Pressable
                key={a.name}
                accessibilityRole="button"
                accessibilityLabel={`Avatar: ${a.name}`}
                accessibilityState={{ selected: on }}
                hitSlop={4}
                onPress={() => void pickAvatar(i)}
                style={({ pressed }) => [styles.swatch, on && styles.swatchOn, pressed && styles.dim]}>
                <Avatar avatar={i} size={40} />
              </Pressable>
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
    // Sends nothing: a sign-up waits for its (unsent) email, a sign-in is refused, a reset "goes".
    signUpWithEmail: (email) => wait(OK).then(() => ({ status: 'confirm' as const, email })),
    signInWithEmail: () => wait({ status: 'error', message: MESSAGES.wrongPassword }),
    resetPassword: () => wait(OK),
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
  avatar: { marginBottom: space.s },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.s, marginTop: space.m },
  swatch: { width: 50, height: 50, borderRadius: radius.full, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  swatchOn: { borderColor: color.text },
  form: { gap: space.s },
  input: { fontSize: 20, lineHeight: 26, color: color.text, paddingVertical: space.s, minHeight: 44 },
  handleRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  at: { fontSize: 20, lineHeight: 26 },
  rule: { height: 1, backgroundColor: color.rule, marginVertical: space.s },
  save: { marginTop: space.s },
  newTitle: { fontSize: 17 },
  deleteButton: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: space.l },
  deleteLabel: { fontSize: 17, fontFamily: 'HankenGrotesk_700Bold' },
});
