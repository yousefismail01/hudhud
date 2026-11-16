/**
 * The design tokens. A white page, near-black words, chunky controls that sit
 * on a darker lip, and colour that always means the same thing.
 * Measured from the reference at 3 px per point: see docs/REFERENCE_BRILLIANT.md.
 */
import type { TaskKind } from '@/lib/plan';
import type { Confidence } from '@/lib/strength';

export const color = {
  canvas: '#FFFFFF',
  /** A pale lilac-grey page, for settings-like screens and the bottom of flow screens. */
  mist: '#F4F2F7',
  /** Unselected option tiles and quiet fills. */
  surface: '#F5F5F7',
  /** White cards that sit on a tinted page. */
  raised: '#FFFFFF',
  /** The 2-pt outline of cards, tiles and pills. */
  hairline: '#E6E4E9',
  /** The thicker bottom edge of an outlined card. */
  ledge: '#D9D6DE',
  text: '#121014',
  muted: '#6B6870',
  /** Decorative and disabled only: not for reading. */
  faint: '#B4B1B8',
  /** The primary button: near-black on a black lip, white label. */
  action: '#363436',
  actionLip: '#050206',
  onAction: '#FFFFFF',
  /** A button that cannot be pressed yet. */
  disabled: '#F1F0F2',
  onDisabled: '#BAB8BD',
  /** The deep canvas of a Lock in session: the same components, at night. */
  night: '#130D24',
  nightSurface: '#211A36',
  nightLine: '#342B50',
  nightText: '#FFFFFF',
  nightMuted: '#ABA5C0',
  /** The dots of the Lock in field at rest. */
  nightDot: '#3D3463',
} as const;

export type HueName = 'emerald' | 'gold' | 'blue' | 'coral' | 'sand';

/**
 * bright → base is the lit face of a shape, deep its shadow and a button's lip.
 * solid is a button's body, with ink as its label (at least 3:1, bold and large).
 * wash tints a selected tile or a result sheet; text is the hue as readable words (4.5:1 on white).
 */
export type HueRamp = { bright: string; base: string; solid: string; deep: string; wash: string; ink: string; text: string };

export const hue: Record<HueName, HueRamp> = {
  emerald: { bright: '#7BEA9C', base: '#2ECB5A', solid: '#1EA94A', deep: '#137A34', wash: '#E2F8E8', ink: '#FFFFFF', text: '#137A34' },
  gold: { bright: '#FFDB66', base: '#F7B500', solid: '#F7B500', deep: '#C47F00', wash: '#FFF4D4', ink: '#3A2600', text: '#8A5A00' },
  blue: { bright: '#8EA6FF', base: '#4469F6', solid: '#3D63F5', deep: '#2340B8', wash: '#E7ECFF', ink: '#FFFFFF', text: '#2F55E0' },
  coral: { bright: '#FF9F88', base: '#F4694C', solid: '#E2492B', deep: '#A8321B', wash: '#FFE9E3', ink: '#FFFFFF', text: '#C03A1F' },
  sand: { bright: '#F5E0B0', base: '#E2C07C', solid: '#E5C27F', deep: '#AE8640', wash: '#FBF2DF', ink: '#3B2A0C', text: '#7F6129' },
};

/** Colour carries meaning, the same meaning on every screen. */
export const kindHue: Record<TaskKind, HueName> = { old: 'blue', recent: 'emerald', new: 'gold', rescue: 'coral' };
export const ratingHue: Record<Confidence, HueName> = { solid: 'emerald', shaky: 'sand', weak: 'coral' };

/** Soft pastel washes for tiles that are not the reciter's own data, so they never compete with it. */
export const library = ['#E9F3DD', '#FBEBD3', '#E3EAFB', '#F4E4F0', '#DFF1EF', '#F7E6DC'] as const;

export const radius = { tile: 18, card: 28, panel: 36, full: 999 } as const;
export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24, xxl: 32, xxxl: 48 } as const;
/** Text and controls sit 16 from the screen edge; panels sit 12 from it. */
export const margin = { screen: 16, panel: 12 } as const;
/** The darker lip under every chunky control, and the outline around cards. */
export const lip = 4;
export const outline = 2;

export const motion = { enter: 420, step: 320, fill: 900, breathe: 5000 } as const;
