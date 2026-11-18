/**
 * The app's illustrations: one hero per kind of work, and the celebration and
 * streak pieces. The artwork is the owner's (see assets/art/README.md), drawn
 * in Hudhud's style with the light from the upper left. Words and Hudhud are
 * laid over it in the app, never baked in. Each role has a stable component
 * here (KindArt, StreakMark, FinishArt), so supplied art replaces a drawing in one place.
 */
import { useEffect, useId } from 'react';
import { Animated, type ColorValue, Image, type ImageStyle, type StyleProp, useAnimatedValue, View } from 'react-native';
import Svg, { Circle, Defs, Path, RadialGradient, Stop } from 'react-native-svg';

import { useReducedMotion } from '@/components/motion';
import type { TaskKind } from '@/lib/plan';
import { Bird } from '@/ui/bird';
import { Picture } from '@/ui/picture';
import { color, hue, type HueName, resolve, useScheme } from '@/ui/tokens';

const ART = {
  newMemorization: require('../../assets/art/new_memorization.png'),
  recentReview: require('../../assets/art/recent_review.png'),
  oldReview: require('../../assets/art/old_review.png'),
  rescue: require('../../assets/art/rescue.png'),
  lockIn: require('../../assets/art/lock_in.png'),
  /** A podium with an empty top face for Hudhud to stand on. */
  recitationComplete: require('../../assets/art/recitation_complete.png'),
  streakLit: require('../../assets/art/streak_lit.png'),
  streakUnlit: require('../../assets/art/streak_unlit.png'),
  /** For a streak-protection feature the app does not have: unused. */
  streakFreeze: require('../../assets/art/streak_freeze.png'),
  /** Fills the square share card; the count, title and Hudhud go on top. */
  streakCardBackground: require('../../assets/art/streak_card_background.png'),
  levelUpBadge: require('../../assets/art/level_up_badge.png'),
  /** An open blank-page mushaf on a rehal: reading (a khatm). */
  readingHero: require('../../assets/art/reading_hero.png'),
  /** A closed mushaf on a podium in a burst of confetti: a khatm complete. */
  khatmComplete: require('../../assets/art/khatm_complete.png'),
  /** The feather-spark large, in its ring and ribbon: the Streak screen's hero. */
  streakScreen: require('../../assets/art/streak_screen.png'),
} as const;

export type ArtName = keyof typeof ART;

/** The hero for each kind of task in the plan. */
export const workArt = { new: 'newMemorization', recent: 'recentReview', old: 'oldReview', rescue: 'rescue' } as const satisfies Record<
  'new' | 'recent' | 'old' | 'rescue',
  ArtName
>;

/** Reading (a khatm): the open mushaf on its rehal. */
export const readArt: ArtName = 'readingHero';

const WORDMARK = require('../../assets/images/wordmark.png');
const LOCKUP = require('../../assets/images/wordmark-light.png');

/**
 * The owner's wordmark, the name alone, for screens where Hudhud already
 * appears. It is one dark teal: on the dark theme it is struck in the
 * readable teal instead.
 */
export function Wordmark({ width = 116, fixed }: { width?: number; /** Always the dark teal, whatever the theme: on a share card's pale face. */ fixed?: boolean }) {
  const dark = useScheme() === 'dark' && !fixed;
  return (
    <Image
      source={WORDMARK}
      accessibilityRole="image"
      accessibilityLabel="Hudhud"
      resizeMode="contain"
      style={[{ width, height: width / (900 / 264) }, dark && { tintColor: hue.emerald.text }]}
    />
  );
}

/**
 * The lockup: Hudhud beside the name in cream, for a dark canvas. It carries
 * the bird, so only for screens with no other Hudhud on them.
 */
export function Lockup({ width = 160 }: { width?: number }) {
  return <Image source={LOCKUP} accessibilityRole="image" accessibilityLabel="Hudhud" resizeMode="contain" style={{ width, height: width / (600 / 224) }} />;
}

/** Decorative unless given a label. */
export function Art({ name, size = 200, label, style }: { name: ArtName; size?: number; label?: string; style?: StyleProp<ImageStyle> }) {
  return (
    <Picture
      source={ART[name]}
      accessible={!!label}
      accessibilityRole={label ? 'image' : undefined}
      accessibilityLabel={label}
      contentFit={name === 'streakCardBackground' ? 'cover' : 'contain'}
      style={[{ width: size, height: size }, style]}
    />
  );
}

