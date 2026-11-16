import { Image, View } from 'react-native';

import { DRAWN_SURAHS, Emblem } from '@/emblems/emblem';
import type { Tier } from '@/emblems/tiers';
import { Shield } from '@/ui/catalogue-art';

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

const GENERIC_SURAH = require('../../assets/milestones/badge_surah_generic.png');

/** Whether an award (by its id in `awardsFor`) has a drawn medal. */
export function hasMedal(id: string): id is keyof typeof MEDALS {
  return id in MEDALS;
}

/** An award's drawn medal, full when earned and faded while waiting. Decorative: the tile names it. */
export function MedalArt({ id, earned, size }: { id: keyof typeof MEDALS; earned: boolean; size: number }) {
  return <Image source={MEDALS[id]} accessible={false} resizeMode="contain" style={{ width: size, height: size, opacity: earned ? 1 : 0.35 }} />;
}

const DRAWN = new Set(DRAWN_SURAHS);

/**
 * A surah's medallion: its drawn emblem, struck in the tier's metal, where
 * there is one; otherwise the owner's generic surah medal, with the tier's
 * shield at its foot once earned. Not earned: faded. Decorative.
 */
export function SurahMedal({ surah, size, tier, earned, dim }: { surah: number; size: number; tier: Tier; earned: boolean; dim: boolean }) {
  if (DRAWN.has(surah)) return <Emblem surah={surah} size={size} tier={tier} locked={!earned} dim={dim} />;
  const shield = Math.round(size * 0.38);
  return (
    <View accessible={false} style={{ width: size, height: size }}>
      <Image source={GENERIC_SURAH} resizeMode="contain" style={{ width: size, height: size, opacity: !earned ? 0.35 : dim ? 0.55 : 1 }} />
      {earned ? (
        <View style={{ position: 'absolute', right: -size * 0.04, bottom: -size * 0.02, opacity: dim ? 0.6 : 1 }}>
          <Shield tier={tier} size={shield} />
        </View>
      ) : null}
    </View>
  );
}
