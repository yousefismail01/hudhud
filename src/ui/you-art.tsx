/**
 * The You page's art (owner's, 2026-12-01; originals in assets-src/you, sized by scripts/build-image-sizes.py):
 * the stat tiles' streak flame, noor sparkles and kept book, the goal's bullseye (its haze cleared to transparent),
 * the journey card's mountain, and the khatm banner's night scene. Decorative: the rows they sit in are labelled.
 */
import { type ImageStyle, type StyleProp } from 'react-native';

import { Picture } from '@/ui/picture';

const ART = {
  streak: require('../../assets/you/icon_streak.png'),
  noor: require('../../assets/you/icon_noor.png'),
  kept: require('../../assets/you/icon_kept.png'),
  goal: require('../../assets/you/icon_goal.png'),
  journey: require('../../assets/you/scene_journey.png'),
  khatm: require('../../assets/you/scene_khatm.png'),
} as const;

export type YouArtName = keyof typeof ART;

/** One of the You page's pictures, `size` points wide (the two scenes are 3:2, so two thirds as tall). */
export function YouArt({ name, size, style }: { name: YouArtName; size: number; style?: StyleProp<ImageStyle> }) {
  const height = name === 'journey' || name === 'khatm' ? Math.round((size * 2) / 3) : size;
  return <Picture source={ART[name]} accessible={false} contentFit="contain" style={[{ width: size, height }, style]} />;
}
