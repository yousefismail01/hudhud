import { router, useLocalSearchParams } from 'expo-router';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, type ScrollViewInstance, StyleSheet, TextInput, type TextInputProps, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BackupRow, DELETE_ACCOUNT_NOTE, SIGN_OUT_NOTE } from '@/components/backup-row';
import { ExportRow } from '@/components/export-data';
import { pickPhoto } from '@/components/photo-pick';
import {
  type AccountProfile,
  type AuthResult,
  avatarColour,
  AVATAR_COLOURS,
  avatarOfColour,
  cleanName,
  emailLogin,
  HANDLE_MAX,
  MESSAGES,
  NAME_MAX,
  normalizeHandle,
  OK,
  PASSWORD_MIN,
} from '@/lib/account';
import { type PhotoRef, photoOf } from '@/lib/photo';
import { type HandleCheck, useAccount } from '@/state/account';
import { Avatar, AVATARS, colourName } from '@/ui/avatar';
import { Bird, BirdStage } from '@/ui/bird';
import { Button, Card, feel, NavBar } from '@/ui/core';
import { AuthPanel } from '@/ui/email-auth';
import { Footnote, Row, Rule } from '@/ui/rows';
import { Choice, Sheet } from '@/ui/sheet';
import { color, margin, outline, radius, space } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

type Account = ReturnType<typeof useAccount>;

/**
 * Account: sign in with Apple, Google or email; then, as the reference's
 * account page (#117), key-value rows for the name, handle and avatar people
 * find you by. Nothing about the plan or progress depends on it, and nothing
 * of the reciter's progress is sent anywhere from here.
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
              <>
                <View style={styles.pad}>
                  <NotSetUp />
                </View>
                <LocalData />
              </>
            ) : !account.ready ? (
              <ActivityIndicator style={styles.loading} color={color.muted} />
            ) : account.user ? (
              <>
                {account.recovering ? (
                  <View style={styles.pad}>
                    <NewPassword account={account} />
                  </View>
                ) : null}
                <SignedIn account={account} />
              </>
            ) : (
              <>
                <View style={styles.pad}>
                  <SignedOut account={account} scroll={scroll} />
                </View>
                <LocalData />
              </>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </BirdStage>
  );
}

/** Without an account the reciter's data is still theirs to take: the export, under a hairline. */
function LocalData() {
  return (
    <View>
      <Rule />
      <ExportRow />
    </View>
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
        style={styles.newInput}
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
      <View style={[styles.pad, styles.hero]}>
        {profileError ? (
          <>
            <Txt variant="body" tone="muted" center>
              {profileError}
            </Txt>
            <Button kind="outline" label="Try again" onPress={() => void account.reloadProfile()} />
            <LogOutRow account={account} />
        <Footnote>{SIGN_OUT_NOTE}</Footnote>
          </>
        ) : (
          <ActivityIndicator style={styles.loading} color={color.muted} />
        )}
      </View>
    );
  }
  return <ProfileView account={account} profile={profile} />;
}

type Editing = 'name' | 'handle' | 'avatar' | 'password' | 'delete' | null;

/**
 * Signed in (#117): key-value rows with grey values, each opening a short
 * sheet. Email and Password only for someone who signs in by email; Apple and
 * Google keep theirs.
 */
function ProfileView({ account, profile }: { account: Account; profile: AccountProfile }) {
  const [editing, setEditing] = useState<Editing>(null);
  const close = () => setEditing(null);
  const email = emailLogin(account.user);
  // A photo just chosen is shown from the phone (and one just removed is gone) without waiting for the server's copy.
  const [changed, setChanged] = useState<PhotoRef | null | undefined>(undefined);
  const photo = changed === undefined ? photoOf(profile) : changed;
  return (
    <>
      <View>
        <View style={styles.topRule} />
        <BackupRow />
        <Row label="Name" value={profile.displayName || 'Add'} onPress={() => setEditing('name')} />
        <Row label="Handle" value={`@${profile.handle}`} onPress={() => setEditing('handle')} />
        <Row label="Avatar" right={<Avatar avatar={profile.avatar} of={profile} photo={photo} size={32} />} accessibilityHint={photo ? 'Your photo' : avatarWord(profile.avatar)} onPress={() => setEditing('avatar')} />
        {email ? (
          <>
            <Rule />
            {/* There is no way to change the address yet, so it only says it: no chevron. */}
            <Row label="Email" value={email} />
            <Row label="Password" onPress={() => setEditing('password')} />
          </>
        ) : null}
        <Rule />
        <ExportRow />
        <Row label="Delete account" tone="danger" onPress={() => setEditing('delete')} />
        <Rule />
        <LogOutRow account={account} />
        <Footnote>Your progress stays on this phone.</Footnote>
      </View>

      <NameSheet visible={editing === 'name'} account={account} profile={profile} onClose={close} />
      <HandleSheet visible={editing === 'handle'} account={account} profile={profile} onClose={close} />
      <AvatarSheet visible={editing === 'avatar'} account={account} profile={profile} photo={photo} onPhoto={setChanged} onClose={close} />
      {email ? <PasswordSheet visible={editing === 'password'} account={account} onClose={close} /> : null}
      <DeleteSheet visible={editing === 'delete'} account={account} onClose={close} />
    </>
  );
}

