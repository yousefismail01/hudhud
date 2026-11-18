import { type ComponentRef, createContext, memo, type ReactNode, type RefObject, use, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, Dimensions, Easing, Keyboard, PixelRatio, type StyleProp, View, type ViewStyle } from 'react-native';
// The route's focus, read without throwing outside a route (onboarding, the startup error).
import { IsFocusedContext } from 'expo-router/build/react-navigation/core/useIsFocused';

import {
  type BirdEvent,
  type BirdGesture,
  glides,
  MEASURE_TRIES,
  planEntry,
  planMove,
  reactionFor,
  shouldGreet,
  usableRect,
} from '@/lib/bird-director';
import { dayKey } from '@/lib/strength';
import { useReducedMotion } from '@/components/motion';
import { useScheme } from '@/ui/tokens';
import { type GlanceDirection, Hudhud, type HudhudFlight, type HudhudMood } from '@/ui/hudhud';

/**
 * Hudhud lives in exactly one place on a screen. Each screen wraps its content
 * in a BirdStage; every Bird inside asks the stage for the one slot. Only the
 * highest-priority request is drawn (the latest wins a tie), so a sheet that
 * needs him takes him from the page behind it, and a second bird can never be
 * drawn by accident. The others keep their space empty.
 *
 * When the slot changes hands he flies there: the new Bird measures both
 * places, and in one commit the old one empties while the new one draws him
 * at the old spot and flies him home along an arc. There is exactly one bird
 * on every frame. The stage is also his director: `useBird().react(event)`
 * plays the kit's reaction for a moment (src/lib/bird-director.ts) on
 * whichever Bird holds the slot.
 *
 * Recommended use from a screen: `useBirdEvent(event)` to react when
 * something happens, `useBirdQuiet(reciting)` to keep him still during a
 * recitation, and `useBird().react(...)` from handlers. `useBird()` is
 * referentially stable, so it is safe in any effect's dependencies.
 */
type Host = ComponentRef<typeof View>;
type Rect = { x: number; y: number; width: number; height: number };
type Trip = {
  kind: 'move' | 'enter' | 'fade';
  dx: number;
  dy: number;
  arc: number;
  scale: number;
  mirror: boolean;
  ms: number;
  /** A short move between slots of one size: a hop on the crouch and jump frames, not a flight. */
  hop?: boolean;
  key: number;
};
type Member = {
  size: number;
  rect: Rect | null;
  measure: (done: (rect: Rect | null) => void) => void;
  launch: (trip: Trip | null) => void;
};
type Claim = { id: string; priority: number; at: number; arrive: boolean };
/** A reaction's mood (null keeps the screen's) and the movement to play with it. */
type Reaction = { mood: HudhudMood | null; cue: { gesture: BirdGesture; key: number } | null };

type Stage = {
  owner: string | null;
  /** The Bird that draws him now. */
  shown: string | null;
  /** The Bird that has been handed the slot (a flight may still be landing). */
  drawn: string | null;
  /** The Bird drawing him out of sight until his first frame has loaded. */
  preparing: string | null;
  ready: (id: string) => void;
  claim: (id: string, priority: number, arrive: boolean) => void;
  release: (id: string) => void;
  join: (id: string, member: Member) => void;
  leave: (id: string) => void;
  handover: (id: string, rect: Rect | null, arrive: boolean, from: 'above' | 'left' | 'right') => void;
  reaction: Reaction | null;
  react: (event: BirdEvent) => void;
  quiet: boolean;
  setQuiet: (on: boolean) => void;
  reduceMotion: boolean;
  /** The screen is in view: out of view, every loop stops. */
  focused: boolean;
  night: boolean;
  slow: number;
  canFidget: () => boolean;
  look: RefObject<Host | null>;
};
const StageContext = createContext<Stage | null>(null);

