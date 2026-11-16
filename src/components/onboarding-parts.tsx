import { SymbolView } from 'expo-symbols';
import { type ReactNode, useEffect, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, type ScrollViewProps, StyleSheet, useAnimatedValue, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { PressScale, Rise, useReducedMotion } from '@/components/motion';
import { Bird } from '@/ui/bird';
import { Card, feel, IconButton, Wash } from '@/ui/core';
import { Progress } from '@/ui/data';
import type { HudhudMood } from '@/ui/hudhud';
import { OnboardingArt } from '@/ui/onboarding-art';
import { color, hue, type HueName, radius, space, usePalette } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/**
 * The reference's onboarding vocabulary, measured from its screens (#4, #5, #56, #57):
 * borderless pale tiles that take a white-to-tint diagonal when chosen, and
 * the same treatment as a horizontal wash on full-width pill rows.
 */
export const pale = { from: color.paleFrom, to: color.tileTo };
/** The chosen wash: near white at the top left, Hudhud's mint at the bottom right. */
export const chosen = { from: color.mintChosenFrom, to: color.mintChosen };
/** Labels of the tiles not chosen grey out once one is (reference #5). */
const dimmed = color.dimmed;

/** The bar across the top of every screen: a way back, and on a question, how far along you are. */
export function TopBar({ onBack, progress }: { onBack?: () => void; progress?: number }) {
  return (
    <View style={styles.top}>
      {onBack ? <IconButton symbol="chevron.left" label="Back" onPress={onBack} /> : <View style={styles.corner} />}
      {progress !== undefined ? <Progress value={progress} segments={3} /> : <View style={styles.grow} />}
      <View style={styles.corner} />
    </View>
  );
}

/**
 * A vertical scroll view that fades out at the bottom while there is more
 * below, so a list cut off by the footer reads as one that scrolls.
 */
export function FadingScroll({ children, ...rest }: ScrollViewProps & { children: ReactNode }) {
  const { color } = usePalette();
  const [box, setBox] = useState(0);
  const [content, setContent] = useState(0);
  const [offset, setOffset] = useState(0);
  const more = content - box - offset > 4;
  return (
    <View style={styles.grow}>
      <ScrollView
        {...rest}
        scrollEventThrottle={32}
        onLayout={(event) => setBox(event.nativeEvent.layout.height)}
        onContentSizeChange={(_, height) => setContent(height)}
        onScroll={(event) => setOffset(event.nativeEvent.contentOffset.y)}>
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

/** The helper beside the question, as in the reference (#4): Hudhud large at the left, the question in bold beside him. */
export function Question({ question, hint, mood = 'thinking', bird }: { question: string; hint?: string; mood?: HudhudMood; bird: number }) {
  return (
    <Rise style={styles.question}>
      <Bird mood={mood} size={bird} style={styles.questionBird} />
      <View style={styles.grow}>
        <Txt variant="voice" accessibilityRole="header" lineBreakStrategyIOS="push-out" style={styles.questionText}>
          {question}
        </Txt>
        {hint ? (
          <Txt variant="caption" style={styles.questionHint}>
            {hint}
          </Txt>
        ) : null}
      </View>
    </Rise>
  );
}

/** A small round tick on a chosen tile or cell, so the choice never rests on colour alone. */
function Tick({ size = 22, partial }: { size?: number; partial?: boolean }) {
  return (
    <View style={[styles.tick, { width: size, height: size, borderRadius: size / 2 }]}>
      <SymbolView accessible={false} name={partial ? 'circle.lefthalf.filled' : 'checkmark'} size={size * 0.55} weight="bold" tintColor={color.white} />
    </View>
  );
}

export type Answer<V> = { value: V; label: string; hint?: string; art: Parameters<typeof OnboardingArt>[0]['name'] };

/**
 * The reference's answer grid: two columns of tall pale tiles, each an
 * illustration over a bold label. The chosen tile takes the diagonal wash and
 * a tick; once one is chosen the others' labels grey. An odd last tile sits
 * centred at the same size, so every illustration box lines up.
 */
export function AnswerGrid<V extends string | number>({
  answers,
  isOn,
  onPick,
  multiple = false,
  width,
  height,
}: {
  answers: Answer<V>[];
  isOn: (value: V) => boolean;
  onPick: (value: V) => void;
  multiple?: boolean;
  /** The width the grid has, and the height each tile may take. */
  width: number;
  height: number;
}) {
  const gap = space.m;
  const tile = Math.floor((width - gap) / 2);
  const art = Math.min(tile * 0.58, height * 0.5);
  const anyOn = answers.some((a) => isOn(a.value));
  return (
    <View style={[styles.grid, { gap }]} accessibilityRole={multiple ? undefined : 'radiogroup'}>
      {answers.map((a, index) => {
        const on = isOn(a.value);
        return (
          <Rise key={a.value} delay={60 + index * 50}>
            <PressScale
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={a.hint ? `${a.label}. ${a.hint}` : a.label}
              onPress={() => {
                feel.select();
                onPick(a.value);
              }}
              style={[styles.tile, { width: tile, height }]}>
              <Wash from={on ? chosen.from : pale.from} to={on ? chosen.to : pale.to} angle={on ? 'diagonal' : 'down'} round={14} />
              <OnboardingArt name={a.art} size={art} />
              <Txt variant="label" center style={[styles.tileLabel, anyOn && !on && !multiple && { color: dimmed }]}>
                {a.label}
              </Txt>
              {a.hint ? (
                <Txt variant="caption" center numberOfLines={3} style={[styles.tileHint, on && { color: color.text }]}>
                  {a.hint}
                </Txt>
              ) : null}
              {on ? (
                <View style={styles.tileTick}>
                  <Tick />
                </View>
              ) : null}
            </PressScale>
          </Rise>
        );
      })}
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
  role = 'radio',
  onPress,
}: {
  label: string;
  hint?: string;
  selected: boolean;
  /** Another row is chosen: this one's words grey out. */
  dim?: boolean;
  role?: 'radio' | 'checkbox';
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
  role = 'checkbox',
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
  role?: 'checkbox' | 'radio';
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
      accessibilityValue={role === 'checkbox' && part ? { text: 'partly chosen' } : undefined}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      disabled={disabled}
      onLongPress={onLongPress}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={[styles.cell, { width: size, height: height ?? size, borderRadius: Math.min(16, size * 0.28) }, narrow && styles.cellNarrow]}>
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

/** A pale pill split into answers; the chosen one takes the wash, in its own colour if it has one. */
export function Segmented<V extends string>({
  options,
  value,
  onPick,
  label,
}: {
  options: { value: V; label: string; tone?: HueName }[];
  value: V | null;
  onPick: (value: V) => void;
  /** What the group is asking, read before each answer. */
  label: string;
}) {
  return (
    <View style={styles.segments} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const on = value === o.value;
        const ramp = o.tone ? hue[o.tone] : null;
        return (
          <View key={o.value} style={styles.grow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={o.label}
              accessibilityState={{ selected: on }}
              onPress={() => {
                feel.select();
                onPick(o.value);
              }}
              style={({ pressed }) => [styles.segment, on && styles.segmentOn, on && ramp && { borderColor: ramp.base }, pressed && { opacity: 0.7 }]}>
              {on ? <Wash from={color.raised} to={ramp ? ramp.wash : color.mintFill} angle="diagonal" round={22} /> : null}
              <Txt variant="label" center style={[styles.segmentLabel, on && { color: ramp ? ramp.text : color.text }]}>
                {o.label}
              </Txt>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

/** What is reviewed holds; what is left alone fades. Two lines draw themselves to show it. */
export function TrackChart() {
  const { color, hue } = usePalette();
  const draw = useAnimatedValue(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) {
      draw.setValue(1);
      return;
    }
    Animated.timing(draw, { toValue: 1, duration: 1600, delay: 500, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }).start();
  }, [draw, reduced]);
  const offset = draw.interpolate({ inputRange: [0, 1], outputRange: [360, 0] });
  return (
    <Card style={styles.chart} accessible accessibilityLabel="A chart: with review, what you memorized stays high. Left alone, it falls away over time.">
      <View style={styles.legend}>
        <View style={styles.key}>
          <View style={[styles.dot, { backgroundColor: hue.coral.base }]} />
          <Txt variant="caption" tone="coral">
            Left alone
          </Txt>
        </View>
        <View style={styles.key}>
          <View style={[styles.dot, { backgroundColor: hue.emerald.base }]} />
          <Txt variant="caption" tone="emerald">
            With review
          </Txt>
        </View>
      </View>
      <Svg width="100%" height={150} viewBox="0 0 300 150" preserveAspectRatio="none">
        <Path d="M10 130H290" stroke={color.hairline} strokeWidth={1} />
        <AnimatedPath
          d="M10 40C80 44 120 92 180 108C220 118 260 122 290 124"
          fill="none"
          stroke={hue.coral.base}
          strokeWidth={3}
          strokeDasharray="6 7"
          strokeLinecap="round"
          opacity={draw}
        />
        <AnimatedPath
          d="M10 40C70 36 110 30 160 28C210 26 250 24 290 22"
          fill="none"
          stroke={hue.emerald.base}
          strokeWidth={4}
          strokeLinecap="round"
          strokeDasharray="360 360"
          strokeDashoffset={offset}
        />
        <Circle cx={10} cy={40} r={5} fill={color.canvas} stroke={hue.emerald.base} strokeWidth={3} />
      </Svg>
      <View style={styles.legend}>
        <Txt variant="caption">What you memorized</Txt>
        <Txt variant="caption">Time</Txt>
      </View>
    </Card>
  );
}

/** The daily ring drawing itself closed, over and over; still under Reduce Motion. */
export function Ring({ size, children }: { size: number; children?: ReactNode }) {
  const { color, hue } = usePalette();
  const draw = useAnimatedValue(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) {
      draw.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(draw, { toValue: 1, duration: 2600, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }),
        Animated.delay(900),
        Animated.timing(draw, { toValue: 0, duration: 700, easing: Easing.in(Easing.cubic), useNativeDriver: false }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [draw, reduced]);
  const stroke = 22;
  const r = (size - stroke) / 2;
  const around = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} accessible={false} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="onboarding-ring" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={hue.emerald.bright} />
            <Stop offset="0.55" stopColor={hue.emerald.base} />
            <Stop offset="1" stopColor={hue.gold.base} />
          </LinearGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color.paleFrom} strokeWidth={stroke} />
        <AnimatedCircle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="url(#onboarding-ring)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${around} ${around}`}
          strokeDashoffset={draw.interpolate({ inputRange: [0, 1], outputRange: [around, 0] })}
          rotation={-90}
          origin={`${size / 2}, ${size / 2}`}
        />
      </Svg>
      {children}
    </View>
  );
}

const STAGES = ['Reading what you know', 'Sizing your daily review', 'Fitting new lines to your minutes', 'Projecting your finish'];

/**
 * The plan being put together (reference #24): the plan illustration with
 * Hudhud beside it, one bold line, and under it the step being worked on.
 */
export function Building({ onDone, art }: { onDone: () => void; art: number }) {
  const [stage, setStage] = useState(0);
  const bar = useAnimatedValue(0);

  useEffect(() => {
    if (stage >= STAGES.length) {
      const timer = setTimeout(onDone, 450);
      return () => clearTimeout(timer);
    }
    bar.setValue(0);
    const animation = Animated.timing(bar, { toValue: 1, duration: 800, easing: Easing.inOut(Easing.quad), useNativeDriver: false });
    animation.start(({ finished }) => finished && setStage((current) => current + 1));
    return () => animation.stop();
  }, [stage, bar, onDone]);

  return (
    <View style={styles.building}>
      <View style={{ width: art * 1.5, height: art * 1.15 }}>
        <OnboardingArt name="buildingPlan" size={art} style={styles.buildingArt} />
        <Bird mood="thinking" size={art * 0.62} style={styles.buildingBird} />
      </View>
      <Txt variant="voice" center accessibilityRole="header" style={styles.buildingTitle}>
        Building your plan…
      </Txt>
      <View style={styles.buildingStage} accessibilityLiveRegion="polite">
        <Txt variant="body" tone="muted" center>
          {STAGES[Math.min(stage, STAGES.length - 1)]}
        </Txt>
        <View style={styles.stageTrack}>
          <Animated.View
            style={[
              styles.stageFill,
              { width: bar.interpolate({ inputRange: [0, 1], outputRange: [`${(stage / STAGES.length) * 100}%`, `${((stage + 1) / STAGES.length) * 100}%`] }) },
            ]}
          />
        </View>
      </View>
    </View>
  );
}

type CurveProps = {
  /** Pages memorized, week by week. */
  pages: number[];
  startLabel: string;
  endLabel: string;
};

/** The plan as a rising line: pages memorized from today to the finish. */
export function ProgressChart({ pages, startLabel, endLabel }: CurveProps) {
  const { color, hue } = usePalette();
  const draw = useAnimatedValue(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) {
      draw.setValue(1);
      return;
    }
    draw.setValue(0);
    Animated.timing(draw, { toValue: 1, duration: 1400, delay: 300, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [draw, pages, reduced]);

  const low = pages[0] ?? 0;
  const high = Math.max(low + 1, ...pages);
  const step = Math.max(1, Math.floor(pages.length / 48));
  const points = pages.filter((_, index) => index % step === 0 || index === pages.length - 1);
  const xy = points.map((value, index) => ({
    x: 12 + (276 * index) / Math.max(1, points.length - 1),
    y: 122 - (104 * (value - low)) / (high - low),
  }));
  const line = xy.map((p, index) => `${index ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
  const last = xy[xy.length - 1] ?? { x: 288, y: 18 };

  return (
    <Card style={styles.chart} accessible accessibilityLabel={`Projected progress. ${startLabel}. ${endLabel}.`}>
      <Txt variant="label">Projected progress</Txt>
      <Svg width="100%" height={150} viewBox="0 0 300 150" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="curve-fill" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={hue.emerald.base} stopOpacity={0.35} />
            <Stop offset="1" stopColor={hue.emerald.base} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Path d="M12 130H288" stroke={color.hairline} strokeWidth={1} />
        {xy.length > 1 && <AnimatedPath d={`${line}L${last.x} 130L12 130z`} fill="url(#curve-fill)" opacity={draw} />}
        {xy.length > 1 && (
          <AnimatedPath
            d={line}
            fill="none"
            stroke={hue.emerald.base}
            strokeWidth={4}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="700 700"
            strokeDashoffset={draw.interpolate({ inputRange: [0, 1], outputRange: [700, 0] })}
          />
        )}
        <Circle cx={12} cy={xy[0]?.y ?? 122} r={5} fill={color.canvas} stroke={color.muted} strokeWidth={3} />
        <Circle cx={last.x} cy={last.y} r={6} fill={color.canvas} stroke={hue.emerald.base} strokeWidth={3} />
      </Svg>
      <View style={styles.legend}>
        <Txt variant="caption" style={styles.grow}>
          {startLabel}
        </Txt>
        <Txt variant="caption" tone="emerald" style={[styles.grow, styles.end]}>
          {endLabel}
        </Txt>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 40 },
  end: { textAlign: 'right' },
  top: { flexDirection: 'row', alignItems: 'center', minHeight: 52, gap: space.m },
  corner: { width: 44, height: 44 },
  question: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  questionBird: { marginLeft: -space.s },
  questionText: { fontSize: 21, lineHeight: 27 },
  questionHint: { marginTop: space.xs },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  tile: {
    borderRadius: 14,
    borderCurve: 'continuous',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.m,
    gap: space.s,
  },
  tileLabel: { fontSize: 17, lineHeight: 22, fontFamily: 'HankenGrotesk_700Bold' },
  tileHint: { fontSize: 13, lineHeight: 17, marginTop: -space.xs },
  tileTick: { position: 'absolute', top: space.m, right: space.m },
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
  pillLabel: { flex: 1, fontSize: 17, lineHeight: 22, fontFamily: 'HankenGrotesk_700Bold' },
  pillHint: { flexShrink: 1, textAlign: 'right' },
  cell: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center', borderCurve: 'continuous' },
  cellFill: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: color.mintCell },
  cellLabel: { fontSize: 18, lineHeight: 22, fontFamily: 'HankenGrotesk_700Bold' },
  cellSub: { fontSize: 12, lineHeight: 15 },
  cellTick: { position: 'absolute', top: 4, right: 4 },
  cellNarrow: { justifyContent: 'flex-start', paddingTop: space.m },
  cellTickBelow: { position: 'absolute', bottom: 8, alignSelf: 'center' },
  segments: { flexDirection: 'row', borderRadius: radius.full, padding: 4, gap: 4, backgroundColor: pale.from },
  segment: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
    overflow: 'hidden',
    paddingHorizontal: space.s,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  segmentOn: { borderColor: hue.emerald.base, backgroundColor: color.raised },
  segmentLabel: { fontFamily: 'HankenGrotesk_700Bold', color: color.muted },
  chart: { gap: space.s, alignSelf: 'stretch' },
  legend: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.m },
  key: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  building: { alignItems: 'center', gap: space.l },
  buildingArt: { position: 'absolute', left: 0, bottom: 0 },
  buildingBird: { position: 'absolute', right: 0, top: 0 },
  buildingTitle: { marginTop: space.l },
  buildingStage: { alignSelf: 'stretch', gap: space.m, paddingHorizontal: space.xl },
  stageTrack: { height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: color.track },
  stageFill: { height: 8, borderRadius: 4, backgroundColor: hue.emerald.base },
});
