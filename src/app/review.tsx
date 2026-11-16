import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, useAnimatedValue, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, Line, RadialGradient, Rect, Stop } from 'react-native-svg';

import { PressScale, Rise } from '@/components/motion';
import { countBy, periodOf, rowsIn } from '@/lib/history';
import type { TaskKind } from '@/lib/plan';
import { dayKey, shiftDay } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Button, feel, IconButton } from '@/ui/core';
import { kindForm, Shape } from '@/ui/shapes';
import { color, hue, kindHue, margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const KIND_LABEL: Record<TaskKind, string> = { new: 'new memorization', recent: 'recent review', old: 'old review', rescue: 'rescue' };
const ROWS = 5;
/** How long each inner page stays before turning on its own, as in a story. */
const PAGE_MS = 6000;
/** The pages that turn on their own and have a segment in the bar: the three inner pages, then the close. */
const STORY = [1, 2, 3, 4];

function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((on) => live && setReduce(on))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return reduce;
}

/** The story bar: one segment per page, the ones behind full, the current one filling. */
function StoryBar({ page, fill, paused = false }: { page: number; fill: Animated.Value; paused?: boolean }) {
  return (
    <View style={styles.bar} accessible accessibilityRole="progressbar" accessibilityLabel={`Page ${page} of ${STORY.length}${paused ? ', paused' : ''}`}>
      {STORY.map((p) => (
        <View key={p} style={styles.segment}>
          {p < page ? (
            <View style={[styles.segmentFill, { width: '100%' }]} />
          ) : p === page ? (
            <Animated.View style={[styles.segmentFill, { width: fill.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]} />
          ) : null}
        </View>
      ))}
    </View>
  );
}

/** A soft field of the four colours, used only for the review's first and last pages. */
function ColourField({ width, height, rule }: { width: number; height: number; rule: boolean }) {
  const pools: { x: number; y: number; r: number; tone: keyof typeof hue }[] = [
    { x: 0.3, y: 0.18, r: 0.75, tone: 'gold' },
    { x: 0.55, y: 0.56, r: 0.8, tone: 'blue' },
    { x: 0.98, y: 0.4, r: 0.55, tone: 'emerald' },
    { x: 0.05, y: 0.9, r: 0.5, tone: 'coral' },
  ];
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill} accessible={false}>
      <Defs>
        {pools.map((pool) => (
          <RadialGradient key={pool.tone} id={`pool-${pool.tone}`} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={hue[pool.tone].base} stopOpacity={0.95} />
            <Stop offset="0.55" stopColor={hue[pool.tone].base} stopOpacity={0.55} />
            <Stop offset="1" stopColor={hue[pool.tone].base} stopOpacity={0} />
          </RadialGradient>
        ))}
      </Defs>
      <Rect width={width} height={height} fill={color.canvas} />
      {pools.map((pool) => (
        <Circle key={pool.tone} cx={pool.x * width} cy={pool.y * height} r={pool.r * width} fill={`url(#pool-${pool.tone})`} />
      ))}
      {/* The rule divides the cover's two dates; on the closing page it would only cut through the words. */}
      {rule ? <Line x1={width * 0.95} y1={height * 0.14} x2={width * 0.05} y2={height * 0.84} stroke={color.text} strokeWidth={1} /> : null}
    </Svg>
  );
}

