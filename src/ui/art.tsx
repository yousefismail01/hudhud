/**
 * The app's illustrations, drawn in a chunky, lit-from-above manner: every
 * object has a pale top face, a mid front and a dark side, with soft gradient
 * light across it. Everything comes from the reciter's own world: the mushaf,
 * the rehal stand, the lantern, prayer beads, the eight-point star and the arch.
 * No people or creatures. Each piece draws in its own viewBox and scales.
 */
import { useId } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Polygon, RadialGradient, Rect, Stop } from 'react-native-svg';

import type { TaskKind } from '@/lib/plan';
import { Bird } from '@/ui/bird';
import { hue, type HueName } from '@/ui/tokens';

/** A unique, SVG-safe prefix for gradient ids, so two copies of a drawing never share them. */
function useKey() {
  return `a${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
}

/** Shift a polygon's points by dx, dy. */
const shift = (points: [number, number][], dx: number, dy: number) => points.map(([x, y]) => `${x + dx},${y + dy}`).join(' ');
const pts = (points: [number, number][]) => shift(points, 0, 0);

const BOLT = 'M60 4L16 58H45L36 98L84 40H55L66 4Z';

/**
 * The streak bolt: a thick lightning bolt standing out from the page, its face
 * in pale-to-deep gold with a lighter band across it and a dark extruded side.
 * Unlit, it is a pale outline of itself.
 */
export function Bolt({ size, lit = true, tone = 'gold' }: { size: number; lit?: boolean; tone?: HueName }) {
  const k = useKey();
  const ramp = hue[tone];
  if (!lit) {
    return (
      <Svg width={size} height={size} viewBox="0 0 100 104" accessible={false}>
        <Path d={BOLT} fill="none" stroke="#CFCDD3" strokeWidth={5} strokeLinejoin="round" />
      </Svg>
    );
  }
  const depth = 18;
  return (
    <Svg width={size} height={size} viewBox="0 0 100 104" accessible={false}>
      <Defs>
        <LinearGradient id={`${k}f`} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={ramp.bright} />
          <Stop offset="1" stopColor={ramp.base} />
        </LinearGradient>
      </Defs>
      {Array.from({ length: depth }, (_, i) => (
        <Path key={i} d={BOLT} fill={ramp.deep} transform={`translate(${(depth - i) * 0.34} ${(depth - i) * 0.27})`} strokeLinejoin="round" />
      ))}
      <Path d={BOLT} fill={`url(#${k}f)`} />
      <Path d="M44 30L58 30L50 44L36 44Z" fill="#FFFFFF" opacity={0.35} />
      <Path d="M48 60L66 60L56 72L44 72Z" fill="#FFFFFF" opacity={0.25} />
    </Svg>
  );
}

/** A soft round glow of light behind a celebrated object. */
export function Glow({ size, color: fill, strength = 0.7 }: { size: number; color: string; strength?: number }) {
  const k = useKey();
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessible={false}>
      <Defs>
        <RadialGradient id={`${k}g`} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={fill} stopOpacity={strength} />
          <Stop offset="0.6" stopColor={fill} stopOpacity={strength * 0.6} />
          <Stop offset="1" stopColor={fill} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Circle cx={50} cy={50} r={50} fill={`url(#${k}g)`} />
    </Svg>
  );
}

/** A four-point sparkle, for the corners of a celebration. */
export function Sparkle({ size, color: fill }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 20 20" accessible={false}>
      <Path d="M10 0C11 6 14 9 20 10C14 11 11 14 10 20C9 14 6 11 0 10C6 9 9 6 10 0Z" fill={fill} />
    </Svg>
  );
}

/** Two rounded squares, one turned 45°: the eight-point star. */
const STAR8 = (cx: number, cy: number, s: number, fill: string, key?: string) => (
  <G key={key}>
    <Rect x={cx - s / 2} y={cy - s / 2} width={s} height={s} rx={s * 0.22} fill={fill} />
    <Rect x={cx - s / 2} y={cy - s / 2} width={s} height={s} rx={s * 0.22} fill={fill} transform={`rotate(45 ${cx} ${cy})`} />
  </G>
);

