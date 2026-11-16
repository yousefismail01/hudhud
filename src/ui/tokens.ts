/**
 * The redesign's tokens. Black page; colour only for what the reciter has
 * memorized and what they have been rewarded for. See docs/REDESIGN_PLAN.md.
 */
import type { TaskKind } from '@/lib/plan';
import type { Confidence } from '@/lib/strength';

export const color = {
  canvas: '#000000',
  surface: '#161616',
  raised: '#1E1E1E',
  hairline: '#2A2A2A',
  text: '#FFFFFF',
  muted: '#9B9B9B',
  /** Decorative and disabled only: 3:1 on the canvas, not for reading. */
  faint: '#6A6A6A',
  /** The one white action on a screen, and the text on it. */
  action: '#FFFFFF',
  onAction: '#000000',
  /** The deep night of a Lock in session, a step bluer than the canvas. */
  night: '#060A18',
  /** The dots of the Lock in field at rest. */
  nightDot: '#2B3A66',
} as const;

export type HueName = 'emerald' | 'gold' | 'blue' | 'coral' | 'sand';

/** bright → base is the lit face of a shape; deep is its shadow; wash tints a card; ink is text on the shape. */
export type HueRamp = { bright: string; base: string; deep: string; wash: string; ink: string };

export const hue: Record<HueName, HueRamp> = {
  emerald: { bright: '#9AF2D2', base: '#34D3A6', deep: '#0C7A5C', wash: '#10231C', ink: '#03241B' },
  gold: { bright: '#FFE59A', base: '#F5C84B', deep: '#B07A1C', wash: '#241E10', ink: '#2B1B00' },
  blue: { bright: '#BCCBFF', base: '#7C9BFF', deep: '#3B4FD0', wash: '#131A2E', ink: '#0B1440' },
  coral: { bright: '#FFB79E', base: '#FF7A59', deep: '#C2412B', wash: '#2A1611', ink: '#3A0E05' },
  sand: { bright: '#F1E6CC', base: '#D9C7A3', deep: '#8F7B55', wash: '#201D16', ink: '#2A2212' },
};

/** Colour carries meaning, the same meaning on every screen. */
export const kindHue: Record<TaskKind, HueName> = { old: 'blue', recent: 'emerald', new: 'gold', rescue: 'coral' };
export const ratingHue: Record<Confidence, HueName> = { solid: 'emerald', shaky: 'sand', weak: 'coral' };

/** Duller colours for tiles that are not the reciter's own data, so they never compete with it. */
export const library = ['#36422B', '#8C6A2C', '#16294A', '#5E3350', '#1E4A4A', '#6E4230'] as const;

export const radius = { card: 28, panel: 32, tile: 36, full: 999 } as const;
export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24, xxl: 32, xxxl: 48 } as const;
/** Text and controls sit 16 from the screen edge; panels sit 8 from it. */
export const margin = { screen: 16, panel: 8 } as const;

export const motion = { enter: 420, step: 320, fill: 900, breathe: 5000 } as const;
