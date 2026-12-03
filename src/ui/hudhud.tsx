import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  AppState,
  Easing,
  Pressable,
  View,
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
  tapReaction,
  transitionFor,
} from '@/lib/bird-director';
import { feel } from '@/ui/core';
import { Picture } from '@/ui/picture';
import { palettes } from '@/ui/tokens';

/**
 * Hudhud, the app's helper: a hoopoe, after the hudhud in Surah An-Naml. The
 * artwork is the owner's kit (see assets/mascot/README.md): one still image
 * per pose plus in-between frames. He is never a still picture:
 *
 * - **Idle life**, on clocks of their own, slightly out of phase and re-timed
 *   every cycle so nothing reads as a loop: a breath (squash and stretch from
 *   the feet), a slow sway and weight shift, a blink (idle, guide, proud,
 *   thinking and listening each have their own; idle's passes through the
 *   half-closed frame); and every few seconds a fidget: a glance that leads
 *   with the body and then turns the head (the pose's look frames), a look
 *   up, a head tilt, a feather shake (idle's crest flares), a stretch, a hop,
 *   a brief neighbouring pose.
 * - **Lively moods** keep moving: celebrate and surprised bounce with a squash
 *   at each landing, the flight hovers in time with a six-step wing beat and
 *   glides through the middle of a long flight, the wave swings through its
 *   four wing frames.
 * - **Changes of pose** anticipate (a squash), then spring through an
 *   overshoot and settle; the new frame fades in at the squash's lowest point
 *   so the swap is hidden by the movement. Joy is a real jump through crouch
 *   and jump frames (celebrate, proud and wave have their own), and a landing
 *   puts its feet out, then lands on the new pose's crouch. A turn in the air
 *   passes through the back view, never edge-on.
 * - **Gestures** for the director and for taps (see BirdGesture).
 * - A soft **shadow** that shrinks and fades as he rises, from every lift.
 *
 * Everything moves on the native driver: JS only starts animations, once per
 * movement or cycle, never per frame. Every frame the current pose can reach
 * is mounted at once and shown by opacity (`overlaysFor`), so no swap waits
 * for an image to load, and a frame is only stepped to once it has drawn.
 * Loops stop
 * while the app is in the background or `paused` (the screen is out of view).
 * Under Reduce Motion he does not move at all: frame changes cross-fade.
 * `quiet` (a recitation in progress) leaves only a slow breath and the blink.
 *
 * His bitmaps are decoded at their laid-out size: keep him out of views with a
 * static scale transform, under which his animated layers render soft.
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
  | 'on_node'
  // Level 3: each pose's own blink and looks, crouch and jump; the fuller flight; the ruffle.
  | 'guide_blink'
  | 'guide_look_left'
  | 'guide_look_right'
  | 'guide_look_up'
  | 'proud_blink'
  | 'thinking_blink'
  | 'thinking_look_left'
  | 'thinking_look_right'
  | 'thinking_look_up'
  | 'listening_blink'
  | 'listening_look_left'
  | 'listening_look_right'
  | 'listening_look_up'
  | 'celebrate_crouch'
  | 'celebrate_jump'
  | 'proud_crouch'
  | 'proud_jump'
  | 'wave_crouch'
  | 'wave_jump'
  | 'fly_half_open'
  | 'fly_glide'
  | 'fly_landing'
  | 'fly_back'
  | 'feather_ruffle';

export type GlanceDirection = 'left' | 'right' | 'up' | 'down';
/** A body gesture, or one of his small face moves. */
export type HudhudCue = BirdGesture | 'blink' | 'lookLeft' | 'lookRight' | 'lookUp';

/** A hop between places driven from outside (by the stage), as a 0..1 progress. */
export type HudhudTravel = { progress: Animated.Value };
/**
 * A flight driven by the stage, on its 0..1 progress (as eased): the stretch
 * flown on held wings (`glide`, or null on a short flight) and where the
 * landing frame, feet out, takes over before touchdown.
 */
export type HudhudFlight = { progress: Animated.Value; glide: readonly [number, number] | null; land: number };

export interface HudhudProps {
  mood?: HudhudMood;
  size?: number;
  /** Override iOS Reduce Motion. Omit to respect the system setting. */
  reduceMotion?: boolean;
  /** Pass null where the bird only decorates, so VoiceOver skips it. */
  accessibilityLabel?: string | null;
  style?: StyleProp<ViewStyle>;
  /** Keep calm: a slow breath and the blink only, no fidgets, no taps. For a recitation in progress. */
  quiet?: boolean;
  /** Fidget now and then when nothing is happening. On by default. */
  alive?: boolean;
  /** Stop every loop (the screen is out of view). */
  paused?: boolean;
  /** Asked before each fidget; return false to skip it (the reciter is touching the screen or typing). */
  canFidget?: () => boolean;
  /** Where to look on a glance: usually toward the screen's primary action. Random left or right when omitted. */
  glance?: () => Promise<GlanceDirection | null>;
  /** Let the reciter tap him: a varied reaction and a light haptic. Off by default; leave off where he only decorates. */
  tappable?: boolean;
  /** The soft shadow under his feet: tuned for the light canvas or the dark Lock in canvas, or false where artwork grounds him. */
  ground?: 'light' | 'dark' | false;
  /** An outside lift in points (negative is up), such as a flight, so the shadow can shrink with it. */
  lift?: Animated.Value | Animated.AnimatedInterpolation<number>;
  /** A hop between places, driven by the stage: he crouches, jumps and lands on its clock. */
  travel?: HudhudTravel | null;
  /** A flight between places, driven by the stage (with mood `fly`): the glide and the landing frame on its clock. */
  flight?: HudhudFlight | null;
  /** A movement to play now; change `key` to play it again. */
  cue?: { gesture: HudhudCue; key: number } | null;
  /** Called once, when his first frame has loaded and is on screen. */
  onReady?: () => void;
  /** Show this one frame and nothing else (the review bench steps through the frames with it). */
  frame?: HudhudFrame;
  /** Stretch every duration by this factor, to study the frames (the review bench uses it). */
  slow?: number;
}

export const HUDHUD_FRAMES: Record<HudhudFrame, number> = {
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
  guide_blink: require('../../assets/mascot/guide_blink.png'),
  guide_look_left: require('../../assets/mascot/guide_look_left.png'),
  guide_look_right: require('../../assets/mascot/guide_look_right.png'),
  guide_look_up: require('../../assets/mascot/guide_look_up.png'),
  proud_blink: require('../../assets/mascot/proud_blink.png'),
  thinking_blink: require('../../assets/mascot/thinking_blink.png'),
  thinking_look_left: require('../../assets/mascot/thinking_look_left.png'),
  thinking_look_right: require('../../assets/mascot/thinking_look_right.png'),
  thinking_look_up: require('../../assets/mascot/thinking_look_up.png'),
  listening_blink: require('../../assets/mascot/listening_blink.png'),
  listening_look_left: require('../../assets/mascot/listening_look_left.png'),
  listening_look_right: require('../../assets/mascot/listening_look_right.png'),
  listening_look_up: require('../../assets/mascot/listening_look_up.png'),
  celebrate_crouch: require('../../assets/mascot/celebrate_crouch.png'),
  celebrate_jump: require('../../assets/mascot/celebrate_jump.png'),
  proud_crouch: require('../../assets/mascot/proud_crouch.png'),
  proud_jump: require('../../assets/mascot/proud_jump.png'),
  wave_crouch: require('../../assets/mascot/wave_crouch.png'),
  wave_jump: require('../../assets/mascot/wave_jump.png'),
  fly_half_open: require('../../assets/mascot/fly_half_open.png'),
  fly_glide: require('../../assets/mascot/fly_glide.png'),
  fly_landing: require('../../assets/mascot/fly_landing.png'),
  fly_back: require('../../assets/mascot/fly_back.png'),
  feather_ruffle: require('../../assets/mascot/feather_ruffle.png'),
};
const frames = HUDHUD_FRAMES;

