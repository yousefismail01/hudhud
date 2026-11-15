import { useEffect } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Pop, Rise } from '@/components/motion';
import { surahs } from '@/data/quran';
import { Button, feel } from '@/ui/core';
import { Beads, ConfettiDiscs, Token } from '@/ui/shapes';
import { color, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const MILESTONES = [3, 7, 14, 30, 50, 100, 365];

function streakLine(streak: number): string {
  if (streak <= 1) return 'A streak begins. Come back tomorrow and it grows.';
  if (streak < 7) return 'It is growing. Keep to your days and it will hold.';
  if (streak < 30) return 'This is becoming a habit. Guard it.';
  return 'Steadfast. Few keep going this long.';
}

/** The day's first recitation: the count, one warm line, and the strand gaining a bead. */
export function StreakMoment({ streak, goal, onDone }: { streak: number; goal: number; onDone: () => void }) {
  const { width } = useWindowDimensions();
  const target = goal > streak ? goal : (MILESTONES.find((m) => m > streak) ?? streak);
  useEffect(() => {
    feel.success();
  }, []);
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.body}>
        <Rise>
          <Txt variant="micro" center>
            Day streak
          </Txt>
        </Rise>
        <Pop delay={150}>
          <Txt variant="numeral" tone="gold" center style={styles.count} accessibilityLabel={`${streak} day streak`}>
            {streak}
          </Txt>
        </Pop>
        <Rise delay={350}>
          <Txt variant="title" center style={styles.line}>
            {streakLine(streak)}
          </Txt>
        </Rise>
        <Rise delay={500} style={styles.strand}>
          <Beads kept={streak} goal={target} width={width - space.xl * 2} />
          <Txt variant="micro" center>
            {target > streak ? `${target - streak} to ${target} days` : `${target} days reached`}
          </Txt>
        </Rise>
      </View>
      <Rise delay={650} style={styles.footer}>
        <Button label="Continue" onPress={onDone} />
      </Rise>
    </SafeAreaView>
  );
}

/** A surah has just been completed: its token arrives and is the reciter's to keep. */
export function EmblemMoment({ surah, more, onDone }: { surah: number; more: number; onDone: () => void }) {
  const { width, height } = useWindowDimensions();
  const named = surahs[surah - 1];
  useEffect(() => {
    feel.success();
  }, []);
  return (
    <SafeAreaView style={styles.screen}>
      <ConfettiDiscs width={width} height={height} />
      <View style={styles.body}>
        <Pop delay={200}>
          <Token surah={surah} size={210} tier="seed" />
        </Pop>
        <Rise delay={450}>
          <Txt variant="micro" tone="emerald" center>
            Surah kept
          </Txt>
          <Txt variant="display" center style={styles.name}>
            {named.en}
          </Txt>
          <Txt variant="arabic" tone="muted" center style={styles.arabic}>
            {named.ar}
          </Txt>
        </Rise>
        <Rise delay={600}>
          <Txt variant="body" tone="muted" center style={styles.line}>
            Its token is yours. Keep the surah solid and it turns bronze in seven days.
            {more > 0 ? ` ${more} more ${more === 1 ? 'surah was' : 'surahs were'} completed too.` : ''}
          </Txt>
        </Rise>
      </View>
      <Rise delay={750} style={styles.footer}>
        <Button label="Continue" onPress={onDone} />
      </Rise>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl, gap: space.m },
  count: { fontSize: 128, lineHeight: 130 },
  line: { paddingHorizontal: space.l, maxWidth: 340 },
  strand: { alignSelf: 'stretch', alignItems: 'center', gap: space.m, marginTop: space.xl },
  name: { marginTop: space.s },
  arabic: { fontSize: 26, lineHeight: 40 },
  footer: { padding: space.l },
});
