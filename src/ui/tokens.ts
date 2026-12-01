/**
 * The design tokens. A white page, near-black words, chunky controls that sit
 * on a darker lip, and colour that always means the same thing.
 * Measured from the reference at 3 px per point: see docs/REFERENCE_BRILLIANT.md.
 *
 * Every colour has a light and a dark value. On iOS `color` and `hue` hold them
 * as native dynamic colours, which follow a change of appearance by themselves
 * inside any style, static stylesheets included. The reciter's Light or Dark is
 * the app's own appearance override (lib/appearance `applyAppearance`), so a
 * change of theme is drawn at once, nothing reopened (owner, 2026-12-01).
 * Where a colour is read in JavaScript instead (SVG fills and gradient stops,
 * Animated colour interpolation, string alpha), take plain strings from
 * `usePalette()` or `resolve()`. Android and web stay on the light palette.
 */
import { DynamicColorIOS, useColorScheme, type ColorValue } from 'react-native';

import { THEMED } from '@/lib/appearance';
import type { TaskKind } from '@/lib/plan';
import type { Confidence } from '@/lib/strength';

export type Scheme = 'light' | 'dark';

/** Neutrals, light then dark. */
const neutrals = {
  canvas: ['#FFFFFF', '#14131B'],
  /** A pale lilac-grey page, for settings-like screens and the bottom of flow screens. */
  mist: ['#F4F2F7', '#110F17'],
  /** Unselected option tiles and quiet fills. */
  surface: ['#F5F5F7', '#221F2B'],
  /** White cards that sit on a tinted page. */
  raised: ['#FFFFFF', '#1E1D28'],
  /** The 2-pt outline of cards, tiles and pills. */
  hairline: ['#E6E4E9', '#302E3C'],
  /** The thicker bottom edge of an outlined card. */
  ledge: ['#D9D6DE', '#3B3647'],
  text: ['#121014', '#F4F1F8'],
  muted: ['#6B6870', '#A8A3B3'],
  /** Decorative and disabled only: not for reading. */
  faint: ['#B4B1B8', '#5D5868'],
  /** The primary button: near-black on a black lip, white label; at night near-white on a grey lip. */
  action: ['#363436', '#F4F1F8'],
  actionLip: ['#050206', '#A39DB2'],
  onAction: ['#FFFFFF', '#16131D'],
  /** A button that cannot be pressed yet. */
  disabled: ['#F1F0F2', '#26232F'],
  onDisabled: ['#BAB8BD', '#625D6E'],
  /** An inset quiet panel inside a card or sheet. */
  well: ['#F6F6F7', '#26232F'],
  /** A barely-there panel. */
  wellSoft: ['#FAFAFB', '#221F2B'],
  /** The lip of a borderless option tile. */
  tileLip: ['#ECEBEE', '#0E0C13'],
  /** The unlit face of a tile's gradient, top-left and bottom-right. */
  tileFrom: ['#F2F2F4', '#24212D'],
  tileTo: ['#F9F9FA', '#1E1B27'],
  /** Onboarding's pale tiles and the start of a chosen pill row. */
  paleFrom: ['#F2F2F3', '#24212D'],
  pillChosen: ['#F3F3F5', '#24212D'],
  /** The pale start of a chosen tile's gradient. */
  tileChosen: ['#F4F4F6', '#24212D'],
  /** The empty part of a progress bar. */
  track: ['#E7E7E9', '#2E2A38'],
  trackSoft: ['#EEEDF0', '#2A2634'],
  /** A dot or ring still to come: lesson dots, pager dots, week dots, the days ahead. */
  dot: ['#ECEBEE', '#3A3546'],
  dotStrong: ['#E1DFE4', '#433E50'],
  dotRing: ['#E4E2E7', '#3A3546'],
  dotAhead: ['#F0EFF2', '#2A2634'],
  /** A day still to come on a calendar. */
  future: ['#F1F0F3', '#221F2B'],
  /** A thin rule between rows inside a card. */
  rule: ['#F0EFF2', '#2A2634'],
  /** A short upright rule between two figures. */
  divider: ['#E2E0E5', '#34303F'],
  /** Chart grid lines. */
  grid: ['#ECEBEF', '#2A2634'],
  /** A milestone not reached yet. */
  medalOff: ['#F4F3F6', '#221F2B'],
  medalOffLine: ['#E2E0E6', '#34303F'],
  /** An emblem not earned yet: a flat blank coin and its pressed symbol. */
  blank: ['#EDEDF1', '#24212D'],
  blankLine: ['#D4D4DA', '#3D384A'],
  /** A medallion not earned yet. */
  lockedRing: ['#E2E0E6', '#34303F'],
  lockedFace: ['#F6F5F8', '#221F2B'],
  lockedInk: ['#8A8790', '#827D8E'],
  /** A sheet's grabber. */
  grabber: ['#DCDAE0', '#4A4556'],
  /** Behind a sheet. */
  scrim: ['rgba(20,16,28,0.42)', 'rgba(5,4,8,0.62)'],
  /** The floating tab pill and its sliding highlight. */
  pill: ['#FFFFFF', '#221F2B'],
  pillLine: ['#E9E7EC', '#34303F'],
  pillOn: ['#F0EEF3', '#34303F'],
  /** The same pill as Liquid Glass (iOS 26): a faint tint of the pill's face over the glass, and a highlight that lets it show through. */
  pillGlass: ['rgba(255,255,255,0.28)', 'rgba(34,31,43,0.32)'],
  pillGlassOn: ['rgba(20,16,28,0.08)', 'rgba(255,255,255,0.14)'],
  /**
   * The mushaf's ayah in hand or being recited: a lighter shade of the page, no colour (owner, 2026-11-30), a
   * step past the theme shading so the two are told apart.
   */
  ayahGlass: ['rgba(20,16,28,0.11)', 'rgba(255,255,255,0.17)'],
  /** The mushaf's surah-title frame (the owner's art, ui/surah-frame.tsx): its line, its band, its cartouche and medallions. */
  surahFrameLine: ['#000000', '#D7DBE3'],
  surahFrameBand: ['#FFFFFF', '#161A20'],
  surahFrameField: ['#F2F2F2', '#2A313D'],
  /** The mushaf's theme shading: every other theme in this one soft tint. */
  themeShade: ['rgba(20,16,28,0.06)', 'rgba(255,255,255,0.09)'],
  /** The face of the streak pill. */
  pillFace: ['#FAFAFA', '#1F1C28'],
  /** Soft drop shadows. Shadows hardly show on a dark page, so dark gives them black. */
  shadow: ['#5A4A7A', '#000000'],
  shadowSoft: ['#6B5A8E', '#000000'],
  /** The soft shadow under Hudhud's feet: plum on light, black on a dark canvas. */
  birdShadow: ['#2A2140', '#000000'],
  /** A white mark on a coloured shape (a check, a sparkle, a count), the same in both. */
  white: ['#FFFFFF', '#FFFFFF'],
  /**
   * The circles of the initial avatars (lib/account `AVATAR_COLOURS`), sampled from the reference's
   * leaderboard (#115): flat, saturated, a white letter on each (at least 3:1, a large letter). The
   * same in both themes, as a white mark on a coloured shape must be. The reference's magenta
   * (#FF66FF) gives white only 2.4:1, so ours is the nearest that reaches 3:1.
   */
  avatarBlue: ['#456DFF', '#456DFF'],
  avatarPurple: ['#9E62FF', '#9E62FF'],
  avatarMagenta: ['#EB4BDF', '#EB4BDF'],
  avatarTeal: ['#0E9C82', '#0E9C82'],
  avatarAmber: ['#E86A10', '#E86A10'],
  avatarCoral: ['#EC5A4C', '#EC5A4C'],
  /** A glow behind art on a coloured wash: white on light, a soft light in the dark. */
  glow: ['#FFFFFF', '#3A3448'],
  /** The glow behind the finish podium. */
  finishGlow: ['#D9F6EE', '#1C4A41'],
  /** The sparkles of a celebration: art colours, the same in both. */
  sparkGold: ['#F5C33B', '#F5C33B'],
  sparkTeal: ['#2CC9B0', '#2CC9B0'],
  /** Words printed on the owner's art (the cream inset of a juz badge): dark in both themes. */
  onArt: ['#121014', '#121014'],
  /** An empty number badge. */
  badge: ['#E6E5E8', '#2E2A38'],
  /** Dimmed words in a part-chosen row. */
  dimmed: ['#77747C', '#8E8999'],
  /** The pale teal page wash behind the Quran tab and onboarding's hello. */
  mint: ['#F1F7F5', '#16131D'],
  mintCard: ['#EAF8F3', '#15302B'],
  /** A soft teal gradient, from and to: the welcome card, the summary card. */
  mintFrom: ['#E4F8F1', '#173A33'],
  mintTo: ['#BDEFE0', '#11302B'],
  mintSoftFrom: ['#EFFBF7', '#173A33'],
  mintSoftTo: ['#C3F0E3', '#11302B'],
  /** A pale teal fill: the first card of the path preview, a known cell. */
  mintFill: ['#E3F7F1', '#15302B'],
  mintCell: ['#BDEBDD', '#1C5A4C'],
  /** The far end of a chosen onboarding row. */
  mintChosen: ['#9FE2D1', '#155E50'],
  mintChosenFrom: ['#FBFDFD', '#24212D'],
  /** The warm off-white of the welcome page. */
  warm: ['#F7F5F3', '#1A1720'],
  /** Your own row on a leaderboard. */
  you: ['#D8F7E1', '#173A2C'],
  /** The cool header of the collection. */
  cool: ['#F4F7FB', '#1B1E2A'],
  /** Ranks on a leaderboard: gold, silver, bronze. */
  rankGold: ['#FFD75E', '#F7CC55'],
  rankSilver: ['#DCDDE3', '#9EA2B0'],
  rankBronze: ['#F2B98A', '#D9996A'],
  /** The pale teal of words on the streak card. */
  onStreak: ['#E7FBF5', '#E7FBF5'],
  /** A share card (ui/share-card): an image sent out of the app, so the same on every phone and in both themes. */
  cardFrom: ['#FFFDF7', '#FFFDF7'],
  cardTo: ['#FBEFD6', '#FBEFD6'],
  cardGlow: ['#FFFFFF', '#FFFFFF'],
  cardMuted: ['#6B6257', '#6B6257'],
  /** Hudhud's cheer above Today's card. */
  cheer: ['#3F3B45', '#D6D2DE'],
  /** The lip of a quiet stat tile. */
  statLip: ['#E6E5E9', '#0E0C13'],
} as const satisfies Record<string, readonly [string, string]>;

