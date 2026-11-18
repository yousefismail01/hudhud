/**
 * The bird's director: what Hudhud does when something happens to the reciter.
 * One table, following the owner's kit notes (assets/mascot/README.md), so every
 * screen reacts the same way to the same moment. Pure: the stage in
 * src/ui/bird.tsx plays these, this file only decides them.
 */

/** Every pose the kit can show. `fly` is the wing beat (with its glide and landing frames). */
export type BirdMood =
  | 'idle'
  | 'wave'
  | 'thinking'
  | 'encourage'
  | 'celebrate'
  | 'sleep'
  | 'fly'
  | 'reciting'
  | 'listening'
  | 'surprised'
  | 'determined'
  | 'proud'
  | 'comfort'
  | 'guide'
  | 'laugh'
  | 'reading'
  | 'lantern'
  | 'onNode';

/**
 * Poses drawn with a prop in the same image: the mushaf on its rehal, the Lock
 * in lantern, a journey node. They only breathe (a swing would swing the
 * prop), have no blink frame, and need no ground shadow: the prop grounds him.
 */
export const PROP_MOODS: ReadonlySet<BirdMood> = new Set<BirdMood>(['reading', 'lantern', 'onNode']);

export function isPropMood(mood: BirdMood): boolean {
  return PROP_MOODS.has(mood);
}

export const BIRD_MOODS: readonly BirdMood[] = [
  'idle',
  'wave',
  'thinking',
  'encourage',
  'celebrate',
  'sleep',
  'fly',
  'reciting',
  'listening',
  'surprised',
  'determined',
  'proud',
  'comfort',
  'guide',
  'laugh',
  'reading',
  'lantern',
  'onNode',
];

/** Something that happened, as a screen tells the bird. */
export type BirdEvent =
  | 'ratingOpen'
  | 'solid'
  | 'shaky'
  | 'forgot'
  | 'taskDone'
  | 'dayDone'
  | 'streakUp'
  | 'freezeEarned'
  | 'freezeSpent'
  | 'restDay'
  | 'welcome'
  | 'hint'
  | 'idle';

export const BIRD_EVENTS: readonly BirdEvent[] = [
  'ratingOpen',
  'solid',
  'shaky',
  'forgot',
  'taskDone',
  'dayDone',
  'streakUp',
  'freezeEarned',
  'freezeSpent',
  'restDay',
  'welcome',
  'hint',
  'idle',
];

/**
 * A body movement played on top of the mood change. None of them plays under
 * Reduce Motion or while he keeps still.
 * - `hop` small, `jump` joy: through the crouch and jump frames, on an arc;
 * - `bounce` two quick hops; `twirl` a jump that turns round at the top;
 * - `nod` a double dip that reads as "yes, keep going";
 * - `shake` a feather shake; `puff` chest out, leaning back, proud;
 * - `droop` a slow sink and recovery, for comfort; `lean` toward the next step.
 */
export type BirdGesture = 'hop' | 'jump' | 'nod' | 'bounce' | 'twirl' | 'shake' | 'puff' | 'droop' | 'lean';

export const BIRD_GESTURES: readonly BirdGesture[] = ['hop', 'jump', 'bounce', 'twirl', 'nod', 'shake', 'puff', 'droop', 'lean'];

/**
 * One beat of a reaction: hold `mood` for `ms`, or until the next event when
 * `ms` is null (a sticky mood, such as sleep once the day is done).
 */
export type BirdBeat = { mood: BirdMood; ms: number | null; gesture?: BirdGesture };

/**
 * What each event does. A reaction is a short sequence of beats; once it has
 * played, the bird goes back to the mood the screen gave it. `idle` clears
 * anything sticky.
 */
