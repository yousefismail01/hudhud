import { router } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { PressScale } from '@/components/motion';
import { forecast } from '@/lib/forecast';
import type { PlanSettings, Task } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { Card, feel } from '@/ui/core';
import { color, kindHue, margin, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

type Props = { snapshot: Snapshot; settings: PlanSettings; now: number; plan: Task[] };

/** Today's preview of tomorrow, opening the week ahead. */
export function TomorrowCard({ snapshot, settings, now, plan }: Props) {
  const tomorrow = useMemo(() => forecast(snapshot, settings, now, plan, 2)[1], [snapshot, settings, now, plan]);
  const minutes = Math.max(1, Math.round(tomorrow.minutes));
  const headline = tomorrow.rest
    ? 'Tomorrow is a rest day'
    : tomorrow.tasks.length === 0
      ? 'Tomorrow: nothing planned'
      : `Tomorrow: about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;

  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={`${headline}. ${tomorrow.tasks.map((task) => task.title).join(', ')}. See the week ahead`}
      onPress={() => {
        feel.select();
        router.push('/week');
      }}>
      <Card style={styles.card}>
        <Txt variant="label">The week ahead</Txt>
        <Txt variant="title" style={styles.headline}>
          {headline}
        </Txt>
        {tomorrow.tasks.length > 0 ? (
          <View style={styles.tasks}>
            {tomorrow.tasks.map((task) => (
              <Txt key={task.id} variant="caption" tone={kindHue[task.kind]}>
                {task.title}
              </Txt>
            ))}
          </View>
        ) : null}
        <View style={styles.button}>
          <Txt variant="label">See the week</Txt>
        </View>
      </Card>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: margin.panel, padding: space.xl, gap: space.m },
  headline: { fontSize: 22, lineHeight: 28 },
  tasks: { gap: 2 },
  button: { height: 52, borderRadius: radius.full, backgroundColor: color.raised, alignItems: 'center', justifyContent: 'center', marginTop: space.s },
});
