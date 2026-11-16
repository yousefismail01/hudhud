import { type ReactNode, useEffect } from 'react';
import { Animated, Easing, StyleSheet, useAnimatedValue, View } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { useReducedMotion } from '@/components/motion';
import { GLYPHS } from '@/emblems/glyphs';
import type { Tier } from '@/emblems/tiers';
import { type HueName, motion, usePalette } from '@/ui/tokens';

const ARCH = 'M18 94V46C18 22 34 9 50 5C66 9 82 22 82 46V94z';

/** One slow breath, for the single focal object on a screen. */
function useBreath(on: boolean) {
  const value = useAnimatedValue(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (!on || reduced) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(value, { toValue: 1, duration: motion.breathe / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(value, { toValue: 0, duration: motion.breathe / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [on, value, reduced]);
  return value.interpolate({ inputRange: [0, 1], outputRange: [1, 1.035] });
}

/**
 * The arch: the app's own mark. Flat and paper-cut, a lit face over a darker
 * copy set a little down and to the side. Words go beside it, not on it.
 */
export function Arch({ tone, size, breathe = false }: { tone: HueName; size: number; breathe?: boolean }) {
  const { hue } = usePalette();
  const ramp = hue[tone];
  const scale = useBreath(breathe);
  return (
    <Animated.View accessible={false} style={{ width: size, height: size, transform: [{ scale }] }}>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Defs>
          <LinearGradient id={`arch-face-${tone}`} x1="0" y1="0" x2="0" y2="100" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={ramp.bright} />
            <Stop offset="1" stopColor={ramp.base} />
          </LinearGradient>
        </Defs>
        <Path d={ARCH} fill={ramp.deep} transform="translate(5 3)" />
        <Path d={ARCH} fill={`url(#arch-face-${tone})`} transform="translate(-3 -1)" />
      </Svg>
    </Animated.View>
  );
}

/**
 * A paper-cut disc: something to press. Two discs of one hue, slightly out of
 * register, so it looks cut by hand. Its label is printed on it in dark ink.
 */
export function Disc({ tone, size, children }: { tone: HueName; size: number; children?: ReactNode }) {
  const { hue } = usePalette();
  const ramp = hue[tone];
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} viewBox="0 0 100 100" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={`disc-${tone}`} x1="0" y1="0" x2="0" y2="100" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={ramp.bright} />
            <Stop offset="1" stopColor={ramp.base} />
          </LinearGradient>
        </Defs>
        <Circle cx={47} cy={47} r={46} fill={ramp.deep} />
        <Circle cx={52} cy={53} r={46} fill={`url(#disc-${tone})`} />
      </Svg>
      {children}
    </View>
  );
}

/** The shape family every surah token is cut from. Each draws in a 100-unit box. */
const FAMILY: ((fill: string) => ReactNode)[] = [
  // arch
  (fill) => <Path d={ARCH} fill={fill} />,
  // dome
  (fill) => <Path d="M8 66A42 42 0 0 1 92 66V82Q92 90 84 90H16Q8 90 8 82z" fill={fill} />,
  // eight-point star: two rounded squares
  (fill) => (
    <>
      <Rect x={17} y={17} width={66} height={66} rx={12} fill={fill} />
      <Rect x={17} y={17} width={66} height={66} rx={12} fill={fill} transform="rotate(45 50 50)" />
    </>
  ),
  // crescent
  (fill) => <Path d="M64 7A44 44 0 1 0 93 60A35 35 0 1 1 64 7z" fill={fill} />,
  // drop
  (fill) => <Path d="M50 5C50 5 85 42 85 61A35 35 0 1 1 15 61C15 42 50 5 50 5z" fill={fill} />,
  // leaf
  (fill) => <Path d="M50 5C82 22 92 54 50 95C8 54 18 22 50 5z" fill={fill} />,
  // four-lobed rosette
  (fill) => (
    <>
      <Circle cx={50} cy={29} r={23} fill={fill} />
      <Circle cx={71} cy={50} r={23} fill={fill} />
      <Circle cx={50} cy={71} r={23} fill={fill} />
      <Circle cx={29} cy={50} r={23} fill={fill} />
    </>
  ),
  // lamp niche: an arch on a wide foot
  (fill) => <Path d="M30 70V40C30 22 40 12 50 8C60 12 70 22 70 40V70H88Q92 70 92 76V92H8V76Q8 70 12 70z" fill={fill} />,
];

/** Which family shape stands for each kind of task. */
export const kindForm = { old: 4, recent: 6, new: 0, rescue: 2 } as const;

/**
 * One flat shape from the family in one hue, lit from above. This is how a
 * recitation is pictured everywhere it appears: large as a hero, small in a
 * strip, a card or a calendar.
 */
export function Shape({ form, tone, size }: { form: number; tone: HueName; size: number }) {
  const { hue } = usePalette();
  const ramp = hue[tone];
  const id = `shape-${tone}`;
  return (
    <View accessible={false} style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="100" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={ramp.bright} />
            <Stop offset="1" stopColor={ramp.base} />
          </LinearGradient>
        </Defs>
        {FAMILY[form % FAMILY.length](`url(#${id})`)}
      </Svg>
    </View>
  );
}

/** How each tier is coloured. The shape says which surah; the colour says how long it has been kept. */
const TIER: Record<Tier, { top: string; bottom: string; back: string; ink: string; mid?: string }> = {
  seed: { top: '#C4EBD9', bottom: '#63C29E', back: '#2C7359', ink: '#06281F' },
  bronze: { top: '#F6BE97', bottom: '#CE7645', back: '#87401E', ink: '#2E1204' },
  silver: { top: '#EAEEF8', bottom: '#9EABD1', back: '#586491', ink: '#141A2E' },
  gold: { top: '#FFEBAE', bottom: '#F2B43B', back: '#A9741A', ink: '#2B1B00' },
  radiant: { top: '#9AF2D2', mid: '#F5C84B', bottom: '#7C9BFF', back: '#3B4FD0', ink: '#0B1440' },
};

/** The colour halfway between two hex colours. */
function mix(a: string, b: string): string {
  const part = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16);
  return `#${[1, 3, 5].map((at) => Math.round((part(a, at) + part(b, at)) / 2).toString(16).padStart(2, '0')).join('')}`;
}

type TokenProps = {
  surah: number;
  size: number;
  tier?: Tier;
  /** Not kept yet: a dotted outline waiting to be filled. */
  locked?: boolean;
  /** Slipping: it keeps its colour but fades. */
  dim?: boolean;
};

/**
 * A surah's token: a flat shape the reciter keeps. Every surah has one, cut
 * from the shape family; surahs with a drawn symbol carry it in dark ink.
 */
export function Token({ surah, size, tier = 'seed', locked, dim }: TokenProps) {
  const { color } = usePalette();
  const draw = FAMILY[(surah * 5) % FAMILY.length];
  const paint = TIER[tier];
  const glyph = GLYPHS[surah];
  const id = `token-${tier}`;
  return (
    <View accessible={false} style={{ width: size, height: size, opacity: dim ? 0.5 : 1 }}>
      <Svg width={size} height={size} viewBox="-6 -6 112 112">
        {locked ? (
          <G opacity={0.9}>{draw(color.raised)}</G>
        ) : (
          <>
            <Defs>
              <LinearGradient id={id} x1="0" y1="0" x2="0" y2="100" gradientUnits="userSpaceOnUse">
                <Stop offset="0" stopColor={paint.top} />
                <Stop offset="0.5" stopColor={paint.mid ?? mix(paint.top, paint.bottom)} />
                <Stop offset="1" stopColor={paint.bottom} />
              </LinearGradient>
            </Defs>
            <G transform="translate(4 4)">{draw(paint.back)}</G>
            <G transform="translate(-2 -2)">{draw(`url(#${id})`)}</G>
            {glyph ? (
              <G transform="translate(48 52) scale(0.72)" opacity={0.82}>
                {glyph.draw({ bg: paint.bottom, main: paint.ink, deep: paint.ink, soft: paint.back, gold: paint.ink })}
              </G>
            ) : null}
          </>
        )}
      </Svg>
    </View>
  );
}

/** Flat discs that drift in from the edges and settle: the app's way of saying well done. */
export function ConfettiDiscs({ width, height }: { width: number; height: number }) {
  const { hue } = usePalette();
  const settle = useAnimatedValue(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    // With Reduce Motion the discs are simply there, already settled.
    if (reduced) settle.setValue(1);
    else Animated.timing(settle, { toValue: 1, duration: 1400, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [settle, reduced]);
  const discs: { x: number; y: number; r: number; tone: HueName; from: [number, number] }[] = [
    { x: 0.42, y: 0.12, r: 30, tone: 'gold', from: [-40, -90] },
    { x: 0.86, y: 0.06, r: 22, tone: 'emerald', from: [80, -70] },
    { x: 0.95, y: 0.24, r: 46, tone: 'emerald', from: [120, -20] },
    { x: 0.03, y: 0.36, r: 18, tone: 'blue', from: [-80, 10] },
    { x: 0.2, y: 0.27, r: 9, tone: 'coral', from: [-60, -40] },
    { x: 0.78, y: 0.4, r: 12, tone: 'gold', from: [90, 20] },
    { x: 0.9, y: 0.8, r: 30, tone: 'coral', from: [130, 40] },
    { x: 0.93, y: 0.68, r: 26, tone: 'blue', from: [110, 50] },
    { x: 0.16, y: 0.86, r: 14, tone: 'emerald', from: [-70, 80] },
    { x: 0.82, y: 0.86, r: 10, tone: 'gold', from: [70, 90] },
  ];
  return (
    <View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      {discs.map((d, i) => (
        <Animated.View
          key={i}
          style={{
            position: 'absolute',
            left: d.x * width - d.r,
            top: d.y * height - d.r,
            width: d.r * 2,
            height: d.r * 2,
            borderRadius: d.r,
            backgroundColor: hue[d.tone].base,
            opacity: settle,
            transform: [
              { translateX: settle.interpolate({ inputRange: [0, 1], outputRange: [d.from[0], 0] }) },
              { translateY: settle.interpolate({ inputRange: [0, 1], outputRange: [d.from[1], 0] }) },
            ],
          }}
        />
      ))}
    </View>
  );
}

/**
 * A strand of beads, one for each day toward a goal. Kept days are lit; every
 * seventh is a larger gold bead; the days still ahead are open rings.
 */
export function Beads({ kept, goal, width }: { kept: number; goal: number; width: number }) {
  const { color, hue } = usePalette();
  const shown = Math.min(Math.max(goal, kept, 3), 33);
  const first = Math.max(0, kept - shown);
  const height = Math.round(width * 0.46);
  const inset = 22;
  const sag = height - 44;
  const at = (i: number) => {
    const t = shown === 1 ? 0.5 : i / (shown - 1);
    return { x: inset + t * (width - inset * 2), y: 18 + sag * (1 - (2 * t - 1) ** 2) };
  };
  const thread = Array.from({ length: 41 }, (_, k) => {
    const t = k / 40;
    return `${k ? 'L' : 'M'}${(inset + t * (width - inset * 2)).toFixed(1)} ${(18 + sag * (1 - (2 * t - 1) ** 2)).toFixed(1)}`;
  }).join('');
  const base = Math.min(11, (width - inset * 2) / shown / 2.4);
  return (
    <Svg width={width} height={height} accessible={false}>
      <Defs>
        <LinearGradient id="bead-day" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={hue.emerald.bright} />
          <Stop offset="1" stopColor={hue.emerald.base} />
        </LinearGradient>
        <LinearGradient id="bead-week" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={hue.gold.bright} />
          <Stop offset="1" stopColor={hue.gold.base} />
        </LinearGradient>
      </Defs>
      <Path d={thread} stroke={color.hairline} strokeWidth={1.5} fill="none" />
      {Array.from({ length: shown }, (_, i) => {
        const day = first + i + 1;
        const { x, y } = at(i);
        const week = day % 7 === 0;
        const r = week ? base * 1.5 : base;
        return day <= kept ? (
          <Circle key={i} cx={x} cy={y} r={r} fill={`url(#${week ? 'bead-week' : 'bead-day'})`} />
        ) : (
          <Circle key={i} cx={x} cy={y} r={r - 0.75} fill={color.canvas} stroke={color.faint} strokeWidth={1.5} strokeDasharray={week ? undefined : '2 3'} />
        );
      })}
    </Svg>
  );
}
