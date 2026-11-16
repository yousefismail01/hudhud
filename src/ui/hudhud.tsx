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
 * artwork is the owner's kit (see assets/mascot/README.md): one still image
 * per pose plus a few in-between frames, brought to life by how he moves:
 *
 * - a change of mood is a squash and stretch, the frame swapped at the
 *   smallest point (a cross-fade under Reduce Motion);
 * - a joyful change (celebrate, surprised), a tap or a landing is a real hop
 *   through the crouch and jump frames;
 * - a bob per mood, a four-frame blink, a three-frame wing beat, a waving wing;
 * - now and then, at long irregular gaps, a fidget: a tilt, a hop, a double
 *   blink, a look toward the screen's primary action, a brief neighbouring pose;
 * - a soft shadow under his feet that shrinks as he rises.
 *
 * Everything moves on the native driver; JS only picks frames and schedules.
 * Keep it secondary to the recitation on screen.
 */
export type HudhudMood = BirdMood;

export type HudhudFrame =
  | 'idle'
  | 'blink_half'
  | 'blink'
  | 'wave_low'
  | 'wave_mid'
  | 'wave'
  | 'wave_high'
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
  | 'crouch'
  | 'jump'
  | 'look_left'
  | 'look_right'
  | 'look_up'
  | 'reading_mushaf'
  | 'lantern'
  | 'on_node';

export type GlanceDirection = 'left' | 'right' | 'up' | 'down';
/** A body gesture, or one of his small face moves. */
export type HudhudCue = BirdGesture | 'blink' | 'lookLeft' | 'lookRight' | 'lookUp';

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
  /** A movement to play now; change `key` to play it again. */
  cue?: { gesture: HudhudCue; key: number } | null;
  /** Called once, when his first frame has loaded and is on screen. */
  onReady?: () => void;
  /** Show this one frame and nothing else (the review bench steps through the frames with it). */
  frame?: HudhudFrame;
  /** Stretch every duration by this factor, to study the frames (the review bench uses it). */
  slow?: number;
}

export const HUDHUD_FRAMES: Record<HudhudFrame, ImageSourcePropType> = {
  idle: require('../../assets/mascot/idle.png'),
  blink_half: require('../../assets/mascot/blink_half.png'),
  blink: require('../../assets/mascot/blink.png'),
  wave_low: require('../../assets/mascot/wave_low.png'),
  wave_mid: require('../../assets/mascot/wave_mid.png'),
  wave: require('../../assets/mascot/wave.png'),
  wave_high: require('../../assets/mascot/wave_high.png'),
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
  crouch: require('../../assets/mascot/crouch.png'),
  jump: require('../../assets/mascot/jump.png'),
  look_left: require('../../assets/mascot/look_left.png'),
  look_right: require('../../assets/mascot/look_right.png'),
  look_up: require('../../assets/mascot/look_up.png'),
  reading_mushaf: require('../../assets/mascot/reading_mushaf.png'),
  lantern: require('../../assets/mascot/lantern.png'),
  on_node: require('../../assets/mascot/on_node.png'),
};
const frames = HUDHUD_FRAMES;

/** The baseline: his feet end at y = 640 of the 768 canvas in the standing frames. */
const FEET_Y = 0.835;
const FEET = `50% ${FEET_Y * 100}%`;

/**
 * Registration for frames drawn independently, as fractions of his size,
 * measured against their neighbours (face and crest centroids, feet bottoms):
 * - wave_mid was drawn at the idle scale, about 5% smaller than the other wave
 *   frames and a little low and right of them;
 * - crouch ends 28 px of 768 above the baseline (the pack's 46 px of 1254).
 * The wing, blink and look frames agree within 2 px and need nothing. The jump
 * is airborne on purpose: its built-in lift is subtracted from the hop.
 */
const nudge: Partial<Record<HudhudFrame, { x: number; y: number; scale: number }>> = {
  wave_mid: { x: -5 / 768, y: -3 / 768, scale: 1.052 },
  crouch: { x: 0, y: 28 / 768, scale: 1 },
};
const JUMP_LIFT = 28 / 768;