/** An avatar's name, as it is said: an illustrated one's, or its colour. */
const avatarWord = (avatar: number) => {
  const colour = avatarColour(avatar);
  return colour ? colourName(colour) : AVATARS[avatar]?.name;
};

type EditProps = { visible: boolean; account: Account; profile: AccountProfile; onClose: () => void };

/** An outlined field in a sheet; focused, its outline turns dark (as the sign-in form's). */
function Field({ prefix, style, onFocus, onBlur, ...rest }: TextInputProps & { prefix?: string }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.field, focused && styles.fieldFocused]}>
      {prefix ? (
        <Txt variant="body" tone="muted" style={styles.prefix}>
          {prefix}
        </Txt>
      ) : null}
      <TextInput
        placeholderTextColor={color.muted}
        selectionColor={color.text}
        autoCorrect={false}
        returnKeyType="done"
        {...rest}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        style={[styles.input, style]}
      />
    </View>
  );
}

function NameSheet({ visible, account, profile, onClose }: EditProps) {
  const [name, setName] = useState(profile.displayName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Opened again: start from what is saved.
  const [shown, setShown] = useState(visible);
  if (shown !== visible) {
    setShown(visible);
    if (visible) {
      setName(profile.displayName);
      setError(null);
    }
  }
  const changed = cleanName(name) !== profile.displayName;
  const save = async () => {
    if (!changed || busy) return;
    setBusy(true);
    setError(null);
    const result = await account.updateProfile({ displayName: name });
    setBusy(false);
    if (result.status === 'error') {
      feel.error();
      setError(result.message);
    } else {
      feel.success();
      onClose();
    }
  };
  return (
    <Sheet keyboard visible={visible} title="Name" onClose={() => !busy && onClose()}>
      <Field
        value={name}
        onChangeText={(text) => {
          setName(text);
          setError(null);
        }}
        placeholder="Your name"
        maxLength={NAME_MAX}
        autoCapitalize="words"
        autoFocus
        textContentType="name"
        accessibilityLabel="Name"
        onSubmitEditing={() => void save()}
      />
      {error ? (
        <Txt variant="caption" tone="coral" accessibilityRole="alert">
          {error}
        </Txt>
      ) : null}
      <Button label="Save" busy={busy} disabled={!changed} onPress={() => void save()} />
    </Sheet>
  );
}

function HandleSheet({ visible, account, profile, onClose }: EditProps) {
  const [handle, setHandle] = useState(profile.handle);
  const [check, setCheck] = useState<HandleCheck | 'checking'>({ status: 'mine' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(visible);
  if (shown !== visible) {
    setShown(visible);
    if (visible) {
      setHandle(profile.handle);
      setCheck({ status: 'mine' });
      setError(null);
    }
  }

  const normalized = normalizeHandle(handle);
  const { checkHandle } = account;
  // Check the handle a moment after typing stops; a later answer replaces an earlier one.
  useEffect(() => {
    if (!visible || normalized === profile.handle) return;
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
  }, [visible, normalized, profile.handle, checkHandle]);

  const changed = normalized !== profile.handle;
  const ok = changed && check !== 'checking' && check.status === 'ok';
  const line = error ?? (!changed ? null : check === 'checking' ? 'Checking…' : check.status === 'ok' ? 'Available' : check.status === 'bad' ? check.message : null);
  const save = async () => {
    if (!ok || busy) return;
    setBusy(true);
    setError(null);
    const result = await account.updateProfile({ handle: normalized });
    setBusy(false);
    if (result.status === 'error') {
      feel.error();
      setError(result.message);
    } else {
      feel.success();
      onClose();
    }
  };
  return (
    <Sheet keyboard visible={visible} title="Handle" message="How friends find you." onClose={() => !busy && onClose()}>
      <Field
        prefix="@"
        value={handle}
        onChangeText={(input) => {
          // Shown as it will be saved: lower case, no spaces.
          const text = input.toLowerCase().replace(/\s+/g, '');
          setHandle(text);
          setError(null);
          if (normalizeHandle(text) !== profile.handle) setCheck('checking');
        }}
        placeholder="handle"
        maxLength={HANDLE_MAX + 1}
        autoCapitalize="none"
        autoComplete="off"
        spellCheck={false}
        autoFocus
        accessibilityLabel="Handle"
        onSubmitEditing={() => void save()}
      />
      {line ? (
        <Txt variant="caption" tone={error ? 'coral' : ok ? 'emerald' : check === 'checking' ? 'muted' : 'coral'} accessibilityLiveRegion="polite">
          {line}
        </Txt>
      ) : null}
      <Button label="Save" busy={busy} disabled={!ok} onPress={() => void save()} />
    </Sheet>
  );
}

/**
 * The six drawn avatars, and a photo of one's own beside them. The photo is what friends and
 * groups see; the drawn avatar chosen stays underneath: it is what a class sees, and what
 * "Remove photo" goes back to.
 */
function AvatarSheet({ visible, account, profile, photo, onPhoto, onClose }: EditProps & { photo: PhotoRef | null; onPhoto: (photo: PhotoRef | null) => void }) {
  // The avatar just tapped, shown at once while it saves.
  const [picked, setPicked] = useState<number | null>(null);
  const [busy, setBusy] = useState<'photo' | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [seen, setSeen] = useState(profile);
  if (seen !== profile) {
    setSeen(profile);
    setPicked(null);
  }
  const avatar = picked ?? profile.avatar;
  // Six to a row at any width: the colours, then the illustrated ones.
  const { width } = useWindowDimensions();
  const cell = Math.floor((Math.min(width, 480) - margin.screen * 2 - space.s * 5) / 6);
  const swatch = [styles.swatch, { width: cell, height: cell }];
  const pick = async (next: number) => {
    if (next === avatar) return;
    feel.select();
    setPicked(next);
    setError(null);
    const result = await account.updateProfile({ avatar: next });
    if (result.status === 'error') {
      setPicked(null);
      setError(result.message);
    }
  };
  const choose = async () => {
    if (busy) return;
    setError(null);
    const chosen = await pickPhoto();
    if (chosen.status === 'cancelled') return;
    if (chosen.status === 'error') return setError(chosen.message);
    // Shown at once from the phone while it uploads; put back if the upload fails.
    const before = photo;
    onPhoto({ uri: chosen.uri });
    setBusy('photo');
    const result = await account.setPhoto(chosen.uri);
    setBusy(null);
    if (result.status === 'error') {
      feel.error();
      onPhoto(before);
      setError(result.message);
    } else {
      feel.success();
    }
  };
  const remove = async () => {
    if (busy) return;
    setError(null);
    setBusy('remove');
    const result = await account.removePhoto();
    setBusy(null);
    if (result.status === 'error') {
      feel.error();
      setError(result.message);
    } else {
      onPhoto(null);
    }
  };
  return (
    <Sheet visible={visible} title="Avatar" message={photo ? 'Friends and groups see your photo. Classes see the avatar.' : undefined} onClose={() => !busy && onClose()}>
      {/* Colours first (the default: their initial on each), then the six illustrated ones; the current one ringed. */}
      <View style={styles.swatches}>
        {AVATAR_COLOURS.map((colour) => {
          const n = avatarOfColour(colour);
          const on = n === avatar;
          return (
            <Pressable
              key={colour}
              accessibilityRole="button"
              accessibilityLabel={`Avatar: ${colourName(colour)}`}
              accessibilityState={{ selected: on }}
              onPress={() => void pick(n)}
              style={({ pressed }) => [swatch, on && styles.swatchOn, pressed && styles.dim]}>
              <Avatar avatar={n} of={profile} size={cell - 10} />
            </Pressable>
          );
        })}
      </View>
      <View style={styles.swatches}>
        {AVATARS.map((a, i) => {
          const on = i === avatar;
          return (
            <Pressable
              key={a.name}
              accessibilityRole="button"
              accessibilityLabel={`Avatar: ${a.name}`}
              accessibilityState={{ selected: on }}
              onPress={() => void pick(i)}
              style={({ pressed }) => [swatch, on && styles.swatchOn, pressed && styles.dim]}>
              <Avatar avatar={i} size={cell - 10} />
            </Pressable>
          );
        })}
      </View>
      {error ? (
        <Txt variant="caption" tone="coral" center accessibilityRole="alert">
          {error}
        </Txt>
      ) : null}
      <View style={styles.photoRow}>
        {photo ? (
          <View accessible accessibilityRole="image" accessibilityLabel="Your photo" style={[swatch, styles.swatchOn]}>
            <Avatar avatar={avatar} of={profile} photo={photo} size={cell - 10} />
          </View>
        ) : null}
        <Button
          kind="outline"
          symbol="photo"
          label={photo ? 'Change photo' : 'Choose a photo'}
          busy={busy === 'photo'}
          disabled={busy === 'remove'}
          onPress={() => void choose()}
          style={styles.photoButton}
        />
      </View>
      {photo ? <Button kind="text" label="Remove photo" busy={busy === 'remove'} disabled={busy === 'photo'} onPress={() => void remove()} /> : null}
      <Button label="Done" disabled={!!busy} onPress={onClose} />
    </Sheet>
  );
}

/** A new password for someone signed in by email. (Forgotten it? Log out, then "Forgot password?" emails a code.) */
function PasswordSheet({ visible, account, onClose }: { visible: boolean; account: Account; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'coral' | 'emerald'; text: string } | null>(null);
  const [shown, setShown] = useState(visible);
  if (shown !== visible) {
    setShown(visible);
    if (visible) {
      setPassword('');
      setNote(null);
    }
  }
  const ready = password.length >= PASSWORD_MIN;
  const save = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setNote(null);
    const result = await account.setPassword(password);
    setBusy(false);
    if (result.status === 'error') {
      feel.error();
      setNote({ tone: 'coral', text: result.message });
    } else {
      feel.success();
      onClose();
    }
  };
  return (
    <Sheet keyboard visible={visible} title="New password" onClose={() => !busy && onClose()}>
      <Field
        value={password}
        onChangeText={(text) => {
          setPassword(text);
          setNote(null);
        }}
        placeholder={`${PASSWORD_MIN}+ characters`}
        secureTextEntry
        textContentType="newPassword"
        autoComplete="new-password"
        passwordRules={`minlength: ${PASSWORD_MIN};`}
        autoCapitalize="none"
        autoFocus
        accessibilityLabel="New password"
        onSubmitEditing={() => void save()}
      />
      {note ? (
        <Txt variant="caption" tone={note.tone} accessibilityLiveRegion="polite">
          {note.text}
        </Txt>
      ) : null}
      <Button label="Save password" busy={busy} disabled={!ready} onPress={() => void save()} />
    </Sheet>
  );
}

function DeleteSheet({ visible, account, onClose }: { visible: boolean; account: Account; onClose: () => void }) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet
      visible={visible}
      title="Delete account?"
      message={`This removes your account, name and handle for good. ${DELETE_ACCOUNT_NOTE}`}
      onClose={() => !deleting && onClose()}>
      <Choice
        danger
        label={deleting ? 'Deleting…' : 'Delete account'}
        disabled={deleting}
        onPress={async () => {
          setDeleting(true);
          setError(null);
          const result = await account.deleteAccount();
          setDeleting(false);
          if (result.status === 'error') {
            feel.error();
            setError(result.message);
          } else {
            onClose();
          }
        }}
      />
      <Choice label="Keep it" disabled={deleting} onPress={onClose} />
      {error ? (
        <Txt variant="caption" tone="coral" center>
          {error}
        </Txt>
      ) : null}
    </Sheet>
  );
}

