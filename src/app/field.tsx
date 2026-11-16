import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressScale, Rise } from '@/components/motion';
import { pageOfAyah } from '@/data/quran';
import { describeRange, type Task, type TaskKind } from '@/lib/plan';
import { useStore } from '@/state/store';
import { feel, IconButton } from '@/ui/core';
import { Disc, kindForm, Shape } from '@/ui/shapes';
import { color, kindHue, margin, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const KIND_LABEL: Record<TaskKind, string> = { new: 'New', recent: 'Recent review', old: 'Old review', rescue: 'Rescue' };
const DISC = 118;
const STEP = 126;

/** Positions on a honeycomb, spiralling out from the middle, so the first pieces sit at the centre. */
function honeycomb(count: number): { x: number; y: number }[] {
  const spots = [{ x: 0, y: 0 }];
  for (let ring = 1; spots.length < count; ring++) {
    let q = ring;
    let r = 0;
    const turns = [[-1, 1], [-1, 0], [0, -1], [1, -1], [1, 0], [0, 1]];
    for (const [dq, dr] of turns) {
      for (let step = 0; step < ring; step++) {
        spots.push({ x: STEP * (q + r / 2), y: STEP * 0.87 * r });
        q += dq;
        r += dr;
      }
    }
  }
  return spots.slice(0, count);
}

/**
 * Everything still to recite today, as a field of discs to move around in. One
 * disc per page or passage, coloured by its task. Tapping one brings its task
 * forward; the bar below says what it is and leads on to reciting it.
 */
export default function FieldScreen() {
  const { width, height } = useWindowDimensions();
  const { task: first } = useLocalSearchParams<{ task: string }>();
  const { plan } = useStore();
  const [chosen, setChosen] = useState(first);

  // The task the reciter came in on is laid out first, so it sits in the middle.
  const pieces = useMemo(() => {
    const pending = plan.filter((task) => !task.done);
    const ordered = [...pending.filter((t) => t.id === first), ...pending.filter((t) => t.id !== first)];
    return ordered.flatMap((task) => task.ranges.map((range) => ({ task, range, key: `${task.id}-${range.start}` })));
  }, [plan, first]);
  const spots = useMemo(() => honeycomb(pieces.length), [pieces.length]);
  const task: Task | undefined = plan.find((t) => t.id === chosen && !t.done) ?? pieces[0]?.task;

  const reach = Math.max(...spots.map((s) => Math.max(Math.abs(s.x), Math.abs(s.y))), 0) + DISC;
  const w = Math.max(width, reach * 2);
  const h = Math.max(height, reach * 2);

  if (!task) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.nav}>
          <IconButton symbol="arrow.left" label="Back" onPress={() => router.back()} />
        </View>
        <View style={styles.empty}>
          <Txt variant="title" center>
            Nothing left to recite today
          </Txt>
        </View>
      </SafeAreaView>
    );
  }
  const tone = kindHue[task.kind];
  const minutes = Math.max(1, Math.round(task.minutes ?? 0));

  return (
    <View style={styles.screen}>
      <ScrollView showsVerticalScrollIndicator={false} contentOffset={{ x: 0, y: (h - height) / 2 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentOffset={{ x: (w - width) / 2, y: 0 }}>
          <View style={{ width: w, height: h }}>
            {pieces.map((piece, index) => {
              const on = piece.task.id === task.id;
              const shade = kindHue[piece.task.kind];
              const label = piece.task.kind === 'new' ? describeRange(piece.range) : `Page ${pageOfAyah(piece.range.start)}`;
              return (
                <View key={piece.key} style={{ position: 'absolute', left: w / 2 + spots[index].x - DISC / 2, top: h / 2 + spots[index].y - DISC / 2 }}>
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel={`${label}, ${KIND_LABEL[piece.task.kind]}`}
                    accessibilityState={{ selected: on }}
                    onPress={() => {
                      feel.select();
                      setChosen(piece.task.id);
                    }}
                    style={{ opacity: on ? 1 : 0.45 }}>
                    <Disc tone={shade} size={DISC}>
                      <Txt variant="label" inkOf={shade} center numberOfLines={2} style={styles.label}>
                        {label}
                      </Txt>
                    </Disc>
                  </PressScale>
                </View>
              );
            })}
          </View>
        </ScrollView>
      </ScrollView>

      <SafeAreaView style={styles.over} pointerEvents="box-none">
        <View style={styles.nav}>
          <IconButton symbol="arrow.left" label="Back" onPress={() => router.replace('/begin')} />
        </View>
        <Rise style={styles.bar}>
          <Shape form={kindForm[task.kind]} tone={tone} size={36} />
          <View style={styles.barText}>
            <Txt variant="label" tone={tone}>
              {KIND_LABEL[task.kind]}
            </Txt>
            <Txt variant="body" numberOfLines={1}>
              {task.title}
            </Txt>
            <Txt variant="caption" numberOfLines={1}>
              About {minutes} min · +{task.noor} noor
            </Txt>
          </View>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel={`Lock in on ${task.title}`}
            onPress={() => {
              feel.commit();
              router.replace({ pathname: '/focus', params: { task: task.id, from: 'field' } });
            }}
            style={styles.lock}>
            <SymbolView name="scope" size={20} weight="medium" tintColor={color.text} />
          </PressScale>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel={`Recite ${task.title}`}
            onPress={() => {
              feel.commit();
              router.replace({ pathname: '/recite', params: { task: task.id } });
            }}
            style={styles.go}>
            <SymbolView name="arrow.right" size={20} weight="medium" tintColor={color.onAction} />
          </PressScale>
        </Rise>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl },
  over: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, justifyContent: 'space-between' },
  nav: { height: 52, paddingHorizontal: margin.screen, justifyContent: 'center', alignItems: 'flex-start' },
  label: { paddingHorizontal: space.m, fontSize: 14, lineHeight: 17 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    marginHorizontal: margin.screen,
    marginBottom: space.l,
    padding: space.m,
    paddingLeft: space.l,
    borderRadius: radius.full,
    backgroundColor: color.raised,
  },
  barText: { flex: 1 },
  lock: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.faint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  go: { width: 56, height: 56, borderRadius: 28, backgroundColor: color.action, alignItems: 'center', justifyContent: 'center' },
});
