import { type SFSymbol, SymbolView } from 'expo-symbols';
import { type ReactNode, useEffect, useState } from 'react';
import { Animated, type ColorValue, type DimensionValue, Easing, Pressable, StyleSheet, type StyleProp, useWindowDimensions, View, type ViewStyle } from 'react-native';

import { useReducedMotion } from '@/components/motion';
import Svg, { Circle } from 'react-native-svg';

import { spokenPercent } from '@/lib/shown';
import { feel } from '@/ui/core';
import { color, hue, type HueName, motion, opacity, radius, space, stroke, useLines, usePalette } from '@/ui/tokens';
import { face, STACK_SCALE, Txt } from '@/ui/type';

/**
 * The pieces of a progress page (You, Khatm, What you've memorized): a section's heading with its "View all ›" link,
 * a figure with its label, a thin bar, and the week as seven circles. Flat and quiet, borders from `useLines()`.
 * `ProgressBar` is the one bar and `ProgressRing` the one ring, everywhere (Q-040).
 */

/** A card's or section's title, with a link at its right ("View progress ›"). */
export function SectionHeader({ title, link, onPress, detail, large }: { title: string; link?: string; onPress?: () => void; /** A quiet figure at the far end ("3 of 12"), when there is no link. */ detail?: string; /** A section of a long page (Today): the title size, over the section rather than inside a card. */ large?: boolean }) {
  return (
    <View style={styles.between}>
      <Txt variant={large ? 'title' : 'label'} accessibilityRole="header" style={large ? undefined : styles.heading}>
        {title}
      </Txt>
      {link && onPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={link}
          hitSlop={8}
          onPress={() => {
            feel.select();
            onPress();
          }}
          style={({ pressed }) => [styles.link, large && styles.linkLarge, pressed && styles.pressed]}>
          <Txt variant="caption" tone="emerald" style={styles.linkText}>
            {link}
          </Txt>
          <SymbolView accessible={false} name="chevron.right" size={12} weight="bold" tintColor={hue.emerald.text} />
        </Pressable>
      ) : detail ? (
        <Txt variant="caption">{detail}</Txt>
      ) : null}
    </View>
  );
}

/**
 * The one progress bar (Q-040): the share filled in a hue (emerald by default) on a pale track. Give `width` for a
 * short one in a row, `height` for the lesson bar over a flow. With `from` it fills from that share to `value` once as
 * it appears (progress just made: a goal after a recitation); with Reduce Motion it is drawn at `value`. With `segments`
 * the track splits into that many pieces, each filled in turn (setup's three steps).
 * Decorative unless `spoken`: then it is a progress bar to VoiceOver with its percent (`percent`, the figure written
 * beside it, when there is one: lib/shown `spokenPercent`).
 */
export function ProgressBar({
  value,
  tone = 'emerald',
  height = 5,
  width,
  min = 0,
  from,
  track,
  segments = 1,
  spoken,
  percent,
}: {
  value: number;
  tone?: HueName;
  height?: number;
  width?: DimensionValue;
  min?: number;
  from?: number;
  /** The track's colour on a tinted surface, where the pale track would not show. */
  track?: ColorValue;
  segments?: number;
  /** Read by VoiceOver as a progress bar (no words beside it say the figure). */
  spoken?: boolean;
  /** The percent written beside the bar, so VoiceOver hears the same figure. */
  percent?: number | null;
}) {
  const share = Math.min(1, Math.max(min, value));
  const reduced = useReducedMotion();
  const moves = from !== undefined && !reduced && segments === 1;
  const [fill] = useState(() => new Animated.Value(moves ? Math.min(1, Math.max(min, from)) : share));
  useEffect(() => {
    if (!moves) {
      fill.setValue(share);
      return;
    }
    const run = Animated.timing(fill, { toValue: share, duration: motion.fill, delay: motion.enter, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    run.start();
    return () => run.stop();
  }, [fill, moves, share]);
  const trackStyle = [styles.track, { height, borderRadius: height / 2 }, track !== undefined && { backgroundColor: track }];
  const a11y = spoken
    ? ({ accessible: true, accessibilityRole: 'progressbar', accessibilityValue: { min: 0, max: 100, now: spokenPercent(share, percent) } } as const)
    : ({ accessible: false } as const);
  if (segments > 1) {
    return (
      <View {...a11y} style={[styles.segmented, width !== undefined && { width }]}>
        {Array.from({ length: segments }, (_, i) => {
          const part = Math.max(0, Math.min(1, share * segments - i));
          return (
            <View key={i} style={[trackStyle, styles.segment]}>
              {part > 0 ? <View style={{ height, borderRadius: height / 2, width: `${part * 100}%`, backgroundColor: hue[tone].base }} /> : null}
            </View>
          );
        })}
      </View>
    );
  }
  return (
    <View {...a11y} style={[trackStyle, width !== undefined && { width }]}>
      <Animated.View style={{ height, borderRadius: height / 2, width: fill.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }), backgroundColor: hue[tone].base }} />
    </View>
  );
}

