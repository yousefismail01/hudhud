import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';

import { usePalette } from '@/ui/tokens';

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
