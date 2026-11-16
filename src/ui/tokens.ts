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

export type HueName = 'emerald' | 'gold' | 'blue' | 'coral' | 'sand' | 'violet';

/**
 * Tuned to Hudhud, the helper: teal body and deep teal wing (emerald), amber
 * crest (gold), coral beak (coral).
 * bright → base is the lit face of a shape, deep its shadow and a button's lip.
 * solid is a button's body, with ink as its label (at least 3:1, bold and large).
 * wash tints a selected tile or a result sheet; text is the hue as readable words (4.5:1 on white).
 */
export type HueRamp = { bright: string; base: string; solid: string; deep: string; wash: string; ink: string; text: string };

export const hue: Record<HueName, HueRamp> = {
  emerald: { bright: '#6EE6C4', base: '#17C79E', solid: '#0E9C82', deep: '#0A6E70', wash: '#DFF7F0', ink: '#FFFFFF', text: '#0A6E64' },
  gold: { bright: '#FFD75E', base: '#FFB612', solid: '#FFB612', deep: '#C77F00', wash: '#FFF4D6', ink: '#3A2600', text: '#8A5A00' },
  blue: { bright: '#8EA6FF', base: '#4469F6', solid: '#3D63F5', deep: '#2340B8', wash: '#E7ECFF', ink: '#FFFFFF', text: '#2F55E0' },
  coral: { bright: '#FF9F92', base: '#F26B5E', solid: '#E04E40', deep: '#A8352B', wash: '#FFE9E5', ink: '#FFFFFF', text: '#B8442F' },
  sand: { bright: '#EEDFCC', base: '#D9C2A6', solid: '#DCC4A6', deep: '#A08A72', wash: '#F7F0E7', ink: '#3B2A0C', text: '#76603F' },
  /** Reading (a khatm): the mushaf read, not recalled. Never a memorization state. */
  violet: { bright: '#C7A8FF', base: '#9B6BF2', solid: '#8A55EE', deep: '#5E2FC0', wash: '#F1EAFF', ink: '#FFFFFF', text: '#6A3BD6' },
};

/** Colour carries meaning, the same meaning on every screen. */
export const kindHue: Record<TaskKind, HueName> = { old: 'blue', recent: 'emerald', new: 'gold', rescue: 'coral' };
export const ratingHue: Record<Confidence, HueName> = { solid: 'emerald', shaky: 'sand', weak: 'coral' };
/** Reading's one colour, wherever reading is shown. */
export const readHue: HueName = 'violet';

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
