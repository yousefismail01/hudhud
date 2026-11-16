import { Image, type ImageStyle, type StyleProp, StyleSheet, View } from 'react-native';

import { color } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * Artwork for the Quran catalogue and the You profile. The owner's (see
 * assets/catalogue/README.md), in Hudhud's style, with no words in the images.
 */
const JUZ = [
  require('../../assets/catalogue/juz_teal.png'),
  require('../../assets/catalogue/juz_gold.png'),
  require('../../assets/catalogue/juz_coral.png'),
  require('../../assets/catalogue/juz_lavender.png'),
  require('../../assets/catalogue/juz_emerald.png'),
  require('../../assets/catalogue/juz_sand.png'),
] as const;

const SECTIONS = {
  history: require('../../assets/catalogue/section_history.png'),
  friends: require('../../assets/catalogue/section_friends.png'),
  awards: require('../../assets/catalogue/section_awards.png'),
  collection: require('../../assets/catalogue/section_collection.png'),
  settings: require('../../assets/catalogue/section_settings.png'),
  week: require('../../assets/catalogue/section_week_ahead.png'),
} as const;

const SHIELDS = {
  seed: require('../../assets/catalogue/league_seed.png'),
  bronze: require('../../assets/catalogue/league_bronze.png'),
  silver: require('../../assets/catalogue/league_silver.png'),
  gold: require('../../assets/catalogue/league_gold.png'),
  radiant: require('../../assets/catalogue/league_radiant.png'),
} as const;

const SCENES = {
  noFriends: require('../../assets/catalogue/empty_no_friends.png'),
  noRecitation: require('../../assets/catalogue/empty_no_recitation.png'),
  restDay: require('../../assets/catalogue/empty_rest_day.png'),
} as const;

export type SectionName = keyof typeof SECTIONS;
export type ShieldTier = keyof typeof SHIELDS;
export type SceneName = keyof typeof SCENES;

type Sized = { size?: number; style?: StyleProp<ImageStyle> };

/** A juz badge: one of six colourways by number, with the number set in type over the blank inset. Decorative; label the row. */
export function JuzBadge({ juz, size = 64 }: { juz: number; size?: number }) {
  return (
    <View style={{ width: size, height: size }} accessible={false}>
      <Image source={JUZ[(juz - 1) % JUZ.length]} resizeMode="contain" style={{ width: size, height: size }} />
      {/* The cream inset sits a little below and left of the image's centre (the tab takes the top). */}
      <View style={[styles.number, { transform: [{ translateX: -size * 0.008 }, { translateY: size * 0.05 }] }]} pointerEvents="none">
        <Txt variant="label" center style={{ fontSize: size * 0.3, lineHeight: size * 0.36, includeFontPadding: false, color: color.onArt }}>
          {juz}
        </Txt>
      </View>
    </View>
  );
}

export function SectionIcon({ name, size = 48, style }: Sized & { name: SectionName }) {
  return <Image source={SECTIONS[name]} accessible={false} resizeMode="contain" style={[{ width: size, height: size }, style]} />;
}

export function Shield({ tier, size = 48, style }: Sized & { tier: ShieldTier }) {
  return <Image source={SHIELDS[tier]} accessible={false} resizeMode="contain" style={[{ width: size, height: size }, style]} />;
}

export function Scene({ name, size = 220, style }: Sized & { name: SceneName }) {
  return <Image source={SCENES[name]} accessible={false} resizeMode="contain" style={[{ width: size, height: size }, style]} />;
}

const styles = StyleSheet.create({
  number: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
});
