/**
 * A mushaf page in the translation view (app/mushaf.tsx): its ayahs one under another, each in the page's
 * own QCF glyphs (the bundled text until the page's font is on the phone) with the chosen translation
 * under it. Tap anywhere shows or hides the reader's controls; holding an ayah opens its sheet.
 */
import { memo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ayahRef, surahs } from '@/data/quran';
import { arabicDigits } from '@/lib/arabic';
import { type HighlightColor } from '@/lib/marks';
import { qcfFamily, qcfPage, qcfPageRange, type QcfStyle } from '@/lib/qcf';
import { useQcfFont } from '@/lib/qcf-fonts';
import { ayahText } from '@/lib/quran-text';
import { translationOf } from '@/lib/translations';
import { themeOf } from '@/lib/mushaf-shade';
import { footnotesOf, useTranslation } from '@/lib/translation-files';
import { type Footnote } from '@/lib/translations';
import { feel } from '@/ui/core';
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
        // Themes section the ayahs here (owner's choice): a break with the theme's words where one begins (or carries
        // on from the page before), then its ayahs; no shading, which is the page view's way.
        const tint = id === active ? color.ayahGlass : highlights?.has(id) ? hue[highlights.get(id)!].wash : undefined;
        const theme = themeOf(id);
        const opens = theme && (theme.range.start === id || id === start);
        return (
          <View key={id}>
            {ref.ayah === 1 ? (
              <Txt variant="label" tone="emerald" center style={styles.surah}>
                {surahs[ref.surah.n - 1].en}
              </Txt>
            ) : null}
            {opens ? (
              <View style={styles.theme} accessibilityRole="header">
                <View style={styles.themeRule} />
                <Txt variant="caption" tone="text" center style={styles.themeText}>
                  {theme.text}
                </Txt>
                <View style={styles.themeRule} />
              </View>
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
              {text.state === 'ready' ? (
                <Noted text={text.texts[id - 1]} footnotes={footnotesOf(translation, id)} rtl={rtl} label={`${ref.surah.en} ${ref.ayah}`} />
              ) : (
                <Txt variant="body" style={rtl ? styles.rtl : undefined}>
                  {text.state === 'failed' ? 'The translation could not be read.' : ' '}
                </Txt>
              )}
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

const SUPERSCRIPT: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
const raised = (n: string) => [...n].map((d) => SUPERSCRIPT[d] ?? d).join('');

/**
 * An ayah's translation with its footnotes (Saheeh International's, bundled: lib/translation-files
 * `footnotesOf`): a small raised number after the word a note is on; a tap opens the note under the ayah,
 * a second tap closes it. Inline rather than a sheet (owner: fewer sheets). Without footnotes, the text alone.
 */
export function Noted({ text, footnotes, rtl, label }: { text: string; footnotes: Footnote[]; rtl: boolean; label: string }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!footnotes.length)
    return (
      <Txt variant="body" style={rtl ? styles.rtl : undefined}>
        {text}
      </Txt>
    );
  const parts: React.ReactNode[] = [];
  let from = 0;
  for (const f of footnotes) {
    parts.push(text.slice(from, f.at));
    parts.push(
      <Text
        key={f.n}
        accessibilityRole="button"
        accessibilityLabel={`Footnote ${f.n}`}
        accessibilityState={{ expanded: open === f.n }}
        onPress={() => {
          feel.select();
          setOpen((o) => (o === f.n ? null : f.n));
        }}
        style={styles.mark}>
        {raised(f.n)}
      </Text>,
    );
    from = f.at;
  }
  parts.push(text.slice(from));
  const note = footnotes.find((f) => f.n === open);
  return (
    <>
      <Txt variant="body" style={rtl ? styles.rtl : undefined}>
        {parts}
      </Txt>
      {note ? (
        <View style={styles.note} accessible accessibilityLabel={`${label}, footnote ${note.n}: ${note.note}`}>
          <Txt variant="caption" tone="text">
            <Text style={styles.noteNumber}>{note.n}. </Text>
            {note.note}
          </Txt>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  mark: { color: hue.emerald.text, fontFamily: 'HankenGrotesk_700Bold', fontSize: 18 },
  note: { borderLeftWidth: 2, borderLeftColor: hue.emerald.base, paddingLeft: space.m, paddingVertical: space.xs },
  noteNumber: { color: hue.emerald.text, fontFamily: 'HankenGrotesk_700Bold' },
  list: { paddingHorizontal: margin.screen, paddingTop: 72, paddingBottom: 120, gap: space.xs },
  surah: { marginTop: space.l, marginBottom: space.s },
  theme: { flexDirection: 'row', alignItems: 'center', gap: space.m, marginTop: space.l, marginBottom: space.xs },
  themeRule: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: color.hairline },
  themeText: { flexShrink: 1, maxWidth: '78%', fontFamily: 'HankenGrotesk_600SemiBold' },
  ayah: { gap: space.s, paddingVertical: space.m, paddingHorizontal: space.s, borderRadius: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.hairline },
  glyphs: { color: color.text, fontSize: 26, lineHeight: 50, textAlign: 'right', writingDirection: 'rtl' },
  plain: { color: color.text, fontFamily: ARABIC, fontSize: 22, lineHeight: 44, textAlign: 'right', writingDirection: 'rtl' },
  rtl: { textAlign: 'right', writingDirection: 'rtl' },
  number: { marginTop: space.m },
});
