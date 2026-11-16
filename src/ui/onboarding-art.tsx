import { Image, type ImageStyle, type StyleProp } from 'react-native';

/**
 * Artwork for the onboarding answer tiles and the "building your plan" page.
 * The owner's (see assets/onboarding/README.md), in Hudhud's style, with no
 * words in the images: labels belong to the tile around them.
 */
const TILES = {
  goalAll: require('../../assets/onboarding/goal_whole_quran.png'),
  goalParts: require('../../assets/onboarding/goal_certain_juz.png'),
  goalKeep: require('../../assets/onboarding/goal_keep_memorized.png'),
  motiveHabit: require('../../assets/onboarding/motive_build_habit.png'),
  motiveForgetting: require('../../assets/onboarding/motive_stop_forgetting.png'),
  motiveTeacher: require('../../assets/onboarding/motive_keep_up_teacher.png'),
  motiveDate: require('../../assets/onboarding/motive_finish_by_date.png'),
  /** Crescent and star. Stands for "Recite more in prayer", the nearest of the app's motives. */
  motivePrayer: require('../../assets/onboarding/motive_spiritual_connection.png'),
  // Supplied for motives the app does not ask about yet.
  motiveRamadan: require('../../assets/onboarding/motive_prepare_ramadan.png'),
  motiveConfident: require('../../assets/onboarding/motive_recite_confidently.png'),
  startNone: require('../../assets/onboarding/start_just_starting.png'),
  startSome: require('../../assets/onboarding/start_some.png'),
  startMost: require('../../assets/onboarding/start_most.png'),
  startAll: require('../../assets/onboarding/start_all.png'),
  // Supplied for a time-of-day question the app does not ask yet.
  timeMorning: require('../../assets/onboarding/time_morning.png'),
  timeAfternoon: require('../../assets/onboarding/time_afternoon.png'),
  timeEvening: require('../../assets/onboarding/time_evening.png'),
  timeNight: require('../../assets/onboarding/time_night.png'),
  buildingPlan: require('../../assets/onboarding/building_plan.png'),
} as const;

export type OnboardingArtName = keyof typeof TILES;

/** Tile art by the answer's stored value. The motives "weak" and "steady" have no supplied artwork yet. */
export const goalArt = { all: 'goalAll', parts: 'goalParts', keep: 'goalKeep' } as const satisfies Record<string, OnboardingArtName>;
export const motiveArt = {
  habit: 'motiveHabit',
  forgetting: 'motiveForgetting',
  teacher: 'motiveTeacher',
  date: 'motiveDate',
  prayer: 'motivePrayer',
} as const satisfies Record<string, OnboardingArtName>;
export const startArt = { none: 'startNone', some: 'startSome', most: 'startMost' } as const satisfies Record<string, OnboardingArtName>;

/** Always decorative: the tile's own label names the answer. Use one size for every tile in a grid. */
export function OnboardingArt({ name, size = 96, style }: { name: OnboardingArtName; size?: number; style?: StyleProp<ImageStyle> }) {
  return <Image source={TILES[name]} accessible={false} resizeMode="contain" style={[{ width: size, height: size }, style]} />;
}
