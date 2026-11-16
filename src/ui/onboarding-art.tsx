import type { ReactElement } from 'react';
import { Image, type ImageStyle, type StyleProp, View } from 'react-native';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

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
  // The time-of-day question (timeNight is spare).
  timeMorning: require('../../assets/onboarding/time_morning.png'),
  timeAfternoon: require('../../assets/onboarding/time_afternoon.png'),
  timeEvening: require('../../assets/onboarding/time_evening.png'),
  timeNight: require('../../assets/onboarding/time_night.png'),
  buildingPlan: require('../../assets/onboarding/building_plan.png'),
} as const;

/** The supplied art's palette, sampled from the PNGs, for the few pieces still drawn here. */
const P = {
  teal: '#07B3A2',
  tealLit: '#15CAB4',
  tealDeep: '#015D5B',
  tealMid: '#088679',
  cream: '#FAE7CE',
  creamShade: '#DFCFAC',
  gold: '#F3AE13',
  goldLit: '#FBC329',
  goldDeep: '#C8740A',
  coral: '#F96147',
};

/**
 * Drawn stand-ins, in the supplied art's flat layered style and upper-left
 * light, for answers that have no artwork yet. Replace each with a PNG in
 * TILES when one is supplied (listed in docs/REFERENCE_BRILLIANT.md).
 */
const DRAWN: Record<string, () => ReactElement> = {
  /** "Fix my weak spots": an open mushaf with a gold patch stitched over one page. */
  motiveWeak: () => (
    <G>
      <Path d="M12 36 Q31 28 50 35 Q69 28 88 36 V84 Q69 77 50 84 Q31 77 12 84 Z" fill={P.tealDeep} transform="translate(0 4)" />
      <Path d="M12 36 Q31 28 50 35 Q69 28 88 36 V84 Q69 77 50 84 Q31 77 12 84 Z" fill={P.teal} />
      <Path d="M16 34 Q32 27 50 33 V80 Q32 74 16 80 Z" fill={P.creamShade} />
      <Path d="M16 32 Q32 25 50 31 V78 Q32 72 16 78 Z" fill={P.cream} />
      <Path d="M84 34 Q68 27 50 33 V80 Q68 74 84 80 Z" fill={P.creamShade} />
      <Path d="M84 32 Q68 25 50 31 V78 Q68 72 84 78 Z" fill={P.cream} />
      {[42, 50, 58, 66].map((y) => (
        <Path key={y} d={`M22 ${y - 4} Q32 ${y - 8} 44 ${y - 4}`} stroke={P.creamShade} strokeWidth={2.4} strokeLinecap="round" fill="none" />
      ))}
      <G transform="rotate(-10 67 54)">
        <Rect x={55} y={45} width={24} height={22} rx={5} fill={P.goldDeep} />
        <Rect x={55} y={42} width={24} height={22} rx={5} fill={P.gold} />
        <Rect x={57} y={44} width={11} height={6} rx={3} fill={P.goldLit} />
        {[0, 1, 2].map((i) => (
          <Path key={i} d={`M${59 + i * 7} 50 l4 4 M${63 + i * 7} 50 l-4 4`} stroke="#FFFFFF" strokeWidth={1.8} strokeLinecap="round" />
        ))}
        {[0, 1, 2].map((i) => (
          <Path key={`b${i}`} d={`M${59 + i * 7} 57 l4 4 M${63 + i * 7} 57 l-4 4`} stroke="#FFFFFF" strokeWidth={1.8} strokeLinecap="round" />
        ))}
      </G>
      <Path d="M84 12 Q85.5 18.5 92 20 Q85.5 21.5 84 28 Q82.5 21.5 76 20 Q82.5 18.5 84 12 Z" fill={P.goldLit} />
    </G>
  ),
  /** "Go at a pace I can keep": a dial with its needle resting in the gentle part. */
  motiveSteady: () => (
    <G>
      <Path d="M10 70 A40 40 0 0 1 90 70 Z" fill={P.tealDeep} transform="translate(0 5)" />
      <Path d="M10 70 A40 40 0 0 1 90 70 Z" fill={P.teal} />
      <Path d="M20 70 A30 30 0 0 1 80 70 Z" fill={P.cream} />
      <Path d="M20 70 A30 30 0 0 1 35 44 L42 55 A17 17 0 0 0 33 70 Z" fill={P.tealLit} />
      <Path d="M35 44 A30 30 0 0 1 65 44 L58 55 A17 17 0 0 0 42 55 Z" fill={P.gold} />
      <Path d="M65 44 A30 30 0 0 1 80 70 L67 70 A17 17 0 0 0 58 55 Z" fill={P.coral} opacity={0.85} />
      <Path d="M50 70 L33 51" stroke={P.tealDeep} strokeWidth={5} strokeLinecap="round" />
      <Circle cx={50} cy={70} r={7} fill={P.goldDeep} />
      <Circle cx={50} cy={69} r={6} fill={P.goldLit} />
      <Rect x={14} y={74} width={72} height={9} rx={4.5} fill={P.tealDeep} />
      <Rect x={14} y={72} width={72} height={8} rx={4} fill={P.tealMid} />
    </G>
  ),
  /** "From the end": a mushaf with an arrow turning back from its last pages. */
  orderEnd: () => (
    <G>
      <Rect x={26} y={26} width={48} height={60} rx={6} fill={P.tealDeep} transform="translate(4 4)" />
      <Rect x={26} y={26} width={48} height={60} rx={6} fill={P.teal} />
      <Rect x={30} y={78} width={44} height={6} rx={2} fill={P.cream} />
      <Path d="M50 40 l4 6 7 1 -5 5 1 7 -7 -3 -7 3 1 -7 -5 -5 7 -1 Z" fill={P.gold} />
      <Path d="M82 34 Q94 54 80 72 Q66 88 44 84" stroke={P.goldDeep} strokeWidth={9} strokeLinecap="round" fill="none" transform="translate(1 2)" />
      <Path d="M82 34 Q94 54 80 72 Q66 88 44 84" stroke={P.goldLit} strokeWidth={8} strokeLinecap="round" fill="none" />
      <Path d="M46 74 L34 84 L47 93 Z" fill={P.gold} />
    </G>
  ),
  /** "Another time": a clock in the time tiles' coin (gold rim, teal ring), until one is drawn. */
  timeOther: () => (
    // Scaled to the supplied coins, which fill about three fifths of their box.
    <G transform="translate(50 50) scale(0.74) translate(-50 -50)">
      <Circle cx={51} cy={53} r={40} fill={P.goldDeep} />
      <Circle cx={50} cy={50} r={40} fill={P.gold} />
      <Circle cx={50} cy={50} r={33} fill={P.tealDeep} />
      <Circle cx={50} cy={50} r={28} fill={P.cream} />
      {[0, 90, 180, 270].map((deg) => (
        <Rect key={deg} x={48.5} y={25} width={3} height={6} rx={1.5} fill={P.tealMid} transform={`rotate(${deg} 50 50)`} />
      ))}
      <Path d="M50 50 V33" stroke={P.tealDeep} strokeWidth={5} strokeLinecap="round" />
      <Path d="M50 50 L62 57" stroke={P.coral} strokeWidth={5} strokeLinecap="round" />
      <Circle cx={50} cy={50} r={4.5} fill={P.goldLit} />
    </G>
  ),
  /** "From the beginning": a mushaf with an arrow setting out from its first pages. */
  orderStart: () => (
    <G>
      <Rect x={26} y={26} width={48} height={60} rx={6} fill={P.tealDeep} transform="translate(4 4)" />
      <Rect x={26} y={26} width={48} height={60} rx={6} fill={P.teal} />
      <Rect x={30} y={78} width={44} height={6} rx={2} fill={P.cream} />
      <Path d="M50 40 l4 6 7 1 -5 5 1 7 -7 -3 -7 3 1 -7 -5 -5 7 -1 Z" fill={P.gold} />
      <Rect x={60} y={20} width={6} height={16} fill={P.coral} />
      <Path d="M14 62 H76" stroke={P.goldDeep} strokeWidth={9} strokeLinecap="round" transform="translate(1 2)" />
      <Path d="M14 62 H76" stroke={P.goldLit} strokeWidth={8} strokeLinecap="round" />
      <Path d="M74 51 L90 62 L74 73 Z" fill={P.gold} />
    </G>
  ),
};

