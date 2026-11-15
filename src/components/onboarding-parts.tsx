import { SymbolView, type SFSymbol } from 'expo-symbols';
import { type ReactNode, useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, useAnimatedValue, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

import { type Hue, HUES, Pop, PressScale, Rise } from '@/components/motion';
import { Card, T } from '@/components/ui';
import { Serif, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** The bar across the top of every question: a way back, and how far along you are. */
export function TopBar({ onBack, progress }: { onBack?: () => void; progress?: number }) {
  const theme = useTheme();
  const width = useAnimatedValue(progress ?? 0);
  useEffect(() => {
    Animated.timing(width, { toValue: progress ?? 0, duration: 350, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [width, progress]);
  return (
    <View style={styles.top}>
      {onBack ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} hitSlop={12} style={styles.back}>
          <SymbolView name="chevron.left" size={18} tintColor={theme.text} />
        </Pressable>
      ) : (
        <View style={styles.back} />
      )}
      {progress !== undefined && (
        <View style={[styles.track, { backgroundColor: theme.fill }]}>
          <Animated.View
            style={[styles.fill, { backgroundColor: theme.accent, width: width.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]}
          />
        </View>
      )}
      <View style={styles.back} />
    </View>
  );
}

/** A question, put the way a person would ask it: a small mark and a speech bubble. */
export function Bubble({ question, hint }: { question: string; hint?: string }) {
  const theme = useTheme();
  return (
    <Rise style={styles.bubbleRow}>
      <View style={[styles.avatar, { backgroundColor: theme.accentSoft }]}>
        <Svg width={20} height={22} viewBox="0 0 20 22">
          <Path d="M2 22V10C2 4 6 1 10 0C14 1 18 4 18 10V22z" fill={theme.accent} />
        </Svg>
      </View>
      <View style={[styles.bubble, { backgroundColor: theme.card }]}>
        <T type="title">{question}</T>
        {hint ? <T type="caption">{hint}</T> : null}
      </View>
    </Rise>
  );
}

type ChoiceProps = {
  label: string;
  hint?: string;
  symbol: SFSymbol;
  hue: Hue;
  selected: boolean;
  /** Tick boxes for many answers, a single mark for one. */
  multiple?: boolean;
  onPress: () => void;
};

/** One answer: a coloured mark, the words, and whether it is chosen. */
export function Choice({ label, hint, symbol, hue, selected, multiple, onPress }: ChoiceProps) {
  const theme = useTheme();
  return (
    <PressScale
      accessibilityRole={multiple ? 'checkbox' : 'radio'}
      accessibilityState={multiple ? { checked: selected } : { selected }}
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.choice, { backgroundColor: theme.card, borderColor: selected ? theme.accent : 'transparent' }]}>
      <View style={[styles.choiceIcon, { backgroundColor: HUES[hue].deep }]}>
        <SymbolView name={symbol} size={17} tintColor={HUES[hue].light} />
      </View>
      <View style={styles.flex}>
        <T bold>{label}</T>
        {hint ? <T type="caption">{hint}</T> : null}
      </View>
      <SymbolView
        name={selected ? 'checkmark.circle.fill' : 'circle'}
        size={22}
        tintColor={selected ? theme.accent : theme.line}
      />
    </PressScale>
  );
}

/** A full-screen pause between sets of questions: one large line, a picture, a way on. */
export function Glow({ hue }: { hue: Hue }) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100">
        <Defs>
          <RadialGradient id={`wash-${hue}`} cx="50%" cy="0%" r="75%">
            <Stop offset="0" stopColor={HUES[hue].mid} stopOpacity={0.42} />
            <Stop offset="1" stopColor={HUES[hue].mid} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width={100} height={100} fill={`url(#wash-${hue})`} />
      </Svg>
    </View>
  );
}

export function Headline({ children }: { children: ReactNode }) {
  return <T style={styles.headline}>{children}</T>;
}

/** What is reviewed holds; what is left alone fades. Two lines draw themselves to show it. */
export function TrackChart() {
  const theme = useTheme();
  const draw = useAnimatedValue(0);
  useEffect(() => {
    Animated.timing(draw, { toValue: 1, duration: 1600, delay: 500, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }).start();
  }, [draw]);
  const offset = draw.interpolate({ inputRange: [0, 1], outputRange: [360, 0] });
  return (
    <Card style={styles.chartCard}>
      <View style={styles.legend}>
        <T type="caption" bold style={{ color: HUES.amber.mid }}>
          Left alone
        </T>
        <View style={[styles.tag, { backgroundColor: theme.accent }]}>
          <T type="caption" bold style={{ color: theme.onAccent }}>
            With review
          </T>
        </View>
      </View>
      <Svg width="100%" height={150} viewBox="0 0 300 150" preserveAspectRatio="none">
        <Path d="M10 130H290" stroke={theme.line} strokeWidth={1} />
        <AnimatedPath
          d="M10 40C80 44 120 92 180 108C220 118 260 122 290 124"
          fill="none"
          stroke={HUES.amber.mid}
          strokeWidth={3}
          strokeDasharray="6 7"
          strokeLinecap="round"
          opacity={draw}
        />
        <AnimatedPath
          d="M10 40C70 36 110 30 160 28C210 26 250 24 290 22"
          fill="none"
          stroke={theme.accent}
          strokeWidth={4}
          strokeLinecap="round"
          strokeDasharray="360 360"
          strokeDashoffset={offset}
        />
        <Circle cx={10} cy={40} r={5} fill={theme.background} stroke={theme.accent} strokeWidth={3} />
      </Svg>
      <View style={styles.legend}>
        <T type="caption">What you memorized</T>
        <T type="caption">Time</T>
      </View>
    </Card>
  );
}

