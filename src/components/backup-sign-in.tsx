/**
 * "I have an account", for onboarding's front screen: sign in, and if the
 * account has a backup, restore it and skip setup (the store becomes
 * onboarded, so the root shows the app instead of onboarding).
 *
 * One page does all of it (sign in → looking → "Restore your progress?"), in
 * its own modal; it holds the root's `BackupPrompts` down meanwhile, so two
 * modals are never asked to show at once. Renders nothing when accounts are
 * not set up.
 */
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, type ScrollViewInstance, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { RestoreBody } from '@/components/backup-sheets';
import { useAccount } from '@/state/account';
import { useBackup } from '@/state/backup';
import { useStore } from '@/state/store';
import { Button, IconButton } from '@/ui/core';
import { AuthPanel } from '@/ui/email-auth';
import { color, margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

export function HaveAccount({ label = 'I have an account' }: { label?: string }) {
  const account = useAccount();
  const backup = useBackup();
  const { now } = useStore();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const asked = useRef(false);
  const signedIn = !!account.session;
  const { hold, checked, prompt, restore } = backup;

  // While this page is up it shows the question itself.
  useEffect(() => {
    hold(open);
    return () => hold(false);
  }, [open, hold]);

  // Signed in and the account looked at with nothing raised (this phone followed that backup before a start over): ask for it.
  useEffect(() => {
    if (!open || !signedIn || !checked || prompt || asked.current) return;
    asked.current = true;
    void restore().then((result) => {
      if (!result.ok) setNote(result.message);
      else if (result.value !== 'asked') setNote('No backup on this account yet.');
    });
  }, [open, signedIn, checked, prompt, restore]);

  if (!account.configured) return null;

  const close = () => {
    setOpen(false);
    setError(null);
    setNote(null);
    asked.current = false;
    // Put off, not answered: it can be raised again from here or from Account.
    if (backup.prompt) void backup.answer('later');
  };
  const give = async () => {
    setError(null);
    const result = await backup.answer('account');
    // On success the store is set up and onboarding, with this page, is gone.
    if (!result.ok) setError(result.message);
  };

  return (
    <>
      <Button kind="text" label={label} onPress={() => setOpen(true)} />
      <Modal visible={open} animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
        <SafeAreaView style={styles.screen}>
          <View style={styles.top}>
            <IconButton symbol="xmark" label="Close" onPress={close} />
          </View>
          <ScrollView
            ref={scroll}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            automaticallyAdjustKeyboardInsets
            showsVerticalScrollIndicator={false}>
            {!signedIn ? (
              <AuthPanel titles={{ signIn: 'Welcome back', signUp: 'Create a free profile' }} initialMode="signIn" scroll={scroll} />
            ) : prompt ? (
              <View style={styles.block}>
                <Txt variant="display" center accessibilityRole="header">
                  Restore your progress?
                </Txt>
                <Txt variant="body" tone="muted" center>
                  Your account has a backup.
                </Txt>
                <RestoreBody prompt={prompt} now={now} busy={backup.busy} error={error} onRestore={() => void give()} onLater={close} />
              </View>
            ) : note ? (
              <View style={styles.block}>
                <Txt variant="display" center accessibilityRole="header">
                  You’re signed in
                </Txt>
                <Txt variant="body" tone="muted" center>
                  {note}
                </Txt>
                <Button label="Continue" onPress={close} />
              </View>
            ) : (
              <View style={styles.block} accessible accessibilityLabel="Looking for your backup">
                <ActivityIndicator />
                <Txt variant="body" tone="muted" center>
                  Looking for your backup…
                </Txt>
              </View>
            )}
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  top: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: margin.screen - space.s, minHeight: 52 },
  content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: margin.screen + space.s, paddingBottom: space.xxl },
  block: { gap: space.l },
});
