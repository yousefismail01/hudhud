import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  AppState,
  Easing,
  Pressable,
  View,
  type ImageSourcePropType,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';

import {
  type BirdGesture,
  type BirdMood,
  type BirdTransition,
  FADE,
  type Fidget,
  isPropMood,
  nextFidget,
  peekFor,
  transitionFor,
} from '@/lib/bird-director';
import { feel } from '@/ui/core';

/**
 * Hudhud, the app's helper: a hoopoe, after the hudhud in Surah An-Naml. The
 * artwork and motion table are the owner's kit (see assets/mascot/README.md);
 * one still image per pose, brought to life by how he moves between them:
 *
 * - a change of mood is a squash and stretch, the frame swapped at the
 *   smallest point (a cross-fade under Reduce Motion);
 * - a bob per mood, a blink, a three-frame wing beat;
 * - now and then, at long irregular gaps, a fidget: a tilt, a hop, a double
 *   blink, a glance, a brief neighbouring pose;
 * - a hop and a laugh when tapped, if the screen lets him be tapped;
 * - a soft shadow under his feet that shrinks as he rises.
 *
 * Everything runs on the native driver; JS only picks frames and schedules.
 * Keep it secondary to the recitation on screen.
 */
export type HudhudMood = BirdMood;

type HudhudFrame =
  | 'idle'
  | 'blink'
  | 'wave'
  | 'thinking'
  | 'encourage'
  | 'celebrate'
  | 'sleep'
  | 'fly_up'
  | 'fly_mid'
  | 'fly_down'
  | 'reciting'
  | 'listening'
  | 'surprised'
  | 'determined'
  | 'proud'
  | 'comfort'
  | 'guide'
  | 'laugh'
  | 'reading_mushaf'
  | 'lantern'
  | 'on_node';

export type GlanceDirection = 'left' | 'right' | 'up' | 'down';

export interface HudhudProps {
  mood?: HudhudMood;
  size?: number;
  /** Override iOS Reduce Motion. Omit to respect the system setting. */
  reduceMotion?: boolean;
  /** Pass null where the bird only decorates, so VoiceOver skips it. */
  accessibilityLabel?: string | null;
  style?: StyleProp<ViewStyle>;
  /** Keep still: a slow breath only, no fidgets, no taps. For a recitation in progress. */
  quiet?: boolean;
  /** Fidget now and then when nothing is happening. On by default. */
  alive?: boolean;
  /** Asked before each fidget; return false to skip it (the reciter is touching the screen or typing). */
  canFidget?: () => boolean;
  /** Where to look on a glance: usually toward the screen's primary action. Random left or right when omitted. */
  glance?: () => Promise<GlanceDirection | null>;
  /** Let the reciter tap him: a hop, a laugh, a light haptic. Off by default; leave off where he only decorates. */
  tappable?: boolean;
  /** The soft shadow under his feet: tuned for the light canvas or the dark Lock in canvas, or false where artwork grounds him. */
  ground?: 'light' | 'dark' | false;
  /** An outside lift in points (negative is up), such as a flight, so the shadow can shrink with it. */
  lift?: Animated.Value | Animated.AnimatedInterpolation<number>;
  /** A body movement to play now; change `key` to play it again. */
  cue?: { gesture: BirdGesture; key: number } | null;
}

const frames: Record<HudhudFrame, ImageSourcePropType> = {
  idle: require('../../assets/mascot/idle.png'),
  blink: require('../../assets/mascot/blink.png'),
  wave: require('../../assets/mascot/wave.png'),
  thinking: require('../../assets/mascot/thinking.png'),
  encourage: require('../../assets/mascot/encourage.png'),
  celebrate: require('../../assets/mascot/celebrate.png'),
  sleep: require('../../assets/mascot/sleep.png'),
  fly_up: require('../../assets/mascot/fly_up.png'),
  fly_mid: require('../../assets/mascot/fly_mid.png'),
  fly_down: require('../../assets/mascot/fly_down.png'),
  reciting: require('../../assets/mascot/reciting.png'),
  listening: require('../../assets/mascot/listening.png'),
  surprised: require('../../assets/mascot/surprised.png'),
  determined: require('../../assets/mascot/determined.png'),
  proud: require('../../assets/mascot/proud.png'),
  comfort: require('../../assets/mascot/comfort.png'),
  guide: require('../../assets/mascot/guide.png'),
  laugh: require('../../assets/mascot/laugh.png'),
  reading_mushaf: require('../../assets/mascot/reading_mushaf.png'),
  lantern: require('../../assets/mascot/lantern.png'),
  on_node: require('../../assets/mascot/on_node.png'),
};

