import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressScale } from '@/components/motion';
import { TabInset } from '@/constants/theme';
import { countBy, periodOf, rowsIn, type Span, stepPeriod } from '@/lib/history';
import type { TaskKind } from '@/lib/plan';
import { type Confidence, dayKey, shiftDay, weekdayOf } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Card, feel, Panel } from '@/ui/core';
import Svg, { Path } from 'react-native-svg';

import { SplitPill } from '@/ui/data';
import { kindForm, Shape } from '@/ui/shapes';
import { color, hue, type HueName, kindHue, margin, radius, ratingHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const KINDS: TaskKind[] = ['old', 'recent', 'new', 'rescue'];
const KIND_LABEL: Record<TaskKind, string> = { new: 'New', recent: 'Recent review', old: 'Old review', rescue: 'Rescue' };
const RATING_WORD: Record<string, string> = { solid: 'solid', shaky: 'shaky', weak: 'forgotten' };
const SPANS: { value: Span; label: string }[] = [
  { value: 'week', label: 'W' },
  { value: 'month', label: 'M' },
  { value: 'all', label: '∞' },
];
/** Where each disc of the breakdown sits and how the largest is placed first. */
const SPOTS = [{ x: 0.36, y: 0.56 }, { x: 0.7, y: 0.34 }, { x: 0.66, y: 0.8 }, { x: 0.4, y: 0.16 }];

/** History: every recitation, by week, month or all time, as cards to swipe and a list to read. */
export default function HistoryScreen() {
  const { width } = useWindowDimensions();
  const { log, now } = useStore();
  const [span, setSpan] = useState<Span>('month');
  const [anchor, setAnchor] = useState(() => dayKey(now));
  const [card, setCard] = useState(0);

  const period = useMemo(() => periodOf(span, anchor), [span, anchor]);
  const rows = useMemo(() => rowsIn(log, period), [log, period]);
  const byKind = useMemo(() => countBy(rows, 'kind'), [rows]);
  const byDay = useMemo(() => {
    const map = new Map<string, HueName[]>();
    for (const row of rows) {
      const tone = kindHue[row.kind as TaskKind];
      if (tone) map.set(row.day, [...(map.get(row.day) ?? []), tone]);
    }
    return map;
  }, [rows]);

  // Recitations in each of the last five months, by kind, ending with the month around the anchor.
  const trend = useMemo(() => {
    const months = Array.from({ length: 5 }, (_, back) => {
      let key = anchor;
      for (let n = 0; n < 4 - back; n++) key = stepPeriod('month', key, -1);
      return periodOf('month', key);
    });
    return months.map((m) => {
      const inMonth = rowsIn(log, m);
      return { label: m.label.slice(0, 3), total: inMonth.length, counts: KINDS.map((kind) => inMonth.filter((row) => row.kind === kind).length) };
    });
  }, [log, anchor]);
  const peak = Math.max(1, ...trend.flatMap((m) => m.counts));

  const cardWidth = width - margin.panel * 2;
  const field = cardWidth - space.xl * 2;
  const largest = byKind[0]?.count ?? 1;
  // The calendar shows the month around the anchor, whatever the span.
  const month = periodOf('month', anchor);
  const lead = weekdayOf(month.start);
  const days = Number(month.end.slice(8));
  const today = dayKey(now);

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.controls}>
          <View style={styles.pill} accessibilityRole="radiogroup">
            {SPANS.map((option) => (
              <PressScale
                key={option.value}
                accessibilityRole="radio"
                accessibilityLabel={option.value === 'all' ? 'All time' : option.value === 'week' ? 'Week' : 'Month'}
                accessibilityState={{ selected: span === option.value }}
                onPress={() => {
                  feel.select();
                  setSpan(option.value);
                }}
                style={[styles.span, span === option.value && styles.spanOn]}>
                <Txt variant="micro" tone={span === option.value ? 'text' : 'faint'}>
                  {option.label}
                </Txt>
              </PressScale>
            ))}
          </View>
          <View style={[styles.pill, styles.stepper]}>
            <PressScale accessibilityRole="button" accessibilityLabel="Earlier" disabled={span === 'all'} hitSlop={10} onPress={() => setAnchor(stepPeriod(span, anchor, -1))}>
              <SymbolView name="chevron.left" size={13} tintColor={span === 'all' ? color.faint : color.muted} />
            </PressScale>
            <Txt variant="micro" tone="text">
              {period.label}
            </Txt>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Later"
              disabled={span === 'all' || period.end >= today}
              hitSlop={10}
              onPress={() => setAnchor(stepPeriod(span, anchor, 1))}>
              <SymbolView name="chevron.right" size={13} tintColor={span === 'all' || period.end >= today ? color.faint : color.muted} />
            </PressScale>
          </View>
        </View>

        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(event) => setCard(Math.round(event.nativeEvent.contentOffset.x / width))}>
          <View style={{ width, paddingHorizontal: margin.panel }}>
            <Panel style={styles.card}>
              <Txt variant="title">Recitation breakdown</Txt>
              {rows.length === 0 ? (
                <Txt variant="body" tone="muted" style={styles.none}>
                  Nothing recited in this period yet.
                </Txt>
              ) : (
                <View style={{ width: field, height: field }} accessible accessibilityLabel={byKind.map((k) => `${KIND_LABEL[k.key as TaskKind]} ${Math.round((k.count / rows.length) * 100)} percent`).join(', ')}>
                  {byKind.map((item, index) => {
                    const size = field * (0.34 + 0.3 * Math.sqrt(item.count / largest));
                    const tone = kindHue[item.key as TaskKind] ?? 'sand';
                    return (
                      <View
                        key={item.key}
                        style={[
                          styles.share,
                          { width: size, height: size, borderRadius: size / 2, backgroundColor: hue[tone].base, left: SPOTS[index].x * field - size / 2, top: SPOTS[index].y * field - size / 2 },
                        ]}>
                        <Txt variant="label" inkOf={tone}>
                          {Math.round((item.count / rows.length) * 100)}%
                        </Txt>
                      </View>
                    );
                  })}
                </View>
              )}
            </Panel>
          </View>

          <View style={{ width, paddingHorizontal: margin.panel }}>
            <Panel style={styles.card}>
              <Txt variant="title">Monthly trend</Txt>
              <View accessible accessibilityLabel={trend.map((m) => `${m.label} ${m.total}`).join(', ')}>
                <Svg width={field} height={240}>
                  <Path d={`M0 239.5H${field}`} stroke={color.hairline} strokeWidth={1} />
                  {KINDS.map((kind, k) => {
                    const points = trend.map((m, i) => ({ x: (field * i) / 4, y: 236 - (m.counts[k] / peak) * 210 }));
                    if (trend.every((m) => m.counts[k] === 0)) return null;
                    const line = points.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
                    return (
                      <Path key={kind} d={`${line}L${field} 240L0 240z`} fill={hue[kindHue[kind]].base} fillOpacity={0.18} stroke={hue[kindHue[kind]].base} strokeWidth={2} strokeLinejoin="round" />
                    );
                  })}
                </Svg>
                <View style={styles.axis}>
                  {trend.map((m) => (
                    <View key={m.label} style={styles.axisItem}>
                      <Txt variant="micro" tone="text">
                        {m.label}
                      </Txt>
                      <Txt variant="micro">({m.total})</Txt>
                    </View>
                  ))}
                </View>
              </View>
            </Panel>
          </View>

          <View style={{ width, paddingHorizontal: margin.panel }}>
            <Panel style={styles.card}>
              <Txt variant="title">{month.label}</Txt>
              <View style={styles.grid}>
                {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((initial, i) => (
                  <View key={`h${i}`} style={styles.cell}>
                    <Txt variant="micro">{initial}</Txt>
                  </View>
                ))}
                {Array.from({ length: lead }, (_, i) => (
                  <View key={`b${i}`} style={styles.cell} />
                ))}
                {Array.from({ length: days }, (_, i) => {
                  const key = shiftDay(month.start, i);
                  const tones = byDay.get(key) ?? [];
                  return (
                    <View key={key} style={styles.cell} accessible accessibilityLabel={`${i + 1}, ${tones.length === 0 ? 'nothing recited' : `${tones.length} recited`}`}>
                      <View style={[styles.day, key === today && styles.dayToday]}>
                        {tones.slice(0, 3).map((tone, n) => (
                          <View key={n} style={[styles.speck, { backgroundColor: hue[tone].base }]} />
                        ))}
                      </View>
                      <Txt variant="micro" tone={key > today ? 'faint' : 'muted'}>
                        {i + 1}
                      </Txt>
                    </View>
                  );
                })}
              </View>
            </Panel>
          </View>

          <View style={{ width, paddingHorizontal: margin.panel }}>
            <Panel style={styles.card}>
              <Txt variant="title">How it went</Txt>
              <View style={styles.bars}>
                {KINDS.map((kind) => {
                  const mine = rows.filter((row) => row.kind === kind);
                  const count = (rating: Confidence) => mine.filter((row) => row.rating === rating).length;
                  return (
                    <View key={kind} style={styles.bar} accessible accessibilityLabel={`${KIND_LABEL[kind]}: ${count('solid')} solid, ${count('shaky')} shaky, ${count('weak')} forgotten`}>
                      <View style={styles.barLabel}>
                        <Txt variant="micro" tone="text">
                          {KIND_LABEL[kind]}
                        </Txt>
                        <Txt variant="micro">({mine.length})</Txt>
                      </View>
                      <View style={styles.barPill}>
                        <SplitPill
                          height={44}
                          parts={[
                            { tone: ratingHue.solid, share: count('solid') },
                            { tone: ratingHue.shaky, share: count('shaky') },
                            { tone: ratingHue.weak, share: count('weak') },
                          ]}
                        />
                      </View>
                    </View>
                  );
                })}
              </View>
            </Panel>
          </View>
        </ScrollView>

        <View style={styles.ticks} accessible={false}>
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={[styles.tick, card === i && styles.tickOn]} />
          ))}
        </View>

        <View style={styles.list}>
          {[...rows].reverse().map((row, index) => {
            const kind = row.kind as TaskKind;
            const tone = kindHue[kind] ?? 'sand';
            return (
              <Card key={`${row.at}-${index}`} tint={tone} style={styles.entry} accessible accessibilityLabel={`${KIND_LABEL[kind] ?? row.kind}, ${row.title}, ${RATING_WORD[row.rating] ?? row.rating}`}>
                <View style={styles.entryText}>
                  <Txt variant="label" tone={tone}>
                    {KIND_LABEL[kind] ?? row.kind}{' '}
                    <Txt variant="label" tone={ratingHue[row.rating as Confidence] ?? 'sand'}>
                      · {RATING_WORD[row.rating] ?? row.rating}
                    </Txt>
                  </Txt>
                  <Txt variant="label">{row.title}</Txt>
                  <Txt variant="caption">
                    {new Date(row.at).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })},{' '}
                    {new Date(row.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })} · +{row.noor} noor
                  </Txt>
                </View>
                <Shape form={kindForm[kind] ?? 0} tone={tone} size={60} />
              </Card>
            );
          })}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingTop: space.s, paddingBottom: TabInset + space.xl, gap: space.l },
  controls: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: margin.screen, gap: space.m },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    padding: 4,
    borderRadius: radius.full,
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.hairline,
  },
  span: { width: 46, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  spanOn: { backgroundColor: '#2C2C2C' },
  stepper: { flex: 1, justifyContent: 'space-between', paddingHorizontal: space.l },
  card: { minHeight: 480, gap: space.xl },
  none: { marginTop: space.xl },
  share: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, alignItems: 'center', gap: 4, marginBottom: space.m },
  day: { width: 38, height: 38, borderRadius: 19, backgroundColor: color.raised, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 2 },
  dayToday: { borderWidth: 1.5, borderColor: color.text },
  speck: { width: 8, height: 8, borderRadius: 4 },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: space.m },
  axisItem: { alignItems: 'center', gap: 2 },
  bars: { gap: space.l },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  barLabel: { width: 108, gap: 2 },
  barPill: { flex: 1 },
  ticks: { flexDirection: 'row', justifyContent: 'center', gap: 10, alignItems: 'center' },
  tick: { width: 2, height: 10, borderRadius: 1, backgroundColor: color.faint },
  tickOn: { width: 6, height: 20, borderRadius: 3, backgroundColor: color.muted },
  list: { gap: space.s, paddingHorizontal: margin.panel },
  entry: { flexDirection: 'row', alignItems: 'center', gap: space.l, padding: space.xl },
  entryText: { flex: 1, gap: 2 },
});