/**
 * The app's own mark: an eight-point star, emerald fading to a pale lime
 * underneath, with a white arch window at its heart. Abstract, faceless.
 */
export function Mark({ size }: { size: number }) {
  const k = useKey();
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessible={false}>
      <Defs>
        <LinearGradient id={`${k}m`} x1="0.2" y1="0" x2="0.6" y2="1">
          <Stop offset="0" stopColor="#2BC85A" />
          <Stop offset="0.6" stopColor="#5AD84F" />
          <Stop offset="1" stopColor="#C6EE3A" />
        </LinearGradient>
      </Defs>
      {STAR8(50, 50, 64, `url(#${k}m)`)}
      <Path d="M38 66V46C38 38 44 33 50 31C56 33 62 38 62 46V66Z" fill="#FFFFFF" />
      <Path d="M45 66V50C45 46 47.5 43.5 50 42.5C52.5 43.5 55 46 55 50V66Z" fill="#0E5A2B" />
    </Svg>
  );
}

export type NodeState = 'done' | 'current' | 'open' | 'locked';

/**
 * A path node: a round platform seen from above at an angle, a thick rim under
 * a lit top, rings on the top, and a check once it is kept. The current node
 * is lifted and lit in its colour; a locked one is pale grey.
 */
export function Platform({ width, tone, state }: { width: number; tone: HueName; state: NodeState }) {
  const k = useKey();
  const ramp = hue[tone];
  const grey = state === 'locked';
  const top1 = grey ? '#F1F0F3' : ramp.bright;
  const top2 = grey ? '#DAD8DE' : ramp.base;
  const side = grey ? '#BEBBC4' : ramp.deep;
  const ring = grey ? '#FFFFFF' : '#FFFFFF';
  const h = width * (80 / 120);
  return (
    <Svg width={width} height={h} viewBox="0 0 120 80" accessible={false}>
      <Defs>
        <LinearGradient id={`${k}t`} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={top1} />
          <Stop offset="1" stopColor={top2} />
        </LinearGradient>
        <LinearGradient id={`${k}s`} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={top2} />
          <Stop offset="0.5" stopColor={side} />
          <Stop offset="1" stopColor={side} />
        </LinearGradient>
        <RadialGradient id={`${k}g`} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={grey ? '#000000' : ramp.base} stopOpacity={grey ? 0.08 : 0.28} />
          <Stop offset="1" stopColor={grey ? '#000000' : ramp.base} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Ellipse cx={60} cy={58} rx={58} ry={20} fill={`url(#${k}g)`} />
      {/* rim */}
      <Path d="M8 34V44A52 22 0 0 0 112 44V34Z" fill={`url(#${k}s)`} />
      {/* top */}
      <Ellipse cx={60} cy={34} rx={52} ry={22} fill={`url(#${k}t)`} />
      <Ellipse cx={60} cy={34} rx={36} ry={15} fill="none" stroke={ring} strokeOpacity={grey ? 0.9 : 0.55} strokeWidth={5} />
      <Ellipse cx={60} cy={34} rx={24} ry={10} fill={ring} fillOpacity={grey ? 0.7 : 0.35} />
      {state === 'done' || state === 'current' ? (
        <Path d="M50 34L57 39L71 29" fill="none" stroke="#FFFFFF" strokeWidth={4.5} strokeLinecap="round" strokeLinejoin="round" />
      ) : null}
    </Svg>
  );
}

/** A beam of light rising from a platform, for the moment something is finished. */
export function Beam({ width, tone }: { width: number; tone: HueName }) {
  const k = useKey();
  const ramp = hue[tone];
  return (
    <Svg width={width} height={width * 1.1} viewBox="0 0 120 132" accessible={false}>
      <Defs>
        <LinearGradient id={`${k}b`} x1="0" y1="1" x2="0" y2="0">
          <Stop offset="0" stopColor={ramp.bright} stopOpacity={0.75} />
          <Stop offset="1" stopColor={ramp.bright} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Path d="M22 112L34 0H86L98 112Z" fill={`url(#${k}b)`} />
      <Rect x={44} y={10} width={8} height={100} fill="#FFFFFF" opacity={0.35} />
    </Svg>
  );
}

