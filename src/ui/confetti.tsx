import { useEffect } from 'react';
import { Animated, Easing, StyleSheet, useAnimatedValue, useWindowDimensions, View } from 'react-native';

import { useReducedMotion } from '@/components/motion';
import { type HueName, usePalette } from '@/ui/tokens';

const PIECES = 44;
const COLOURS: HueName[] = ['gold', 'emerald', 'blue', 'coral', 'violet'];
/** A fixed scatter (no Math.random: the same every time, and stable across renders). */
const scatter = (i: number, salt: number) => {
  const v = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * Confetti falling once over the whole screen, for the app's celebrations (the
 * day finished, a streak, a freeze earned, a new level, a khatm). Pieces fall
 * from above the top edge, drifting and turning, and are gone when it ends:
 * nothing is left over what the reciter reads. It runs on the native driver
 * from one clock, never catches a touch, and does not play with Reduce Motion.
 */
export function Confetti({ delay = 150 }: { delay?: number }) {
  const { hue } = usePalette();
  const { width, height } = useWindowDimensions();
  const fall = useAnimatedValue(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) return;
    const run = Animated.timing(fall, { toValue: 1, duration: 3200, delay, easing: Easing.linear, useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [fall, reduced, delay]);
  if (reduced) return null;
  return (
    <View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, styles.over]}>
      {Array.from({ length: PIECES }, (_, i) => {
        // Each piece has its own slice of the clock, so they do not fall as one sheet.
        const begin = scatter(i, 1) * 0.35;
        const end = Math.min(1, begin + 0.5 + scatter(i, 2) * 0.15);
        const size = 7 + Math.round(scatter(i, 3) * 7);
        const round = i % 3 === 0;
        const x = scatter(i, 4) * width;
        const drift = (scatter(i, 5) - 0.5) * 140;
        const turns = 2 + Math.round(scatter(i, 6) * 4);
        return (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              left: x,
              top: -24,
              width: size,
              height: round ? size : size * 1.7,
              borderRadius: round ? size / 2 : 2,
              backgroundColor: hue[COLOURS[i % COLOURS.length]].base,
              opacity: fall.interpolate({ inputRange: [0, begin, begin + 0.01, end - 0.08, end], outputRange: [0, 0, 1, 1, 0], extrapolate: 'clamp' }),
              transform: [
                { translateY: fall.interpolate({ inputRange: [begin, end], outputRange: [0, height + 48], extrapolate: 'clamp' }) },
                { translateX: fall.interpolate({ inputRange: [begin, (begin + end) / 2, end], outputRange: [0, drift, drift * 0.6], extrapolate: 'clamp' }) },
                { rotate: fall.interpolate({ inputRange: [begin, end], outputRange: ['0deg', `${turns * 180}deg`], extrapolate: 'clamp' }) },
                { rotateX: fall.interpolate({ inputRange: [begin, end], outputRange: ['0deg', `${turns * 240}deg`], extrapolate: 'clamp' }) },
              ],
            }}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  over: { overflow: 'hidden', zIndex: 10 },
});
