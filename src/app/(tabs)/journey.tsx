import { router } from 'expo-router';
import { type ComponentRef, useMemo, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { T } from '@/components/ui';
import { Spacing, TabInset } from '@/constants/theme';
import { juzPages, juzRange, pageRange, TOTAL_JUZ } from '@/data/quran';
import { useTheme } from '@/hooks/use-theme';
import { summarize } from '@/lib/snapshot';
import { useStore } from '@/state/store';

const STEP = 104;
const NODE = 60;

type Stop = {
  juz: number;
  status: 'done' | 'current' | 'ahead';
  pagesDone: number;
  pagesTotal: number;
  slipping: number;
};

export default function JourneyScreen() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const { snapshot, now, settings, plan } = useStore();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  /** Stops in travel order: the first juz memorized comes first. */
  const stops = useMemo<Stop[]>(() => {
    const order = Array.from({ length: TOTAL_JUZ }, (_, i) => (settings.direction === 'end' ? TOTAL_JUZ - i : i + 1));
    let currentFound = false;
    return order.map((juz) => {
      const summary = summarize(snapshot, juzRange(juz), now);
      const pages = juzPages[juz - 1];
      let pagesDone = 0;
      let slipping = 0;
      for (const page of pages) {
        const p = summarize(snapshot, pageRange(page), now);
        if (p.memorized === p.total) pagesDone++;
        if (p.memorized > 0 && p.strength < 0.45) slipping++;
      }
      let status: Stop['status'] = 'ahead';
      if (summary.memorized === summary.total) status = 'done';
      else if (!currentFound) {
        status = 'current';
        currentFound = true;
      }
      return { juz, status, pagesDone, pagesTotal: pages.length, slipping };
    });
  }, [snapshot, now, settings.direction]);

  const totals = useMemo(() => {
    let pages = 0;
    let solid = 0;
    let known = 0;
    for (let page = 1; page <= 604; page++) {
      const p = summarize(snapshot, pageRange(page), now);
      if (p.memorized === 0) continue;
      pages += p.memorized / p.total;
      known++;
      if (p.strength >= 0.75) solid++;
    }
    return { pages, solid: known ? Math.round((solid / known) * 100) : 0 };
  }, [snapshot, now]);

  // The path is drawn bottom to top: the start of the journey is at the bottom.
  const height = stops.length * STEP + 40;
  const centre = width / 2;
  const swing = Math.min(110, width / 2 - 70);
  const point = (index: number) => ({
    x: centre + Math.sin(index * 1.15) * swing,
    y: height - 60 - index * STEP,
  });
  const pathThrough = (count: number) => {
    let d = '';
    for (let i = 0; i < count; i++) {
      const p = point(i);
      if (i === 0) d = `M${p.x} ${p.y}`;
      else {
        const q = point(i - 1);
        d += ` C${q.x} ${q.y - STEP / 2} ${p.x} ${p.y + STEP / 2} ${p.x} ${p.y}`;
      }
    }
    return d;
  };
  const currentIndex = stops.findIndex((s) => s.status === 'current');
  const reached = currentIndex === -1 ? stops.length : currentIndex + 1;
  const done = stops.filter((s) => s.status === 'done').length;
  const nextTask = plan.find((t) => !t.done && t.kind !== 'rescue');

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]} edges={['top']}>
      <View style={styles.header}>
        <T type="largeTitle" style={styles.title}>
          Journey
        </T>
        <T type="caption" style={styles.title}>
          {done === 0
            ? 'Your path through the thirty juz starts here.'
            : `${done} of 30 juz complete. ${totals.solid >= 50 ? 'Most of it is solid.' : 'Keep reviewing to make it solid.'}`}
        </T>
      </View>

      <ScrollView
        ref={scroll}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ height: height + TabInset }}
        onContentSizeChange={() => {
          const focus = point(Math.max(0, reached - 1)).y;
          scroll.current?.scrollTo({ y: Math.max(0, focus - 320), animated: false });
        }}>
        <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
          <Path d={pathThrough(stops.length)} fill="none" stroke={theme.line} strokeWidth={5} strokeLinecap="round" />
          {reached > 1 && (
            <Path d={pathThrough(reached)} fill="none" stroke={theme.accent} strokeWidth={5} strokeLinecap="round" />
          )}
        </Svg>
        {stops.map((stop, index) => {
          const p = point(index);
          const left = p.x < centre;
          const isCurrent = stop.status === 'current';
          const size = isCurrent ? NODE + 8 : stop.status === 'done' ? NODE : NODE - 12;
          return (
            <View key={stop.juz}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Juz ${stop.juz}, ${stop.status === 'done' ? 'complete' : isCurrent ? 'in progress' : 'not started'}`}
                accessibilityHint={isCurrent && nextTask ? 'Continues your recitation' : 'Opens the pages of this juz'}
                onPress={() =>
                  isCurrent && nextTask
                    ? router.push({ pathname: '/recite', params: { task: nextTask.id } })
                    : router.push({ pathname: '/juz/[juz]', params: { juz: String(stop.juz) } })
                }
                style={[
                  styles.node,
                  {
                    left: p.x - size / 2,
                    top: p.y - size / 2,
                    width: size,
                    height: size,
                    borderRadius: size / 2,
                    backgroundColor: stop.status === 'done' ? theme.accent : isCurrent ? theme.card : theme.fill,
                    borderWidth: isCurrent ? 4 : 0,
                    borderColor: theme.accent,
                  },
                ]}>
                <T
                  type="headline"
                  style={{
                    color: stop.status === 'done' ? theme.onAccent : isCurrent ? theme.accent : theme.textSecondary,
                  }}>
                  {stop.juz}
                </T>
                {stop.slipping > 0 && (
                  <View style={[styles.badge, { backgroundColor: theme.warn, borderColor: theme.background }]} />
                )}
              </Pressable>
              <View
                style={[
                  styles.label,
                  { top: p.y - 20 },
                  left ? { left: p.x + size / 2 + 12 } : { right: width - p.x + size / 2 + 12, alignItems: 'flex-end' },
                ]}>
                <T bold={stop.status !== 'ahead'} color={stop.status === 'ahead' ? 'textSecondary' : 'text'}>
                  Juz {stop.juz}
                </T>
                {isCurrent && <T type="caption">You are here</T>}
                {stop.status === 'done' && (
                  <T type="caption" color={stop.slipping > 0 ? 'warn' : 'accent'}>
                    {stop.slipping > 0 ? 'Needs review' : 'Complete'}
                  </T>
                )}
              </View>
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: Spacing.four, paddingTop: Spacing.four, paddingBottom: Spacing.two, gap: Spacing.one },
  title: { paddingHorizontal: Spacing.one },
  node: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: -2, right: -2, width: 16, height: 16, borderRadius: 8, borderWidth: 2 },
  label: { position: 'absolute' },
});
