import { useEffect, useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Pop, Rise } from '@/components/motion';
import { shareLine, shareMessage } from '@/lib/share-card';
import { dayKey, shiftDay } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Art, Bolt, FinishArt, Glow, Sparkle } from '@/ui/art';
import { Bird, useBirdEvent } from '@/ui/bird';
import { Confetti } from '@/ui/confetti';
import { Button, feel, Wash } from '@/ui/core';
import { ShareCorner } from '@/ui/share-card';
import { WeekStrip } from '@/ui/stats';
import { color, hue, margin, space, useLines } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';
import { WEEKDAY_NAMES } from '@/lib/shown';

function title(streak: number): string {
  if (streak <= 1) return 'You started a streak';
  if (streak < 7) return 'Your streak is growing';
  if (streak < 30) return 'A habit is taking hold';
  return 'Steadfast';
}

const INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/**
 * The day's first recitation: a big gold bolt with Hudhud, wings raised, in a
 * warm wash; the count; and this week as a row of bolt circles.
 */
export function StreakMoment({ streak, onDone }: { streak: number; onDone: () => void }) {
  const { log, now, settings, frozenDays, pausedDays } = useStore();
  useBirdEvent('streakUp');
  const lines = useLines();
  const week = useMemo(() => {
    const recited = new Set(log.map((row) => row.day));
    const today = new Date(now).getDay();
    const key = dayKey(now);
    return Array.from({ length: 7 }, (_, i) => ({
      initial: INITIALS[i],
      name: WEEKDAY_NAMES[i],
      today: i === today,
      ahead: i > today,
      // A lighter day (lib/pause) with nothing recited is a day off, not a spent freeze.
      rest: settings.days[i] === false || pausedDays.has(shiftDay(key, i - today)),
      lit: recited.has(shiftDay(key, i - today)) || i === today,
      frozen: frozenDays.has(shiftDay(key, i - today)) && !pausedDays.has(shiftDay(key, i - today)),
      lighter: pausedDays.has(shiftDay(key, i - today)),
    }));
  }, [log, now, settings.days, frozenDays, pausedDays]);

  useEffect(() => {
    feel.streak();
  }, []);

  return (
    <SafeAreaView style={styles.screen}>
      <Confetti />
      <Wash from={hue.gold.chosen} to={color.canvas} style={styles.wash} />
      {/* Scrolls at large text; the button stays at the foot. */}
      <ScrollView style={styles.flex} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.art}>
          {/* The art pops in; Hudhud stands outside the scaled view, so the stage can measure where he lands. */}
          <View style={styles.boltWrap}>
            <Pop style={styles.fill}>
              <View style={styles.glow}>
                <Glow size={320} color={color.glow} strength={0.85} />
              </View>
              <View style={styles.centre}>
                <Bolt size={240} />
              </View>
              <View style={styles.spark1}>
                <Sparkle size={22} color={color.white} />
              </View>
              <View style={styles.spark2}>
                <Sparkle size={14} color={hue.gold.base} />
              </View>
            </Pop>
            <View style={styles.bird}>
              <Bird mood={streak >= 7 ? 'proud' : 'celebrate'} size={150} arrive from="right" />
            </View>
          </View>
        </View>
        <Rise delay={200} style={styles.words}>
          <Txt variant="numeral" center accessibilityLabel={`${streak} day streak`}>
            {streak}
          </Txt>
          <Txt variant="title" center accessibilityRole="header">
            {title(streak)}
          </Txt>
        </Rise>
        <Rise delay={320} style={styles.weekWrap}>
          <WeekStrip
            days={week}
            style={styles.week}
            dayStyle={styles.day}
            slotOf={(day) => ({ accessibilityLabel: `${day.name}${day.lit && !day.ahead ? ', kept' : day.frozen ? ', covered by a freeze' : day.lighter ? ', lighter day' : ''}` })}
            renderDay={(day) => (
              <>
                <View style={[styles.dot, { borderColor: lines.dotRing }, day.lit && !day.ahead ? styles.dotLit : (day.ahead || day.rest) && { borderColor: lines.dotAhead }]}>
                  {day.lit && !day.ahead ? <Bolt size={26} /> : day.frozen ? <Art name="streakFreeze" size={26} /> : null}
                </View>
                <Txt variant="label" style={[styles.initial, (day.ahead || !day.lit) && { color: color.muted }]}>
                  {day.initial}
                </Txt>
              </>
            )}
          />
        </Rise>
      </ScrollView>
      <View style={styles.footer}>
        <Button label="Continue" onPress={onDone} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  wash: { bottom: '45%' },
  flex: { flex: 1 },
  scroll: { flexGrow: 1 },
  art: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
  boltWrap: { width: 280, height: 280, alignItems: 'center', justifyContent: 'center' },
  glow: { position: 'absolute', left: -20, top: -20 },
  bird: { position: 'absolute', right: -44, top: -40 },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  centre: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  spark1: { position: 'absolute', left: 36, top: 44 },
  spark2: { position: 'absolute', left: 64, bottom: 30 },
  words: { gap: space.xs, paddingHorizontal: margin.screen },
  weekWrap: { marginTop: space.xl, marginBottom: space.xxl },
  week: { flex: 0, flexDirection: 'row', justifyContent: 'center', gap: space.s },
  day: { alignItems: 'center', gap: 6 },
  dot: { width: 40, height: 40, borderRadius: 20, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
  dotLit: { borderWidth: 0, backgroundColor: hue.gold.wash },
  initial: { fontSize: 13, fontFamily: face.bold },
  footer: { paddingHorizontal: margin.screen, paddingBottom: space.s },
});

