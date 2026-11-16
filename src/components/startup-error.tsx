import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/ui/core';
import { color, margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * Shown when the saved progress cannot be opened. It reads nothing from the store,
 * which may be what failed, and offers no way to erase anything.
 */
export function StartupError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {});
  }, []);

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.body}>
        <Txt variant="title" center>
          Hudhud could not open your progress
        </Txt>
        <Txt center tone="muted">
          Nothing has been deleted. Your progress is still saved on this device. Try again, and if this keeps happening,
          restart the app.
        </Txt>
        <Button label="Try again" onPress={onRetry} style={styles.button} />
        <Txt variant="caption" center>
          {error.message || String(error)}
        </Txt>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  body: { flex: 1, justifyContent: 'center', gap: space.l, paddingHorizontal: margin.screen + space.l },
  button: { alignSelf: 'stretch' },
});
