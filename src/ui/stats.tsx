import { SymbolView } from 'expo-symbols';
import { type ReactNode } from 'react';
import { type DimensionValue, Pressable, StyleSheet, type StyleProp, useWindowDimensions, View, type ViewStyle } from 'react-native';

import { color, hue, type HueName, opacity, radius, space, stroke, useLines } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/**
 * The pieces of a progress page (You, Khatm, What you've memorized): a section's heading with its "View all ›" link,
 * a figure with its label, a thin bar, and the week as seven circles. Flat and quiet, borders from `useLines()`.
 * `Progress` (ui/data) stays the chunky bar of lessons and levels; `ProgressBar` is the thin one inside cards and rows.
 */

/** A card's or section's title, with a link at its right ("View progress ›"). */
export function SectionHeader({ title, link, onPress, detail }: { title: string; link?: string; onPress?: () => void; /** A quiet figure at the far end ("3 of 12"), when there is no link. */ detail?: string }) {
  return (
    <View style={styles.between}>
      <Txt variant="label" accessibilityRole="header" style={styles.heading}>
        {title}
      </Txt>
      {link && onPress ? (
        <Pressable accessibilityRole="button" accessibilityLabel={link} hitSlop={8} onPress={onPress} style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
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

/** A thin bar: the share filled in a hue (emerald by default) on a pale track. Give `width` for a short one in a row. */
export function ProgressBar({ value, tone = 'emerald', height = 5, width, min = 0 }: { value: number; tone?: HueName; height?: number; width?: DimensionValue; min?: number }) {
  const share = Math.min(1, Math.max(min, value));
  return (
    <View style={[styles.track, { height, borderRadius: height / 2 }, width !== undefined && { width }]}>
      <View style={{ height, borderRadius: height / 2, width: `${share * 100}%`, backgroundColor: hue[tone].base }} />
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
  const narrow = width < 400 || fontScale > 1.3;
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
export type WeekSlot = { accessibilityLabel?: string; onPress?: () => void; disabled?: boolean; style?: StyleProp<ViewStyle> };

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
  linkText: { fontSize: 13, fontFamily: face.semibold },
  pressed: { opacity: opacity.pressedFace },
  track: { flexDirection: 'row', backgroundColor: color.pillOn, overflow: 'hidden' },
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
});
