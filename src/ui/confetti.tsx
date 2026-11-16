import { useEffect } from 'react';
import { Animated, Easing, StyleSheet, useAnimatedValue, View } from 'react-native';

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