const REASONS: { hue: Hue; symbol: SFSymbol; text: string; tilt: string; shift: number }[] = [
  { hue: 'blue', symbol: 'arrow.triangle.2.circlepath', text: 'Review comes first, every day', tilt: '-7deg', shift: -28 },
  { hue: 'gold', symbol: 'clock.fill', text: 'New lines sized to your minutes', tilt: '6deg', shift: 34 },
  { hue: 'emerald', symbol: 'flame.fill', text: 'A streak that respects rest days', tilt: '-4deg', shift: -12 },
];

/** Three reasons, as a loose stack of tilted cards that land one after another. */
export function WhyCards() {
  return (
    <View style={styles.reasons}>
      {REASONS.map((reason, index) => (
        <Pop key={reason.text} delay={250 + index * 180} style={{ transform: [{ translateX: reason.shift }] }}>
          <View style={[styles.reason, { backgroundColor: HUES[reason.hue].deep, transform: [{ rotate: reason.tilt }] }]}>
            <SymbolView name={reason.symbol} size={22} tintColor={HUES[reason.hue].light} />
            <T bold style={[styles.reasonText, { color: HUES[reason.hue].light }]}>
              {reason.text}
            </T>
          </View>
        </Pop>
      ))}
    </View>
  );
}

const STAGES = ['Reading what you know', 'Sizing your daily review', 'Fitting new lines to your minutes', 'Projecting your finish'];

/** The plan being put together, a line at a time, before it is shown. */
export function Building({ onDone }: { onDone: () => void }) {
  const theme = useTheme();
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
    <View style={styles.stages}>
      {STAGES.map((label, index) => {
        const done = index < stage;
        const active = index === stage;
        return (
          <View key={label} style={styles.stage}>
            <View style={styles.stageRow}>
              <T bold={done || active} color={done || active ? 'text' : 'textSecondary'} style={styles.flex}>
                {label}
              </T>
              {done && <SymbolView name="checkmark.circle.fill" size={20} tintColor={theme.accent} />}
            </View>
            {active && (
              <View style={[styles.stageTrack, { backgroundColor: theme.fill }]}>
                <Animated.View
                  style={[styles.fill, { backgroundColor: theme.accent, width: bar.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]}
                />
              </View>
            )}
          </View>
        );
      })}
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
  const theme = useTheme();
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
    <Card style={styles.chartCard}>
      <T type="headline">Projected progress</T>
      <Svg width="100%" height={150} viewBox="0 0 300 150" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="curve-fill" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={theme.accent} stopOpacity={0.35} />
            <Stop offset="1" stopColor={theme.accent} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Path d="M12 130H288" stroke={theme.line} strokeWidth={1} />
        {xy.length > 1 && <AnimatedPath d={`${line}L${last.x} 130L12 130z`} fill="url(#curve-fill)" opacity={draw} />}
        {xy.length > 1 && (
          <AnimatedPath
            d={line}
            fill="none"
            stroke={theme.accent}
            strokeWidth={4}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="700 700"
            strokeDashoffset={draw.interpolate({ inputRange: [0, 1], outputRange: [700, 0] })}
          />
        )}
        <Circle cx={12} cy={xy[0]?.y ?? 122} r={5} fill={theme.background} stroke={theme.textSecondary} strokeWidth={3} />
        <Circle cx={last.x} cy={last.y} r={6} fill={theme.background} stroke={theme.accent} strokeWidth={3} />
      </Svg>
      <View style={styles.legend}>
        <T type="caption">{startLabel}</T>
        <T type="caption" bold color="accent">
          {endLabel}
        </T>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', height: 44, gap: Spacing.three },
  back: { width: 28, height: 44, justifyContent: 'center' },
  track: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  bubbleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  bubble: { flex: 1, borderRadius: 22, borderTopLeftRadius: 6, padding: Spacing.four, gap: 4 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, padding: 14, borderRadius: 20, borderWidth: 2 },
  choiceIcon: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  headline: { fontFamily: Serif, fontSize: 34, lineHeight: 40, fontWeight: '500', letterSpacing: -0.5, textAlign: 'center' },
  chartCard: { gap: Spacing.two, alignSelf: 'stretch' },
  legend: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tag: { paddingHorizontal: 10, height: 24, borderRadius: 8, justifyContent: 'center' },
  reasons: { alignItems: 'center', gap: Spacing.three },
  reason: { width: 230, borderRadius: 24, padding: Spacing.four, gap: Spacing.two },
  reasonText: { fontSize: 17, lineHeight: 22 },
  stages: { alignSelf: 'stretch', gap: Spacing.four },
  stage: { gap: Spacing.two },
  stageRow: { flexDirection: 'row', alignItems: 'center', minHeight: 24 },
  stageTrack: { height: 6, borderRadius: 3, overflow: 'hidden' },
});
