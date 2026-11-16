/**
 * A surah's name as mushaf header artwork: "سورة <name>" drawn as one glyph of
 * QUL's surah name header font (`assets/surah-banners/header-surah-name.ttf`,
 * CC BY 4.0, Naveed Ahmad and Muath Ahmed Ibn-Hassan; see SOURCES.md there).
 *
 * The font draws surah n at U+E000 + n, for surahs 2 to 114. It has no glyph
 * for Al-Fatiha: check `hasSurahNameArt` and set surah 1 in the Arabic face
 * (`SurahName` / `ARABIC_TITLE` in `surah.tsx`) instead.
 *
 * The glyph is a plain outline, so `color` tints it like any text. The font
 * must be registered under the family name `SurahNames` (in `FONTS`, type.tsx).
 *
 * Metrics (units per em 1024): ascent 819, descent 205, no line gap, so the
 * line box is exactly the font size. The ink runs from 170 below the baseline
 * to 804 above it at most; its middle sits about 1% of the size above the
 * middle of the line box, close enough to centre without an offset. Widths run
 * from 1.64 to 2.73 times the size (median 2.21): `surahNameArtWidth` gives it.
 */
import { type ColorValue, type StyleProp, StyleSheet, Text, type TextStyle } from 'react-native';

import { surahs, type Surah } from '@/data/quran';
import { surahTitle } from '@/lib/arabic';
import { color as tokens } from '@/ui/tokens';

/** The family name the font is registered under. */
export const SURAH_NAMES_FONT = 'SurahNames';

const FIRST = 2;
const LAST = 114;
const UNITS_PER_EM = 1024;

/** Advance width of each surah's glyph in font units, index = surah number; 0 where there is none. */
const ADVANCE = [
  0, 0, 2301, 2644, 2152, 2267, 2487, 2626, 2517, 2216, 1968, 1798, 2226, 2088, 2583, 2401, 1992, 2439, 2371, 2130, 1771,
  2412, 1953, 2453, 1886, 2338, 2439, 2176, 2530, 2783, 2072, 2180, 2438, 2529, 1873, 2189, 1677, 2500, 2001, 2161, 2119,
  2185, 2374, 2425, 2410, 2441, 2629, 2079, 2153, 2628, 1886, 2469, 2091, 2258, 2276, 2190, 2302, 2278, 2427, 2180, 2528,
  2105, 2243, 2629, 2314, 2317, 2547, 1912, 1987, 2114, 2344, 1720, 1977, 2205, 2186, 2414, 2565, 2795, 1957, 2500, 2115,
  2416, 2629, 2612, 2628, 2143, 2301, 2212, 2538, 2260, 1916, 2359, 2017, 2268, 2198, 2014, 2055, 2290, 2093, 2092, 2620,
  2548, 2323, 2229, 2331, 2202, 2195, 2337, 2625, 2633, 2130, 2011, 2705, 2133, 2173,
] as const;

type SurahRef = Surah | number;
const numberOf = (s: SurahRef): number => (typeof s === 'number' ? s : s.n);

/** True when the font has artwork for this surah (every surah but Al-Fatiha). */
export function hasSurahNameArt(surah: SurahRef): boolean {
  const n = numberOf(surah);
  return Number.isInteger(n) && n >= FIRST && n <= LAST;
}

/** The character that draws this surah's name, or null when the font has none. */
export function surahNameCodepoint(surah: SurahRef): number | null {
  return hasSurahNameArt(surah) ? 0xe000 + numberOf(surah) : null;
}

/** Surah number → character, for the surahs the font covers. */
export const SURAH_NAME_GLYPHS: Readonly<Record<number, string>> = Object.fromEntries(
  Array.from({ length: LAST - FIRST + 1 }, (_, i) => [FIRST + i, String.fromCharCode(0xe000 + FIRST + i)]),
);

/** Width in points of the artwork at `size`, or 0 when there is none. */
export function surahNameArtWidth(surah: SurahRef, size: number): number {
  return hasSurahNameArt(surah) ? (ADVANCE[numberOf(surah)] / UNITS_PER_EM) * size : 0;
}

type Props = {
  surah: SurahRef;
  /** Font size in points; the artwork is this tall and about 2.2 times as wide. */
  size: number;
  color?: ColorValue;
  style?: StyleProp<TextStyle>;
};

/**
 * The surah's name as header artwork. Renders nothing for a surah the font
 * lacks (Al-Fatiha); check `hasSurahNameArt` first to show a fallback.
 */
export function SurahNameArt({ surah, size, color = tokens.text, style }: Props) {
  const glyph = SURAH_NAME_GLYPHS[numberOf(surah)];
  if (!glyph) return null;
  const s = typeof surah === 'number' ? surahs[surah - 1] : surah;
  return (
    <Text
      // A private-use character means nothing read aloud: read the name instead.
      accessibilityLabel={surahTitle(s)}
      accessibilityLanguage="ar"
      // The artwork is drawn at a set size; the name beside it scales with the reader's text size.
      allowFontScaling={false}
      numberOfLines={1}
      style={[styles.art, { fontSize: size, lineHeight: size, color }, style]}>
      {glyph}
    </Text>
  );
}

const styles = StyleSheet.create({
  art: {
    fontFamily: SURAH_NAMES_FONT,
    includeFontPadding: false,
    textAlignVertical: 'center',
    writingDirection: 'rtl',
  },
});