/** The deep canvas of a Lock in session: the same components, at night. The same in both themes. */
const night = {
  night: '#130D24',
  nightSurface: '#211A36',
  nightLine: '#342B50',
  nightText: '#FFFFFF',
  nightMuted: '#ABA5C0',
  /** The dots of the Lock in field at rest. */
  nightDot: '#3D3463',
  /** The primary button at night: white on a lilac lip. */
  nightAction: '#FFFFFF',
  nightActionLip: '#B7B0CC',
  nightOnAction: '#121014',
} as const;

export type HueName = 'emerald' | 'gold' | 'blue' | 'coral' | 'sand' | 'violet';
type Role = 'bright' | 'base' | 'solid' | 'deep' | 'wash' | 'ink' | 'text' | 'chosen' | 'mark';

/**
 * Tuned to Hudhud, the helper: teal body and deep teal wing (emerald), amber
 * crest (gold), coral beak (coral).
 * bright → base is the lit face of a shape, deep its shadow and a button's lip.
 * solid is a button's body, with ink as its label (at least 3:1, bold and large).
 * wash tints a selected tile or a result sheet; text is the hue as readable words
 * (4.5:1 on the canvas and on raised cards, in both themes).
 * chosen is the far end of a chosen tile's gradient: bright on light, a deep tint on dark
 * (where the tile's words are light).
 * mark is the check on a chosen tile: deep on light, the readable tint on dark.
 */
