import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Bird, BirdStage } from '@/ui/bird';
import { Button, Wash } from '@/ui/core';
import { color, hue, margin, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * Shown when the saved progress cannot be opened, in the reference's sheet form
 * (#84): Hudhud comforting, a short title, one line, and Try again. It reads
 * nothing from the store, which may be what failed, and offers no way to erase
 * anything. The error itself sits behind "Details".
 */
export function StartupError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {});
  }, []);
  const [details, setDetails] = useState(false);

  return (
    <BirdStage>
      <SafeAreaView style={styles.screen}>
        <Wash from={color.canvas} to={hue.coral.wash} style={styles.wash} />
        <View style={styles.body}>
          <Bird mood="comfort" size={170} />
          <Txt variant="display" center accessibilityRole="header">
            Could not open
          </Txt>
          <Txt variant="body" tone="muted" center>
            Your progress is safe on this device.
          </Txt>
          {details ? (
            <View style={styles.details}>
              <Txt variant="caption" center selectable>
                {error.message || String(error)}
              </Txt>
            </View>
          ) : null}
        </View>
        <View style={styles.footer}>
          <Button label="Try again" onPress={onRetry} />
          <Button kind="text" label={details ? 'Hide details' : 'Details'} onPress={() => setDetails((on) => !on)} />
        </View>
      </SafeAreaView>
    </BirdStage>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  wash: { top: '50%', bottom: 0 },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.m, paddingHorizontal: margin.screen + space.l },
  details: { alignSelf: 'stretch', padding: space.m, borderRadius: radius.tile, backgroundColor: color.surface, marginTop: space.s },
  footer: { paddingHorizontal: margin.screen, paddingBottom: space.s, gap: space.xs },
});
