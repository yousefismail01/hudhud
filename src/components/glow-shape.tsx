import { useEffect } from 'react';
import { Animated, Easing, useAnimatedValue } from 'react-native';
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

import { type Hue, HUES } from '@/components/motion';

export type Tone = Hue;

/** The mihrab arch: the one large, glowing shape a screen is built around. */
export function GlowShape({ tone, size = 200 }: { tone: Tone; size?: number }) {
  const hue = HUES[tone];
  const colors = { top: hue.light, bottom: hue.deep, halo: hue.mid };
  const breathe = useAnimatedValue(0);
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, { toValue: 1, duration: 2600, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(breathe, { toValue: 0, duration: 2600, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [breathe]);

  return (
    <Animated.View
      accessible={false}
      style={{
        alignSelf: 'center',
        transform: [{ scale: breathe.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1.03] }) }],
      }}>
      <Svg width={size * 1.3} height={size} viewBox="0 0 260 200">
        <Defs>
          <RadialGradient id={`halo-${tone}`} cx="50%" cy="55%" r="50%">
            <Stop offset="0" stopColor={colors.halo} stopOpacity={0.35} />
            <Stop offset="1" stopColor={colors.halo} stopOpacity={0} />
          </RadialGradient>
          <LinearGradient id={`arch-${tone}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.top} />
            <Stop offset="1" stopColor={colors.bottom} />
          </LinearGradient>
        </Defs>
        <Rect width={260} height={200} fill={`url(#halo-${tone})`} />
        <Path d="M66 186V96C66 48 96 22 130 14C164 22 194 48 194 96V186z" fill={`url(#arch-${tone})`} />
      </Svg>
    </Animated.View>
  );
}