/** The weekly review: a cover, a few pages that each say one thing about the week, and a close. */
export default function ReviewScreen() {
  const { width, height } = useWindowDimensions();
  const { log, now, settings } = useStore();
  const [page, setPage] = useState(0);
  const reduceMotion = useReduceMotion();
  // Held down, or away on another screen (History), the story waits.
  const [held, setHeld] = useState(false);
  const [focused, setFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const fill = useAnimatedValue(0);
  // How far the current page has run, kept so a pause resumes where it stopped.
  const progress = useRef(0);
  useEffect(() => {
    const id = fill.addListener(({ value }) => {
      progress.current = value;
    });
    return () => fill.removeListener(id);
  }, [fill]);
  const restart = () => {
    fill.stopAnimation();
    fill.setValue(0);
    progress.current = 0;
  };

  const week = useMemo(() => periodOf('week', dayKey(now)), [now]);
  const rows = useMemo(() => rowsIn(log, week), [log, week]);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => rows.filter((row) => row.day === shiftDay(week.start, i))), [rows, week.start]);
  const recited = days.filter((day) => day.length > 0).length;
  const planned = settings.days.filter((on) => on !== false).length;
  const solid = rows.filter((row) => row.rating === 'solid').length;
  const noor = rows.reduce((sum, row) => sum + row.noor, 0);
  const most = countBy(rows, 'kind')[0];
  const date = (key: string) => ({ month: MONTHS[Number(key.slice(5, 7)) - 1], day: key.slice(8) });
  const from = date(week.start);
  const to = date(week.end);
  const last = 4;
  const close = () => router.back();
  const go = (to: number) => {
    feel.select();
    restart();
    setPage(Math.max(0, Math.min(last, to)));
  };
  // The inner pages turn on their own; the close is the end. Reduce Motion leaves turning to the reciter.
  const playing = page >= 1 && page < last && !held && focused && !reduceMotion;
  useEffect(() => {
    if (reduceMotion && page >= 1) fill.setValue(1);
  }, [reduceMotion, page, fill]);
  useEffect(() => {
    if (!playing) return;
    const animation = Animated.timing(fill, {
      toValue: 1,
      duration: Math.max(0, (1 - progress.current) * PAGE_MS),
      easing: Easing.linear,
      useNativeDriver: false,
    });
    animation.start(({ finished }) => {
      if (finished) {
        restart();
        setPage((current) => Math.min(last, current + 1));
      }
    });
    return () => animation.stop();
    // `restart` only touches refs and the animated value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, page, fill]);
  const openDay = (index: number) => {
    feel.select();
    router.push({ pathname: '/history', params: { day: shiftDay(week.start, index) } });
  };
  const openWeek = () => {
    feel.select();
    router.push({ pathname: '/history', params: { week: week.start } });
  };

  if (page === 0 || page === last) {
    return (
      <View style={styles.screen}>
        <ColourField width={width} height={height} rule={page === 0} />
        <SafeAreaView style={styles.fill}>
          {page === 0 ? (
            <>
              <View style={styles.nav}>
                <IconButton symbol="xmark" label="Close" onPress={close} />
              </View>
              <View style={styles.cover}>
                <Txt variant="numeral" accessibilityLabel={`${from.month} ${from.day} to ${to.month} ${to.day}`}>
                  {from.month}
                  {'\n'}
                  {from.day}
                </Txt>
                <View style={styles.coverRow}>
                  <Txt variant="title" style={styles.coverTitle}>
                    Your weekly{'\n'}review
                  </Txt>
                  <Txt variant="body" style={styles.coverNote}>
                    See what held and what slipped this week
                  </Txt>
                </View>
                <Txt variant="numeral" style={styles.right} accessible={false}>
                  {to.month}
                  {'\n'}
                  {to.day}
                </Txt>
              </View>
              <View style={styles.footer}>
                <Button label="Dive in" onPress={() => go(1)} />
              </View>
            </>
          ) : (
            <>
              <View style={styles.navRow}>
                <IconButton symbol="xmark" label="Close" onPress={close} />
                <StoryBar page={page} fill={fill} />
              </View>
              {/* The last page: tapping its left side goes back, as on the pages before it. */}
              <Pressable
                accessible={false}
                onPress={(event) => event.nativeEvent.pageX < width / 3 && go(page - 1)}
                style={styles.cover}>
                <Txt variant="display" style={[styles.right, styles.closing]} accessibilityRole="header">
                  That is it for{'\n'}this week
                </Txt>
                <Txt variant="body" style={styles.keep}>
                  Keep reciting to see how next week compares
                </Txt>
              </Pressable>
              <View style={[styles.footer, styles.pair]}>
                <Button kind="outline" label="Replay" onPress={() => go(0)} style={styles.half} />
                <Button label="Done" onPress={close} style={styles.half} />
              </View>
            </>
          )}
        </SafeAreaView>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.navRow}>
        <IconButton symbol="xmark" label="Close" onPress={close} />
        <StoryBar page={page} fill={fill} paused={held} />
      </View>
      {/* As in a story: tap the right of the page to go on, the left to go back, and hold to pause. */}
      {/* Not an accessibility element itself, so VoiceOver reaches the links inside; Back and Next below turn pages for it. */}
      <Pressable
        accessible={false}
        onPress={(event) => go(event.nativeEvent.pageX < width / 3 ? page - 1 : page + 1)}
        onLongPress={() => setHeld(true)}
        onPressOut={() => setHeld(false)}
        delayLongPress={250}
        style={styles.fill}>
        {page === 1 && (
          <Rise key="grid" style={styles.slide}>
            <View style={styles.week}>
              {days.map((day, i) => (
                <PressScale
                  key={i}
                  accessibilityRole="button"
                  accessibilityLabel={`${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][i]}, ${day.length} recited. Open in history`}
                  onPress={() => openDay(i)}
                  // Days still to come have nothing to open yet.
                  disabled={shiftDay(week.start, i) > dayKey(now)}
                  style={[styles.column, i > 0 && styles.rule]}>
                  <Txt variant="label" style={styles.initial}>
                    {'SMTWTFS'[i]}
                  </Txt>
                  {Array.from({ length: ROWS }, (_, n) => {
                    const row = day[n];
                    const kind = row?.kind as TaskKind | undefined;
                    return (
                      <View key={n} style={styles.slot}>
                        {kind && kindHue[kind] ? <Shape form={kindForm[kind]} tone={kindHue[kind]} size={38} /> : <View style={styles.blank} />}
                      </View>
                    );
                  })}
                </PressScale>
              ))}
            </View>
            <Txt variant="display" center>
              Your recitations this week
            </Txt>
            <Txt variant="caption" center>
              Tap a day to open it in History.
            </Txt>
          </Rise>
        )}
        {page === 2 && (
          <Rise key="days" style={styles.slide}>
            <Txt variant="numeral" center tone={recited > 0 ? 'emerald' : 'muted'}>
              {recited}
            </Txt>
            <Txt variant="display" lineBreakStrategyIOS="push-out">
              {recited === 0 ? 'No days recited yet this week' : `You recited on ${recited} of your ${planned} days`}
            </Txt>
            <Txt variant="body" tone="muted">
              {recited >= planned ? 'Every planned day kept. This is how it stays with you.' : 'Rest days never count against you. The days you planned are the ones to guard.'}
            </Txt>
            <Button kind="outline" label="Open this week in History" onPress={openWeek} />
          </Rise>
        )}
        {page === 3 && (
          <Rise key="went" style={styles.slide}>
            <Txt variant="numeral" center tone="gold">
              {noor}
            </Txt>
            <Txt variant="display" lineBreakStrategyIOS="push-out">
              {rows.length === 0 ? 'Nothing to weigh yet' : `${solid} of ${rows.length} recitations were solid`}
            </Txt>
            <Txt variant="body" tone="muted">
              {most ? `Most of your week went to ${KIND_LABEL[most.key as TaskKind] ?? most.key}. You earned ${noor} noor.` : 'Recite once and this page fills in.'}
            </Txt>
            <Button kind="outline" label="See how each kind went" onPress={openWeek} />
          </Rise>
        )}
      </Pressable>
      <View style={styles.progress}>
        <Button kind="text" label="Back" onPress={() => go(page - 1)} />
        <Button kind="text" label="Next" onPress={() => go(page + 1)} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  fill: { flex: 1 },
  nav: { height: 52, paddingHorizontal: margin.screen, justifyContent: 'center', alignItems: 'flex-start' },
  // The close button, then the story bar; the right corner is left clear.
  navRow: { height: 52, paddingLeft: margin.screen, paddingRight: margin.screen + 44 + space.m, flexDirection: 'row', alignItems: 'center', gap: space.m },
  bar: { flex: 1, flexDirection: 'row', gap: 4 },
  segment: { flex: 1, height: 3, borderRadius: 2, overflow: 'hidden', backgroundColor: color.hairline },
  segmentFill: { height: 3, backgroundColor: color.text },
  cover: { flex: 1, paddingHorizontal: margin.screen, justifyContent: 'space-between', paddingVertical: space.l },
  coverRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.l },
  coverTitle: { flex: 1 },
  coverNote: { flex: 1, textAlign: 'right' },
  right: { textAlign: 'right' },
  closing: { fontSize: 44, lineHeight: 48, marginTop: space.xxxl },
  keep: { maxWidth: 170 },
  footer: { paddingHorizontal: margin.screen, paddingBottom: space.m },
  pair: { flexDirection: 'row', gap: space.s },
  half: { flex: 1 },
  slide: { flex: 1, paddingHorizontal: margin.screen, justifyContent: 'center', gap: space.l },
  week: { flexDirection: 'row', marginBottom: space.xxl },
  column: { flex: 1, alignItems: 'center', gap: space.s },
  rule: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: color.hairline },
  initial: { marginBottom: space.m },
  slot: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  blank: { width: 40, height: 40, borderRadius: 20, backgroundColor: color.surface },
  progress: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: margin.screen, paddingBottom: space.m },
});