/** The hero illustration for a kind of task. */
export function KindArt({ kind, size }: { kind: TaskKind; size: number }) {
  return <Art name={workArt[kind]} size={size} />;
}

/**
 * The streak mark, where the reference uses its lightning bolt: a golden
 * feather-spark when today is kept, the same shape in muted lavender when not.
 * The two cross-fade when the state changes.
 */
export function StreakMark({ size, lit = true }: { size: number; lit?: boolean }) {
  const reduced = useReducedMotion();
  const on = useAnimatedValue(lit ? 1 : 0);
  useEffect(() => {
    if (reduced) on.setValue(lit ? 1 : 0);
    else Animated.timing(on, { toValue: lit ? 1 : 0, duration: 420, useNativeDriver: true }).start();
  }, [lit, on, reduced]);
  return (
    <View style={{ width: size, height: size }} accessible={false}>
      <Animated.View style={{ position: 'absolute', opacity: on.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }}>
        <Art name="streakUnlit" size={size} />
      </Animated.View>
      <Animated.View style={{ opacity: on }}>
        <Art name="streakLit" size={size} />
      </Animated.View>
    </View>
  );
}

/** The streak mark under the name the reference's bolt had, so callers read naturally. */
export function Bolt({ size, lit = true }: { size: number; lit?: boolean }) {
  return <StreakMark size={size} lit={lit} />;
}

function useKey() {
  return `a${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
}

/** A soft round glow of light behind a celebrated object. */
export function Glow({ size, color: tint, strength = 0.7 }: { size: number; color: ColorValue; strength?: number }) {
  const k = useKey();
  const fill = resolve(tint, useScheme());
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessible={false}>
      <Defs>
        <RadialGradient id={`${k}g`} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={fill} stopOpacity={strength} />
          <Stop offset="0.6" stopColor={fill} stopOpacity={strength * 0.6} />
          <Stop offset="1" stopColor={fill} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Circle cx={50} cy={50} r={50} fill={`url(#${k}g)`} />
    </Svg>
  );
}

/** A four-point sparkle, for the corners of a celebration. */
export function Sparkle({ size, color: tint }: { size: number; color: ColorValue }) {
  const fill = resolve(tint, useScheme());
  return (
    <Svg width={size} height={size} viewBox="0 0 20 20" accessible={false}>
      <Path d="M10 0C11 6 14 9 20 10C14 11 11 14 10 20C9 14 6 11 0 10C6 9 9 6 10 0Z" fill={fill} />
    </Svg>
  );
}

/**
 * The finish: the podium in a soft glow, with Hudhud celebrating on its top
 * face. The bird takes the screen's one Hudhud slot ahead of any other.
 */
export function FinishArt({ size, glow = color.finishGlow, bird: withBird = true }: { size: number; tone?: HueName; glow?: ColorValue; /** False leaves the podium empty (a page out of view). */ bird?: boolean }) {
  const bird = size * 0.5;
  return (
    <View style={{ width: size, height: size, alignItems: 'center' }} accessible={false}>
      {/* The light stays inside the art's own square: a carousel page clips what spills out, and a cut-off glow shows as a box on the dark theme. */}
      <View style={{ position: 'absolute', top: 0, left: 0 }}>
        <Glow size={size} color={glow} strength={0.9} />
      </View>
      <View style={{ position: 'absolute', bottom: 0 }}>
        <Art name="recitationComplete" size={size * 0.86} />
      </View>
      {/* A small jump off the podium's top face: close enough to read as his, not floating over it. */}
      <View style={{ position: 'absolute', bottom: size * 0.29 }}>
        {withBird ? <Bird mood="celebrate" size={bird} priority={1} ground={false} /> : <View style={{ width: bird, height: bird }} />}
      </View>
      <View style={{ position: 'absolute', top: size * 0.12, left: size * 0.14 }}>
        <Sparkle size={size * 0.07} color={color.sparkGold} />
      </View>
      <View style={{ position: 'absolute', top: size * 0.3, right: size * 0.12 }}>
        <Sparkle size={size * 0.05} color={color.sparkTeal} />
      </View>
    </View>
  );
}
