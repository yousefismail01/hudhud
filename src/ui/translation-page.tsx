/**
 * A mushaf page in the translation view (app/mushaf.tsx): its ayahs one under another, each in the page's
 * own QCF glyphs (the bundled text until the page's font is on the phone) with the chosen translation
 * under it. Tap anywhere shows or hides the reader's controls; holding an ayah opens its sheet.
 */
import { memo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ayahRef, surahs } from '@/data/quran';
import { arabicDigits } from '@/lib/arabic';
import { type HighlightColor } from '@/lib/marks';
import { qcfFamily, qcfPage, qcfPageRange, type QcfStyle } from '@/lib/qcf';
import { useQcfFont } from '@/lib/qcf-fonts';
import { ayahText } from '@/lib/quran-text';
import { translationOf } from '@/lib/translations';
import { useTranslation } from '@/lib/translation-files';
import { color, hue, margin, space } from '@/ui/tokens';
import { ARABIC, Txt } from '@/ui/type';

/** Each ayah's glyphs on a page, from its lines. */
function glyphsByAyah(page: number): Map<number, string> {
  const out = new Map<number, string>();
  for (const line of qcfPage(page)) {
    if (line.kind !== 'ayahs') continue;
    for (const w of line.words) out.set(w.ayah, (out.get(w.ayah) ?? '') + w.glyphs);
  }
  return out;
}

type Props = {
  page: number;
  width: number;
  translation: number;
  wanted: boolean;
  shade?: ReadonlyMap<number, number>;
  style?: QcfStyle;
  highlights?: ReadonlyMap<number, HighlightColor>;
  active?: number | null;
  onTap: () => void;
  onHold: (ayah: number) => void;
};

export const TranslationPage = memo(function TranslationPage({ page, width, translation, wanted, shade, style = 'plain', highlights, active, onTap, onHold }: Props) {
  const font = useQcfFont(page, wanted, false, style);
  const text = useTranslation(translation, wanted);
  const { start, end } = qcfPageRange(page);
  const glyphs = font.state === 'ready' ? glyphsByAyah(page) : null;
  const rtl = !!translationOf(translation).rtl;
  return (
    <ScrollView style={{ width }} contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
      {Array.from({ length: end - start + 1 }, (_, i) => start + i).map((id) => {
        const ref = ayahRef(id);
        const tint = id === active ? color.ayahGlass : highlights?.has(id) ? hue[highlights.get(id)!].wash : shade?.has(id) ? color.themeShade : undefined;
        return (
          <View key={id}>
            {ref.ayah === 1 ? (
              <Txt variant="label" tone="emerald" center style={styles.surah}>
                {surahs[ref.surah.n - 1].en}
              </Txt>
            ) : null}
            <Pressable
              onPress={onTap}
              onLongPress={() => onHold(id)}
              accessibilityRole="button"
              accessibilityLabel={`${ref.surah.en} ${ref.ayah}`}
              accessibilityHint="Hold for its actions"
              style={[styles.ayah, tint ? { backgroundColor: tint } : null]}>
              <Txt variant="micro" tone="muted">
                {ref.surah.n}:{ref.ayah}
              </Txt>
              {glyphs?.get(id) ? (
                <Text allowFontScaling={false} style={[styles.glyphs, { fontFamily: qcfFamily(page, style) }]}>
                  {glyphs.get(id)}
                </Text>
              ) : (
                <Text style={styles.plain}>
                  {ayahText(id)} ﴿{arabicDigits(ref.ayah)}﴾
                </Text>
              )}
              <Txt variant="body" style={rtl ? styles.rtl : undefined}>
                {text.state === 'ready' ? text.texts[id - 1] : text.state === 'failed' ? 'The translation needs a connection the first time.' : ' '}
              </Txt>
            </Pressable>
          </View>
        );
      })}
      <Txt variant="caption" center style={styles.number}>
        {page}
      </Txt>
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  list: { paddingHorizontal: margin.screen, paddingTop: 72, paddingBottom: 120, gap: space.xs },
  surah: { marginTop: space.l, marginBottom: space.s },
  ayah: { gap: space.s, paddingVertical: space.m, paddingHorizontal: space.s, borderRadius: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.hairline },
  glyphs: { color: color.text, fontSize: 26, lineHeight: 50, textAlign: 'right', writingDirection: 'rtl' },
  plain: { color: color.text, fontFamily: ARABIC, fontSize: 22, lineHeight: 44, textAlign: 'right', writingDirection: 'rtl' },
  rtl: { textAlign: 'right', writingDirection: 'rtl' },
  number: { marginTop: space.m },
});
