/**
 * What holding an ayah in the mushaf opens (app/mushaf.tsx): save it, play from it, its translation (and
 * the library to choose another), copy or share it, and highlight it. One sheet, every action in view.
 */
import * as Clipboard from 'expo-clipboard';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { Pressable, Share, StyleSheet, View } from 'react-native';

import { type AyahRange, ayahRef } from '@/data/quran';
import { HIGHLIGHT_COLORS, type HighlightColor } from '@/lib/marks';
import { type AyahHifz } from '@/lib/mushaf-hifz';
import { ayahCitation, shareText } from '@/lib/quran-text';
import { translationOf } from '@/lib/translations';
import { useTranslation } from '@/lib/translation-files';
import { feel, KeyChip } from '@/ui/core';
import { Sheet } from '@/ui/sheet';
import { color, hue, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

type Props = {
  ayah: number | null;
  translation: number;
  saved: boolean;
  highlight: HighlightColor | null;
  onClose: () => void;
  onSave: () => void;
  onHighlight: (color: HighlightColor | null) => void;
  /** Recitation from this ayah to the end of its surah. */
  onPlay?: () => void;
  /** This ayah recited again and again (hifz). */
  onRepeat?: () => void;
  /** Where the ayah stands in the reciter's hifz (lib/mushaf-hifz), and the theme it is in. */
  hifz?: AyahHifz | null;
  theme?: string | null;
  /** Today's task it is in: start it. */
  onStartTask?: () => void;
  /** Not started: put its surah first in Up next, or mark its section memorized. */
  onMemorizeNext?: () => void;
  onMarkMemorized?: () => void;
  /** Memorized: log a review of its section done away from a task. */
  onLogReview?: () => void;
  /** A khatm is going and this ayah is ahead of it: read to here. */
  onReadToHere?: () => void;
  /** The ayah's tafsir (app/tafsir.tsx). */
  onTafsir?: () => void;
  /** Verses this one resembles (lib/similar), each opening that ayah. */
  similar?: readonly AyahRange[];
  onOpenAyah?: (ayah: number) => void;
};

export function AyahSheet({ ayah, translation, saved, highlight, onClose, onSave, onHighlight, onPlay, onRepeat, hifz, theme, onStartTask, onMemorizeNext, onMarkMemorized, onLogReview, onReadToHere, onTafsir, similar, onOpenAyah }: Props) {
  const text = useTranslation(translation, ayah !== null);
  const meaning = ayah !== null && text.state === 'ready' ? text.texts[ayah - 1] : null;
  const ref = ayah !== null ? ayahRef(ayah) : null;
  const copy = async () => {
    if (ayah === null) return;
    await Clipboard.setStringAsync(shareText(ayah, meaning));
    feel.done();
    onClose();
  };
  const share = () => {
    if (ayah === null) return;
    void Share.share({ message: shareText(ayah, meaning) });
  };
  return (
    <Sheet visible={ayah !== null} title={ayah !== null ? ayahCitation(ayah) : ''} onClose={onClose}>
      {hifz ? (
        <View style={styles.status}>
          <View style={[styles.dot, { backgroundColor: hifz.tone === 'muted' ? color.faint : hue[hifz.tone].base }]} />
          <View style={styles.flex}>
            <Txt variant="label" tone={hifz.tone === 'muted' ? 'muted' : hifz.tone} style={styles.bold}>
              {hifz.line}
            </Txt>
            {/* The theme in full, however long (owner: a cut theme said too little). */}
            {theme ? <Txt variant="caption">{theme}</Txt> : null}
          </View>
        </View>
      ) : null}
      {hifz ? (
        <View style={styles.row}>
          {hifz.task && onStartTask ? <Action symbol="play.circle.fill" label="Start" tone="emerald" onPress={onStartTask} /> : null}
          {!hifz.task && hifz.notStarted && onMemorizeNext ? <Action symbol="sparkles" label="Memorize next" tone="emerald" onPress={onMemorizeNext} /> : null}
          {!hifz.task && hifz.notStarted && onMarkMemorized ? <Action symbol="checkmark.circle" label="Mark memorized" tone="emerald" onPress={onMarkMemorized} /> : null}
          {!hifz.task && !hifz.notStarted && onLogReview ? <Action symbol="plus.circle" label="Log a review" tone="emerald" onPress={onLogReview} /> : null}
          {onReadToHere ? <Action symbol="book" label="Read to here" tone="blue" onPress={onReadToHere} /> : null}
        </View>
      ) : null}
      <View style={styles.row}>
        <Action symbol={saved ? 'bookmark.fill' : 'bookmark'} label={saved ? 'Saved' : 'Save'} tone="coral" selected={saved} onPress={onSave} />
        {onPlay ? <Action symbol="play.fill" label="Play" tone="emerald" onPress={onPlay} /> : null}
        {onRepeat ? <Action symbol="repeat" label="Repeat" tone="emerald" onPress={onRepeat} /> : null}
        {onTafsir ? <Action symbol="text.book.closed" label="Tafsir" tone="blue" onPress={onTafsir} /> : null}
      </View>

      <View style={styles.card}>
        <Txt variant="body">
          {ref ? (
            <Txt variant="body" tone="coral">
              {ref.ayah}.{' '}
            </Txt>
          ) : null}
          {meaning ?? (text.state === 'failed' ? 'The translation could not be read.' : 'Loading…')}
        </Txt>
        {/* One translation (Saheeh International, from QUL): named, nothing to choose. */}
        <View style={styles.source}>
          <Txt variant="label" tone="emerald" style={styles.flex}>
            {translationOf(translation).name}
          </Txt>
        </View>
      </View>

      {similar?.length && onOpenAyah ? (
        <View style={styles.similar}>
          <Txt variant="micro" tone="muted">
            Similar to
          </Txt>
          <View style={styles.chips}>
            {similar.slice(0, 6).map((r) => (
              <KeyChip key={r.start} tone="sand" label={ayahCitation(r.start)} hint="Opens that ayah" onPress={() => onOpenAyah(r.start)} />
            ))}
          </View>
        </View>
      ) : null}

      <View style={styles.row}>
        <Action symbol="doc.on.doc" label="Copy" tone="blue" onPress={() => void copy()} />
        <Action symbol="square.and.arrow.up" label="Share" tone="blue" onPress={share} />
      </View>

      <View style={styles.colors} accessibilityLabel="Highlight">
        <Swatch color={null} selected={highlight === null} onPress={() => onHighlight(null)} />
        {HIGHLIGHT_COLORS.map((c) => (
          <Swatch key={c} color={c} selected={highlight === c} onPress={() => onHighlight(c)} />
        ))}
      </View>
    </Sheet>
  );
}

function Action({ symbol, label, tone, selected, onPress }: { symbol: SFSymbol; label: string; tone: 'emerald' | 'coral' | 'blue'; selected?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
      <SymbolView accessible={false} name={symbol} size={20} tintColor={hue[tone].text} />
      <Txt variant="label" tone={tone} numberOfLines={1}>
        {label}
      </Txt>
    </Pressable>
  );
}

function Swatch({ color: c, selected, onPress }: { color: HighlightColor | null; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={c ? `Highlight ${c}` : 'No highlight'}
      accessibilityState={{ selected }}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={[styles.swatch, c ? { backgroundColor: hue[c].base } : styles.none, selected && styles.chosen]}>
      {c ? null : <SymbolView accessible={false} name="nosign" size={20} tintColor={color.muted} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.s },
  similar: { gap: space.s },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  status: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  dot: { width: 12, height: 12, borderRadius: 6 },
  bold: { fontFamily: 'HankenGrotesk_700Bold' },
  action: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.s,
    minHeight: 52,
    borderRadius: radius.tile,
    backgroundColor: color.raised,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: color.hairline,
  },
  pressed: { opacity: 0.6 },
  card: { borderRadius: radius.tile, backgroundColor: color.raised, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: color.hairline, padding: space.l, gap: space.m },
  source: { flexDirection: 'row', alignItems: 'center', minHeight: 32 },
  flex: { flex: 1 },
  colors: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: space.s, paddingVertical: space.s },
  swatch: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  none: { borderWidth: 1.5, borderColor: color.hairline },
  chosen: { borderWidth: 3, borderColor: color.text },
});
