import { createContext, type ReactNode, use, useMemo, useState } from 'react';
import { StyleSheet, Text, type TextProps } from 'react-native';

import { color, hue, type HueName } from '@/ui/tokens';

/** Every font file the app bundles, keyed by the family name used in styles. */
export const FONTS = {
  Newsreader_500Medium: require('../../assets/fonts/Newsreader_500Medium.ttf'),
  Newsreader_500Medium_Italic: require('../../assets/fonts/Newsreader_500Medium_Italic.ttf'),
  Newsreader_600SemiBold: require('../../assets/fonts/Newsreader_600SemiBold.ttf'),
  Newsreader_600SemiBold_Italic: require('../../assets/fonts/Newsreader_600SemiBold_Italic.ttf'),
  HankenGrotesk_400Regular: require('../../assets/fonts/HankenGrotesk_400Regular.ttf'),
  HankenGrotesk_500Medium: require('../../assets/fonts/HankenGrotesk_500Medium.ttf'),
  HankenGrotesk_600SemiBold: require('../../assets/fonts/HankenGrotesk_600SemiBold.ttf'),
  SourceSerif4_600SemiBold: require('../../assets/fonts/SourceSerif4_600SemiBold.ttf'),
  SourceSerif4_600SemiBold_Italic: require('../../assets/fonts/SourceSerif4_600SemiBold_Italic.ttf'),
  Inter_400Regular: require('../../assets/fonts/Inter_400Regular.ttf'),
  Inter_500Medium: require('../../assets/fonts/Inter_500Medium.ttf'),
  Inter_600SemiBold: require('../../assets/fonts/Inter_600SemiBold.ttf'),
  Amiri_400Regular: require('../../assets/fonts/Amiri_400Regular.ttf'),
  Amiri_700Bold: require('../../assets/fonts/Amiri_700Bold.ttf'),
};

type Faces = { serif: string; italic: string; sans: string; sansMedium: string; sansBold: string };

/** The two pairings under review. A is the recommendation. */
const PAIRS: Record<'A' | 'B', Faces> = {
  A: {
    serif: 'Newsreader_600SemiBold',
    italic: 'Newsreader_500Medium_Italic',
    sans: 'HankenGrotesk_400Regular',
    sansMedium: 'HankenGrotesk_500Medium',
    sansBold: 'HankenGrotesk_600SemiBold',
  },
  B: {
    serif: 'SourceSerif4_600SemiBold',
    italic: 'SourceSerif4_600SemiBold_Italic',
    sans: 'Inter_400Regular',
    sansMedium: 'Inter_500Medium',
    sansBold: 'Inter_600SemiBold',
  },
};
export const ARABIC = 'Amiri_400Regular';

type TypeChoice = { pair: 'A' | 'B'; faces: Faces; toggle: () => void };
const TypeContext = createContext<TypeChoice>({ pair: 'A', faces: PAIRS.A, toggle: () => {} });

/** Holds which type pairing is showing, so the prototype can flip between them on the device. */
export function TypeProvider({ children }: { children: ReactNode }) {
  const [pair, setPair] = useState<'A' | 'B'>('A');
  const value = useMemo(() => ({ pair, faces: PAIRS[pair], toggle: () => setPair((p) => (p === 'A' ? 'B' : 'A')) }), [pair]);
  return <TypeContext value={value}>{children}</TypeContext>;
}
export const useType = () => use(TypeContext);

export type Variant = 'numeral' | 'display' | 'title' | 'voice' | 'body' | 'label' | 'caption' | 'micro' | 'arabic';
type Tone = 'text' | 'muted' | 'faint' | 'onAction' | HueName;

type TxtProps = TextProps & {
  variant?: Variant;
  /** A neutral, or a hue by name for the coloured word in a headline. */
  tone?: Tone;
  /** For words printed on a coloured shape: the hue's dark ink. */
  inkOf?: HueName;
  center?: boolean;
};

/** Text at the redesign's sizes. Serif for display and voice, grotesk for everything read. */
export function Txt({ variant = 'body', tone, inkOf, center, style, ...rest }: TxtProps) {
  const { faces } = useType();
  const family: Record<Variant, string> = {
    numeral: faces.serif,
    display: faces.serif,
    title: faces.serif,
    voice: faces.italic,
    body: faces.sans,
    label: faces.sansMedium,
    caption: faces.sans,
    micro: faces.sansBold,
    arabic: ARABIC,
  };
  const fallback: Tone = variant === 'caption' || variant === 'micro' ? 'muted' : 'text';
  const chosen = tone ?? fallback;
  const tint = inkOf ? hue[inkOf].ink : chosen in hue ? hue[chosen as HueName].base : color[chosen as keyof typeof color];
  return (
    <Text
      {...rest}
      maxFontSizeMultiplier={variant === 'numeral' ? 1 : variant === 'display' ? 1.3 : 1.6}
      style={[styles[variant], { fontFamily: family[variant], color: tint }, center && styles.center, style]}
    />
  );
}

const styles = StyleSheet.create({
  numeral: { fontSize: 96, lineHeight: 98, letterSpacing: -3 },
  display: { fontSize: 34, lineHeight: 38, letterSpacing: -0.6 },
  title: { fontSize: 24, lineHeight: 28, letterSpacing: -0.3 },
  voice: { fontSize: 28, lineHeight: 32, letterSpacing: -0.3 },
  body: { fontSize: 16, lineHeight: 22 },
  label: { fontSize: 15, lineHeight: 20 },
  caption: { fontSize: 13, lineHeight: 17 },
  micro: { fontSize: 11, lineHeight: 14, letterSpacing: 1.2, textTransform: 'uppercase' },
  arabic: { fontSize: 20, lineHeight: 30, writingDirection: 'rtl' },
  center: { textAlign: 'center' },
});
