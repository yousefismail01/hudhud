/**
 * The app is dark only: black canvas, near-black cards, white pill actions.
 * Colour is kept for meaning and lives mostly in glowing shapes: emerald for
 * progress, gold for rewards (streak, level, noor), amber for what is slipping.
 */
import { Platform } from 'react-native';

const palette = {
  background: '#000000',
  card: '#161618',
  text: '#F5F5F7',
  textSecondary: '#9A9AA2',
  line: '#2C2C2F',
  fill: '#1F1F22',
  accent: '#34D3A6',
  accentBright: '#8FF0D2',
  accentSoft: '#0F3329',
  onAccent: '#03241B',
  gold: '#E8C66A',
  goldSoft: '#3A2F12',
  flame: '#F0CF7A',
  warn: '#FFB454',
  warnSoft: '#3B2A10',
  shaky: '#1D7A62',
  /** The one white action on a screen, and the text on it. */
  pill: '#FFFFFF',
  onPill: '#000000',
} as const;

/** Both keys hold the same palette so nothing can render light. */
export const Colors = { light: palette, dark: palette } as const;

/** Headlines use Apple's serif, New York; everything else is the system face. */
export const Serif = Platform.select({ ios: 'ui-serif', default: 'serif' });

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;
export type Theme = (typeof Colors)['light'] | (typeof Colors)['dark'];

export const Spacing = { half: 2, one: 4, two: 8, three: 12, four: 16, five: 24, six: 32 } as const;

/** Space the native tab bar covers at the bottom of a tab screen. */
export const TabInset = Platform.select({ ios: 96, android: 96 }) ?? 0;
