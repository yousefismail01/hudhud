import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressScale, Rise } from '@/components/motion';
import { TabInset } from '@/constants/theme';
import { surahOfAyah } from '@/data/quran';
import { overview } from '@/lib/overview';
import { isActiveDay, summarizePlan, type Task, type TaskKind } from '@/lib/plan';
import { dayKey, shiftDay } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Card, feel, Panel, StatChip } from '@/ui/core';
import { DayRing, SplitPill, WeekDots } from '@/ui/data';
import { Disc } from '@/ui/shapes';
import { color, hue, type HueName, kindHue, margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const KIND_LABEL: Record<TaskKind, string> = { new: 'New', recent: 'Recent review', old: 'Old review', rescue: 'Rescue' };
const RATING_LABEL = { solid: 'Solid', shaky: 'Shaky', weak: 'Forgot' } as const;
const COUNT = ['Nothing', 'One', 'Two', 'Three', 'Four'];

/** "1 minute", "15 minutes": how long the plan expects a task to take. */
function about(task: Task): string {
  const minutes = Math.max(1, Math.round(task.minutes ?? 0));
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

/** The surah a task sits in, when it sits in just one. */
function surahOf(task: Task) {
  const first = surahOfAyah(task.ranges[0].start);
  const last = surahOfAyah(task.ranges[task.ranges.length - 1].end);
  return first.n === last.n ? first : null;
}

export default function TodayScreen() {
  const { plan, streak, level, settings, now, log, snapshot } = useStore();
  const resting = !isActiveDay(settings, now);

  const core = plan.filter((task) => task.kind !== 'rescue');
  const pending = plan.filter((task) => !task.done);
  const next = pending.find((task) => task.kind !== 'rescue') ?? pending[0];
  const allDone = plan.length > 0 && pending.length === 0;
  const minutes = Math.max(1, Math.round(pending.reduce((sum, task) => sum + (task.minutes ?? 0), 0)));
  const earnedToday = plan.reduce((sum, task) => sum + (task.earned ?? 0), 0);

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

  const kept = useMemo(() => overview(snapshot, now), [snapshot, now]);
  const finishAt = useMemo(() => summarizePlan(snapshot, settings, now).finishAt, [snapshot, settings, now]);

  const headline = resting
    ? 'Rest today'
    : plan.length === 0
      ? 'Nothing to recite today'
      : allDone
        ? 'Done for today'
        : `${COUNT[pending.length] ?? pending.length} to recite`;
  const under = resting
    ? 'Your streak is safe.'
    : plan.length === 0
      ? 'Add what you know in Journey.'
      : allDone
        ? `${earnedToday} noor earned`
        : `about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;

  const open = (task: Task) => {
    feel.select();
    router.push({ pathname: '/recite', params: { task: task.id } });
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.inset}>
          <WeekDots days={week} />
        </View>

        <Rise style={styles.headline}>
          <Txt variant="display" center accessibilityRole="header">
            {headline}
          </Txt>
          <Txt variant="voice" tone="muted" center style={styles.under}>
            {under}
          </Txt>
        </Rise>

        <Rise delay={90}>
          <DayRing
            parts={core.map((task) => ({ tone: kindHue[task.kind], done: task.done }))}
            label={resting ? 'Rest' : allDone ? 'Done' : core.some((task) => task.done) ? 'Continue' : 'Begin'}
            symbol={resting || plan.length === 0 ? 'moon.fill' : allDone ? 'checkmark' : 'plus'}
            onPress={next ? () => router.push('/begin') : undefined}
            accessibilityLabel={`${allDone ? 'Done' : 'Begin'}. ${plan.length - pending.length} of ${plan.length} recited today.`}
          />
        </Rise>

        <Rise delay={160} style={styles.stats}>
          <StatChip
            value={String(streak)}
            label="day streak"
            tone={streak > 0 ? 'gold' : undefined}
            onPress={() => router.push('/streak')}
            accessibilityLabel={`${streak} day streak. Open streak`}
          />
          <StatChip value={String(level.level)} label={`level · ${level.into} noor`} accessibilityLabel={`Level ${level.level}, ${level.into} of ${level.needed} noor`} />
        </Rise>

        {plan.length > 0 && (
          <Rise delay={230} style={styles.tasks}>
            {plan.map((task) => {
              const tone = kindHue[task.kind];
              const surah = surahOf(task);
              return (
                <PressScale
                  key={task.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${KIND_LABEL[task.kind]}, ${task.title}${task.done ? `, done, ${RATING_LABEL[task.rating ?? 'solid']}` : `, about ${about(task)}`}`}
                  disabled={task.done}
                  onPress={() => open(task)}>
                  <Card tint={tone} style={[styles.task, task.done && styles.taskDone]}>
                    <Disc tone={tone} size={44}>
                      {task.done ? <SymbolView name="checkmark" size={16} weight="bold" tintColor={hue[tone].ink} /> : null}
                    </Disc>
                    <View style={styles.taskText}>
                      <Txt variant="micro" tone={tone}>
                        {KIND_LABEL[task.kind]}
                      </Txt>
                      <Txt variant="title" style={styles.taskTitle}>
                        {task.title}
                      </Txt>
                    </View>
                    <View style={styles.taskSide}>
                      {surah ? (
                        <Txt variant="arabic" tone="muted">
                          {surah.ar}
                        </Txt>
                      ) : null}
                      <Txt variant="micro">
                        {task.done
                          ? `${RATING_LABEL[task.rating ?? 'solid']} · +${task.earned ?? 0}`
                          : `${Math.max(1, Math.round(task.minutes ?? 0))} min · +${task.noor}`}
                      </Txt>
                    </View>
                  </Card>
                </PressScale>
              );
            })}
          </Rise>
        )}

        <Rise delay={300}>
          <Panel style={styles.hifz}>
            <Txt variant="micro">Your hifz</Txt>
            <View style={styles.kept}>
              <Txt variant="numeral" style={styles.keptNumber}>
                {Math.round(kept.pages)}
              </Txt>
              <Txt variant="body" tone="muted" style={styles.keptLabel}>
                of 604 pages{'\n'}kept
              </Txt>
            </View>
            <SplitPill
              parts={[
                { tone: 'emerald', share: kept.solid },
                { tone: 'sand', share: kept.shaky },
                { tone: 'coral', share: kept.weak },
              ]}
            />
            <View style={styles.legend}>
              <Legend tone="emerald" label="Solid" pages={kept.solid} />
              <Legend tone="sand" label="Shaky" pages={kept.shaky} />
              <Legend tone="coral" label="Slipping" pages={kept.weak} />
            </View>
            {finishAt ? (
              <Txt variant="caption" style={styles.finish}>
                At this pace you finish around {new Date(finishAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}.
              </Txt>
            ) : null}
          </Panel>
        </Rise>
      </ScrollView>
    </SafeAreaView>
  );
}

