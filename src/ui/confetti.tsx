import { useEffect } from 'react';
import { Animated, Easing, StyleSheet, useAnimatedValue, useWindowDimensions, View } from 'react-native';

import { useReducedMotion } from '@/components/motion';
import { type HueName, usePalette } from '@/ui/tokens';

/** Flat discs that drift in from the edges and settle: the app's way of saying well done. */
export function ConfettiDiscs({ width, height }: { width: number; height: number }) {
  const { hue } = usePalette();
  const settle = useAnimatedValue(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    // With Reduce Motion the discs are simply there, already settled.
    if (reduced) settle.setValue(1);
    else Animated.timing(settle, { toValue: 1, duration: 1400, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [settle, reduced]);
  const discs: { x: number; y: number; r: number; tone: HueName; from: [number, number] }[] = [
    { x: 0.42, y: 0.12, r: 30, tone: 'gold', from: [-40, -90] },
    { x: 0.86, y: 0.06, r: 22, tone: 'emerald', from: [80, -70] },
    { x: 0.95, y: 0.24, r: 46, tone: 'emerald', from: [120, -20] },
    { x: 0.03, y: 0.36, r: 18, tone: 'blue', from: [-80, 10] },
    { x: 0.2, y: 0.27, r: 9, tone: 'coral', from: [-60, -40] },
    { x: 0.78, y: 0.4, r: 12, tone: 'gold', from: [90, 20] },
    { x: 0.9, y: 0.8, r: 30, tone: 'coral', from: [130, 40] },
    { x: 0.93, y: 0.68, r: 26, tone: 'blue', from: [110, 50] },
    { x: 0.16, y: 0.86, r: 14, tone: 'emerald', from: [-70, 80] },
    { x: 0.82, y: 0.86, r: 10, tone: 'gold', from: [70, 90] },
  ];
  return (
    <View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      {discs.map((d, i) => (
        <Animated.View
          key={i}
          style={{
            position: 'absolute',
            left: d.x * width - d.r,
            top: d.y * height - d.r,
            width: d.r * 2,
            height: d.r * 2,
            borderRadius: d.r,
            backgroundColor: hue[d.tone].base,
            opacity: settle,
            transform: [
              { translateX: settle.interpolate({ inputRange: [0, 1], outputRange: [d.from[0], 0] }) },
              { translateY: settle.interpolate({ inputRange: [0, 1], outputRange: [d.from[1], 0] }) },
            ],
          }}
        />
      ))}
    </View>
  );
}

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
