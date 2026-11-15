import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, useAnimatedValue, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Blob, type Hue, Pop, Rise } from '@/components/motion';
import { T } from '@/components/ui';
import { Serif, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { TaskKind } from '@/lib/plan';
import { useStore } from '@/state/store';

export const KIND_HUE: Record<TaskKind, Hue> = { old: 'blue', recent: 'emerald', new: 'gold', rescue: 'amber' };
const KIND_LABEL: Record<TaskKind, string> = { old: 'Old review', recent: 'Recent review', new: 'New', rescue: 'Rescue' };

/** Where each ball sits, as fractions of the square they share, for one to four of them. */
const LAYOUTS: { x: number; y: number }[][] = [
  [{ x: 0.5, y: 0.5 }],
  [{ x: 0.3, y: 0.34 }, { x: 0.7, y: 0.68 }],
  [{ x: 0.3, y: 0.28 }, { x: 0.72, y: 0.4 }, { x: 0.4, y: 0.76 }],
  [{ x: 0.27, y: 0.27 }, { x: 0.73, y: 0.27 }, { x: 0.27, y: 0.73 }, { x: 0.73, y: 0.73 }],
];

/**
 * Choosing what to recite. Each part of today's plan is a glowing ball; the
 * one you tap swells to fill the screen and becomes the recitation.
 */
export default function BeginScreen() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const { plan } = useStore();
  const tasks = plan.filter((task) => !task.done).slice(0, 4);
  const [chosen, setChosen] = useState<string | null>(null);
  const swell = useAnimatedValue(0);

  const square = width - Spacing.four * 2;
  const size = tasks.length === 1 ? square * 0.62 : tasks.length === 2 ? square * 0.5 : square * 0.44;
  const spots = LAYOUTS[Math.max(0, tasks.length - 1)];

  const choose = (id: string) => {
    if (chosen) return;
    setChosen(id);
    Animated.timing(swell, { toValue: 1, duration: 520, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() =>
      router.replace({ pathname: '/recite', params: { task: id } }),
    );
  };
  const away = swell.interpolate({ inputRange: [0, 0.4], outputRange: [1, 0], extrapolate: 'clamp' });

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
      <Animated.View style={[styles.nav, { opacity: away }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={() => router.back()}
          style={[styles.close, { backgroundColor: theme.card }]}>
          <SymbolView name="xmark" size={15} tintColor={theme.text} />
        </Pressable>
      </Animated.View>

      <Animated.View style={{ opacity: away }}>
        <Rise>
          <T style={styles.title}>{tasks.length === 0 ? 'Nothing left to recite today' : 'What will you recite right now?'}</T>
        </Rise>
      </Animated.View>

      <View style={[styles.field, { width: square, height: square }]}>
        {tasks.map((task, index) => {
          const spot = spots[index];
          const mine = chosen === task.id;
          return (
            <Animated.View
              key={task.id}
              style={[
                styles.spot,
                { left: spot.x * square - size / 2, top: spot.y * square - size / 2, zIndex: mine ? 2 : 1 },
                mine
                  ? { transform: [{ scale: swell.interpolate({ inputRange: [0, 1], outputRange: [1, 9] }) }] }
                  : chosen && { opacity: away },
              ]}>
              <Pop delay={120 + index * 110}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${KIND_LABEL[task.kind]}, ${task.title}`}
                  onPress={() => choose(task.id)}>
                  <Blob hue={KIND_HUE[task.kind]} size={size} phase={index}>
                    <Animated.View style={[styles.label, { opacity: mine ? away : 1 }]}>
                      <T style={styles.kind}>{KIND_LABEL[task.kind]}</T>
                      <T style={styles.what} numberOfLines={2}>
                        {task.title}
                      </T>
                    </Animated.View>
                  </Blob>
                </Pressable>
              </Pop>
            </Animated.View>
          );
        })}
      </View>

      <Animated.View style={[styles.hint, { opacity: away }]}>
        <Rise delay={500}>
          <View style={[styles.hintCard, { backgroundColor: theme.card }]}>
            <T color="textSecondary" style={styles.hintText}>
              {tasks.length === 0 ? 'Come back tomorrow.' : 'Tap the one you are about to recite. Review comes before new.'}
            </T>
          </View>
        </Rise>
      </Animated.View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center' },
  nav: { alignSelf: 'stretch', paddingHorizontal: Spacing.four, height: 48, justifyContent: 'center' },
  close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  title: {
    fontFamily: Serif,
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '500',
    textAlign: 'center',
    paddingHorizontal: Spacing.six,
    marginTop: Spacing.three,
  },
  field: { marginTop: Spacing.five },
  spot: { position: 'absolute' },
  label: { alignItems: 'center', paddingHorizontal: 14 },
  kind: { fontFamily: Serif, fontSize: 19, lineHeight: 23, fontWeight: '600', color: '#0A1A14', textAlign: 'center' },
  what: { fontSize: 12, lineHeight: 16, color: '#0A1A14', opacity: 0.75, textAlign: 'center', marginTop: 2 },
  hint: { position: 'absolute', left: Spacing.four, right: Spacing.four, bottom: 44 },
  hintCard: { borderRadius: 28, paddingVertical: Spacing.four, paddingHorizontal: Spacing.five },
  hintText: { textAlign: 'center' },
});