/**
 * A dated goal met (lib/goals), right after the recitation that completed it:
 * the podium with Hudhud on it in a gold light, the goal's name, once.
 */
export function GoalMoment({ titles, onDone }: { titles: string[]; onDone: () => void }) {
  useEffect(() => {
    feel.level();
  }, []);
  const more = titles.length - 1;
  return (
    <SafeAreaView style={styles.screen}>
      <Confetti />
      <Wash from={hue.gold.wash} to={color.canvas} style={styles.wash} />
      {/* Scrolls at large text; the button stays at the foot. */}
      <ScrollView style={styles.flex} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.art}>
          <Pop>
            <FinishArt size={280} />
          </Pop>
        </View>
        <Rise delay={200} style={styles.words}>
          <Txt variant="title" center accessibilityRole="header">
            Goal met
          </Txt>
          <Txt variant="body" tone="muted" center>
            {titles[0]}
            {more > 0 ? ` and ${more} more` : ''}, memorized.
          </Txt>
        </Rise>
      </ScrollView>
      <View style={[styles.footer, { marginTop: space.xxl }]}>
        <Button label="Continue" onPress={onDone} />
      </View>
    </SafeAreaView>
  );
}

/**
 * After the streak moment, when this recitation earned a streak freeze: the
 * shield large in a soft teal light, Hudhud proud beside it, and what it does.
 */
export function FreezeMoment({ held, max, onDone }: { held: number; max: number; onDone: () => void }) {
  useBirdEvent('freezeEarned');
  useEffect(() => {
    feel.freeze();
  }, []);
  return (
    <SafeAreaView style={styles.screen}>
      <Confetti />
      <Wash from={hue.emerald.wash} to={color.canvas} style={styles.wash} />
      {/* Scrolls at large text; the button stays at the foot. */}
      <ScrollView style={styles.flex} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.art}>
          <View style={styles.boltWrap}>
            <Pop style={styles.fill}>
              <View style={styles.glow}>
                <Glow size={320} color={color.glow} strength={0.85} />
              </View>
              <View style={styles.centre}>
                <Art name="streakFreeze" size={220} />
              </View>
            </Pop>
            <View style={styles.bird}>
              <Bird mood="proud" size={150} arrive from="right" />
            </View>
          </View>
        </View>
        <Rise delay={200} style={styles.words}>
          <Txt variant="title" center accessibilityRole="header">
            Streak freeze earned
          </Txt>
          <Txt variant="body" tone="muted" center>
            Covers a day with no recitation. {held} of {max} held.
          </Txt>
        </Rise>
      </ScrollView>
      <View style={[styles.footer, { marginTop: space.xxl }]}>
        <Button label="Continue" onPress={onDone} />
      </View>
    </SafeAreaView>
  );
}


/**
 * A new level, between the completion screen and the streak moment: the
 * supplied level badge large in a gold light, Hudhud cheering beside it.
 */
export function LevelUpMoment({ level, needed, onDone }: { level: number; needed: number; onDone: () => void }) {
  useBirdEvent('solid');
  useEffect(() => {
    feel.level();
  }, []);
  return (
    <SafeAreaView style={styles.screen}>
      <Confetti />
      <Wash from={hue.gold.wash} to={color.canvas} style={styles.wash} />
      {/* In the screen's corner like every moment's, not in the scrolling content (there it sat an inset lower, over Hudhud). */}
      <ShareCorner art={(size) => <Art name="levelUpBadge" size={size} />} line={shareLine({ kind: 'level', level })} message={shareMessage({ kind: 'level', level })} />
      {/* Scrolls at large text; the button stays at the foot. */}
      <ScrollView style={styles.flex} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.art}>
          <View style={styles.boltWrap}>
            <Pop style={styles.fill}>
              <View style={styles.glow}>
                <Glow size={320} color={color.glow} strength={0.85} />
              </View>
              <View style={styles.centre}>
                <Art name="levelUpBadge" size={230} />
              </View>
            </Pop>
            <View style={styles.bird}>
              <Bird mood="celebrate" size={150} arrive from="right" />
            </View>
          </View>
        </View>
        <Rise delay={200} style={styles.words}>
          <Txt variant="numeral" center accessibilityLabel={`Level ${level}`}>
            {level}
          </Txt>
          <Txt variant="title" center accessibilityRole="header">
            Level up
          </Txt>
          <Txt variant="body" tone="muted" center>
            {needed} noor to the next
          </Txt>
        </Rise>
      </ScrollView>
      <View style={[styles.footer, { marginTop: space.xxl }]}>
        <Button label="Continue" onPress={onDone} />
      </View>
    </SafeAreaView>
  );
}
