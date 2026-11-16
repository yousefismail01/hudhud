import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect, useMemo, useState } from 'react';
import { Animated, Easing, StyleSheet, useAnimatedValue, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

import { Pop, PressScale, Rise } from '@/components/motion';
import { MAX_MINUTES, MIN_MINUTES, monthYear, planRows, STEP } from '@/components/plan-summary';
import { type PlanSettings, summarizePlan } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { Button, Card, feel, IconButton } from '@/ui/core';
import { Arch, Token } from '@/ui/shapes';
import { color, hue, type HueName, motion, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** The bar across the top of every screen: a round way back, and on a question, how far along you are. */
export function TopBar({ onBack, progress }: { onBack?: () => void; progress?: number }) {
  const fill = useAnimatedValue(progress ?? 0);
  useEffect(() => {
    Animated.timing(fill, { toValue: progress ?? 0, duration: motion.step, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [fill, progress]);
  return (
    <View style={styles.top}>
      {onBack ? <IconButton symbol="arrow.left" label="Back" onPress={onBack} /> : <View style={styles.corner} />}
      {progress !== undefined ? (
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel="Setup progress"
          accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
          style={styles.track}>
          <Animated.View style={[styles.fill, { width: fill.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]} />
        </View>
      ) : (
        <View style={styles.grow} />
      )}
      <View style={styles.corner} />
    </View>
  );
}

/** A question, asked plainly: a large serif line at the top left, and a quieter line under it. */
export function Question({ question, hint }: { question: string; hint?: string }) {
  return (
    <Rise style={styles.question}>
      <Txt variant="display" accessibilityRole="header">
        {question}
      </Txt>
      {hint ? (
        <Txt variant="body" tone="muted">
          {hint}
        </Txt>
      ) : null}
    </Rise>
  );
}

type ChoiceProps = {
  label: string;
  hint?: string;
  symbol: SFSymbol;
  tone: HueName;
  selected: boolean;
  /** Tick boxes for many answers, a single mark for one. */
  multiple?: boolean;
  onPress: () => void;
};

/** One answer: a coloured mark, the words, and whether it is chosen. Chosen, the whole row takes its colour. */
export function Choice({ label, hint, symbol, tone, selected, multiple, onPress }: ChoiceProps) {
  const ramp = hue[tone];
  return (
    <PressScale
      accessibilityRole={multiple ? 'checkbox' : 'radio'}
      accessibilityState={multiple ? { checked: selected } : { selected }}
      accessibilityLabel={hint ? `${label}. ${hint}` : label}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={[styles.choice, selected && { backgroundColor: ramp.wash, borderColor: ramp.base }]}>
      <View style={[styles.choiceMark, { backgroundColor: selected ? ramp.base : ramp.wash }]}>
        <SymbolView name={symbol} size={16} tintColor={selected ? ramp.ink : ramp.base} />
      </View>
      <View style={styles.grow}>
        <Txt variant="label" style={styles.choiceLabel}>
          {label}
        </Txt>
        {hint ? <Txt variant="caption">{hint}</Txt> : null}
      </View>
      <SymbolView name={selected ? 'checkmark.circle.fill' : 'circle'} size={22} tintColor={selected ? ramp.base : color.faint} />
    </PressScale>
  );
}

/** A pill split into answers; the chosen one fills, in its own colour if it has one, otherwise white. */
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
        return (
          <View key={o.value} style={styles.grow}>
            <PressScale
              accessibilityRole="radio"
              accessibilityLabel={o.label}
              accessibilityState={{ selected: on }}
              onPress={() => {
                feel.select();
                onPick(o.value);
              }}
              style={[styles.segment, on && { backgroundColor: o.tone ? hue[o.tone].base : color.action }]}>
              <Txt variant="label" center style={on ? { color: o.tone ? hue[o.tone].ink : color.onAction } : undefined}>
                {o.label}
              </Txt>
            </PressScale>
          </View>
        );
      })}
    </View>
  );
}

/** A faint wash of one colour from the top of a pause screen, as if lit from above. */
export function Glow({ tone }: { tone: HueName }) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100">
        <Defs>
          <RadialGradient id={`wash-${tone}`} cx="50%" cy="0%" r="70%">
            <Stop offset="0" stopColor={hue[tone].deep} stopOpacity={0.45} />
            <Stop offset="1" stopColor={hue[tone].deep} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width={100} height={100} fill={`url(#wash-${tone})`} />
      </Svg>
    </View>
  );
}

