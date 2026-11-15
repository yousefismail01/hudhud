import { useEffect, useMemo, useState } from 'react';
import { Animated, Easing, StyleSheet, useAnimatedValue, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Pop, PressScale, Rise } from '@/components/motion';
import { Flame, WeekStrip } from '@/components/streak-art';
import { Button, T } from '@/components/ui';
import { Serif, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useStore } from '@/state/store';

function message(streak: number): string {
  if (streak === 1) return 'A streak is lit. Recite on your next day to make it grow.';
  if (streak < 7) return 'It is growing. Keep to your days and it will hold.';
  if (streak < 40) return 'This is becoming a habit. Guard it.';
  return 'Steadfast. Few keep going this long.';
}

/** The full-screen moment after the day's first recitation: the streak counts up by one. */
export function StreakCelebration({ streak, onDone }: { streak: number; onDone: () => void }) {
  const theme = useTheme();
  const { log, now, settings } = useStore();
  const recited = useMemo(() => new Set(log.map((row) => row.day)), [log]);
  // The number starts on yesterday's count and rolls over to today's.
  const [shown, setShown] = useState(Math.max(0, streak - 1));
  const roll = useAnimatedValue(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setShown(streak);
      roll.setValue(0);
      Animated.spring(roll, { toValue: 1, friction: 4, tension: 110, useNativeDriver: true }).start();
    }, 650);
    return () => clearTimeout(timer);
  }, [streak, roll]);
  const settle = useAnimatedValue(0);
  useEffect(() => {
    Animated.timing(settle, { toValue: 1, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [settle]);

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
      <View style={styles.body}>
        <Pop>
          <Flame size={210} />
        </Pop>
        <Animated.View
          style={{
            opacity: settle,
            transform: [{ scale: roll.interpolate({ inputRange: [0, 1], outputRange: [1.35, 1] }) }],
          }}>
          <T style={[styles.count, { color: theme.flame }]}>{shown}</T>
        </Animated.View>
        <Rise delay={250}>
          <T style={styles.unit}>day streak</T>
        </Rise>
        <Rise delay={400} style={styles.week}>
          <WeekStrip recited={recited} now={now} active={settings.days} celebrate />
        </Rise>
        <Rise delay={550}>
          <T color="textSecondary" style={styles.message}>
            {message(streak)}
          </T>
        </Rise>
      </View>
      <Rise delay={700} style={styles.footer}>
        <Button label="Continue" onPress={onDone} />
      </Rise>
    </SafeAreaView>
  );
}

const GOALS: { days: number; word: string }[] = [
  { days: 7, word: 'A good start' },
  { days: 14, word: 'Great' },
  { days: 30, word: 'Strong' },
  { days: 50, word: 'Steadfast' },
];

/** Asked once, after the first streak: how long a run will they commit to? */
export function StreakGoal({ onDone }: { onDone: (days: number) => void }) {
  const theme = useTheme();
  const [days, setDays] = useState(14);
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
      <View style={styles.goalBody}>
        <Rise>
          <T style={styles.goalTitle}>Commit to building a lasting habit</T>
        </Rise>
        <View style={styles.goals}>
          {GOALS.map((goal, index) => {
            const on = days === goal.days;
            return (
              <Rise key={goal.days} delay={150 + index * 80}>
                <PressScale
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${goal.days} day streak`}
                  onPress={() => setDays(goal.days)}
                  style={[styles.goal, { backgroundColor: theme.card, borderColor: on ? theme.flame : 'transparent' }]}>
                  <T bold>{goal.days} day streak</T>
                  <T type="caption" bold style={{ color: on ? theme.flame : theme.textSecondary }}>
                    {goal.word}
                  </T>
                </PressScale>
              </Rise>
            );
          })}
        </View>
        <Rise delay={550}>
          <T color="textSecondary" style={styles.message}>
            A goal you chose yourself is easier to keep than one you were given.
          </T>
        </Rise>
      </View>
      <Rise delay={650} style={styles.footer}>
        <Button label="Commit to this goal" onPress={() => onDone(days)} />
      </Rise>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.five, gap: Spacing.two },
  count: { fontFamily: Serif, fontSize: 104, lineHeight: 110, fontWeight: '600', letterSpacing: -3, textAlign: 'center' },
  unit: { fontFamily: Serif, fontSize: 30, lineHeight: 36, fontWeight: '500', fontStyle: 'italic', textAlign: 'center' },
  week: { alignSelf: 'stretch', marginTop: Spacing.five },
  message: { textAlign: 'center', marginTop: Spacing.four, paddingHorizontal: Spacing.four },
  footer: { padding: Spacing.four },
  goalBody: { flex: 1, justifyContent: 'center', paddingHorizontal: Spacing.five, gap: Spacing.five },
  goalTitle: { fontFamily: Serif, fontSize: 34, lineHeight: 40, fontWeight: '500', letterSpacing: -0.5, textAlign: 'center' },
  goals: { gap: Spacing.three },
  goal: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: Spacing.four, borderRadius: 20, borderWidth: 2 },
});