function LogOutRow({ account }: { account: Account }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Row
        tone="quiet"
        bare
        label="Log out"
        busy={busy}
        onPress={async () => {
          setBusy(true);
          setError(null);
          const result = await account.signOut();
          setBusy(false);
          if (result.status === 'error') setError(result.message);
        }}
      />
      {error ? <Footnote>{error}</Footnote> : null}
    </>
  );
}

/**
 * Development only (`/account?preview=off|out|in`): the screen in each state,
 * with actions that answer after a moment and change nothing.
 */
function previewOf(which: string, real: Account): Account {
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


const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  fill: { flex: 1 },
  content: { flexGrow: 1, paddingBottom: space.xxl, gap: space.xl },
  pad: { paddingHorizontal: margin.screen, gap: space.xl },
  loading: { marginTop: space.xxxl },
  hero: { alignItems: 'center', gap: space.s, paddingTop: space.l },
  topRule: { height: StyleSheet.hairlineWidth, backgroundColor: color.ledge, marginBottom: space.s },
  dim: { opacity: 0.5 },
  swatches: { flexDirection: 'row', justifyContent: 'space-between' },
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  photoButton: { flex: 1 },
  swatch: { borderRadius: radius.full, borderWidth: 3, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  swatchOn: { borderColor: color.text },
  form: { gap: space.s },
  newTitle: { fontSize: 17 },
  newInput: { fontSize: 20, lineHeight: 26, color: color.text, paddingVertical: space.s, minHeight: 44 },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    paddingHorizontal: space.l,
    borderRadius: radius.tile,
    borderCurve: 'continuous',
    borderWidth: outline,
    borderColor: color.hairline,
    backgroundColor: color.raised,
  },
  fieldFocused: { borderColor: color.text },
  prefix: { fontSize: 17, marginRight: 2 },
  input: { flex: 1, fontSize: 17, color: color.text, paddingVertical: space.m, fontFamily: face.regular },
});