/** The director's controls, kept apart from the stage's state so their identity never changes. */
type BirdActions = {
  react: (event: BirdEvent) => void;
  /** One movement on its own, keeping his pose (ignored while quiet). */
  gesture: (gesture: BirdGesture) => void;
  setQuiet: (on: boolean) => void;
  readonly quiet: boolean;
};
const NO_ACTIONS: BirdActions = { react: () => {}, gesture: () => {}, setQuiet: () => {}, quiet: false };
const ActionsContext = createContext<BirdActions | null>(null);

const RECENT_MS = 700;
let lastGreeted: string | null = null;

const measureView = (view: Host | null, done: (rect: Rect | null) => void) => {
  if (!view) return done(null);
  view.measureInWindow((x, y, width, height) => done(width || height ? { x, y, width, height } : null));
};

let tripKey = 0;
function moveTrip(from: Rect, to: Rect): Trip | null {
  const plan = planMove(from, to);
  return plan ? { kind: 'move', ...plan, key: ++tripKey } : null;
}
function enterTrip(from: 'above' | 'left' | 'right', to: Rect): Trip {
  return { kind: 'enter', ...planEntry(from, to, Dimensions.get('window').width), key: ++tripKey };
}

export function BirdStage({
  children,
  quiet: quietProp = false,
  night = false,
  reduceMotion,
  slowMotion = 1,
}: {
  children: ReactNode;
  /** Stretch every movement by this factor (the review bench uses it). */
  slowMotion?: number;
  /** A recitation or Lock in session is in progress: he keeps still, and reacts only after. */
  quiet?: boolean;
  /** The dark Lock in canvas: his shadow is tuned for it. */
  night?: boolean;
  /** Override iOS Reduce Motion for every Bird here (the demo route uses it). */
  reduceMotion?: boolean;
}) {
  const systemReduced = useReducedMotion();
  const reduced = reduceMotion ?? systemReduced;
  const focused = use(IsFocusedContext) ?? true;
  const [claims, setClaims] = useState<Claim[]>([]);
  const [drawn, setDrawn] = useState<string | null>(null);
  const [departed, setDeparted] = useState<{ rect: Rect } | null>(null);
  const [preparing, setPreparing] = useState<string | null>(null);
  const members = useRef(new Map<string, Member>());
  const live = useRef({
    claims: [] as Claim[],
    drawn: null as string | null,
    preparing: null as string | null,
    departed: null as { rect: Rect } | null,
    reduced,
  });
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const busy = useRef({ touching: false, lastTouch: 0, keyboard: false });
  const look = useRef<Host | null>(null);

  useEffect(() => {
    live.current.reduced = reduced;
  }, [reduced]);

  const ownerOf = (list: Claim[]) => (list.length === 0 ? null : [...list].sort((a, b) => b.priority - a.priority || b.at - a.at)[0].id);

  const claim = useCallback((id: string, priority: number, arrive: boolean) => {
    setClaims((list) => {
      const next = [...list.filter((c) => c.id !== id), { id, priority, arrive, at: Date.now() + list.length / 1000 }];
      live.current.claims = next;
      return next;
    });
  }, []);

  const release = useCallback((id: string) => {
    setClaims((list) => {
      const next = list.filter((c) => c.id !== id);
      live.current.claims = next;
      return next;
    });
    if (live.current.drawn === id) {
      // He leaves from here: whoever takes the slot next flies from this spot.
      const rect = members.current.get(id)?.rect ?? null;
      live.current.drawn = null;
      setDrawn(null);
      if (rect) {
        const left = { rect };
        live.current.departed = left;
        setDeparted(left);
        timers.current.push(
          setTimeout(() => {
            if (live.current.departed === left) {
              live.current.departed = null;
              setDeparted(null);
            }
          }, RECENT_MS),
        );
      }
    }
  }, []);

  const join = useCallback((id: string, member: Member) => void members.current.set(id, member), []);
  const leave = useCallback((id: string) => void members.current.delete(id), []);

  const commit = useCallback((id: string) => {
    if (live.current.drawn === id || ownerOf(live.current.claims) !== id || !members.current.has(id)) return;
    live.current.drawn = id;
    live.current.departed = null;
    live.current.preparing = null;
    setDrawn(id);
    setDeparted(null);
    setPreparing(null);
  }, []);

  const handover = useCallback((id: string, rect: Rect | null, arrive: boolean, from: 'above' | 'left' | 'right') => {
    const me = members.current.get(id);
    if (!me || ownerOf(live.current.claims) !== id || live.current.drawn === id || live.current.preparing === id) return;
    if (rect) me.rect = rect;
    const prevId = live.current.drawn;
    const finish = (trip: Trip | null) => {
      if (ownerOf(live.current.claims) !== id || !members.current.has(id)) return;
      me.launch(trip);
      if (trip || (prevId && members.current.has(prevId))) {
        // A fresh image draws nothing until it has loaded: the old Bird keeps
        // him on screen while this one loads out of sight, then they swap.
        live.current.preparing = id;
        setPreparing(id);
        timers.current.push(setTimeout(() => commit(id), 300));
      } else {
        commit(id);
      }
    };
    const prev = prevId ? members.current.get(prevId) : undefined;
    const departedFrom = live.current.departed;
    if (!rect) {
      // Never measured at full size: draw him where he is, without a flight.
      finish(null);
    } else if (live.current.reduced) {
      // No flight: he appears in the new place, softly.
      finish(prev || departedFrom ? { kind: 'fade', dx: 0, dy: 0, arc: 0, scale: 1, mirror: false, ms: 220, key: ++tripKey } : null);
    } else if (prev) {
      prev.measure((old) => finish(old ? moveTrip(old, rect) : null));
    } else if (departedFrom) {
      finish(moveTrip(departedFrom.rect, rect));
    } else if (arrive) {
      finish(enterTrip(from, rect));
    } else {
      finish(null);
    }
  }, [commit]);

  // The director.
  const [reaction, setReaction] = useState<Reaction | null>(null);
  const [quietState, setQuiet] = useState(false);
  const quiet = quietProp || quietState;
  const quietRef = useRef(quiet);
  const pending = useRef<BirdEvent | null>(null);
  const beatTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cueKey = useRef(0);
  const react = useCallback((event: BirdEvent) => {
    if (quietRef.current) {
      // Never during a recitation: he keeps the latest news for afterwards.
      pending.current = event;
      return;
    }
    clearTimeout(beatTimer.current);
    const beats = reactionFor(event);
    const play = (i: number) => {
      if (i >= beats.length) {
        setReaction(null);
        return;
      }
      const beat = beats[i];
      setReaction({ mood: beat.mood, cue: beat.gesture ? { gesture: beat.gesture, key: ++cueKey.current } : null });
      if (beat.ms !== null) beatTimer.current = setTimeout(() => play(i + 1), beat.ms);
    };
    play(0);
  }, []);
  const gesture = useCallback((g: BirdGesture) => {
    if (quietRef.current) return;
    setReaction((r) => ({ mood: r?.mood ?? null, cue: { gesture: g, key: ++cueKey.current } }));
  }, []);
  // `react`, `gesture` and `setQuiet` are stable, so this object never changes identity.
  const actions = useMemo<BirdActions>(
    () => ({
      react,
      gesture,
      setQuiet,
      get quiet() {
        return quietRef.current;
      },
    }),
    [react, gesture],
  );
  useEffect(() => {
    quietRef.current = quiet;
    if (!quiet && pending.current) {
      const event = pending.current;
      pending.current = null;
      react(event);
    }
  }, [quiet, react]);

  useEffect(() => {
    const k = busy.current;
    const show = Keyboard.addListener('keyboardWillShow', () => (k.keyboard = true));
    const hide = Keyboard.addListener('keyboardWillHide', () => (k.keyboard = false));
    const pendingTimers = timers.current;
    return () => {
      show.remove();
      hide.remove();
      pendingTimers.forEach(clearTimeout);
      clearTimeout(beatTimer.current);
    };
  }, []);
  const canFidget = useCallback(() => {
    const k = busy.current;
    return !k.touching && !k.keyboard && Date.now() - k.lastTouch > 2500;
  }, []);

  const owner = useMemo(() => ownerOf(claims), [claims]);
  const ownerClaim = claims.find((c) => c.id === owner);
  const shown =
    drawn !== null && claims.some((c) => c.id === drawn) ? drawn : ownerClaim && !ownerClaim.arrive && !departed && drawn === null ? owner : null;

  const asking = claims.length;
  useEffect(() => {
    // Not an error: the stage hides all but one (a sheet taking him is fine).
    // Said once each time the count rises past one, not on every render.
    if (__DEV__ && asking > 1) console.debug(`BirdStage: ${asking} birds asked for the slot; only one is drawn.`);
  }, [asking]);
  const value = useMemo(
    () => ({ owner, shown, drawn, preparing, ready: commit, claim, release, join, leave, handover, reaction, react, quiet, setQuiet, reduceMotion: reduced, focused, night, slow: slowMotion, canFidget, look }),
    [owner, shown, drawn, preparing, commit, claim, release, join, leave, handover, reaction, react, quiet, reduced, focused, night, slowMotion, canFidget],
  );
  return (
    <ActionsContext value={actions}>
    <StageContext value={value}>
      {/* Takes no space: it only notices touches so he never fidgets under the reciter's finger. */}
      <View
        style={{ display: 'contents' }}
        onTouchStart={() => {
          busy.current.touching = true;
          busy.current.lastTouch = Date.now();
        }}
        onTouchEnd={() => {
          busy.current.touching = false;
          busy.current.lastTouch = Date.now();
        }}
        onTouchCancel={() => {
          busy.current.touching = false;
        }}>
        {children}
      </View>
    </StageContext>
    </ActionsContext>
  );
}