function Legend({ tone, label, pages }: { tone: HueName; label: string; pages: number }) {
  const count = Math.round(pages);
  return (
    <View style={styles.legendItem} accessible accessibilityLabel={`${label}, ${count} ${count === 1 ? 'page' : 'pages'}`}>
      <View style={[styles.key, { backgroundColor: hue[tone].base }]} />
      <Txt variant="caption" tone="text">
        {count}
      </Txt>
      <Txt variant="caption">{label}</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingTop: space.s, paddingBottom: TabInset + space.xl, gap: space.xl },
  inset: { paddingHorizontal: margin.screen },
  headline: { paddingHorizontal: space.xl, marginTop: space.s },
  under: { fontSize: 20, lineHeight: 26, marginTop: 2 },
  stats: { flexDirection: 'row', justifyContent: 'center', gap: space.s, paddingHorizontal: margin.screen },
  tasks: { gap: space.s, paddingHorizontal: margin.panel },
  task: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 84 },
  taskDone: { opacity: 0.6 },
  taskText: { flex: 1, gap: 2 },
  taskTitle: { fontSize: 20, lineHeight: 24 },
  taskSide: { alignItems: 'flex-end', gap: 2 },
  hifz: { marginHorizontal: margin.panel, gap: space.m },
  kept: { flexDirection: 'row', alignItems: 'flex-end', gap: space.m },
  keptNumber: { fontSize: 72, lineHeight: 74 },
  keptLabel: { marginBottom: 10 },
  legend: { flexDirection: 'row', gap: space.l, flexWrap: 'wrap' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  key: { width: 8, height: 8, borderRadius: 4 },
  finish: { marginTop: space.xs },
});
