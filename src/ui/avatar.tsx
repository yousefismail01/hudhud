import { Image as Photo } from 'expo-image';
import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';

import { AVATAR_COUNT } from '@/lib/account';
import { type PhotoRef, photoSource } from '@/lib/photo';
import { project } from '@/lib/supabase';
import { useAccount } from '@/state/account';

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

/**
 * A person's avatar by its stored number (out of range falls back to the
 * first), with their own photo over it when one is given (`photoOf(person)`,
 * lib/photo) and can be loaded. The drawn avatar is always underneath: it is
 * what shows while a photo loads, when it fails, and when Storage refuses it.
 * A class passes no photo. Decorative unless given a label.
 */
export function Avatar({ avatar, size, label, photo }: { avatar: number; size: number; label?: string; photo?: PhotoRef | null }) {
  const chosen = AVATARS[avatar] ?? AVATARS[0];
  const { session } = useAccount();
  const source = photoSource(project, photo, session?.access_token);
  // The photo that last failed to load: not tried again until it changes.
  const [failed, setFailed] = useState<string | null>(null);
  const drawn = (
    <Image
      source={chosen.source}
      accessible={!!label && !source}
      accessibilityRole={label ? 'image' : undefined}
      accessibilityLabel={label}
      resizeMode="contain"
      style={{ width: size, height: size }}
    />
  );
  if (!source || failed === source.cacheKey) return drawn;
  return (
    <View accessible={!!label} accessibilityRole={label ? 'image' : undefined} accessibilityLabel={label} style={{ width: size, height: size }}>
      {drawn}
      <Photo
        accessible={false}
        source={source}
        contentFit="cover"
        cachePolicy="disk"
        transition={120}
        onError={() => setFailed(source.cacheKey)}
        style={[StyleSheet.absoluteFill, { borderRadius: size / 2 }]}
      />
    </View>
  );
}
