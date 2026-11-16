import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { PressScale } from '@/components/motion';
import { TabInset } from '@/constants/theme';
import { periodOf, rowsIn, type Span, stepPeriod } from '@/lib/history';
import type { TaskKind } from '@/lib/plan';
import { type Confidence, dayKey, shiftDay, weekdayOf } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Card, feel, IconButton, NavBar, Panel } from '@/ui/core';
import { SplitPill } from '@/ui/data';
import { kindForm, Shape } from '@/ui/shapes';
import { color, hue, type HueName, kindHue, margin, radius, ratingHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const KINDS: TaskKind[] = ['old', 'recent', 'new', 'rescue'];
const KIND_LABEL: Record<TaskKind, string> = { new: 'New', recent: 'Recent review', old: 'Old review', rescue: 'Rescue' };
const RATING_WORD: Record<string, string> = { solid: 'solid', shaky: 'shaky', weak: 'forgotten' };
const SPANS: { value: Span; label: string; name: string }[] = [
  { value: 'week', label: 'W', name: 'Week' },
  { value: 'month', label: 'M', name: 'Month' },
  { value: 'all', label: '∞', name: 'All time' },
];
/** Where each disc of the breakdown sits; the largest is placed first. */
const SPOTS = [{ x: 0.36, y: 0.56 }, { x: 0.7, y: 0.34 }, { x: 0.66, y: 0.8 }, { x: 0.4, y: 0.16 }];

/** What the list below the cards is narrowed to. Every chart on the page sets it. */
type Filter = { kind?: TaskKind; day?: string };

const longDay = (key: string) =>
  new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8)), 12).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

/**
 * History: every recitation, by week, month or all time. Nothing here is only
 * for looking at: each disc, day, bar, month and card narrows the list or opens up.
 */
