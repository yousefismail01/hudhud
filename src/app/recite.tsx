import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, useAnimatedValue, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { KIND_HUE } from '@/app/begin';
import { GlowShape, type Tone } from '@/components/glow-shape';
import { HUES, Pop, PressScale, Rise } from '@/components/motion';
import { StreakCelebration, StreakGoal } from '@/components/streak-celebration';
import { Button, Card, T } from '@/components/ui';
import { Serif, Spacing } from '@/constants/theme';
import { pageOfAyah, surahs } from '@/data/quran';
import { Emblem, symbolOf } from '@/emblems/emblem';
import { useTheme } from '@/hooks/use-theme';
import { describeRange, noorFor } from '@/lib/plan';
import type { Confidence } from '@/lib/strength';
import { type TaskResult, useStore } from '@/state/store';

const RATINGS: { value: Confidence; label: string }[] = [
  { value: 'solid', label: 'Solid' },
  { value: 'shaky', label: 'Shaky' },
  { value: 'weak', label: 'Forgot' },
];
const RATING_WORD: Record<Confidence, string> = { solid: 'solid', shaky: 'shaky', weak: 'forgotten' };
const RATING_TONE: Record<Confidence, Tone> = { solid: 'emerald', shaky: 'gold', weak: 'amber' };
const KIND_VERB = { new: 'I am memorizing', recent: 'I am reviewing', old: 'I am reviewing', rescue: 'I am rescuing' } as const;

