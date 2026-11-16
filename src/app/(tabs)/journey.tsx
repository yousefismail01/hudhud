import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { PressScale, Rise } from '@/components/motion';
import { TabInset } from '@/constants/theme';
import { juzPages, pageRange, TOTAL_JUZ, TOTAL_PAGES } from '@/data/quran';
import { overview } from '@/lib/overview';
import { summarize } from '@/lib/snapshot';
import { type Confidence, confidenceOf } from '@/lib/strength';
import { useStore } from '@/state/store';
import { feel, Panel } from '@/ui/core';
import { LegendChips, PressablePill } from '@/ui/filters';
import { Disc } from '@/ui/shapes';
import { color, hue, type HueName, margin, radius, ratingHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

type Status = 'done' | 'progress' | 'ahead';
type Pick = Confidence | Status;
type Stop = {
  juz: number;
  status: Status;
  kept: number;
  total: number;
  levels: Record<Confidence, number>;
};

const STATUS_TONE: Record<Status, HueName | undefined> = {
  done: 'emerald',
  progress: 'gold',
  ahead: undefined,
};
const STATUS_WORD: Record<Status, string> = {
  done: 'Complete',
  progress: 'In progress',
  ahead: 'Not started',
};
const LEVEL_WORD: Record<Confidence, string> = {
  solid: 'Solid',
  shaky: 'Shaky',
  weak: 'Slipping',
};
const VIEWS = [
  { value: 'grid', label: 'Grid' },
  { value: 'path', label: 'Path' },
] as const;
const ROW = 84;

/** Whether a juz answers to the colour or status the reciter picked. */
function matches(stop: Stop, pick: Pick | undefined): boolean {
  if (!pick) return true;
  if (pick === 'done' || pick === 'progress' || pick === 'ahead') return stop.status === pick;
  return stop.levels[pick] > 0;
}

/** The thirty juz, in the order the reciter travels them, each coloured by how far it is kept. */
export default function JourneyScreen() {
  const { width } = useWindowDimensions();
  const { snapshot, now, settings } = useStore();
  const [view, setView] = useState<'grid' | 'path'>('grid');
  const [pick, setPick] = useState<Pick | undefined>();

  /** In travel order: the first juz memorized comes first. */
  const stops = useMemo<Stop[]>(() => {
    const order = Array.from({ length: TOTAL_JUZ }, (_, i) => (settings.direction === 'end' ? TOTAL_JUZ - i : i + 1));
    return order.map((juz) => {
      const levels: Record<Confidence, number> = {
        solid: 0,
        shaky: 0,
        weak: 0,
      };
      let kept = 0;
      let full = 0;
      for (const page of juzPages[juz - 1]) {
        const found = summarize(snapshot, pageRange(page), now);
        if (found.memorized === 0) continue;
        kept++;
        if (found.memorized === found.total) full++;
        levels[confidenceOf(found.strength)]++;
      }
      const total = juzPages[juz - 1].length;
      const status: Status = full === total ? 'done' : kept > 0 ? 'progress' : 'ahead';
      return { juz, status, kept, total, levels };
    });
  }, [snapshot, now, settings.direction]);
  const whole = useMemo(() => overview(snapshot, now), [snapshot, now]);
  const statusCount = (status: Status) => stops.filter((s) => s.status === status).length;
  const here = stops.findIndex((s) => s.status !== 'done');

  const open = (juz: number) => {
    feel.select();
    router.push({ pathname: '/juz/[juz]', params: { juz: String(juz) } });
  };
  const label = (stop: Stop) =>
    `Juz ${stop.juz}, ${STATUS_WORD[stop.status].toLowerCase()}, ${stop.kept} of ${stop.total} pages kept${stop.levels.weak > 0 ? `, ${stop.levels.weak} slipping` : ''}. Open its pages`;

  const disc = (stop: Stop, size: number) => {
    const tone = STATUS_TONE[stop.status];
    const lit = matches(stop, pick);
    return (
      <View style={{ width: size, height: size, opacity: lit ? 1 : 0.22 }}>
        {tone ? (
          <Disc tone={tone} size={size}>
            <Txt variant="title" inkOf={tone} style={styles.discNumber}>
              {stop.juz}
            </Txt>
          </Disc>
        ) : (
          <View style={[styles.blank, { width: size, height: size, borderRadius: size / 2 }]}>
            <Txt variant="title" tone="faint" style={styles.discNumber}>
              {stop.juz}
            </Txt>
          </View>
        )}
        {stop.levels.weak > 0 ? <View style={styles.slip} accessible={false} /> : null}
      </View>
    );
  };

  // The path winds down the panel: the start of the journey is at the top.
  const field = width - margin.panel * 2 - space.xl * 2;
  const swing = field / 2 - 56;
  const point = (i: number) => ({
    x: field / 2 + Math.sin(i * 1.1) * swing,
    y: ROW / 2 + i * ROW,
  });
  const trail = (count: number) =>
    Array.from({ length: count }, (_, i) => {
      const p = point(i);
      if (i === 0) return `M${p.x} ${p.y}`;
      const q = point(i - 1);
      return `C${q.x} ${q.y + ROW / 2} ${p.x} ${p.y - ROW / 2} ${p.x} ${p.y}`;
    }).join(' ');

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.controls}>
          <View style={styles.pill} accessibilityRole="radiogroup">
            {VIEWS.map((option) => (
              <PressScale
                key={option.value}
                accessibilityRole="radio"
                accessibilityLabel={`${option.label} view`}
                accessibilityState={{ selected: view === option.value }}
                onPress={() => {
                  feel.select();
                  setView(option.value);
                }}
                style={[styles.segment, view === option.value && styles.segmentOn]}>
                <Txt variant="micro" tone={view === option.value ? 'text' : 'faint'}>
                  {option.label}
                </Txt>
              </PressScale>
            ))}
          </View>
        </View>

        <Rise style={styles.head}>
          <Txt variant="display" accessibilityRole="header">
            Journey
          </Txt>
          <Txt variant="caption">
            {statusCount('done')} of 30 juz complete · {settings.direction === 'end' ? 'from An-Nas toward Al-Fatihah' : 'from Al-Fatihah toward An-Nas'}
          </Txt>
        </Rise>

        <Rise delay={80}>
          <Panel style={styles.panel}>
            <View style={styles.summary}>
              <Txt variant="title" style={styles.big}>
                {Math.round(whole.pages)}
              </Txt>
              <Txt variant="micro" style={styles.summaryLabel}>
                of {TOTAL_PAGES}
                {'\n'}pages kept
              </Txt>
            </View>
            <PressablePill
              unit="pages"
              rest={Math.max(0, TOTAL_PAGES - whole.solid - whole.shaky - whole.weak)}
              picked={pick === 'solid' || pick === 'shaky' || pick === 'weak' ? pick : undefined}
              onPick={setPick}
              parts={[
                {
                  key: 'solid',
                  tone: ratingHue.solid,
                  share: whole.solid,
                  label: 'Solid',
                },
                {
                  key: 'shaky',
                  tone: ratingHue.shaky,
                  share: whole.shaky,
                  label: 'Shaky',
                },
                {
                  key: 'weak',
                  tone: ratingHue.weak,
                  share: whole.weak,
                  label: 'Slipping',
                },
              ]}
            />
            <LegendChips
              unit="pages"
              picked={pick}
              onPick={setPick}
              items={(['solid', 'shaky', 'weak'] as Confidence[]).map((level) => ({
                key: level,
                tone: ratingHue[level],
                label: LEVEL_WORD[level],
                count: Math.round(whole[level]),
              }))}
            />
            <Txt variant="caption">Tap a colour to light the juz that hold it.</Txt>
          </Panel>
        </Rise>

        <Rise delay={140}>
          <Panel style={styles.panel}>
            <View>
              <Txt variant="title">{view === 'grid' ? 'The thirty juz' : 'Your path'}</Txt>
              <Txt variant="caption">Tap a juz to see its pages.</Txt>
            </View>
            <LegendChips
              unit="juz"
              picked={pick}
              onPick={setPick}
              items={(['done', 'progress', 'ahead'] as Status[]).map((status) => ({
                key: status,
                tone: STATUS_TONE[status],
                label: STATUS_WORD[status],
                count: statusCount(status),
              }))}
            />
            {view === 'grid' ? (
              <View style={styles.grid}>
                {stops.map((stop) => (
                  <View key={stop.juz} style={styles.cell}>
                    <PressScale accessibilityRole="button" accessibilityLabel={label(stop)} onPress={() => open(stop.juz)} style={styles.cellInner}>
                      {disc(stop, 52)}
                      <Txt variant="micro" tone={stop.levels.weak > 0 ? 'coral' : 'muted'}>
                        {stop.status === 'ahead' ? '—' : `${stop.kept}/${stop.total}`}
                      </Txt>
                    </PressScale>
                  </View>
                ))}
              </View>
            ) : (
              <View style={{ width: field, height: stops.length * ROW }}>
                <Svg width={field} height={stops.length * ROW} style={StyleSheet.absoluteFill} accessible={false}>
                  <Path d={trail(stops.length)} fill="none" stroke={color.hairline} strokeWidth={4} strokeLinecap="round" />
                  {here !== 0 ? (
                    <Path d={trail(here === -1 ? stops.length : here + 1)} fill="none" stroke={hue.emerald.deep} strokeWidth={4} strokeLinecap="round" />
                  ) : null}
                </Svg>
                {stops.map((stop, i) => {
                  const p = point(i);
                  const left = p.x < field / 2;
                  return (
                    <View
                      key={stop.juz}
                      style={[styles.stopSpot, { top: p.y - 26, left: left ? p.x - 26 : undefined, right: left ? undefined : field - p.x - 26 }]}>
                      <PressScale
                        accessibilityRole="button"
                        accessibilityLabel={label(stop)}
                        onPress={() => open(stop.juz)}
                        style={[styles.stop, { flexDirection: left ? 'row' : 'row-reverse' }]}>
                        {disc(stop, 52)}
                        <View style={[styles.stopText, !left && styles.alignEnd]}>
                          <Txt variant="label" tone={stop.status === 'ahead' ? 'muted' : 'text'}>
                            Juz {stop.juz}
                          </Txt>
                          <Txt variant="micro" tone={i === here ? 'gold' : stop.levels.weak > 0 ? 'coral' : 'muted'}>
                            {i === here ? 'You are here' : stop.levels.weak > 0 ? `${stop.levels.weak} slipping` : STATUS_WORD[stop.status]}
                          </Txt>
                        </View>
                      </PressScale>
                    </View>
                  );
                })}
              </View>
            )}
            <View style={styles.note} accessible accessibilityLabel="A coral dot marks a juz with pages slipping">
              <View style={[styles.slip, styles.noteDot]} />
              <Txt variant="caption">A coral dot marks a juz with pages slipping.</Txt>
            </View>
          </Panel>
        </Rise>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: {
    paddingTop: space.s,
    paddingBottom: TabInset + space.xl,
    gap: space.s,
  },
  controls: {
    flexDirection: 'row',
    paddingHorizontal: margin.screen,
    marginBottom: space.l,
  },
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
  segment: {
    width: 72,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentOn: { backgroundColor: color.raised },
  head: {
    paddingHorizontal: margin.screen,
    gap: space.xs,
    marginBottom: space.l,
  },
  panel: { marginHorizontal: margin.panel, gap: space.l },
  summary: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  big: { fontSize: 44, lineHeight: 48 },
  summaryLabel: { lineHeight: 15 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.l },
  cell: { width: '20%', alignItems: 'center' },
  cellInner: { alignItems: 'center', gap: 6, minWidth: 56 },
  blank: {
    backgroundColor: color.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discNumber: { fontSize: 20, lineHeight: 24 },
  slip: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: hue.coral.base,
    borderWidth: 2,
    borderColor: color.surface,
  },
  stopSpot: { position: 'absolute' },
  stop: {
    alignItems: 'center',
    gap: space.m,
    minHeight: 52,
  },
  stopText: { gap: 2 },
  alignEnd: { alignItems: 'flex-end' },
  note: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  noteDot: { position: 'relative' },
});
