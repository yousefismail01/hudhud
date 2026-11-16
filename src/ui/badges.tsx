import { Image } from 'react-native';

/**
 * The owner's milestone medals (see assets/milestones/README.md). They carry
 * no numbers or words: the award's title is set in type beside them.
 */
const MEDALS = {
  streak7: require('../../assets/milestones/badge_streak_7.png'),
  /** Drawn as the 30-day medal; it stands for the 40-day award, the middle of the streak ladder. */
  streak40: require('../../assets/milestones/badge_streak_30.png'),
  streak100: require('../../assets/milestones/badge_streak_100.png'),
  week: require('../../assets/milestones/badge_perfect_week.png'),
  surah1: require('../../assets/milestones/badge_first_surah.png'),
  juz1: require('../../assets/milestones/badge_first_juz.png'),
  khatm: require('../../assets/milestones/badge_khatm.png'),
} as const;

/** Whether an award (by its id in `awardsFor`) has a drawn medal. */
export function hasMedal(id: string): id is keyof typeof MEDALS {
  return id in MEDALS;
}

/** An award's drawn medal, full when earned and faded while waiting. Decorative: the tile names it. */
export function MedalArt({ id, earned, size }: { id: keyof typeof MEDALS; earned: boolean; size: number }) {
  return <Image source={MEDALS[id]} accessible={false} resizeMode="contain" style={{ width: size, height: size, opacity: earned ? 1 : 0.35 }} />;
}
