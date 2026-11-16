/**
 * The app is light only: a white canvas, near-black words, chunky pill actions.
 * Colour is kept for meaning: emerald for progress, gold for rewards (streak,
 * level, noor), coral for what is slipping. The full token set is src/ui/tokens.ts.
 */
import { Platform } from 'react-native';

const palette = {
  background: '#FFFFFF',
  card: '#FFFFFF',
  text: '#121014',
  textSecondary: '#6B6870',
  line: '#E6E4E9',
  fill: '#F5F5F7',
  accent: '#1EA94A',
  accentBright: '#2ECB5A',
  accentSoft: '#E2F8E8',
  onAccent: '#FFFFFF',
  gold: '#8A5A00',
  goldSoft: '#FFF4D4',
  flame: '#F7B500',
  warn: '#C03A1F',
  warnSoft: '#FFE9E3',
  shaky: '#7F6129',
  /** The primary action, and the text on it. */
  pill: '#363436',
  onPill: '#FFFFFF',
} as const;

/** Both keys hold the same palette so nothing can render dark. */
export const Colors = { light: palette, dark: palette } as const;

/** Headlines are the bold grotesk; the old serif name is kept so older screens keep compiling. */
export const Serif = 'HankenGrotesk_700Bold';

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;
export type Theme = (typeof Colors)['light'] | (typeof Colors)['dark'];

export const Spacing = { half: 2, one: 4, two: 8, three: 12, four: 16, five: 24, six: 32 } as const;

/** Space the native tab bar covers at the bottom of a tab screen. */
export const TabInset = Platform.select({ ios: 96, android: 96 }) ?? 0;
