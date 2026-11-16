import { type BottomTabBarProps, Tabs } from 'expo-router/js-tabs';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect } from 'react';
import { Animated, Pressable, StyleSheet, useAnimatedValue, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { feel } from '@/ui/core';
import { color, hue } from '@/ui/tokens';

const ICONS: Record<string, { symbol: SFSymbol; label: string }> = {
  index: { symbol: 'plus', label: 'Today' },
  history: { symbol: 'calendar', label: 'History' },
  friends: { symbol: 'person.2', label: 'Friends' },
  journey: { symbol: 'point.bottomleft.forward.to.point.topright.scurvepath', label: 'Journey' },
  awards: { symbol: 'rosette', label: 'Awards' },
};
// Five slots: 5 × 64 + padding = 330pt, inside a 393pt screen with margin; each slot stays above 44pt.
const SLOT = 64;
const PAD = 5;

/** A dark pill that floats above the content. A lighter pill slides to the chosen tab. */
function FloatingBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const position = useAnimatedValue(state.index);

  useEffect(() => {
    Animated.spring(position, { toValue: state.index, friction: 9, tension: 90, useNativeDriver: true }).start();
  }, [position, state.index]);

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: Math.max(insets.bottom, 12) + 4 }]}>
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
              style={styles.slot}>
              {route.name === 'index' ? (
                // The way in to reciting: a plus drawn in the four task colours.
                <Svg width={24} height={24} viewBox="0 0 24 24">
                  <Path d="M12 3V12" stroke={hue.blue.base} strokeWidth={2} strokeLinecap="round" />
                  <Path d="M12 12V21" stroke={hue.coral.base} strokeWidth={2} strokeLinecap="round" />
                  <Path d="M3 12H12" stroke={hue.emerald.base} strokeWidth={2} strokeLinecap="round" />
                  <Path d="M12 12H21" stroke={hue.gold.base} strokeWidth={2} strokeLinecap="round" />
                </Svg>
              ) : (
                <SymbolView name={icon.symbol} size={22} weight="light" tintColor={focused ? color.text : color.muted} />
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <FloatingBar {...props} />}
      screenOptions={{ headerShown: false, animation: 'fade', sceneStyle: { backgroundColor: color.canvas } }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="history" />
      <Tabs.Screen name="friends" />
      <Tabs.Screen name="journey" />
      <Tabs.Screen name="awards" />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  bar: {
    flexDirection: 'row',
    padding: PAD,
    borderRadius: 999,
    backgroundColor: '#181818',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.hairline,
  },
  highlight: { position: 'absolute', left: PAD, top: PAD, width: SLOT, height: 52, borderRadius: 26, backgroundColor: '#2C2C2C' },
  slot: { width: SLOT, height: 52, alignItems: 'center', justifyContent: 'center' },
});
