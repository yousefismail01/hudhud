import { Pressable, StyleSheet, View } from 'react-native';

import { labelledBars, niceScale } from '@/lib/chart-scale';
import { feel } from '@/ui/core';
import { color, hue, type HueName, opacity, radius, space, useLines } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/**
 * A measure a week (Weekly insights' Progress over time; owner's redesign, 2026-12-02): flat bars on light
 * gridlines at round values (lib/chart-scale `niceScale`), stacked by kind in each kind's colour when there are
 * several, the week in view outlined, the week holding today drawn lighter and said "so far" (it is not over). Dates
 * under the bars as "Nov 16", thinned from the last bar back when there is no room for all (`labelledBars`). A tap
 * opens that week. Each bar says its week and value to VoiceOver; the key under it names the colours.
 */
export type TrendWeek = { start: string; counts: readonly number[] };
export type TrendKind = { key: string; tone: HueName; label: string };

const CHART = 120;
const AXIS = 32;
/** Room one date label ("Nov 16") needs at the small size. */
const DATE_WIDTH = 48;
/** A bar is never wider than this, however few weeks there are. */
const BAR_MAX = 40;

const shortDay = (key: string) => new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8)), 12).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export function WeekTrend({
  weeks,
  kinds,
  width,
  chosen,
  current,
  onWeek,
  unit = ['session', 'sessions'],
  format = String,
}: {
  weeks: readonly TrendWeek[];
  kinds: readonly TrendKind[];
  width: number;
  chosen: string | null;
  current: string;
  onWeek: (start: string) => void;
  /** What a bar counts, one and many, as VoiceOver says it. */
  unit?: readonly [string, string];
  /** A value in words (page equivalents keep a tenth). */
  format?: (n: number) => string;
}) {
  const lines = useLines();
  const totals = weeks.map((w) => w.counts.reduce((a, b) => a + b, 0));
  const { top, ticks } = niceScale(Math.max(0, ...totals));
  const bar = Math.floor((width - AXIS) / Math.max(1, weeks.length));
  const dates = labelledBars(weeks.length, bar, DATE_WIDTH);
  const used = kinds.filter((_, j) => weeks.some((w) => w.counts[j] > 0));
  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <View style={{ width: AXIS, height: CHART }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {ticks.map((v) => (
            <Txt key={v} variant="small" numberOfLines={1} style={[styles.axis, { top: CHART - (v / top) * CHART }]}>
              {format(v)}
            </Txt>
          ))}
        </View>
        <View style={styles.grow}>
          {ticks.map((v) => (
            <View key={v} style={[styles.grid, { top: CHART - (v / top) * CHART }]} />
          ))}
          <View style={styles.row}>
            {weeks.map((w, i) => {
              const total = totals[i];
              const on = chosen === w.start;
              const now = w.start === current;
              return (
                <Pressable
                  key={w.start}
                  accessibilityRole="button"
                  accessibilityLabel={`Week of ${shortDay(w.start)}${now ? ', this week so far' : ''}, ${format(total)} ${total === 1 ? unit[0] : unit[1]}${kinds.length > 1 && total ? `: ${kinds.filter((_, j) => w.counts[j]).map((k) => `${format(w.counts[kinds.indexOf(k)])} ${k.label.toLowerCase()}`).join(', ')}` : ''}`}
                  accessibilityHint="Shows this week"
                  accessibilityState={{ selected: on }}
                  onPress={() => {
                    feel.select();
                    onWeek(w.start);
                  }}
                  style={({ pressed }) => [{ width: bar, alignItems: 'center' }, pressed && { opacity: opacity.pressedFace }]}>
                  <View style={styles.plot}>
                  <View style={[styles.bar, { width: Math.min(BAR_MAX, Math.max(6, bar - 10)), height: Math.max(total ? 6 : 2, (total / top) * CHART) }, on && [styles.barOn, { borderColor: lines.text }]]}>
                    {total === 0 ? <View style={styles.zero} /> : kinds.map((k, j) => (w.counts[j] ? <View key={k.key} style={{ flex: w.counts[j], backgroundColor: hue[k.tone].base, opacity: now ? 0.55 : 1 }} /> : null))}
                  </View>
                  </View>
                  {/* The date, wider than its bar: centred under it, over the bars left unlabelled beside it. */}
                  <View style={[styles.labelSlot, { width: bar }]}>
                    {dates.shown(i) ? (
                      <Txt variant="small" numberOfLines={1} style={[styles.label, { width: bar * dates.every }, (on || now) && styles.labelOn]}>
                        {shortDay(w.start)}
                      </Txt>
                    ) : null}
                  </View>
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
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  plot: { height: CHART, justifyContent: 'flex-end', alignItems: 'center' },
  axis: { position: 'absolute', left: 0, right: space.xs, marginTop: -8, textAlign: 'right' },
  grid: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: color.grid },
  bar: { borderTopLeftRadius: 4, borderTopRightRadius: 4, overflow: 'hidden', flexDirection: 'column-reverse' },
  barOn: { borderWidth: 2 },
  zero: { flex: 1, backgroundColor: color.hairline },
  labelSlot: { alignItems: 'center', overflow: 'visible', marginTop: space.xs },
  label: { textAlign: 'center' },
  labelOn: { color: color.text, fontFamily: face.semibold },
  key: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.m, rowGap: space.xs },
  keyItem: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  dot: { width: 8, height: 8, borderRadius: radius.full },
});
