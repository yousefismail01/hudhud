import { Pressable, StyleSheet, View } from 'react-native';

import type { ForecastDay } from '@/lib/forecast';
import type { ReadingDay } from '@/lib/khatm';
import { dayMinutes, daySaid, dayShort, legendOf, readOf, stackOf } from '@/lib/week-words';
import { feel } from '@/ui/core';
import { color, control, hue, opacity, radius, space, stroke } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/**
 * The days ahead as bars of minutes (Week ahead, and Today's own section): one column a day, its minutes over
 * a bar in layers, one per kind of work in its colour, and the day's short name under it. A rest day is a short
 * dash, never an empty bar, so it is told apart from a day with nothing planned. A tap chooses a day; the day
 * chosen has its name filled, and today's name is in the text colour with a dot under it; with `budget`, a dashed line marks the minutes set for a day on the bars' own scale. The colours are named by `WeekLegend`
 * and each column says its minutes to VoiceOver, so colour is never the only word.
 *
 * Reading is drawn paler on top of the hifz layers: the minutes line is for memorizing and reviewing, so the part
 * of a bar above it that is reading never reads as the plan running over. `compact` (Today's card): no minutes
 * over the bars, the day's initial under them, nothing to tap (the whole card opens the Week ahead page).
 * `dated`: the day of the month under each name ("Wed 2").
 */

/** Text larger than this gives the bars over to words (Today's card, the Week ahead page): seven columns of names do not fit. */
export const WEEK_LIST_SCALE = 1.4;

/** How many dashes the minutes line has across one column. */
const DASHES = 4;

export function WeekChart({
  days,
  reads = [],
  chosen,
  onChoose,
  height = 110,
  budget,
  compact = false,
  dated = false,
}: {
  days: readonly ForecastDay[];
  /** Each day's reading for the khatm going, beside the hifz plan. */
  reads?: readonly (ReadingDay | null | undefined)[];
  /** The day chosen; null before any is (today's name is marked). */
  chosen: number | null;
  onChoose: (index: number) => void;
  /** The tallest bar. */
  height?: number;
  /** The minutes set for a day: a dashed line across the bars on their own scale, so a day above it is seen at once. */
  budget?: number;
  /** Today's card: small, no figures, nothing to tap. */
  compact?: boolean;
  /** The date under each day's name. */
  dated?: boolean;
}) {
  // A quiet week still draws bars of a sensible height: the scale never goes below a quarter of an hour, and always holds the minutes line.
  const minutesOf = (i: number) => {
    const m = dayMinutes(days, reads, i);
    return Number.isFinite(m) ? Math.max(0, m) : 0;
  };
  const top = Math.max(15, budget ?? 0, ...days.map((_, i) => minutesOf(i)));
  return (
    <View style={styles.bars} accessible={compact} accessibilityElementsHidden={compact} importantForAccessibility={compact ? 'no-hide-descendants' : 'auto'}>
      {days.map((d, i) => {
        const on = i === chosen;
        const read = readOf(reads, i);
        const minutes = minutesOf(i);
        const layers = stackOf(d, read);
        // Nothing planned (extras alone are not planned work): no bar.
        const empty = d.rest || layers.length === 0;
        const h = empty ? 0 : Math.max(8, (minutes / top) * height);
        const today = i === 0;
        return (
          <Pressable
            key={d.day}
            disabled={compact}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={daySaid(days, reads, i)}
            onPress={() => {
              feel.select();
              onChoose(i);
            }}
            style={({ pressed }) => [styles.col, compact && styles.colCompact, pressed && { opacity: opacity.pressedFace }]}>
            {/* Sized by its words (an empty day holds a no-break space), so large text grows every column alike and nothing clips. */}
            {compact ? null : (
              <Txt variant="small" numberOfLines={1} style={(on || (today && chosen === null)) && { color: color.text }}>
                {empty ? '\u00A0' : `${Math.round(minutes)}`}
              </Txt>
            )}
            <View style={[styles.track, { height }]}>
              {budget ? (
                <View pointerEvents="none" style={[styles.budget, { bottom: (budget / top) * height }]}>
                  {Array.from({ length: DASHES }, (_, k) => (
                    <View key={k} style={styles.dash} />
                  ))}
                </View>
              ) : null}
              {h ? (
                // The bar's own colour is its foot's, so no hairline of the card shows between layers.
                <View style={[styles.bar, compact && styles.barCompact, { height: h, backgroundColor: hue[layers[layers.length - 1].tone].base }, chosen !== null && !on && styles.barOff]}>
                  {layers.map((layer) => (
                    <View key={layer.key} style={[{ height: minutes > 0 ? (h * layer.minutes) / minutes : 0, backgroundColor: hue[layer.tone].base }, layer.key === 'read' && styles.readLayer]} />
                  ))}
                </View>
              ) : d.rest ? (
                <View style={styles.restDash} />
              ) : null}
            </View>
            {/* The day's name: filled when chosen; today's in the text colour with a dot under it, so today and a chosen day are told apart. */}
            <View style={[styles.name, compact && styles.nameCompact, on && styles.nameOn]}>
              <Txt variant="small" numberOfLines={1} style={[styles.nameText, on ? { color: hue.emerald.text } : today ? { color: color.text } : null]}>
                {compact ? dayShort(d.day).slice(0, 1) : dayShort(d.day)}
              </Txt>
              {dated && !compact ? (
                <Txt variant="small" numberOfLines={1} style={[styles.dateText, on ? { color: hue.emerald.text } : today ? { color: color.text } : null]}>
                  {Number(d.day.slice(8))}
                </Txt>
              ) : null}
            </View>
            <View style={[styles.todayDot, today && !on && styles.todayDotOn]} />
          </Pressable>
        );
      })}
    </View>
  );
}

