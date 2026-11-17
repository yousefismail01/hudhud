import { router } from '@/lib/router';
import { StyleSheet, View } from 'react-native';

import type { ForecastDay } from '@/lib/forecast';
import { Button, Card } from '@/ui/core';
import { lookOf } from '@/ui/task-look';
import { hue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** Today's preview of tomorrow, opening the week ahead. `tomorrow` is the forecast's day, read once by the screen. */
export function TomorrowCard({ tomorrow }: { tomorrow: ForecastDay }) {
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
              <View style={[styles.dot, { backgroundColor: hue[lookOf(task).tone].base }]} />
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
