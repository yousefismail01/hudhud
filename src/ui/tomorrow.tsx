import { router } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { forecast } from '@/lib/forecast';
import type { Agenda } from '@/lib/plan';
import type { PlanSettings, Task } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { Button, Card } from '@/ui/core';
import { hue, kindHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

type Props = { snapshot: Snapshot; settings: PlanSettings; now: number; plan: Task[]; agenda?: Agenda };

/** Today's preview of tomorrow, opening the week ahead. */
export function TomorrowCard({ snapshot, settings, now, plan, agenda }: Props) {
  const tomorrow = useMemo(() => forecast(snapshot, settings, now, plan, 2, agenda)[1], [snapshot, settings, now, plan, agenda]);
  const minutes = Math.max(1, Math.round(tomorrow.minutes));
  const headline = tomorrow.rest
    ? 'Tomorrow is a rest day'
    : tomorrow.tasks.length === 0
      ? 'Tomorrow: nothing planned'
      : `Tomorrow: about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;

  return (
    <Card style={styles.card}>
      <Txt variant="micro" tone="muted">
        The week ahead
      </Txt>
      <Txt variant="title" style={styles.headline}>
        {headline}
      </Txt>
      {tomorrow.tasks.length > 0 ? (
        <View style={styles.tasks}>
          {tomorrow.tasks.map((task) => (
            <View key={task.id} style={styles.task}>
              <View style={[styles.dot, { backgroundColor: hue[kindHue[task.kind]].base }]} />
              <Txt variant="caption" tone="text" style={styles.taskText}>
                {task.title}
              </Txt>
            </View>
          ))}
        </View>
      ) : null}
      <Button label="See the week" kind="outline" onPress={() => router.push('/week')} accessibilityHint={headline} style={styles.button} />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { padding: space.xl, gap: space.m },
  headline: { fontSize: 22, lineHeight: 28 },
  tasks: { gap: 6 },
  task: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  dot: { width: 10, height: 10, borderRadius: 5 },
  taskText: { flex: 1 },
  button: { marginTop: space.s },
});
