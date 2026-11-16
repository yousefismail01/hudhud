import { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  View,
  type ImageSourcePropType,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

/**
 * Hudhud, the app's helper: a hoopoe, after the hudhud in Surah An-Naml. The
 * artwork and motion table are the owner's kit (see assets/mascot/README.md);
 * one still image per pose, brought to life with a bob, a blink and a wing beat.
 * Keep it secondary to the recitation on screen.
 */
export type HudhudMood =
  | 'idle'
  | 'wave'
  | 'thinking'
  | 'encourage'
  | 'celebrate'
  | 'sleep'
  | 'fly'
  | 'reciting'
  | 'listening'
  | 'surprised'
  | 'determined'
  | 'proud'
  | 'comfort'
  | 'guide'
  | 'laugh';

type HudhudFrame =
  | 'idle'
  | 'blink'
  | 'wave'
  | 'thinking'
  | 'encourage'
  | 'celebrate'
  | 'sleep'
  | 'fly_up'
  | 'fly_down'
  | 'reciting'
  | 'listening'
  | 'surprised'
  | 'determined'
  | 'proud'
  | 'comfort'
  | 'guide'
  | 'laugh';

export interface HudhudProps {
  mood?: HudhudMood;
  size?: number;
  /** Override iOS Reduce Motion. Omit to respect the system setting. */
  reduceMotion?: boolean;
  /** Pass null where the bird only decorates, so VoiceOver skips it. */
  accessibilityLabel?: string | null;
  style?: StyleProp<ViewStyle>;
}

const frames: Record<HudhudFrame, ImageSourcePropType> = {
  idle: require('../../assets/mascot/idle.png'),
  blink: require('../../assets/mascot/blink.png'),
  wave: require('../../assets/mascot/wave.png'),
  thinking: require('../../assets/mascot/thinking.png'),
  encourage: require('../../assets/mascot/encourage.png'),
  celebrate: require('../../assets/mascot/celebrate.png'),
  sleep: require('../../assets/mascot/sleep.png'),
  fly_up: require('../../assets/mascot/fly_up.png'),
  fly_down: require('../../assets/mascot/fly_down.png'),
  reciting: require('../../assets/mascot/reciting.png'),
  listening: require('../../assets/mascot/listening.png'),
  surprised: require('../../assets/mascot/surprised.png'),
  determined: require('../../assets/mascot/determined.png'),
  proud: require('../../assets/mascot/proud.png'),
  comfort: require('../../assets/mascot/comfort.png'),
  guide: require('../../assets/mascot/guide.png'),
  laugh: require('../../assets/mascot/laugh.png'),
};

const motion: Record<
  HudhudMood,
  { vertical: number; rotation: number; scale: number; halfCycleMs: number }
> = {
  idle: { vertical: -3, rotation: 1, scale: 1.018, halfCycleMs: 1500 },
  wave: { vertical: -5, rotation: -4, scale: 1.025, halfCycleMs: 560 },
  thinking: { vertical: -2, rotation: -5, scale: 1.01, halfCycleMs: 1200 },
  encourage: { vertical: -7, rotation: 3, scale: 1.035, halfCycleMs: 640 },
  celebrate: { vertical: -13, rotation: 6, scale: 1.06, halfCycleMs: 360 },
  sleep: { vertical: -2, rotation: -2, scale: 1.012, halfCycleMs: 1900 },
  fly: { vertical: -10, rotation: 3, scale: 1.025, halfCycleMs: 340 },
  reciting: { vertical: -2, rotation: 1, scale: 1.01, halfCycleMs: 850 },
  listening: { vertical: -2, rotation: -2, scale: 1.01, halfCycleMs: 1100 },
  surprised: { vertical: -8, rotation: 4, scale: 1.045, halfCycleMs: 450 },
  determined: { vertical: -5, rotation: 2, scale: 1.015, halfCycleMs: 700 },
  proud: { vertical: -3, rotation: -2, scale: 1.025, halfCycleMs: 1200 },
  comfort: { vertical: -2, rotation: -3, scale: 1.01, halfCycleMs: 1500 },
  guide: { vertical: -5, rotation: 4, scale: 1.02, halfCycleMs: 700 },
  laugh: { vertical: -8, rotation: 5, scale: 1.04, halfCycleMs: 500 },
};

const restingFrame: Record<HudhudMood, HudhudFrame> = {
  idle: 'idle',
  wave: 'wave',
  thinking: 'thinking',
  encourage: 'encourage',
  celebrate: 'celebrate',
  sleep: 'sleep',
  fly: 'fly_up',
  reciting: 'reciting',
  listening: 'listening',
  surprised: 'surprised',
  determined: 'determined',
  proud: 'proud',
  comfort: 'comfort',
  guide: 'guide',
  laugh: 'laugh',
};

export function Hudhud({
  mood = 'idle',
  size = 120,
  reduceMotion,
  accessibilityLabel = 'Hudhud, your Hifz companion',
  style,
}: HudhudProps) {
  // The second frame of a two-frame mood: the blink, or the down-beat of the wings.
  const [alternate, setAlternate] = useState(false);
  const [systemReducedMotion, setSystemReducedMotion] = useState(false);
  const [progress] = useState(() => new Animated.Value(0));
  const shouldReduceMotion = reduceMotion ?? systemReducedMotion;

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (active) setSystemReducedMotion(enabled);
    });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setSystemReducedMotion);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (shouldReduceMotion) return;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let interval: ReturnType<typeof setInterval> | undefined;
    if (mood === 'idle') {
      interval = setInterval(() => {
        setAlternate(true);
        timeout = setTimeout(() => setAlternate(false), 155);
      }, 3700);
    }
    if (mood === 'fly') {
      interval = setInterval(() => setAlternate((previous) => !previous), 225);
    }
    return () => {
      if (interval) clearInterval(interval);
      if (timeout) clearTimeout(timeout);
      setAlternate(false);
    };
  }, [mood, shouldReduceMotion]);

  useEffect(() => {
    progress.stopAnimation();
    progress.setValue(0);
    if (shouldReduceMotion) return;
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(progress, {
          toValue: 1,
          duration: motion[mood].halfCycleMs,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(progress, {
          toValue: 0,
          duration: motion[mood].halfCycleMs,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [mood, progress, shouldReduceMotion]);

  const settings = motion[mood];
  const moving = alternate && !shouldReduceMotion;
  const frame: HudhudFrame = moving && mood === 'idle' ? 'blink' : moving && mood === 'fly' ? 'fly_down' : restingFrame[mood];
  const transform = [
    { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [0, settings.vertical] }) },
    { rotate: progress.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${settings.rotation}deg`] }) },
    { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [1, settings.scale] }) },
  ];

  return (
    <View
      accessible={accessibilityLabel !== null}
      accessibilityRole={accessibilityLabel !== null ? 'image' : undefined}
      accessibilityLabel={accessibilityLabel ?? undefined}
      style={[{ width: size, height: size }, style]}>
      <Animated.Image source={frames[frame]} resizeMode="contain" style={{ width: size, height: size, transform }} />
    </View>
  );
}
