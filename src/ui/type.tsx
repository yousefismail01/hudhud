import { createContext, type ReactNode } from 'react';
import { StyleSheet, Text, type TextProps } from 'react-native';

import { color, hue, type HueName } from '@/ui/tokens';

/** Every font file the app bundles, keyed by the family name used in styles. */
export const FONTS = {
  HankenGrotesk_400Regular: require('../../assets/fonts/HankenGrotesk_400Regular.ttf'),
  HankenGrotesk_500Medium: require('../../assets/fonts/HankenGrotesk_500Medium.ttf'),
  HankenGrotesk_600SemiBold: require('../../assets/fonts/HankenGrotesk_600SemiBold.ttf'),
  HankenGrotesk_700Bold: require('../../assets/fonts/HankenGrotesk_700Bold.ttf'),
  Amiri_400Regular: require('../../assets/fonts/Amiri_400Regular.ttf'),
  Amiri_700Bold: require('../../assets/fonts/Amiri_700Bold.ttf'),
  // Surah names as a mushaf sets them: QUL's surah name header font, CC BY 4.0 (assets/surah-banners/SOURCES.md).
  SurahNames: require('../../assets/surah-banners/surah-names.ttf'),
};

/** One geometric grotesk throughout, bold for headings. Screens take a weight from here, never a font-family string. */
export const face = {
  regular: 'HankenGrotesk_400Regular',
  medium: 'HankenGrotesk_500Medium',
  semibold: 'HankenGrotesk_600SemiBold',
  bold: 'HankenGrotesk_700Bold',
} as const;
/** Running Arabic: a surah's name in a row or label. */
/**
 * Above this text size (the phone's `fontScale`) a layout gives the art's width to the words and stacks what sat side by side:
 * a row's value goes under its label, Today's featured card and a task's sheet drop the art, History's tools stack. One figure everywhere.
 */
export const STACK_SCALE = 1.3;

export const ARABIC = 'Amiri_400Regular';
/** Display Arabic: the name inside a surah's chapter heading. */
export const ARABIC_TITLE = 'Amiri_700Bold';

type Faces = { serif: string; italic: string; sans: string; sansMedium: string; sansBold: string };
/** Kept for screens that ask for a face by role; every role is now the one grotesk. */
const FACES: Faces = { serif: face.bold, italic: face.bold, sans: face.regular, sansMedium: face.semibold, sansBold: face.bold };

type TypeChoice = { faces: Faces };
const TypeContext = createContext<TypeChoice>({ faces: FACES });

export function TypeProvider({ children }: { children: ReactNode }) {
  return <TypeContext value={{ faces: FACES }}>{children}</TypeContext>;
}

/**
 * The scale (DESIGN_STANDARDS §4). heading is a page heading (26), card a card's or row group's heading (17 bold),
 * small a caption under a caption (12). The older variants keep their sizes: every screen is drawn with them.
 */
export type Variant = 'numeral' | 'display' | 'heading' | 'title' | 'voice' | 'card' | 'body' | 'label' | 'caption' | 'small' | 'micro' | 'arabic';
type Tone = 'text' | 'muted' | 'faint' | 'onAction' | 'nightText' | 'nightMuted' | HueName;

type TxtProps = TextProps & {
  variant?: Variant;
  /** A neutral, or a hue by name for a coloured word: printed in the hue's readable shade. */
  tone?: Tone;
  /** For words printed on a coloured shape: the hue's label ink. */
  inkOf?: HueName;
  center?: boolean;
};

const family: Record<Variant, string> = {
  numeral: face.bold,
  display: face.bold,
  heading: face.bold,
  card: face.bold,
  small: face.regular,
  // More than one weight (owner's notes, 2026-11-30): bold only for the page's one heading; titles semibold, Hudhud's voice medium.
  title: face.semibold,
  voice: face.medium,
  body: face.regular,
  label: face.semibold,
  caption: face.regular,
  micro: face.semibold,
  arabic: ARABIC,
};

/** Text at the app's sizes. */
export function Txt({ variant = 'body', tone, inkOf, center, style, ...rest }: TxtProps) {
  const fallback: Tone = variant === 'caption' || variant === 'small' ? 'muted' : 'text';
  const chosen = tone ?? fallback;
  const tint = inkOf ? hue[inkOf].ink : chosen in hue ? hue[chosen as HueName].text : color[chosen as keyof typeof color];
  return (
    <Text
      {...rest}
      maxFontSizeMultiplier={rest.maxFontSizeMultiplier ?? (variant === 'numeral' ? 1 : variant === 'display' ? 1.3 : 1.6)}
      style={[styles[variant], { fontFamily: family[variant], color: tint }, center && styles.center, style]}
    />
  );
}

const styles = StyleSheet.create({
  numeral: { fontSize: 96, lineHeight: 100, letterSpacing: -2.5 },
  display: { fontSize: 30, lineHeight: 36, letterSpacing: -0.6 },
  heading: { fontSize: 26, lineHeight: 32, letterSpacing: -0.4 },
  title: { fontSize: 22, lineHeight: 28, letterSpacing: -0.3 },
  voice: { fontSize: 18, lineHeight: 24, letterSpacing: -0.2 },
  card: { fontSize: 17, lineHeight: 22, letterSpacing: -0.1 },
  body: { fontSize: 16, lineHeight: 23, letterSpacing: -0.1 },
  label: { fontSize: 16, lineHeight: 21, letterSpacing: -0.1 },
  caption: { fontSize: 14, lineHeight: 19 },
  small: { fontSize: 12, lineHeight: 16 },
  // A section's small heading, in sentence case as iOS draws its own (DESIGN_SYSTEM.md: no forced uppercase).
  micro: { fontSize: 13, lineHeight: 16, letterSpacing: 0.1 },
  // Arabic set to look the size of a label beside it: larger, with room for dots and hamzas (see SurahName).
  arabic: { fontSize: 21, lineHeight: 33, writingDirection: 'rtl' },
  center: { textAlign: 'center' },
});
