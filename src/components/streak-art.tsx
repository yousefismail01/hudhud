import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect, useMemo } from 'react';
import { Animated, Easing, StyleSheet, useAnimatedValue, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

import { T } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { dayKey, shiftDay } from '@/lib/strength';

/** A glowing flame, drawn rather than borrowed, that flickers gently. */
export function Flame({ size, lit = true }: { size: number; lit?: boolean }) {
  const flicker = useAnimatedValue(0);
  useEffect(() => {
    if (!lit) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(flicker, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(flicker, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [flicker, lit]);
  const outer = lit ? ['#FFE9A8', '#F2A93B', '#D7541F'] : ['#3A3A3D', '#2A2A2D', '#1F1F22'];
  return (
    <Animated.View
      style={{
        transformOrigin: 'bottom',
        transform: [
          { scaleY: flicker.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] }) },
          { rotate: flicker.interpolate({ inputRange: [0, 1], outputRange: ['-2deg', '2deg'] }) },
        ],
      }}>
      <Svg width={size} height={size} viewBox="0 0 120 120">
        <Defs>
          <RadialGradient id="flame-halo" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor="#F2A93B" stopOpacity={lit ? 0.4 : 0} />
            <Stop offset="1" stopColor="#F2A93B" stopOpacity={0} />
          </RadialGradient>
          <LinearGradient id="flame-outer" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={outer[0]} />
            <Stop offset="0.5" stopColor={outer[1]} />
            <Stop offset="1" stopColor={outer[2]} />
          </LinearGradient>
        </Defs>
        <Rect width={120} height={120} fill="url(#flame-halo)" />
        <Path
          d="M60 10C64 30 86 42 86 70C86 90 74 104 60 104C46 104 34 90 34 70C34 58 40 50 46 44C47 52 50 56 54 58C52 42 54 24 60 10z"
          fill="url(#flame-outer)"
        />
        <Path d="M60 62C66 70 72 76 72 86C72 96 66 102 60 102C54 102 48 96 48 86C48 76 54 70 60 62z" fill={lit ? '#FFF6D6' : '#3A3A3D'} />
      </Svg>
    </Animated.View>
  );
}

type WeekProps = {
  /** Days with at least one recitation, as day keys. */
  recited: ReadonlySet<string>;
  now: number;
  /** Active days, Sunday first; the others are rest days. */
  active: boolean[];
  /** Make today's dot spring in, for the moment a streak grows. */
  celebrate?: boolean;
};

const INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/** This week, Sunday first: a dot per day, filled once that day is recited. */
export function WeekStrip({ recited, now, active, celebrate }: WeekProps) {
  const theme = useTheme();
  const pop = useAnimatedValue(celebrate ? 0 : 1);
  useEffect(() => {
    if (celebrate) Animated.spring(pop, { toValue: 1, delay: 700, friction: 4, tension: 120, useNativeDriver: true }).start();
  }, [celebrate, pop]);
  const week = useMemo(() => {
    const todayKey = dayKey(now);
    const today = new Date(now).getDay();
    return INITIALS.map((initial, index) => ({
      initial,
      today: index === today,
      recited: recited.has(shiftDay(todayKey, index - today)),
      rest: active[index] === false,
    }));
  }, [recited, now, active]);

  return (
    <View style={styles.week} accessible accessibilityLabel={`${week.filter((d) => d.recited).length} days recited this week`}>
      {week.map((day, index) => (
        <View key={index} style={styles.day}>
          <T type="caption" bold={day.today} color={day.today ? 'text' : 'textSecondary'}>
            {day.initial}
          </T>
          <Animated.View
            style={[
              styles.dot,
              { backgroundColor: day.recited ? theme.flame : theme.card },
              day.today && !day.recited && { borderWidth: 1.5, borderColor: theme.text },
              day.rest && !day.recited && { opacity: 0.4 },
              day.today && { transform: [{ scale: pop }] },
            ]}>
            {day.recited && <SymbolView name="checkmark" size={12} tintColor="#2B1B00" />}
          </Animated.View>
        </View>
      ))}
    </View>
  );
}

/** A six-sided badge: gold when earned, a dark blank when not. */
export function Badge({ symbol, earned, size = 76 }: { symbol: string; earned: boolean; size?: number }) {
  const theme = useTheme();
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} viewBox="0 0 100 100" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="badge-gold" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#FFE9A8" />
            <Stop offset="0.5" stopColor="#E8B84A" />
            <Stop offset="1" stopColor="#9C6A12" />
          </LinearGradient>
        </Defs>
        <Path
          d="M50 4L88 26V74L50 96L12 74V26z"
          fill={earned ? 'url(#badge-gold)' : theme.card}
          stroke={earned ? '#FFF2CC' : theme.line}
          strokeWidth={2}
          strokeLinejoin="round"
        />
        <Path d="M50 14L79 31V69L50 86L21 69V31z" fill="none" stroke={earned ? '#7A5208' : theme.line} strokeWidth={1} opacity={0.6} />
      </Svg>
      <SymbolView name={symbol as SFSymbol} size={size * 0.34} tintColor={earned ? '#3B2600' : theme.textSecondary} />
    </View>
  );
}

const styles = StyleSheet.create({
  week: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 8, alignSelf: 'stretch' },
  day: { alignItems: 'center', gap: 6 },
  dot: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
});
