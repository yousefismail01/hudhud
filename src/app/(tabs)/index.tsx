import { router } from 'expo-router';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DailyRing } from '@/components/daily-ring';
import { PressScale } from '@/components/motion';
import { WeekStrip } from '@/components/streak-art';
import { Card, T } from '@/components/ui';
import { Spacing, TabInset } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { isActiveDay, type Task, type TaskKind } from '@/lib/plan';
import { useStore } from '@/state/store';

const SYMBOL: Record<TaskKind, SFSymbol> = {
  new: 'leaf.fill',
  recent: 'arrow.triangle.2.circlepath',
  old: 'clock.arrow.circlepath',
  rescue: 'drop.fill',
};
const KIND_LABEL: Record<TaskKind, string> = {
  new: 'New',
  recent: 'Recent review',
  old: 'Old review',
  rescue: 'Rescue',
};
const RATING_LABEL = { solid: 'Solid', shaky: 'Shaky', weak: 'Forgot' } as const;

function partOfDay(time: number): string {
  const hour = new Date(time).getHours();
  return hour < 12 ? 'this morning' : hour < 18 ? 'this afternoon' : 'this evening';
}

export default function TodayScreen() {
  const theme = useTheme();
  const { plan, streak, settings, now, log } = useStore();
  const resting = !isActiveDay(settings, now);

  const core = plan.filter((task) => task.kind !== 'rescue');
  const next = plan.find((task) => !task.done && task.kind !== 'rescue') ?? plan.find((task) => !task.done);
  const allDone = core.length > 0 && core.every((task) => task.done);
  const open = (task: Task) => router.push({ pathname: '/recite', params: { task: task.id } });

  const recited = useMemo(() => new Set(log.map((row) => row.day)), [log]);

  const headline = resting
    ? 'Today is a rest day'
    : core.length === 0
      ? 'Nothing to recite today'
      : allDone
        ? 'You have finished today'
        : `What will you recite ${partOfDay(now)}?`;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <WeekStrip recited={recited} now={now} active={settings.days} />

        <T type="largeTitle" style={styles.headline}>
          {headline}
        </T>

        <DailyRing parts={core.map((task) => task.done)} onPress={next ? () => router.push('/begin') : undefined} />

        <PressScale
          accessibilityRole="button"
          accessibilityLabel={`${streak} day streak. Open streak`}
          onPress={() => router.push('/streak')}
          style={[styles.streak, { borderColor: theme.line }]}>
          <SymbolView name="flame.fill" size={13} tintColor={streak > 0 ? theme.flame : theme.textSecondary} />
          <T type="caption" bold color={streak > 0 ? 'text' : 'textSecondary'}>
            {streak} day streak
          </T>
        </PressScale>

        {plan.length === 0 ? (
          <T type="caption" style={styles.note}>
            {resting
              ? 'Nothing is planned, and your streak is safe.'
              : 'Tap a juz in Journey to add what you know, or give the plan more minutes in Awards.'}
          </T>
        ) : (
          <Card style={styles.list}>
            {plan.map((task, index) => (
              <Pressable
                key={task.id}
                accessibilityRole="button"
                accessibilityLabel={`${KIND_LABEL[task.kind]}, ${task.title}${task.done ? ', done' : ''}`}
                disabled={task.done}
                onPress={() => open(task)}
                style={[styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.line }]}>
                <SymbolView
                  name={task.done ? 'checkmark.circle.fill' : SYMBOL[task.kind]}
                  size={20}
                  tintColor={task.done ? theme.accent : task.kind === 'rescue' ? theme.warn : theme.textSecondary}
                  style={styles.icon}
                />
                <View style={styles.rowText}>
                  <T bold color={task.done ? 'textSecondary' : 'text'}>
                    {task.title}
                  </T>
                  <T type="caption">{task.subtitle}</T>
                </View>
                {task.done && task.rating ? (
                  <T type="caption" bold color="accent">
                    {RATING_LABEL[task.rating]}
                  </T>
                ) : (
                  <SymbolView name="chevron.right" size={13} tintColor={theme.textSecondary} />
                )}
              </Pressable>
            ))}
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: Spacing.four, paddingBottom: TabInset + Spacing.four, gap: Spacing.five, alignItems: 'center' },
  headline: { textAlign: 'center', paddingHorizontal: Spacing.five, marginTop: Spacing.two },
  streak: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 15,
    borderWidth: StyleSheet.hairlineWidth,
  },
  note: { textAlign: 'center', paddingHorizontal: Spacing.five },
  list: { paddingVertical: 0, alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 60 },
  icon: { width: 24 },
  rowText: { flex: 1 },
});
