import { useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { SymbolView } from 'expo-symbols';
import { useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, type ScrollViewInstance, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { previewOf } from '@/components/account-preview';
import { ExportRow } from '@/components/export-data';
import { appleLinked, DELETE_WORD, deleteConfirmed, deletionList, DELETION_KEEPS, MESSAGES } from '@/lib/account';
import { previewGroups } from '@/lib/social/fixtures';
import { useAccount } from '@/state/account';
import { useBackup } from '@/state/backup';
import { useSocial } from '@/state/social';
import { Button, feel, NavBar } from '@/ui/core';
import { Row, ROW_MARGIN, Rule } from '@/ui/rows';
import { color, hue, outline, radius, space } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/**
 * Delete account (Account → Delete account; reference #121–#124): one full
 * page, read top to bottom. What goes for good and what stays; the two
 * alternatives as plain rows; the word DELETE typed; then the button and one
 * last system alert. Deliberate, and still done in well under a minute:
 * nothing here asks for a call, an email or a reason. What deletion does is the
 * provider's `deleteAccount()`, unchanged. A failure leaves everything as it was.
 */
export default function AccountDeleteScreen() {
  const real = useAccount();
  const params = useLocalSearchParams<{ preview?: string }>();
  // Development only: the signed-in preview, whose deletion answers after a moment and deletes nothing.
  const previewing = __DEV__ && !!params.preview;
  const account = previewing ? previewOf('in', real) : real;
  const social = useSocial();
  const backup = useBackup();
  const scroll = useRef<ScrollViewInstance>(null);
  const [typed, setTyped] = useState('');
  const [focused, setFocused] = useState(false);
  const [busy, setBusy] = useState<'delete' | 'leave' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  // Back to You, signed out, with nothing of the account's screens left beneath.
  const leave = () => {
    if (router.canDismiss()) router.dismissAll();
    router.replace('/you');
  };

  if (done) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.done}>
          <SymbolView accessible={false} name="checkmark.circle" size={56} tintColor={color.muted} />
          <Txt variant="display" center accessibilityRole="header">
            Account deleted
          </Txt>
          <Txt variant="body" tone="muted" center accessibilityLiveRegion="polite">
            Your progress is still on this phone.
          </Txt>
        </View>
        <View style={styles.foot}>
          <Button label="Done" onPress={leave} />
        </View>
      </SafeAreaView>
    );
  }

  const { user, profile } = account;
  if (!user || !profile) {
    // Signed out (or the profile never loaded): there is nothing here to delete.
    return (
      <SafeAreaView style={styles.screen}>
        <NavBar title="Delete account" onBack={() => router.back()} />
        <View style={styles.done}>
          <Txt variant="body" tone="muted" center>
            {MESSAGES.signedOut}
          </Txt>
        </View>
      </SafeAreaView>
    );
  }

  const lines = deletionList({
    handle: profile.handle,
    groups: previewing ? previewGroups() : social.groups,
    backup: previewing || backup.status !== 'off',
    photo: profile.photo !== null,
    apple: appleLinked(user),
  });
  const confirmed = deleteConfirmed(typed);

  const remove = async () => {
    setBusy('delete');
    setError(null);
    const result = await account.deleteAccount();
    setBusy(null);
    if (result.status === 'ok') {
      feel.done();
      setDone(true);
    } else {
      feel.error();
      setError(`${result.status === 'error' ? result.message : MESSAGES.generic} Nothing was deleted.`);
    }
  };

  const ask = () => {
    if (!confirmed || busy) return;
    Alert.alert('Delete account?', 'This can’t be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void remove() },
    ]);
  };

  const logOut = async () => {
    if (busy) return;
    setBusy('leave');
    setError(null);
    const result = await account.signOut();
    setBusy(null);
    if (result.status === 'error') setError(result.message);
    else leave();
  };

  return (
    <SafeAreaView style={styles.screen}>
      <NavBar title="Delete account" onBack={() => !busy && router.back()} />
      <View style={styles.top} />
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={styles.block}>
            <Txt variant="micro" tone="muted" accessibilityRole="header">
              Deleted for good
            </Txt>
            {lines.map((line) => (
              <View key={line} style={styles.line}>
                <SymbolView accessible={false} name="minus.circle" size={18} tintColor={hue.coral.text} style={styles.mark} />
                <Txt variant="body" style={styles.fill}>
                  {line}
                </Txt>
              </View>
            ))}
          </View>
          <View style={styles.block}>
            <Txt variant="micro" tone="muted" accessibilityRole="header">
              Stays
            </Txt>
            <View style={styles.line}>
              <SymbolView accessible={false} name="iphone" size={18} tintColor={color.muted} style={styles.mark} />
              <Txt variant="body" style={styles.fill}>
                {DELETION_KEEPS}
              </Txt>
            </View>
          </View>

          {/* The alternatives, offered, never required. */}
          <View>
            <Rule />
            <ExportRow />
            <Row label="Just log out" busy={busy === 'leave'} accessibilityHint="Keeps your account" onPress={() => void logOut()} />
            <Rule />
          </View>

          <View style={styles.block}>
            <Txt variant="label" nativeID="delete-word">
              Type {DELETE_WORD} to confirm
            </Txt>
            <TextInput
              value={typed}
              onChangeText={(text) => {
                setTyped(text);
                setError(null);
              }}
              placeholder={DELETE_WORD}
              placeholderTextColor={color.faint}
              selectionColor={color.text}
              accessibilityLabel={`Type ${DELETE_WORD} to confirm`}
              autoCapitalize="characters"
              autoCorrect={false}
              spellCheck={false}
              autoComplete="off"
              returnKeyType="done"
              editable={!busy}
              onFocus={() => {
                setFocused(true);
                // After the keyboard has risen: the field and the button under it, in view.
                setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 280);
              }}
              onBlur={() => setFocused(false)}
              style={[styles.input, focused && styles.inputFocused]}
            />
            {error ? (
              <Txt variant="caption" tone="coral" accessibilityRole="alert" accessibilityLiveRegion="polite">
                {error}
              </Txt>
            ) : null}
            <Button kind="go" tone="coral" label="Delete account" disabled={!confirmed || busy === 'leave'} busy={busy === 'delete'} accessibilityHint="Asks once more" onPress={ask} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  fill: { flex: 1 },
  top: { height: StyleSheet.hairlineWidth, backgroundColor: color.ledge },
  content: { paddingTop: space.xl, paddingBottom: space.xxl, gap: space.l },
  block: { paddingHorizontal: ROW_MARGIN, gap: space.m },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: space.m },
  mark: { width: 20, height: 20, marginTop: 2 },
  input: {
    minHeight: 52,
    paddingHorizontal: space.l,
    borderRadius: radius.tile,
    borderCurve: 'continuous',
    borderWidth: outline,
    borderColor: color.hairline,
    backgroundColor: color.raised,
    fontSize: 17,
    color: color.text,
    fontFamily: face.semibold,
  },
  inputFocused: { borderColor: color.text },
  done: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.m, paddingHorizontal: space.xl },
  foot: { paddingHorizontal: ROW_MARGIN, paddingBottom: space.l },
});
