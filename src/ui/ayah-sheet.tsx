/**
 * What holding an ayah opens (app/mushaf.tsx, app/recite.tsx), quiet and in order of weight (owner's design,
 * 2026-12-01): the surah and ayah; where it stands in the reciter's hifz, with one filled action for that state
 * and at most a quiet link beside it; four neutral actions (Play, Repeat, Save, Highlight, its colours shown only
 * once Highlight is tapped); the meaning in tabs (Translation, Tafsir inline from the bundled Ibn Kathir, Context:
 * the theme it is in); similar verses; then Copy and Share. Colour is kept for meaning: emerald for the action and
 * the chosen tab, the hifz state's own dot, the highlight colours.
 *
 * It moves as one (owner, 2026-12-01): the tab's underline slides to the tab chosen and its pane fades in as the
 * sheet eases to its new height; buttons give under the finger and spring back; the highlight colours unfold. The
 * Tafsir tab is a preview, its opening paragraphs, with Read more for the whole on its own page. With Reduce Motion
 * everything changes at once.
 */
import * as Clipboard from 'expo-clipboard';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { announce } from './states';
import {
  Animated,
  type ColorValue,
  Easing,
  LayoutAnimation,
  Pressable,
  type PressableProps,
  ScrollView,
  Share,
  type StyleProp,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';

import { useReducedMotion } from '@/components/motion';
import { type AyahRange, ayahRef } from '@/data/quran';
import { HIGHLIGHT_COLORS, type HighlightColor } from '@/lib/marks';
import { type AyahHifz } from '@/lib/mushaf-hifz';
import { shareText } from '@/lib/quran-text';
import { translationOf } from '@/lib/translations';
import { useTranslation } from '@/lib/translation-files';
import { Button, feel } from '@/ui/core';
import { Sheet } from '@/ui/sheet';
import { TafsirText, tafsirIsLong, useTafsir } from '@/ui/tafsir-text';
import { color, control, hue, opacity, radius, space, stroke, useLines } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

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
  /** Not started: put its surah first in the learning order, or mark its section memorized. */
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

/** How long Copy says Copied before the sheet closes. */
const COPIED_MS = 700;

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
  const reduced = useReducedMotion();
  const [tab, setTab] = useState<Tab>('translation');
  const [colours, setColours] = useState(false);
  const [whole, setWhole] = useState(false);
  const tafsir = useTafsir(tab === 'tafsir' ? ayah : null);
  /** The next change of height eases instead of jumping (none with Reduce Motion). */
  const flow = () => {
    if (!reduced) LayoutAnimation.configureNext(LayoutAnimation.create(220, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
  };
  // Copy says so on the button a moment before the sheet closes (UI_AUDIT §2 P2: not only a haptic).
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(onClose, COPIED_MS);
    return () => clearTimeout(t);
  }, [copied, onClose]);
  const copy = async () => {
    if (copied) return;
    await Clipboard.setStringAsync(shareText(ayah, meaning));
    feel.done();
    announce('Copied');
    setCopied(true);
  };
  const share = () => void Share.share({ message: shareText(ayah, meaning) });

  // One filled action for where the ayah stands, and at most a quiet link under it.
  const primary =
    hifz?.task && onStartTask
      ? { label: 'Start today’s task', symbol: 'play.fill' as SFSymbol, onPress: onStartTask }
      : hifz && !hifz.task && hifz.notStarted && onMemorizeNext
        ? { label: 'Memorize next', symbol: 'sparkles' as SFSymbol, onPress: onMemorizeNext }
        : hifz && !hifz.task && !hifz.notStarted && onLogReview
          ? { label: 'Log a session', symbol: 'checkmark' as SFSymbol, onPress: onLogReview }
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
    <ScrollView scrollsToTop={false} style={{ maxHeight: height * 0.68 }} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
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
            <Springy
              key={l.label}
              accessibilityRole="button"
              accessibilityLabel={l.label}
              onPress={() => {
                feel.select();
                l.onPress();
              }}
              style={styles.link}>
              <SymbolView accessible={false} name={l.symbol} size={15} weight="semibold" tintColor={hue.emerald.text} />
              <Txt variant="label" tone="emerald" style={styles.bold}>
                {l.label}
              </Txt>
            </Springy>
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
          onPress={() => {
            flow();
            setColours((c) => !c);
          }}
        />
      </View>
      {/* The colours only once Highlight is tapped, unfolding. */}
      {colours ? (
        <FadeIn style={styles.colors} accessibilityLabel="Highlight colours">
          <Swatch color={null} selected={highlight === null} onPress={() => onHighlight(null)} />
          {HIGHLIGHT_COLORS.map((c) => (
            <Swatch key={c} color={c} selected={highlight === c} onPress={() => onHighlight(c)} />
          ))}
        </FadeIn>
      ) : null}

      <View style={styles.rule} />

      <Tabs
        tabs={tabs}
        chosen={tab}
        onChoose={(t) => {
          feel.select();
          flow();
          setTab(t);
        }}
      />
      {tab === 'translation' ? (
        <FadeIn key="translation" style={styles.pane}>
          <Txt variant="body" style={styles.reading}>
            {meaning ?? (text.state === 'failed' ? 'The translation could not be read.' : 'Loading…')}
          </Txt>
          {/* One translation (Saheeh International, from QUL): named, nothing to choose. */}
          <Txt variant="caption">{translationOf(translation).name}</Txt>
        </FadeIn>
      ) : tab === 'tafsir' ? (
        <FadeIn key={tafsir ? 'tafsir' : 'loading'} style={styles.pane}>
          {/* A preview: the whole is on its own page (or, with none, unfolds here). */}
          <TafsirText passage={tafsir} preview={!whole} />
          {tafsir?.value && !whole && tafsirIsLong(tafsir.value) ? (
            <Springy
              accessibilityRole="button"
              accessibilityHint={onTafsir ? 'Opens the whole tafsir' : 'Shows the whole tafsir'}
              onPress={() => {
                feel.select();
                if (onTafsir) onTafsir();
                else {
                  flow();
                  setWhole(true);
                }
              }}
              style={styles.more}>
              <Txt variant="label" tone="emerald" style={styles.bold}>
                Read more
              </Txt>
              <SymbolView accessible={false} name={onTafsir ? 'chevron.right' : 'chevron.down'} size={12} weight="semibold" tintColor={hue.emerald.text} />
            </Springy>
          ) : null}
        </FadeIn>
      ) : (
        <FadeIn key="context" style={styles.pane}>
          <Txt variant="body" style={styles.reading}>
            {theme}
          </Txt>
          <Txt variant="caption">The theme this ayah is in.</Txt>
        </FadeIn>
      )}

      {similar?.length && onOpenAyah ? (
        <>
          <View style={styles.rule} />
          <View style={styles.similar}>
            <Txt variant="label" accessibilityRole="header" style={styles.bold}>
              Similar ayahs
            </Txt>
            <View style={styles.grid}>
              {similar.slice(0, 6).map((r) => {
                const at = ayahRef(r.start);
                return (
                  <Springy
                    key={r.start}
                    accessibilityRole="button"
                    accessibilityLabel={`${at.surah.en}, ayah ${at.ayah}`}
                    accessibilityHint="Opens that ayah"
                    onPress={() => {
                      feel.select();
                      onOpenAyah(r.start);
                    }}
                    outer={styles.verseSlot}
                    style={styles.verse}>
                    <Txt variant="caption" tone="text" numberOfLines={1} style={styles.bold}>
                      {at.surah.en}
                    </Txt>
                    <Txt variant="caption" numberOfLines={1}>
                      {at.surah.n}:{at.ayah}
                    </Txt>
                  </Springy>
                );
              })}
            </View>
          </View>
        </>
      ) : null}

      <View style={styles.rule} />
      <View style={styles.quiet}>
        <Quiet symbol={copied ? 'checkmark' : 'doc.on.doc'} label={copied ? 'Copied' : 'Copy'} onPress={() => void copy()} />
        <Quiet symbol="square.and.arrow.up" label="Share" onPress={share} />
      </View>
    </ScrollView>
  );
}

