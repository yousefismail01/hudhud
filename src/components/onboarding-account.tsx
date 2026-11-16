import { useRef } from 'react';
import { Platform, ScrollView, type ScrollViewInstance, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAccount } from '@/state/account';
import { Button, IconButton } from '@/ui/core';
import { AuthPanel } from '@/ui/email-auth';
import { color, margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * Onboarding's free profile (reference #21–#23), just before the plan is
 * built. Optional: "Not now" stays in the corner, above the keyboard, and
 * signing in or up moves straight on, as does a sign-up waiting for its email.
 */
export function AccountStep({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  const account = useAccount();
  const scroll = useRef<ScrollViewInstance>(null);
  const signedIn = !!account.session;
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.top}>
        <IconButton symbol="chevron.left" label="Back" onPress={onBack} />
        {signedIn ? null : <Button kind="text" label="Not now" onPress={onNext} />}
      </View>
      <ScrollView
        ref={scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        // iOS moves the content above the keyboard by itself; the panel scrolls a focused field into view.
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}>
        {signedIn ? (
          <View style={styles.done}>
            <Txt variant="display" center accessibilityRole="header">
              You’re signed in
            </Txt>
            <Txt variant="body" tone="muted" center>
              Your plan is next.
            </Txt>
            <Button label="Continue" onPress={onNext} />
          </View>
        ) : (
          <AuthPanel
            titles={{ signUp: 'Create a free profile, then meet your plan', signIn: 'Sign in' }}
            onDone={onNext}
            pendingAction={{ label: 'Continue', onPress: onNext }}
            scroll={scroll}
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: margin.screen - space.s, minHeight: 52 },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: margin.screen + space.s,
    paddingBottom: Platform.OS === 'ios' ? space.xl : space.xxl,
  },
  done: { gap: space.l },
});