const hues: Record<HueName, Record<Role, readonly [string, string]>> = {
  /** Recent review, solid and progress: a softer teal (owner's palette, 2026-11-30: #2DD4BF on the dark canvas). */
  emerald: {
    bright: ['#5EEAD4', '#5EEAD4'],
    base: ['#14B8A6', '#2DD4BF'],
    solid: ['#0D9488', '#14A08F'],
    deep: ['#0F766E', '#0B5A53'],
    wash: ['#E0F7F3', '#112E2B'],
    ink: ['#FFFFFF', '#FFFFFF'],
    text: ['#0F766E', '#5EEAD4'],
    mark: ['#0F766E', '#5EEAD4'],
    chosen: ['#5EEAD4', '#16584F'],
  },
  /** New ayahs and reward (#F5BD42 on the dark canvas). */
  gold: {
    bright: ['#FAD176', '#F8D06F'],
    base: ['#F5BD42', '#F5BD42'],
    solid: ['#F2B533', '#F0B53A'],
    deep: ['#B7800F', '#8A6012'],
    wash: ['#FEF4DC', '#30270F'],
    ink: ['#3A2600', '#3A2600'],
    text: ['#875A00', '#F5C55A'],
    mark: ['#B7800F', '#F5C55A'],
    chosen: ['#FAD176', '#66500F'],
  },
  /** Old review: a soft indigo (#818CF8 on the dark canvas); the name stays 'blue' for every caller. */
  blue: {
    bright: ['#A5B4FC', '#A5B4FC'],
    base: ['#6366F1', '#818CF8'],
    solid: ['#5B5EEA', '#6366F1'],
    deep: ['#4338CA', '#3730A3'],
    wash: ['#EEF0FF', '#1D1F3E'],
    ink: ['#FFFFFF', '#FFFFFF'],
    text: ['#4F46E5', '#A5B4FC'],
    mark: ['#4338CA', '#A5B4FC'],
    chosen: ['#A5B4FC', '#383C8A'],
  },
  coral: {
    bright: ['#FF9F92', '#F59486'],
    base: ['#F26B5E', '#EC6A5C'],
    solid: ['#E04E40', '#D94D40'],
    deep: ['#A8352B', '#80271E'],
    wash: ['#FFE9E5', '#3A1C1D'],
    ink: ['#FFFFFF', '#FFFFFF'],
    text: ['#B8442F', '#FF9384'],
    mark: ['#A8352B', '#FF9384'],
    chosen: ['#FF9F92', '#7A2E27'],
  },
  sand: {
    bright: ['#EEDFCC', '#D9C6AC'],
    base: ['#D9C2A6', '#C9AF8E'],
    solid: ['#DCC4A6', '#D3BA98'],
    deep: ['#A08A72', '#7C6851'],
    wash: ['#F7F0E7', '#2D2720'],
    ink: ['#3B2A0C', '#3B2A0C'],
    text: ['#76603F', '#DCC5A3'],
    mark: ['#A08A72', '#DCC5A3'],
    chosen: ['#EEDFCC', '#5E4F3C'],
  },
  /** Reading (a khatm): the mushaf read, not recalled. Never a memorization state. */
  violet: {
    bright: ['#C7A8FF', '#B596F5'],
    base: ['#9B6BF2', '#9A72F0'],
    solid: ['#8A55EE', '#8250E6'],
    deep: ['#5E2FC0', '#48259A'],
    wash: ['#F1EAFF', '#251B3D'],
    ink: ['#FFFFFF', '#FFFFFF'],
    text: ['#6A3BD6', '#C3A6FF'],
    mark: ['#5E2FC0', '#C3A6FF'],
    chosen: ['#C7A8FF', '#4B3388'],
  },
};