/**
 * The finish: a large lit platform with a beam rising from it and Hudhud,
 * wings raised, in the light. Shown when a recitation is complete.
 */
export function FinishArt({ size, tone }: { size: number; tone: HueName }) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center' }} accessible={false}>
      <View style={{ position: 'absolute', top: size * 0.06 }}>
        <Beam width={size * 0.62} tone={tone} />
      </View>
      <View style={{ position: 'absolute', top: size * 0.02 }}>
        <Bird mood="celebrate" size={size * 0.44} priority={1} />
      </View>
      <View style={{ position: 'absolute', top: size * 0.24, left: size * 0.2 }}>
        <Sparkle size={size * 0.06} color="#FFFFFF" />
      </View>
      <View style={{ position: 'absolute', top: size * 0.4, right: size * 0.24 }}>
        <Sparkle size={size * 0.045} color={hue[tone].bright} />
      </View>
      <View style={{ position: 'absolute', top: size * 0.5 }}>
        <Platform width={size * 0.78} tone={tone} state="done" />
      </View>
    </View>
  );
}

/** Open mushaf on a rehal stand: what was learned recently, kept close. */
function MushafOnRehal({ k }: { k: string }) {
  const g = hue.emerald;
  const w = hue.gold;
  const legA: [number, number][] = [
    [50, 184],
    [68, 184],
    [152, 106],
    [134, 106],
  ];
  const legB: [number, number][] = [
    [150, 184],
    [132, 184],
    [48, 106],
    [66, 106],
  ];
  return (
    <>
      <Defs>
        <LinearGradient id={`${k}wood`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#E4A968" />
          <Stop offset="1" stopColor="#B86F34" />
        </LinearGradient>
        <LinearGradient id={`${k}pg`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" />
          <Stop offset="1" stopColor="#E9F7EE" />
        </LinearGradient>
        <LinearGradient id={`${k}cv`} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={g.base} />
          <Stop offset="1" stopColor={g.deep} />
        </LinearGradient>
      </Defs>
      <Ellipse cx={100} cy={188} rx={62} ry={8} fill="#000000" opacity={0.07} />
      <Polygon points={shift(legB, 0, 5)} fill="#8E4F22" />
      <Polygon points={pts(legB)} fill={`url(#${k}wood)`} />
      <Polygon points={shift(legA, 0, 5)} fill="#8E4F22" />
      <Polygon points={pts(legA)} fill={`url(#${k}wood)`} />
      {/* cover under the pages */}
      <Path d="M100 128C78 116 52 114 28 120L38 66C62 60 84 62 100 76C116 62 138 60 162 66L172 120C148 114 122 116 100 128Z" fill={`url(#${k}cv)`} />
      {/* page block edge */}
      <Path d="M100 122C80 110 56 108 34 113L42 66C64 60 86 63 100 74C114 63 136 60 158 66L166 113C144 108 120 110 100 122Z" fill="#CFEBD9" />
      {/* pages */}
      <Path d="M100 116C80 104 58 102 36 107L45 60C66 54 86 57 100 68Z" fill={`url(#${k}pg)`} />
      <Path d="M100 116C120 104 142 102 164 107L155 60C134 54 114 57 100 68Z" fill={`url(#${k}pg)`} />
      {[0, 1, 2, 3, 4].map((i) => (
        <G key={i}>
          <Path d={`M${52 - i * 1.6} ${70 + i * 8}C${66 - i * 1.2} ${67 + i * 8} ${80} ${69 + i * 8} ${92} ${76 + i * 8}`} stroke={g.bright} strokeWidth={3} strokeLinecap="round" fill="none" />
          <Path d={`M${148 + i * 1.6} ${70 + i * 8}C${134 + i * 1.2} ${67 + i * 8} ${120} ${69 + i * 8} ${108} ${76 + i * 8}`} stroke={g.bright} strokeWidth={3} strokeLinecap="round" fill="none" />
        </G>
      ))}
      {/* ribbon */}
      <Path d="M98 112L104 112L106 150L101 144L96 150Z" fill={w.base} />
      <Path d="M98 112L101 112L101 144L96 150Z" fill={w.bright} />
      {STAR8(100, 44, 14, w.base)}
    </>
  );
}

/** A lantern, lit: new work, a light carried into what is not yet known. */
function Lantern({ k }: { k: string }) {
  const g = hue.gold;
  return (
    <>
      <Defs>
        <RadialGradient id={`${k}glow`} cx="50%" cy="55%" r="50%">
          <Stop offset="0" stopColor="#FFE9A8" stopOpacity={0.9} />
          <Stop offset="1" stopColor="#FFE9A8" stopOpacity={0} />
        </RadialGradient>
        <LinearGradient id={`${k}body`} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={g.bright} />
          <Stop offset="0.55" stopColor={g.base} />
          <Stop offset="1" stopColor={g.deep} />
        </LinearGradient>
        <LinearGradient id={`${k}win`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFFBEA" />
          <Stop offset="1" stopColor="#FFD86B" />
        </LinearGradient>
      </Defs>
      <Circle cx={100} cy={110} r={86} fill={`url(#${k}glow)`} />
      <Circle cx={100} cy={20} r={9} fill="none" stroke={g.deep} strokeWidth={5} />
      <Rect x={96} y={27} width={8} height={10} rx={2} fill={g.deep} />
      {/* dome */}
      <Path d="M66 64C66 44 84 34 100 32C116 34 134 44 134 64Z" fill={`url(#${k}body)`} />
      <Path d="M76 60C78 48 88 41 98 39C90 45 86 52 85 60Z" fill="#FFFFFF" opacity={0.4} />
      {/* top band */}
      <Rect x={58} y={62} width={84} height={12} rx={6} fill={g.deep} />
      <Rect x={58} y={60} width={84} height={10} rx={5} fill={`url(#${k}body)`} />
      {/* body: three faces of a hexagonal lantern */}
      <Polygon points="62,74 80,72 80,146 62,140" fill={g.base} />
      <Polygon points="120,72 138,74 138,140 120,146" fill={g.deep} />
      <Rect x={80} y={72} width={40} height={74} fill={g.bright} />
      {/* windows */}
      <Path d="M86 140V96C86 86 93 81 100 79C107 81 114 86 114 96V140Z" fill={`url(#${k}win)`} />
      <Path d="M66 136V100C66 92 69 88 73 86C74 92 75 96 75 100V140Z" fill="#FFE7A0" opacity={0.85} />
      <Path d="M125 140V100C125 96 126 92 127 86C131 88 134 92 134 100V136Z" fill="#F7C64A" opacity={0.7} />
      {STAR8(100, 112, 12, g.base)}
      {/* bottom band and foot */}
      <Rect x={56} y={146} width={88} height={12} rx={6} fill={g.deep} />
      <Rect x={56} y={144} width={88} height={10} rx={5} fill={`url(#${k}body)`} />
      <Path d="M72 156H128L108 176H92Z" fill={`url(#${k}body)`} />
      <Path d="M92 176H108L100 188Z" fill={g.deep} />
    </>
  );
}

/** A stack of closed mushafs, ribbons out: older pages, coming round again. */
function BookStack({ k }: { k: string }) {
  const b = hue.blue;
  const book = (y: number, top: string, front: string, i: number) => {
    const A: [number, number] = [36, y];
    const B: [number, number] = [104, y - 26];
    const C: [number, number] = [166, y - 4];
    const D: [number, number] = [98, y + 22];
    const h = 22;
    return (
      <G key={i}>
        <Polygon points={pts([A, D, [D[0], D[1] + h], [A[0], A[1] + h]])} fill={front} />
        <Polygon points={pts([D, C, [C[0], C[1] + h], [D[0], D[1] + h]])} fill="#F4F6FF" />
        {[5, 10, 15].map((o) => (
          <Path key={o} d={`M${D[0] + 4} ${D[1] + o}L${C[0] - 4} ${C[1] + o}`} stroke="#C9D3F5" strokeWidth={1.6} />
        ))}
        <Polygon points={pts([A, B, C, D])} fill={top} />
        <Polygon points={pts([[A[0] + 14, A[1]], [B[0], B[1] + 6], [B[0] + 12, B[1] + 10], [A[0] + 26, A[1] + 4]])} fill="#FFFFFF" opacity={0.28} />
      </G>
    );
  };
  return (
    <>
      <Defs>
        <LinearGradient id={`${k}t`} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={b.bright} />
          <Stop offset="1" stopColor={b.base} />
        </LinearGradient>
      </Defs>
      <Ellipse cx={100} cy={176} rx={70} ry={10} fill="#000000" opacity={0.07} />
      {book(142, `url(#${k}t)`, b.deep, 0)}
      {book(112, '#F5D58A', '#B9862C', 1)}
      {book(82, `url(#${k}t)`, b.deep, 2)}
      {/* ribbons */}
      <Path d="M140 100L146 98L148 128L143 122L138 130Z" fill={hue.coral.base} />
      <Path d="M120 160L126 158L127 182L122 176L117 183Z" fill={hue.gold.base} />
      {STAR8(104, 74, 16, '#FFFFFF')}
    </>
  );
}

/** A strand of prayer beads: pages that are slipping, counted back in one by one. */
function Tasbih({ k }: { k: string }) {
  const c = hue.coral;
  const beads = Array.from({ length: 13 }, (_, i) => {
    const t = -Math.PI / 2 + (i / 13) * Math.PI * 2 + Math.PI / 13;
    return { x: 100 + Math.cos(t) * 58, y: 92 + Math.sin(t) * 48 };
  });
  return (
    <>
      <Defs>
        <RadialGradient id={`${k}b`} cx="35%" cy="30%" r="70%">
          <Stop offset="0" stopColor={c.bright} />
          <Stop offset="0.6" stopColor={c.base} />
          <Stop offset="1" stopColor={c.deep} />
        </RadialGradient>
        <LinearGradient id={`${k}tas`} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={hue.gold.bright} />
          <Stop offset="1" stopColor={hue.gold.deep} />
        </LinearGradient>
      </Defs>
      <Ellipse cx={100} cy={92} rx={58} ry={48} fill="none" stroke={c.deep} strokeWidth={2} opacity={0.5} />
      {beads
        .filter((b) => b.y < 128)
        .map((b, i) => (
          <G key={i}>
            <Circle cx={b.x + 2} cy={b.y + 3} r={12} fill={c.deep} />
            <Circle cx={b.x} cy={b.y} r={12} fill={`url(#${k}b)`} />
            <Ellipse cx={b.x - 4} cy={b.y - 5} rx={4} ry={2.6} fill="#FFFFFF" opacity={0.6} />
          </G>
        ))}
      {/* the larger bead and the tassel */}
      <Circle cx={102} cy={146} r={16} fill={c.deep} />
      <Circle cx={100} cy={143} r={16} fill={`url(#${k}b)`} />
      <Ellipse cx={95} cy={137} rx={5} ry={3.2} fill="#FFFFFF" opacity={0.6} />
      <Rect x={94} y={158} width={12} height={8} rx={3} fill={hue.gold.deep} />
      <Path d="M92 166H108L116 194H84Z" fill={`url(#${k}tas)`} />
      {[90, 96, 102, 108].map((x) => (
        <Path key={x} d={`M${x + 1} 170L${x - 1 + (x - 100) * 0.4} 192`} stroke={hue.gold.deep} strokeWidth={1.4} opacity={0.6} />
      ))}
    </>
  );
}

/** The illustration for each kind of task, in that kind's colour. */
export function KindArt({ kind, size }: { kind: TaskKind; size: number }) {
  const k = useKey();
  return (
    <Svg width={size} height={size} viewBox="0 0 200 200" accessible={false}>
      {kind === 'recent' ? <MushafOnRehal k={k} /> : kind === 'new' ? <Lantern k={k} /> : kind === 'old' ? <BookStack k={k} /> : <Tasbih k={k} />}
    </Svg>
  );
}