/** A neutral square with its icon, the label under it. */
function Action({ symbol, label, selected, dot, onPress }: { symbol: SFSymbol; label: string; selected?: boolean; dot?: ColorValue; onPress: () => void }) {
  return (
    <Springy
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={styles.action}>
      <View style={[styles.square, selected && styles.squareOn]}>
        <SymbolView accessible={false} name={symbol} size={22} tintColor={color.text} />
        {dot ? <View style={[styles.mark, { backgroundColor: dot }]} /> : null}
      </View>
      <Txt variant="caption" tone="text" numberOfLines={1}>
        {label}
      </Txt>
    </Springy>
  );
}

/** Copy and Share: an icon and a word, no box. */
function Quiet({ symbol, label, onPress }: { symbol: SFSymbol; label: string; onPress: () => void }) {
  return (
    <Springy
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={styles.quietButton}>
      <SymbolView accessible={false} name={symbol} size={19} tintColor={color.muted} />
      <Txt variant="label" tone="muted">
        {label}
      </Txt>
    </Springy>
  );
}

/** A highlight colour's circle and the room each side of it the finger may also take. */
const SWATCH = 40;
const SWATCH_SLOP = (control.minTouch + space.xs - SWATCH) / 2;

/** A highlight colour; the chosen one swells a little as it is chosen. */
function Swatch({ color: c, selected, onPress }: { color: HighlightColor | null; selected: boolean; onPress: () => void }) {
  const reduced = useReducedMotion();
  const lines = useLines();
  const [grow] = useState(() => new Animated.Value(selected ? 1 : 0));
  useEffect(() => {
    if (reduced) grow.setValue(selected ? 1 : 0);
    else Animated.spring(grow, { toValue: selected ? 1 : 0, friction: 5, tension: 260, useNativeDriver: true }).start();
  }, [selected, reduced, grow]);
  return (
    <Springy
      accessibilityRole="button"
      accessibilityLabel={c ? `Highlight ${c}` : 'No highlight'}
      accessibilityState={{ selected }}
      // 40-pt circles, 48 pt to the finger.
      hitSlop={SWATCH_SLOP}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={[styles.swatch, c ? { backgroundColor: hue[c].base } : [styles.none, { borderColor: lines.hairline }], selected && [styles.chosen, { borderColor: lines.text }], { transform: [{ scale: grow.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }) }] }]}>
      {c ? null : <SymbolView accessible={false} name="nosign" size={20} tintColor={color.muted} />}
    </Springy>
  );
}

