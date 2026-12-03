import { SymbolView, type SFSymbol } from 'expo-symbols';
import { type ReactNode, useState } from 'react';
import { Pressable, ScrollView, type ScrollViewProps, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { PressScale } from '@/components/motion';
import { feel, Wash } from '@/ui/core';
import { color, control, hue, type HueName, icon, opacity, radius, space, stroke, useLines, usePalette } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/**
 * The choice controls first drawn for onboarding (reference #4, #5, #56, #57) and now used app-wide: borderless pale
 * pills and cells that take a white-to-mint wash and a tick when chosen, a pale segmented pill, and a scroll view that
 * fades out while there is more below. Every choice is a button with `selected` (never a radio or checkbox role).
 */
export const pale = { from: color.paleFrom, to: color.tileTo };
/** The chosen wash: near white at the top left, Hudhud's mint at the bottom right. */
export const chosen = { from: color.mintChosenFrom, to: color.mintChosen };
/** Labels of the tiles not chosen grey out once one is (reference #5). */
export const dimmed = color.dimmed;

/**
 * A vertical scroll view that fades out at the bottom while there is more
 * below, so a list cut off by the footer reads as one that scrolls.
 */
export function FadingScroll({ children, ...rest }: ScrollViewProps & { children: ReactNode }) {
  const { color } = usePalette();
  // Only whether more lies below is state: the sizes and the offset are kept aside, so scrolling redraws nothing
  // until the fade's answer changes.
  const [more, setMore] = useState(false);
  const [sizes] = useState(() => ({ box: 0, content: 0, offset: 0 }));
  const measure = (next: Partial<typeof sizes>) => {
    Object.assign(sizes, next);
    setMore(sizes.content - sizes.box - sizes.offset > 4);
  };
  return (
    <View style={styles.grow}>
      <ScrollView
        {...rest}
        scrollEventThrottle={32}
        onLayout={(event) => measure({ box: event.nativeEvent.layout.height })}
        onContentSizeChange={(_, height) => measure({ content: height })}
        onScroll={(event) => measure({ offset: event.nativeEvent.contentOffset.y })}>
        {children}
      </ScrollView>
      {more ? (
        <View pointerEvents="none" style={styles.fade}>
          <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 10 10">
            <Defs>
              <LinearGradient id="scroll-fade" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={color.canvas} stopOpacity={0} />
                <Stop offset="1" stopColor={color.canvas} stopOpacity={1} />
              </LinearGradient>
            </Defs>
            <Rect width={10} height={10} fill="url(#scroll-fade)" />
          </Svg>
        </View>
      ) : null}
    </View>
  );
}

/** A small round tick on a chosen tile or cell, so the choice never rests on colour alone. */
export function Tick({ size = 22, partial }: { size?: number; partial?: boolean }) {
  return (
    <View style={[styles.tick, { width: size, height: size, borderRadius: size / 2 }]}>
      <SymbolView accessible={false} name={partial ? 'circle.lefthalf.filled' : 'checkmark'} size={size * 0.55} weight="bold" tintColor={color.white} />
    </View>
  );
}

/**
 * A full-width pale pill with the answer at the left and a quieter word at the
 * right; chosen, a wash runs across it (reference #56, #57).
 */
export function PillRow({
  label,
  hint,
  selected,
  dim,
  onPress,
}: {
  label: string;
  hint?: string;
  selected: boolean;
  /** Another row is chosen: this one's words grey out. */
  dim?: boolean;
  onPress: () => void;
}) {
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={hint ? `${label}. ${hint}` : label}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={styles.pill}>
      <Wash from={selected ? color.pillChosen : pale.from} to={selected ? chosen.to : pale.from} angle="across" round={30} />
      <Txt variant="label" style={[styles.pillLabel, dim && { color: dimmed }]}>
        {label}
      </Txt>
      {hint ? (
        <Txt variant="caption" numberOfLines={1} style={[styles.pillHint, selected && { color: color.text }]}>
          {hint}
        </Txt>
      ) : null}
      {selected ? <Tick size={20} /> : null}
    </PressScale>
  );
}

/**
 * A small square tile for picking from many: a juz, a weekday, a page, minutes.
 * The pale tile of the grid at a smaller size; chosen, the wash and a tick;
 * partly chosen, a fill rising from the bottom and a half tick.
 */