/** Light and dark kept beside each dynamic colour, so JavaScript can resolve one. */
const pairs = new WeakMap<object, readonly [string, string]>();
/** Android and web stay light; iOS follows the app's appearance (the phone's, or the reciter's override). */
const fixed: Scheme | null = THEMED ? null : 'light';

/** A colour that follows the phone natively (iOS), or the fixed theme's value. */
function themed(pair: readonly [string, string]): ColorValue {
  if (fixed) return pair[fixed === 'dark' ? 1 : 0];
  const value = DynamicColorIOS({ light: pair[0], dark: pair[1] });
  pairs.set(value as object, pair);
  return value;
}

/** A colour as a plain string in the given theme: a token, or a string passed straight through. */
export function resolve(value: ColorValue, scheme: Scheme): string {
  if (typeof value === 'string') return value;
  const pair = pairs.get(value as object);
  return pair ? pair[scheme === 'dark' ? 1 : 0] : String(value);
}

const mapValues = <K extends string, A, B>(record: Record<K, A>, fn: (value: A) => B) =>
  Object.fromEntries(Object.entries(record).map(([key, value]) => [key, fn(value as A)])) as Record<K, B>;

type NeutralName = keyof typeof neutrals;
type NightName = keyof typeof night;
export type ColorName = NeutralName | NightName;
export type HueRamp = Record<Role, ColorValue>;
export type Palette = { color: Record<ColorName, string>; hue: Record<HueName, Record<Role, string>> };