export const REACTIONS: Record<BirdEvent, readonly BirdBeat[]> = {
  // Listening before rating: he waits with the reciter, until they choose.
  ratingOpen: [{ mood: 'listening', ms: null }],
  // Memorization holds: celebrate, then quiet pride.
  solid: [
    { mood: 'celebrate', ms: 2200, gesture: 'jump' },
    { mood: 'proud', ms: 1800, gesture: 'puff' },
  ],
  // Shaky revision: encouragement, with a nod.
  shaky: [{ mood: 'encourage', ms: 2600, gesture: 'nod' }],
  // Revision needs work: reassurance, a soft sink and recovery, no bouncing.
  forgot: [{ mood: 'comfort', ms: 3200, gesture: 'droop' }],
  // Task completed: two happy hops.
  taskDone: [{ mood: 'celebrate', ms: 2400, gesture: 'bounce' }],
  // The whole day's plan is done: a turn in the air, then chest out. (He used to fall asleep on the podium,
  // which read as boredom at the reciter's best moment.)
  dayDone: [
    { mood: 'celebrate', ms: 2400, gesture: 'twirl' },
    { mood: 'proud', ms: null },
  ],
  // Hard-earned consistency: a hop, then chest out.
  streakUp: [
    { mood: 'proud', ms: 900, gesture: 'hop' },
    { mood: 'proud', ms: 1900, gesture: 'puff' },
  ],
  // A surprise reward, then the pride of having earned it.
  freezeEarned: [
    { mood: 'surprised', ms: 1300, gesture: 'jump' },
    { mood: 'proud', ms: 1800, gesture: 'puff' },
  ],
  // A freeze kept the streak: reassurance, nothing was lost.
  freezeSpent: [{ mood: 'comfort', ms: 2800, gesture: 'nod' }],
  // A rest day: he rests too.
  restDay: [{ mood: 'sleep', ms: null }],
  // Greeting, returning to the app.
  welcome: [{ mood: 'wave', ms: 2400, gesture: 'hop' }],
  // Pointing toward the next lesson.
  hint: [{ mood: 'guide', ms: 2600, gesture: 'lean' }],
  // Back to whatever the screen asked for.
  idle: [],
};

export function reactionFor(event: BirdEvent): readonly BirdBeat[] {
  return REACTIONS[event];
}

/** Late enough that he would rather be asleep: 22:00 to 03:59, local time. */
export function isNight(now: Date): boolean {
  const hour = now.getHours();
  return hour >= 22 || hour < 4;
}

/**
 * The mood a screen should give him when nothing is happening, from the time
 * and the reciter's day. In order: asleep at night, on a rest day or once the
 * day's plan is done; determined when a rescue task is waiting; otherwise the
 * screen's own choice (idle when it has none).
 */
export function restingMood({
  now,
  dayDone = false,
  restDay = false,
  rescueWaiting = false,
  fallback = 'idle',
}: {
  now: Date;
  dayDone?: boolean;
  restDay?: boolean;
  rescueWaiting?: boolean;
  fallback?: BirdMood;
}): BirdMood {
  // Asleep on a rest day and at night; a finished day is something to be proud of, not tired from.
  if (restDay || isNight(now)) return 'sleep';
  if (dayDone) return 'proud';
  if (rescueWaiting) return 'determined';
  return fallback;
}

/**
 * Whether he should wave hello: the first time he is seen on a given local
 * day. `lastGreeted` is the day key of the last wave, or null if never.
 */
export function shouldGreet(today: string, lastGreeted: string | null): boolean {
  return today !== lastGreeted;
}

/**
 * A pose close enough to `mood` that a brief swap to it and back reads as a
 * thought crossing his mind rather than a change of state. Empty where any
 * swap would mean something (celebrate, sleep, the flight).
 */
export const NEIGHBOURS: Record<BirdMood, readonly BirdMood[]> = {
  idle: ['listening', 'thinking', 'proud'],
  thinking: ['listening', 'idle'],
  listening: ['thinking', 'idle'],
  reciting: [],
  proud: ['idle', 'guide'],
  guide: ['determined', 'idle'],
  determined: ['guide', 'proud'],
  encourage: ['guide'],
  comfort: ['listening'],
  wave: [],
  celebrate: [],
  sleep: [],
  fly: [],
  surprised: [],
  laugh: [],
  reading: [],
  lantern: [],
  onNode: [],
};

/** The idle moments he can fill a quiet gap with (blinks run on their own clock). */
export type Fidget = 'tilt' | 'hop' | 'doubleBlink' | 'glance' | 'peek' | 'shake' | 'lookUp' | 'stretch';

/**
 * The poses with a drawn blink (the owner's level 2 and 3 frames). These blink
 * on their own clock, as idle always has; the rest only breathe and sway.
 */
export const BLINKING_MOODS: ReadonlySet<BirdMood> = new Set<BirdMood>(['idle', 'guide', 'proud', 'thinking', 'listening']);

