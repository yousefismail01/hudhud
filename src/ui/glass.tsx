/**
 * Liquid Glass where the phone draws it (iOS 26, built with its SDK), following the app's theme; the solid
 * pill face otherwise, and whenever the reciter has Reduce Transparency on. The tab bar and the mushaf's
 * floating controls use it, so they always match.
 */
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { type ReactNode, useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import { color, outline, useScheme, useLines } from '@/ui/tokens';

/** Whether this build and phone draw Liquid Glass at all. Fixed for the run. */
export const GLASS = Platform.OS === 'ios' && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

/** Liquid Glass unless the phone can't draw it or Reduce Transparency is on. */
export function useGlass(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    if (!GLASS) return;
    let live = true;
    AccessibilityInfo.isReduceTransparencyEnabled().then((on) => live && setReduce(on), () => {});
    const sub = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setReduce);
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return GLASS && !reduce;
}

/** A floating control's face: glass, or the solid pill. `round` is its corner radius. */
export function Glass({ round, style, children }: { round: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const lines = useLines();
  const glass = useGlass();
  const scheme = useScheme();
  return glass ? (
    <GlassView glassEffectStyle="regular" colorScheme={scheme} tintColor={color.pillGlass} isInteractive style={[{ borderRadius: round, borderCurve: 'continuous' }, style]}>
      {children}
    </GlassView>
  ) : (
    <View style={[styles.solid, { borderRadius: round, borderColor: lines.pillLine }, style]}>{children}</View>
  );
}

const styles = StyleSheet.create({
  solid: { backgroundColor: color.pill, borderWidth: outline, borderCurve: 'continuous' },
});
