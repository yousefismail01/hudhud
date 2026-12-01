/**
 * A mushaf page in the translation view (app/mushaf.tsx): its ayahs one under another, each in the page's
 * own QCF glyphs (the bundled text until the page's font is on the phone) with the chosen translation
 * under it. A surah begins as on the printed page: its frame (ui/surah-frame.tsx) and the basmala (none
 * before At-Tawbah, and Al-Fatihah's is its first ayah). While the reader recites, the ayah being recited is
 * scrolled into view (`follow`). Tap anywhere shows or hides the reader's controls; holding an ayah opens its sheet.
 */
import { type ComponentRef, memo, useEffect, useRef, useState } from 'react';
import { type LayoutChangeEvent, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ayahRef } from '@/data/quran';
import { arabicDigits } from '@/lib/arabic';
import { type HighlightColor } from '@/lib/marks';
import { BISMILLAH_GLYPHS, BISMILLAH_PAGE, qcfFamily, qcfPage, qcfPageRange, type QcfStyle } from '@/lib/qcf';
import { useQcfFont } from '@/lib/qcf-fonts';
import { ayahText } from '@/lib/quran-text';
import { translationOf } from '@/lib/translations';
import { themeOf } from '@/lib/mushaf-shade';
import { footnotesOf, useTranslation } from '@/lib/translation-files';
import { type Footnote } from '@/lib/translations';
import { feel } from '@/ui/core';
import { SurahFrame } from '@/ui/surah-frame';
import { margin, space, usePalette } from '@/ui/tokens';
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
  /** The ayah being recited: scrolled into view when it is on this page. */
  follow?: number | null;
  onTap: () => void;
  onHold: (ayah: number) => void;
};

/** Where the ayah being recited rests in view: this far below the top, clear of the reader's controls. */
const FOLLOW_TOP = 140;
/** The frame's height over a surah's first ayah. */
const FRAME_HEIGHT = 64;

