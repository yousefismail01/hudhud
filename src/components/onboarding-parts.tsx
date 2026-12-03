import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, useAnimatedValue, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';

import { PressScale, Rise, useReducedMotion } from '@/components/motion';
import { ProgressBar } from '@/ui/stats';
import { Bird } from '@/ui/bird';
import { chosen, dimmed, pale, Tick } from '@/ui/controls';
import { Button, Card, feel, IconButton, Wash } from '@/ui/core';
import type { HudhudMood } from '@/ui/hudhud';
import { OnboardingArt } from '@/ui/onboarding-art';
import { color, hue, space, usePalette } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';
import { useAnnounce } from '@/ui/states';

const AnimatedPath = Animated.createAnimatedComponent(Path);

/**
 * The reference's onboarding vocabulary, measured from its screens (#4, #5, #56, #57). The pale tiles, pills, cells
 * and segments it began with live in ui/controls; here, onboarding's own pieces.
 */

/** The bar across the top of every screen: a way back, and on a question, how far along you are. */
export function TopBar({ onBack, progress }: { onBack?: () => void; progress?: number }) {
  return (
    <View style={styles.top}>
      {onBack ? <IconButton symbol="chevron.left" label="Back" onPress={onBack} /> : <View style={styles.corner} />}
      {progress !== undefined ? <ProgressBar spoken height={8} value={progress} segments={3} /> : <View style={styles.grow} />}
      <View style={styles.corner} />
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
    <View style={[styles.grid, { gap }]}>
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

const STAGES = ['Reading what you know', 'Sizing your daily review', 'Fitting new lines to your minutes', 'Projecting your finish'];

/**
 * The plan being put together (reference #24): the plan illustration with
 * Hudhud beside it, one bold line, and under it the step being worked on.
 */
export function Building({ onDone, art }: { onDone: () => void; art: number }) {
  const [stage, setStage] = useState(0);
  const bar = useAnimatedValue(0);
  // With Reduce Motion nothing advances by itself: the plan is said to be ready, and Continue goes on.
  const reduced = useReducedMotion();

  useEffect(() => {
    if (reduced) return;
    if (stage >= STAGES.length) {
      const timer = setTimeout(onDone, 450);
      return () => clearTimeout(timer);
    }
    bar.setValue(0);
    const animation = Animated.timing(bar, { toValue: 1, duration: 800, easing: Easing.inOut(Easing.quad), useNativeDriver: false });
    animation.start(({ finished }) => finished && setStage((current) => current + 1));
    return () => animation.stop();
  }, [stage, bar, onDone, reduced]);

  useAnnounce(reduced ? 'Your plan is built' : STAGES[Math.min(stage, STAGES.length - 1)]);
  if (reduced)
    return (
      <View style={styles.building}>
        <View style={{ width: art * 1.5, height: art * 1.15 }}>
          <OnboardingArt name="buildingPlan" size={art} style={styles.buildingArt} />
          <Bird mood="thinking" size={art * 0.62} style={styles.buildingBird} />
        </View>
        <Txt variant="voice" center accessibilityRole="header" style={styles.buildingTitle}>
          Your plan is built
        </Txt>
        <Button label="Continue" onPress={onDone} />
      </View>
    );

  return (
    <View style={styles.building}>
      <View style={{ width: art * 1.5, height: art * 1.15 }}>
        <OnboardingArt name="buildingPlan" size={art} style={styles.buildingArt} />
        <Bird mood="thinking" size={art * 0.62} style={styles.buildingBird} />
      </View>
      <Txt variant="voice" center accessibilityRole="header" style={styles.buildingTitle}>
        Building your plan…
      </Txt>
      <View style={styles.buildingStage}>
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
  tileLabel: { fontSize: 17, lineHeight: 22, fontFamily: face.bold },
  tileHint: { fontSize: 13, lineHeight: 17, marginTop: -space.xs },
  tileTick: { position: 'absolute', top: space.m, right: space.m },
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