/** The baseline: his feet end at y = 640 of the 768 canvas in the standing frames. */
const FEET_Y = 0.835;
const FEET = `50% ${FEET_Y * 100}%`;
/** The middle of his body, for a tilt of the head and shoulders that keeps the feet nearly planted. */
const BODY = '50% 55%';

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
  // The back view stands on the baseline; it is only ever shown at the top of a jump, beside a jump frame.
  fly_back: { x: 0, y: -28 / 768, scale: 1 },
};
/**
 * How high each jump frame was drawn off the ground, as a share of his size:
 * subtracted from the hop so the arc is the same whichever frame flies it.
 * The level 3 frames were registered in pixels (scripts/build-mascot-frames.py,
 * scripts/mascot-registration.json) and keep the height their drawing gave them.
 */
const JUMP_LIFT: Partial<Record<HudhudFrame, number>> = {
  jump: 28 / 768,
  celebrate_jump: 33 / 768,
  proud_jump: 17 / 768,
  wave_jump: 2 / 768,
};

/** Crouch and jump frames: each pose drawn with its own; the rest go through idle's. */
type Hop = { crouch: HudhudFrame; jump: HudhudFrame };
const IDLE_HOP: Hop = { crouch: 'crouch', jump: 'jump' };
const HOPS: Partial<Record<HudhudMood, Hop>> = {
  celebrate: { crouch: 'celebrate_crouch', jump: 'celebrate_jump' },
  proud: { crouch: 'proud_crouch', jump: 'proud_jump' },
  wave: { crouch: 'wave_crouch', jump: 'wave_jump' },
};

/**
 * Each pose's drawn face: the closed eye (with idle's half-closed step) and
 * the looks. Kept in step with BLINKING_MOODS and LOOKING_MOODS in the
 * director, which decide the fidgets.
 */
type Face = { half?: HudhudFrame; closed: HudhudFrame; left?: HudhudFrame; right?: HudhudFrame; up?: HudhudFrame };
const FACES: Partial<Record<HudhudMood, Face>> = {
  idle: { half: 'blink_half', closed: 'blink', left: 'look_left', right: 'look_right', up: 'look_up' },
  guide: { closed: 'guide_blink', left: 'guide_look_left', right: 'guide_look_right', up: 'guide_look_up' },
  // Proud's eye is already closed; its look frames open it, which reads as another bird. It only blinks.
  proud: { closed: 'proud_blink' },
  thinking: { closed: 'thinking_blink', left: 'thinking_look_left', right: 'thinking_look_right', up: 'thinking_look_up' },
  listening: { closed: 'listening_blink', left: 'listening_look_left', right: 'listening_look_right', up: 'listening_look_up' },
};

const WAVE_FRAMES: readonly HudhudFrame[] = ['wave_low', 'wave_mid', 'wave', 'wave_high'];
const WING_FRAMES: readonly HudhudFrame[] = ['fly_up', 'fly_half_open', 'fly_mid', 'fly_down', 'fly_glide', 'fly_landing'];

/** The wing beat, over 0..6 of `wing`: up, half open, mid, down, mid, half open (the kit's suggested flap). */
const WING_STEP_MS = 64;
/** The wave: low, mid, wave, high, wave, mid, over 0..6 of `wave`; `WAVE_REST` shows the wave frame. */
const WAVE_STEP_MS = 115;
const WAVE_REST = 2.5;

/**
 * How each mood keeps moving at rest. `breath` is the stretch of a breath (a
 * share of his height) and its period; `sway` a rotation in degrees with a
 * matching weight shift, and its period; `bounce` a little hop repeated (a
 * share of his size) and its period. Periods are re-drawn each cycle within
 * ±20%, so the layers drift in and out of phase.
 */
type Life = { breath: number; breathMs: number; sway: number; swayMs: number; bounce: number; bounceMs: number };
const LIFE: Record<HudhudMood, Life> = {
  idle: { breath: 0.022, breathMs: 2900, sway: 1.6, swayMs: 5200, bounce: 0, bounceMs: 0 },
  wave: { breath: 0.018, breathMs: 2400, sway: 2, swayMs: 1400, bounce: 0, bounceMs: 0 },
  thinking: { breath: 0.016, breathMs: 3400, sway: 3, swayMs: 6200, bounce: 0, bounceMs: 0 },
  encourage: { breath: 0.02, breathMs: 2200, sway: 1.5, swayMs: 2600, bounce: 0.03, bounceMs: 720 },
  celebrate: { breath: 0, breathMs: 0, sway: 3, swayMs: 1100, bounce: 0.075, bounceMs: 560 },
  sleep: { breath: 0.03, breathMs: 4200, sway: 0, swayMs: 0, bounce: 0, bounceMs: 0 },
  fly: { breath: 0, breathMs: 0, sway: 2, swayMs: 1300, bounce: 0, bounceMs: 0 },
  reciting: { breath: 0.016, breathMs: 2600, sway: 1, swayMs: 4400, bounce: 0, bounceMs: 0 },
  listening: { breath: 0.016, breathMs: 3000, sway: 2, swayMs: 5600, bounce: 0, bounceMs: 0 },
  surprised: { breath: 0.02, breathMs: 1600, sway: 1.5, swayMs: 1500, bounce: 0.04, bounceMs: 640 },
  determined: { breath: 0.02, breathMs: 2400, sway: 1.2, swayMs: 3600, bounce: 0, bounceMs: 0 },
  proud: { breath: 0.028, breathMs: 3200, sway: 1.2, swayMs: 5000, bounce: 0, bounceMs: 0 },
  comfort: { breath: 0.02, breathMs: 3600, sway: 2, swayMs: 6400, bounce: 0, bounceMs: 0 },
  guide: { breath: 0.02, breathMs: 2800, sway: 1.5, swayMs: 4200, bounce: 0, bounceMs: 0 },
  laugh: { breath: 0.02, breathMs: 1400, sway: 4, swayMs: 700, bounce: 0.035, bounceMs: 480 },
  // The prop poses: a slow breath, nothing that swings the prop.
  reading: { breath: 0.008, breathMs: 3600, sway: 0, swayMs: 0, bounce: 0, bounceMs: 0 },
  lantern: { breath: 0.008, breathMs: 3600, sway: 0, swayMs: 0, bounce: 0, bounceMs: 0 },
  onNode: { breath: 0.008, breathMs: 3600, sway: 0, swayMs: 0, bounce: 0, bounceMs: 0 },
};
/** Quiet: a slow, shallow breath and nothing else. */
const QUIET_LIFE: Life = { breath: 0.01, breathMs: 3800, sway: 0, swayMs: 0, bounce: 0, bounceMs: 0 };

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
 * The frames that can be laid over the pose `now` (arriving from `other`), in
 * stacking order, lowest first. Only these are mounted: with some sixty
 * frames in the kit, mounting them all would decode every one on every
 * screen. The face, the wave and the wing beat sit lowest; the crouch and
 * jump frames, which replace the whole body, above them; the back view of
 * the turn in the air on top.
 */
function overlaysFor(now: HudhudMood, other: HudhudMood): HudhudFrame[] {
  const list: HudhudFrame[] = [];
  const face = FACES[now];
  if (face) for (const f of [face.half, face.closed, face.left, face.right, face.up]) if (f) list.push(f);
  if (now === 'wave' || other === 'wave') list.push(...WAVE_FRAMES);
  // Any pose can take off (the stage flies him between places), so the wing beat is always ready.
  list.push(...WING_FRAMES);
  if (now === 'idle') list.push('feather_ruffle');
  // Idle's crouch and jump are always here: any pose without its own hops through them, and they stand
  // in for a pose's own while those are still loading.
  const hops = new Set<HudhudFrame>([IDLE_HOP.crouch, IDLE_HOP.jump]);
  for (const m of [other, now]) {
    const own = HOPS[m];
    if (own) hops.add(own.crouch).add(own.jump);
  }
  list.push(...hops, 'fly_back');
  return list;
}
/**
 * How long a Hudhud out of view keeps his overlay frames before letting them go. Dropping them the
 * moment a tab was left meant every tab switch unmounted about twenty 768-px frames and the return
 * mounted and decoded them again on the main thread (docs/CRASH_HUNT.md, 2026-11-17 night): a stall
 * on each switch for nothing, since the reciter is usually back within seconds. A memory warning
 * still drops them at once.
 */