export const TranslationPage = memo(function TranslationPage({ page, width, translation, wanted, shade, style = 'plain', highlights, active, follow, onTap, onHold }: Props) {
  const font = useQcfFont(page, wanted, false, style);
  const opening = useQcfFont(BISMILLAH_PAGE, wanted, false, style);
  // Each ayah's place in the list, to bring the one being recited into view (once laid out, if it is not yet).
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const tops = useRef(new Map<number, number>());
  const pending = useRef<number | null>(null);
  const reveal = (ayah: number) => {
    const y = tops.current.get(ayah);
    if (y === undefined) {
      pending.current = ayah;
      return;
    }
    pending.current = null;
    list.current?.scrollTo({ y: Math.max(0, y - FOLLOW_TOP), animated: true });
  };
  useEffect(() => {
    const { start: first, end: last } = qcfPageRange(page);
    if (follow != null && follow >= first && follow <= last) reveal(follow);
  }, [follow, page]);
  const placed = (id: number) => (e: LayoutChangeEvent) => {
    tops.current.set(id, e.nativeEvent.layout.y);
    if (pending.current === id) reveal(id);
  };
  const text = useTranslation(translation, wanted);
  const { start, end } = qcfPageRange(page);
  const glyphs = font.state === 'ready' ? glyphsByAyah(page) : null;
  const rtl = !!translationOf(translation).rtl;
  // The reader's own light or dark (the app's theme), as plain colours.
  const ink = usePalette();
  const c = ink.color;
  return (
    <ScrollView ref={list} style={{ width }} contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
      {Array.from({ length: end - start + 1 }, (_, i) => start + i).map((id) => {
        const ref = ayahRef(id);
        // Themes section the ayahs here (owner's choice): a break with the theme's words where one begins (or carries
        // on from the page before), then its ayahs; no shading, which is the page view's way.
        const tint = id === active ? c.ayahGlass : highlights?.has(id) ? ink.hue[highlights.get(id)!].wash : undefined;
        const theme = themeOf(id);
        const opens = theme && (theme.range.start === id || id === start);
        return (
          <View key={id} onLayout={placed(id)}>
            {ref.ayah === 1 ? (
              <View style={styles.opening}>
                <SurahFrame surah={ref.surah.n} width={width - margin.screen * 2} height={FRAME_HEIGHT} />
                {ref.surah.n !== 1 && ref.surah.n !== 9 ? (
                  opening.state === 'ready' ? (
                    <Text allowFontScaling={false} accessibilityLabel="Bismillah" style={[styles.bismillah, { color: c.text, fontFamily: qcfFamily(BISMILLAH_PAGE, style) }]}>
                      {BISMILLAH_GLYPHS.join('')}
                    </Text>
                  ) : (
                    <Text accessibilityLabel="Bismillah" style={[styles.plain, styles.center, { color: c.text }]}>
                      {ayahText(1)}
                    </Text>
                  )
                ) : null}
              </View>
            ) : null}
            {opens ? (
              <View style={styles.theme} accessibilityRole="header">
                <View style={[styles.themeRule, { backgroundColor: c.hairline }]} />
                <Txt variant="caption" center style={[styles.themeText, { color: c.text }]}>
                  {theme.text}
                </Txt>
                <View style={[styles.themeRule, { backgroundColor: c.hairline }]} />
              </View>
            ) : null}
            <Pressable
              onPress={onTap}
              onLongPress={() => onHold(id)}
              accessibilityRole="button"
              accessibilityLabel={`${ref.surah.en} ${ref.ayah}`}
              accessibilityHint="Hold for its actions"
              style={[styles.ayah, { borderBottomColor: c.hairline }, tint ? { backgroundColor: tint } : null]}>
              <Txt variant="micro" style={{ color: c.muted }}>
                {ref.surah.n}:{ref.ayah}
              </Txt>
              {glyphs?.get(id) ? (
                <Text allowFontScaling={false} style={[styles.glyphs, { color: c.text, fontFamily: qcfFamily(page, style) }]}>
                  {glyphs.get(id)}
                </Text>
              ) : (
                <Text style={[styles.plain, { color: c.text }]}>
                  {ayahText(id)} ﴿{arabicDigits(ref.ayah)}﴾
                </Text>
              )}
              {text.state === 'ready' ? (
                <Noted text={text.texts[id - 1]} footnotes={footnotesOf(translation, id)} rtl={rtl} label={`${ref.surah.en} ${ref.ayah}`} />
              ) : (
                <Txt variant="body" style={[{ color: c.text }, rtl ? styles.rtl : undefined]}>
                  {text.state === 'failed' ? 'The translation could not be read.' : ' '}
                </Txt>
              )}
            </Pressable>
          </View>
        );
      })}
      <Txt variant="caption" center style={[styles.number, { color: c.muted }]}>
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
  
  const ink = usePalette();
  const body = [{ color: ink.color.text }, rtl ? styles.rtl : undefined];
  const accent = { color: ink.hue.emerald.text };
  if (!footnotes.length)
    return (
      <Txt variant="body" style={body}>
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
        style={[styles.mark, accent]}>
        {raised(f.n)}
      </Text>,
    );
    from = f.at;
  }
  parts.push(text.slice(from));
  const note = footnotes.find((f) => f.n === open);
  return (
    <>
      <Txt variant="body" style={body}>
        {parts}
      </Txt>
      {note ? (
        <View style={[styles.note, { borderLeftColor: ink.hue.emerald.base }]} accessible accessibilityLabel={`${label}, footnote ${note.n}: ${note.note}`}>
          <Txt variant="caption" style={{ color: ink.color.text }}>
            <Text style={[styles.noteNumber, accent]}>{note.n}. </Text>
            {note.note}
          </Txt>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  mark: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 18 },
  note: { borderLeftWidth: 2, paddingLeft: space.m, paddingVertical: space.xs },
  noteNumber: { fontFamily: 'HankenGrotesk_700Bold' },
  list: { paddingHorizontal: margin.screen, paddingTop: 72, paddingBottom: 120, gap: space.xs },
  opening: { alignItems: 'center', gap: space.s, marginTop: space.l, marginBottom: space.s },
  bismillah: { fontSize: 26, lineHeight: 50, textAlign: 'center', writingDirection: 'rtl' },
  center: { textAlign: 'center' },
  theme: { flexDirection: 'row', alignItems: 'center', gap: space.m, marginTop: space.l, marginBottom: space.xs },
  themeRule: { flex: 1, height: StyleSheet.hairlineWidth },
  themeText: { flexShrink: 1, maxWidth: '78%', fontFamily: 'HankenGrotesk_600SemiBold' },
  ayah: { gap: space.s, paddingVertical: space.m, paddingHorizontal: space.s, borderRadius: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  glyphs: { fontSize: 26, lineHeight: 50, textAlign: 'right', writingDirection: 'rtl' },
  plain: { fontFamily: ARABIC, fontSize: 22, lineHeight: 44, textAlign: 'right', writingDirection: 'rtl' },
  rtl: { textAlign: 'right', writingDirection: 'rtl' },
  number: { marginTop: space.m },
});