export default function HistoryScreen() {
  const { width } = useWindowDimensions();
  const { log, now } = useStore();
  const { day: dayParam, week: weekParam } = useLocalSearchParams<{ day?: string; week?: string }>();
  const [span, setSpan] = useState<Span>('month');
  const [anchor, setAnchor] = useState(() => dayKey(now));
  const [card, setCard] = useState(0);
  const [filter, setFilter] = useState<Filter>({});
  const [open, setOpen] = useState<number | null>(null);
  const today = dayKey(now);

  // Arriving from a day on the home screen opens that day, once for each arrival.
  const [arrived, setArrived] = useState<string | undefined>(undefined);
  const arrival = dayParam ? `d${dayParam}` : weekParam ? `w${weekParam}` : undefined;
  if (arrival && arrival !== arrived) {
    setArrived(arrival);
    setSpan(dayParam ? 'month' : 'week');
    setAnchor(dayParam ?? weekParam ?? today);
    setFilter(dayParam ? { day: dayParam } : {});
  }

  const period = useMemo(() => periodOf(span, anchor), [span, anchor]);
  const rows = useMemo(() => rowsIn(log, period), [log, period]);
  const shown = useMemo(
    () => rows.filter((row) => (!filter.kind || row.kind === filter.kind) && (!filter.day || row.day === filter.day)).reverse(),
    [rows, filter],
  );
  const byKind = useMemo(
    () => KINDS.map((kind) => ({ kind, count: rows.filter((row) => row.kind === kind).length })).filter((k) => k.count > 0).sort((a, b) => b.count - a.count),
    [rows],
  );
  const month = useMemo(() => periodOf('month', anchor), [anchor]);
  const byDay = useMemo(() => {
    const map = new Map<string, HueName[]>();
    for (const row of rowsIn(log, month)) {
      const tone = kindHue[row.kind as TaskKind];
      if (tone) map.set(row.day, [...(map.get(row.day) ?? []), tone]);
    }
    return map;
  }, [log, month]);
  // Recitations in each of the last five months, by kind, ending with the month around the anchor.
  const trend = useMemo(
    () =>
      Array.from({ length: 5 }, (_, back) => {
        let key = anchor;
        for (let n = 0; n < 4 - back; n++) key = stepPeriod('month', key, -1);
        const m = periodOf('month', key);
        const inMonth = rowsIn(log, m);
        return { key: m.start, label: m.label.slice(0, 3), total: inMonth.length, counts: KINDS.map((kind) => inMonth.filter((row) => row.kind === kind).length) };
      }),
    [log, anchor],
  );
  const peak = Math.max(1, ...trend.flatMap((m) => m.counts));

  const field = width - margin.panel * 2 - space.xl * 2;
  const largest = byKind[0]?.count ?? 1;
  const lead = weekdayOf(month.start);
  const days = Number(month.end.slice(8));

  const move = (next: { span?: Span; anchor?: string }) => {
    feel.select();
    if (next.span) setSpan(next.span);
    if (next.anchor) setAnchor(next.anchor);
    setFilter({});
    setOpen(null);
  };
  const narrow = (next: Filter) => {
    feel.select();
    setOpen(null);
    // Tapping what is already chosen clears it.
    setFilter((current) => (current.kind === next.kind && current.day === next.day ? {} : next));
  };
  const pickDay = (key: string) => {
    feel.select();
    setOpen(null);
    setFilter((current) => (current.day === key ? {} : { day: key }));
  };

  const heading = filter.day ? longDay(filter.day) : filter.kind ? KIND_LABEL[filter.kind] : `${period.label}`;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <NavBar onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* A title row like Friends and Milestones, which also keeps the controls out of the top-right corner. */}
        <Txt variant="display" accessibilityRole="header" style={styles.title}>
          History
        </Txt>
        <View style={styles.controls}>
          <View style={styles.pill} accessibilityRole="radiogroup">
            {SPANS.map((option) => (
              <PressScale
                key={option.value}
                accessibilityRole="radio"
                accessibilityLabel={option.name}
                accessibilityState={{ selected: span === option.value }}
                onPress={() => move({ span: option.value })}
                style={[styles.span, span === option.value && styles.spanOn]}>
                <Txt variant="micro" tone={span === option.value ? 'text' : 'faint'}>
                  {option.label}
                </Txt>
              </PressScale>
            ))}
          </View>
          <View style={[styles.pill, styles.stepper]}>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Earlier"
              disabled={span === 'all'}
              hitSlop={4}
              onPress={() => move({ anchor: stepPeriod(span, anchor, -1) })}
              style={styles.arrow}>
              <SymbolView name="chevron.left" size={13} tintColor={span === 'all' ? color.faint : color.text} />
            </PressScale>
            <PressScale accessibilityRole="button" accessibilityLabel={`${period.label}. Go to today`} onPress={() => move({ anchor: today })} style={styles.periodLabel}>
              {/* One line even for a week's range on a small phone. */}
              <Txt variant="micro" tone="text" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                {period.label}
              </Txt>
            </PressScale>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Later"
              disabled={span === 'all' || period.end >= today}
              hitSlop={4}
              onPress={() => move({ anchor: stepPeriod(span, anchor, 1) })}
              style={styles.arrow}>
              <SymbolView name="chevron.right" size={13} tintColor={span === 'all' || period.end >= today ? color.faint : color.text} />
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
              <View>
                <Txt variant="title">Recitation breakdown</Txt>
                <Txt variant="caption">Tap a colour to see only those recitations.</Txt>
              </View>
              {rows.length === 0 ? (
                <Txt variant="body" tone="muted">
                  Nothing recited in this period yet.
                </Txt>
              ) : (
                <View style={{ width: field, height: field }}>
                  {byKind.map((item, index) => {
                    const size = field * (0.34 + 0.3 * Math.sqrt(item.count / largest));
                    const tone = kindHue[item.kind];
                    const share = Math.round((item.count / rows.length) * 100);
                    const dimmed = filter.kind !== undefined && filter.kind !== item.kind;
                    return (
                      <View key={item.kind} style={{ position: 'absolute', left: SPOTS[index].x * field - size / 2, top: SPOTS[index].y * field - size / 2 }}>
                        <PressScale
                          accessibilityRole="button"
                          accessibilityLabel={`${KIND_LABEL[item.kind]}, ${share} percent, ${item.count} recitations. Show only these`}
                          accessibilityState={{ selected: filter.kind === item.kind }}
                          onPress={() => narrow({ kind: item.kind })}
                          style={[styles.share, { width: size, height: size, borderRadius: size / 2, backgroundColor: hue[tone].base, opacity: dimmed ? 0.35 : 1 }]}>
                          <Txt variant="title" inkOf={tone} style={styles.shareValue}>
                            {share}%
                          </Txt>
                          <Txt variant="micro" style={{ color: hue[tone].ink }}>
                            {KIND_LABEL[item.kind]}
                          </Txt>
                        </PressScale>
                      </View>
                    );
                  })}
                </View>
              )}
            </Panel>
          </View>

          <View style={{ width, paddingHorizontal: margin.panel }}>
            <Panel style={styles.card}>
              <View>
                <Txt variant="title">Monthly trend</Txt>
                <Txt variant="caption">Tap a month to open it.</Txt>
              </View>
              <View>
                <Svg width={field} height={220} accessible={false}>
                  <Path d={`M0 219.5H${field}`} stroke={color.hairline} strokeWidth={1} />
                  {KINDS.map((kind, k) => {
                    if (trend.every((m) => m.counts[k] === 0)) return null;
                    const line = trend.map((m, i) => `${i ? 'L' : 'M'}${((field * (i + 0.5)) / 5).toFixed(1)} ${(216 - (m.counts[k] / peak) * 196).toFixed(1)}`).join('');
                    return (
                      <Path key={kind} d={`${line}L${(field * 0.9).toFixed(1)} 220L${(field * 0.1).toFixed(1)} 220z`} fill={hue[kindHue[kind]].base} fillOpacity={0.16} stroke={hue[kindHue[kind]].base} strokeWidth={2} strokeLinejoin="round" />
                    );
                  })}
                </Svg>
                <View style={[styles.axis, { width: field }]}>
                  {trend.map((m) => {
                    const on = m.key === month.start;
                    // PressScale styles its inner view, so the share of the row goes on a wrapper.
                    return (
                      <View key={m.key} style={styles.axisSlot}>
                        <PressScale
                          accessibilityRole="button"
                          accessibilityLabel={`${m.label}, ${m.total} recitations. Open this month`}
                          accessibilityState={{ selected: on }}
                          onPress={() => move({ span: 'month', anchor: m.key })}
                          style={[styles.axisItem, on && styles.axisOn]}>
                          <Txt variant="micro" tone="text">
                            {m.label}
                          </Txt>
                          <Txt variant="micro">({m.total})</Txt>
                        </PressScale>
                      </View>
                    );
                  })}
                </View>
              </View>
            </Panel>
          </View>

          <View style={{ width, paddingHorizontal: margin.panel }}>
            <Panel style={styles.card}>
              <View>
                <Txt variant="title">{month.label}</Txt>
                <Txt variant="caption">Tap a day to see what you recited.</Txt>
              </View>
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
                  const future = key > today;
                  return (
                    <PressScale
                      key={key}
                      accessibilityRole="button"
                      accessibilityLabel={`${longDay(key)}, ${tones.length === 0 ? 'nothing recited' : `${tones.length} recited`}`}
                      accessibilityState={{ selected: filter.day === key, disabled: future }}
                      disabled={future}
                      onPress={() => pickDay(key)}
                      style={styles.cell}>
                      <View style={[styles.day, key === today && styles.dayToday, filter.day === key && styles.dayOn, future && styles.faded]}>
                        {tones.slice(0, 3).map((tone, n) => (
                          <View key={n} style={[styles.speck, { backgroundColor: hue[tone].base }]} />
                        ))}
                      </View>
                      <Txt variant="micro" tone={future ? 'faint' : filter.day === key ? 'text' : 'muted'}>
                        {i + 1}
                      </Txt>
                    </PressScale>
                  );
                })}
              </View>
            </Panel>
          </View>

          <View style={{ width, paddingHorizontal: margin.panel }}>
            <Panel style={styles.card}>
              <View>
                <Txt variant="title">How it went</Txt>
                <Txt variant="caption">Tap a row to see those recitations.</Txt>
              </View>
              <View style={styles.bars}>
                {KINDS.map((kind) => {
                  const mine = rows.filter((row) => row.kind === kind);
                  const count = (rating: Confidence) => mine.filter((row) => row.rating === rating).length;
                  return (
                    <PressScale
                      key={kind}
                      accessibilityRole="button"
                      accessibilityLabel={`${KIND_LABEL[kind]}: ${count('solid')} solid, ${count('shaky')} shaky, ${count('weak')} forgotten. Show only these`}
                      accessibilityState={{ selected: filter.kind === kind, disabled: mine.length === 0 }}
                      disabled={mine.length === 0}
                      onPress={() => narrow({ kind })}
                      style={[styles.bar, filter.kind !== undefined && filter.kind !== kind && styles.faded]}>
                      <View style={styles.barLabel}>
                        <Txt variant="micro" tone={kindHue[kind]}>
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
                    </PressScale>
                  );
                })}
              </View>
              <View style={styles.key}>
                {(['solid', 'shaky', 'weak'] as Confidence[]).map((rating) => (
                  <View key={rating} style={styles.keyItem}>
                    <View style={[styles.speck, { backgroundColor: hue[ratingHue[rating]].base }]} />
                    <Txt variant="caption">{RATING_WORD[rating]}</Txt>
                  </View>
                ))}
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
          <View style={styles.listHead}>
            <Txt variant="micro" tone="text" style={styles.listTitle}>
              {heading} <Txt variant="micro">({shown.length})</Txt>
            </Txt>
            {filter.kind || filter.day ? <IconButton symbol="xmark" label="Show everything" onPress={() => setFilter({})} /> : null}
          </View>
          {shown.length === 0 ? (
            <Card style={styles.empty}>
              <Txt variant="body" tone="muted">
                {filter.day ? 'Nothing was recited on this day.' : 'Nothing recited here yet. Tap the plus to begin.'}
              </Txt>
            </Card>
          ) : null}
          {shown.map((row) => {
            const kind = row.kind as TaskKind;
            const tone = kindHue[kind] ?? 'sand';
            const expanded = open === row.at;
            return (
              // Only the summary row toggles, so the actions inside stay separate buttons for VoiceOver.
              <Card key={row.at} tint={tone} style={styles.entry}>
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel={`${KIND_LABEL[kind] ?? row.kind}, ${row.title}, ${RATING_WORD[row.rating] ?? row.rating}. ${expanded ? 'Close' : 'Open'}`}
                  accessibilityState={{ expanded }}
                  onPress={() => {
                    feel.select();
                    setOpen(expanded ? null : row.at);
                  }}
                  style={styles.entryRow}>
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
                      {new Date(row.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                    </Txt>
                  </View>
                  <Shape form={kindForm[kind] ?? 0} tone={tone} size={60} />
                </PressScale>
                {expanded ? (
                  <View style={styles.more}>
                    <Txt variant="body">
                      Earned {row.noor} noor. Rated {RATING_WORD[row.rating] ?? row.rating}.
                    </Txt>
                    <View style={styles.actions}>
                      <PressScale accessibilityRole="button" accessibilityLabel={`Show only ${KIND_LABEL[kind] ?? row.kind}`} onPress={() => narrow({ kind })} style={styles.action}>
                        <Txt variant="label">Only {(KIND_LABEL[kind] ?? row.kind).toLowerCase()}</Txt>
                      </PressScale>
                      <PressScale accessibilityRole="button" accessibilityLabel="Show only this day" onPress={() => pickDay(row.day)} style={styles.action}>
                        <Txt variant="label">Only this day</Txt>
                      </PressScale>
                    </View>
                  </View>
                ) : null}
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
  spanOn: { backgroundColor: color.hairline },
  stepper: { flex: 1, justifyContent: 'space-between' },
  arrow: { width: 44, height: 40, alignItems: 'center', justifyContent: 'center' },
  periodLabel: { flex: 1, height: 40, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 40, lineHeight: 44, paddingHorizontal: margin.screen, minHeight: 56, paddingTop: space.s },
  card: { minHeight: 500, gap: space.xl },
  share: { alignItems: 'center', justifyContent: 'center', gap: 2 },
  shareValue: { fontSize: 26, lineHeight: 30 },
  axis: { flexDirection: 'row', marginTop: space.s },
  axisSlot: { flex: 1 },
  axisItem: { alignItems: 'center', gap: 2, minHeight: 44, justifyContent: 'center', paddingVertical: space.s, borderRadius: 14 },
  axisOn: { backgroundColor: color.raised },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, alignItems: 'center', gap: 4, marginBottom: space.m },
  day: { width: 38, height: 38, borderRadius: 19, backgroundColor: color.raised, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 2 },
  dayToday: { borderWidth: 1.5, borderColor: color.muted },
  dayOn: { backgroundColor: color.hairline, borderWidth: 1.5, borderColor: color.text },
  speck: { width: 8, height: 8, borderRadius: 4 },
  bars: { gap: space.l },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  faded: { opacity: 0.35 },
  barLabel: { width: 108, gap: 2 },
  barPill: { flex: 1 },
  key: { flexDirection: 'row', gap: space.l },
  keyItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  ticks: { flexDirection: 'row', justifyContent: 'center', gap: 10, alignItems: 'center' },
  tick: { width: 2, height: 10, borderRadius: 1, backgroundColor: color.faint },
  tickOn: { width: 6, height: 20, borderRadius: 3, backgroundColor: color.muted },
  list: { gap: space.s, paddingHorizontal: margin.panel },
  listHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, paddingHorizontal: space.s },
  listTitle: { flex: 1 },
  empty: { padding: space.xl },
  entry: { padding: space.xl, gap: space.l },
  entryRow: { flexDirection: 'row', alignItems: 'center', gap: space.l },
  entryText: { flex: 1, gap: 2 },
  more: { gap: space.m, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.hairline, paddingTop: space.l },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  action: { minHeight: 44, paddingHorizontal: space.l, borderRadius: radius.full, borderWidth: 1, borderColor: color.faint, justifyContent: 'center' },
});
