import { useEffect, useState } from 'react';
import { Animated, Easing, type StyleProp, useAnimatedValue, type ViewStyle } from 'react-native';

import { useReducedMotion } from '@/components/motion';
import { Hudhud, type HudhudPose } from '@/ui/hudhud';

/**
 * Hudhud with a little life: now and then it blinks, and with `arrive` it flies
 * in on two alternating wing-beat frames before settling into its pose. With
 * Reduce Motion on it simply stands in its pose.
 */
export function Bird({
  pose,
  size,
  arrive = false,
  from = 'above',
  style,
  label,
}: {
  pose: HudhudPose;
  size: number;
  arrive?: boolean;
  /** Where the flight starts. */
  from?: 'above' | 'left' | 'right';
  style?: StyleProp<ViewStyle>;
  label?: string;
}) {
  const reduced = useReducedMotion();
  const [flying, setFlying] = useState<HudhudPose | null>(arrive ? 'fly-up' : null);
  const [blinking, setBlinking] = useState(false);
  const flight = useAnimatedValue(arrive && !reduced ? 0 : 1);

  // The flight in: wing beats every 120 ms while it travels, then the pose.
  useEffect(() => {
    if (!arrive || reduced) {
      flight.setValue(1);
      return;
    }
    let beat = 0;
    const flap = setInterval(() => {
      beat += 1;
      setFlying(beat % 2 ? 'fly-down' : 'fly-up');
    }, 120);
    Animated.timing(flight, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(() => {
      clearInterval(flap);
      setFlying(null);
    });
    return () => clearInterval(flap);
  }, [arrive, reduced, flight]);

  // Idle life: a blink for a moment every few seconds.
  useEffect(() => {
    if (reduced || pose === 'sleep' || pose === 'blink') return;
    let timeout: ReturnType<typeof setTimeout>;
    const wait = setInterval(() => {
      setBlinking(true);
      timeout = setTimeout(() => setBlinking(false), 220);
    }, 4200 + Math.random() * 2000);
    return () => {
      clearInterval(wait);
      clearTimeout(timeout);
    };
  }, [pose, reduced]);

  const frame: HudhudPose = reduced ? pose : (flying ?? (blinking ? 'blink' : pose));
  const [dx, dy] = from === 'left' ? [-size * 2, -size * 0.6] : from === 'right' ? [size * 2, -size * 0.6] : [size * 0.4, -size * 1.6];
  return (
    <Animated.View
      accessible={!!label}
      accessibilityLabel={label}
      style={[
        {
          transform: [
            { translateX: flight.interpolate({ inputRange: [0, 1], outputRange: [dx, 0] }) },
            { translateY: flight.interpolate({ inputRange: [0, 1], outputRange: [dy, 0] }) },
          ],
          opacity: flight.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 1, 1] }),
        },
        style,
      ]}>
      <Hudhud pose={frame} size={size} />
    </Animated.View>
  );
}
