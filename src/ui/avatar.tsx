import { Image as Photo } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { type ColorValue, StyleSheet, Text, View } from 'react-native';

import { ART_AVATARS, type AvatarColour, avatarColour, FALLBACK_AVATAR, initialOf } from '@/lib/account';
import { type PhotoRef, photoSource } from '@/lib/photo';
import { project } from '@/lib/supabase';
import { useAccount } from '@/state/account';
import { Picture } from '@/ui/picture';
import { color } from '@/ui/tokens';
import { face } from '@/ui/type';

/**
 * The six illustrated avatars a person may choose (see assets/social/README.md), in the
 * order their number is stored in `profiles.avatar` (0 to 5). Append, never reorder:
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

if (__DEV__ && AVATARS.length !== ART_AVATARS) console.warn('AVATARS and ART_AVATARS disagree');

/** The circle of each initial avatar (numbers 6 to 11, lib/account `AVATAR_COLOURS`). */
export const AVATAR_FILL: Record<AvatarColour, ColorValue> = {
  blue: color.avatarBlue,
  purple: color.avatarPurple,
  magenta: color.avatarMagenta,
  teal: color.avatarTeal,
  amber: color.avatarAmber,
  coral: color.avatarCoral,
};

/** A colour's name as it is said: "Blue". */
export const colourName = (colour: AvatarColour) => colour[0].toUpperCase() + colour.slice(1);

type Props = {
  /** `profiles.avatar`: 0 to 5 an illustrated avatar, 6 to 11 an initial on a colour. Anything else is drawn as the first colour. */
  avatar: number;
  size: number;
  /** Whose it is, for the initial: the first character of the name, else of the handle; a person glyph when there is neither. */
  of?: { displayName?: string | null; handle?: string | null } | null;
  /** Their own photo (`photoOf(person)`, lib/photo), drawn over the avatar where it can be loaded. A class passes none. */
  photo?: PhotoRef | null;
  label?: string;
};

/**
 * A person's avatar: their initial in white on a flat colour (the default, as
 * the reference's leaderboard, #115), or one of the six illustrated avatars,
 * with their own photo over it when one is given and can be loaded. The avatar
 * is always underneath: it is what shows while a photo loads, when it fails,
 * and when Storage refuses it. Decorative unless given a label.
 */
export function Avatar({ avatar, size, of, photo, label }: Props) {
  const { session } = useAccount();
  const source = photoSource(project, photo, session?.access_token);
  // The photo that last failed to load: not tried again until it changes.
  const [failed, setFailed] = useState<string | null>(null);
  const art = AVATARS[avatar];
  const base = art ? (
    <Picture source={art.source} accessible={false} style={{ width: size, height: size }} />
  ) : (
    <Initial colour={avatarColour(avatar) ?? avatarColour(FALLBACK_AVATAR)!} size={size} letter={initialOf(of?.displayName, of?.handle)} />
  );
  return (
    <View accessible={!!label} accessibilityRole={label ? 'image' : undefined} accessibilityLabel={label} style={{ width: size, height: size }}>
      {base}
      {source && failed !== source.cacheKey ? (
        <Photo
          accessible={false}
          source={source}
          contentFit="cover"
          cachePolicy="disk"
          transition={120}
          onError={() => setFailed(source.cacheKey)}
          style={[StyleSheet.absoluteFill, { borderRadius: size / 2 }]}
        />
      ) : null}
    </View>
  );
}

/** One character in white on a flat circle; a person glyph when there is no character to show. */
function Initial({ colour, size, letter }: { colour: AvatarColour; size: number; letter: string }) {
  // The letter is about 45% of the circle. It never grows with the text size setting: the circle does not.
  const fontSize = Math.round(size * 0.45);
  return (
    <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: AVATAR_FILL[colour] }]}>
      {letter ? (
        <Text allowFontScaling={false} numberOfLines={1} style={[styles.letter, { fontSize, lineHeight: Math.round(fontSize * 1.22) }]}>
          {letter}
        </Text>
      ) : (
        <SymbolView accessible={false} name="person.fill" size={Math.round(size * 0.5)} tintColor={color.white} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  letter: { color: color.white, fontFamily: face.regular, textAlign: 'center', includeFontPadding: false },
});
