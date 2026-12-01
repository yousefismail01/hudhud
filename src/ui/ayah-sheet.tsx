/**
 * What holding an ayah opens (app/mushaf.tsx, app/recite.tsx), quiet and in order of weight (owner's design,
 * 2026-12-01): the surah and ayah; where it stands in the reciter's hifz, with one filled action for that state
 * and at most a quiet link beside it; four neutral actions (Play, Repeat, Save, Highlight, its colours shown only
 * once Highlight is tapped); the meaning in tabs (Translation, Tafsir inline from the bundled Ibn Kathir, Context:
 * the theme it is in); similar verses; then Copy and Share. Colour is kept for meaning: emerald for the action and
 * the chosen tab, the hifz state's own dot, the highlight colours.
 */
import * as Clipboard from 'expo-clipboard';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useState } from 'react';
import { type ColorValue, Pressable, ScrollView, Share, StyleSheet, useWindowDimensions, View } from 'react-native';

import { type AyahRange, ayahRef } from '@/data/quran';
import { HIGHLIGHT_COLORS, type HighlightColor } from '@/lib/marks';
import { type AyahHifz } from '@/lib/mushaf-hifz';
import { shareText } from '@/lib/quran-text';
import { translationOf } from '@/lib/translations';
import { useTranslation } from '@/lib/translation-files';
import { Button, feel } from '@/ui/core';
import { Sheet } from '@/ui/sheet';
import { TafsirText, useTafsir } from '@/ui/tafsir-text';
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
  /** The ayah's tafsir on its own page (app/tafsir.tsx): "Read in full" under the Tafsir tab. */
  onTafsir?: () => void;
  /** Verses this one resembles (lib/similar), each opening that ayah. */
  similar?: readonly AyahRange[];
  onOpenAyah?: (ayah: number) => void;
};

type Tab = 'translation' | 'tafsir' | 'context';

export function AyahSheet(props: Props) {
  const { ayah, onClose } = props;
  const ref = ayah !== null ? ayahRef(ayah) : null;
  return (
    <Sheet visible={ayah !== null} title={ref ? ref.surah.en : ''} message={ref ? `Surah ${ref.surah.n} · Ayah ${ref.ayah}` : undefined} onClose={onClose}>
      {/* Keyed by the ayah: a new ayah opens on its translation, its highlight colours closed. */}
      {ayah !== null ? <Body key={ayah} {...props} ayah={ayah} /> : null}
    </Sheet>
  );
}

