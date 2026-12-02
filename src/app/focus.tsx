import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Stack, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { router } from '@/lib/router';
import { StatusBar } from 'expo-status-bar';
import { HideStatusBar } from '@/ui/status-bar';
import { SymbolView } from 'expo-symbols';
import { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Alert, Animated, Easing, Pressable, StyleSheet, Switch, useAnimatedValue, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { useActiveClock } from '@/components/active-clock';
import { stop as stopAudio } from '@/lib/ayah-player';
import { Rise } from '@/components/motion';
import { clockText as clock, spokenClock } from '@/lib/clock';
import { useStore } from '@/state/store';
import { Glow } from '@/ui/art';
import { Bird, BirdStage } from '@/ui/bird';
import { Button, feel, IconButton, Lipped } from '@/ui/core';
import { Sheet } from '@/ui/sheet';
import { lookOf, mainTitle } from '@/ui/task-look';
import { color, control, hue, type HueName, margin, motion, radius, space, stroke, useLines, usePalette, opacity } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

const MIN = 1;
const MAX = 50;
const KEEP_AWAKE_TAG = 'hifz-lock-in';

/** Rings of dots, innermost first: how many dots and how far out, as a share of the radius. */
const RINGS = [
  { count: 1, at: 0 },
  { count: 8, at: 0.16 },
  { count: 14, at: 0.32 },
  { count: 20, at: 0.48 },
  { count: 26, at: 0.64 },
  { count: 32, at: 0.8 },
  { count: 38, at: 0.96 },
];

type Dot = { x: number; y: number; r: number; lit: number };

/** A disc of dots in concentric rings, each ring turned half a step against the last. */
function ringDots(size: number, from: number, to: number): Dot[] {
  const half = size / 2;
  const dots: Dot[] = [];
  RINGS.slice(from, to).forEach((ring, i) => {
    const offset = (i % 2) * (Math.PI / ring.count);
    for (let k = 0; k < ring.count; k++) {
      const angle = offset + (k / ring.count) * Math.PI * 2;
      dots.push({
        x: half + Math.cos(angle) * ring.at * (half - 6),
        y: half + Math.sin(angle) * ring.at * (half - 6),
        r: Math.max(1.6, size * 0.012 * (1.15 - ring.at * 0.6)),
        lit: 1 - ring.at * 0.55,
      });
    }
  });
  return dots;
}

function DotLayer({ size, from, to, tone, night }: { size: number; from: number; to: number; tone: HueName; night: boolean }) {
  const dots = useMemo(() => ringDots(size, from, to), [size, from, to]);
  const { hue } = usePalette();
  return (
    <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
      {dots.map((dot, i) => (
        <Circle key={i} cx={dot.x} cy={dot.y} r={dot.r} fill={night && dot.lit < 0.6 ? color.nightDot : hue[tone].base} opacity={dot.lit} />
      ))}
    </Svg>
  );
}

/**
 * The field: an inner and an outer group of dot rings. When breathing, the
 * outer rings open and close more than the inner, so the field expands and
 * contracts rather than simply growing.
 */
function DotField({ size, tone, breathe, night = false }: { size: number; tone: HueName; breathe: boolean; night?: boolean }) {
  const breath = useAnimatedValue(0);
  useEffect(() => {
    if (!breathe) {
      Animated.timing(breath, { toValue: 0, duration: motion.step, useNativeDriver: true }).start();
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breath, { toValue: 1, duration: motion.breathe * 0.8, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(breath, { toValue: 0, duration: motion.breathe * 0.8, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [breathe, breath]);
  const inner = breath.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1.04] });
  const outer = breath.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1.06] });
  const glow = breath.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] });
  return (
    <View accessible={false} style={{ width: size, height: size }}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: glow, transform: [{ scale: outer }] }]}>
        <DotLayer size={size} from={4} to={RINGS.length} tone={tone} night={night} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ scale: inner }] }]}>
        <DotLayer size={size} from={night ? 3 : 0} to={4} tone={tone} night={night} />
      </Animated.View>
    </View>
  );
}

function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((on) => live && setReduce(on))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return reduce;
}

/** Keeps the screen lit while mounted. Quietly does nothing where the device will not allow it. */
function KeepAwake() {
  useEffect(() => {
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
  }, []);
  return null;
}