export function Cell({
  size,
  height,
  label,
  sub,
  selected,
  share = 0,
  disabled,
  accessibilityLabel,
  many = true,
  onPress,
  onLongPress,
  accessibilityActions,
  onAccessibilityAction,
}: {
  size: number;
  /** Taller than wide, for a narrow cell that must still hold its label and tick apart. */
  height?: number;
  label: string;
  sub?: string;
  selected: boolean;
  /** Part chosen, 0 to 1. */
  share?: number;
  disabled?: boolean;
  accessibilityLabel: string;
  /** One of many may be chosen (the default), so a part-chosen cell says so; false for a pick of one. */
  many?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  accessibilityActions?: { name: string; label: string }[];
  onAccessibilityAction?: () => void;
}) {
  const part = !selected && share > 0;
  const narrow = size < 56;
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected, disabled }}
      accessibilityValue={many && part ? { text: 'partly chosen' } : undefined}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      disabled={disabled}
      onLongPress={onLongPress}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={[styles.cell, { width: size, height: height ?? size, borderRadius: Math.min(16, size * 0.28) }, narrow && styles.cellNarrow, disabled && styles.cellOff]}>
      <Wash from={selected ? chosen.from : pale.from} to={selected ? chosen.to : pale.to} angle={selected ? 'diagonal' : 'down'} round={Math.min(16, size * 0.28)} />
      {part ? <View style={[styles.cellFill, { height: `${Math.min(1, Math.max(0.14, share)) * 100}%` }]} /> : null}
      <Txt variant="label" numberOfLines={1} adjustsFontSizeToFit style={[styles.cellLabel, (selected || part) && { color: hue.emerald.text }]}>
        {label}
      </Txt>
      {sub ? (
        <Txt variant="caption" numberOfLines={1} style={styles.cellSub}>
          {sub}
        </Txt>
      ) : null}
      {selected || part ? (
        <View style={narrow ? styles.cellTickBelow : styles.cellTick}>
          <Tick size={16} partial={part} />
        </View>
      ) : null}
    </PressScale>
  );
}

export type SegmentOption<V extends string> = { value: V; label: string; icon?: SFSymbol; tone?: HueName };

/**
 * The one segmented control (UI_AUDIT §5): a pale pill split into equal answers; the chosen one is lifted on the raised
 * face with its wash (in its own colour if it has one) and a hairline edge. A tab list of tabs to VoiceOver, each with `selected`. Five short labels
 * ("0.75×" … "2×") fit a 375-pt phone: with five or more the segments' side padding narrows, never the type.
 */
