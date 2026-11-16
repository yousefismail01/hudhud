import { Image } from 'react-native';

import { AVATAR_COUNT } from '@/lib/account';

/**
 * The six avatars a person may choose (see assets/social/README.md), in the
 * order their number is stored in `profiles.avatar`. Append, never reorder:
 * the number is what is saved.
 */
export const AVATARS = [
  // 0–4 were colours (emerald, gold, blue, coral, sand); each now shows the drawn avatar nearest it. 5 is new.
  { name: 'Sprout', source: require('../../assets/social/avatar_sprout.png') },
  { name: 'Sunflower', source: require('../../assets/social/avatar_sunflower.png') },
  { name: 'Feather', source: require('../../assets/social/avatar_feather.png') },
  { name: 'Lantern', source: require('../../assets/social/avatar_lantern.png') },
  { name: 'Crescent', source: require('../../assets/social/avatar_crescent.png') },
  { name: 'Mushaf', source: require('../../assets/social/avatar_mushaf.png') },
] as const;

if (__DEV__ && AVATARS.length !== AVATAR_COUNT) console.warn('AVATARS and AVATAR_COUNT disagree');

/** An avatar by its stored number (out of range falls back to the first). Decorative unless given a label. */
export function Avatar({ avatar, size, label }: { avatar: number; size: number; label?: string }) {
  const chosen = AVATARS[avatar] ?? AVATARS[0];
  return (
    <Image
      source={chosen.source}
      accessible={!!label}
      accessibilityRole={label ? 'image' : undefined}
      accessibilityLabel={label}
      resizeMode="contain"
      style={{ width: size, height: size }}
    />
  );
}
