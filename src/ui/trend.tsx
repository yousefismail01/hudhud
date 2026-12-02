import { Pressable, StyleSheet, View } from 'react-native';

import { feel } from '@/ui/core';
import { color, hue, type HueName, opacity, radius, space, useLines } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/**
 * Sessions a week (Weekly insights; owner's redesign, 2026-12-02, moved from History, which is now for the
 * sessions themselves): flat bars on light gridlines, stacked by kind in each kind's colour, the week in view
 * outlined, the week holding today drawn lighter and said "so far" (it is not over). A tap opens that week. Each bar says its week and count to
 * VoiceOver; the key under it names the colours.
 */
export type TrendWeek = { start: string; counts: readonly number[] };
export type TrendKind = { key: string; tone: HueName; label: string };

const CHART = 120;
const AXIS = 24;
const LABEL = 22;

const shortDay = (key: string) => new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8)), 12).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export function WeekTrend({ weeks, kinds, width, chosen, current, onWeek, unit = ['session', 'sessions'] }: { weeks: readonly TrendWeek[]; kinds: readonly TrendKind[]; width: number; chosen: string | null; current: string; onWeek: (start: string) => void; /** What a bar counts, one and many, as VoiceOver says it. */ unit?: readonly [string, string] }) {
  const lines = useLines();
  const totals = weeks.map((w) => w.counts.reduce((a, b) => a + b, 0));
  const top = Math.max(4, Math.ceil(Math.max(...totals) / 4) * 4);
  const bar = Math.floor((width - AXIS) / weeks.length);
  const used = kinds.filter((_, j) => weeks.some((w) => w.counts[j] > 0));
  return (
    <View style={styles.wrap}>
      <View style={{ height: CHART + LABEL, flexDirection: 'row' }}>
        <View style={{ width: AXIS, height: CHART, justifyContent: 'space-between' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {[top, top / 2, 0].map((v) => (
            <Txt key={v} variant="small" style={styles.axis}>
              {v}
            </Txt>
          ))}
        </View>
        <View style={styles.grow}>
          {[0, 0.5, 1].map((f) => (
            <View key={f} style={[styles.grid, { top: f * CHART }]} />
          ))}
          <View style={{ flexDirection: 'row', height: CHART + LABEL, alignItems: 'flex-end' }}>
            {weeks.map((w, i) => {
              const total = totals[i];
              const on = chosen === w.start;
              const now = w.start === current;
              return (
                <Pressable
                  key={w.start}
                  accessibilityRole="button"
                  accessibilityLabel={`Week of ${shortDay(w.start)}${now ? ', this week so far' : ''}, ${total} ${total === 1 ? unit[0] : unit[1]}${kinds.length > 1 && total ? `: ${kinds.filter((_, j) => w.counts[j]).map((k) => `${w.counts[kinds.indexOf(k)]} ${k.label.toLowerCase()}`).join(', ')}` : ''}`}
                  accessibilityState={{ selected: on }}
                  onPress={() => {
                    feel.select();
                    onWeek(w.start);
                  }}
                  style={({ pressed }) => [{ width: bar, height: CHART + LABEL, alignItems: 'center', justifyContent: 'flex-end' }, pressed && { opacity: opacity.pressedFace }]}>
                  <View style={[styles.bar, { width: Math.max(6, bar - 10), height: Math.max(total ? 6 : 2, (total / top) * CHART) }, on && [styles.barOn, { borderColor: lines.text }]]}>
                    {total === 0 ? <View style={styles.zero} /> : kinds.map((k, j) => (w.counts[j] ? <View key={k.key} style={{ flex: w.counts[j], backgroundColor: hue[k.tone].base, opacity: now ? 0.55 : 1 }} /> : null))}
                  </View>
                  <Txt variant="small" numberOfLines={1} style={[styles.label, (on || now) && styles.labelOn]}>
                    {Number(w.start.slice(8))}
                  </Txt>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
      {used.length > 1 ? (
        <View style={styles.key} accessible accessibilityLabel={`Colours: ${used.map((k) => k.label).join(', ')}`}>
          {used.map((k) => (
            <View key={k.key} style={styles.keyItem}>
              <View style={[styles.dot, { backgroundColor: hue[k.tone].base }]} />
              <Txt variant="caption">{k.label}</Txt>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.m },
  grow: { flex: 1 },
  axis: { marginTop: -6 },
  grid: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: color.grid },
  bar: { borderTopLeftRadius: 4, borderTopRightRadius: 4, overflow: 'hidden', flexDirection: 'column-reverse' },
  barOn: { borderWidth: 2 },
  zero: { flex: 1, backgroundColor: color.hairline },
  label: { marginTop: space.xs },
  labelOn: { color: color.text, fontFamily: face.semibold },
  key: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.m, rowGap: space.xs },
  keyItem: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  dot: { width: 8, height: 8, borderRadius: radius.full },
});