/** The tokens as native dynamic colours: use them in styles. */
export const color: Record<ColorName, ColorValue> = { ...mapValues(neutrals, themed), ...night };
export const hue: Record<HueName, HueRamp> = mapValues(hues, (ramp) => mapValues(ramp, themed));

const paletteOf = (index: 0 | 1): Palette => ({
  color: { ...mapValues(neutrals, (pair) => pair[index]), ...night },
  hue: mapValues(hues, (ramp) => mapValues(ramp, (pair) => pair[index])),
});
/** The tokens as plain strings, per theme. */
export const palettes: Record<Scheme, Palette> = { light: paletteOf(0), dark: paletteOf(1) };

/** The theme being drawn: the fixed one, or the phone's; so JS and native always agree. */
export function useScheme(): Scheme {
  const scheme = useColorScheme();
  return fixed ?? (scheme === 'dark' ? 'dark' : 'light');
}

/** The tokens as plain strings in the current theme, for SVG, tints, gradients and animation. */
export function usePalette(): Palette {
  return palettes[useScheme()];
}

/** Colour carries meaning, the same meaning on every screen and in both themes. */
export const kindHue: Record<TaskKind, HueName> = { old: 'blue', recent: 'emerald', new: 'gold', rescue: 'coral' };
export const ratingHue: Record<Confidence, HueName> = { solid: 'emerald', shaky: 'sand', weak: 'coral' };
/** Reading's one colour, wherever reading is shown. */
export const readHue: HueName = 'violet';

/**
 * Corners. control 12 (small buttons, chips, inputs' inner parts), field 14 (text and search fields, small tiles),
 * soft 16 (list cards, stat tiles), round 20 (content cards), sheet 28 (a sheet's top corners); tile, card and panel
 * are the chunky controls' own and keep their values.
 */
