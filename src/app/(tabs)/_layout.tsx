import { type BottomTabBarProps, Tabs } from 'expo-router/js-tabs';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect } from 'react';
import { Animated, Pressable, StyleSheet, useAnimatedValue, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { useTheme } from '@/hooks/use-theme';

const ICONS: Record<string, { symbol: SFSymbol; label: string }> = {
  index: { symbol: 'plus', label: 'Today' },
  journey: { symbol: 'point.bottomleft.forward.to.point.topright.scurvepath', label: 'Journey' },
  awards: { symbol: 'rosette', label: 'Awards' },
};
const SLOT = 64;
const PAD = 5;

/** A pill that floats above the content. The highlight slides to the chosen tab. */
function FloatingBar({ state, navigateToTab }: BottomTabBarProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const position = useAnimatedValue(state.index);

  useEffect(() => {
    Animated.spring(position, { toValue: state.index, friction: 8, tension: 90, useNativeDriver: true }).start();
  }, [position, state.index]);

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: Math.max(insets.bottom, 12) + 4 }]}>
      <View style={[styles.bar, { backgroundColor: theme.card, borderColor: theme.line }]}>
        <Animated.View
          style={[
            styles.highlight,
            { backgroundColor: theme.fill, borderColor: theme.line, transform: [{ translateX: Animated.multiply(position, SLOT) }] },
          ]}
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
              onPress={() => navigateToTab(route.key)}
              style={styles.slot}>
              {route.name === 'index' ? (
                // Today is the arch, the app's own mark.
                <Svg width={22} height={22} viewBox="0 0 100 100">
                  <Path
                    d="M20 92V46C20 24 35 11 50 7C65 11 80 24 80 46V92z"
                    fill={focused ? theme.text : 'none'}
                    stroke={focused ? theme.text : theme.textSecondary}
                    strokeWidth={8}
                    strokeLinejoin="round"
                  />
                </Svg>
              ) : (
                <SymbolView name={icon.symbol} size={22} tintColor={focused ? theme.text : theme.textSecondary} />
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  const theme = useTheme();
  return (
    <Tabs
      tabBar={(props) => <FloatingBar {...props} />}
      screenOptions={{ headerShown: false, animation: 'fade', sceneStyle: { backgroundColor: theme.background } }}>
      <Tabs.Screen name="index" />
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
    borderRadius: 32,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000000',
    shadowOpacity: 0.5,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
  },
  highlight: {
    position: 'absolute',
    left: PAD,
    top: PAD,
    width: SLOT,
    height: 48,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
  },
  slot: { width: SLOT, height: 48, alignItems: 'center', justifyContent: 'center' },
});
