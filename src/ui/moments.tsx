import { useEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Pop, Rise } from '@/components/motion';
import { dayKey, shiftDay } from '@/lib/strength';
import { useStore } from '@/state/store';
import { SymbolView } from 'expo-symbols';

import { Bolt, Glow, Sparkle } from '@/ui/art';
import { Bird } from '@/ui/bird';
import { Button, feel, Wash } from '@/ui/core';
import { color, hue, margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

function title(streak: number): string {
  if (streak <= 1) return 'You started a streak!';
  if (streak < 7) return 'Your streak is growing!';
  if (streak < 30) return 'A habit is taking hold!';
  return 'Steadfast!';
}

const INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/**
 * The day's first recitation: a big gold bolt with Hudhud, wings raised, in a
 * warm wash; the count; and this week as a row of bolt circles.
 */
export function StreakMoment({ streak, onDone }: { streak: number; onDone: () => void }) {
  const { log, now, settings } = useStore();
  const week = useMemo(() => {
    const recited = new Set(log.map((row) => row.day));
    const today = new Date(now).getDay();
    const key = dayKey(now);
    return Array.from({ length: 7 }, (_, i) => ({
      initial: INITIALS[i],
      today: i === today,
      ahead: i > today,
      rest: settings.days[i] === false,
      lit: recited.has(shiftDay(key, i - today)) || i === today,
    }));
  }, [log, now, settings.days]);

  useEffect(() => {
    feel.success();
  }, []);

  return (
    <SafeAreaView style={styles.screen}>
      <Wash from={hue.gold.bright} to={color.canvas} style={styles.wash} />
      <View style={styles.art}>
        <Pop>
          <View style={styles.boltWrap}>
            <View style={styles.glow}>
              <Glow size={320} color="#FFFFFF" strength={0.85} />
            </View>
            <Bolt size={230} />
            <View style={styles.bird}>
              <Bird mood={streak >= 7 ? 'proud' : 'celebrate'} size={136} arrive from="right" />
            </View>
            <View style={styles.spark1}>
              <Sparkle size={22} color="#FFFFFF" />
            </View>
            <View style={styles.spark2}>
              <Sparkle size={14} color={hue.gold.base} />
            </View>
          </View>
        </Pop>
      </View>
      <Rise delay={200} style={styles.words}>
        <Txt variant="numeral" center accessibilityLabel={`${streak} day streak`}>
          {streak}
        </Txt>
        <Txt variant="title" center accessibilityRole="header">
          {title(streak)}
        </Txt>
      </Rise>
      <Rise delay={320} style={styles.week}>
        {week.map((day, i) => (
          <View key={i} style={styles.day} accessible accessibilityLabel={`${day.initial}${day.lit && !day.ahead ? ', kept' : ''}`}>
            <View style={[styles.dot, day.lit && !day.ahead ? styles.dotLit : (day.ahead || day.rest) && styles.dotAhead]}>
              {day.lit && !day.ahead ? <SymbolView name="bolt.fill" size={17} tintColor={hue.gold.ink} /> : null}
            </View>
            <Txt variant="label" style={[styles.initial, (day.ahead || !day.lit) && { color: color.faint }]}>
              {day.initial}
            </Txt>
          </View>
        ))}
      </Rise>
      <View style={styles.footer}>
        <Button label="Continue" onPress={onDone} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  wash: { bottom: '45%' },
  art: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  boltWrap: { width: 280, height: 280, alignItems: 'center', justifyContent: 'center' },
  glow: { position: 'absolute', left: -20, top: -20 },
  bird: { position: 'absolute', right: -34, top: -26 },
  spark1: { position: 'absolute', left: 36, top: 44 },
  spark2: { position: 'absolute', left: 64, bottom: 30 },
  words: { gap: space.xs, paddingHorizontal: margin.screen },
  week: { flexDirection: 'row', justifyContent: 'center', gap: space.s, marginTop: space.xl, marginBottom: space.xxl },
  day: { alignItems: 'center', gap: 6 },
  dot: { width: 40, height: 40, borderRadius: 20, borderWidth: 2.5, borderColor: '#E4E2E7', alignItems: 'center', justifyContent: 'center' },
  dotLit: { borderWidth: 0, backgroundColor: hue.gold.base },
  dotAhead: { borderColor: '#F0EFF2' },
  initial: { fontSize: 13, fontFamily: 'HankenGrotesk_700Bold' },
  footer: { paddingHorizontal: margin.screen, paddingBottom: space.s },
});