/**
 * A button that gives under the finger and springs back (the native driver; still with Reduce Motion). `style` is
 * the button's own face; `outer` sizes it within its row.
 */
function Springy({ style, outer, children, ...rest }: Omit<PressableProps, 'style' | 'children'> & { style?: StyleProp<ViewStyle> | Animated.WithAnimatedValue<StyleProp<ViewStyle>>; outer?: StyleProp<ViewStyle>; children: ReactNode }) {
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  const to = (toValue: number) => {
    if (!reduced) Animated.spring(scale, { toValue, friction: 6, tension: 340, useNativeDriver: true }).start();
  };
  return (
    <Pressable {...rest} style={outer} onPressIn={() => to(0.92)} onPressOut={() => to(1)}>
      {({ pressed }) => <Animated.View style={[{ transform: [{ scale }] }, reduced && pressed && styles.pressed, style]}>{children}</Animated.View>}
    </Pressable>
  );
}

/** Content that fades and rises a little into place as it appears (at once with Reduce Motion). */
function FadeIn({ style, children, accessibilityLabel }: { style?: StyleProp<ViewStyle>; children: ReactNode; accessibilityLabel?: string }) {
  const reduced = useReducedMotion();
  const [shown] = useState(() => new Animated.Value(reduced ? 1 : 0));
  useEffect(() => {
    if (!reduced) Animated.timing(shown, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [reduced, shown]);
  return (
    <Animated.View accessibilityLabel={accessibilityLabel} style={[style, { opacity: shown, transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

/** The tabs, the chosen one's underline sliding to it. */
function Tabs({ tabs, chosen, onChoose }: { tabs: { key: Tab; label: string }[]; chosen: Tab; onChoose: (tab: Tab) => void }) {
  const reduced = useReducedMotion();
  const [places, setPlaces] = useState<Partial<Record<Tab, { x: number; width: number }>>>({});
  const [x] = useState(() => new Animated.Value(0));
  const [width] = useState(() => new Animated.Value(0));
  const placed = useRef(false);
  const lines = useLines();
  const at = places[chosen];
  useEffect(() => {
    if (!at) return;
    // Drawn where it belongs the first time; slid there after.
    if (!placed.current || reduced) {
      x.setValue(at.x + at.width / 2);
      width.setValue(at.width);
      placed.current = true;
      return;
    }
    Animated.parallel([
      Animated.spring(x, { toValue: at.x + at.width / 2, friction: 9, tension: 120, useNativeDriver: true }),
      Animated.spring(width, { toValue: at.width, friction: 9, tension: 120, useNativeDriver: true }),
    ]).start();
  }, [at, reduced, x, width]);
  return (
    <View style={[styles.tabs, { borderBottomColor: lines.hairline }]} accessibilityRole="tablist">
      {tabs.map((t) => {
        const on = t.key === chosen;
        return (
          <Pressable
            key={t.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onLayout={(e) => {
              const { x: left, width: w } = e.nativeEvent.layout;
              setPlaces((p) => (p[t.key]?.x === left && p[t.key]?.width === w ? p : { ...p, [t.key]: { x: left, width: w } }));
            }}
            onPress={() => {
              if (!on) onChoose(t.key);
            }}
            style={styles.tab}>
            <Txt variant="label" tone={on ? 'emerald' : 'muted'} style={styles.bold}>
              {t.label}
            </Txt>
          </Pressable>
        );
      })}
      {/* One unit wide, moved to the tab's middle and stretched to its width. */}
      {at ? <Animated.View pointerEvents="none" style={[styles.underline, { transform: [{ translateX: x }, { translateX: -0.5 }, { scaleX: width }] }]} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: space.l, paddingBottom: space.s },
  status: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: space.s, paddingHorizontal: space.m, paddingVertical: 6, borderRadius: radius.full, backgroundColor: color.surface },
  dot: { width: 9, height: 9, borderRadius: radius.full },
  cta: { gap: space.xs },
  link: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs, minHeight: control.minTouch },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: color.hairline },
  actions: { flexDirection: 'row', justifyContent: 'space-around' },
  action: { alignItems: 'center', gap: space.xs, minWidth: 64 },
  square: { width: 56, height: 52, borderRadius: radius.soft, backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center' },
  squareOn: { backgroundColor: color.pillOn },
  mark: { position: 'absolute', top: 8, right: 10, width: 8, height: 8, borderRadius: radius.full },
  colors: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: space.s },
  swatch: { width: SWATCH, height: SWATCH, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  none: { borderWidth: stroke.chosen },
  chosen: { borderWidth: 3 },
  tabs: { flexDirection: 'row', gap: space.xl, borderBottomWidth: StyleSheet.hairlineWidth, marginTop: -space.xs },
  // At least 44 pt tall to the finger, the label centred in it.
  tab: { minHeight: control.minTouch, justifyContent: 'center' },
  underline: { position: 'absolute', left: 0, bottom: -StyleSheet.hairlineWidth, width: 1, height: 2, backgroundColor: hue.emerald.base },
  more: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: space.xs, minHeight: control.minTouch },
  pane: { gap: space.m },
  reading: { lineHeight: 26 },
  similar: { gap: space.m },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  verseSlot: { flexBasis: '31%', flexGrow: 1 },
  verse: { paddingHorizontal: space.m, paddingVertical: space.s, borderRadius: radius.tile, backgroundColor: color.surface, gap: space.xxs },
  quiet: { flexDirection: 'row', justifyContent: 'space-around' },
  quietButton: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: control.minTouch, paddingHorizontal: space.l },
  bold: { fontFamily: face.bold },
  pressed: { opacity: opacity.pressedFace },
});