const OVERLAY_HOLD_MS = 30_000;
const HOP_FRAMES = new Set<HudhudFrame>(['crouch', 'jump', ...Object.values(HOPS).flatMap((h) => [h.crouch, h.jump])]);

/**
 * The pose layers: two image elements stay mounted and take turns. `slot`
 * shows `now`, the other holds `before` (the pose being left, hidden after).
 * A mounted image keeps its old picture until the new one has loaded, so he
 * never blinks out. `xf` is this change's own cross-fade clock.
 */
type Layers = { now: HudhudMood; before: HudhudMood | null; xf: Animated.Value; key: number; slot: 0 | 1; other: HudhudMood };

type Interpolable = Animated.Value | Animated.AnimatedInterpolation<number> | Animated.AnimatedAddition;

/** Step opacity: 1 inside the windows, 0 elsewhere. */
function steps(v: Interpolable, spans: readonly [number, number][], range: [number, number]) {
  const input: number[] = [range[0] - 1];
  const output: number[] = [0];
  for (const [a, b] of spans) {
    if (a <= range[0]) {
      input[0] = range[0] - 1;
      output[0] = 1;
    } else {
      input.push(a - 0.0001, a);
      output.push(0, 1);
    }
    input.push(b - 0.0001, b);
    output.push(1, 0);
  }
  input.push(range[1] + 1);
  output.push(0);
  // Every member of the union interpolates the same way; the types only disagree on generics.
  return (v as Animated.Value).interpolate({ inputRange: input, outputRange: output, extrapolate: 'clamp' });
}

const jitter = (ms: number) => ms * (0.8 + Math.random() * 0.4);
const deg = (value: Animated.AnimatedAddition | Animated.Value) => (value as Animated.Value).interpolate({ inputRange: [-360, 360], outputRange: ['-360deg', '360deg'] });

/** What a running movement is: a gesture keeps the body; a change of pose then only cross-fades. */
type Running = { animation: Animated.CompositeAnimation; kind: 'gesture' | 'transition' | 'tap' };