export function SegmentedControl<V extends string>({
  options,
  value,
  onChange,
  size = 'regular',
  accessibilityLabel,
}: {
  options: SegmentOption<V>[];
  /** null: nothing chosen yet. */
  value: V | null;
  onChange: (value: V) => void;
  /** regular: 44 pt tall. large: 48 pt, for a control that heads a page. */
  size?: 'regular' | 'large';
  /** What the group is asking, read before each answer. */
  accessibilityLabel?: string;
}) {
  const lines = useLines();
  const height = size === 'large' ? control.field : control.minTouch;
  const tight = options.length >= 5;
  return (
    <View style={styles.segments} accessibilityRole="tablist" accessibilityLabel={accessibilityLabel}>
      {options.map((o) => {
        const on = value === o.value;
        const ramp = o.tone ? hue[o.tone] : null;
        const ink = on ? (ramp ? ramp.text : color.text) : color.muted;
        return (
          <View key={o.value} style={styles.grow}>
            <Pressable
              accessibilityRole="tab"
              accessibilityLabel={o.label}
              accessibilityState={{ selected: on }}
              onPress={() => {
                feel.select();
                onChange(o.value);
              }}
              style={({ pressed }) => [
                styles.segment,
                { minHeight: height, paddingHorizontal: tight ? space.xs : space.s },
                // The chosen one is lifted: the raised face, its wash and a hairline (owner, 2026-12-02: a thick coloured edge was too heavy).
                on && [styles.segmentOn, { borderColor: lines.hairline }],
                pressed && { opacity: opacity.pressedFace },
              ]}>
              {on ? <Wash from={color.raised} to={ramp ? ramp.wash : color.mintFill} angle="diagonal" round={height / 2} /> : null}
              {o.icon ? <SymbolView accessible={false} name={o.icon} size={icon.s} weight="semibold" tintColor={ink} /> : null}
              <Txt variant="label" center numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.segmentLabel, { color: ink }]}>
                {o.label}
              </Txt>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

/**
 * The one stepper (Q-039): − and + on round raised faces either side of the value, every press going (a held run of
 * taps is never dropped) and felt as a selection. To VoiceOver the whole row is one adjustable control: its name, its
 * value, swipe up or down to step. An end that cannot move (`onLess` / `onMore` null) is dimmed and refuses.
 */
export function Stepper({
  text,
  caption,
  label,
  value,
  onLess,
  onMore,
}: {
  /** The value as drawn ("45 min", "Mar 3", "Hour"). */
  text: string;
  /** A quieter line under it ("Exact ayah"). */
  caption?: string;
  /** What is being set, spoken before the value ("Minutes a day"). */
  label: string;
  /** The value as spoken, when it is not `text` (a clock time beside the word "Hour"). */
  value?: string;
  onLess: (() => void) | null;
  onMore: (() => void) | null;
}) {
  const step = (move: (() => void) | null) => {
    if (!move) return;
    feel.select();
    move();
  };
  return (
    <View
      style={styles.stepper}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: value ?? (caption ? `${text}, ${caption}` : text) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => step(event.nativeEvent.actionName === 'increment' ? onMore : onLess)}>
      <StepFace symbol="minus" onPress={onLess ? () => step(onLess) : null} />
      <View style={styles.stepValue}>
        <Txt variant="title" center>
          {text}
        </Txt>
        {caption ? (
          <Txt variant="caption" center>
            {caption}
          </Txt>
        ) : null}
      </View>
      <StepFace symbol="plus" onPress={onMore ? () => step(onMore) : null} />
    </View>
  );
}

function StepFace({ symbol, onPress }: { symbol: 'minus' | 'plus'; onPress: (() => void) | null }) {
  const lines = useLines();
  return (
    <Pressable
      accessible={false}
      disabled={!onPress}
      onPress={onPress ?? undefined}
      style={({ pressed }) => [styles.stepFace, { borderColor: lines.hairline }, { opacity: !onPress ? opacity.disabled : pressed ? opacity.pressedFace : 1 }]}>
      <SymbolView accessible={false} name={symbol} size={icon.m} weight="bold" tintColor={color.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 40 },
  tick: { backgroundColor: hue.emerald.solid, alignItems: 'center', justifyContent: 'center' },
  pill: {
    minHeight: 60,
    borderRadius: radius.full,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingHorizontal: space.xl,
  },
  pillLabel: { flex: 1, fontSize: 17, lineHeight: 22, fontFamily: face.bold },
  pillHint: { flexShrink: 1, textAlign: 'right' },
  cell: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center', borderCurve: 'continuous' },
  cellFill: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: color.mintCell },
  cellLabel: { fontSize: 18, lineHeight: 22, fontFamily: face.bold },
  cellSub: { fontSize: 12, lineHeight: 15 },
  cellTick: { position: 'absolute', top: 4, right: 4 },
  // Not offered (the goals juz grid: memorized, or already a goal): faded as a disabled Choice is.
  cellOff: { opacity: opacity.disabled },
  cellNarrow: { justifyContent: 'flex-start', paddingTop: space.m },
  cellTickBelow: { position: 'absolute', bottom: 8, alignSelf: 'center' },
  segments: { flexDirection: 'row', borderRadius: radius.full, padding: space.xs, gap: space.xs, backgroundColor: pale.from },
  segment: {
    flexDirection: 'row',
    gap: space.xs,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
    overflow: 'hidden',
    borderWidth: stroke.hair,
    borderColor: 'transparent',
  },
  segmentOn: { backgroundColor: color.raised },
  segmentLabel: { flexShrink: 1, fontFamily: face.bold },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  stepValue: { flex: 1 },
  stepFace: {
    width: control.minTouch,
    height: control.minTouch,
    borderRadius: radius.full,
    borderWidth: stroke.hair,
    backgroundColor: color.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
