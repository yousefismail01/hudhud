import { useColorScheme } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';

import { FALLBACK, GLYPHS, type Ink } from '@/emblems/glyphs';
import type { Tier } from '@/emblems/tiers';

/**
 * Each tier is a metal. The coin and its symbol are struck from that one
 * metal: a light raised tone, a dark engraved tone and the face between them.
 */
type Metal = {
  rimLight: string;
  rimDark: string;
  faceLight: string;
  face: string;
  raised: string;
  mid: string;
  engraved: string;
  highlight: string;
};

const METALS: Record<Tier, Metal> = {
  seed: {
    rimLight: '#A9B0BB', rimDark: '#4E5561', faceLight: '#8B93A0', face: '#6B7380',
    raised: '#E4E7EC', mid: '#B7BDC7', engraved: '#3B414B', highlight: '#F4F5F7',
  },
  bronze: {
    rimLight: '#D9A073', rimDark: '#6B3C1B', faceLight: '#B9784A', face: '#96582D',
    raised: '#F4D8BD', mid: '#DCAA82', engraved: '#522C12', highlight: '#FBEADB',
  },
  silver: {
    rimLight: '#EDEFF3', rimDark: '#6F7581', faceLight: '#BFC4CD', face: '#9BA1AC',
    raised: '#FAFBFC', mid: '#D9DDE3', engraved: '#4E5460', highlight: '#FFFFFF',
  },
  gold: {
    rimLight: '#F4D988', rimDark: '#876010', faceLight: '#D9AA3F', face: '#B88A24',
    raised: '#FFF2CC', mid: '#EFD084', engraved: '#674809', highlight: '#FFF9E6',
  },
  radiant: {
    rimLight: '#F4D988', rimDark: '#9A7016', faceLight: '#12755A', face: '#084A39',
    raised: '#F3D582', mid: '#D9AA3F', engraved: '#C9982F', highlight: '#FFF2CC',
  },
};

const BEADS = Array.from({ length: 24 }, (_, i) => {
  const angle = (i / 24) * Math.PI * 2;
  return { x: Math.cos(angle) * 31.5, y: Math.sin(angle) * 31.5 };
});

type EmblemProps = {
  surah: number;
  size: number;
  tier?: Tier;
  /** Not earned yet: drawn as a flat grey blank. */
  locked?: boolean;
  /** Slipping: drawn faded, keeping its metal. */
  dim?: boolean;
};

/** A surah's medallion: its symbol struck on a coin whose metal shows its tier. */
export function Emblem({ surah, size, tier = 'seed', locked, dim }: EmblemProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const glyph = GLYPHS[surah] ?? FALLBACK;

  if (locked) {
    const grey = scheme === 'dark' ? '#3A3A3D' : '#D4D4DA';
    const blank = scheme === 'dark' ? '#232326' : '#EDEDF1';
    const ink: Ink = { bg: blank, main: grey, deep: grey, soft: grey, gold: grey };
    return (
      <Svg width={size} height={size} viewBox="-50 -50 100 100">
        <Circle r={40} fill={blank} />
        <Circle r={34.5} fill="none" stroke={grey} strokeWidth={1} />
        <G scale={1.05}>{glyph.draw(ink)}</G>
      </Svg>
    );
  }

  const m = METALS[tier];
  const ink: Ink = { bg: m.face, main: m.raised, deep: m.engraved, soft: m.mid, gold: m.highlight };
  const shadow: Ink = { bg: 'none', main: m.rimDark, deep: m.rimDark, soft: m.rimDark, gold: m.rimDark };

  return (
    <Svg width={size} height={size} viewBox="-50 -50 100 100">
      <Defs>
        <LinearGradient id={`rim-${tier}`} x1="0.15" y1="0" x2="0.85" y2="1">
          <Stop offset="0" stopColor={m.rimLight} />
          <Stop offset="1" stopColor={m.rimDark} />
        </LinearGradient>
        <RadialGradient id={`face-${tier}`} cx="38%" cy="30%" r="80%">
          <Stop offset="0" stopColor={m.faceLight} />
          <Stop offset="1" stopColor={m.face} />
        </RadialGradient>
      </Defs>
      <G opacity={dim ? 0.45 : 1}>
        {tier === 'radiant' && (
          <Path
            d="M0 -44v-5M0 44v5M-44 0h-5M44 0h5M-31.100 -31.100l-3.500-3.500M31.100 31.100l3.500 3.500M-31.100 31.100l-3.500 3.500M31.100 -31.100l3.500-3.500M-16.800 -40.700l-1.500-3.700M16.800 40.700l1.500 3.700M-40.700 16.800l-3.700 1.500M40.700 -16.800l3.700-1.500M16.800 -40.700l1.500-3.700M-16.800 40.700l-1.500 3.700M-40.700 -16.800l-3.700-1.500M40.700 16.800l3.700 1.500"
            stroke={m.mid}
            strokeWidth={2.5}
            strokeLinecap="round"
          />
        )}
        <Circle r={40} fill={`url(#rim-${tier})`} />
        <Circle r={35} fill={`url(#face-${tier})`} />
        <Circle r={35} fill="none" stroke={m.rimDark} strokeWidth={1} opacity={0.55} />
        {tier === 'silver' && <Circle r={31.5} fill="none" stroke={m.mid} strokeWidth={0.8} opacity={0.8} />}
        {(tier === 'gold' || tier === 'radiant') && (
          <G fill={m.mid}>
            {BEADS.map((bead, index) => (
              <Circle key={index} cx={bead.x} cy={bead.y} r={0.9} />
            ))}
          </G>
        )}
        <G scale={1.02} x={0.7} y={1} opacity={0.4}>
          {glyph.draw(shadow)}
        </G>
        <G scale={1.02}>{glyph.draw(ink)}</G>
      </G>
    </Svg>
  );
}

export function symbolOf(surah: number): string {
  return (GLYPHS[surah] ?? FALLBACK).symbol;
}

/** Surahs that have their own drawn symbol, in mushaf order. */
export const DRAWN_SURAHS = Object.keys(GLYPHS).map(Number).sort((a, b) => a - b);