/**
 * Registration for frames drawn independently, as fractions of his size. The
 * three wing frames were measured (face and crest centroids agree within 2 px
 * of 768), so they need none today; a new frame that does is corrected here,
 * never by editing the PNG.
 */
const nudge: Partial<Record<HudhudFrame, { x: number; y: number; scale?: number }>> = {};

/** The wing beat: up, mid, down, mid. Each frame holds this long. */
const WING_STEP_MS = 95;
const WING: readonly HudhudFrame[] = ['fly_up', 'fly_mid', 'fly_down', 'fly_mid'];

const motion: Record<HudhudMood, { vertical: number; rotation: number; scale: number; halfCycleMs: number }> = {
  idle: { vertical: -3, rotation: 1, scale: 1.018, halfCycleMs: 1500 },
  wave: { vertical: -5, rotation: -4, scale: 1.025, halfCycleMs: 560 },
  thinking: { vertical: -2, rotation: -5, scale: 1.01, halfCycleMs: 1200 },
  encourage: { vertical: -7, rotation: 3, scale: 1.035, halfCycleMs: 640 },
  celebrate: { vertical: -13, rotation: 6, scale: 1.06, halfCycleMs: 360 },
  sleep: { vertical: -2, rotation: -2, scale: 1.012, halfCycleMs: 1900 },
  fly: { vertical: -10, rotation: 3, scale: 1.025, halfCycleMs: 340 },
  reciting: { vertical: -2, rotation: 1, scale: 1.01, halfCycleMs: 850 },
  listening: { vertical: -2, rotation: -2, scale: 1.01, halfCycleMs: 1100 },
  surprised: { vertical: -8, rotation: 4, scale: 1.045, halfCycleMs: 450 },
  determined: { vertical: -5, rotation: 2, scale: 1.015, halfCycleMs: 700 },
  proud: { vertical: -3, rotation: -2, scale: 1.025, halfCycleMs: 1200 },
  comfort: { vertical: -2, rotation: -3, scale: 1.01, halfCycleMs: 1500 },
  guide: { vertical: -5, rotation: 4, scale: 1.02, halfCycleMs: 700 },
  laugh: { vertical: -8, rotation: 5, scale: 1.04, halfCycleMs: 500 },
  // The prop poses and the quiet mode: a slow breath, nothing that swings.
  reading: { vertical: 0, rotation: 0, scale: 1.01, halfCycleMs: 2400 },
  lantern: { vertical: 0, rotation: 0, scale: 1.01, halfCycleMs: 2400 },
  onNode: { vertical: 0, rotation: 0, scale: 1.01, halfCycleMs: 2400 },
};
const BREATH = { vertical: 0, rotation: 0, scale: 1.01, halfCycleMs: 2600 };

const restingFrame: Record<HudhudMood, HudhudFrame> = {
  idle: 'idle',
  wave: 'wave',
  thinking: 'thinking',
  encourage: 'encourage',
  celebrate: 'celebrate',
  sleep: 'sleep',
  fly: 'fly_up',
  reciting: 'reciting',
  listening: 'listening',
  surprised: 'surprised',
  determined: 'determined',
  proud: 'proud',
  comfort: 'comfort',
  guide: 'guide',
  laugh: 'laugh',
  reading: 'reading_mushaf',
  lantern: 'lantern',
  onNode: 'on_node',
};

/** Keyframes of a body movement over 0..4: crouch, rise, land, settle. */
const gestures: Record<BirdGesture, { height: number; squash: number; ms: readonly [number, number, number, number] }> = {
  hop: { height: 0.11, squash: 0.08, ms: [100, 170, 160, 240] },
  jump: { height: 0.2, squash: 0.12, ms: [120, 220, 200, 280] },
  nod: { height: 0, squash: 0.05, ms: [150, 170, 150, 200] },
};

