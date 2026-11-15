import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, ScrollView, StyleSheet, useAnimatedValue, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Pop, PressScale, Rise } from '@/components/motion';
import { StreakGoal } from '@/components/streak-celebration';
import { pageOfAyah, surahOfAyah } from '@/data/quran';
import { describeRange, noorFor, type Task } from '@/lib/plan';
import type { Confidence } from '@/lib/strength';
import { type TaskResult, useStore } from '@/state/store';
import { Button, feel, IconButton, StatChip } from '@/ui/core';
import { EmblemMoment, StreakMoment } from '@/ui/moments';
import { Arch, Disc } from '@/ui/shapes';
import { color, hue, kindHue, margin, ratingHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const RATINGS: { value: Confidence; label: string }[] = [
  { value: 'solid', label: 'Solid' },
  { value: 'shaky', label: 'Shaky' },
  { value: 'weak', label: 'Forgot' },
];
const RATING_WORD: Record<Confidence, string> = { solid: 'solid', shaky: 'shaky', weak: 'forgotten' };
const KIND_VERB = { new: 'I am memorizing', recent: 'I am reviewing', old: 'I am reviewing', rescue: 'I am rescuing' } as const;

type Stage = 'prepare' | 'reciting' | 'assess';
/** What follows the result, one screen at a time. */
type After = { step: 'emblem' | 'streak' | 'goal'; next: string | null };

function clock(seconds: number): string {
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

/** The Arabic name of the surah a task sits in, when it sits in just one. */
function arabicOf(task: Task): string | null {
  const first = surahOfAyah(task.ranges[0].start);
  const last = surahOfAyah(task.ranges[task.ranges.length - 1].end);
  return first.n === last.n ? first.ar : null;
}

export default function ReciteScreen() {
  const { task: taskId } = useLocalSearchParams<{ task: string }>();
  const { plan, completeTask, settings, updateSettings } = useStore();
  const task = plan.find((t) => t.id === taskId);
  const [stage, setStage] = useState<Stage>('prepare');
  const [startedAt, setStartedAt] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [rated, setRated] = useState<{ rating: Confidence; result: TaskResult } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [after, setAfter] = useState<After | null>(null);
  // A second tap can arrive before `busy` re-renders the choices as disabled.
  const rateLock = useRef(false);
  const bar = useAnimatedValue(0);

  // The clock runs only while reciting, from the moment the reciter says they have begun.
  useEffect(() => {
    if (stage !== 'reciting') return;
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [stage, startedAt]);

  useEffect(() => {
    if (!rated) return;
    const { levelBefore, levelAfter } = rated.result;
    bar.setValue(levelAfter.level > levelBefore.level ? 0 : levelBefore.into / levelBefore.needed);
    Animated.timing(bar, {
      toValue: levelAfter.into / levelAfter.needed,
      duration: 1100,
      delay: 450,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [rated, bar]);

  if (!task) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.centre}>
          <Txt variant="title" center>
            This task is no longer in the plan
          </Txt>
          <Button label="Back to Today" onPress={() => router.back()} style={styles.wide} />
        </View>
      </SafeAreaView>
    );
  }

  const tone = kindHue[task.kind];

  const rate = async (choice: Confidence) => {
    if (rateLock.current) return;
    rateLock.current = true;
    feel.commit();
    setBusy(true);
    setFailed(false);
    try {
      const result = await completeTask(task.id, choice, startedAt);
      if (result) {
        feel.success();
        setRated({ rating: choice, result });
      } else router.back();
    } catch {
      feel.error();
      setFailed(true);
    } finally {
      rateLock.current = false;
      setBusy(false);
    }
  };

  if (rated) {
    const { result, rating } = rated;
    const next = plan.find((t) => !t.done && t.id !== task.id && t.kind !== 'rescue');
    const leave = (nextId: string | null) =>
      nextId ? router.replace({ pathname: '/recite', params: { task: nextId } }) : router.back();
    // After the result: a new token first, then the streak, then the streak goal if none is set.
    const advance = (from: 'result' | After['step'], nextId: string | null) => {
      if (from === 'result' && result.newEmblems.length > 0) return setAfter({ step: 'emblem', next: nextId });
      if ((from === 'result' || from === 'emblem') && result.streakGrew) return setAfter({ step: 'streak', next: nextId });
      if (from === 'streak' && !settings.streakGoal) return setAfter({ step: 'goal', next: nextId });
      leave(nextId);
    };

    if (after?.step === 'emblem') {
      return <EmblemMoment surah={result.newEmblems[0]} more={result.newEmblems.length - 1} onDone={() => advance('emblem', after.next)} />;
    }
    if (after?.step === 'streak') {
      return <StreakMoment streak={result.streak} goal={settings.streakGoal} onDone={() => advance('streak', after.next)} />;
    }
    if (after?.step === 'goal') {
      return (
        <StreakGoal
          onDone={async (days) => {
            await updateSettings({ ...settings, streakGoal: days });
            leave(after.next);
          }}
        />
      );
    }

    const outcome = ratingHue[rating];
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.centre}>
          <Pop>
            <Arch tone={outcome} size={150} />
          </Pop>
          <Rise delay={200}>
            <Txt variant="voice" center>
              I recited
            </Txt>
            <Txt variant="display" tone={outcome} center>
              {task.title}
            </Txt>
            <Txt variant="micro" center style={styles.gapAbove}>
              {RATING_WORD[rating]}
            </Txt>
          </Rise>
          <Rise delay={350} style={styles.chips}>
            <StatChip value={`+${result.earned}`} label="noor earned" tone="gold" />
            <StatChip value={String(result.streak)} label="day streak" />
          </Rise>
          <Rise delay={450} style={styles.level}>
            <View style={styles.levelRow}>
              <Txt variant="micro">Level {result.levelAfter.level}</Txt>
              <Txt variant="micro">
                {result.levelAfter.into} of {result.levelAfter.needed}
              </Txt>
            </View>
            <View style={styles.track}>
              <Animated.View style={[styles.fill, { width: bar.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]} />
            </View>
          </Rise>
        </View>
        <Rise delay={550} style={styles.footer}>
          {next ? (
            <>
              <Button label={`Next: ${next.title}`} onPress={() => advance('result', next.id)} />
              <Button kind="text" label="Done for now" onPress={() => advance('result', null)} />
            </>
          ) : (
            <Button label="Done" onPress={() => advance('result', null)} />
          )}
        </Rise>
      </SafeAreaView>
    );
  }

  const arabic = arabicOf(task);

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.nav}>
        <IconButton symbol="xmark" label="Close" onPress={() => router.back()} />
        {stage === 'reciting' ? (
          <Txt variant="micro" accessibilityLabel={`${Math.floor(elapsed / 60)} minutes ${elapsed % 60} seconds`} style={styles.clock}>
            {clock(elapsed)}
          </Txt>
        ) : null}
        {/* Keeps the clock centred against the close button. */}
        <View style={styles.navSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Pop>
          <Arch tone={tone} size={stage === 'assess' ? 120 : 190} breathe={stage === 'reciting'} />
        </Pop>
        <Rise delay={150}>
          <Txt variant="voice" center>
            {stage === 'assess' ? 'I recited' : KIND_VERB[task.kind]}
          </Txt>
          <Txt variant="display" tone={tone} center>
            {task.title}
          </Txt>
          {arabic ? (
            <Txt variant="arabic" tone="muted" center style={styles.arabic}>
              {arabic}
            </Txt>
          ) : null}
          <Txt variant="micro" center style={styles.gapAbove}>
            {task.subtitle}
          </Txt>
        </Rise>

        {stage === 'prepare' && (
          <Rise delay={280} style={styles.ranges}>
            {task.ranges.map((range, index) => (
              <View key={`${range.start}-${range.end}`} style={[styles.range, index > 0 && styles.rule]}>
                <Txt variant="label">{describeRange(range)}</Txt>
                <Txt variant="micro">Page {pageOfAyah(range.start)}</Txt>
              </View>
            ))}
          </Rise>
        )}

        {stage === 'reciting' && (
          <Rise delay={120}>
            <Txt variant="body" tone="muted" center style={styles.note}>
              Mushaf closed. Take your time.
            </Txt>
          </Rise>
        )}
      </ScrollView>

      {stage === 'prepare' && (
        <Rise delay={380} style={styles.footer}>
          <Txt variant="caption" center>
            Look over it if you need to, then close your mushaf.
          </Txt>
          <Button
            label="Start reciting"
            onPress={() => {
              setStartedAt(Date.now());
              setElapsed(0);
              setStage('reciting');
            }}
          />
        </Rise>
      )}

      {stage === 'reciting' && (
        <View style={styles.footer}>
          <Button label="I have finished" onPress={() => setStage('assess')} />
          <Button kind="text" label="See the ranges again" onPress={() => setStage('prepare')} />
        </View>
      )}

      {stage === 'assess' && (
        <Rise style={styles.footer}>
          <Txt variant="title" center>
            How did it go?
          </Txt>
          <Txt variant="caption" center>
            Check yourself against your mushaf, then be honest.
          </Txt>
          <View style={styles.choices}>
            {RATINGS.map((choice, index) => {
              const shade = ratingHue[choice.value];
              const earns = noorFor(task, choice.value);
              return (
                <Pop key={choice.value} delay={index * 90}>
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel={`${choice.label}, earns ${earns} noor`}
                    accessibilityState={{ disabled: busy, busy }}
                    disabled={busy}
                    onPress={() => rate(choice.value)}
                    style={{ opacity: busy ? 0.5 : 1 }}>
                    <Disc tone={shade} size={106}>
                      <Txt variant="title" inkOf={shade} style={styles.choiceLabel}>
                        {choice.label}
                      </Txt>
                      <Txt variant="micro" style={{ color: hue[shade].ink, opacity: 0.7 }}>
                        +{earns}
                      </Txt>
                    </Disc>
                  </PressScale>
                </Pop>
              );
            })}
          </View>
          {failed && (
            <Txt variant="caption" tone="coral" center accessibilityRole="alert">
              That did not save. Try again.
            </Txt>
          )}
        </Rise>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  nav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 52, paddingHorizontal: margin.screen },
  clock: { fontSize: 13, letterSpacing: 2 },
  navSpacer: { width: 44 },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl, gap: space.l },
  body: { alignItems: 'center', paddingHorizontal: space.xl, paddingTop: space.l, paddingBottom: space.xl, gap: space.l },
  wide: { alignSelf: 'stretch' },
  arabic: { fontSize: 24, lineHeight: 36, marginTop: 2 },
  gapAbove: { marginTop: space.s },
  ranges: { alignSelf: 'stretch', marginTop: space.s },
  range: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.hairline },
  note: { marginTop: space.s },
  footer: { paddingHorizontal: margin.screen, paddingBottom: space.m, gap: space.m },
  choices: { flexDirection: 'row', justifyContent: 'center', gap: space.m, marginVertical: space.s },
  choiceLabel: { fontSize: 20, lineHeight: 24 },
  chips: { flexDirection: 'row', gap: space.s },
  level: { alignSelf: 'stretch', gap: space.s, marginTop: space.s },
  levelRow: { flexDirection: 'row', justifyContent: 'space-between' },
  track: { height: 8, borderRadius: 4, backgroundColor: color.raised, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4, backgroundColor: hue.gold.base },
});