/**
 * The poses with drawn looks (left, right, up): a glance turns the head on the
 * frames; elsewhere it leans the body. Proud is not here: its eye is closed in
 * contentment, and its look frames open a small dark eye that reads as a
 * different bird for a moment, so proud only blinks.
 */
export const LOOKING_MOODS: ReadonlySet<BirdMood> = new Set<BirdMood>(['idle', 'guide', 'thinking', 'listening']);

/**
 * Which fidgets suit a mood. Excited and sleeping poses get none: he is
 * already moving, or should be left alone. Poses with drawn blinks and looks
 * also double-blink and look up; the others glance with the body.
 */
export function fidgetsFor(mood: BirdMood): readonly Fidget[] {
  if (mood === 'idle') return ['tilt', 'hop', 'doubleBlink', 'glance', 'peek', 'shake', 'lookUp', 'stretch'];
  if (NEIGHBOURS[mood].length === 0) return [];
  const face: Fidget[] = [...(BLINKING_MOODS.has(mood) ? (['doubleBlink'] as const) : []), ...(LOOKING_MOODS.has(mood) ? (['lookUp'] as const) : [])];
  return ['tilt', 'glance', 'peek', 'hop', 'shake', 'stretch', ...face];
}

/**
 * A flight long enough to glide: past this many milliseconds the middle of the
 * arc is flown on held wings rather than beaten ones.
 */
export const GLIDE_FROM_MS = 600;
export function glides(plan: { ms: number }): boolean {
  return plan.ms >= GLIDE_FROM_MS;
}

/**
 * Pick the next fidget and the wait before it, from a random source in [0, 1).
 * Gaps are irregular (7 to 18 seconds) so nothing reads as a loop, and the
 * same fidget never plays twice running. Between them he is never still: he
 * breathes, sways and blinks on clocks of his own.
 */
export function nextFidget(
  mood: BirdMood,
  last: Fidget | null,
  random: () => number,
): { fidget: Fidget; wait: number } | null {
  const options = fidgetsFor(mood).filter((f) => f !== last);
  if (options.length === 0) return null;
  const fidget = options[Math.min(options.length - 1, Math.floor(random() * options.length))];
  const wait = Math.round(7000 + random() * 11000);
  return { fidget, wait };
}

/** Pick a neighbouring pose for a `peek`, or null when the mood has none. */
export function peekFor(mood: BirdMood, random: () => number): BirdMood | null {
  const options = NEIGHBOURS[mood];
  if (options.length === 0) return null;
  return options[Math.min(options.length - 1, Math.floor(random() * options.length))];
}

/**
 * How a change of pose moves: the size of the squash before the swap, the
 * stretch after it, how far he lifts, and the time each stage takes.
 */
export type BirdTransition = {
  kind: 'fade' | 'calm' | 'lively' | 'big' | 'settle' | 'takeoff' | 'land';
  squash: number;
  stretch: number;
  /** Fraction of his size he rises on the stretch. */
  lift: number;
  /** Anticipate, overshoot, settle back, come to rest. */
  ms: readonly [number, number, number, number];
};

const CALM_SET = new Set<BirdMood>(['idle', 'thinking', 'listening', 'reciting', 'proud', 'comfort', 'guide', 'determined']);

/** Reduce Motion, and any change while he is keeping still: a short cross-fade, no movement. */
export const FADE: BirdTransition = { kind: 'fade', squash: 0, stretch: 0, lift: 0, ms: [60, 60, 60, 60] };

export function transitionFor(from: BirdMood, to: BirdMood): BirdTransition {
  // A prop must not squash with him: change in or out of one by a soft cross-fade.
  if (isPropMood(from) || isPropMood(to)) return { ...FADE, ms: [70, 70, 70, 70] };
  if (from === 'fly') return { kind: 'land', squash: 0.14, stretch: 0.07, lift: 0.07, ms: [90, 170, 170, 200] };
  if (to === 'fly') return { kind: 'takeoff', squash: 0.1, stretch: 0.1, lift: 0.05, ms: [110, 160, 120, 120] };
  if (to === 'celebrate' || to === 'surprised') return { kind: 'big', squash: 0.13, stretch: 0.12, lift: 0.13, ms: [120, 190, 170, 220] };
  if (to === 'sleep' || to === 'comfort') return { kind: 'settle', squash: 0.05, stretch: 0.015, lift: 0, ms: [220, 260, 220, 260] };
  if (CALM_SET.has(from) && CALM_SET.has(to)) return { kind: 'calm', squash: 0.04, stretch: 0.03, lift: 0.01, ms: [110, 150, 130, 160] };
  return { kind: 'lively', squash: 0.08, stretch: 0.07, lift: 0.05, ms: [110, 170, 150, 190] };
}

