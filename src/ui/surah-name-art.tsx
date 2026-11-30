/**
 * A surah's name as mushaf header artwork: "سورة <name>" drawn as one glyph of QUL's surah-name font
 * (`assets/surah-banners/surah-names.ttf`, built by `scripts/build-surah-names.py` from QUL's
 * "QCF_FullSurah_HD_COLOR"; see SOURCES.md there). Every surah has one, Al-Fatiha included.
 *
 * The glyph is a plain outline (the font's colour layer is dropped), so `color` tints it like any text. The font
 * must be registered under the family name `SurahNames` (in `FONTS`, type.tsx).
 *
 * The build sets the font's line box to the names' ink (`lineEms` of the size), so the artwork is drawn at
 * font size `size / lineEms` to be exactly `size` tall; widths run from about 1.7 to 2.8 times the height
 * (`surahNameArtWidth`).
 */
import { type ColorValue, type StyleProp, StyleSheet, Text, type TextStyle } from 'react-native';

import table from '@/data/surah-name-glyphs.json';
import { surahs, type Surah } from '@/data/quran';
import { surahTitle } from '@/lib/arabic';
import { color as tokens } from '@/ui/tokens';

/** The family name the font is registered under. */
export const SURAH_NAMES_FONT = 'SurahNames';

const { codes, advance, lineEms } = table as { codes: string[]; advance: number[]; lineEms: number };

/** The font size that draws the artwork 1 point tall (draw it `size` tall at `size * SURAH_NAME_SCALE`). */
export const SURAH_NAME_SCALE = 1 / lineEms;

type SurahRef = Surah | number;
const numberOf = (s: SurahRef): number => (typeof s === 'number' ? s : s.n);

/** True when the font has artwork for this surah (all 114). */
export function hasSurahNameArt(surah: SurahRef): boolean {
  const n = numberOf(surah);
  return Number.isInteger(n) && n >= 1 && n <= codes.length;
}

/** The character that draws this surah's name, or null when there is none. */
export function surahNameCodepoint(surah: SurahRef): number | null {
  return hasSurahNameArt(surah) ? codes[numberOf(surah) - 1].codePointAt(0)! : null;
}

/** Surah number → character. */
export const SURAH_NAME_GLYPHS: Readonly<Record<number, string>> = Object.fromEntries(codes.map((c, i) => [i + 1, c]));

/** Width in points of the artwork `size` tall, or 0 when there is none. */
export function surahNameArtWidth(surah: SurahRef, size: number): number {
  return hasSurahNameArt(surah) ? (advance[numberOf(surah) - 1] / lineEms) * size : 0;
}

type Props = {
  surah: SurahRef;
  /** The artwork's height in points; it is about 1.7 to 2.8 times as wide. */
  size: number;
  color?: ColorValue;
  style?: StyleProp<TextStyle>;
};

/**
 * The surah's name as header artwork.
 */
export function SurahNameArt({ surah, size, color = tokens.text, style }: Props) {
  const glyph = SURAH_NAME_GLYPHS[numberOf(surah)];
  if (!glyph) return null;
  const s = typeof surah === 'number' ? surahs[surah - 1] : surah;
  return (
    <Text
      // A presentation-form character reads as nothing useful: read the name instead.
      accessibilityLabel={surahTitle(s)}
      accessibilityLanguage="ar"
      // The artwork is drawn at a set size; the name beside it scales with the reader's text size.
      allowFontScaling={false}
      numberOfLines={1}
      style={[styles.art, { fontSize: size * SURAH_NAME_SCALE, lineHeight: size, color }, style]}>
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
