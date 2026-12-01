import { StyleSheet, View } from 'react-native';

import { PressScale } from '@/components/motion';
import { feel } from '@/ui/core';
import { color, hue, type HueName, radius, space, useLines } from '@/ui/tokens';
import { Txt } from '@/ui/type';

export type Part<K extends string> = { key: K; tone: HueName; share: number; label: string };

/**
 * A split pill whose segments are buttons: tapping a colour picks it, tapping
 * it again clears. The parts not picked fade.
 */
export function PressablePill<K extends string>({
  parts,
  picked,
  onPick,
  height = 44,
  unit,
  rest = 0,
}: {
  parts: Part<K>[];
  picked?: K;
  onPick: (key: K | undefined) => void;
  height?: number;
  unit: string;
  /** A share left as empty track after the parts, so "6 of 20" fills a third rather than the whole pill. */
  rest?: number;
}) {
  const shown = parts.filter((p) => p.share > 0);
  if (shown.length === 0) return <View style={[styles.pill, { height, borderRadius: height / 2 }]} accessible={false} />;
  return (
    <View style={[styles.pill, { height, borderRadius: height / 2 }]}>
      {shown.map((p) => (
        <View key={p.key} style={{ flex: p.share }}>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel={`${p.label}, ${Math.round(p.share)} ${unit}. ${picked === p.key ? 'Show all' : 'Highlight these'}`}
            accessibilityState={{ selected: picked === p.key }}
            onPress={() => {
              feel.select();
              onPick(picked === p.key ? undefined : p.key);
            }}
            style={{ height, backgroundColor: hue[p.tone].base, opacity: picked && picked !== p.key ? 0.3 : 1 }}>
            {null}
          </PressScale>
        </View>
      ))}
      {rest > 0 ? <View style={{ flex: rest }} /> : null}
    </View>
  );
}

/** A row of legend chips that pick the same thing as the pill: a dot, a word and a count. */
export function LegendChips<K extends string>({
  items,
  picked,
  onPick,
  unit,
}: {
  items: { key: K; tone?: HueName; label: string; count: number }[];
  picked?: K;
  onPick: (key: K | undefined) => void;
  unit: string;
}) {
  const lines = useLines();
  return (
    <View style={styles.legend}>
      {items.map((item) => {
        const on = picked === item.key;
        return (
          <PressScale
            key={item.key}
            accessibilityRole="button"
            accessibilityLabel={`${item.label}, ${item.count} ${unit}. ${on ? 'Show all' : 'Highlight these'}`}
            accessibilityState={{ selected: on }}
            hitSlop={6}
            onPress={() => {
              feel.select();
              onPick(on ? undefined : item.key);
            }}
            style={[styles.chip, { borderColor: lines.raised }, on && [styles.chipOn, { borderColor: lines.text }], picked && !on && styles.faded]}>
            <View style={[styles.dot, item.tone ? { backgroundColor: hue[item.tone].base } : [styles.hollow, { borderColor: lines.muted }]]} />
            <Txt variant="micro" tone="text">
              {item.label} <Txt variant="micro">({item.count})</Txt>
            </Txt>
          </PressScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', overflow: 'hidden', backgroundColor: color.raised, gap: 2, borderCurve: 'continuous' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: space.m,
    borderRadius: radius.full,
    backgroundColor: color.raised,
    borderWidth: 1,
  },
  chipOn: { },
  faded: { opacity: 0.45 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  hollow: { borderWidth: 1 },
});
