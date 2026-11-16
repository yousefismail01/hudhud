import { useRef } from 'react';
import { Platform, ScrollView, type ScrollViewInstance, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/ui/core';
import { AuthPanel } from '@/ui/email-auth';
import { color, margin, space } from '@/ui/tokens';

/**
 * A free profile (reference #21–#23), offered once after a recitation (lib/asks),
 * never in setup. Optional: "Not now" stays in the corner, above the keyboard,
 * and signing in or up moves straight on. A sign-up that must confirm its email asks
 * for the emailed code here ("Not now" is still there).
 * Account stays reachable from You.
 */
export function AccountOffer({ onDone }: { onDone: () => void }) {
  const scroll = useRef<ScrollViewInstance>(null);
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.top}>
        <Button kind="text" label="Not now" onPress={onDone} />
      </View>
      <ScrollView
        ref={scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        // iOS moves the content above the keyboard by itself; the panel scrolls a focused field into view.
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}>
        <AuthPanel titles={{ signUp: 'Create a free profile', signIn: 'Sign in' }} onDone={onDone} scroll={scroll} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', paddingHorizontal: margin.screen - space.s, minHeight: 52 },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: margin.screen + space.s,
    paddingBottom: Platform.OS === 'ios' ? space.xl : space.xxl,
  },
});
