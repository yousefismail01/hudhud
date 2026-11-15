import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, useAnimatedValue, View } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Stop } from 'react-native-svg';

import { T } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const SIZE = 268;
const STROKE = 26;
const RADIUS = (SIZE - STROKE) / 2 - 4;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const GAP_DEGREES = 14;
const MAX_PARTS = 4;

type DailyRingProps = {
  /** One entry per part of the day's plan, true when done. */
  parts: boolean[];
  /** What tapping the centre does, or nothing when there is nothing left. */
  onPress?: () => void;
};

/**
 * The day as one glowing ring, split into a segment per task. Segments draw
 * in as tasks are completed; the centre is the button that starts the next one.
 */
export function DailyRing({ parts: allParts, onPress }: DailyRingProps) {
  const parts = allParts.slice(0, MAX_PARTS);
  const theme = useTheme();
  const count = Math.max(parts.length, 1);
  const sweep = count === 1 ? 360 : 360 / count - GAP_DEGREES;
  const length = (CIRCUMFERENCE * sweep) / 360;

  // A plan never has more than MAX_PARTS core tasks, so the values are made once.
  const [fills] = useState(() =>
    Array.from({ length: MAX_PARTS }, (_, index) => new Animated.Value(parts[index] ? 1 : 0)),
  );
  const breathe = useAnimatedValue(0);

  useEffect(() => {
    parts.forEach((done, index) => {
      Animated.timing(fills[index], {
        toValue: done ? 1 : 0,
        duration: 900,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }).start();
    });
  }, [parts, fills]);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, { toValue: 1, duration: 2200, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(breathe, { toValue: 0, duration: 2200, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [breathe]);

  const done = parts.filter(Boolean).length;
  const allDone = parts.length > 0 && done === parts.length;
  const label = parts.length === 0 ? 'Rest' : allDone ? 'Done' : done === 0 ? 'Begin' : 'Continue';

  return (
    <View style={styles.wrap}>
      <Svg width={SIZE} height={SIZE} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="ring" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={theme.accentBright} />
            <Stop offset="0.55" stopColor={theme.accent} />
            <Stop offset="1" stopColor={theme.gold} />
          </LinearGradient>
        </Defs>
        <Circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" stroke={theme.card} strokeWidth={STROKE} />
        {parts.map((_, index) => {
          const rotation = -90 + (count === 1 ? 0 : GAP_DEGREES / 2) + (360 / count) * index;
          return (
            <G key={index} rotation={rotation} origin={`${SIZE / 2}, ${SIZE / 2}`}>
              <Circle
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={RADIUS}
                fill="none"
                stroke="url(#ring)"
                strokeWidth={STROKE}
                strokeLinecap="round"
                strokeDasharray={`${length} ${CIRCUMFERENCE}`}
                opacity={0.22}
              />
              <AnimatedCircle
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={RADIUS}
                fill="none"
                stroke="url(#ring)"
                strokeWidth={STROKE}
                strokeLinecap="round"
                strokeDasharray={`${length} ${CIRCUMFERENCE}`}
                strokeDashoffset={fills[index].interpolate({ inputRange: [0, 1], outputRange: [length, 0] })}
                opacity={fills[index].interpolate({ inputRange: [0, 0.02, 1], outputRange: [0, 1, 1] })}
              />
            </G>
          );
        })}
      </Svg>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}. ${done} of ${parts.length} done today.`}
        disabled={!onPress}
        onPress={onPress}
        hitSlop={30}
        style={styles.centre}>
        <Animated.View
          style={[
            styles.button,
            { backgroundColor: onPress ? theme.pill : theme.fill },
            onPress && { transform: [{ scale: breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }] },
          ]}>
          <SymbolView
            name={allDone ? 'checkmark' : parts.length === 0 ? 'moon.fill' : 'plus'}
            size={22}
            tintColor={onPress ? theme.onPill : theme.textSecondary}
          />
        </Animated.View>
        <T bold>{label}</T>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  centre: { alignItems: 'center', gap: 10 },
  button: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
});
