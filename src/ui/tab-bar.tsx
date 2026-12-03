import { GlassView } from 'expo-glass-effect';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect } from 'react';
import { Animated, Pressable, StyleSheet, useAnimatedValue, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { useReducedMotion } from '@/components/motion';
import { feel } from '@/ui/core';
import { useGlass } from '@/ui/glass';
import { NowReciting } from '@/ui/player-card';
import { color, outline, usePalette, useScheme, useLines, opacity, space } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/** Each tab's symbol, and its filled form for the tab in front (as the system tab bar draws the chosen one). */
const ICONS: Record<string, { symbol: SFSymbol; on: SFSymbol; label: string }> = {
  index: { symbol: 'house', on: 'house.fill', label: 'Today' },
  journey: { symbol: 'book.closed', on: 'book.closed.fill', label: 'Quran' },
  community: { symbol: 'person.2', on: 'person.2.fill', label: 'Community' },
  you: { symbol: 'person', on: 'person.fill', label: 'You' },
};
// Four slots: a 312-pt pill, slimmer than before (owner's notes, 2026-11-30), 31 pt each side on a 375-pt phone;
// "Community" fits a slot at the label's size (and shrinks rather than break at larger text).
const SLOT = 76;
const PAD = 4;
const HEIGHT = 48;
/** How far above the pill the fade behind it begins. */
const SCRIM_RISE = 16;

/** How far the pill sits above the bottom edge of the screen. */
const pillBottom = (insetBottom: number) => Math.max(insetBottom - 6, 10);
/**
 * The pill's top edge, measured up from the bottom of the screen: a tab screen
 * that wants something wholly above the pill (Today's card) keeps it above this.
 * The same in glass and solid: the glass pill keeps the solid one's (clear) border.
 */
export const tabPillTop = (insetBottom: number) => pillBottom(insetBottom) + HEIGHT + 2 * PAD + 2 * outline;

/** Whether this build and phone draw Liquid Glass at all (iOS 26, built with its SDK, the API really there). Fixed for the run. */
/**
 * A small pill floating above the content, icon over label; a pale capsule slides to the chosen tab.
 * Pressing the tab already in front takes its screen back to the top, as on any iPhone.
 * On iOS 26 its face is Liquid Glass (content passes beneath it, blurred); elsewhere, or with Reduce
 * Transparency, it is the solid white pill.
 */
export function FloatingBar({ state, navigateToTab, emitter }: Pick<BottomTabBarProps, 'state' | 'navigateToTab' | 'emitter'>) {
  const lines = useLines();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const glass = useGlass();
  const scheme = useScheme();
  const palette = usePalette();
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
              // As the system tab bar: the press is announced first (a tab already in front scrolls to its top,
              // `useScrollToTop`), then the tab changes. Felt only when it changes.
              const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (focused || event.defaultPrevented) return;
              feel.select();
              navigateToTab(route.key);
            }}
            style={({ pressed }) => [styles.slot, { opacity: pressed ? opacity.pressed : 1 }]}>
            <SymbolView accessible={false} name={focused ? icon.on : icon.symbol} size={20} weight="regular" tintColor={color.text} />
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
    <>
      {/* What scrolls under the pill fades into the canvas, so nothing peeks out beside the slimmer pill. */}
      <View pointerEvents="none" style={[styles.scrim, { height: tabPillTop(insets.bottom) + SCRIM_RISE }]}>
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id="tab-scrim" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={palette.color.canvas} stopOpacity={0} />
              <Stop offset="0.3" stopColor={palette.color.canvas} stopOpacity={1} />
              <Stop offset="1" stopColor={palette.color.canvas} stopOpacity={1} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill="url(#tab-scrim)" />
        </Svg>
      </View>
      {/* What is being recited, with its controls, on every tab (nothing while nothing is). */}
      <View pointerEvents="box-none" style={[styles.reciting, { bottom: tabPillTop(insets.bottom) + space.s }]}>
        <NowReciting />
      </View>
      {/* The container of the tabs: VoiceOver says "tab, 1 of 4" only inside a tab bar. */}
      <View pointerEvents="box-none" accessibilityRole="tablist" style={[styles.wrap, { bottom: pillBottom(insets.bottom) }]}>
        {glass ? (
          // The glass follows the app's theme (a fixed Light or Dark too), not only the phone's.
          <GlassView glassEffectStyle="regular" colorScheme={scheme} tintColor={color.pillGlass} isInteractive style={[styles.bar, styles.glass]}>
            {tabs}
          </GlassView>
        ) : (
          <View style={[styles.bar, [styles.solid, { borderColor: lines.pillLine }]]}>{tabs}</View>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  scrim: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  reciting: { position: 'absolute', left: space.l, right: space.l },
  bar: { flexDirection: 'row', padding: PAD, borderRadius: 999, borderWidth: outline },
  solid: {
    backgroundColor: color.pill,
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
  label: { fontSize: 11, lineHeight: 13, color: color.text, fontFamily: face.medium },
  labelOn: { fontFamily: face.semibold },
});
