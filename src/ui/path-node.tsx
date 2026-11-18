import { type ImageStyle, type StyleProp } from 'react-native';

import { Picture } from '@/ui/picture';

/**
 * The platforms of the Journey path. The artwork is the owner's (see
 * assets/path/README.md): one sprite per state, all drawn from the same angle
 * with the light from the upper left, on square canvases with empty margins.
 */
const NODES = {
  locked: require('../../assets/path/locked.png'),
  current: require('../../assets/path/current.png'),
  memorizing: require('../../assets/path/memorizing.png'),
  solid: require('../../assets/path/solid.png'),
  shaky: require('../../assets/path/shaky.png'),
  slipping: require('../../assets/path/slipping.png'),
  settled: require('../../assets/path/settled.png'),
  juzComplete: require('../../assets/path/juz_complete.png'),
} as const;

export type PathNodeState = keyof typeof NODES;

/** Decorative: the pressable around it carries the label. Keep one size for all standard nodes; make `juzComplete` larger. */
export function PathNode({ state, size = 120, style }: { state: PathNodeState; size?: number; style?: StyleProp<ImageStyle> }) {
  return <Picture source={NODES[state]} accessible={false} style={[{ width: size, height: size }, style]} />;
}
