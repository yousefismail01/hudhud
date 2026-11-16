import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressScale, Rise } from '@/components/motion';
import { TabInset } from '@/constants/theme';
import { overview } from '@/lib/overview';
import { isActiveDay, type TaskKind } from '@/lib/plan';
import { dayKey, shiftDay } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Card, feel, IconButton } from '@/ui/core';
import { HomeRing, WeekDots } from '@/ui/data';
import { kindForm, Shape } from '@/ui/shapes';
import { color, type HueName, kindHue, margin, radius, space } from '@/ui/tokens';
import { TomorrowCard } from '@/ui/tomorrow';
import { Txt } from '@/ui/type';

const KIND_LABEL: Record<TaskKind, string> = { new: 'New', recent: 'Recent review', old: 'Old review', rescue: 'Rescue' };
const RATING_WORD = { solid: 'solid', shaky: 'shaky', weak: 'forgotten' } as const;

function partOfDay(time: number): string {
  const hour = new Date(time).getHours();
  return hour < 12 ? 'this morning' : hour < 18 ? 'this afternoon' : 'this evening';
}

/** Home: the week, one question, the day's ring, and what has been recited so far. */
export default function TodayScreen() {
  const { plan, streak, settings, now, log, snapshot } = useStore();
  const resting = !isActiveDay(settings, now);
  const pending = plan.filter((task) => !task.done);
  const done = plan.filter((task) => task.done);
  const allDone = plan.length > 0 && pending.length === 0;

  // The week across the top, Sunday first: each day carries the colours of what was recited on it.
  const week = useMemo(() => {
    const today = new Date(now).getDay();
    const todayKey = dayKey(now);
    const byDay = new Map<string, HueName[]>();
    for (const row of log) {
      const tone = kindHue[row.kind as TaskKind];
      if (!tone) continue;
      const tones = byDay.get(row.day) ?? [];
      if (!tones.includes(tone)) tones.push(tone);
      byDay.set(row.day, tones);
    }
    return Array.from({ length: 7 }, (_, index) => ({
      today: index === today,
      rest: settings.days[index] === false,
      tones: byDay.get(shiftDay(todayKey, index - today)) ?? [],
    }));
  }, [log, now, settings.days]);
  const pages = useMemo(() => Math.round(overview(snapshot, now).pages), [snapshot, now]);

  const headline = resting
    ? 'Today is a rest day'
    : plan.length === 0
      ? 'Nothing to recite today'
      : allDone
        ? 'You have finished today'
        : `What will you recite ${partOfDay(now)}?`;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.top}>
          <IconButton symbol="gearshape" label="Settings" onPress={() => router.push('/settings')} />
        </View>
        <View style={styles.inset}>
          <WeekDots
            days={week}
            onPress={(index) => router.push({ pathname: '/history', params: { day: shiftDay(dayKey(now), index - new Date(now).getDay()) } })}
          />
        </View>

        <Rise>
          <Txt variant="display" center accessibilityRole="header" style={styles.headline}>
            {headline}
          </Txt>
        </Rise>

        <Rise delay={90}>
          <HomeRing
            done={done.map((task) => kindHue[task.kind])}
            total={plan.length}
            label={resting || plan.length === 0 ? 'Rest' : allDone ? 'Done' : 'Recite'}
            symbol={resting || plan.length === 0 ? 'moon.fill' : allDone ? 'checkmark' : 'plus'}
            onPress={pending.length > 0 ? () => router.push('/begin') : undefined}
            accessibilityLabel={`${allDone ? 'Done' : 'Recite'}. ${done.length} of ${plan.length} recited today.`}
          />
        </Rise>

        <Rise delay={160} style={styles.chips}>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel={`${streak} day streak. Open streak`}
            onPress={() => {
              feel.select();
              router.push('/streak');
            }}
            style={styles.chip}>
            <SymbolView name="bolt" size={12} tintColor={color.text} />
            <Txt variant="micro" tone="text">
              {streak} day <Txt variant="micro">streak</Txt>
            </Txt>
          </PressScale>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel={`${pages} pages kept. Open journey`}
            onPress={() => {
              feel.select();
              router.push('/journey');
            }}
            style={styles.chip}>
            <Txt variant="micro" tone="text">
              {pages} <Txt variant="micro">pages kept</Txt>
            </Txt>
          </PressScale>
        </Rise>

        {done.length > 0 && (
          <Rise delay={230} style={styles.cards}>
            {done.map((task) => {
              const tone = kindHue[task.kind];
              return (
                <PressScale
                  key={task.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Recited ${task.title}, ${RATING_WORD[task.rating ?? 'solid']}. Open in history`}
                  onPress={() => {
                    feel.select();
                    router.push({ pathname: '/history', params: { day: dayKey(now) } });
                  }}>
                <Card tint={tone} style={styles.entry}>
                  <View style={styles.entryText}>
                    <Txt variant="voice" style={styles.voice}>
                      I recited
                    </Txt>
                    <Txt variant="title" tone={tone}>
                      {task.title}
                    </Txt>
                    <Txt variant="caption">
                      {KIND_LABEL[task.kind]} · {RATING_WORD[task.rating ?? 'solid']} · +{task.earned ?? 0} noor
                    </Txt>
                  </View>
                  <Shape form={kindForm[task.kind]} tone={tone} size={64} />
                </Card>
                </PressScale>
              );
            })}
          </Rise>
        )}

        <TomorrowCard snapshot={snapshot} settings={settings} now={now} plan={plan} />

        <Rise delay={300}>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="Weekly review. See insights"
            onPress={() => {
              feel.select();
              router.push('/review');
            }}>
            <Card style={styles.review}>
              <Txt variant="label">Weekly review</Txt>
              <Txt variant="title" style={styles.reviewLine}>
                Look back on what held and what slipped this week
              </Txt>
              <View style={styles.reviewButton}>
                <Txt variant="label">See insights</Txt>
              </View>
            </Card>
          </PressScale>
        </Rise>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingBottom: TabInset + space.xl, gap: space.xl },
  top: { paddingHorizontal: margin.screen, height: 44, justifyContent: 'center' },
  inset: { paddingHorizontal: margin.screen },
  headline: { paddingHorizontal: space.xxl, marginTop: space.s },
  chips: { flexDirection: 'row', justifyContent: 'center', gap: space.s },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 32,
    paddingHorizontal: space.m,
    borderRadius: radius.full,
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.hairline,
  },
  cards: { gap: space.s, paddingHorizontal: margin.panel },
  entry: { flexDirection: 'row', alignItems: 'center', gap: space.l, padding: space.xl },
  entryText: { flex: 1, gap: 2 },
  voice: { fontSize: 20, lineHeight: 24 },
  review: { marginHorizontal: margin.panel, padding: space.xl, gap: space.l, minHeight: 220, justifyContent: 'space-between' },
  reviewLine: { fontSize: 22, lineHeight: 28 },
  reviewButton: { height: 52, borderRadius: radius.full, backgroundColor: color.raised, alignItems: 'center', justifyContent: 'center' },
});