/** A place on screen, in window points. */
export type BirdRect = { x: number; y: number; width: number; height: number };

/**
 * How a flight goes: the offset he starts from (relative to where he lands),
 * the arc and the time. `hop` when the places are close and the same size: he
 * jumps there through the crouch and jump frames instead of flying.
 */
export type FlightPlan = { dx: number; dy: number; arc: number; scale: number; mirror: boolean; ms: number; hop?: boolean };

/**
 * A slot is ready to be measured once it is drawn at (nearly) its full size.
 * Inside a parent that pops in from scale 0 it first measures 0 by 0, then
 * small and off-centre; flying to that would land him in the wrong place.
 */
export function usableRect(rect: BirdRect | null, size: number): rect is BirdRect {
  return rect !== null && rect.width >= size * 0.9 && rect.height >= size * 0.9;
}

/** Retry a measure on the next frame for about a second, then draw him where he is. */
export const MEASURE_TRIES = 60;

/** A move between two slots: feet to feet, along an arc, scaling between their sizes. Null when too short to fly. */
export function planMove(from: BirdRect, to: BirdRect): FlightPlan | null {
  const dx = from.x + from.width / 2 - (to.x + to.width / 2);
  const dy = from.y + from.height - (to.y + to.height);
  const distance = Math.hypot(dx, dy);
  if (distance < 24) return null;
  const size = Math.max(from.width, to.width);
  if (distance <= size * HOP_REACH && Math.abs(from.width - to.width) <= size * 0.1) {
    return {
      dx,
      dy,
      arc: Math.round(Math.max(size * 0.35, distance * 0.3)),
      scale: to.width ? from.width / to.width : 1,
      mirror: dx > 0,
      ms: Math.round(Math.min(720, 460 + distance * 0.6)),
      hop: true,
    };
  }
  return {
    dx,
    dy,
    arc: Math.min(110, 24 + distance * 0.15),
    scale: to.width ? from.width / to.width : 1,
    mirror: dx > 0,
    ms: Math.round(Math.min(950, Math.max(520, 420 + distance * 0.6))),
  };
}

/** A move this short (in his sizes) between slots of one size is a hop, not a flight. */
export const HOP_REACH = 2.4;

/**
 * What he does when tapped, varied so it never reads as a button: a movement
 * other than the last one, from a random source in [0, 1). A third tap in a
 * row is always a startled jump.
 *
 * A tap never changes his pose: a pose he is not already showing would mount
 * and decode its picture and its overlay frames on the main thread on every
 * tap, and a run of taps swapped poses faster than they could settle
 * (docs/CRASH_HUNT.md, 2026-11-17, the bird). Every tap reaction is a movement
 * of the frames already mounted (his body, his crouch and jump, his face).
 */
export type TapReaction = { gesture: BirdGesture };
const TAPS: readonly TapReaction[] = [{ gesture: 'hop' }, { gesture: 'shake' }, { gesture: 'twirl' }, { gesture: 'puff' }, { gesture: 'bounce' }, { gesture: 'nod' }];
export function tapReaction(count: number, last: BirdGesture | null, random: () => number): TapReaction {
  if (count >= 3) return { gesture: 'jump' };
  const options = TAPS.filter((t) => t.gesture !== last);
  return options[Math.min(options.length - 1, Math.floor(random() * options.length))];
}

/** An entrance from just beyond an edge of the window. */
export function planEntry(from: 'above' | 'left' | 'right', to: BirdRect, windowWidth: number): FlightPlan {
  const [dx, dy] =
    from === 'left'
      ? [-(to.x + to.width) - 16, -to.height * 0.9]
      : from === 'right'
        ? [windowWidth - to.x + 16, -to.height * 0.9]
        : [to.width * 0.7, -(to.y + to.height) - 16];
  return { dx, dy, arc: from === 'above' ? 36 : 44, scale: 1, mirror: dx > 0, ms: from === 'above' ? 900 : 980 };
}