/**
 * The director, for screens. The one recommended way:
 *
 *   const bird = useBird();            // stable: safe in any effect's deps
 *   useBirdEvent(rated ? rating : null); // react once each time the event changes
 *   useBirdQuiet(reciting);              // still while true, and on unmount released
 *   bird.react('taskDone');              // or imperatively, from a handler
 *
 * `react` and `setQuiet` never change identity, so
 * `useEffect(() => bird.react(x), [bird, x])` is safe. Reactions sent while
 * quiet are held and played when quiet ends.
 */
export function useBird() {
  const actions = use(ActionsContext);
  return actions ?? NO_ACTIONS;
}

/** Play `event` whenever it (or `key`) changes; null or undefined plays nothing. */
export function useBirdEvent(event: BirdEvent | null | undefined, key?: unknown) {
  const { react } = useBird();
  useEffect(() => {
    if (event) react(event);
  }, [event, key, react]);
}

/** Keep him still while `on` (a recitation or Lock in session in progress). */
export function useBirdQuiet(on: boolean) {
  const { setQuiet } = useBird();
  useEffect(() => {
    setQuiet(on);
    return () => setQuiet(false);
  }, [on, setQuiet]);
}

/** Attach to the screen's primary action: when he glances around, he looks there. */
export function useBirdLook(): RefObject<Host | null> {
  const stage = use(StageContext);
  const fallback = useRef<Host | null>(null);
  return stage?.look ?? fallback;
}