/** The wing beat: up, mid, down, mid. */
const WING: readonly HudhudFrame[] = ['fly_up', 'fly_mid', 'fly_down', 'fly_mid'];
const WING_STEP_MS = 95;
/** The wave: the wing swings low, mid, up, high and back. */
const WAVE: readonly HudhudFrame[] = ['wave_low', 'wave_mid', 'wave', 'wave_high', 'wave', 'wave_mid'];
const WAVE_STEP_MS = 115;
/** Frames loaded ahead of need (see `warm`). */
const WARM: readonly HudhudFrame[] = ['fly_up', 'fly_mid', 'fly_down', 'blink_half', 'blink'];

const motion: Record<HudhudMood, { vertical: number; rotation: number; scale: number; halfCycleMs: number }> = {
  idle: { vertical: -3, rotation: 1, scale: 1.018, halfCycleMs: 1500 },
  // The wing does the waving now; the body only sways a little.
  wave: { vertical: -3, rotation: -1.5, scale: 1.015, halfCycleMs: 690 },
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
  // The prop poses: a slow breath, nothing that swings the prop.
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

/**
 * A body movement over 0..4: crouch, rise, fall, settle. `hop` and `jump` go
 * through the crouch and jump frames (so the frame carries the squash and the
 * transform only adds a little); `land` is the impact after a flight.
 */
type Gesture = BirdGesture | 'land';
const gestures: Record<Gesture, { height: number; squash: number; ms: readonly [number, number, number, number]; flipbook: 'hop' | 'land' | null }> = {
  hop: { height: 0.12, squash: 0.03, ms: [120, 170, 160, 230], flipbook: 'hop' },
  jump: { height: 0.22, squash: 0.04, ms: [130, 220, 210, 260], flipbook: 'hop' },
  nod: { height: 0, squash: 0.05, ms: [150, 170, 150, 200], flipbook: null },
  land: { height: 0.05, squash: 0.05, ms: [80, 150, 140, 200], flipbook: 'land' },
};

/**
 * Two image elements stay mounted and take turns: `slot` shows `now`, the
 * other holds `other` (the pose being left during a transition, hidden after).
 * A new element would draw nothing until its image loads; a mounted one keeps
 * its old picture until the new one is ready, so he never blinks out.
 */
type Layers = { now: HudhudMood; before: HudhudMood | null; t: Animated.Value; key: number; slot: 0 | 1; other: HudhudMood };
type Move = { gesture: Gesture; g: Animated.Value; key: number };

function runSegments(value: Animated.Value, ms: readonly number[], easings: readonly ((t: number) => number)[], slow: number) {
  return Animated.sequence(
    ms.map((duration, i) => Animated.timing(value, { toValue: i + 1, duration: duration * slow, easing: easings[i], useNativeDriver: true })),
  );
}

/** Step opacity: 1 inside the windows (in gesture time 0..4), 0 elsewhere. */
function windows(g: Animated.Value, spans: readonly [number, number][]) {
  const input: number[] = [-1];
  const output: number[] = [0];
  for (const [a, b] of spans) {
    if (a <= 0) {
      output[0] = 1;
    } else {
      input.push(a - 0.0001, a);
      output.push(0, 1);
    }
    input.push(b - 0.0001, b);
    output.push(1, 0);
  }
  input.push(5);
  output.push(0);
  return g.interpolate({ inputRange: input, outputRange: output, extrapolate: 'clamp' });
}
const CROUCH_SPANS: Record<'hop' | 'land', [number, number][]> = {
  hop: [
    [0, 1.25],
    [2.85, 3.5],
  ],
  land: [[0, 1.1]],
};
const JUMP_SPANS: [number, number][] = [[1.25, 2.85]];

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
  slow = 1,
  frame,
  onReady,
}: HudhudProps) {
  const [systemReducedMotion, setSystemReducedMotion] = useState(false);
  const reduced = reduceMotion ?? systemReducedMotion;
  const still = reduced || quiet;
  const [active, setActive] = useState(AppState.currentState === 'active');

  // A brief pose of his own on top of the screen's mood: a peek, a laugh.
  const [override, setOverride] = useState<HudhudMood | null>(null);
  const [seenMood, setSeenMood] = useState(mood);
  if (seenMood !== mood) {
    setSeenMood(mood);
    setOverride(null);
  }
  const shown: HudhudMood = override ?? mood;

  const [move, setMove] = useState<Move | null>(null);
  const play = (gesture: Gesture) => setMove((m) => ({ gesture, g: new Animated.Value(0), key: (m?.key ?? 0) + 1 }));

  // A gesture asked for by the screen (through the director).
  const [seenCue, setSeenCue] = useState(cue?.key ?? null);
  let cueNow: Gesture | null = null;
  if ((cue?.key ?? null) !== seenCue) {
    setSeenCue(cue?.key ?? null);
    if (cue && !still && (cue.gesture === 'hop' || cue.gesture === 'jump' || cue.gesture === 'nod')) {
      cueNow = cue.gesture;
      setMove({ gesture: cue.gesture, g: new Animated.Value(0), key: (move?.key ?? 0) + 1 });
    }
  }

  // The frame being left and the frame arriving, each transition with its own clock.
  const [layers, setLayers] = useState<Layers>(() => ({ now: shown, before: null, t: new Animated.Value(4), key: 0, slot: 0, other: shown }));
  if (layers.now !== shown) {
    const kind = transitionFor(layers.now, shown).kind;
    if (!still && (cueNow === 'hop' || cueNow === 'jump')) {
      // The hop's crouch frame covers the swap: a cut, no second squash.
      setLayers({ ...layers, now: shown, before: null, t: new Animated.Value(4), key: layers.key + 1 });
    } else if (!still && (kind === 'big' || kind === 'land')) {
      // Joy and landings are a real hop through the crouch (and jump) frames.
      setLayers({ ...layers, now: shown, before: null, t: new Animated.Value(4), key: layers.key + 1 });
      setMove({ gesture: kind === 'big' ? 'jump' : 'land', g: new Animated.Value(0), key: (move?.key ?? 0) + 1 });
    } else {
      setLayers({ now: shown, before: layers.now, t: new Animated.Value(0), key: layers.key + 1, slot: layers.slot === 0 ? 1 : 0, other: layers.now });
    }
  }

  // Cycles and swaps of the current pose: the wing beat, the wave, the blink, a look.
  const [beat, setBeat] = useState(0);
  const [blink, setBlink] = useState<0 | 1 | 2>(0);
  const [look, setLook] = useState<HudhudFrame | null>(null);
  const [bob] = useState(() => new Animated.Value(0));
  const [tilt] = useState(() => new Animated.Value(0));
  const [leanX] = useState(() => new Animated.Value(0));
  const [leanY] = useState(() => new Animated.Value(0));
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  // For a moment after he appears, the frames his movements need are loaded
  // out of sight, so the first wing beat or crouch is already in the cache.
  const [warm, setWarm] = useState(true);
  useEffect(() => {
    const done = setTimeout(() => setWarm(false), 1500);
    return () => clearTimeout(done);
  }, []);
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
    timers.current.push(setTimeout(fn, ms * slow));
  };
  /** Half, closed, half, open: about a fifth of a second. */
  const blinkOnce = (after = 0) => {
    later(() => setBlink(1), after);
    later(() => setBlink(2), after + 50);
    later(() => setBlink(1), after + 140);
    later(() => setBlink(0), after + 190);
  };

  // Face cues: a blink or a look, asked for by the screen.
  const faceCue = cue && (cue.gesture === 'blink' || cue.gesture.startsWith('look')) ? cue : null;
  useEffect(() => {
    if (!faceCue) return;
    if (faceCue.gesture === 'blink') {
      blinkOnce(0);
      return;
    }
    const pose: HudhudFrame = faceCue.gesture === 'lookLeft' ? 'look_left' : faceCue.gesture === 'lookRight' ? 'look_right' : 'look_up';
    later(() => setLook(pose), 0);
    later(() => setLook(null), 1400);
    // Keyed by the cue alone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [faceCue?.key]);

  // The transition: anticipate, swap at the smallest point, overshoot, settle.
  const transition: BirdTransition = layers.before === null || still ? FADE : transitionFor(layers.before, layers.now);
  useEffect(() => {
    if (layers.before === null) return;
    const { t, key } = layers;
    const animation =
      transition.kind === 'fade'
        ? Animated.timing(t, { toValue: 4, duration: 200 * slow, easing: Easing.inOut(Easing.quad), useNativeDriver: true })
        : runSegments(t, transition.ms, [Easing.in(Easing.quad), Easing.out(Easing.quad), Easing.inOut(Easing.quad), Easing.out(Easing.back(1.6))], slow);
    animation.start(({ finished }) => {
      if (finished) setLayers((current) => (current.key === key ? { ...current, before: null } : current));
    });
    return () => animation.stop();
    // The transition is fixed per layers.key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers.key]);

  // A body movement. Never under Reduce Motion.
  useEffect(() => {
    if (!move || reduced) return;
    const spec = gestures[move.gesture];
    const key = move.key;
    const animation = runSegments(
      move.g,
      spec.ms,
      [Easing.out(Easing.quad), Easing.out(Easing.quad), Easing.in(Easing.quad), Easing.out(Easing.back(2))],
      slow,
    );
    animation.start(({ finished }) => {
      if (finished) setMove((m) => (m?.key === key ? null : m));
    });
    return () => animation.stop();
  }, [move, reduced, slow]);

  // Wing beat, wave and the blink.
  const now = layers.now;
  useEffect(() => {
    if (still || !active) return;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let interval: ReturnType<typeof setInterval> | undefined;
    if (now === 'fly') {
      interval = setInterval(() => setBeat((b) => (b + 1) % WING.length), WING_STEP_MS * slow);
    } else if (now === 'wave') {
      interval = setInterval(() => setBeat((b) => (b + 1) % WAVE.length), WAVE_STEP_MS * slow);
    } else if (now === 'idle') {
      const next = () => {
        timeout = setTimeout(
          () => {
            setBlink(1);
            timeout = setTimeout(() => {
              setBlink(2);
              timeout = setTimeout(() => {
                setBlink(1);
                timeout = setTimeout(() => {
                  setBlink(0);
                  next();
                }, 50 * slow);
              }, 90 * slow);
            }, 50 * slow);
          },
          (2800 + Math.random() * 3600) * slow,
        );
      };
      next();
    }
    return () => {
      if (interval) clearInterval(interval);
      if (timeout) clearTimeout(timeout);
      setBeat(0);
      setBlink(0);
    };
  }, [now, still, active, slow]);

  // The bob, or a slow breath when quiet or holding a prop.
  const bobSpec = quiet ? BREATH : motion[now];
  useEffect(() => {
    bob.stopAnimation();
    bob.setValue(0);
    if (reduced || !active) return;
    const half = bobSpec.halfCycleMs * slow;
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: half, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: half, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [bob, bobSpec, reduced, active, slow]);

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
    const ease = (toValue: number, value: Animated.Value, duration: number) =>
      Animated.timing(value, { toValue, duration: duration * slow, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
    const lean = (rotate: number, x: number, y: number, hold: number) => {
      Animated.sequence([
        Animated.parallel([ease(rotate, tilt, 280), ease(x, leanX, 280), ease(y, leanY, 280)]),
        Animated.delay(hold * slow),
        Animated.parallel([ease(0, tilt, 360), ease(0, leanX, 360), ease(0, leanY, 360)]),
      ]).start();
    };
    const act = (fidget: Fidget) => {
      if (fidget === 'tilt') {
        lean((Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 3), 0, 0, 700 + Math.random() * 500);
      } else if (fidget === 'hop') {
        play('hop');
      } else if (fidget === 'doubleBlink') {
        blinkOnce(0);
        blinkOnce(300);
      } else if (fidget === 'glance') {
        const ask = glanceRef.current?.() ?? Promise.resolve(null);
        ask
          .catch(() => null)
          .then((dir) => {
            if (!live) return;
            const d: GlanceDirection = dir ?? (Math.random() < 0.5 ? 'left' : 'right');
            const hold = 1200 + Math.random() * 700;
            if (mood === 'idle' && d !== 'down') {
              // He has drawn looks: turn the head, lean only a touch.
              setLook(d === 'left' ? 'look_left' : d === 'right' ? 'look_right' : 'look_up');
              later(() => setLook(null), hold);
              if (!reduced) lean(d === 'left' ? -2 : d === 'right' ? 2 : -1.5, 0, 0, hold - 280);
            } else if (!reduced) {
              if (d === 'right') lean(5, size * 0.03, 0, hold);
              else if (d === 'left') lean(-5, -size * 0.03, 0, hold);
              else if (d === 'down') lean(6, size * 0.01, size * 0.015, hold);
              else lean(-6, 0, -size * 0.012, hold);
            }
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
        const allowed = !reduced || next.fidget === 'peek' || next.fidget === 'doubleBlink' || next.fidget === 'glance';
        if (allowed) {
          last = next.fidget;
          act(next.fidget);
        }
        schedule(next.wait);
      }, wait * slow);
    };
    if (nextFidget(mood, null, Math.random)) schedule(4000 + Math.random() * 5000);
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
    // `later`, `play` and `blinkOnce` only touch refs and setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mood, alive, quiet, active, override, reduced, size, tilt, leanX, leanY, slow]);

  const canTap = tappable && !quiet && !isPropMood(mood);
  const onTap = () => {
    const time = Date.now();
    const t = taps.current;
    if (time < t.until) return;
    feel.press();
    t.count = time - t.last < 1200 ? t.count + 1 : 1;
    t.last = time;
    const triple = t.count >= 3;
    const gesture: Gesture = triple ? 'jump' : 'hop';
    const reaction: HudhudMood = triple ? 'surprised' : 'laugh';
    if (triple) {
      t.count = 0;
      t.until = time + 2200 * slow;
    }
    if (reduced) {
      setOverride(reaction);
    } else {
      // Up through the crouch and jump frames, and he lands laughing: the swap hides behind the landing crouch.
      play(gesture);
      const spec = gestures[gesture];
      later(() => setOverride(reaction), spec.ms[0] + spec.ms[1] + spec.ms[2] + 20);
    }
    later(() => setOverride((o) => (o === reaction ? null : o)), triple ? 1900 : 1300);
  };

  // ---- Drawing. All interpolations hang off native-driven values. ----
  const { t } = layers;
  const tr = transition;
  const transitionY = useMemo(
    () => t.interpolate({ inputRange: [0, 1, 2, 3, 4], outputRange: [0, 0, -size * tr.lift, 0, 0] }),
    [t, tr, size],
  );
  const transitionSy = t.interpolate({ inputRange: [0, 1, 2, 3, 4], outputRange: [1, 1 - tr.squash, 1 + tr.stretch, 1 - tr.stretch * 0.35, 1] });
  const transitionSx = t.interpolate({ inputRange: [0, 1, 2, 3, 4], outputRange: [1, 1 + tr.squash * 0.6, 1 - tr.stretch * 0.5, 1 + tr.stretch * 0.2, 1] });

  const g = move && !reduced ? move.g : null;
  const spec = gestures[move?.gesture ?? 'hop'];
  const flipbook = g ? spec.flipbook : null;
  // The jump frame is already airborne; the transform adds only the rest.
  const peak = (spec.height - (flipbook === 'hop' ? JUMP_LIFT : 0)) * size;
  const gestureY = useMemo(
    () => (g ? g.interpolate({ inputRange: [0, 1, 2, 3, 4], outputRange: [0, 0, -peak, 0, 0], extrapolate: 'clamp' }) : new Animated.Value(0)),
    [g, peak],
  );
  const gestureSy = g ? g.interpolate({ inputRange: [0, 1, 2, 3, 4], outputRange: [1, 1 - spec.squash, 1 + spec.squash * 0.6, 1 - spec.squash * 0.7, 1] }) : 1;
  const gestureSx = g ? g.interpolate({ inputRange: [0, 1, 2, 3, 4], outputRange: [1, 1 + spec.squash * 0.6, 1 - spec.squash * 0.4, 1 + spec.squash * 0.5, 1] }) : 1;
  const crouchOpacity = useMemo(() => (g && flipbook ? windows(g, CROUCH_SPANS[flipbook]) : null), [g, flipbook]);
  const jumpOpacity = useMemo(() => (g && flipbook === 'hop' ? windows(g, JUMP_SPANS) : null), [g, flipbook]);
  const poseOpacity = useMemo(() => {
    if (!crouchOpacity) return null;
    const covered = jumpOpacity ? Animated.add(crouchOpacity, jumpOpacity) : crouchOpacity;
    return covered.interpolate({ inputRange: [0, 1], outputRange: [1, 0], extrapolate: 'clamp' });
  }, [crouchOpacity, jumpOpacity]);

  const bobY = useMemo(() => bob.interpolate({ inputRange: [0, 1], outputRange: [0, bobSpec.vertical] }), [bob, bobSpec]);

  // The shadow reads every lift at once: his jumps (and the jump frame's own), his bob, any flight.
  const liftTotal = useMemo(() => {
    let sum = Animated.add(Animated.add(transitionY, gestureY), bobY);
    if (jumpOpacity) sum = Animated.add(sum, Animated.multiply(jumpOpacity, -JUMP_LIFT * size));
    if (lift) sum = Animated.add(sum, lift);
    return sum;
  }, [transitionY, gestureY, bobY, jumpOpacity, size, lift]);
  const showShadow = ground !== false && !isPropMood(now);

  const fadeOut = tr.kind === 'fade';
  const beforeOpacity =
    layers.before === null ? 0 : fadeOut ? t.interpolate({ inputRange: [0, 4], outputRange: [1, 0] }) : t.interpolate({ inputRange: [0, 0.999, 1, 4], outputRange: [1, 1, 0, 0] });
  const nowOpacity =
    layers.before === null ? 1 : fadeOut ? t.interpolate({ inputRange: [0, 4], outputRange: [0, 1] }) : t.interpolate({ inputRange: [0, 0.999, 1, 4], outputRange: [0, 0, 1, 1] });

  const currentFrame = (m: HudhudMood): HudhudFrame => {
    if (frame) return frame;
    if (m === 'idle' && look) return look;
    if (still) return m === 'idle' && blink ? (blink === 2 ? 'blink' : 'blink_half') : restingFrame[m];
    if (m === 'fly') return WING[beat % WING.length];
    if (m === 'wave') return WAVE[beat % WAVE.length];
    if (m === 'idle' && blink) return blink === 2 ? 'blink' : 'blink_half';
    return restingFrame[m];
  };
  const image = (f: HudhudFrame, slot: string, opacity: number | Animated.AnimatedInterpolation<number> | Animated.AnimatedNode, onLoad?: () => void) => {
    const n = nudge[f];
    return (
      <Animated.Image
        key={slot}
        onLoad={onLoad}
        source={frames[f]}
        resizeMode="contain"
        style={{
          position: 'absolute',
          width: size,
          height: size,
          opacity: opacity as number,
          transformOrigin: FEET,
          // Always three entries: a transform that disappears on a frame swap is diffed to null.
          transform: [{ translateX: (n?.x ?? 0) * size }, { translateY: (n?.y ?? 0) * size }, { scale: n?.scale ?? 1 }],
        }}
      />
    );
  };
  const canHop = !reduced && !quiet && !isPropMood(now);
  const [announced, setAnnounced] = useState(false);
  const announce = announced
    ? undefined
    : () => {
        setAnnounced(true);
        onReady?.();
      };
  const nowOpacityFinal = poseOpacity ? (typeof nowOpacity === 'number' ? poseOpacity : Animated.multiply(nowOpacity, poseOpacity)) : nowOpacity;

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
            {([0, 1] as const).map((i) =>
              i === layers.slot
                ? image(currentFrame(now), `slot${i}`, nowOpacityFinal, announce)
                : image(restingFrame[layers.other], `slot${i}`, beforeOpacity),
            )}
            {warm && !reduced ? WARM.map((f) => image(f, `warm-${f}`, 0)) : null}
            {/* Mounted while he can hop, so the first crouch is never an empty frame. */}
            {canHop ? image('crouch', 'crouch', crouchOpacity ?? 0) : null}
            {canHop ? image('jump', 'jump', jumpOpacity ?? 0) : null}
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
          // Only his body: the transparent margins of the frame stay open to whatever is beneath.
          style={{ position: 'absolute', left: size * 0.26, top: size * 0.17, width: size * 0.5, height: size * 0.68 }}
        />
      ) : null}
    </View>
  );
}

/** A soft ellipse under his feet that shrinks and fades as he rises. */
function Shadow({ size, tone, lift }: { size: number; tone: 'light' | 'dark'; lift: Animated.AnimatedAddition }) {
  const high = -size * 0.45;
  const scale = lift.interpolate({ inputRange: [high, 0], outputRange: [0.5, 1], extrapolate: 'clamp' });
  const opacity = lift.interpolate({ inputRange: [high, 0], outputRange: [0.25, 1], extrapolate: 'clamp' });
  const w = size * 0.5;
  const h = size * 0.09;
  const id = tone === 'dark' ? 'hudhudShadowDark' : 'hudhudShadowLight';
  const ink = tone === 'dark' ? '#000000' : '#2A2140';
  return (
    <Animated.View
      pointerEvents="none"
      style={{ position: 'absolute', left: size * 0.5 - w / 2, top: size * FEET_Y - h * 0.55, width: w, height: h, opacity, transform: [{ scale }] }}>
      <Svg width={w} height={h}>
        <Defs>
          <RadialGradient id={id} cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0" stopColor={ink} stopOpacity={tone === 'dark' ? 0.6 : 0.2} />
            <Stop offset="0.6" stopColor={ink} stopOpacity={tone === 'dark' ? 0.32 : 0.1} />
            <Stop offset="1" stopColor={ink} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
}