/**
 * How a whole divides (Weekly insights' retention and ratings): one thin bar of segments in their hues, each as
 * wide as its share, with a key under it naming each segment with its count, so colour is never the only word.
 * Decorative to VoiceOver: the caller says the sentence (`spoken`), as one stop.
 */
export function ShareBar({ segments, spoken }: { segments: readonly { key: string; tone: HueName; value: number; label: string; /** A mark beside the count, so the key never rests on colour alone. */ symbol?: SFSymbol }[]; spoken: string }) {
  const shown = segments.filter((s) => s.value > 0);
  if (!shown.length) return null;
  return (
    <View accessible accessibilityLabel={spoken} style={styles.share}>
      <View style={styles.shareBar}>
        {shown.map((s) => (
          <View key={s.key} style={{ flex: s.value, backgroundColor: hue[s.tone].base }} />
        ))}
      </View>
      <View style={styles.shareKey} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {shown.map((s) => (
          <View key={s.key} style={styles.shareItem}>
            {s.symbol ? <SymbolView accessible={false} name={s.symbol} size={14} tintColor={hue[s.tone].base} /> : <View style={[styles.shareDot, { backgroundColor: hue[s.tone].base }]} />}
            <Txt variant="caption">
              <Txt variant="caption" style={styles.strong}>
                {s.value}
              </Txt>{' '}
              {s.label}
            </Txt>
          </View>
        ))}
      </View>
    </View>
  );
}

/**
 * A figure in a row of them (Today's This week, Weekly insights' overview): the value large, its unit beside it
 * on the same line, its label under. No frame: the surface holding the row is the card. `spoken` is what
 * VoiceOver says, in words.
 */
export function Figure({ value, unit, label, tone, spoken, style }: { value: string; unit?: string; label: string; tone?: HueName; spoken: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.figure, style]} accessible accessibilityLabel={spoken}>
      <View style={styles.figureLine}>
        <Txt variant="title" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={tone ? { color: hue[tone].text } : undefined}>
          {value}
        </Txt>
        {unit ? <Txt variant="caption">{unit}</Txt> : null}
      </View>
      <Txt variant="caption">{label}</Txt>
    </View>
  );
}

const RingArc = Animated.createAnimatedComponent(Circle);

/**
 * The one ring (Q-040): how much of something is done (Today's summary, You's sections, a surah on the Quran tab),
 * the share drawn in a hue on a pale track, a check in it once it is whole (or `children` in its middle instead: a
 * figure). A change of share is drawn over a moment; under Reduce Motion it is drawn at once.
 * Decorative: the words beside it say the figure.
 */
