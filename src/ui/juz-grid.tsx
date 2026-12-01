import { SymbolView } from 'expo-symbols';
import { StyleSheet, View } from 'react-native';

import type { JuzPosition } from '@/lib/social/decode';
import { feel, Lipped } from '@/ui/core';
import { color, hue, outline, space, useLines } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/**
 * Someone's progress across the 30 juz, six to a row: each cell fills with
 * what they have kept, a complete juz is solid with a check, and the juz they
 * are working in is ringed. A cell opens that juz's path.
 */
export function JuzGrid({ positions, current, name, onOpen }: { positions: JuzPosition[]; current: number | null; name: string; onOpen: (juz: number) => void }) {
  const lines = useLines();
  return (
    <View style={styles.grid}>
      {positions.map((p) => {
        const here = p.juz === current;
        const share = p.total ? p.kept / p.total : 0;
        return (
          <View key={p.juz} style={styles.cellWrap}>
            <Lipped
              accessibilityRole="button"
              accessibilityLabel={`Juz ${p.juz}, ${p.kept} of ${p.total} sections kept${here ? `. ${name} is here` : ''}. Opens its path`}
              onPress={() => {
                feel.select();
                onOpen(p.juz);
              }}
              face={p.complete ? hue.emerald.solid : color.surface}
              edge={p.complete ? hue.emerald.deep : here ? hue.emerald.base : color.tileLip}
              depth={3}
              round={14}
              faceStyle={[styles.cell, { borderColor: lines.surface }, here && [styles.here, { borderColor: lines.hue.emerald.base }]]}>
              {!p.complete && share > 0 ? <View style={[[styles.fill, { borderTopColor: lines.hue.emerald.bright }], { height: `${Math.max(12, share * 100)}%` }]} /> : null}
              <Txt variant="label" style={[styles.number, p.complete && { color: hue.emerald.ink }]}>
                {p.juz}
              </Txt>
              {p.complete ? <SymbolView accessible={false} name="checkmark" size={11} weight="bold" tintColor={hue.emerald.ink} /> : null}
            </Lipped>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -space.xs, rowGap: space.s },
  cellWrap: { width: `${100 / 6}%`, paddingHorizontal: space.xs },
  cell: { height: 52, alignItems: 'center', justifyContent: 'center', gap: 1, borderWidth: outline },
  here: { },
  fill: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: hue.emerald.wash, borderTopWidth: outline },
  number: { fontFamily: face.bold, fontSize: 16 },
});
