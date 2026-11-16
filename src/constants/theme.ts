/**
 * The older colour names, kept for the retired components/ui.tsx and the
 * navigation theme. Both themes are drawn from the tokens (src/ui/tokens.ts),
 * which are the source of truth: add colours there, not here.
 */
import { Platform } from 'react-native';

import { palettes, type Scheme } from '@/ui/tokens';

const named = (scheme: Scheme) => {
  const { color, hue } = palettes[scheme];
  return {
    background: color.canvas,
    card: color.raised,
    text: color.text,
    textSecondary: color.muted,
    line: color.hairline,
    fill: color.surface,
    accent: hue.emerald.solid,
    accentBright: hue.emerald.base,
    accentSoft: hue.emerald.wash,
    onAccent: hue.emerald.ink,
    gold: hue.gold.text,
    goldSoft: hue.gold.wash,
    flame: hue.gold.base,
    warn: hue.coral.text,
    warnSoft: hue.coral.wash,
    shaky: hue.sand.text,
    /** The primary action, and the text on it. */
    pill: color.action,
    onPill: color.onAction,
  };
};

export const Colors = { light: named('light'), dark: named('dark') } as const;

/** Headlines are the bold grotesk; the old serif name is kept so older screens keep compiling. */
export const Serif = 'HankenGrotesk_700Bold';

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;
export type Theme = (typeof Colors)['light'] | (typeof Colors)['dark'];

export const Spacing = { half: 2, one: 4, two: 8, three: 12, four: 16, five: 24, six: 32 } as const;

/** Space the native tab bar covers at the bottom of a tab screen. */
export const TabInset = Platform.select({ ios: 96, android: 96 }) ?? 0;