export const radius = { control: 12, field: 14, soft: 16, tile: 18, round: 20, sheet: 28, card: 28, panel: 36, full: 999 } as const;
/** The four-point scale (DESIGN_STANDARDS §5): 2, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64. */
export const space = { xxs: 2, xs: 4, s: 8, m: 12, l: 16, ml: 20, xl: 24, xxl: 32, wide: 40, xxxl: 48, huge: 64 } as const;
/** Text and controls sit 16 from the screen edge; panels sit 12 from it. */
export const margin = { screen: 16, panel: 12 } as const;
/**
 * The darker lip under every chunky control, and the outline around cards: lighter than the first
 * Brilliant-style build (owner's notes, 2026-11-30: thin borders, layered surfaces, less heavy shadow).
 */
export const lip = 3;
export const outline = 1;

/** Durations in ms: entrances, steps, fills and breathing; a sheet's in and out, and a plain fade. */
export const motion = { enter: 420, step: 320, fill: 900, breathe: 5000, sheetIn: 200, sheetOut: 150, fade: 200 } as const;

/** Meaning by role, so a screen says what it means: success is the solid teal, warning sand, error coral. */
export const status = { success: 'emerald', warning: 'sand', error: 'coral' } as const satisfies Record<string, HueName>;
/** How far a pressed glyph or text fades, a pressed filled face, and a control that cannot be used yet. */
export const opacity = { pressed: 0.5, pressedFace: 0.7, disabled: 0.4 } as const;
/** SF Symbol sizes in use: a small mark beside a caption, inline with a label, a row's icon, a header glyph, a large icon. */
export const icon = { xs: 13, s: 16, m: 18, l: 20, xl: 24 } as const;
/** Control heights: the touch minimum, a small button, a field or a standard button, the primary action. */
export const control = { minTouch: 44, small: 44, field: 48, button: 52, primary: 56 } as const;
/** Border widths: the hairline outline, a chosen control's edge, a strong ring. */
export const stroke = { hair: 1, chosen: 1.5, strong: 2 } as const;

/**
 * Sign-in providers' own colours, as their guidelines fix them (light, dark: equal, they never change with the theme).
 * Google's light button: white fill, a 1 pt #747775 stroke, #1F1F1F words, and its four-colour G
 * (developers.google.com/identity/branding-guidelines). Apple's white-outline button: black outline and words on white.
 */
const brandPairs = {
  googleFill: ['#FFFFFF', '#FFFFFF'],
  googleStroke: ['#747775', '#747775'],
  googleText: ['#1F1F1F', '#1F1F1F'],
  googleRed: ['#EA4335', '#EA4335'],
  googleBlue: ['#4285F4', '#4285F4'],
  googleYellow: ['#FBBC05', '#FBBC05'],
  googleGreen: ['#34A853', '#34A853'],
  appleFill: ['#FFFFFF', '#FFFFFF'],
  appleLine: ['#000000', '#000000'],
} as const satisfies Record<string, readonly [string, string]>;
/** The brand colours as plain strings (both themes are the same), so svg fills and borders can read them. */
export const brand = mapValues(brandPairs, ([light]) => light as string);

/**
 * Border colours as plain strings in the app's own theme. iOS resolves a dynamic colour for a border once, when the
 * view is first drawn, against the phone's appearance rather than the app's: with the app set to Light on a phone in
 * Dark (or the reverse) borders drawn after launch took the other theme's colour (UI audit, 2026-12-01). Shared
 * components set their borders from this; backgrounds and text follow the app's appearance and need nothing.
 */
export function useLines() {
  const { color: c, hue: h } = usePalette();
  return {
    hairline: c.hairline,
    rule: c.rule,
    pillLine: c.pillLine,
    text: c.text,
    muted: c.muted,
    faint: c.faint,
    surface: c.surface,
    raised: c.raised,
    dotRing: c.dotRing,
    dotAhead: c.dotAhead,
    medalOffLine: c.medalOffLine,
    lockedRing: c.lockedRing,
    nightLine: c.nightLine,
    hue: h,
  };
}