export function ProgressRing({
  value,
  size = 40,
  width = 4,
  tone = 'emerald',
  track,
  children,
}: {
  value: number;
  size?: number;
  width?: number;
  tone?: HueName;
  /** The empty ring's colour, as a plain string: on a quiet fill the usual track is too pale to see. */
  track?: string;
  /** What sits inside the ring, in place of the check. */
  children?: ReactNode;
}) {
  const palette = usePalette();
  const reduced = useReducedMotion();
  const share = Math.min(1, Math.max(0, value));
  const [fill] = useState(() => new Animated.Value(share));
  useEffect(() => {
    if (reduced) {
      fill.setValue(share);
      return;
    }
    const run = Animated.timing(fill, { toValue: share, duration: motion.step, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    run.start();
    return () => run.stop();
  }, [fill, reduced, share]);
  const r = (size - width) / 2;
  const round = 2 * Math.PI * r;
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={track ?? palette.color.track} strokeWidth={width} fill="none" />
        <RingArc
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={palette.hue[tone].base}
          strokeWidth={width}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${round} ${round}`}
          strokeDashoffset={fill.interpolate({ inputRange: [0, 1], outputRange: [round, 0] })}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      {children ?? (share >= 1 ? <SymbolView accessible={false} name="checkmark" size={size * 0.38} weight="bold" tintColor={hue[tone].text} /> : null)}
    </View>
  );
}

/**
 * A figure with its label and an icon. row: the icon beside the figure and label, framed as a small card and
 * pressable (You's streak, Noor, sections). stack: the icon beside the figure, the label under, unframed (Khatm).
 */
export function StatTile({
  value,
  label,
  icon,
  onPress,
  layout = 'row',
  tone = 'emerald',
  sub,
  large,
  lipped,
  accessibilityLabel,
  children,
  style,
}: {
  value: number | string;
  label: string;
  icon?: ReactNode;
  onPress?: () => void;
  /** tinted: centred figure in a hue's wash with its edge (History, Weekly insights, Awards); `icon` sits above. */
  layout?: 'row' | 'stack' | 'tinted';
  /** tinted only: the wash and edge. */
  tone?: HueName;
  /** tinted only: a short unit after the figure (" days", "/5"), in the hue. */
  sub?: string;
  /** tinted only: a page's headline figures (34 pt, the card's corner). */
  large?: boolean;
  /** tinted only: a 2-pt edge with a thicker bottom, as a Lipped tile (else a hairline). */
  lipped?: boolean;
  /** What VoiceOver reads, when the figure and label are not enough ("Open streak"). */
  accessibilityLabel?: string;
  /** tinted only: drawn under the label (a level's bar). */
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const lines = useLines();
  // Three row tiles on a 375-pt phone, or at large text, stack the icon over the figure (UI audit: tiny labels on an SE).
  const { width, fontScale } = useWindowDimensions();
  const narrow = width < 400 || fontScale > STACK_SCALE;
  const words =
    layout === 'tinted' ? (
      <>
        {icon}
        <View style={styles.tintedRow}>
          <Txt variant="title" style={large ? styles.tintedLarge : styles.tintedValue} numberOfLines={1} adjustsFontSizeToFit>
            {value}
          </Txt>
          {sub ? (
            <Txt variant="label" style={{ color: hue[tone].text }}>
              {sub}
            </Txt>
          ) : null}
        </View>
        <Txt variant="micro" tone="muted">
          {label}
        </Txt>
        {children}
      </>
    ) : layout === 'row' ? (
      <>
        {icon}
        <View style={styles.shrink}>
          <Txt variant="title" style={styles.rowValue} numberOfLines={1} adjustsFontSizeToFit>
            {value}
          </Txt>
          {/* Two lines rather than shrinking: on a 375-pt phone three tiles leave a label about 80 pt. */}
          <Txt variant="small" numberOfLines={2}>
            {label}
          </Txt>
        </View>
      </>
    ) : (
      <>
        <View style={styles.stackTop}>
          {icon}
          <Txt variant="title" style={styles.stackValue}>
            {value}
          </Txt>
        </View>
        <Txt variant="caption">{label}</Txt>
      </>
    );
  const look =
    layout === 'tinted'
      ? [styles.tinted, large && styles.tintedBig, lipped && styles.lip, { borderColor: lines.hue[tone].bright, backgroundColor: hue[tone].wash }]
      : layout === 'row'
        ? [styles.tile, narrow && styles.tileStacked, { borderColor: lines.hairline }]
        : styles.stack;
  const said = accessibilityLabel ?? `${value}${sub ?? ''} ${label}`;
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={said} style={[look, style]}>
        {words}
      </View>
    );
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={said} onPress={onPress} style={({ pressed }) => [look, style, pressed && styles.pressed]}>
      {words}
    </Pressable>
  );
}

export type WeekDay = { day: string; recited: boolean; label?: string };

/**
 * The week as seven circles: a check on a day with work, a dot on one without. Names (a letter or a short name) above
 * or below; `size` 24 for a compact strip, 34 for a page's own. The strip is one element to VoiceOver: give `label`.
 */
/** One day's column in a strip drawn by its caller: what VoiceOver says, and what a tap does. */
export type WeekSlot = { accessibilityLabel?: string; accessibilityHint?: string; onPress?: () => void; disabled?: boolean; style?: StyleProp<ViewStyle> };

/**
 * A week as a row of days. By default each day is a dot, or a check once recited. A screen that draws its own days
 * (art for a lit day, a freeze, its own initials) passes `renderDay` for a column's content and `slotOf` for its label
 * and tap; `style` and `dayStyle` keep that screen's spacing.
 */
export function WeekStrip<T = WeekDay>({
  days,
  size = 24,
  names = 'above',
  label,
  tone = 'emerald',
  renderDay,
  slotOf,
  keyOf,
  style,
  dayStyle,
}: {
  days: T[];
  size?: number;
  names?: 'above' | 'below' | 'none';
  label?: string;
  tone?: HueName;
  renderDay?: (day: T, index: number) => ReactNode;
  slotOf?: (day: T, index: number) => WeekSlot;
  keyOf?: (day: T, index: number) => string | number;
  style?: StyleProp<ViewStyle>;
  dayStyle?: StyleProp<ViewStyle>;
}) {
  const big = size >= 30;
  return (
    <View style={[styles.days, style]} accessible={!!label} accessibilityLabel={label}>
      {days.map((item, i) => {
        const key = keyOf ? keyOf(item, i) : renderDay ? i : (item as WeekDay).day;
        if (renderDay) {
          const slot = slotOf?.(item, i) ?? {};
          const content = renderDay(item, i);
          if (slot.onPress) {
            return (
              <Pressable
                key={key}
                disabled={slot.disabled}
                accessibilityRole="button"
                accessibilityLabel={slot.accessibilityLabel}
                accessibilityHint={slot.accessibilityHint}
                onPress={slot.onPress}
                style={({ pressed }) => [styles.dayCol, dayStyle, slot.style, pressed && styles.pressed]}>
                {content}
              </Pressable>
            );
          }
          return (
            <View key={key} style={[styles.dayCol, dayStyle, slot.style]} accessible={!!slot.accessibilityLabel} accessibilityLabel={slot.accessibilityLabel}>
              {content}
            </View>
          );
        }
        const d = item as WeekDay;
        const name =
          names !== 'none' && d.label ? (
            <Txt variant="small" style={styles.dayName}>
              {d.label}
            </Txt>
          ) : null;
        return (
          <View key={key} style={[styles.dayCol, { gap: big ? space.xs : 6 }, dayStyle]}>
            {names === 'above' ? name : null}
            <View style={[styles.day, { width: size, height: size, borderRadius: size / 2 }, d.recited && { backgroundColor: hue[tone].solid }]}>
              {d.recited ? (
                <SymbolView accessible={false} name="checkmark" size={big ? 15 : 13} weight="bold" tintColor={color.white} />
              ) : (
                <View style={[styles.dot, big && styles.dotBig]} />
              )}
            </View>
            {names === 'below' ? name : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  between: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: space.s },
  heading: { fontFamily: face.bold, fontSize: 16 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 3, minHeight: 28 },
  // The 28-pt link with its 8-pt slop is a 44-pt target: no taller row, so a heading with a link sits as one without.
  linkLarge: {},
  linkText: { fontSize: 13, fontFamily: face.semibold },
  pressed: { opacity: opacity.pressedFace },
  track: { flexDirection: 'row', backgroundColor: color.pillOn, overflow: 'hidden' },
  segmented: { flex: 1, flexDirection: 'row', gap: space.xs, alignItems: 'center' },
  segment: { flex: 1 },
  shrink: { flexShrink: 1 },
  tile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: space.s + 2,
    paddingVertical: space.s + 2,
    borderRadius: radius.round,
    borderWidth: StyleSheet.hairlineWidth,
    backgroundColor: color.raised,
  },
  /** A narrow phone: the icon above the figure, so the label has the tile's width. */
  tileStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: space.xs },
  rowValue: { fontSize: 19, lineHeight: 22 },
  tinted: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 92, paddingHorizontal: space.s, borderRadius: radius.tile, borderWidth: stroke.hair },
  tintedBig: { paddingVertical: space.l, paddingHorizontal: space.m, borderRadius: radius.card },
  lip: { borderWidth: stroke.strong, borderBottomWidth: 4 },
  tintedRow: { flexDirection: 'row', alignItems: 'baseline', gap: 2 },
  tintedValue: { fontSize: 30, lineHeight: 36 },
  tintedLarge: { fontSize: 34, lineHeight: 40 },
  stack: { flex: 1, alignItems: 'center', gap: space.xxs },
  stackTop: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  stackValue: { fontSize: 20 },
  days: { flex: 1, flexDirection: 'row', justifyContent: 'space-between' },
  dayCol: { alignItems: 'center' },
  dayName: { fontFamily: face.semibold },
  day: { alignItems: 'center', justifyContent: 'center', backgroundColor: color.pillOn },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: color.muted },
  dotBig: { width: 6, height: 6, borderRadius: 3 },
  share: { gap: space.s },
  shareBar: { height: 8, borderRadius: radius.full, overflow: 'hidden', flexDirection: 'row', gap: space.xxs },
  shareKey: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.m, rowGap: space.xs },
  shareItem: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  shareDot: { width: 8, height: 8, borderRadius: radius.full },
  strong: { fontFamily: face.semibold, color: color.text },
  figure: { flex: 1, gap: space.xxs },
  figureLine: { flexDirection: 'row', alignItems: 'baseline', gap: space.xxs, flexWrap: 'wrap' },
});
