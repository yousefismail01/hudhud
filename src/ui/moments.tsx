import { useEffect } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';

import { Rise } from '@/components/motion';
import { feel, IconButton } from '@/ui/core';
import { color, hue, type HueName, margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

function words(streak: number): { title: string; line: string } {
  if (streak <= 1) return { title: 'A streak begins', line: 'Come back on your next day and it grows.' };
  if (streak < 7) return { title: 'You stayed with it!', line: 'Your streak is gaining momentum. Keep to your days and it will hold.' };
  if (streak < 30) return { title: 'Great work!', line: 'You are steadily building a habit of reciting every day you planned to.' };
  return { title: 'Steadfast', line: 'Few keep going this long. What you carry is safer for it.' };
}

const TONES: HueName[] = ['gold', 'emerald', 'blue', 'coral'];

/** The day's first recitation: a large count, a warm line, and one linked ring for every day kept. */
export function StreakMoment({ streak, onDone }: { streak: number; onDone: () => void }) {
  const { width } = useWindowDimensions();
  const { title, line } = words(streak);
  const shown = Math.min(Math.max(streak, 1), 10);
  const perRow = shown <= 2 ? 1 : Math.min(shown, 5);
  const rows = Math.ceil(shown / perRow);
  const inner = width - margin.screen * 2;
  // Rings overlap their neighbours by a quarter, so a row of n spans n * 0.75 + 0.25 diameters.
  const diameter = Math.min(inner / (perRow * 0.75 + 0.25), 300);
  const stroke = Math.max(6, diameter * 0.045);
  const stepX = diameter * 0.75;
  const stepY = diameter * (perRow === 1 ? 0.92 : 0.75);
  const rowWidth = stepX * (perRow - 1) + diameter;
  const height = stepY * (rows - 1) + diameter;

  useEffect(() => {
    feel.success();
  }, []);

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.nav}>
        <IconButton symbol="xmark" label="Continue" onPress={onDone} />
      </View>
      <Rise style={styles.head}>
        <Txt variant="title" style={styles.title} accessibilityRole="header">
          {title}
        </Txt>
        <Txt variant="numeral" accessibilityLabel={`${streak} day streak`}>
          {streak}
        </Txt>
      </Rise>
      <Rise delay={150}>
        <Txt variant="body" style={styles.line}>
          {line}
        </Txt>
      </Rise>
      <Rise delay={300} style={styles.rings}>
        <Svg width={rowWidth} height={height} accessible={false}>
          <Defs>
            {TONES.map((tone, i) => (
              <LinearGradient key={tone} id={`link-${i}`} x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor={hue[tone].base} />
                <Stop offset="1" stopColor={hue[TONES[(i + 1) % TONES.length]].base} />
              </LinearGradient>
            ))}
          </Defs>
          {Array.from({ length: shown }, (_, i) => (
            <Circle
              key={i}
              cx={diameter / 2 + (i % perRow) * stepX}
              cy={diameter / 2 + Math.floor(i / perRow) * stepY}
              r={diameter / 2 - stroke / 2}
              fill="none"
              stroke={`url(#link-${i % TONES.length})`}
              strokeWidth={stroke}
            />
          ))}
        </Svg>
      </Rise>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  nav: { height: 52, paddingHorizontal: margin.screen, justifyContent: 'center', alignItems: 'flex-start' },
  head: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginHorizontal: margin.screen,
    paddingBottom: space.s,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.muted,
  },
  title: { flex: 1, marginBottom: 14 },
  line: { marginHorizontal: margin.screen, marginTop: space.m, maxWidth: 300 },
  rings: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
