import { SymbolView } from 'expo-symbols';
import { Fragment, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import type { Confidence } from '@/lib/strength';
import { Tile } from '@/ui/core';
import { PathNode, type PathNodeState } from '@/ui/path-node';
import { hue, ratingHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** The three ratings, each wearing the path platform of the state it leaves the passage in: the owner's art, the same the Quran tab shows. */
export const RATINGS: { value: Confidence; label: string; node: PathNodeState }[] = [
  { value: 'solid', label: 'Solid', node: 'solid' },
  { value: 'shaky', label: 'Shaky', node: 'shaky' },
  { value: 'weak', label: 'Forgot', node: 'slipping' },
];

/**
 * "How did it go?" as tiles: one chosen at a time, the others dimmed once one is.
 * The one set of rating tiles: the recitation's rating step (`size="large"`, each
 * tile wrapped by `wrap` for its entrance), logging a session and the path's dock (`compact`:
 * the three side by side, so all of them show even on a short phone with a form above).
 */
export function RatingTiles({
  value,
  onChange,
  size = 'regular',
  wrap,
}: {
  value: Confidence | null;
  onChange: (rating: Confidence) => void;
  size?: 'compact' | 'regular' | 'large';
  /** Wraps each tile, e.g. in an entrance animation; given the tile and its index. */
  wrap?: (tile: ReactNode, index: number) => ReactNode;
}) {
  const large = size === 'large';
  const compact = size === 'compact';
  return (
    <View style={large ? styles.tilesLarge : compact ? styles.tilesRow : styles.tiles} accessibilityRole="radiogroup">
      {RATINGS.map((option, index) => {
        const on = value === option.value;
        const dim = value !== null && !on;
        const tile = (
          <Tile label={option.label} selected={on} tone={ratingHue[option.value]} onPress={() => onChange(option.value)} compact={compact} style={compact ? styles.tileShare : styles.tile}>
            <View style={[large ? styles.bodyLarge : compact ? styles.bodyCompact : styles.body, dim && styles.dim]}>
              <PathNode state={option.node} size={compact ? 36 : 64} />
              <Txt variant="label" numberOfLines={1} style={large ? styles.titleLarge : compact ? styles.titleCompact : styles.title}>
                {option.label}
              </Txt>
              {on ? <SymbolView accessible={false} name="checkmark.circle.fill" size={compact ? 20 : large ? 26 : 24} tintColor={hue[ratingHue[option.value]].mark} style={compact ? styles.checkCompact : undefined} /> : null}
            </View>
          </Tile>
        );
        return <Fragment key={option.value}>{wrap ? wrap(tile, index) : tile}</Fragment>;
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  tiles: { gap: space.s },
  tilesLarge: { gap: space.m },
  tilesRow: { flexDirection: 'row', gap: space.s },
  tile: { minHeight: 88 },
  tileShare: { flex: 1 },
  bodyCompact: { alignItems: 'center', gap: space.xs, alignSelf: 'stretch' },
  titleCompact: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 16 },
  checkCompact: { position: 'absolute', top: -space.xs, right: -space.xs },
  body: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  bodyLarge: { flexDirection: 'row', alignItems: 'center', gap: space.l, alignSelf: 'stretch' },
  dim: { opacity: 0.45 },
  title: { flex: 1, fontFamily: 'HankenGrotesk_700Bold', fontSize: 17 },
  titleLarge: { flex: 1, fontFamily: 'HankenGrotesk_700Bold', fontSize: 18 },
});