/**
 * Hudhud, placed: with `arrive` he flies in from an edge on his wing beat and
 * lands with a bounce. If he is already on the screen, he flies here from
 * where he was instead. With Reduce Motion on he simply appears. Decorative
 * unless given a label.
 *
 * Memoised: a parent's render (a press state, a selection beside him, as on a
 * juz path where he stands inside a node's pressable) never renders him again
 * unless his own props change. Pass `style` from a StyleSheet to keep it so.
 */
export const Bird = memo(function Bird({
  mood,
  size: asked,
  arrive = false,
  from = 'above',
  priority = 0,
  style,
  label,
  ground = true,
  tappable = false,
  greet = false,
  alive = true,
}: {
  /** The screen's mood for him. A director reaction plays over it for a moment. */
  mood?: HudhudMood;
  size: number;
  arrive?: boolean;
  /** Where the flight starts. */
  from?: 'above' | 'left' | 'right';
  /** A sheet or overlay asks with a higher priority, taking him from the page. */
  priority?: number;
  style?: StyleProp<ViewStyle>;
  label?: string;
  /** The soft shadow under his feet. False where he stands on artwork that grounds him (a path node, the podium). */
  ground?: boolean | 'light' | 'dark';
  /** Let the reciter tap him. Needs `label`-worthy context: leave off where he only decorates. */
  tappable?: boolean;
  /** Wave hello the first time he is seen today. */
  greet?: boolean;
  /** Fidget now and then. */
  alive?: boolean;
}) {
  // Whole device pixels: a fractional size or offset resamples his bitmaps and softens him.
  const size = PixelRatio.roundToNearestPixel(asked);
  const stage = use(StageContext);
  const id = useId();
  const systemReduced = useReducedMotion();
  const reduced = stage?.reduceMotion ?? systemReduced;
  const view = useRef<Host | null>(null);
  const memberRef = useRef<Member | null>(null);
  const [flight] = useState(() => new Animated.Value(1));
  const [trip, setTrip] = useState<Trip | null>(null);
  const [solo] = useState(() => ({ arrive: arrive && !reduced }));

  const claim = stage?.claim;
  const release = stage?.release;
  const join = stage?.join;
  const leave = stage?.leave;
  // Layout effects, all of them: the slot changes hands before the next paint,
  // so there is never a frame with no bird. The claim comes first so that on
  // unmount `release` still finds this Bird's last position.
  useLayoutEffect(() => {
    claim?.(id, priority, arrive);
    return () => release?.(id);
  }, [claim, release, id, priority, arrive]);
  useLayoutEffect(() => {
    if (!join || !leave) return;
    const member: Member = {
      size,
      rect: null,
      measure: (done) => measureView(view.current, done),
      launch: (next) => {
        flight.setValue(next ? 0 : 1);
        setTrip(next);
      },
    };
    memberRef.current = member;
    join(id, member);
    measureView(view.current, (rect) => {
      if (rect) member.rect = rect;
    });
    return () => leave(id);
  }, [join, leave, id, size, flight]);

  const isOwner = stage?.owner === id;
  const isDrawn = stage?.drawn === id;
  const handover = stage?.handover;
  useLayoutEffect(() => {
    if (!handover || !isOwner || isDrawn) return;
    // Fabric measures synchronously, so the handover usually commits before
    // paint. A slot not yet at full size (a parent popping in from scale 0, a
    // sheet still opening) is measured again each frame for about a second;
    // after that he is drawn in place, without a flight.
    let live = true;
    let frame = 0;
    let tries = 0;
    const attempt = () =>
      measureView(view.current, (rect) => {
        if (!live) return;
        if (usableRect(rect, size)) handover(id, rect, arrive, from);
        else if (++tries < MEASURE_TRIES) frame = requestAnimationFrame(attempt);
        else handover(id, null, arrive, from);
      });
    attempt();
    return () => {
      live = false;
      cancelAnimationFrame(frame);
    };
  }, [handover, isOwner, isDrawn, id, arrive, from, size]);

  // Without a stage (a stray Bird) the old entrance still works on its own.
  const [soloFlying, setSoloFlying] = useState(solo.arrive);
  useEffect(() => {
    if (stage || !solo.arrive) return;
    flight.setValue(0);
    const animation = Animated.timing(flight, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    animation.start(() => setSoloFlying(false));
    return () => animation.stop();
  }, [stage, solo, flight]);

  const slow = stage?.slow ?? 1;
  useEffect(() => {
    if (!trip || !isDrawn) return;
    flight.setValue(0);
    const animation = Animated.timing(flight, {
      toValue: 1,
      duration: trip.ms * slow,
      // A hop's clock is linear: its crouch, arc and landing are shaped by the interpolations below.
      easing: trip.kind === 'enter' ? Easing.out(Easing.cubic) : trip.kind === 'fade' || trip.hop ? Easing.linear : Easing.inOut(Easing.sin),
      useNativeDriver: true,
    });
    // Finished or cut short, a flight always ends with him landed in place.
    animation.start(() => setTrip((current) => (current?.key === trip.key ? null : current)));
    return () => animation.stop();
  }, [trip, flight, slow, isDrawn]);

  const react = stage?.react;
  useEffect(() => {
    if (!greet || !react) return;
    const today = dayKey(Date.now());
    if (shouldGreet(today, lastGreeted)) {
      lastGreeted = today;
      react('welcome');
    }
  }, [greet, react]);

  const glance = useCallback(
    () =>
      new Promise<GlanceDirection | null>((resolve) => {
        const target = stage?.look.current ?? null;
        if (!target) return resolve(null);
        measureView(view.current, (me) =>
          measureView(target, (there) => {
            if (!me || !there) return resolve(null);
            const dx = there.x + there.width / 2 - (me.x + me.width / 2);
            const dy = there.y + there.height / 2 - (me.y + me.height / 2);
            resolve(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');
          }),
        );
      }),
    [stage],
  );

  if (__DEV__ && !stage) console.warn('Bird rendered outside a BirdStage: wrap the screen so Hudhud stays in one place.');
  const drawnHere = stage ? stage.shown === id : true;
  const preparingHere = !!stage && stage.preparing === id && !drawnHere;
  const ready = stage?.ready;

  // On the dark theme, as at night, his shadow is the deeper one tuned for a dark canvas.
  const dark = useScheme() === 'dark';
  const shadowTone = ground === false ? false : ground === 'dark' || (ground === true && (stage?.night || dark)) ? 'dark' : 'light';
  const hopping = trip !== null && trip.kind === 'move' && !!trip.hop;
  const flying = trip !== null && trip.kind !== 'fade' && !hopping;
  // The flight's held-wing stretch and its landing frame, placed in time and given to Hudhud on the
  // eased clock he reads: a long flight glides through its middle, every flight puts its feet out last.
  const flightPlan = useMemo<HudhudFlight | null>(() => {
    if (!trip || !flying) return null;
    const eased = trip.kind === 'enter' ? (t: number) => 1 - (1 - t) ** 3 : (t: number) => (1 - Math.cos(Math.PI * t)) / 2;
    return {
      progress: flight,
      glide: glides(trip) ? [eased(0.3), eased(0.68)] : null,
      land: eased(0.88),
    };
  }, [trip, flying, flight]);
  // The solo flight is only for a Bird outside a stage: inside one it never ends, and he would fly in place for good.
  const shownMood: HudhudMood = (flying || (!stage && soloFlying)) && !reduced ? 'fly' : (stage?.reaction?.mood ?? mood ?? 'idle');

  let motionStyle: Animated.WithAnimatedValue<ViewStyle> | undefined;
  let lift: Animated.AnimatedInterpolation<number> | undefined;
  if (trip && trip.kind === 'fade') {
    motionStyle = { opacity: flight };
  } else if (trip && hopping) {
    // A hop: he crouches in place, flies the arc on the jump frame (eased: fast off the ground, hanging
    // at the top), and lands with a squash, all on one linear clock that Hudhud reads too.
    const air = [0.16, 0.3, 0.43, 0.51, 0.59, 0.72, 0.86];
    const p = (t: number) => (t - 0.16) / 0.7;
    const along = (t: number) => {
      const x = p(t);
      return x * x * (3 - 2 * x);
    };
    const input = [0, ...air, 1];
    motionStyle = {
      transform: [
        { translateX: flight.interpolate({ inputRange: input, outputRange: [trip.dx, ...air.map((t) => trip.dx * (1 - along(t))), 0] }) },
        { translateY: flight.interpolate({ inputRange: input, outputRange: [trip.dy, ...air.map((t) => trip.dy * (1 - along(t)) - trip.arc * 4 * p(t) * (1 - p(t))), 0] }) },
        { scaleX: trip.mirror ? -1 : 1 },
      ],
    };
    lift = flight.interpolate({ inputRange: [0, 0.16, 0.51, 0.86, 1], outputRange: [0, 0, -trip.arc, 0, 0] });
  } else if (trip) {
    const steps = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
    const dir = trip.mirror ? -1 : 1;
    motionStyle = {
      transform: [
        { translateX: flight.interpolate({ inputRange: [0, 1], outputRange: [trip.dx, 0] }) },
        { translateY: flight.interpolate({ inputRange: steps, outputRange: steps.map((p) => trip.dy * (1 - p) - trip.arc * 4 * p * (1 - p)) }) },
        { scale: flight.interpolate({ inputRange: [0, 1], outputRange: [trip.scale, 1] }) },
        // Banking into the flight and leveling out to land; a little stretched by speed mid-air.
        { rotate: flight.interpolate({ inputRange: [0, 0.25, 0.75, 0.92, 1], outputRange: ['0deg', `${-7 * dir}deg`, `${-4 * dir}deg`, `${3 * dir}deg`, '0deg'] }) },
        { scaleY: flight.interpolate({ inputRange: [0, 0.3, 0.7, 1], outputRange: [1, 1.04, 1.03, 1] }) },
        // Facing his way while he flies; he turns back at touchdown, in the same commit as the landing.
        { scaleX: trip.mirror ? -1 : 1 },
      ],
      opacity: trip.kind === 'enter' ? flight.interpolate({ inputRange: [0, 0.08, 1], outputRange: [0, 1, 1] }) : 1,
    };
    lift =
      trip.kind === 'enter'
        ? flight.interpolate({ inputRange: [0, 0.8, 1], outputRange: [-size * 0.5, -size * 0.5, 0] })
        : flight.interpolate({ inputRange: [0, 0.2, 0.8, 1], outputRange: [0, -size * 0.5, -size * 0.5, 0] });
  } else if (!stage && solo.arrive) {
    const [dx, dy] = from === 'left' ? [-size * 2, -size * 0.6] : from === 'right' ? [size * 2, -size * 0.6] : [size * 0.4, -size * 1.6];
    motionStyle = {
      transform: [
        { translateX: flight.interpolate({ inputRange: [0, 1], outputRange: [dx, 0] }) },
        { translateY: flight.interpolate({ inputRange: [0, 1], outputRange: [dy, 0] }) },
      ],
      opacity: flight.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 1, 1] }),
    };
  }

  return (
    <View
      ref={view}
      pointerEvents="box-none"
      onLayout={() => {
        // Remember where he stands, so the next Bird can fly from here after this one is gone.
        measureView(view.current, (rect) => {
          if (rect && memberRef.current) memberRef.current.rect = rect;
        });
      }}
      style={[{ width: size, height: size, zIndex: trip ? 10 : undefined }, style]}>
      {drawnHere || preparingHere ? (
        <Animated.View pointerEvents="box-none" style={[motionStyle, preparingHere && { opacity: 0 }]}>
          <Hudhud
            mood={shownMood}
            size={size}
            reduceMotion={reduced}
            accessibilityLabel={label ?? null}
            quiet={stage?.quiet ?? false}
            alive={alive}
            paused={stage ? !stage.focused : false}
            travel={hopping ? { progress: flight } : null}
            flight={flightPlan}
            canFidget={stage?.canFidget}
            glance={glance}
            tappable={tappable && !flying && !hopping}
            ground={shadowTone}
            lift={lift}
            cue={stage?.reaction?.cue ?? null}
            slow={stage?.slow ?? 1}
            onReady={ready ? () => ready(id) : undefined}
          />
        </Animated.View>
      ) : null}
    </View>
  );
});
