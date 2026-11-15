/**
 * One symbol per surah, drawn inside a 48-unit box centred on the origin.
 *
 * Symbols come from the surah's name or a well-known image in it. People are
 * never depicted: surahs named after people use an object associated with them.
 * These choices should be reviewed by someone knowledgeable before release.
 */
import type { ReactNode } from 'react';
import { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';

export type Hue = 'amber' | 'coral' | 'purple' | 'blue' | 'teal' | 'pink';
export type Ink = { bg: string; main: string; deep: string; soft: string; gold: string };

type Glyph = { symbol: string; hue: Hue; draw: (c: Ink) => ReactNode };

const line = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export const GLYPHS: Record<number, Glyph> = {
  1: {
    symbol: 'An open gate',
    hue: 'teal',
    draw: (c) => (
      <>
        <Path d="M-16 20V-4a16 16 0 0 1 32 0v24z" fill={c.main} />
        <Path d="M-9 20V-3a9 9 0 0 1 18 0v23z" fill={c.bg} />
        <Circle cy={-2} r={3} fill={c.gold} />
      </>
    ),
  },
  58: {
    symbol: 'A plea that is heard',
    hue: 'pink',
    draw: (c) => (
      <>
        <Path d="M-20 -14h24a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4h-12l-8 7v-7h-4a4 4 0 0 1-4-4v-10a4 4 0 0 1 4-4z" fill={c.main} />
        <Path d="M0 4h16a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4h-2v5l-6-5h-8z" fill={c.deep} />
      </>
    ),
  },
  59: {
    symbol: 'A fortress',
    hue: 'coral',
    draw: (c) => (
      <>
        <Path d="M-20 20V-10h7v5h6v-5h14v5h6v-5h7v30z" fill={c.main} />
        <Path d="M-5 20V8a5 5 0 0 1 10 0v12z" fill={c.deep} />
      </>
    ),
  },
  60: {
    symbol: 'A magnifying glass',
    hue: 'blue',
    draw: (c) => (
      <>
        <Circle cx={-4} cy={-4} r={13} fill={c.soft} stroke={c.main} strokeWidth={4} />
        <Path d="M6 6l14 14" stroke={c.deep} strokeWidth={5} {...line} />
      </>
    ),
  },
  61: {
    symbol: 'Ranks in a row',
    hue: 'teal',
    draw: (c) => (
      <G fill={c.main}>
        <Rect x={-20} y={-16} width={18} height={9} rx={2} />
        <Rect x={2} y={-16} width={18} height={9} rx={2} />
        <Rect x={-20} y={-4} width={8} height={9} rx={2} fill={c.deep} />
        <Rect x={-9} y={-4} width={18} height={9} rx={2} fill={c.deep} />
        <Rect x={12} y={-4} width={8} height={9} rx={2} fill={c.deep} />
        <Rect x={-20} y={8} width={18} height={9} rx={2} />
        <Rect x={2} y={8} width={18} height={9} rx={2} />
      </G>
    ),
  },
  62: {
    symbol: 'A mosque dome',
    hue: 'teal',
    draw: (c) => (
      <>
        <Path d="M-16 20V4a16 16 0 0 1 32 0v16z" fill={c.main} />
        <Path d="M0 -12v-9" stroke={c.gold} strokeWidth={2.5} {...line} />
        <Circle cy={-21} r={2.5} fill={c.gold} />
        <Path d="M-4 20V10a4 4 0 0 1 8 0v10z" fill={c.deep} />
      </>
    ),
  },
  63: {
    symbol: 'Two faces of a mask',
    hue: 'purple',
    draw: (c) => (
      <>
        <Path d="M-18 -14h18v18a9 9 0 0 1-18 0z" fill={c.main} />
        <Path d="M0 -6h18v18a9 9 0 0 1-18 0z" fill={c.deep} />
        <Path d="M-13 -5h4M5 3h4" stroke={c.bg} strokeWidth={2.5} {...line} />
      </>
    ),
  },
  64: {
    symbol: 'Gain and loss',
    hue: 'amber',
    draw: (c) => (
      <>
        <Path d="M-10 18V-12M-18 -4l8-8 8 8" stroke={c.main} strokeWidth={5} {...line} />
        <Path d="M10 -18V12M2 4l8 8 8-8" stroke={c.deep} strokeWidth={5} {...line} />
      </>
    ),
  },
  65: {
    symbol: 'A parted link',
    hue: 'coral',
    draw: (c) => (
      <>
        <Path d="M-4 -6h-8a8 8 0 0 0 0 16h8" stroke={c.main} strokeWidth={5} {...line} />
        <Path d="M6 -10h8a8 8 0 0 1 0 16h-8" stroke={c.deep} strokeWidth={5} {...line} />
      </>
    ),
  },
  66: {
    symbol: 'A jar of honey',
    hue: 'amber',
    draw: (c) => (
      <>
        <Path d="M-14 -8h28v20a8 8 0 0 1-8 8h-12a8 8 0 0 1-8-8z" fill={c.main} />
        <Rect x={-16} y={-16} width={32} height={8} rx={3} fill={c.deep} />
        <Path d="M-14 2c6 6 10-4 16 2s8 2 12-2" stroke={c.soft} strokeWidth={3} {...line} />
      </>
    ),
  },
  67: {
    symbol: 'A crown',
    hue: 'amber',
    draw: (c) => (
      <>
        <Path d="M-20 14l-2-24 11 10 11-16 11 16 11-10-2 24z" fill={c.main} />
        <Rect x={-20} y={14} width={40} height={6} rx={2} fill={c.deep} />
        <Circle cy={5} r={3} fill={c.bg} />
      </>
    ),
  },
  68: {
    symbol: 'The pen',
    hue: 'blue',
    draw: (c) => (
      <>
        <Path d="M12 -22l10 10-30 30-14 4 4-14z" fill={c.main} />
        <Path d="M-18 8l10 10-14 4z" fill={c.deep} />
      </>
    ),
  },
  69: {
    symbol: 'A seal of certainty',
    hue: 'purple',
    draw: (c) => (
      <>
        <Path d="M0 -22l6 5 8-1 2 8 7 4-3 7 3 7-7 4-2 8-8-1-6 5-6-5-8 1-2-8-7-4 3-7-3-7 7-4 2-8 8 1z" fill={c.main} />
        <Path d="M-8 0l6 6 11-12" stroke={c.bg} strokeWidth={4} {...line} />
      </>
    ),
  },
  70: {
    symbol: 'Stairs that ascend',
    hue: 'teal',
    draw: (c) => (
      <>
        <Path d="M-20 20v-10h10v-10h10v-10h10v-10h10v40z" fill={c.main} />
        <Path d="M-20 10h10v-10h10v-10h10v-10h10" stroke={c.deep} strokeWidth={3} {...line} />
      </>
    ),
  },
  71: {
    symbol: 'The ark',
    hue: 'blue',
    draw: (c) => (
      <>
        <Path d="M-22 2h44l-7 14h-30z" fill={c.deep} />
        <Path d="M0 -20v20M2 -18l14 16H2z" fill={c.main} stroke={c.main} strokeWidth={2} strokeLinejoin="round" />
        <Path d="M-22 21q5.500-4 11 0t11 0 11 0 11 0" stroke={c.soft} strokeWidth={2.5} {...line} />
      </>
    ),
  },
  72: {
    symbol: 'A smokeless flame',
    hue: 'coral',
    draw: (c) => (
      <>
        <Path d="M0 -22c3 9-4 13-9 19-5 6-7 11-7 15a16 10 0 0 0 32 0c0-6-3-12-7-15-2 4-6 4-6 0 0-8-1-14-3-19z" fill={c.main} />
        <Path d="M0 2c-4 4-6 7-6 11a6 6 0 0 0 12 0c0-4-2-7-6-11z" fill={c.gold} />
      </>
    ),
  },
  73: {
    symbol: 'A lantern for the night vigil',
    hue: 'purple',
    draw: (c) => (
      <>
        <Path d="M-6 -22h12M0 -22v6" stroke={c.deep} strokeWidth={3} {...line} />
        <Path d="M-9 -16h18l3 8v18l-3 8h-18l-3-8v-18z" fill={c.main} />
        <Path d="M0 -4c-3 3-5 6-5 9a5 5 0 0 0 10 0c0-3-2-6-5-9z" fill={c.gold} />
      </>
    ),
  },
  74: {
    symbol: 'A cloak',
    hue: 'teal',
    draw: (c) => (
      <>
        <Path d="M0 -22c-11 0-17 10-20 42h40c-3-32-9-42-20-42z" fill={c.main} />
        <Path d="M0 -22c-5 0-8 6-8 12 0 10 4 20 8 30 4-10 8-20 8-30 0-6-3-12-8-12z" fill={c.deep} />
        <Circle cy={-9} r={2.5} fill={c.gold} />
      </>
    ),
  },
  75: {
    symbol: 'The scales',
    hue: 'amber',
    draw: (c) => (
      <>
        <Path d="M0 -20v38M-10 20h20M-18 -14h36" stroke={c.deep} strokeWidth={3} {...line} />
        <Path d="M-18 -14l-6 14h12zM18 -14l-6 14h12z" fill={c.soft} stroke={c.main} strokeWidth={2} strokeLinejoin="round" />
        <Path d="M-24 0a6 5 0 0 0 12 0zM12 0a6 5 0 0 0 12 0z" fill={c.main} />
      </>
    ),
  },
  76: {
    symbol: 'A cup',
    hue: 'pink',
    draw: (c) => (
      <>
        <Path d="M-14 -18h28c0 14-6 22-14 22s-14-8-14-22z" fill={c.main} />
        <Path d="M0 4v12M-10 20h20" stroke={c.deep} strokeWidth={4} {...line} />
        <Path d="M-8 -12c1 6 3 9 6 11" stroke={c.soft} strokeWidth={2.5} {...line} />
      </>
    ),
  },
  77: {
    symbol: 'The winds sent forth',
    hue: 'blue',
    draw: (c) => (
      <>
        <Path d="M-22 -8h26a6 6 0 1 0-6-6" stroke={c.main} strokeWidth={4} {...line} />
        <Path d="M-22 2h36a6 6 0 1 1-6 6" stroke={c.deep} strokeWidth={4} {...line} />
        <Path d="M-22 12h16" stroke={c.soft} strokeWidth={4} {...line} />
      </>
    ),
  },
  78: {
    symbol: 'The great news',
    hue: 'coral',
    draw: (c) => (
      <>
        <Path d="M-20 -6h8l18-12v36l-18-12h-8z" fill={c.main} />
        <Path d="M12 -8c4 4 4 12 0 16M17 -14c8 8 8 20 0 28" stroke={c.deep} strokeWidth={3} {...line} />
      </>
    ),
  },
  79: {
    symbol: 'A streaking star',
    hue: 'purple',
    draw: (c) => (
      <>
        <Path d="M-22 22L2 -2M-22 10L-6 -6M-10 22L6 6" stroke={c.soft} strokeWidth={3} {...line} />
        <Path d="M10 -22l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" fill={c.main} />
      </>
    ),
  },
  80: {
    symbol: 'An ear of grain',
    hue: 'amber',
    draw: (c) => (
      <>
        <Path d="M0 22V-8" stroke={c.deep} strokeWidth={3} {...line} />
        <G fill={c.main}>
          <Ellipse cx={0} cy={-16} rx={4} ry={7} />
          <Ellipse cx={-7} cy={-7} rx={4} ry={7} transform="rotate(-30 -7 -7)" />
          <Ellipse cx={7} cy={-7} rx={4} ry={7} transform="rotate(30 7 -7)" />
          <Ellipse cx={-7} cy={5} rx={4} ry={7} transform="rotate(-30 -7 5)" />
          <Ellipse cx={7} cy={5} rx={4} ry={7} transform="rotate(30 7 5)" />
        </G>
      </>
    ),
  },
  81: {
    symbol: 'The sun folded up',
    hue: 'amber',
    draw: (c) => (
      <>
        <Circle r={16} fill={c.main} />
        <Path d="M-4 -16a16 16 0 0 1 0 32a22 22 0 0 0 0-32z" fill={c.deep} />
        <Path d="M0 -22v-2M22 0h2M-22 0h-2M0 22v2" stroke={c.main} strokeWidth={3} {...line} />
      </>
    ),
  },
  82: {
    symbol: 'Stars scattered',
    hue: 'blue',
    draw: (c) => (
      <G fill={c.main}>
        <Path d="M-10 -20l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" />
        <Path d="M12 -8l2.500 7 7 2.500-7 2.500-2.500 7-2.500-7-7-2.500 7-2.500z" fill={c.deep} />
        <Path d="M-8 6l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill={c.soft} />
      </G>
    ),
  },
  83: {
    symbol: 'Scales that cheat',
    hue: 'coral',
    draw: (c) => (
      <>
        <Path d="M0 -18v36M-10 20h20M-18 -6l36-12" stroke={c.deep} strokeWidth={3} {...line} />
        <Path d="M-24 6a6 5 0 0 0 12 0zM12 -6a6 5 0 0 0 12 0z" fill={c.main} />
        <Path d="M-18 -6v12M18 -18v12" stroke={c.main} strokeWidth={2} {...line} />
      </>
    ),
  },
  84: {
    symbol: 'The sky split open',
    hue: 'purple',
    draw: (c) => (
      <>
        <Path d="M-3 -20a20 20 0 0 0 0 40l3-8-5-8 5-8-5-8z" fill={c.main} />
        <Path d="M5 -20a20 20 0 0 1 0 40l-3-8 5-8-5-8 5-8z" fill={c.deep} />
      </>
    ),
  },
  85: {
    symbol: 'A constellation',
    hue: 'blue',
    draw: (c) => (
      <>
        <Path d="M-18 12L-6 -4 6 6 18 -16" stroke={c.soft} strokeWidth={2} {...line} />
        <G fill={c.main}>
          <Circle cx={-18} cy={12} r={4} />
          <Circle cx={-6} cy={-4} r={5} />
          <Circle cx={6} cy={6} r={4} />
          <Circle cx={18} cy={-16} r={5.5} fill={c.gold} />
        </G>
      </>
    ),
  },
  86: {
    symbol: 'The piercing star',
    hue: 'teal',
    draw: (c) => (
      <>
        <Path d="M0 -22l4 18 18 4-18 4-4 18-4-18-18-4 18-4z" fill={c.main} />
        <Circle r={4} fill={c.bg} />
      </>
    ),
  },
  87: {
    symbol: 'The highest peak',
    hue: 'teal',
    draw: (c) => (
      <>
        <Path d="M-22 20L0 -20l22 40z" fill={c.main} />
        <Path d="M0 -20l-7 13 4-2 3 4 3-4 4 2z" fill={c.bg} />
      </>
    ),
  },
  88: {
    symbol: 'An overwhelming wave',
    hue: 'blue',
    draw: (c) => (
      <>
        <Path d="M-22 20V4c4-16 18-24 30-18-8 0-12 6-10 12 3 8 14 8 24 2v20z" fill={c.main} />
        <Path d="M-22 12q6-5 11 0t11 0 11 0 11 0" stroke={c.soft} strokeWidth={2.5} {...line} />
      </>
    ),
  },
  89: {
    symbol: 'The dawn',
    hue: 'coral',
    draw: (c) => (
      <>
        <Path d="M-14 8a14 14 0 0 1 28 0z" fill={c.gold} />
        <Path d="M0 -12v-8M-14 -6l-6-6M14 -6l6-6" stroke={c.gold} strokeWidth={3} {...line} />
        <Path d="M-22 8h44M-16 16h32" stroke={c.main} strokeWidth={3.5} {...line} />
      </>
    ),
  },
  90: {
    symbol: 'The city',
    hue: 'purple',
    draw: (c) => (
      <>
        <Rect x={-22} y={-2} width={12} height={22} fill={c.deep} />
        <Rect x={10} y={-8} width={12} height={28} fill={c.deep} />
        <Path d="M-10 20V2a10 10 0 0 1 20 0v18z" fill={c.main} />
        <Path d="M0 -8v-8" stroke={c.gold} strokeWidth={2.5} {...line} />
      </>
    ),
  },
  91: {
    symbol: 'The sun',
    hue: 'amber',
    draw: (c) => (
      <>
        <Circle r={11} fill={c.main} />
        <Path d="M0 -17v-6M0 17v6M-17 0h-6M17 0h6M-12 -12l-4-4M12 12l4 4M-12 12l-4 4M12 -12l4-4" stroke={c.main} strokeWidth={3.5} {...line} />
      </>
    ),
  },
  92: {
    symbol: 'The night',
    hue: 'purple',
    draw: (c) => (
      <>
        <Path d="M6 -20a20 20 0 1 0 12 34a16 16 0 1 1-12-34z" fill={c.main} />
        <Circle cx={14} cy={-10} r={2.5} fill={c.soft} />
        <Circle cx={20} cy={2} r={2} fill={c.soft} />
      </>
    ),
  },
  93: {
    symbol: 'The morning brightness',
    hue: 'amber',
    draw: (c) => (
      <>
        <Circle cx={4} cy={-6} r={11} fill={c.gold} />
        <Path d="M4 -22v-2M20 -6h3M16 -18l2-2" stroke={c.gold} strokeWidth={3} {...line} />
        <Path d="M-14 18a8 8 0 0 1 0-16 10 10 0 0 1 19-2 9 9 0 0 1 9 18z" fill={c.bg} stroke={c.main} strokeWidth={2.5} />
      </>
    ),
  },
  94: {
    symbol: 'A heart made wide',
    hue: 'pink',
    draw: (c) => (
      <>
        <Path d="M0 18C-28 0-18-22 0-8c18-14 28 8 0 26z" fill={c.main} />
        <Path d="M-8 -4c-3 2-3 6 0 9" stroke={c.soft} strokeWidth={2.5} {...line} />
      </>
    ),
  },
  95: {
    symbol: 'The fig',
    hue: 'pink',
    draw: (c) => (
      <>
        <Path d="M0 -13c4 0 5 5 9 9 9 9 7 24-9 24s-18-15-9-24c4-4 5-9 9-9z" fill={c.main} />
        <Path d="M-5 6c-2 4-1 8 2 10" stroke={c.soft} strokeWidth={2.5} {...line} />
        <Path d="M0 -12v-8" stroke={c.deep} strokeWidth={3} {...line} />
        <Path d="M0 -17c8-7 17-4 19 1-7 4-14 4-19-1z" fill={c.soft} />
      </>
    ),
  },
  96: {
    symbol: 'An open book',
    hue: 'teal',
    draw: (c) => (
      <>
        <Path d="M0 -12c-6-4-14-5-22-4v30c8-1 16 0 22 4z" fill={c.main} />
        <Path d="M0 -12c6-4 14-5 22-4v30c-8-1-16 0-22 4z" fill={c.deep} />
        <Path d="M-16 -6c4 0 8 1 11 2M-16 2c4 0 8 1 11 2" stroke={c.bg} strokeWidth={2} {...line} />
      </>
    ),
  },
  97: {
    symbol: 'The night of decree',
    hue: 'blue',
    draw: (c) => (
      <>
        <Path d="M-4 -18a18 18 0 1 0 14 30a14 14 0 1 1-14-30z" fill={c.main} />
        <Path d="M12 -22l2.500 7 7 2.500-7 2.500-2.500 7-2.500-7-7-2.500 7-2.500z" fill={c.gold} />
      </>
    ),
  },
  98: {
    symbol: 'A clear scroll',
    hue: 'coral',
    draw: (c) => (
      <>
        <Rect x={-14} y={-18} width={28} height={36} rx={3} fill={c.soft} />
        <Rect x={-18} y={-22} width={36} height={8} rx={4} fill={c.main} />
        <Rect x={-18} y={14} width={36} height={8} rx={4} fill={c.main} />
        <Path d="M-8 -6h16M-8 0h16M-8 6h10" stroke={c.deep} strokeWidth={2} {...line} />
      </>
    ),
  },
  99: {
    symbol: 'The earth shaken',
    hue: 'coral',
    draw: (c) => (
      <>
        <Path d="M-22 -4h16l-6 10h14l-6 10h-18zM22 -4h-8l-6 10h14z" fill={c.main} />
        <Path d="M-6 -4l-6 10h14l-6 14" stroke={c.deep} strokeWidth={3} {...line} />
        <Path d="M-16 -14l4 4M0 -18v6M16 -14l-4 4" stroke={c.soft} strokeWidth={3} {...line} />
      </>
    ),
  },
  100: {
    symbol: 'A horseshoe',
    hue: 'teal',
    draw: (c) => (
      <>
        <Path d="M-14 20V0a14 14 0 0 1 28 0v20" stroke={c.main} strokeWidth={8} {...line} />
        <G fill={c.bg}>
          <Circle cx={-14} cy={10} r={1.6} />
          <Circle cx={14} cy={10} r={1.6} />
          <Circle cx={-10} cy={-8} r={1.6} />
          <Circle cx={10} cy={-8} r={1.6} />
          <Circle cy={-14} r={1.6} />
        </G>
      </>
    ),
  },
  101: {
    symbol: 'The striking blow',
    hue: 'coral',
    draw: (c) => (
      <>
        <Path d="M0 -22l5 12 11-7-4 12 12 3-11 6 7 11-13-3-2 12-6-11-10 8 3-13-13-1 10-8-9-9 13 1z" fill={c.main} />
        <Circle r={5} fill={c.gold} />
      </>
    ),
  },
  102: {
    symbol: 'Coins piled up',
    hue: 'amber',
    draw: (c) => (
      <>
        <G fill={c.main} stroke={c.deep} strokeWidth={1.5}>
          <Ellipse cx={-8} cy={14} rx={12} ry={5} />
          <Ellipse cx={-8} cy={7} rx={12} ry={5} />
          <Ellipse cx={-8} cy={0} rx={12} ry={5} />
          <Ellipse cx={10} cy={14} rx={10} ry={4.5} />
          <Ellipse cx={10} cy={8} rx={10} ry={4.5} />
          <Ellipse cx={-8} cy={-7} rx={12} ry={5} />
        </G>
        <Ellipse cx={-8} cy={-14} rx={12} ry={5} fill={c.gold} stroke={c.deep} strokeWidth={1.5} />
      </>
    ),
  },
  103: {
    symbol: 'The hourglass',
    hue: 'purple',
    draw: (c) => (
      <>
        <Path d="M-14 -20h28M-14 20h28" stroke={c.deep} strokeWidth={4} {...line} />
        <Path d="M-11 -18h22c0 10-7 12-9 18 2 6 9 8 9 18h-22c0-10 7-12 9-18-2-6-9-8-9-18z" fill={c.soft} />
        <Path d="M-6 -8h12l-6 8zM-9 18c1-6 6-7 9-12 3 5 8 6 9 12z" fill={c.main} />
      </>
    ),
  },
  104: {
    symbol: 'Words that wound',
    hue: 'pink',
    draw: (c) => (
      <>
        <Path d="M-20 -16h40v24h-22l-10 10v-10h-8z" fill={c.main} />
        <Path d="M-10 -10l20 14M10 -10l-20 14" stroke={c.bg} strokeWidth={3.5} {...line} />
      </>
    ),
  },
  105: {
    symbol: 'The elephant',
    hue: 'blue',
    draw: (c) => (
      <>
        <Path d="M-8 -12h14a14 14 0 0 1 14 14v18h-8v-10h-10v10h-8v-12z" fill={c.main} />
        <Circle cx={-10} cy={-6} r={11} fill={c.main} />
        <Path d="M-18 -2c-4 6-4 14 0 20 2 2 5 0 4-3-2-5-1-10 2-14z" fill={c.main} />
        <Path d="M-6 -14a8 9 0 0 1 8 10 8 6 0 0 1-8 2z" fill={c.deep} />
        <Circle cx={-14} cy={-8} r={1.6} fill={c.bg} />
      </>
    ),
  },
  106: {
    symbol: 'The House',
    hue: 'amber',
    draw: (c) => (
      <>
        <Rect x={-16} y={-14} width={32} height={34} rx={2} fill={c.deep} />
        <Rect x={-16} y={-6} width={32} height={5} fill={c.gold} />
        <Path d="M2 20V6h8v14z" fill={c.gold} />
      </>
    ),
  },
  107: {
    symbol: 'A bowl that is shared',
    hue: 'coral',
    draw: (c) => (
      <>
        <Path d="M-20 0h40a20 16 0 0 1-40 0z" fill={c.main} />
        <Path d="M-8 20h16" stroke={c.deep} strokeWidth={4} {...line} />
        <Path d="M-8 -8c-3-4 3-6 0-11M2 -8c-3-4 3-6 0-11M12 -8c-3-4 3-6 0-11" stroke={c.soft} strokeWidth={2.5} {...line} />
      </>
    ),
  },
  108: {
    symbol: 'A fountain of abundance',
    hue: 'blue',
    draw: (c) => (
      <>
        <Path d="M0 -2v-10M0 -12c-6-8-14-4-14 4M0 -12c6-8 14-4 14 4" stroke={c.main} strokeWidth={3.5} {...line} />
        <Path d="M-10 -2h20l-3 8h-14z" fill={c.deep} />
        <Path d="M-20 10h40l-5 10h-30z" fill={c.main} />
        <Path d="M0 6v4" stroke={c.deep} strokeWidth={4} {...line} />
      </>
    ),
  },
  109: {
    symbol: 'Two separate ways',
    hue: 'purple',
    draw: (c) => (
      <>
        <Path d="M0 22V4" stroke={c.deep} strokeWidth={5} {...line} />
        <Path d="M0 4c0-10-14-8-14-20M-20 -10l6-8 6 8" stroke={c.main} strokeWidth={5} {...line} />
        <Path d="M0 4c0-10 14-8 14-20M8 -10l6-8 6 8" stroke={c.soft} strokeWidth={5} {...line} />
      </>
    ),
  },
  110: {
    symbol: 'A banner of victory',
    hue: 'teal',
    draw: (c) => (
      <>
        <Path d="M-14 22V-22" stroke={c.deep} strokeWidth={4} {...line} />
        <Path d="M-12 -20h30l-8 10 8 10h-30z" fill={c.main} />
      </>
    ),
  },
  111: {
    symbol: 'A twisted rope',
    hue: 'coral',
    draw: (c) => (
      <>
        <Path d="M-6 -22c12 6 12 16 0 22s-12 16 0 22" stroke={c.main} strokeWidth={6} {...line} />
        <Path d="M6 -22c-12 6-12 16 0 22s12 16 0 22" stroke={c.deep} strokeWidth={6} {...line} />
      </>
    ),
  },
  112: {
    symbol: 'One',
    hue: 'teal',
    draw: (c) => (
      <>
        <Circle r={19} fill="none" stroke={c.main} strokeWidth={4} />
        <Circle r={7} fill={c.gold} />
      </>
    ),
  },
  113: {
    symbol: 'Daybreak',
    hue: 'amber',
    draw: (c) => (
      <>
        <Path d="M-10 10a10 10 0 0 1 20 0z" fill={c.gold} />
        <Path d="M0 -6v-10M-12 0l-7-7M12 0l7-7" stroke={c.gold} strokeWidth={3} {...line} />
        <Path d="M-24 20l14-22 8 12 6-8 20 18z" fill={c.deep} />
      </>
    ),
  },
  114: {
    symbol: 'A shield of refuge',
    hue: 'blue',
    draw: (c) => (
      <>
        <Path d="M0 -22l18 6v12c0 12-8 20-18 26-10-6-18-14-18-26v-12z" fill={c.main} />
        <Path d="M0 -22v44c10-6 18-14 18-26v-12z" fill={c.deep} />
      </>
    ),
  },
};

/** Used for surahs whose own symbol is not drawn yet. */
export const FALLBACK: Glyph = {
  symbol: 'A star',
  hue: 'teal',
  draw: (c) => (
    <>
      <Rect x={-13} y={-13} width={26} height={26} rx={2} fill={c.main} />
      <Rect x={-13} y={-13} width={26} height={26} rx={2} fill={c.main} transform="rotate(45)" />
      <Circle r={5} fill={c.bg} />
    </>
  ),
};
