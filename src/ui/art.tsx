import { Image, type ImageStyle, type StyleProp } from 'react-native';

/**
 * The app's illustrations: one hero per kind of work, and the celebration and
 * streak pieces. The artwork is the owner's (see assets/art/README.md), drawn
 * in Hudhud's style with the light from the upper left. Words and Hudhud are
 * laid over it in the app, never baked in.
 */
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
  streakFreeze: require('../../assets/art/streak_freeze.png'),
  /** Fills the square share card; the count, title and Hudhud go on top. */
  streakCardBackground: require('../../assets/art/streak_card_background.png'),
  levelUpBadge: require('../../assets/art/level_up_badge.png'),
} as const;

export type ArtName = keyof typeof ART;

/** The hero for each kind of task in the plan. */
export const workArt = { new: 'newMemorization', recent: 'recentReview', old: 'oldReview', rescue: 'rescue' } as const satisfies Record<
  'new' | 'recent' | 'old' | 'rescue',
  ArtName
>;

/** Decorative unless given a label. */
export function Art({ name, size = 200, label, style }: { name: ArtName; size?: number; label?: string; style?: StyleProp<ImageStyle> }) {
  return (
    <Image
      source={ART[name]}
      accessible={!!label}
      accessibilityRole={label ? 'image' : undefined}
      accessibilityLabel={label}
      resizeMode={name === 'streakCardBackground' ? 'cover' : 'contain'}
      style={[{ width: size, height: size }, style]}
    />
  );
}