function Body({ ayah, translation, saved, highlight, onClose, onSave, onHighlight, onPlay, onRepeat, hifz, theme, onStartTask, onMemorizeNext, onMarkMemorized, onLogReview, onReadToHere, onTafsir, similar, onOpenAyah }: Props & { ayah: number }) {
  const { height } = useWindowDimensions();
  const text = useTranslation(translation, true);
  const meaning = text.state === 'ready' ? text.texts[ayah - 1] : null;
  const [tab, setTab] = useState<Tab>('translation');
  const [colours, setColours] = useState(false);
  const tafsir = useTafsir(tab === 'tafsir' ? ayah : null);
  const copy = async () => {
    await Clipboard.setStringAsync(shareText(ayah, meaning));
    feel.done();
    onClose();
  };
  const share = () => void Share.share({ message: shareText(ayah, meaning) });

  // One filled action for where the ayah stands, and at most a quiet link under it.
  const primary =
    hifz?.task && onStartTask
      ? { label: 'Start today’s task', symbol: 'play.fill' as SFSymbol, onPress: onStartTask }
      : hifz && !hifz.task && hifz.notStarted && onMemorizeNext
        ? { label: 'Memorize next', symbol: 'sparkles' as SFSymbol, onPress: onMemorizeNext }
        : hifz && !hifz.task && !hifz.notStarted && onLogReview
          ? { label: 'Log a review', symbol: 'checkmark' as SFSymbol, onPress: onLogReview }
          : null;
  const links = [
    hifz && !hifz.task && hifz.notStarted && onMarkMemorized ? { label: 'Mark as memorized', symbol: 'checkmark' as SFSymbol, onPress: onMarkMemorized } : null,
    onReadToHere ? { label: 'Read to here', symbol: 'book' as SFSymbol, onPress: onReadToHere } : null,
  ].filter((l) => l !== null);
  const tabs: { key: Tab; label: string }[] = [
    { key: 'translation', label: 'Translation' },
    { key: 'tafsir', label: 'Tafsir' },
    ...(theme ? [{ key: 'context' as const, label: 'Context' }] : []),
  ];

  return (
    <ScrollView style={{ maxHeight: height * 0.68 }} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
      {hifz ? (
        <View style={styles.status} accessible accessibilityLabel={hifz.line}>
          <View style={[styles.dot, { backgroundColor: hifz.tone === 'muted' ? color.faint : hue[hifz.tone].base }]} />
          <Txt variant="caption" tone="text">
            {hifz.line}
          </Txt>
        </View>
      ) : null}

      {primary || links.length ? (
        <View style={styles.cta}>
          {primary ? <Button kind="go" tone="emerald" symbol={primary.symbol} label={primary.label} onPress={primary.onPress} feedback={feel.commit} /> : null}
          {links.map((l) => (
            <Pressable
              key={l.label}
              accessibilityRole="button"
              accessibilityLabel={l.label}
              onPress={() => {
                feel.select();
                l.onPress();
              }}
              style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
              <SymbolView accessible={false} name={l.symbol} size={15} weight="semibold" tintColor={hue.emerald.text} />
              <Txt variant="label" tone="emerald" style={styles.bold}>
                {l.label}
              </Txt>
            </Pressable>
          ))}
        </View>
      ) : null}

      <View style={styles.rule} />

      <View style={styles.actions}>
        {onPlay ? <Action symbol="play.fill" label="Play" onPress={onPlay} /> : null}
        {onRepeat ? <Action symbol="repeat" label="Repeat" onPress={onRepeat} /> : null}
        <Action symbol={saved ? 'bookmark.fill' : 'bookmark'} label={saved ? 'Saved' : 'Save'} selected={saved} onPress={onSave} />
        <Action
          symbol="highlighter"
          label="Highlight"
          selected={colours}
          dot={highlight ? hue[highlight].base : undefined}
          onPress={() => setColours((c) => !c)}
        />
      </View>
      {/* The colours only once Highlight is tapped. */}
      {colours ? (
        <View style={styles.colors} accessibilityLabel="Highlight colours">
          <Swatch color={null} selected={highlight === null} onPress={() => onHighlight(null)} />
          {HIGHLIGHT_COLORS.map((c) => (
            <Swatch key={c} color={c} selected={highlight === c} onPress={() => onHighlight(c)} />
          ))}
        </View>
      ) : null}

      <View style={styles.rule} />

      <View style={styles.tabs}>
        {tabs.map((t) => {
          const on = t.key === tab;
          return (
            <Pressable
              key={t.key}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => {
                if (on) return;
                feel.select();
                setTab(t.key);
              }}
              style={[styles.tab, on && styles.tabOn]}>
              <Txt variant="label" tone={on ? 'emerald' : 'muted'} style={styles.bold}>
                {t.label}
              </Txt>
            </Pressable>
          );
        })}
      </View>
      {tab === 'translation' ? (
        <View style={styles.pane}>
          <Txt variant="body" style={styles.reading}>
            {meaning ?? (text.state === 'failed' ? 'The translation could not be read.' : 'Loading…')}
          </Txt>
          {/* One translation (Saheeh International, from QUL): named, nothing to choose. */}
          <Txt variant="caption">{translationOf(translation).name}</Txt>
        </View>
      ) : tab === 'tafsir' ? (
        <View style={styles.pane}>
          <TafsirText passage={tafsir} />
          {onTafsir && tafsir?.value ? (
            <Pressable accessibilityRole="button" onPress={onTafsir} style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
              <Txt variant="label" tone="emerald" style={styles.bold}>
                Read in full
              </Txt>
            </Pressable>
          ) : null}
        </View>
      ) : (
        <View style={styles.pane}>
          <Txt variant="body" style={styles.reading}>
            {theme}
          </Txt>
          <Txt variant="caption">The theme this ayah is in.</Txt>
        </View>
      )}

      {similar?.length && onOpenAyah ? (
        <>
          <View style={styles.rule} />
          <View style={styles.similar}>
            <View>
              <Txt variant="label" accessibilityRole="header" style={styles.bold}>
                Similar verses
              </Txt>
              <Txt variant="caption">Worded alike: know them apart.</Txt>
            </View>
            <View style={styles.grid}>
              {similar.slice(0, 6).map((r) => {
                const at = ayahRef(r.start);
                return (
                  <Pressable
                    key={r.start}
                    accessibilityRole="button"
                    accessibilityLabel={`${at.surah.en}, ayah ${at.ayah}`}
                    accessibilityHint="Opens that ayah"
                    onPress={() => {
                      feel.select();
                      onOpenAyah(r.start);
                    }}
                    style={({ pressed }) => [styles.verse, pressed && styles.pressed]}>
                    <Txt variant="caption" tone="text" numberOfLines={1} style={styles.bold}>
                      {at.surah.en}
                    </Txt>
                    <Txt variant="caption" numberOfLines={1}>
                      {at.surah.n}:{at.ayah}
                    </Txt>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </>
      ) : null}

      <View style={styles.rule} />
      <View style={styles.quiet}>
        <Quiet symbol="doc.on.doc" label="Copy" onPress={() => void copy()} />
        <Quiet symbol="square.and.arrow.up" label="Share" onPress={share} />
      </View>
    </ScrollView>
  );
}

/** A neutral square with its icon, the label under it. */
function Action({ symbol, label, selected, dot, onPress }: { symbol: SFSymbol; label: string; selected?: boolean; dot?: ColorValue; onPress: () => void }) {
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
      <View style={[styles.square, selected && styles.squareOn]}>
        <SymbolView accessible={false} name={symbol} size={22} tintColor={color.text} />
        {dot ? <View style={[styles.mark, { backgroundColor: dot }]} /> : null}
      </View>
      <Txt variant="caption" tone="text" numberOfLines={1}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** Copy and Share: an icon and a word, no box. */
function Quiet({ symbol, label, onPress }: { symbol: SFSymbol; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={({ pressed }) => [styles.quietButton, pressed && styles.pressed]}>
      <SymbolView accessible={false} name={symbol} size={19} tintColor={color.muted} />
      <Txt variant="label" tone="muted">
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
  body: { gap: space.l, paddingBottom: space.s },
  status: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: space.s, paddingHorizontal: space.m, paddingVertical: 6, borderRadius: radius.full, backgroundColor: color.surface },
  dot: { width: 9, height: 9, borderRadius: 5 },
  cta: { gap: space.xs },
  link: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs, minHeight: 44 },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: color.hairline },
  actions: { flexDirection: 'row', justifyContent: 'space-around' },
  action: { alignItems: 'center', gap: space.xs, minWidth: 64 },
  square: { width: 56, height: 52, borderRadius: 16, backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center' },
  squareOn: { backgroundColor: color.pillOn },
  mark: { position: 'absolute', top: 8, right: 10, width: 8, height: 8, borderRadius: 4 },
  colors: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: space.s },
  swatch: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  none: { borderWidth: 1.5, borderColor: color.hairline },
  chosen: { borderWidth: 3, borderColor: color.text },
  tabs: { flexDirection: 'row', gap: space.xl, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.hairline, marginTop: -space.xs },
  tab: { paddingVertical: space.s, borderBottomWidth: 2, borderBottomColor: 'transparent', marginBottom: -StyleSheet.hairlineWidth },
  tabOn: { borderBottomColor: hue.emerald.base },
  pane: { gap: space.m },
  reading: { fontSize: 17, lineHeight: 26 },
  similar: { gap: space.m },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  verse: { flexBasis: '31%', flexGrow: 1, paddingHorizontal: space.m, paddingVertical: space.s, borderRadius: radius.tile, backgroundColor: color.surface, gap: 2 },
  quiet: { flexDirection: 'row', justifyContent: 'space-around' },
  quietButton: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 44, paddingHorizontal: space.l },
  bold: { fontFamily: 'HankenGrotesk_700Bold' },
  pressed: { opacity: 0.6 },
});