export function Hudhud({
  mood = 'idle',
  size = 120,
  reduceMotion,
  accessibilityLabel = 'Hudhud, your companion',
  style,
  quiet = false,
  alive = true,
  paused = false,
  canFidget,
  glance,
  tappable = false,
  ground = 'light',
  lift,
  travel,
  flight,
  cue,
  slow = 1,
  frame,
  onReady,
}: HudhudProps) {
  const [systemReducedMotion, setSystemReducedMotion] = useState(false);
  const reduced = reduceMotion ?? systemReducedMotion;
  const still = reduced || quiet;
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const running = appActive && !paused;
  // Out of view long enough (or iOS short of memory) to let his overlay frames go; see `withOverlays`.
  const [shed, setShed] = useState(false);
  useEffect(() => {
    if (!paused) return;
    const drop = () => setShed(true);
    const timer = setTimeout(drop, OVERLAY_HOLD_MS);
    const warning = AppState.addEventListener('memoryWarning', drop);
    return () => {
      clearTimeout(timer);
      warning.remove();
      setShed(false);
    };
  }, [paused]);

  // A brief pose of his own on top of the screen's mood: a peek, a laugh after a tap.
  const [override, setOverride] = useState<HudhudMood | null>(null);
  const [seenMood, setSeenMood] = useState(mood);
  if (seenMood !== mood) {
    setSeenMood(mood);
    setOverride(null);
  }
  const shown: HudhudMood = override ?? mood;

  // The pose being left and the pose arriving.
  const [layers, setLayers] = useState<Layers>(() => ({ now: shown, before: null, xf: new Animated.Value(1), key: 0, slot: 0, other: shown }));
  if (layers.now !== shown) {
    setLayers({ now: shown, before: layers.now, xf: new Animated.Value(0), key: layers.key + 1, slot: layers.slot === 0 ? 1 : 0, other: layers.now });
  }
  const now = layers.now;

  // Every moving part, each a native-driven value.
  const [v] = useState(() => ({
    breath: new Animated.Value(0), // 0..1
    sway: new Animated.Value(0), // -1..1
    bounce: new Animated.Value(0), // -1 (landing squash) .. 0 (ground) .. 1 (top)
    sq: new Animated.Value(0), // squash (+) or stretch (-) from movements, a share of his height
    posY: new Animated.Value(0), // lift from movements, points (negative is up)
    posX: new Animated.Value(0), // weight shift from movements, points
    rot: new Animated.Value(0), // whole-body rotation from movements, degrees, about the feet
    tilt: new Animated.Value(0), // head and shoulders, degrees, about the body
    flip: new Animated.Value(1), // scaleX: through -1 for a turn
    wing: new Animated.Value(0), // 0..6
    wave: new Animated.Value(WAVE_REST), // 0..6
    blink: new Animated.Value(0), // 0 open, 1 half, 2 closed
    lookL: new Animated.Value(0),
    lookR: new Animated.Value(0),
    lookU: new Animated.Value(0),
    wingOn: new Animated.Value(mood === 'fly' ? 1 : 0), // the pose is the flight
    waveOn: new Animated.Value(mood === 'wave' ? 1 : 0), // the pose is the wave
    cycles: new Animated.Value(1), // 0 while a crouch or jump frame covers the cycling frames
    ruffle: new Animated.Value(0), // the feather shake's flared crest
  }));
  // Each crouch and jump frame shown by its own value, so a hop can take off in one pose's crouch and
  // land in another's.
  const [hopOn] = useState(() => new Map<HudhudFrame, Animated.Value>([...HOP_FRAMES].map((f) => [f, new Animated.Value(0)])));
  const hopValue = (f: HudhudFrame) => hopOn.get(f)!;
  // Frames that have loaded: a frame is only ever stepped to once it can draw, never to a blank. The state
  // is for drawing, the ref for movements built later in callbacks.
  const [ready, setReady] = useState<ReadonlySet<HudhudFrame>>(() => new Set());
  const loaded = useRef<ReadonlySet<HudhudFrame>>(ready);
  useEffect(() => {
    loaded.current = ready;
  }, [ready]);
  const hopOf = (m: HudhudMood): Hop => {
    const own = HOPS[m];
    return own && loaded.current.has(own.crouch) && loaded.current.has(own.jump) ? own : IDLE_HOP;
  };
  const faceOf = (m: HudhudMood): Face | null => {
    const face = FACES[m];
    return face && loaded.current.has(face.closed) && (!face.half || loaded.current.has(face.half)) ? face : null;
  };
  const lookFrame = (m: HudhudMood, dir: 'left' | 'right' | 'up') => {
    const f = FACES[m]?.[dir];
    return f && loaded.current.has(f) ? f : null;
  };

  // What timers and finished callbacks read, kept current after each commit.
  const live = useRef({ now, still, reduced, slow });
  useEffect(() => {
    live.current = { now, still, reduced, slow };
  });

  useEffect(() => {
    let on = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (on) setSystemReducedMotion(enabled);
      })
      .catch(() => {});
    const motionSub = AccessibilityInfo.addEventListener('reduceMotionChanged', setSystemReducedMotion);
    const appSub = AppState.addEventListener('change', (state) => setAppActive(state === 'active'));
    return () => {
      on = false;
      motionSub.remove();
      appSub.remove();
    };
  }, []);

  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  // Every timer still pending is cleared on unmount (they remove themselves as they fire).
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const later = (fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      timers.current = timers.current.filter((t) => t !== id);
      fn();
    }, ms * live.current.slow);
    timers.current.push(id);
  };

  // ---- Building blocks, all on the native driver. ----
  const d = (ms: number) => ms * slow;
  const to = (value: Animated.Value, toValue: number, ms: number, easing: (t: number) => number = Easing.inOut(Easing.quad)) =>
    Animated.timing(value, { toValue, duration: d(ms), easing, useNativeDriver: true });
  const set = (value: Animated.Value, toValue: number) => Animated.timing(value, { toValue, duration: 0, useNativeDriver: true });
  const spring = (value: Animated.Value, toValue: number, tension = 260, friction = 11, velocity = 0) =>
    Animated.spring(value, { toValue, tension: tension / (slow * slow), friction: friction / slow, velocity, useNativeDriver: true });
  /** The face, wing and wave frames off: a crouch or jump frame is about to cover him. */
  const clearOverlays = () =>
    Animated.parallel([set(v.blink, 0), set(v.lookL, 0), set(v.lookR, 0), set(v.lookU, 0), set(v.ruffle, 0), set(v.cycles, 0)]);
  /** Every crouch and jump frame off. */
  const hopsOff = () => Animated.parallel([...hopOn.values()].map((value) => set(value, 0)));
  /** The current pose's own cycling frames back on. */
  const restoreOverlays = () => set(v.cycles, 1);
  /** Which cycling frames a pose shows. Set by each change of pose itself, never by a movement, so a
   *  movement that began in one pose cannot bring its frames back after the pose has changed. */
  const poseOverlays = (m: HudhudMood) => Animated.parallel([set(v.wingOn, m === 'fly' ? 1 : 0), set(v.waveOn, m === 'wave' ? 1 : 0)]);
  /** Everything a movement touches, back to rest, springing. */
  const settle = () =>
    Animated.parallel([
      spring(v.sq, 0),
      spring(v.posY, 0),
      spring(v.posX, 0),
      spring(v.rot, 0),
      spring(v.tilt, 0),
      spring(v.flip, 1),
      hopsOff(),
      set(v.ruffle, 0),
      to(v.lookL, 0, 90),
      to(v.lookR, 0, 90),
      to(v.lookU, 0, 90),
      restoreOverlays(),
    ], { stopTogether: false });

  /**
   * A hop: crouch (the crouch frame steps in at the squash's deepest), spring
   * up on the jump frame stretched, fall, land on the crouch frame squashed,
   * and settle through an overshoot. Each pose crouches and jumps in its own
   * frames where the kit draws them (celebrate, proud, wave); a change of
   * pose takes off in the old pose's crouch and lands in the new one's.
   * `turn` turns him round at the top, through the back view.
   */
  const hop = (height: number, opts: { turn?: boolean; quick?: boolean; from?: HudhudMood } = {}) => {
    const landing = hopOf(live.current.now);
    const takeoff = opts.from ? hopOf(opts.from) : landing;
    const up = hopValue(takeoff.crouch);
    const jump = hopValue(landing.jump);
    const down = hopValue(landing.crouch);
    const h = Math.max(0, height - (JUMP_LIFT[landing.jump] ?? 0)) * size;
    const k = opts.quick ? 0.75 : 1;
    const air = (170 + height * 420) * k;
    return Animated.sequence([
      clearOverlays(),
      Animated.parallel([to(v.sq, 0.07, 110 * k, Easing.out(Easing.quad)), Animated.sequence([Animated.delay(d(40 * k)), set(up, 1)])]),
      // Take off: crouch to jump frame, stretched on the way up.
      Animated.parallel([
        set(up, 0),
        set(jump, 1),
        to(v.posY, -h, air, Easing.out(Easing.quad)),
        Animated.sequence([to(v.sq, -0.06, 90 * k, Easing.out(Easing.quad)), to(v.sq, 0, air - 90 * k)]),
        ...(opts.turn ? [to(v.flip, -1, air, Easing.inOut(Easing.sin))] : []),
      ]),
      // Fall, a little stretched again just before contact.
      Animated.parallel([
        to(v.posY, 0, air * 0.85, Easing.in(Easing.quad)),
        Animated.sequence([Animated.delay(d(air * 0.45)), to(v.sq, -0.04, air * 0.4)]),
        ...(opts.turn ? [to(v.flip, 1, air * 0.85, Easing.inOut(Easing.sin))] : []),
      ]),
      // Land on the crouch, squashed, and spring back up through an overshoot.
      Animated.parallel([set(jump, 0), set(down, 1), set(v.sq, 0.1)]),
      // Off the crouch frame in one step as he springs up: a fade would show both silhouettes.
      Animated.parallel([spring(v.sq, 0, 300, 9), Animated.sequence([Animated.delay(d(110)), set(down, 0)])]),
      restoreOverlays(),
    ]);
  };

  const gestures: Record<BirdGesture, () => Animated.CompositeAnimation> = {
    hop: () => hop(0.12),
    jump: () => hop(0.24),
    bounce: () => Animated.sequence([hop(0.1, { quick: true }), hop(0.15, { quick: true })]),
    twirl: () => hop(0.26, { turn: true }),
    nod: () =>
      Animated.sequence([
        Animated.parallel([to(v.tilt, 7, 130), to(v.sq, 0.04, 130)]),
        Animated.parallel([spring(v.tilt, 0, 320, 12), spring(v.sq, 0, 320, 12)]),
        Animated.parallel([to(v.tilt, 5, 120), to(v.sq, 0.03, 120)]),
        Animated.parallel([spring(v.tilt, 0, 260, 10), spring(v.sq, 0, 260, 10)]),
      ]),
    // A feather shake; in idle the crest flares (the ruffle frame) for the first swings and lies down again.
    shake: () => {
      const ruffle = live.current.now === 'idle' && loaded.current.has('feather_ruffle');
      return Animated.sequence([
        Animated.parallel([to(v.sq, 0.04, 90), ...(ruffle ? [Animated.sequence([Animated.delay(d(50)), set(v.ruffle, 1)])] : [])]),
        Animated.parallel([
          spring(v.sq, 0, 300, 8),
          Animated.sequence([to(v.rot, -6, 60), to(v.rot, 6, 70), to(v.rot, -5, 70), to(v.rot, 4, 70), to(v.rot, -2, 70), spring(v.rot, 0, 300, 10)]),
          ...(ruffle ? [Animated.sequence([Animated.delay(d(290)), set(v.ruffle, 0)])] : []),
        ]),
      ]);
    },
    puff: () =>
      Animated.sequence([
        to(v.sq, 0.03, 120),
        Animated.parallel([spring(v.sq, -0.06, 200, 10), spring(v.tilt, -6, 200, 10)]),
        Animated.delay(d(700)),
        Animated.parallel([spring(v.sq, 0, 140, 12), spring(v.tilt, 0, 140, 12)]),
      ]),
    droop: () =>
      Animated.sequence([
        Animated.parallel([to(v.sq, 0.06, 420, Easing.inOut(Easing.sin)), to(v.tilt, 5, 420, Easing.inOut(Easing.sin))]),
        Animated.delay(d(650)),
        Animated.parallel([spring(v.sq, 0, 90, 11), spring(v.tilt, 0, 90, 11)]),
      ]),
    lean: () =>
      Animated.sequence([
        to(v.sq, 0.03, 100),
        Animated.parallel([spring(v.sq, 0), spring(v.rot, 6, 200, 10), spring(v.posX, size * 0.03, 200, 10)]),
        Animated.delay(d(600)),
        Animated.parallel([spring(v.rot, 0, 160, 11), spring(v.posX, 0, 160, 11)]),
      ]),
  };

  // One movement at a time: a new one cuts the last short, and a movement cut short with nothing after it settles.
  const current = useRef<Running | null>(null);
  /**
   * Every frame a movement can leave showing, off at once. A movement cut short (a second tap, a new gesture)
   * stops with its crouch, jump, ruffle or glance frame part-way on, and the next one would draw over it: the
   * frames stacked on each other. Set directly, so nothing waits on an animation that may itself be stopped.
   */
  const resetFrames = () => {
    for (const value of hopOn.values()) value.setValue(0);
    v.ruffle.setValue(0);
    v.lookL.setValue(0);
    v.lookR.setValue(0);
    v.lookU.setValue(0);
    v.blink.setValue(0);
    v.flip.setValue(1);
    v.cycles.setValue(1);
  };
  const perform = (animation: Animated.CompositeAnimation, kind: Running['kind'] = 'gesture', then?: () => void) => {
    if (current.current) {
      current.current.animation.stop();
      resetFrames();
    }
    const run: Running = { animation, kind };
    current.current = run;
    animation.start(({ finished }) => {
      if (current.current !== run) return;
      current.current = null;
      if (!finished) settle().start();
      else then?.();
    });
  };
  // A gesture asked for in flight waits for the landing.
  const pendingCue = useRef<BirdGesture | null>(null);
  const gesture = (g: BirdGesture) => {
    if (live.current.still || isPropMood(live.current.now)) return;
    perform(gestures[g]());
  };

  /**
   * Half, closed, half, open: about a fifth of a second. A pose drawn without
   * the half-closed step (all but idle) shows its closed eye over the same span.
   * Null where the pose has no blink drawn (or it has not loaded yet).
   */
  const blinkOnce = (): Animated.CompositeAnimation | null =>
    faceOf(live.current.now)
      ? Animated.sequence([set(v.blink, 1), Animated.delay(d(45)), set(v.blink, 2), Animated.delay(d(80)), set(v.blink, 1), Animated.delay(d(50)), set(v.blink, 0)])
      : null;
  const blinkTwice = () => {
    const a = blinkOnce();
    const b = blinkOnce();
    return a && b ? Animated.sequence([a, Animated.delay(d(150)), b]) : null;
  };
  /** Turn the head: lean a touch first, then the look frame fades in while the lean is still moving. */
  const look = (dir: 'left' | 'right' | 'up', hold: number) => {
    const value = dir === 'left' ? v.lookL : dir === 'right' ? v.lookR : v.lookU;
    const others = [v.lookL, v.lookR, v.lookU].filter((o) => o !== value);
    const lean = dir === 'left' ? -3 : dir === 'right' ? 3 : -2.5;
    const shift = dir === 'up' ? 0 : Math.sign(lean) * size * 0.012;
    return Animated.sequence([
      Animated.parallel([
        spring(v.tilt, lean, 180, 12),
        spring(v.posX, shift, 180, 12),
        Animated.sequence([Animated.delay(d(70)), Animated.parallel([...others.map((o) => set(o, 0)), to(value, 1, 90)])]),
      ]),
      Animated.delay(d(hold)),
      Animated.parallel([to(value, 0, 90), spring(v.tilt, 0, 160, 12), spring(v.posX, 0, 160, 12)]),
    ]);
  };

  // ---- A change of pose: the cross-fade on its own clock, the body movement as a movement. ----
  const transition: BirdTransition = layers.before === null || still || frame ? FADE : transitionFor(layers.before, layers.now);
  useEffect(() => {
    if (layers.before === null) return;
    const { xf, key } = layers;
    const tr = transition;
    const done = () => setLayers((c) => (c.key === key ? { ...c, before: null } : c));
    // Mid-gesture (a tap's hop, a peek), the gesture keeps the body: only a quick cross-fade.
    const busy = !!current.current && current.current.kind !== 'transition';
    let fade: Animated.CompositeAnimation;
    let body: Animated.CompositeAnimation | null = null;
    if (tr.kind === 'fade') {
      fade = Animated.parallel([to(xf, 1, 220), poseOverlays(layers.now), restoreOverlays()]);
    } else if (busy) {
      fade = Animated.parallel([to(xf, 1, 110), poseOverlays(layers.now)]);
    } else if (tr.kind === 'big') {
      // Joy is a real jump: off the old pose's crouch, into the new pose's jump, landing in its crouch. The
      // new pose is in place under the crouch frame before he leaves the ground.
      fade = Animated.sequence([Animated.delay(d(80)), Animated.parallel([set(xf, 1), poseOverlays(layers.now)])]);
      body = hop(0.2, { from: layers.before });
    } else if (tr.kind === 'land') {
      // Touchdown (the flight showed the landing frame, feet out) on the new pose's crouch, squashed hard,
      // then up through an overshoot.
      const crouch = hopValue(hopOf(layers.now).crouch);
      fade = Animated.parallel([set(xf, 1), poseOverlays(layers.now)]);
      body = Animated.sequence([
        clearOverlays(),
        Animated.parallel([set(crouch, 1), set(v.sq, 0.13), set(v.posY, 0)]),
        Animated.parallel([spring(v.sq, 0, 280, 8), Animated.sequence([Animated.delay(d(130)), set(crouch, 0)])]),
        restoreOverlays(),
      ]);
    } else {
      const h = tr.lift * size;
      const settling = tr.kind === 'settle';
      // Anticipate; swap at the lowest point, already springing back past rest into a stretch.
      fade = Animated.sequence([Animated.delay(d(tr.ms[0] * 0.8)), Animated.parallel([to(xf, 1, 60), poseOverlays(layers.now), restoreOverlays()])]);
      body = Animated.sequence([
        to(v.sq, tr.squash, tr.ms[0], Easing.inOut(Easing.quad)),
        Animated.parallel([
          spring(v.sq, 0, settling ? 120 : 260, settling ? 12 : 9, -tr.stretch * 30),
          Animated.sequence([to(v.posY, -h, tr.ms[1], Easing.out(Easing.quad)), spring(v.posY, 0, 220, 10)]),
        ]),
      ]);
    }
    fade.start(({ finished }) => {
      if (finished) done();
    });
    if (body) {
      perform(body, 'transition', () => {
        const g = pendingCue.current;
        pendingCue.current = null;
        if (g) gesture(g);
      });
    }
    // Should the fade be stopped, the old layer still goes.
    later(done, 1200);
    // The transition is fixed per layers.key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers.key]);

  // The wing beat and the wave swing on their own clocks; the frames are shown by opacity.
  useEffect(() => {
    if (still || !running || frame) return;
    let loop: Animated.CompositeAnimation | null = null;
    if (now === 'fly') {
      v.wing.setValue(0);
      loop = Animated.loop(to(v.wing, 6, WING_STEP_MS * 6, Easing.linear));
    } else if (now === 'wave') {
      v.wave.setValue(0);
      loop = Animated.loop(to(v.wave, 6, WAVE_STEP_MS * 6, Easing.linear));
    }
    loop?.start();
    return () => {
      loop?.stop();
      v.wing.setValue(0);
      v.wave.setValue(WAVE_REST);
    };
    // `to` only builds animations.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, still, running, frame, v, slow]);

  // Breath, sway and bounce: three layers, each re-timed every cycle so they drift out of phase.
  const life = quiet && !reduced ? QUIET_LIFE : LIFE[now];
  useEffect(() => {
    if (reduced || !running || frame) {
      v.breath.setValue(0);
      v.sway.setValue(0);
      v.bounce.setValue(0);
      return;
    }
    let on = true;
    const anims = new Set<Animated.CompositeAnimation>();
    const cycle = (make: () => Animated.CompositeAnimation) => {
      const step = () => {
        if (!on) return;
        const a = make();
        anims.add(a);
        a.start(({ finished }) => {
          anims.delete(a);
          if (finished) step();
        });
      };
      step();
    };
    const sine = Easing.inOut(Easing.sin);
    if (life.breath > 0) {
      cycle(() => {
        const half = jitter(life.breathMs) / 2;
        return Animated.sequence([to(v.breath, 1, half * 0.9, sine), to(v.breath, 0, half * 1.1, sine)]);
      });
    }
    if (life.sway > 0) {
      // Each swing to a side and back by a different amount, so two cycles are never the same.
      cycle(() => {
        const half = jitter(life.swayMs) / 2;
        const side = Math.random() < 0.5 ? -1 : 1;
        return Animated.sequence([to(v.sway, side * (0.6 + Math.random() * 0.4), half, sine), to(v.sway, -side * (0.3 + Math.random() * 0.5), half, sine)]);
      });
    }
    if (life.bounce > 0) {
      cycle(() => {
        const t = jitter(life.bounceMs);
        return Animated.sequence([
          to(v.bounce, 1, t * 0.4, Easing.out(Easing.quad)),
          to(v.bounce, 0, t * 0.36, Easing.in(Easing.quad)),
          to(v.bounce, -1, t * 0.09, Easing.out(Easing.quad)),
          to(v.bounce, 0, t * 0.15, Easing.out(Easing.back(2))),
        ]);
      });
    }
    return () => {
      on = false;
      [...anims].forEach((a) => a.stop());
      // Back to rest gently rather than with a jump.
      Animated.parallel([to(v.breath, 0, 300), to(v.sway, 0, 400), to(v.bounce, 0, 200)]).start();
    };
    // `to` only builds animations; `life` is fixed per mood.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [life, reduced, running, frame, v, slow]);

  // The blink, in every pose with a drawn one, sometimes twice, at irregular gaps. Kept while quiet.
  useEffect(() => {
    if (reduced || !running || frame || !FACES[now]) return;
    let on = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const next = () => {
      timer = setTimeout(
        () => {
          if (!on) return;
          (Math.random() < 0.2 ? blinkTwice() : blinkOnce())?.start();
          next();
        },
        (2200 + Math.random() * 4200) * slow,
      );
    };
    next();
    return () => {
      on = false;
      clearTimeout(timer);
      v.blink.setValue(0);
    };
    // `blinkOnce` only builds animations.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, reduced, running, frame, v, slow]);

  // Face and body cues from the screen (through the director).
  useEffect(() => {
    if (!cue || frame) return;
    const g = cue.gesture;
    if (g === 'blink') {
      if (!live.current.reduced) blinkOnce()?.start();
    } else if (g === 'lookLeft' || g === 'lookRight' || g === 'lookUp') {
      const dir = g === 'lookLeft' ? 'left' : g === 'lookRight' ? 'right' : 'up';
      if (!live.current.reduced && lookFrame(live.current.now, dir)) perform(look(dir, 1300));
    } else if (live.current.now === 'fly') {
      pendingCue.current = g;
    } else if (layers.before !== null && transition.kind !== 'fade' && transition.kind !== 'big' && transition.kind !== 'land') {
      // Let the change of pose anticipate and swap first; the gesture takes over from its spring.
      later(() => gesture(g), transition.ms[0] + transition.ms[1] * 0.6);
    } else {
      // A hop-like cue replaces a big change's own jump (the swap still hides under its crouch).
      gesture(g);
    }
    // Keyed by the cue alone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cue?.key]);

  // Idle life: fidgets at irregular gaps; nothing while still, paused or busy.
  const fidgetGate = useRef(canFidget);
  const glanceRef = useRef(glance);
  useEffect(() => {
    fidgetGate.current = canFidget;
    glanceRef.current = glance;
  });
  useEffect(() => {
    if (!alive || still || !running || override !== null || frame) return;
    let on = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last: Fidget | null = null;
    const act = (fidget: Fidget) => {
      const base = live.current.now;
      if (current.current) return;
      if (fidget === 'tilt') {
        const side = Math.random() < 0.5 ? -1 : 1;
        perform(Animated.sequence([spring(v.tilt, side * (5 + Math.random() * 4), 150, 9), Animated.delay(d(600 + Math.random() * 700)), spring(v.tilt, 0, 140, 10)]));
      } else if (fidget === 'hop' || fidget === 'shake') {
        gesture(fidget);
      } else if (fidget === 'stretch') {
        perform(Animated.sequence([to(v.sq, 0.03, 160), spring(v.sq, -0.05, 120, 12), Animated.delay(d(380)), spring(v.sq, 0, 200, 8)]));
      } else if (fidget === 'doubleBlink') {
        blinkTwice()?.start();
      } else if (fidget === 'lookUp') {
        if (lookFrame(base, 'up')) perform(look('up', 900 + Math.random() * 600));
      } else if (fidget === 'glance') {
        const ask = glanceRef.current?.() ?? Promise.resolve(null);
        ask
          .catch(() => null)
          .then((dir) => {
            if (!on) return;
            const to2: GlanceDirection = dir ?? (Math.random() < 0.5 ? 'left' : 'right');
            const hold = 1100 + Math.random() * 800;
            if (to2 !== 'down' && lookFrame(live.current.now, to2)) {
              perform(look(to2, hold));
            } else {
              const sign = to2 === 'left' ? -1 : to2 === 'right' ? 1 : 0;
              perform(
                Animated.sequence([
                  Animated.parallel([
                    spring(v.rot, sign * 4, 160, 11),
                    spring(v.tilt, to2 === 'down' ? 6 : to2 === 'up' ? -5 : 0, 160, 11),
                    spring(v.posX, sign * size * 0.025, 160, 11),
                  ]),
                  Animated.delay(d(hold)),
                  Animated.parallel([spring(v.rot, 0, 140, 11), spring(v.tilt, 0, 140, 11), spring(v.posX, 0, 140, 11)]),
                ]),
              );
            }
          });
      } else {
        const peek = peekFor(mood, Math.random);
        if (peek) {
          setOverride(peek);
          later(() => setOverride((o) => (o === peek ? null : o)), 1300 + Math.random() * 900);
        }
      }
    };
    const schedule = (wait: number) => {
      timer = setTimeout(() => {
        if (!on) return;
        if (fidgetGate.current && !fidgetGate.current()) {
          schedule(2500 + Math.random() * 2500);
          return;
        }
        const next = nextFidget(mood, last, Math.random);
        if (!next) return;
        last = next.fidget;
        act(next.fidget);
        // Livelier than the director's spacing: between fidgets he still breathes, sways and blinks.
        schedule(next.wait * 0.55);
      }, wait * slow);
    };
    if (nextFidget(mood, null, Math.random)) schedule(2500 + Math.random() * 3500);
    return () => {
      on = false;
      clearTimeout(timer);
    };
    // `perform`, `gesture`, `look` and friends only touch refs, values and setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mood, alive, still, running, override, frame, v, size, slow]);

  // ---- Taps: an immediate squash under the finger, then a reaction never the same twice running. ----
  const canTap = tappable && !quiet && !isPropMood(mood) && !frame;
  const taps = useRef({ count: 0, last: 0, until: 0, gesture: null as BirdGesture | null });
  /**
   * One tap reaction at a time: while one plays (and through the startled jump's rest) further taps are
   * absorbed, so a storm of taps never stops and restarts his movements or stacks their frames. A tap only
   * moves the frames already mounted: it never changes his pose (see `tapReaction`).
   */
  const tapBusy = () => current.current?.kind === 'tap' || Date.now() < taps.current.until;
  const onPressIn = () => {
    if (reduced || tapBusy()) return;
    current.current?.animation.stop();
    current.current = null;
    resetFrames();
    // Each piece on its own: the tap's reaction takes some of these values over, and the rest must still come to rest.
    Animated.parallel([to(v.sq, 0.06, 70, Easing.out(Easing.quad)), spring(v.posY, 0), spring(v.posX, 0), spring(v.rot, 0), spring(v.tilt, 0)], { stopTogether: false }).start();
  };
  const onPressOut = () => {
    // A press that does not become a tap (a scroll took it) springs back.
    if (!current.current) spring(v.sq, 0, 300, 9).start();
  };
  const onPress = () => {
    if (tapBusy()) return;
    const time = Date.now();
    const t = taps.current;
    feel.press();
    t.count = time - t.last < 1200 ? t.count + 1 : 1;
    t.last = time;
    const reaction = tapReaction(t.count, t.gesture, Math.random);
    t.gesture = reaction.gesture;
    if (t.count >= 3) {
      // Startled: a jump, then a rest before he answers taps again.
      t.count = 0;
      t.until = time + 2200 * slow;
    }
    // Under Reduce Motion he does not move: a blink says he noticed.
    if (reduced) blinkOnce()?.start();
    else perform(gestures[reaction.gesture](), 'tap', () => blinkOnce()?.start());
  };


  // ---- Drawing. Every style below hangs off native-driven values. ----
  const travelHop = travel && !reduced ? travel.progress : null;

  const breathSy = useMemo(() => v.breath.interpolate({ inputRange: [0, 1], outputRange: [1, 1 + life.breath] }), [v, life]);
  const breathSx = useMemo(() => v.breath.interpolate({ inputRange: [0, 1], outputRange: [1, 1 - life.breath * 0.45] }), [v, life]);
  const bounceY = useMemo(() => v.bounce.interpolate({ inputRange: [-1, 0, 1], outputRange: [0, 0, -life.bounce * size] }), [v, life, size]);
  const bounceSy = useMemo(() => v.bounce.interpolate({ inputRange: [-1, 0, 0.5, 1], outputRange: [0.93, 1, 1.03, 1.01] }), [v]);
  const bounceSx = useMemo(() => v.bounce.interpolate({ inputRange: [-1, 0, 0.5, 1], outputRange: [1.06, 1, 0.98, 1] }), [v]);
  const swayDeg = useMemo(() => v.sway.interpolate({ inputRange: [-1, 1], outputRange: [-life.sway, life.sway] }), [v, life]);
  const swayX = useMemo(() => v.sway.interpolate({ inputRange: [-1, 1], outputRange: [-life.sway * size * 0.006, life.sway * size * 0.006] }), [v, life, size]);
  const sqSy = useMemo(() => v.sq.interpolate({ inputRange: [-1, 1], outputRange: [2, 0] }), [v]);
  const sqSx = useMemo(() => v.sq.interpolate({ inputRange: [-1, 1], outputRange: [0.4, 1.6] }), [v]);
  // A turn in the air never goes edge-on: through the middle of the turn the back view shows at most
  // 18% narrowed, flipping sides at the halfway point (see `fly_back`).
  const flipShown = useMemo(
    () => v.flip.interpolate({ inputRange: [-1, -0.5, -0.0001, 0.0001, 0.5, 1], outputRange: [-1, -0.82, -0.82, 0.82, 0.82, 1], extrapolate: 'clamp' }),
    [v],
  );
  // A flight's own moments, on the stage's clock: the glide on held wings, the landing frame, feet out.
  const flightP = flight && !reduced ? flight.progress : null;
  const glideAt = flight?.glide ?? null;
  const landAt = flight?.land ?? 1;
  const glideOn = useMemo(() => (flightP && glideAt ? steps(flightP, [[glideAt[0], glideAt[1]]], [0, 1]) : null), [flightP, glideAt]);
  const landOn = useMemo(() => (flightP && landAt < 1 ? steps(flightP, [[landAt, 1.01]], [0, 1]) : null), [flightP, landAt]);
  // The share of the flight on beaten wings: the cycle shows only then.
  const beating = useMemo(() => {
    const held = glideOn && landOn ? Animated.add(glideOn, landOn) : (glideOn ?? landOn);
    return held ? held.interpolate({ inputRange: [0, 1], outputRange: [1, 0], extrapolate: 'clamp' }) : null;
  }, [glideOn, landOn]);

  // The flight hovers in time with the wing beat: lifted by the downstroke; steady on held wings.
  const hover = useMemo(() => {
    const beat = Animated.multiply(
      Animated.multiply(v.wingOn, v.cycles),
      v.wing.interpolate({ inputRange: [0, 1, 2, 3, 4, 5, 6], outputRange: [0.02, 0.012, -0.012, -0.03, -0.012, 0.012, 0.02].map((k) => k * size) }),
    );
    return beating ? Animated.multiply(beat, beating) : beat;
  }, [v, size, beating]);

  // A hop between places, on the stage's clock: crouch, jump, crouch.
  const hopCrouch = useMemo(() => (travelHop ? steps(travelHop, [[0, 0.16], [0.86, 0.97]], [0, 1]) : null), [travelHop]);
  const hopJump = useMemo(() => (travelHop ? steps(travelHop, [[0.16, 0.86]], [0, 1]) : null), [travelHop]);
  const hopSy = useMemo(
    () => (travelHop ? travelHop.interpolate({ inputRange: [0, 0.12, 0.2, 0.5, 0.82, 0.88, 0.95, 1], outputRange: [1, 0.92, 1.07, 1, 1.04, 0.88, 1.03, 1] }) : null),
    [travelHop],
  );
  // The pose's own crouch and jump for the hop between places, once they have loaded.
  const ownHop = HOPS[now];
  const travelFrames = ownHop && ready.has(ownHop.crouch) && ready.has(ownHop.jump) ? ownHop : IDLE_HOP;

  // Prop poses have no frames to lay over them; Reduce Motion shows poses only. Out of view (`paused`:
  // a tab not shown, a screen under another) for OVERLAY_HOLD_MS, or on a memory warning, he keeps
  // only his pose: each overlay frame decodes to about 2 MB, and every mounted tab and covered screen
  // holding its own twenty of them was memory iOS could end the app for. A quick tab switch keeps them.
  const withOverlays = !shed && !frame && !reduced && !isPropMood(now) && !(layers.before && isPropMood(layers.before));
  const other = layers.other;
  const mounted = useMemo(() => (withOverlays ? overlaysFor(now, other) : []), [withOverlays, now, other]);
  // A frame let go is forgotten as loaded: mounted again it must draw before it is stepped to, or he blanks.
  const [seenMounted, setSeenMounted] = useState(mounted);
  if (seenMounted !== mounted) {
    setSeenMounted(mounted);
    const keep = new Set(mounted);
    if (![...ready].every((f) => keep.has(f))) setReady(new Set([...ready].filter((f) => keep.has(f))));
  }

  /** Each mounted frame's opacity, a native-driven node. */
  const overlay = useMemo(() => {
    const out = new Map<HudhudFrame, Interpolable | Animated.AnimatedMultiplication>();
    const wing = Animated.multiply(v.wingOn, v.cycles);
    const wave = Animated.multiply(v.waveOn, v.cycles);
    const beat = beating ? Animated.multiply(wing, beating) : wing;
    const wingAt = (spans: [number, number][]) => Animated.multiply(beat, steps(v.wing, spans, [0, 6]));
    const waveAt = (spans: [number, number][]) => Animated.multiply(wave, steps(v.wave, spans, [0, 6]));
    const face = FACES[now];
    const back = steps(v.flip, [[-0.5, 0.5]], [-1, 1]);
    const notBack = back.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
    for (const f of mounted) {
      let node: Interpolable | Animated.AnimatedMultiplication | null = null;
      if (face && f === face.half) node = steps(v.blink, [[0.5, 1.5]], [0, 2]);
      else if (face && f === face.closed) node = steps(v.blink, face.half ? [[1.5, 2.5]] : [[0.5, 2.5]], [0, 2]);
      else if (face && f === face.left) node = v.lookL;
      else if (face && f === face.right) node = v.lookR;
      else if (face && f === face.up) node = v.lookU;
      else if (f === 'wave_low') node = waveAt([[0, 1]]);
      else if (f === 'wave_mid') node = waveAt([[1, 2], [5, 6]]);
      else if (f === 'wave') node = waveAt([[2, 3], [4, 5]]);
      else if (f === 'wave_high') node = waveAt([[3, 4]]);
      // The beat: up, half open, mid, down, mid, half open.
      else if (f === 'fly_up') node = wingAt([[0, 1]]);
      else if (f === 'fly_half_open') node = wingAt([[1, 2], [5, 6]]);
      else if (f === 'fly_mid') node = wingAt([[2, 3], [4, 5]]);
      else if (f === 'fly_down') node = wingAt([[3, 4]]);
      else if (f === 'fly_glide') node = glideOn ? Animated.multiply(wing, glideOn) : null;
      else if (f === 'fly_landing') node = landOn ? Animated.multiply(wing, landOn) : null;
      else if (f === 'feather_ruffle') node = v.ruffle;
      else if (f === 'fly_back') node = back;
      else if (HOP_FRAMES.has(f)) {
        const travelled = f === travelFrames.crouch ? hopCrouch : f === travelFrames.jump ? hopJump : null;
        // Under the back view while he turns in the air.
        node = Animated.multiply(travelled ? Animated.add(hopValue(f), travelled) : hopValue(f), notBack);
      }
      // Until a frame has drawn it stays off, and the pose beneath stays on: never a blank bird.
      out.set(f, node && ready.has(f) ? node : new Animated.Value(0));
    }
    return out;
    // `hopValue` reads a map fixed at mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v, mounted, now, beating, glideOn, landOn, hopCrouch, hopJump, travelFrames, ready]);

  // An overlay hides the pose only once fully shown, so no fade shows him see-through.
  const covered = useMemo(() => {
    let sum: Animated.AnimatedNode | null = null;
    for (const node of overlay.values()) sum = sum ? Animated.add(sum as Animated.Value, node) : node;
    return sum ? (sum as Animated.Value).interpolate({ inputRange: [0, 0.97, 1], outputRange: [1, 1, 0], extrapolate: 'clamp' }) : 1;
  }, [overlay]);
  // While a crouch, jump or back view shows, the face, wing, wave and ruffle frames beneath it hide too.
  const body = useMemo(() => {
    let sum: Animated.AnimatedNode | null = null;
    for (const [f, node] of overlay) if (HOP_FRAMES.has(f) || f === 'fly_back') sum = sum ? Animated.add(sum as Animated.Value, node) : node;
    return sum ? (sum as Animated.Value).interpolate({ inputRange: [0, 0.97, 1], outputRange: [1, 1, 0], extrapolate: 'clamp' }) : 1;
  }, [overlay]);

  // The shadow reads every lift at once, a jump frame's drawn height among them.
  const liftTotal = useMemo(() => {
    let sum = Animated.add(Animated.add(v.posY, bounceY), hover);
    for (const [f, node] of overlay) {
      const drawn = JUMP_LIFT[f];
      if (drawn) sum = Animated.add(sum, Animated.multiply(node, -drawn * size));
    }
    if (lift) sum = Animated.add(sum, lift);
    return sum;
  }, [v, bounceY, hover, overlay, size, lift]);
  const showShadow = ground !== false && !isPropMood(now);

  // Every animated node below is built once per change of what it reads, never per render: a node made
  // in render is a new native node on every render (a tap, a frame loading), detached and re-attached to
  // the view while his movements run on it.
  const xf = layers.xf;
  const crossing = layers.before !== null;
  const nowOpacity = useMemo(() => (crossing ? xf.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' }) : 1), [crossing, xf]);
  const beforeOpacity = useMemo(() => (crossing ? xf.interpolate({ inputRange: [0, 0.6, 1], outputRange: [1, 1, 0], extrapolate: 'clamp' }) : 0), [crossing, xf]);
  const moveStyle = useMemo(
    () => ({ transform: [{ translateX: Animated.add(v.posX, swayX) }, { translateY: Animated.add(Animated.add(v.posY, bounceY), hover) }] }),
    [v, swayX, bounceY, hover],
  );
  const squashStyle = useMemo(
    () => ({
      transform: [
        { scaleX: Animated.multiply(Animated.multiply(sqSx, bounceSx), flipShown) },
        { scaleY: hopSy ? Animated.multiply(Animated.multiply(sqSy, bounceSy), hopSy) : Animated.multiply(sqSy, bounceSy) },
      ],
    }),
    [sqSx, bounceSx, flipShown, hopSy, sqSy, bounceSy],
  );
  const breathStyle = useMemo(() => ({ transform: [{ rotate: deg(Animated.add(v.rot, swayDeg)) }, { scaleX: breathSx }, { scaleY: breathSy }] }), [v, swayDeg, breathSx, breathSy]);
  const tiltStyle = useMemo(() => ({ transformOrigin: BODY, transform: [{ rotate: deg(v.tilt) }] }), [v]);
  // The face, wing, wave and ruffle frames hide under a crouch, jump or back view; those replace the whole body.
  const overlayOpacity = useMemo(() => {
    const out = new Map<HudhudFrame, Interpolable | Animated.AnimatedMultiplication>();
    for (const [f, node] of overlay) out.set(f, HOP_FRAMES.has(f) || f === 'fly_back' || body === 1 ? node : Animated.multiply(node, body));
    return out;
  }, [overlay, body]);

  const [announced, setAnnounced] = useState(false);
  const announce = announced
    ? undefined
    : () => {
        setAnnounced(true);
        onReady?.();
      };

  // A frame counts as ready once it has drawn: only then is it ever stepped to. Loads arrive one by
  // one as he mounts (twenty-odd frames), and each change of `ready` rebuilds every opacity node and
  // re-attaches the native graph under him, so they are gathered and applied once a frame. One stable
  // handler per frame, so a render of his never hands the pictures new props.
  const [arrivals] = useState(() => {
    let batch = new Set<HudhudFrame>();
    let frameId: number | null = null;
    const flush = () => {
      frameId = null;
      const got = batch;
      batch = new Set();
      setReady((r) => {
        const fresh = [...got].filter((f) => !r.has(f));
        return fresh.length ? new Set([...r, ...fresh]) : r;
      });
    };
    const handlers = new Map<HudhudFrame, () => void>();
    for (const f of Object.keys(frames) as HudhudFrame[]) {
      handlers.set(f, () => {
        batch.add(f);
        if (frameId === null) frameId = requestAnimationFrame(flush);
      });
    }
    return { handlers, cancel: () => frameId !== null && cancelAnimationFrame(frameId) };
  });
  useEffect(() => () => void arrivals.cancel(), [arrivals]);
  const markReady = (f: HudhudFrame) => arrivals.handlers.get(f);
  const image = (f: HudhudFrame, key: string, opacity: number | Animated.AnimatedNode, onLoad?: () => void) => {
    const n = nudge[f];
    return (
      // The opacity and transform are on a host view (the native driver drives it), the frame in it is
      // drawn by expo-image, which decodes it at the size it is shown rather than at 768 pixels.
      <Animated.View
        key={key}
        pointerEvents="none"
        style={{
          position: 'absolute',
          width: size,
          height: size,
          opacity: opacity as number,
          transformOrigin: FEET,
          // Always three entries: a transform that disappears on a frame swap is diffed to null.
          transform: [{ translateX: (n?.x ?? 0) * size }, { translateY: (n?.y ?? 0) * size }, { scale: n?.scale ?? 1 }],
        }}>
        <Picture source={frames[f]} onLoad={onLoad} accessible={false} style={{ width: size, height: size }} />
      </Animated.View>
    );
  };
  const slots = ([0, 1] as const).map((i) =>
    i === layers.slot ? image(frame ?? restingFrame[now], `slot${i}`, nowOpacity, announce) : image(frame ?? restingFrame[layers.other], `slot${i}`, beforeOpacity),
  );
  // The pose being left is drawn under the pose arriving.
  const ordered = layers.slot === 0 ? [slots[1], slots[0]] : slots;

  const full = { position: 'absolute' as const, left: 0, top: 0, width: size, height: size, transformOrigin: FEET };
  const a11y = accessibilityLabel !== null;

  return (
    <View
      pointerEvents={canTap ? 'box-none' : 'none'}
      // Labelled, he is one image (his tap stays a touch toy); unlabelled he is decoration and no VoiceOver stop (D9).
      accessible={a11y}
      accessibilityRole={a11y ? 'image' : undefined}
      accessibilityLabel={accessibilityLabel ?? undefined}
      style={[{ width: size, height: size }, style]}>
      {showShadow ? <Shadow size={size} tone={ground === 'dark' ? 'dark' : 'light'} lift={liftTotal} /> : null}
      {/* Lift and weight shift: movements, the bounce, the hover, the sway. */}
      <Animated.View style={[full, moveStyle]}>
        {/* Squash and stretch from the feet: movements, the bounce, a hop between places, a turn. */}
        <Animated.View style={[full, squashStyle]}>
          {/* The breath, and the sway with the movements' rotation, about the feet. */}
          <Animated.View style={[full, breathStyle]}>
            {/* The head and shoulders: a tilt about the body. */}
            <Animated.View style={[full, tiltStyle]}>
              <Animated.View style={[full, { opacity: withOverlays ? covered : 1 }]}>{ordered}</Animated.View>
              {mounted.map((f) => image(f, `o-${f}`, overlayOpacity.get(f)!, markReady(f)))}
            </Animated.View>
          </Animated.View>
        </Animated.View>
      </Animated.View>
      {canTap ? (
        <Pressable
          onPressIn={onPressIn}
          onPressOut={onPressOut}
          onPress={onPress}
          // A tap is play, not an action (D9): never a VoiceOver stop. What he says is text beside him, read there.
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          // Only his body: the transparent margins of the frame stay open to whatever is beneath.
          style={{ position: 'absolute', left: size * 0.26, top: size * 0.17, width: size * 0.5, height: size * 0.68 }}
        />
      ) : null}
    </View>
  );
}

/** A soft ellipse under his feet that shrinks and fades as he rises, and spreads a little as he lands. */
function Shadow({ size, tone, lift }: { size: number; tone: 'light' | 'dark'; lift: Animated.AnimatedAddition }) {
  const high = -size * 0.45;
  const scale = lift.interpolate({ inputRange: [high, 0], outputRange: [0.45, 1], extrapolate: 'clamp' });
  const opacity = lift.interpolate({ inputRange: [high, 0], outputRange: [0.2, 1], extrapolate: 'clamp' });
  const w = size * 0.5;
  const h = size * 0.09;
  const id = tone === 'dark' ? 'hudhudShadowDark' : 'hudhudShadowLight';
  const ink = palettes[tone].color.birdShadow;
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