export type OnboardingArtName = keyof typeof TILES | 'motiveWeak' | 'motiveSteady' | 'orderEnd' | 'orderStart' | 'timeOther';

/** Tile art by the answer's stored value. */
export const goalArt = { all: 'goalAll', parts: 'goalParts', keep: 'goalKeep' } as const satisfies Record<string, OnboardingArtName>;
export const motiveArt = {
  habit: 'motiveHabit',
  forgetting: 'motiveForgetting',
  weak: 'motiveWeak',
  prayer: 'motivePrayer',
  teacher: 'motiveTeacher',
  date: 'motiveDate',
  steady: 'motiveSteady',
} as const satisfies Record<string, OnboardingArtName>;
export const startArt = { none: 'startNone', some: 'startSome', most: 'startMost' } as const satisfies Record<string, OnboardingArtName>;
export const orderArt = { end: 'orderEnd', start: 'orderStart' } as const satisfies Record<string, OnboardingArtName>;
/** The time-of-day answers (lib/reminders `DayPart`): sunrise, high sun, sunset, and a drawn clock. */
export const timeArt = { fajr: 'timeMorning', midday: 'timeAfternoon', evening: 'timeEvening', other: 'timeOther' } as const satisfies Record<string, OnboardingArtName>;

/** Always decorative: the tile's own label names the answer. Use one size for every tile in a grid. */
export function OnboardingArt({ name, size = 96, style }: { name: OnboardingArtName; size?: number; style?: StyleProp<ImageStyle> }) {
  const drawn = DRAWN[name];
  if (drawn) {
    return (
      <View accessible={false} importantForAccessibility="no-hide-descendants" style={[{ width: size, height: size }, style]}>
        <Svg width={size} height={size} viewBox="0 0 100 100">
          {drawn()}
        </Svg>
      </View>
    );
  }
  return <Image source={TILES[name as keyof typeof TILES]} accessible={false} resizeMode="contain" style={[{ width: size, height: size }, style]} />;
}
