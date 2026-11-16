import { useEffect, useMemo, useState } from 'react';
import { Animated, Easing, StyleSheet, useAnimatedValue, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Pop, Rise } from '@/components/motion';
import { Flame, WeekStrip } from '@/components/streak-art';
import { Button as OldButton, T } from '@/components/ui';
import { Serif, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useStore } from '@/state/store';
import { Button } from '@/ui/core';
import { Choice } from '@/ui/sheet';
import { color, margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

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
        <OldButton label="Continue" onPress={onDone} />
      </Rise>
    </SafeAreaView>
  );
}

const GOALS: { days: number; word: string }[] = [
  { days: 7, word: 'A good start' },
  { days: 14, word: 'Two steady weeks' },
  { days: 30, word: 'A whole month' },
  { days: 50, word: 'Steadfast' },
];

/** Asked once, after the first streak: how long a run will they commit to? A question screen with one answer chosen. */
export function StreakGoal({ onDone }: { onDone: (days: number) => void }) {
  const [days, setDays] = useState<number | null>(null);
  return (
    <SafeAreaView style={goal.screen}>
      <View style={goal.nav} />
      <Rise style={goal.head}>
        <Txt variant="display" accessibilityRole="header">
          How long a streak will you commit to?
        </Txt>
        <Txt variant="body" tone="muted">
          A goal you choose yourself is easier to keep. Rest days never break it.
        </Txt>
      </Rise>
      <View style={goal.answers} accessibilityRole="radiogroup">
        {GOALS.map((option, index) => (
          <Rise key={option.days} delay={120 + index * 60}>
            <Choice label={`${option.days} days · ${option.word}`} selected={days === option.days} onPress={() => setDays(option.days)} />
          </Rise>
        ))}
      </View>
      <View style={goal.footer}>
        <Button label="Commit to this goal" disabled={days === null} onPress={() => days !== null && onDone(days)} />
      </View>
    </SafeAreaView>
  );
}

const goal = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  nav: { height: 52 },
  head: { paddingHorizontal: margin.screen, gap: space.m },
  answers: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: margin.screen, gap: space.s, paddingBottom: space.xl },
  footer: { paddingHorizontal: margin.screen, paddingBottom: space.s },
});

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.five, gap: Spacing.two },
  count: { fontFamily: Serif, fontSize: 104, lineHeight: 110, fontWeight: '600', letterSpacing: -3, textAlign: 'center' },
  unit: { fontFamily: Serif, fontSize: 30, lineHeight: 36, fontWeight: '500', fontStyle: 'italic', textAlign: 'center' },
  week: { alignSelf: 'stretch', marginTop: Spacing.five },
  message: { textAlign: 'center', marginTop: Spacing.four, paddingHorizontal: Spacing.four },
  footer: { padding: Spacing.four },
});
