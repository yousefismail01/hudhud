import { router } from 'expo-router';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Pop, PressScale, Rise } from '@/components/motion';
import type { TaskKind } from '@/lib/plan';
import { useStore } from '@/state/store';
import { feel, IconButton } from '@/ui/core';
import { Disc } from '@/ui/shapes';
import { color, kindHue, margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const LABEL: Record<TaskKind, string> = { old: 'Old\nreview', recent: 'Recent\nreview', new: 'New\nlines', rescue: 'Rescue' };

/** Where each disc sits in the square they share, for one to four of them. They overlap a little. */
const SPOTS: { x: number; y: number }[][] = [
  [{ x: 0.5, y: 0.5 }],
  [{ x: 0.28, y: 0.5 }, { x: 0.72, y: 0.5 }],
  [{ x: 0.28, y: 0.28 }, { x: 0.72, y: 0.28 }, { x: 0.5, y: 0.72 }],
  [{ x: 0.28, y: 0.28 }, { x: 0.72, y: 0.28 }, { x: 0.28, y: 0.72 }, { x: 0.72, y: 0.72 }],
];

/** Choosing what to recite: one large coloured disc for each part of today's plan still to do. */
export default function BeginScreen() {
  const { width } = useWindowDimensions();
  const { plan } = useStore();
  const tasks = plan.filter((task) => !task.done).slice(0, 4);
  const square = width - margin.screen * 2;
  const size = tasks.length === 1 ? square * 0.62 : square * 0.5;
  const spots = SPOTS[Math.max(0, tasks.length - 1)];
  const pieces = tasks.reduce((sum, task) => sum + task.ranges.length, 0);

  const choose = (id: string) => {
    feel.commit();
    // With several pages on offer the field shows them all; with one there is nothing to look over.
    router.replace(pieces > 1 ? { pathname: '/field', params: { task: id } } : { pathname: '/recite', params: { task: id } });
  };

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.nav}>
        <IconButton symbol="xmark" label="Close" onPress={() => router.back()} />
      </View>
      <Rise>
        <Txt variant="title" center style={styles.title} accessibilityRole="header">
          {tasks.length === 0 ? 'Nothing left to recite today' : 'Tap what you will recite right now'}
        </Txt>
      </Rise>
      <View style={[styles.field, { width: square, height: square }]}>
        {tasks.map((task, index) => (
          <View key={task.id} style={{ position: 'absolute', left: spots[index].x * square - size / 2, top: spots[index].y * square - size / 2 }}>
            <Pop delay={120 + index * 90}>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel={`${LABEL[task.kind].replace('\n', ' ')}, ${task.title}`}
                onPress={() => choose(task.id)}>
                <Disc tone={kindHue[task.kind]} size={size}>
                  <Txt variant="title" inkOf={kindHue[task.kind]} center style={styles.label}>
                    {LABEL[task.kind]}
                  </Txt>
                </Disc>
              </PressScale>
            </Pop>
          </View>
        ))}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas, alignItems: 'center' },
  nav: { alignSelf: 'stretch', height: 52, paddingHorizontal: margin.screen, justifyContent: 'center' },
  title: { fontSize: 28, lineHeight: 33, paddingHorizontal: space.xxl, marginTop: space.l },
  field: { marginTop: space.xxxl },
  label: { fontSize: 19, lineHeight: 22 },
});
