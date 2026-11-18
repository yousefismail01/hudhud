import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Rise } from '@/components/motion';
import { Bird, BirdStage } from '@/ui/bird';
import { Button, feel, Lipped, Wash } from '@/ui/core';
import { color, hue, margin, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const GOALS: { days: number; word: string }[] = [
  { days: 7, word: 'A good start' },
  { days: 14, word: 'Two steady weeks' },
  { days: 30, word: 'A whole month' },
  { days: 50, word: 'Steadfast' },
];

/**
 * Asked once, after the first streak: how long a run will they commit to?
 * Hudhud above a centred question, the goals as pale rows that take a warm
 * wash when chosen, and a button that wakes once one is. "Not now" goes on
 * without one; Settings can set it later.
 */
export function StreakGoal({ onDone, onSkip }: { onDone: (days: number) => void; onSkip: () => void }) {
  return (
    <BirdStage>
      <Goal onDone={onDone} onSkip={onSkip} />
    </BirdStage>
  );
}

function Goal({ onDone, onSkip }: { onDone: (days: number) => void; onSkip: () => void }) {
  const [days, setDays] = useState<number | null>(null);
  return (
    <SafeAreaView style={styles.screen}>
      {/* Scrolls when a short phone (or large text) has no room for all of it, so nothing overlaps the question. */}
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Rise style={styles.head}>
          <Bird mood="guide" size={140} />
          <Txt variant="display" center accessibilityRole="header" style={styles.title}>
            Choose a streak goal
          </Txt>
          <Txt variant="body" tone="muted" center>
            Rest days never break it.
          </Txt>
        </Rise>
        <View style={styles.answers} accessibilityRole="radiogroup">
          {GOALS.map((option, index) => {
            const on = days === option.days;
            const dim = days !== null && !on;
            return (
              <Rise key={option.days} delay={120 + index * 60}>
                <Lipped
                  accessibilityRole="button"
                  accessibilityLabel={`${option.days}-day streak, ${option.word}`}
                  accessibilityState={{ selected: on }}
                  onPress={() => {
                    feel.select();
                    setDays(option.days);
                  }}
                  face={color.surface}
                  edge={on ? hue.gold.bright : color.tileLip}
                  depth={2}
                  round={radius.tile}
                  faceStyle={styles.row}>
                  <Wash from={on ? color.tileChosen : color.pillChosen} to={on ? hue.gold.chosen : color.well} angle="across" />
                  <Txt variant="label" style={[styles.bold, dim && styles.dim]}>
                    {option.days}-day streak
                  </Txt>
                  <Txt variant="label" style={[styles.bold, dim && styles.dim]}>
                    {option.word}
                  </Txt>
                </Lipped>
              </Rise>
            );
          })}
        </View>
      </ScrollView>
      <View style={styles.footer}>
        <Button label="Commit to this goal" disabled={days === null} onPress={() => days !== null && onDone(days)} />
        <Button kind="text" label="Not now" onPress={onSkip} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  head: { alignItems: 'center', paddingHorizontal: margin.screen + space.l, gap: space.m, marginTop: space.xxxl },
  title: { marginTop: space.s },
  body: { flexGrow: 1 },
  answers: { flex: 1, justifyContent: 'center', paddingHorizontal: margin.screen, paddingVertical: space.l, gap: space.m },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', height: 56, paddingHorizontal: space.l },
  bold: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 17 },
  dim: { color: color.muted },
  footer: { paddingHorizontal: margin.screen, paddingBottom: space.s, gap: space.xs },
});
