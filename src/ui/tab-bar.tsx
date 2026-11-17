import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect } from 'react';
import { Animated, Pressable, StyleSheet, useAnimatedValue, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useReducedMotion } from '@/components/motion';
import { feel } from '@/ui/core';
import { color, outline } from '@/ui/tokens';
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
 */
export const tabPillTop = (insetBottom: number) => pillBottom(insetBottom) + HEIGHT + 2 * PAD + 2 * outline;

/** A small white pill floating above the content, icon over label; a pale capsule slides to the chosen tab. */
export function FloatingBar({ state, navigateToTab }: Pick<BottomTabBarProps, 'state' | 'navigateToTab'>) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const position = useAnimatedValue(state.index);

  useEffect(() => {
    if (reduced) position.setValue(state.index);
    else Animated.spring(position, { toValue: state.index, friction: 9, tension: 90, useNativeDriver: true }).start();
  }, [position, state.index, reduced]);

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: pillBottom(insets.bottom) }]}>
      <View style={styles.bar}>
        <Animated.View style={[styles.highlight, { transform: [{ translateX: Animated.multiply(position, SLOT) }] }]} />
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
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  bar: {
    flexDirection: 'row',
    padding: PAD,
    borderRadius: 999,
    backgroundColor: color.pill,
    borderWidth: outline,
    borderColor: color.pillLine,
    shadowColor: color.shadow,
    shadowOpacity: 0.1,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
  },
  highlight: { position: 'absolute', left: PAD, top: PAD, width: SLOT, height: HEIGHT, borderRadius: HEIGHT / 2, backgroundColor: color.pillOn },
  slot: { width: SLOT, height: HEIGHT, alignItems: 'center', justifyContent: 'center', gap: 2 },
  label: { fontSize: 12, lineHeight: 14, color: color.text, fontFamily: 'HankenGrotesk_500Medium' },
  labelOn: { fontFamily: 'HankenGrotesk_600SemiBold' },
});