const reps = (n: number) => `${n} repetition${n === 1 ? '' : 's'}`;

/** A round − or + beside the big numeral. */
function Step({ symbol, label, disabled, onPress }: { symbol: 'minus' | 'plus'; label: string; disabled: boolean; onPress: () => void }) {
  const lines = useLines();
  return (
    <Lipped
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      repeat
      onPress={() => {
        feel.select();
        onPress();
      }}
      face={color.raised}
      edge={color.hairline}
      depth={3}
      style={disabled && styles.off}
      faceStyle={[styles.step, { borderColor: lines.hairline }]}>
      <SymbolView accessible={false} name={symbol} size={20} weight="bold" tintColor={color.text} />
    </Lipped>
  );
}

/**
 * Lock in: a quiet, distraction-free session for one task. The reciter repeats
 * the passage, tapping the field once for each time through, then goes on to
 * rate it on the recite screen.
 */
export default function FocusScreen() {
  return (
    <BirdStage night>
      <Focus />
    </BirdStage>
  );
}

function Focus() {
  const { task: taskId, from } = useLocalSearchParams<{ task: string; from?: string }>();
  const { plan } = useStore();
  const lines = useLines();
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  // A recitation left playing in the reader stops as the session opens: there is no player here to stop it.
  useEffect(() => stopAudio(), []);
  // Captured once, as on the recite screen, so a plan rebuild cannot swap it out mid-session.
  const [task] = useState(() => plan.find((t) => t.id === taskId));

  const [target, setTarget] = useState(7);
  const [haptics, setHaptics] = useState(true);
  const [sheet, setSheet] = useState(false);
  const [phase, setPhase] = useState<'intro' | 'session'>('intro');
  const [count, setCount] = useState(0);
  // Active time only: pauses and time with the app in the background do not count (it pauses itself).
  const timer = useActiveClock();
  const paused = timer.state === 'paused';
  // Set once the reciter confirms ending, so the guard lets that navigation through.
  const [ended, setEnded] = useState(false);

  const running = phase === 'session' && timer.state === 'running';
  const elapsed = timer.elapsed;

  // Back gestures, the Android back button and the close button all ask first during a session.
  const disablePrevention = usePreventRemove(phase === 'session' && !ended, ({ repeat }) => {
    Alert.alert('End this session?', 'Your repetitions will not be saved.', [
      { text: 'Keep going', style: 'cancel' },
      {
        text: 'End session',
        style: 'destructive',
        onPress: () => {
          setEnded(true);
          repeat();
        },
      },
    ]);
  });

  if (!task) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.centre}>
          <Txt variant="title" center>
            This task is no longer in the plan
          </Txt>
          <Button label="Back to Today" onPress={() => router.back()} style={styles.wide} />
        </View>
      </SafeAreaView>
    );
  }

  const tone = lookOf(task).tone;
  const reached = count >= target;

  const back = () => {
    if (from === 'recite') router.replace({ pathname: '/recite', params: { task: task.id } });
    else router.back();
  };

  const begin = () => {
    timer.start();
    setCount(0);
    setPhase('session');
  };

  const tap = () => {
    if (paused) return;
    const next = count + 1;
    setCount(next);
    if (haptics) {
      if (next === target) feel.reached();
      else feel.select();
    }
    if (next === target) AccessibilityInfo.announceForAccessibility('Target reached');
  };

  const undo = () => {
    if (count === 0) return;
    if (haptics) feel.select();
    setCount(count - 1);
  };

  const togglePause = () => {
    if (haptics) (paused ? feel.start : feel.pause)();
    if (paused) timer.start();
    else timer.pause();
  };

  const finish = () => {
    if (haptics) feel.done();
    disablePrevention();
    // The session's active time goes on to the rating, where it is the recitation's measured pace.
    router.replace({ pathname: '/recite', params: { task: task.id, started: String(timer.clock.started), active: String(Math.round(timer.read())), reps: String(count) } });
  };

  const close = () => router.back(); // The guard asks before letting it through.

  if (phase === 'intro') {
    // Smaller on a short phone, so the target pill clears the Begin button.
    const figure = Math.min(width - margin.screen * 4, 300, Math.round(height * 0.32));
    return (
      <SafeAreaView style={styles.night}>
        <Stack.Screen options={{ gestureEnabled: true }} />
        <StatusBar style="light" />
        <View style={styles.nav}>
          <IconButton symbol="chevron.left" label="Back" night onPress={back} />
        </View>
        <View style={styles.introBody}>
          <Rise style={styles.figure}>
            <View style={styles.glow}>
              <Glow size={figure * 1.3} color={hue.gold.bright} strength={0.35} />
            </View>
            {/* Hudhud holding the lantern: one picture, the kit's composite pose. */}
            <Bird mood="lantern" size={figure * 0.9} ground={false} />
          </Rise>
          <Rise delay={120} style={styles.introText}>
            <Txt variant="display" tone="nightText" center accessibilityRole="header">
              Lock in
            </Txt>
            <Txt variant="voice" tone="nightText" center style={styles.introLine}>
              {mainTitle(task)}
            </Txt>
            <Txt variant="body" tone="nightMuted" center style={styles.introHelp}>
              Tap after each repetition.
            </Txt>
          </Rise>
          <Rise delay={200}>
            <Lipped
              accessibilityRole="button"
              accessibilityLabel={`Target: ${reps(target)}. Change`}
              onPress={() => {
                feel.select();
                setSheet(true);
              }}
              face={color.nightSurface}
              edge={color.nightLine}
              depth={3}
              faceStyle={[styles.targetRow, { borderColor: lines.nightLine }]}>
              <SymbolView accessible={false} name="repeat" size={14} weight="semibold" tintColor={color.nightText} />
              <Txt variant="label" tone="nightText" style={styles.bold}>
                {reps(target)}
              </Txt>
              <SymbolView accessible={false} name="chevron.right" size={11} weight="semibold" tintColor={color.nightMuted} />
            </Lipped>
          </Rise>
        </View>
        <View style={styles.footer}>
          <Button label="Begin" night onPress={begin} feedback={feel.start} />
        </View>

        <Sheet visible={sheet} title="Repetitions" message="How many times will you recite it?" onClose={() => setSheet(false)}>
          <View style={styles.stepper}>
            <Step symbol="minus" label="One fewer" disabled={target <= MIN} onPress={() => setTarget(Math.max(MIN, target - 1))} />
            <Txt
              variant="numeral"
              center
              style={styles.sheetNumeral}
              accessibilityLiveRegion="polite"
              accessibilityLabel={reps(target)}>
              {target}
            </Txt>
            <Step symbol="plus" label="One more" disabled={target >= MAX} onPress={() => setTarget(Math.min(MAX, target + 1))} />
          </View>
          <View style={styles.switchRow}>
            <Txt variant="label" style={styles.switchLabel}>
              Haptic feedback
            </Txt>
            <Switch
              accessibilityLabel="Haptic feedback"
              value={haptics}
              onValueChange={(on) => {
                setHaptics(on);
                if (on) feel.select();
              }}
              trackColor={{ true: hue.emerald.base, false: color.hairline }}
              thumbColor={color.text}
              ios_backgroundColor={color.hairline}
              // React Native's iOS Switch sets alignSelf: 'flex-start'; centre it with the label.
              style={{ alignSelf: 'center' }}
            />
          </View>
          <Button label="Done" onPress={() => setSheet(false)} />
        </Sheet>
      </SafeAreaView>
    );
  }

  const field = Math.min(width - margin.screen * 2, 360);
  return (
    <View style={styles.night}>
      <Stack.Screen options={{ gestureEnabled: false }} />
      <HideStatusBar hidden />
      <KeepAwake />
      <SafeAreaView style={styles.flex}>
        <View style={styles.sessionNav}>
          <IconButton symbol="xmark" label="End session" night onPress={close} />
          <Txt variant="micro" tone="nightMuted" accessibilityLabel={`Elapsed ${spokenClock(elapsed)}${paused ? ', paused' : ''}`}>
            {paused ? `Paused · ${clock(elapsed)}` : clock(elapsed)}
          </Txt>
          <View style={styles.navSpacer} />
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${count} of ${target} repetitions${reached ? ', target reached' : ''}`}
          accessibilityHint={paused ? 'Paused. Resume to count' : 'Counts one repetition'}
          accessibilityState={{ disabled: paused }}
          accessibilityLiveRegion="polite"
          onPress={tap}
          style={styles.tapArea}>
          <View style={[styles.fieldWrap, { width: field, height: field, opacity: paused ? 0.3 : 1 }]}>
            <DotField size={field} tone={tone} breathe={running && !reduceMotion} night />
            <View style={styles.countOver} pointerEvents="none">
              <Txt variant="numeral" tone="nightText" center style={styles.count}>
                {count}
              </Txt>
              <Txt variant="micro" tone="nightMuted" center>
                of {target}
              </Txt>
            </View>
          </View>
          <Txt variant="voice" center style={[styles.word, { color: reached ? hue[tone].bright : color.nightText }]}>
            {paused ? 'Paused' : reached ? 'Target reached' : count === 0 ? 'Begin' : 'Again'}
          </Txt>
          <Txt variant="caption" tone="nightMuted" center>
            {paused ? 'Resume to keep counting' : reached ? 'Keep going, or finish when ready' : 'Tap anywhere to count'}
          </Txt>
        </Pressable>

        <View style={styles.controls}>
          <Lipped
            accessibilityRole="button"
            accessibilityLabel="Undo last repetition"
            accessibilityState={{ disabled: count === 0 }}
            disabled={count === 0}
            onPress={undo}
            face={color.nightSurface}
            edge={color.nightLine}
            depth={3}
            style={count === 0 && styles.off}
            faceStyle={[styles.control, { borderColor: lines.nightLine }]}>
            <SymbolView accessible={false} name="arrow.uturn.backward" size={18} weight="semibold" tintColor={color.nightText} />
          </Lipped>
          <Lipped
            accessibilityRole="button"
            accessibilityLabel={paused ? 'Resume' : 'Pause'}
            onPress={togglePause}
            face={color.nightSurface}
            edge={color.nightLine}
            depth={3}
            faceStyle={[styles.control, { borderColor: lines.nightLine }]}>
            <SymbolView accessible={false} name={paused ? 'play.fill' : 'pause.fill'} size={18} weight="semibold" tintColor={color.nightText} />
          </Lipped>
          <Button
            label="Finish"
            night
            kind={reached ? 'primary' : 'outline'}
            onPress={finish}
            // `finish` gives its own feedback (the session's Done), so the press adds none.
            feedback={() => {}}
            style={styles.finish}
          />
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  night: { flex: 1, backgroundColor: color.night },
  flex: { flex: 1 },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl, gap: space.l },
  wide: { alignSelf: 'stretch' },
  nav: { height: 52, paddingHorizontal: margin.screen, justifyContent: 'center', alignItems: 'flex-start' },
  introBody: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.xl, paddingHorizontal: margin.screen },
  figure: { alignItems: 'center' },
  introText: { alignItems: 'center', gap: space.s },
  introLine: { maxWidth: 320 },
  introHelp: { maxWidth: 300, marginTop: space.xs },
  targetRow: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: control.minTouch, paddingHorizontal: space.l, borderWidth: stroke.strong },
  bold: { fontFamily: face.bold },
  glow: { position: 'absolute', top: '-15%', left: '-15%' },
  footer: { paddingHorizontal: margin.screen, paddingBottom: space.m, paddingTop: space.s },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: space.m },
  sheetNumeral: { fontSize: 120, lineHeight: 124, minWidth: 160 },
  step: { width: control.primary, height: control.primary, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', borderWidth: stroke.strong },
  off: { opacity: opacity.disabled },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    paddingHorizontal: space.l,
    borderRadius: radius.card,
    backgroundColor: color.surface,
    marginBottom: space.s,
  },
  switchLabel: { flex: 1 },
  sessionNav: { height: 52, paddingHorizontal: margin.screen, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  navSpacer: { width: 44 },
  tapArea: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.s },
  fieldWrap: { alignItems: 'center', justifyContent: 'center' },
  countOver: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  count: { fontSize: 120, lineHeight: 124 },
  word: { marginTop: space.l },
  controls: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: margin.screen, paddingBottom: space.m, paddingTop: space.s },
  control: { width: control.primary, height: control.primary, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', borderWidth: stroke.strong },
  finish: { flex: 1 },
});