export default function ReciteScreen() {
  const theme = useTheme();
  const { task: taskId } = useLocalSearchParams<{ task: string }>();
  const { plan, completeTask, settings, updateSettings } = useStore();
  const [choosingGoal, setChoosingGoal] = useState(false);
  const task = plan.find((t) => t.id === taskId);
  const [rated, setRated] = useState<{ rating: Confidence; result: TaskResult } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // A second tap can arrive before `busy` re-renders the buttons as disabled.
  const rateLock = useRef(false);
  // Where to go once the streak celebration is dismissed, while it is showing.
  const [celebrating, setCelebrating] = useState<{ next: string | null } | null>(null);
  const [openedAt] = useState(() => Date.now());
  const pop = useAnimatedValue(0);
  const bar = useAnimatedValue(0);

  useEffect(() => {
    if (!rated) return;
    const { levelBefore, levelAfter } = rated.result;
    const leveledUp = levelAfter.level > levelBefore.level;
    bar.setValue(leveledUp ? 0 : levelBefore.into / levelBefore.needed);
    Animated.spring(pop, { toValue: 1, friction: 5, tension: 80, useNativeDriver: true }).start();
    Animated.timing(bar, {
      toValue: levelAfter.into / levelAfter.needed,
      duration: 1100,
      delay: 350,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [rated, pop, bar]);

  if (!task) {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
        <View style={styles.center}>
          <T type="title" style={styles.centered}>
            This task is no longer in the plan
          </T>
          <Button label="Back to Today" onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    );
  }

  const rate = async (choice: Confidence) => {
    if (rateLock.current) return;
    rateLock.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const result = await completeTask(task.id, choice, openedAt);
      if (result) setRated({ rating: choice, result });
      else router.back();
    } catch {
      setFailed(true);
    } finally {
      rateLock.current = false;
      setBusy(false);
    }
  };
  const toneColor = (tone: Tone) => HUES[tone].mid;

  if (rated) {
    const { result, rating } = rated;
    const tone = RATING_TONE[rating];
    const next = plan.find((t) => !t.done && t.id !== task.id && t.kind !== 'rescue');
    const leave = (nextId: string | null) =>
      nextId ? router.replace({ pathname: '/recite', params: { task: nextId } }) : router.back();
    // The day's first recitation grows the streak, which gets its own moment first.
    const proceed = (nextId: string | null) => (result.streakGrew ? setCelebrating({ next: nextId }) : leave(nextId));
    if (celebrating && choosingGoal) {
      return (
        <StreakGoal
          onDone={async (days) => {
            await updateSettings({ ...settings, streakGoal: days });
            leave(celebrating.next);
          }}
        />
      );
    }
    if (celebrating) {
      // The first time a streak is lit, they are asked how long a run they will commit to.
      const onDone = () => (settings.streakGoal ? leave(celebrating.next) : setChoosingGoal(true));
      return <StreakCelebration streak={result.streak} onDone={onDone} />;
    }
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
        <ScrollView contentContainerStyle={styles.reward} showsVerticalScrollIndicator={false}>
          <Animated.View style={{ opacity: pop, transform: [{ scale: pop }] }}>
            <GlowShape tone={tone} size={190} />
          </Animated.View>
          <Rise delay={150}>
            <T style={[styles.feeling, styles.italic]}>I recited</T>
            <T style={[styles.feeling, { color: toneColor(tone) }]}>
              {task.title}, {RATING_WORD[rating]}
            </T>
          </Rise>
          <Rise delay={300} style={styles.pills}>
            <View style={[styles.pill, { borderColor: theme.line }]}>
              <SymbolView name="sparkle" size={13} tintColor={theme.gold} />
              <T type="caption" bold color="text">
                +{result.earned} noor
              </T>
            </View>
            <View style={[styles.pill, { borderColor: theme.line }]}>
              <SymbolView name="flame.fill" size={13} tintColor={theme.flame} />
              <T type="caption" bold color="text">
                {result.streak === 1 ? '1 day streak' : `${result.streak} day streak`}
              </T>
            </View>
          </Rise>
          <Rise delay={450} style={styles.wide}>
          <Card style={styles.wide}>
            <View style={styles.between}>
              <T bold>Level {result.levelAfter.level}</T>
              <T type="caption">
                {result.levelAfter.into} of {result.levelAfter.needed}
              </T>
            </View>
            <View style={[styles.track, { backgroundColor: theme.fill }]}>
              <Animated.View
                style={[
                  styles.fill,
                  {
                    backgroundColor: theme.flame,
                    width: bar.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
                  },
                ]}
              />
            </View>
          </Card>
          </Rise>
          {result.newEmblems.slice(0, 2).map((surah) => (
            <Pressable
              key={surah}
              accessibilityRole="button"
              accessibilityLabel={`New emblem, ${surahs[surah - 1].en}. Open collection`}
              onPress={() => router.replace({ pathname: '/collection', params: { surah: String(surah) } })}
              style={styles.wide}>
              <Card style={styles.emblemRow}>
                <Emblem surah={surah} size={56} tier="seed" />
                <View style={styles.flex}>
                  <T type="caption" bold color="gold">
                    New emblem
                  </T>
                  <T type="headline">{surahs[surah - 1].en}</T>
                  <T type="caption">{symbolOf(surah)}</T>
                </View>
                <SymbolView name="chevron.right" size={13} tintColor={theme.textSecondary} />
              </Card>
            </Pressable>
          ))}
        </ScrollView>
        <View style={styles.footer}>
          {next && (
            <Button
              label={`Next: ${next.title}`}
              onPress={() => proceed(next.id)}
            />
          )}
          <Button label="Done" variant={next ? 'tinted' : 'filled'} onPress={() => proceed(null)} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
      <View style={styles.nav}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={() => router.back()}
          style={[styles.close, { backgroundColor: theme.card }]}>
          <SymbolView name="xmark" size={15} tintColor={theme.text} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Pop>
          <GlowShape tone={KIND_HUE[task.kind]} size={170} />
        </Pop>
        <Rise delay={150}>
          <T style={[styles.feeling, styles.italic]}>{KIND_VERB[task.kind]}</T>
          <T style={[styles.feeling, { color: toneColor(KIND_HUE[task.kind]) }]}>{task.title}</T>
          <T type="caption" style={[styles.centered, styles.subtitle]}>
            {task.subtitle}
          </T>
        </Rise>
        <Rise delay={300}>
        <Card style={styles.list}>
          {task.ranges.map((range, index) => (
            <View
              key={range.start}
              style={[styles.rangeRow, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.line }]}>
              <T style={styles.flex}>{describeRange(range)}</T>
              <T type="caption">Page {pageOfAyah(range.start)}</T>
            </View>
          ))}
        </Card>
        </Rise>
        <T type="caption" style={styles.centered}>
          Recite from memory with your mushaf closed, then check yourself.
        </T>
      </ScrollView>
      <Rise delay={450} style={styles.footer}>
        <T bold style={styles.centered}>
          How did it go?
        </T>
        <View style={styles.ratings}>
          {RATINGS.map(({ value, label }) => (
            <View key={value} style={styles.flex}>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel={`${label}, earns ${noorFor(task, value)} noor`}
                disabled={busy}
                onPress={() => rate(value)}
                style={[
                  styles.rating,
                  value === 'solid'
                    ? { backgroundColor: theme.pill }
                    : { borderWidth: 1, borderColor: theme.line, backgroundColor: theme.card },
                  { opacity: busy ? 0.6 : 1 },
                ]}>
                <T bold style={{ color: value === 'solid' ? theme.onPill : theme.text }}>
                  {label}
                </T>
              </PressScale>
            </View>
          ))}
        </View>
        {failed && (
          <T type="caption" color="warn" accessibilityRole="alert" style={styles.centered}>
            That did not save. Try again.
          </T>
        )}
      </Rise>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  nav: { flexDirection: 'row', paddingHorizontal: Spacing.four, height: 48, alignItems: 'center' },
  close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  body: { padding: Spacing.four, gap: Spacing.five },
  reward: { padding: Spacing.five, gap: Spacing.five, alignItems: 'center' },
  feeling: { fontFamily: Serif, fontSize: 28, lineHeight: 34, fontWeight: '500', textAlign: 'center', letterSpacing: -0.3 },
  italic: { fontStyle: 'italic' },
  subtitle: { marginTop: Spacing.two },
  list: { paddingVertical: 0 },
  rangeRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 50 },
  flex: { flex: 1 },
  footer: { padding: Spacing.four, gap: Spacing.three },
  ratings: { flexDirection: 'row', gap: Spacing.two },
  rating: { height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.five, gap: Spacing.four },
  centered: { textAlign: 'center' },
  pills: { flexDirection: 'row', gap: Spacing.two },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  wide: { alignSelf: 'stretch', gap: Spacing.two },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  emblemRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
});