/** The key to the layers: only the kinds the days have, and the minutes line when it is drawn. Nothing when there is nothing to name. */
export function WeekLegend({ days, reads = [], budget }: { days: readonly ForecastDay[]; reads?: readonly (ReadingDay | null | undefined)[]; budget?: number }) {
  const legend = legendOf(days, reads);
  if (!legend.length) return null;
  return (
    <View style={styles.legend} accessible accessibilityLabel={`Colours: ${legend.map((l) => l.label).join(', ')}${budget ? `. The dashed line is your ${budget} minutes a day${legend.some((l) => l.key === 'read') ? ', without reading' : ''}` : ''}`}>
      {legend.map((l) => (
        <View key={l.key} style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: hue[l.tone].base }]} />
          <Txt variant="caption">{l.label}</Txt>
        </View>
      ))}
      {budget ? (
        <View style={styles.legendItem}>
          <View style={styles.legendDashes}>
            <View style={styles.dash} />
            <View style={styles.dash} />
          </View>
          {/* The minutes are for memorizing and reviewing: with reading in the bars, the line is read against what is under it. */}
          <Txt variant="caption">{legend.some((l) => l.key === 'read') ? `${budget} min a day, without reading` : `${budget} min a day`}</Txt>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bars: { flexDirection: 'row', justifyContent: 'space-between' },
  col: { flex: 1, alignItems: 'center', gap: space.xs, minHeight: control.minTouch },
  track: { alignSelf: 'stretch', justifyContent: 'flex-end', alignItems: 'center' },
  bar: { width: 22, borderTopLeftRadius: 6, borderTopRightRadius: 6, overflow: 'hidden' },
  // The day chosen is marked by its filled name; the other bars step back (the gold of new work is pale on a white card).
  barOff: { opacity: 0.7 },
  barCompact: { width: 14, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  // Reading, apart from what the minutes line measures.
  readLayer: { opacity: 0.45 },
  colCompact: { minHeight: 0, gap: space.xxs },
  nameCompact: { minWidth: 0, paddingVertical: 0 },
  dateText: { fontFamily: face.semibold, color: color.muted },
  // The minutes line: dashes across the column's whole width, so the columns' lines join into one.
  budget: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', zIndex: 1 },
  // Half a gap either side of each dash, so the dashes of two columns never join into a long one.
  dash: { flex: 1, height: stroke.hair, marginHorizontal: 1.5, backgroundColor: color.muted },
  restDash: { width: 14, height: 3, borderRadius: radius.full, backgroundColor: color.faint, marginBottom: space.xs },
  name: { minWidth: 36, paddingHorizontal: space.xs, paddingVertical: space.xxs, borderRadius: radius.full, alignItems: 'center' },
  // The chosen day: the wash with the hue's readable text (white on the solid teal is under 4.5:1 at this size).
  nameOn: { backgroundColor: hue.emerald.wash },
  nameText: { fontFamily: face.semibold },
  todayDot: { width: 4, height: 4, borderRadius: radius.full },
  todayDotOn: { backgroundColor: color.text },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.m, rowGap: space.xs },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  legendDot: { width: 8, height: 8, borderRadius: radius.full },
  legendDashes: { width: 16, flexDirection: 'row' },
});
