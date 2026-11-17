import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Platform, Pressable, StyleSheet, useAnimatedValue, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useReducedMotion } from '@/components/motion';
import { feel } from '@/ui/core';
import { color, outline, useScheme } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const ICONS: Record<string, { symbol: SFSymbol; label: string }> = {
  index: { symbol: 'house', label: 'Today' },
  journey: { symbol: 'book.closed', label: 'Quran' },
  community: { symbol: 'person.2', label: 'Community' },
  you: { symbol: 'person', label: 'You' },
};
// Four slots: a 342-pt pill, which leaves a 375-pt phone (iPhone SE) 16 pt each side; "Community" fits a slot at the label's size.
const SLOT = 82;
const PAD = 5;
const HEIGHT = 56;

/** How far the pill sits above the bottom edge of the screen. */
const pillBottom = (insetBottom: number) => Math.max(insetBottom - 6, 10);
/**
 * The pill's top edge, measured up from the bottom of the screen: a tab screen
 * that wants something wholly above the pill (Today's card) keeps it above this.
 * The same in glass and solid: the glass pill keeps the solid one's (clear) border.
 */
export const tabPillTop = (insetBottom: number) => pillBottom(insetBottom) + HEIGHT + 2 * PAD + 2 * outline;

/** Whether this build and phone draw Liquid Glass at all (iOS 26, built with its SDK, the API really there). Fixed for the run. */
const GLASS = Platform.OS === 'ios' && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

/** Liquid Glass unless the phone can't draw it or the reciter turned on Reduce Transparency (then the solid pill, exactly as before). */
function useGlass(): boolean {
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

/**
 * A small pill floating above the content, icon over label; a pale capsule slides to the chosen tab.
 * On iOS 26 its face is Liquid Glass (content passes beneath it, blurred); elsewhere, or with Reduce
 * Transparency, it is the solid white pill.
 */
export function FloatingBar({ state, navigateToTab }: Pick<BottomTabBarProps, 'state' | 'navigateToTab'>) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const glass = useGlass();
  const scheme = useScheme();
  const position = useAnimatedValue(state.index);

  useEffect(() => {
    if (reduced) position.setValue(state.index);
    else Animated.spring(position, { toValue: state.index, friction: 9, tension: 90, useNativeDriver: true }).start();
  }, [position, state.index, reduced]);

  const tabs = (
    <>
      <Animated.View
        style={[styles.highlight, glass && styles.highlightGlass, { transform: [{ translateX: Animated.multiply(position, SLOT) }] }]}
      />
      {state.routes.map((route, index) => {
        const icon = ICONS[route.name];
        if (!icon) return null;
        const focused = state.index === index;
        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityLabel={icon.label}
            accessibilityState={{ selected: focused }}
            onPress={() => {
              feel.select();
              navigateToTab(route.key);
            }}
            style={({ pressed }) => [styles.slot, { opacity: pressed ? 0.55 : 1 }]}>
            <SymbolView accessible={false} name={icon.symbol} size={22} weight={focused ? 'semibold' : 'regular'} tintColor={color.text} />
            {/* One line in its slot at any text size: "Community" shrinks rather than break in two. */}
            <Txt variant="caption" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[styles.label, focused && styles.labelOn]}>
              {icon.label}
            </Txt>
          </Pressable>
        );
      })}
    </>
  );

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: pillBottom(insets.bottom) }]}>
      {glass ? (
        // The glass follows the app's theme (a fixed Light or Dark too), not only the phone's.
        <GlassView glassEffectStyle="regular" colorScheme={scheme} tintColor={color.pillGlass} isInteractive style={[styles.bar, styles.glass]}>
          {tabs}
        </GlassView>
      ) : (
        <View style={[styles.bar, styles.solid]}>{tabs}</View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  bar: { flexDirection: 'row', padding: PAD, borderRadius: 999, borderWidth: outline },
  solid: {
    backgroundColor: color.pill,
    borderColor: color.pillLine,
    shadowColor: color.shadow,
    shadowOpacity: 0.1,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
  },
  // The glass draws its own edge and shadow; the border stays (clear) so the pill is the same size.
  glass: { borderColor: 'transparent', borderRadius: HEIGHT / 2 + PAD + outline },
  highlight: { position: 'absolute', left: PAD, top: PAD, width: SLOT, height: HEIGHT, borderRadius: HEIGHT / 2, backgroundColor: color.pillOn },
  highlightGlass: { backgroundColor: color.pillGlassOn },
  slot: { width: SLOT, height: HEIGHT, alignItems: 'center', justifyContent: 'center', gap: 2 },
  label: { fontSize: 12, lineHeight: 14, color: color.text, fontFamily: 'HankenGrotesk_500Medium' },
  labelOn: { fontFamily: 'HankenGrotesk_600SemiBold' },
});