/** What is reviewed holds; what is left alone fades. Two lines draw themselves to show it. */
export function TrackChart() {
  const draw = useAnimatedValue(0);
  useEffect(() => {
    Animated.timing(draw, { toValue: 1, duration: 1600, delay: 500, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }).start();
  }, [draw]);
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

const REASONS: { tone: HueName; symbol: SFSymbol; text: string; tilt: string; shift: number }[] = [
  { tone: 'blue', symbol: 'arrow.triangle.2.circlepath', text: 'Review comes first, every day', tilt: '-7deg', shift: -28 },
  { tone: 'gold', symbol: 'clock.fill', text: 'New lines sized to your minutes', tilt: '6deg', shift: 34 },
  { tone: 'emerald', symbol: 'flame.fill', text: 'A streak that respects rest days', tilt: '-4deg', shift: -12 },
];

/** Three reasons, as a loose stack of paper-cut tiles that land one after another. */
export function WhyCards() {
  return (
    <View style={styles.reasons}>
      {REASONS.map((reason, index) => (
        // Pop sets its own transform, so the sideways shift goes on the tile inside it.
        <Pop key={reason.text} delay={250 + index * 180}>
          <View style={[styles.reason, { backgroundColor: hue[reason.tone].base, transform: [{ translateX: reason.shift }, { rotate: reason.tilt }] }]}>
            <SymbolView name={reason.symbol} size={22} tintColor={hue[reason.tone].ink} />
            <Txt variant="label" inkOf={reason.tone} style={styles.reasonText}>
              {reason.text}
            </Txt>
          </View>
        </Pop>
      ))}
    </View>
  );
}

/** Surahs many reciters already hold, gathered loosely: what they know, kept as tokens. */
const CLUSTER: { surah: number; x: number; y: number; size: number }[] = [
  { surah: 1, x: 0.5, y: 0.36, size: 118 },
  { surah: 112, x: 0.2, y: 0.2, size: 84 },
  { surah: 114, x: 0.8, y: 0.18, size: 80 },
  { surah: 113, x: 0.16, y: 0.66, size: 78 },
  { surah: 36, x: 0.82, y: 0.6, size: 92 },
  { surah: 67, x: 0.48, y: 0.82, size: 88 },
];

/** A loose cluster of surah tokens settling in, one after another. Decoration only. */
export function KnownCluster({ width, height }: { width: number; height: number }) {
  return (
    <View style={{ width, height }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {CLUSTER.map((item, index) => (
        <Pop
          key={item.surah}
          delay={200 + index * 110}
          style={{ position: 'absolute', left: item.x * width - item.size / 2, top: item.y * height - item.size / 2 }}>
          <Token surah={item.surah} size={item.size} />
        </Pop>
      ))}
    </View>
  );
}

/** The daily ring drawing itself closed, over and over. */
export function Ring({ size }: { size: number }) {
  const draw = useAnimatedValue(0);
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(draw, { toValue: 1, duration: 2600, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }),
        Animated.delay(900),
        Animated.timing(draw, { toValue: 0, duration: 700, easing: Easing.in(Easing.cubic), useNativeDriver: false }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [draw]);
  const stroke = 26;
  const r = (size - stroke) / 2;
  const around = 2 * Math.PI * r;
  return (
    <Svg width={size} height={size} accessible={false}>
      <Defs>
        <LinearGradient id="onboarding-ring" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={hue.emerald.bright} />
          <Stop offset="0.55" stopColor={hue.emerald.base} />
          <Stop offset="1" stopColor={hue.gold.base} />
        </LinearGradient>
      </Defs>
      <Circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color.surface} strokeWidth={stroke} />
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
  );
}

const STAGES = ['Reading what you know', 'Sizing your daily review', 'Fitting new lines to your minutes', 'Projecting your finish'];

/** The plan being put together, a line at a time, under the app's arch, before it is shown. */
export function Building({ onDone }: { onDone: () => void }) {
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
      <Pop style={styles.centre}>
        <Arch tone="emerald" size={132} breathe />
      </Pop>
      <Rise>
        <Txt variant="display" center accessibilityRole="header">
          Building your plan
        </Txt>
      </Rise>
      <View style={styles.stages} accessibilityLiveRegion="polite">
        {STAGES.map((label, index) => {
          const done = index < stage;
          const active = index === stage;
          return (
            <View key={label} style={styles.stage}>
              <View style={styles.stageRow}>
                <Txt variant="label" tone={done || active ? 'text' : 'faint'} style={styles.grow}>
                  {label}
                </Txt>
                {done ? <SymbolView name="checkmark.circle.fill" size={20} tintColor={hue.emerald.base} /> : null}
              </View>
              {active ? (
                <View style={styles.stageTrack}>
                  <Animated.View style={[styles.fill, { width: bar.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]} />
                </View>
              ) : null}
            </View>
          );
        })}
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
  const draw = useAnimatedValue(0);
  useEffect(() => {
    draw.setValue(0);
    Animated.timing(draw, { toValue: 1, duration: 1400, delay: 300, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [draw, pages]);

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

type PreviewProps = {
  snapshot: Snapshot;
  settings: PlanSettings;
  now: number;
  /** Called when the reciter adjusts their minutes or drops the target here. */
  onChange: (settings: PlanSettings) => void;
};

/**
 * The plan in words, on the new look: a minutes stepper, then hairline rows.
 * Says exactly what the plan card in Settings says, from the same rows.
 */
export function PlanPreview({ snapshot, settings, now, onChange }: PreviewProps) {
  const plan = useMemo(() => summarizePlan(snapshot, settings, now), [snapshot, settings, now]);
  const rows = planRows(plan, now);
  const setMinutes = (minutes: number) => onChange({ ...settings, minutes: Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, minutes)) });

  return (
    <View style={styles.preview}>
      <Card style={styles.minutes}>
        <View style={styles.grow}>
          <Txt variant="title">{settings.minutes} minutes a day</Txt>
          <Txt variant="caption">Change this and the plan below updates.</Txt>
        </View>
        <IconButton symbol="minus" label={`Fewer minutes, now ${settings.minutes}`} onPress={() => setMinutes(settings.minutes - STEP)} />
        <IconButton symbol="plus" label={`More minutes, now ${settings.minutes}`} onPress={() => setMinutes(settings.minutes + STEP)} />
      </Card>

      <View>
        {rows.map((row) => (
          <View key={row.symbol} style={styles.row} accessible accessibilityLabel={`${row.title}. ${row.detail}`}>
            <SymbolView name={row.symbol} size={18} weight="light" tintColor={row.warn ? hue.coral.base : hue.emerald.base} style={styles.rowIcon} />
            <View style={styles.grow}>
              <Txt variant="label" tone={row.warn ? 'coral' : 'text'}>
                {row.title}
              </Txt>
              <Txt variant="caption">{row.detail}</Txt>
            </View>
          </View>
        ))}
      </View>

      {!plan.targetMissed && plan.minimumMinutes !== null && (
        <Button kind="outline" label={`Use ${plan.minimumMinutes} minutes`} onPress={() => setMinutes(plan.minimumMinutes ?? settings.minutes)} />
      )}

      {plan.targetMissed && (
        <Card tint="coral" style={styles.target}>
          <Txt variant="label">Your target of {monthYear(settings.targetAt)} needs more time</Txt>
          <Txt variant="caption" tone="text">
            {plan.neededMinutes
              ? `About ${plan.neededMinutes} minutes a day would get you there.`
              : 'Even several hours a day would not reach it. A later date would be kinder.'}
          </Txt>
          {plan.neededMinutes ? (
            <Button kind="outline" label={`Use ${plan.neededMinutes} minutes`} onPress={() => setMinutes(plan.neededMinutes ?? settings.minutes)} />
          ) : (
            <Button kind="outline" label="Drop the target date" onPress={() => onChange({ ...settings, targetAt: 0 })} />
          )}
        </Card>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  centre: { alignItems: 'center' },
  end: { textAlign: 'right' },
  top: { flexDirection: 'row', alignItems: 'center', minHeight: 52, gap: space.m },
  corner: { width: 44, height: 44 },
  track: { flex: 1, height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: color.raised },
  fill: { height: 4, borderRadius: 2, backgroundColor: color.text },
  question: { gap: space.m, paddingTop: space.s },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 64,
    paddingVertical: space.m,
    paddingLeft: space.m,
    paddingRight: space.l,
    borderRadius: radius.card,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: color.hairline,
    backgroundColor: color.surface,
  },
  choiceMark: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  choiceLabel: { fontSize: 16, lineHeight: 21 },
  segments: { flexDirection: 'row', borderRadius: radius.full, padding: space.xs, gap: space.xs, backgroundColor: color.surface },
  segment: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full, paddingHorizontal: space.s, paddingVertical: space.xs },
  chart: { gap: space.s, alignSelf: 'stretch' },
  legend: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.m },
  key: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  reasons: { alignItems: 'center', gap: space.m },
  reason: { width: 240, borderRadius: radius.card, borderCurve: 'continuous', padding: space.l, gap: space.s },
  reasonText: { fontSize: 17, lineHeight: 22 },
  building: { gap: space.xl },
  stages: { alignSelf: 'stretch', gap: space.l },
  stage: { gap: space.s },
  stageRow: { flexDirection: 'row', alignItems: 'center', minHeight: 24, gap: space.s },
  stageTrack: { height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: color.raised },
  preview: { gap: space.l },
  minutes: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  row: { flexDirection: 'row', gap: space.m, paddingVertical: space.m, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.hairline },
  rowIcon: { marginTop: 2 },
  target: { gap: space.s },
});