/** Where his feet are in every frame: squash and tilt pivot here. */
const FEET = '50% 95%';

type Layers = { now: HudhudMood; before: HudhudMood | null; t: Animated.Value; key: number };
type Move = { gesture: BirdGesture; g: Animated.Value; key: number };

function runSegments(value: Animated.Value, ms: readonly number[], easings: readonly ((t: number) => number)[]) {
  return Animated.sequence(
    ms.map((duration, i) => Animated.timing(value, { toValue: i + 1, duration, easing: easings[i], useNativeDriver: true })),
  );
}

export function Hudhud({
  mood = 'idle',
  size = 120,
  reduceMotion,
  accessibilityLabel = 'Hudhud, your companion',
  style,
  quiet = false,
  alive = true,
  canFidget,
  glance,
  tappable = false,
  ground = 'light',
  lift,
  cue,
}: HudhudProps) {
  const [systemReducedMotion, setSystemReducedMotion] = useState(false);
  const reduced = reduceMotion ?? systemReducedMotion;
  const [active, setActive] = useState(AppState.currentState === 'active');

  // A brief pose of his own on top of the screen's mood: a peek or a laugh.
  const [override, setOverride] = useState<HudhudMood | null>(null);
  const [seenMood, setSeenMood] = useState(mood);
  if (seenMood !== mood) {
    setSeenMood(mood);
    setOverride(null);
  }
  const shown: HudhudMood = override ?? mood;

  // The frame being left and the frame arriving, each transition with its own clock.
  const [layers, setLayers] = useState<Layers>(() => ({ now: shown, before: null, t: new Animated.Value(4), key: 0 }));
  if (layers.now !== shown) {
    setLayers({ now: shown, before: layers.now, t: new Animated.Value(0), key: layers.key + 1 });
  }

  const [move, setMove] = useState<Move | null>(null);
  const [seenCue, setSeenCue] = useState(cue?.key ?? null);
  if ((cue?.key ?? null) !== seenCue) {
    setSeenCue(cue?.key ?? null);
    if (cue) setMove({ gesture: cue.gesture, g: new Animated.Value(0), key: (move?.key ?? 0) + 1 });
  }

  // Wing beat step, or the blink (1) for idle.
  const [beat, setBeat] = useState(0);
  const [bob] = useState(() => new Animated.Value(0));
  const [tilt] = useState(() => new Animated.Value(0));
  const [leanX] = useState(() => new Animated.Value(0));
  const [leanY] = useState(() => new Animated.Value(0));
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const taps = useRef({ count: 0, last: 0, until: 0 });

  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (live) setSystemReducedMotion(enabled);
      })
      .catch(() => {});
    const motionSub = AccessibilityInfo.addEventListener('reduceMotionChanged', setSystemReducedMotion);
    const appSub = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    const pending = timers.current;
    return () => {
      live = false;
      motionSub.remove();
      appSub.remove();
      pending.forEach(clearTimeout);
    };
  }, []);

  const later = (fn: () => void, ms: number) => {
    timers.current.push(setTimeout(fn, ms));
  };

  // The transition: anticipate, swap at the smallest point, overshoot, settle.
  const transition: BirdTransition = layers.before === null ? FADE : reduced || quiet ? FADE : transitionFor(layers.before, layers.now);
  useEffect(() => {
    if (layers.before === null) return;
    const { t, key } = layers;
    const out = Easing.out(Easing.quad);
    const animation =
      transition.kind === 'fade'
        ? Animated.timing(t, { toValue: 4, duration: 200, easing: Easing.inOut(Easing.quad), useNativeDriver: true })
        : runSegments(t, transition.ms, [Easing.in(Easing.quad), out, Easing.inOut(Easing.quad), Easing.out(Easing.back(1.6))]);
    animation.start(({ finished }) => {
      if (finished) setLayers((current) => (current.key === key ? { ...current, before: null } : current));
    });
    return () => animation.stop();
    // The transition is fixed per layers.key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers.key]);

  // A body movement: crouch, rise, land, settle. Never under Reduce Motion.
  useEffect(() => {
    if (!move || reduced) return;
    const spec = gestures[move.gesture];
    const animation = runSegments(move.g, spec.ms, [Easing.out(Easing.quad), Easing.out(Easing.quad), Easing.in(Easing.quad), Easing.out(Easing.back(2))]);
    animation.start();
    return () => animation.stop();
  }, [move, reduced]);

  // Wing beat and blink.
  const now = layers.now;
  useEffect(() => {
    if (reduced || !active || quiet) return;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let interval: ReturnType<typeof setInterval> | undefined;
    if (now === 'fly') {
      interval = setInterval(() => setBeat((b) => (b + 1) % WING.length), WING_STEP_MS);
    } else if (now === 'idle') {
      const blink = () => {
        setBeat(1);
        timeout = setTimeout(() => {
          setBeat(0);
          timeout = setTimeout(blink, 2800 + Math.random() * 3400);
        }, 150);
      };
      timeout = setTimeout(blink, 2200 + Math.random() * 2400);
    }
    return () => {
      if (interval) clearInterval(interval);
      if (timeout) clearTimeout(timeout);
      setBeat(0);
    };
  }, [now, reduced, active, quiet]);

  // The bob, or a slow breath when quiet or holding a prop.
  const bobSpec = quiet ? BREATH : motion[now];
  useEffect(() => {
    bob.stopAnimation();
    bob.setValue(0);
    if (reduced || !active) return;
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: bobSpec.halfCycleMs, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: bobSpec.halfCycleMs, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [bob, bobSpec, reduced, active]);

  // Idle life: long, irregular gaps; nothing while quiet, backgrounded or busy.
  const fidgetGate = useRef(canFidget);
  const glanceRef = useRef(glance);
  useEffect(() => {
    fidgetGate.current = canFidget;
    glanceRef.current = glance;
  });
  useEffect(() => {
    if (!alive || quiet || !active || override !== null) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last: Fidget | null = null;
    const lean = (rotate: number, x: number, y: number, hold: number) => {
      Animated.sequence([
        Animated.parallel([
          Animated.timing(tilt, { toValue: rotate, duration: 280, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.timing(leanX, { toValue: x, duration: 280, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.timing(leanY, { toValue: y, duration: 280, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        ]),
        Animated.delay(hold),
        Animated.parallel([
          Animated.timing(tilt, { toValue: 0, duration: 360, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(leanX, { toValue: 0, duration: 360, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(leanY, { toValue: 0, duration: 360, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        ]),
      ]).start();
    };
    const play = (fidget: Fidget) => {
      if (fidget === 'tilt') {
        lean((Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 3), 0, 0, 700 + Math.random() * 500);
      } else if (fidget === 'hop') {
        setMove((m) => ({ gesture: 'hop', g: new Animated.Value(0), key: (m?.key ?? 0) + 1 }));
      } else if (fidget === 'doubleBlink') {
        setBeat(1);
        later(() => setBeat(0), 110);
        later(() => setBeat(1), 230);
        later(() => setBeat(0), 340);
      } else if (fidget === 'glance') {
        const look = glanceRef.current?.() ?? Promise.resolve(null);
        look
          .catch(() => null)
          .then((dir) => {
            if (!live) return;
            const d = dir ?? (Math.random() < 0.5 ? 'left' : 'right');
            const hold = 1100 + Math.random() * 700;
            if (d === 'right') lean(5, size * 0.03, 0, hold);
            else if (d === 'left') lean(-5, -size * 0.03, 0, hold);
            else if (d === 'down') lean(6, size * 0.01, size * 0.015, hold);
            else lean(-6, 0, -size * 0.012, hold);
          });
      } else {
        const peek = peekFor(mood, Math.random);
        if (peek) {
          setOverride(peek);
          later(() => setOverride(null), 1300 + Math.random() * 800);
        }
      }
    };
    const schedule = (wait: number) => {
      timer = setTimeout(() => {
        if (!live) return;
        if (fidgetGate.current && !fidgetGate.current()) {
          schedule(3000 + Math.random() * 3000);
          return;
        }
        const next = nextFidget(mood, last, Math.random);
        if (!next) return;
        // Under Reduce Motion only the fidgets that are a change of picture remain.
        const allowed = !reduced || next.fidget === 'peek' || next.fidget === 'doubleBlink';
        if (allowed) {
          last = next.fidget;
          play(next.fidget);
        }
        schedule(next.wait);
      }, wait);
    };
    const first = nextFidget(mood, null, Math.random);
    if (first) schedule(4000 + Math.random() * 5000);
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [mood, alive, quiet, active, override, reduced, size, tilt, leanX, leanY]);

  const canTap = tappable && !quiet && !isPropMood(mood);
  const onTap = () => {
    const time = Date.now();
    const t = taps.current;
    if (time < t.until) return;
    feel.press();
    t.count = time - t.last < 1200 ? t.count + 1 : 1;
    t.last = time;
    if (t.count >= 3) {
      t.count = 0;
      t.until = time + 2200;
      setOverride('surprised');
      setMove((m) => ({ gesture: 'jump', g: new Animated.Value(0), key: (m?.key ?? 0) + 1 }));
      later(() => setOverride(null), 1500);
    } else {
      setOverride('laugh');
      setMove((m) => ({ gesture: 'hop', g: new Animated.Value(0), key: (m?.key ?? 0) + 1 }));
      later(() => setOverride((o) => (o === 'laugh' ? null : o)), 900);
    }
  };

  // ---- Drawing. All interpolations hang off native-driven values. ----
  const { t } = layers;
  const tr = transition;
  const sizeOf = (n: number) => n * size;
  const transitionY = useMemo(
    () => t.interpolate({ inputRange: [0, 1, 2, 3, 4], outputRange: [0, 0, -sizeOf(tr.lift), 0, 0] }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, tr, size],
  );
  const transitionSy = t.interpolate({ inputRange: [0, 1, 2, 3, 4], outputRange: [1, 1 - tr.squash, 1 + tr.stretch, 1 - tr.stretch * 0.35, 1] });
  const transitionSx = t.interpolate({ inputRange: [0, 1, 2, 3, 4], outputRange: [1, 1 + tr.squash * 0.6, 1 - tr.stretch * 0.5, 1 + tr.stretch * 0.2, 1] });

  const g = move && !reduced ? move.g : null;
  const spec = gestures[move?.gesture ?? 'hop'];
  const gestureY = useMemo(
    () => (g ? g.interpolate({ inputRange: [0, 1, 2, 3, 4], outputRange: [0, 0, -spec.height * size, 0, 0], extrapolate: 'clamp' }) : new Animated.Value(0)),
    [g, spec, size],
  );
  const gestureSy = g ? g.interpolate({ inputRange: [0, 1, 2, 3, 4], outputRange: [1, 1 - spec.squash, 1 + spec.squash * 0.6, 1 - spec.squash * 0.7, 1] }) : 1;
  const gestureSx = g ? g.interpolate({ inputRange: [0, 1, 2, 3, 4], outputRange: [1, 1 + spec.squash * 0.6, 1 - spec.squash * 0.4, 1 + spec.squash * 0.5, 1] }) : 1;

  const bobY = useMemo(() => bob.interpolate({ inputRange: [0, 1], outputRange: [0, bobSpec.vertical] }), [bob, bobSpec]);

  // The shadow reads every lift at once: his own jumps, his bob and any flight.
  const liftTotal = useMemo(() => {
    let sum: Animated.AnimatedAddition = Animated.add(transitionY, gestureY);
    sum = Animated.add(sum, bobY);
    if (lift) sum = Animated.add(sum, lift);
    return sum;
  }, [transitionY, gestureY, bobY, lift]);
  const showShadow = ground !== false && !isPropMood(now);

  const beforeOpacity =
    layers.before === null ? 0 : tr.kind === 'fade' ? t.interpolate({ inputRange: [0, 4], outputRange: [1, 0] }) : t.interpolate({ inputRange: [0, 0.999, 1, 4], outputRange: [1, 1, 0, 0] });
  const nowOpacity = layers.before === null || tr.kind === 'fade' ? 1 : t.interpolate({ inputRange: [0, 0.999, 1, 4], outputRange: [0, 0, 1, 1] });

  const frameOf = (m: HudhudMood, step: number): HudhudFrame => {
    if (reduced || quiet) return restingFrame[m];
    if (m === 'fly') return WING[step % WING.length];
    if (m === 'idle' && step === 1) return 'blink';
    return restingFrame[m];
  };
  const image = (f: HudhudFrame, opacity: number | Animated.AnimatedInterpolation<number>) => {
    const n = nudge[f];
    return (
      <Animated.Image
        key={f === 'blink' ? 'idle' : WING.includes(f) ? 'fly' : f}
        source={frames[f]}
        resizeMode="contain"
        style={{
          position: 'absolute',
          width: size,
          height: size,
          opacity,
          transform: n ? [{ translateX: n.x * size }, { translateY: n.y * size }, { scale: n.scale ?? 1 }] : undefined,
        }}
      />
    );
  };

  const a11y = accessibilityLabel !== null;
  const body = (
    <Animated.View style={{ width: size, height: size, transform: [{ translateY: gestureY }, { translateY: transitionY }] }}>
      <Animated.View
        style={{
          width: size,
          height: size,
          transformOrigin: FEET,
          transform: [{ scaleX: Animated.multiply(transitionSx, gestureSx) }, { scaleY: Animated.multiply(transitionSy, gestureSy) }],
        }}>
        <Animated.View
          style={{
            width: size,
            height: size,
            transformOrigin: FEET,
            transform: [
              { translateX: leanX },
              { translateY: leanY },
              { rotate: tilt.interpolate({ inputRange: [-180, 180], outputRange: ['-180deg', '180deg'] }) },
            ],
          }}>
          <Animated.View
            style={{
              width: size,
              height: size,
              transformOrigin: FEET,
              transform: [
                { translateY: bobY },
                { rotate: bob.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${bobSpec.rotation}deg`] }) },
                { scale: bob.interpolate({ inputRange: [0, 1], outputRange: [1, bobSpec.scale] }) },
              ],
            }}>
            {image(frameOf(now, beat), nowOpacity)}
            {layers.before !== null ? image(frameOf(layers.before, 0), beforeOpacity) : null}
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );

  return (
    <View
      pointerEvents={canTap ? 'box-none' : 'none'}
      accessible={!canTap && a11y}
      accessibilityRole={!canTap && a11y ? 'image' : undefined}
      accessibilityLabel={!canTap ? (accessibilityLabel ?? undefined) : undefined}
      style={[{ width: size, height: size }, style]}>
      {showShadow ? <Shadow size={size} tone={ground === 'dark' ? 'dark' : 'light'} lift={liftTotal} /> : null}
      {body}
      {canTap ? (
        <Pressable
          onPress={onTap}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel ?? 'Hudhud'}
          accessibilityHint="Says hello"
          // Only his body: the transparent corners of the frame stay open to whatever is beneath.
          style={{ position: 'absolute', left: size * 0.2, top: size * 0.15, width: size * 0.6, height: size * 0.78 }}
        />
      ) : null}
    </View>
  );
}

/** A soft ellipse under his feet that shrinks and fades as he rises. */
function Shadow({ size, tone, lift }: { size: number; tone: 'light' | 'dark'; lift: Animated.AnimatedNode & Animated.AnimatedAddition }) {
  const high = -size * 0.5;
  const scale = lift.interpolate({ inputRange: [high, 0], outputRange: [0.45, 1], extrapolate: 'clamp' });
  const opacity = lift.interpolate({ inputRange: [high, 0], outputRange: [0.25, 1], extrapolate: 'clamp' });
  const w = size * 0.56;
  const h = size * 0.11;
  const id = tone === 'dark' ? 'hudhudShadowDark' : 'hudhudShadowLight';
  return (
    <Animated.View
      pointerEvents="none"
      style={{ position: 'absolute', left: size * 0.5 - w / 2, top: size * 0.945 - h / 2, width: w, height: h, opacity, transform: [{ scale }] }}>
      <Svg width={w} height={h}>
        <Defs>
          <RadialGradient id={id} cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0" stopColor={tone === 'dark' ? '#000000' : '#2A2140'} stopOpacity={tone === 'dark' ? 0.6 : 0.2} />
            <Stop offset="0.6" stopColor={tone === 'dark' ? '#000000' : '#2A2140'} stopOpacity={tone === 'dark' ? 0.32 : 0.1} />
            <Stop offset="1" stopColor={tone === 'dark' ? '#000000' : '#2A2140'} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
}
