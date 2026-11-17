import { SymbolView } from 'expo-symbols';
import { StyleSheet, View } from 'react-native';

import type { Confidence } from '@/lib/strength';
import { Tile } from '@/ui/core';
import { PathNode, type PathNodeState } from '@/ui/path-node';
import { hue, ratingHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** The three ratings, each wearing the path platform of the state it leaves the passage in (as the recitation's rating step). */
export const RATINGS: { value: Confidence; label: string; node: PathNodeState }[] = [
  { value: 'solid', label: 'Solid', node: 'solid' },
  { value: 'shaky', label: 'Shaky', node: 'shaky' },
  { value: 'weak', label: 'Forgot', node: 'slipping' },
];

/** "How did it go?" as tiles: one chosen at a time, the others dimmed once one is. */
export function RatingTiles({ value, onChange, compact }: { value: Confidence | null; onChange: (rating: Confidence) => void; compact?: boolean }) {
  return (
    <View style={styles.tiles} accessibilityRole="radiogroup">
      {RATINGS.map((option) => {
        const on = value === option.value;
        const dim = value !== null && !on;
        return (
          <Tile key={option.value} label={option.label} selected={on} tone={ratingHue[option.value]} onPress={() => onChange(option.value)} style={compact ? styles.compact : styles.tile}>
            <View style={[styles.body, dim && styles.dim]}>
              <PathNode state={option.node} size={compact ? 36 : 64} />
              <Txt variant="label" style={styles.title}>
                {option.label}
              </Txt>
              {on ? <SymbolView accessible={false} name="checkmark.circle.fill" size={24} tintColor={hue[ratingHue[option.value]].mark} /> : null}
            </View>
          </Tile>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  tiles: { gap: space.s },
  tile: { minHeight: 88 },
  compact: {},
  body: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  dim: { opacity: 0.45 },
  title: { flex: 1, fontFamily: 'HankenGrotesk_700Bold', fontSize: 17 },
});
