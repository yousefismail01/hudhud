import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, useAnimatedValue, View } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Stop } from 'react-native-svg';

import { PressScale, useReducedMotion } from '@/components/motion';
import { Art, Bolt } from '@/ui/art';
import { feel, Lipped } from '@/ui/core';
import { color, hue, type HueName, motion, outline, radius, usePalette, useLines } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const RING = 252;
const STROKE = 26;
const R = (RING - STROKE) / 2;
const AROUND = 2 * Math.PI * R;
const GAP = 12;
const MAX = 4;

type RingProps = {
  /** One part per task, in plan order: its colour and whether it is done. */
  parts: { tone: HueName; done: boolean }[];
  label: string;
  symbol: SFSymbol;
  onPress?: () => void;
  accessibilityLabel: string;
};

/**
 * The day as a ring, one arc per task in that task's colour. A pending arc is
 * a dim trace of its colour; it lights when the task is recited.
 */
export function DayRing({ parts: all, label, symbol, onPress, accessibilityLabel }: RingProps) {
  // SVG strokes and stops take the theme's plain strings.
  const { color, hue } = usePalette();
  const parts = all.slice(0, MAX);
  const count = Math.max(parts.length, 1);
  const sweep = count === 1 ? 360 : 360 / count - GAP;
  const length = (AROUND * sweep) / 360;
  const [fills] = useState(() => Array.from({ length: MAX }, (_, i) => new Animated.Value(parts[i]?.done ? 1 : 0)));
  const breath = useAnimatedValue(0);
  const reduced = useReducedMotion();

  useEffect(() => {
    parts.forEach((part, i) => {
      Animated.timing(fills[i], { toValue: part.done ? 1 : 0, duration: motion.fill, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
    });
  }, [parts, fills]);

  useEffect(() => {
    if (!onPress || reduced) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breath, { toValue: 1, duration: motion.breathe / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(breath, { toValue: 0, duration: motion.breathe / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [breath, onPress, reduced]);

  return (
    <View style={styles.ring}>
      <Svg width={RING} height={RING} style={StyleSheet.absoluteFill}>
        <Defs>
          {(Object.keys(hue) as HueName[]).map((name) => (
            <LinearGradient key={name} id={`ring-${name}`} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={hue[name].bright} />
              <Stop offset="1" stopColor={hue[name].base} />
            </LinearGradient>
          ))}
        </Defs>
        {parts.length === 0 ? <Circle cx={RING / 2} cy={RING / 2} r={R} fill="none" stroke={color.surface} strokeWidth={STROKE} /> : null}
        {parts.map((part, i) => {
          const turn = -90 + (count === 1 ? 0 : GAP / 2) + (360 / count) * i;
          return (
            <G key={i} rotation={turn} origin={`${RING / 2}, ${RING / 2}`}>
              <Circle
                cx={RING / 2}
                cy={RING / 2}
                r={R}
                fill="none"
                stroke={hue[part.tone].base}
                strokeOpacity={0.26}
                strokeWidth={STROKE}
                strokeLinecap="round"
                strokeDasharray={`${length} ${AROUND}`}
              />
              <AnimatedCircle
                cx={RING / 2}
                cy={RING / 2}
                r={R}
                fill="none"
                stroke={`url(#ring-${part.tone})`}
                strokeWidth={STROKE}
                strokeLinecap="round"
                strokeDasharray={`${length} ${AROUND}`}
                strokeDashoffset={fills[i].interpolate({ inputRange: [0, 1], outputRange: [length, 0] })}
                opacity={fills[i].interpolate({ inputRange: [0, 0.02, 1], outputRange: [0, 1, 1] })}
              />
            </G>
          );
        })}
      </Svg>
      <PressScale
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        disabled={!onPress}
        hitSlop={36}
        onPress={() => {
          feel.commit();
          onPress?.();
        }}
        style={styles.centre}>
        <Animated.View
          style={[
            styles.go,
            { backgroundColor: onPress ? color.action : color.raised },
            onPress && { transform: [{ scale: breath.interpolate({ inputRange: [0, 1], outputRange: [1, 1.07] }) }] },
          ]}>
          <SymbolView accessible={false} name={symbol} size={22} weight="semibold" tintColor={onPress ? color.onAction : color.muted} />
        </Animated.View>
        <Txt variant="label">{label}</Txt>
      </PressScale>
    </View>
  );
}

type HomeRingProps = {
  /** The colours of what has been recited today, in order. */
  done: HueName[];
  /** How many tasks the day holds. */
  total: number;
  label: string;
  symbol: SFSymbol;
  onPress?: () => void;
  accessibilityLabel: string;
};

const HOME = 300;
const HOME_STROKE = 34;
const HOME_R = (HOME - HOME_STROKE) / 2;
const HOME_AROUND = 2 * Math.PI * HOME_R;

/**
 * The day as one thick ring. It is dark until something is recited, then an
 * arc grows from the top in the colours of what was recited, each blending
 * into the next.
 */
export function HomeRing({ done, total, label, symbol, onPress, accessibilityLabel }: HomeRingProps) {
  // SVG strokes and stops take the theme's plain strings.
  const { color, hue } = usePalette();
  const parts = Math.max(total, 1);
  const length = HOME_AROUND / parts;
  const grow = useAnimatedValue(0);
  const breath = useAnimatedValue(0);
  const reduced = useReducedMotion();

  useEffect(() => {
    Animated.timing(grow, { toValue: done.length, duration: motion.fill, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [done.length, grow]);

  useEffect(() => {
    if (!onPress || reduced) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breath, { toValue: 1, duration: motion.breathe / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(breath, { toValue: 0, duration: motion.breathe / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [breath, onPress, reduced]);

  return (
    <View style={styles.home}>
      <Svg width={HOME} height={HOME} style={StyleSheet.absoluteFill}>
        <Defs>
          {done.map((tone, i) => (
            <LinearGradient key={i} id={`home-${i}`} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={hue[tone].base} />
              <Stop offset="1" stopColor={hue[done[i + 1] ?? tone].bright} />
            </LinearGradient>
          ))}
        </Defs>
        <Circle cx={HOME / 2} cy={HOME / 2} r={HOME_R} fill="none" stroke={color.surface} strokeWidth={HOME_STROKE} />
        {done.map((_, i) => (
          <G key={i} rotation={-90 + (360 / parts) * i} origin={`${HOME / 2}, ${HOME / 2}`}>
            <AnimatedCircle
              cx={HOME / 2}
              cy={HOME / 2}
              r={HOME_R}
              fill="none"
              stroke={`url(#home-${i})`}
              strokeWidth={HOME_STROKE}
              strokeLinecap="round"
              strokeDasharray={`${length} ${HOME_AROUND}`}
              strokeDashoffset={grow.interpolate({ inputRange: [i, i + 1], outputRange: [length, 0], extrapolate: 'clamp' })}
              opacity={grow.interpolate({ inputRange: [i, i + 0.02], outputRange: [0, 1], extrapolate: 'clamp' })}
            />
          </G>
        ))}
      </Svg>
      <PressScale
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        disabled={!onPress}
        hitSlop={40}
        onPress={() => {
          feel.commit();
          onPress?.();
        }}
        style={styles.centre}>
        <Animated.View
          style={[
            styles.go,
            { backgroundColor: onPress || symbol === 'checkmark' ? color.action : color.raised },
            onPress && { transform: [{ scale: breath.interpolate({ inputRange: [0, 1], outputRange: [1, 1.07] }) }] },
          ]}>
          <SymbolView accessible={false} name={symbol} size={22} weight="medium" tintColor={onPress || symbol === 'checkmark' ? color.onAction : color.muted} />
        </Animated.View>
        {label ? <Txt variant="body">{label}</Txt> : null}
      </PressScale>
    </View>
  );
}

const INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

type Day = {
  today: boolean;
  rest: boolean;
  /** The colours of what was recited that day, in order; empty when nothing was. */
  tones: HueName[];
};

/** The week across the top: each recited day shows the colours of what was recited. */
export function WeekDots({ days, onPress }: { days: Day[]; onPress?: (index: number) => void }) {
  const lines = useLines();
  // SVG strokes and stops take the theme's plain strings.
  const { hue } = usePalette();
  const recited = days.filter((d) => d.tones.length > 0).length;
  // Days still to come have nothing to open.
  const todayAt = days.findIndex((d) => d.today);
  const ahead = (i: number) => todayAt >= 0 && i > todayAt;
  return (
    <View style={styles.week} accessible={!onPress} accessibilityLabel={`${recited} ${recited === 1 ? 'day' : 'days'} recited this week`}>
      {days.map((day, i) => (
        <PressScale
          key={i}
          accessibilityRole="button"
          accessibilityLabel={ahead(i) ? `${DAY_NAMES[i]}, still to come` : `${DAY_NAMES[i]}, ${day.tones.length === 0 ? 'nothing recited' : 'recited'}. Open in history`}
          accessibilityState={{ disabled: !onPress || ahead(i) }}
          disabled={!onPress || ahead(i)}
          onPress={() => {
            feel.select();
            onPress?.(i);
          }}
          style={styles.day}>
          <Txt variant="micro" tone={day.today ? 'text' : 'faint'}>
            {INITIALS[i]}
          </Txt>
          <View style={[styles.dot, day.today && [styles.dotToday, { borderColor: lines.text }], ((day.rest && day.tones.length === 0) || ahead(i)) && { opacity: 0.4 }]}>
            {day.tones.length > 0 ? (
              <Svg width={36} height={36}>
                <Defs>
                  <LinearGradient id={`day-${i}`} x1="0" y1="0" x2="1" y2="1">
                    <Stop offset="0" stopColor={hue[day.tones[0]].bright} />
                    <Stop offset="1" stopColor={hue[day.tones[day.tones.length - 1]].base} />
                  </LinearGradient>
                </Defs>
                <Circle cx={18} cy={18} r={day.today ? 13 : 16} fill={`url(#day-${i})`} />
              </Svg>
            ) : null}
          </View>
        </PressScale>
      ))}
    </View>
  );
}

/** One pill split into coloured parts by share. Parts that are zero are left out. */
export function SplitPill({ parts, height = 14 }: { parts: { tone: HueName; share: number }[]; height?: number }) {
  const total = parts.reduce((sum, p) => sum + p.share, 0);
  return (
    <View accessible={false} style={[styles.pill, { height, borderRadius: height / 2 }]}>
      {total > 0
        ? parts.filter((p) => p.share > 0).map((p) => <View key={p.tone} style={{ flex: p.share, backgroundColor: hue[p.tone].base }} />)
        : null}
    </View>
  );
}

/**
 * The lesson bar: a green fill on a grey track with a lighter line along its
 * top. With `segments`, the track splits into that many pieces, each filled in turn.
 */
export function Progress({ value, segments = 1, tone = 'emerald', night }: { value: number; segments?: number; tone?: HueName; night?: boolean }) {
  const ramp = hue[tone];
  const clamped = Math.max(0, Math.min(1, value));
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}
      style={styles.progress}>
      {Array.from({ length: segments }, (_, i) => {
        const share = Math.max(0, Math.min(1, clamped * segments - i));
        return (
          <View key={i} style={[styles.track, night && { backgroundColor: color.nightLine }]}>
            {share > 0 ? (
              <View style={[styles.fill, { width: `${share * 100}%`, backgroundColor: ramp.base }]}>
                <View style={[styles.shine, { backgroundColor: ramp.bright }]} />
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/**
 * The lesson bar: one track for this recitation, then a dot for each other
 * task today, green once it is done.
 */
export function LessonBar({ value, dots }: { value: number; dots: boolean[] }) {
  return (
    <View style={styles.lesson}>
      <Progress value={value} />
      {dots.length > 0 ? (
        <View style={styles.lessonDots} accessible accessibilityLabel={`${dots.filter(Boolean).length} of ${dots.length} other tasks done today`}>
          {dots.map((done, i) => (
            <View key={i} style={[styles.lessonDot, done && { backgroundColor: hue.emerald.base }]} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** The streak count in an outlined pill with the bolt, top right of Home. It opens Streak. */
export function StreakPill({ days, lit, freezes = 0, onPress }: { days: number; lit: boolean; freezes?: number; onPress: () => void }) {
  const lines = useLines();
  return (
    <Lipped
      accessibilityRole="button"
      accessibilityLabel={`${days} day streak${freezes ? `, ${freezes} ${freezes === 1 ? 'freeze' : 'freezes'} held` : ''}`}
      accessibilityHint="Opens your streak"
      onPress={() => {
        feel.select();
        onPress();
      }}
      face={color.raised}
      edge={color.hairline}
      depth={3}
      faceStyle={[styles.streak, { borderColor: lines.hairline }]}>
      <Txt variant="label" style={styles.streakCount}>
        {days}
      </Txt>
      <Bolt size={24} lit={lit} />
      {freezes > 0 ? (
        <View style={styles.pillFreezes}>
          {Array.from({ length: freezes }, (_, i) => (
            <Art key={i} name="streakFreeze" size={18} style={i > 0 ? styles.pillFreezeOverlap : undefined} />
          ))}
        </View>
      ) : null}
    </Lipped>
  );
}

/** Pager dots under a carousel: the current page a longer coloured dot. */
export function PagerDots({ count, index, tone = 'emerald' }: { count: number; index: number; tone?: HueName }) {
  if (count < 2) return null;
  return (
    <View style={styles.dots} accessible={false}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={[styles.pagerDot, i === index && { backgroundColor: hue[tone].base }]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  progress: { flex: 1, flexDirection: 'row', gap: 5, alignItems: 'center' },
  lesson: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  lessonDots: { flexDirection: 'row', gap: 6 },
  lessonDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: color.dot },
  track: { flex: 1, height: 8, borderRadius: 4, backgroundColor: color.track, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4, overflow: 'hidden' },
  shine: { position: 'absolute', left: 4, right: 4, top: 1.5, height: 2, borderRadius: 1, opacity: 0.7 },
  streak: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 44,
    paddingLeft: 16,
    paddingRight: 12,
    borderWidth: outline,
    backgroundColor: color.pillFace,
  },
  pillFreezes: { flexDirection: 'row', marginLeft: 2 },
  pillFreezeOverlap: { marginLeft: -6 },
  streakCount: { fontSize: 18, fontFamily: 'HankenGrotesk_700Bold' },
  dots: { flexDirection: 'row', gap: 7, justifyContent: 'center' },
  pagerDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.dotStrong },
  home: { width: HOME, height: HOME, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  ring: { width: RING, height: RING, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  centre: { alignItems: 'center', gap: 10 },
  go: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  week: { flexDirection: 'row', justifyContent: 'space-between' },
  day: { alignItems: 'center', gap: 8, width: 40 },
  dot: { width: 40, height: 40, borderRadius: 20, backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center' },
  dotToday: { borderWidth: 1.5, backgroundColor: color.canvas },
  pill: { flexDirection: 'row', overflow: 'hidden', backgroundColor: color.raised, gap: 2, borderCurve: 'continuous', borderRadius: radius.full },
});
