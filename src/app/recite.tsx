import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Pop, PressScale, Rise } from '@/components/motion';
import { StreakGoal } from '@/components/streak-celebration';
import { juzOfAyah, pageOfAyah, pageRange } from '@/data/quran';
import { describeRange } from '@/lib/plan';
import { watchFor } from '@/lib/similar';
import type { Confidence } from '@/lib/strength';
import { type TaskResult, useStore } from '@/state/store';
import { Button, feel, IconButton } from '@/ui/core';
import { HomeRing } from '@/ui/data';
import { StreakMoment } from '@/ui/moments';
import { kindForm, Shape } from '@/ui/shapes';
import { ResemblanceRow } from '@/ui/similar';
import { color, hue, type HueName, kindHue, margin, radius, ratingHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const RATINGS: { value: Confidence; label: string }[] = [
  { value: 'solid', label: 'Solid' },
  { value: 'shaky', label: 'Shaky' },
  { value: 'weak', label: 'Forgot' },
];
const RATING_WORD: Record<Confidence, string> = { solid: 'solid', shaky: 'shaky', weak: 'forgotten' };
const KIND_VERB = { new: 'I am memorizing', recent: 'I am reviewing', old: 'I am reviewing', rescue: 'I am rescuing' } as const;

/** A pill of information, or a choice that takes its colour when picked. */
function Chip({
  label,
  symbol,
  tone,
  on,
  onPress,
  hint,
}: {
  label: string;
  symbol?: 'clock' | 'hourglass' | 'repeat';
  tone?: HueName;
  on?: boolean;
  onPress?: () => void;
  /** Set for a chip that leads somewhere, as opposed to one that is a choice. */
  hint?: string;
}) {
  const body = (
    <>
      {symbol ? <SymbolView name={symbol} size={13} tintColor={color.text} /> : null}
      <Txt variant="label" style={on && tone ? { color: hue[tone].base } : undefined}>
        {label}
      </Txt>
    </>
  );
  const look = [styles.chip, on && tone ? { backgroundColor: hue[tone].wash, borderColor: hue[tone].base } : null];
  // Information only: outlined rather than filled, so it does not read as one of the tappable pills.
  if (!onPress) return <View style={[styles.chip, styles.info]}>{body}</View>;
  return (
    <PressScale
      accessibilityRole={hint ? 'button' : 'radio'}
      accessibilityLabel={hint ? `${label}. ${hint}` : label}
      accessibilityState={hint ? undefined : { selected: !!on }}
      onPress={onPress}
      style={look}>
      {body}
      {hint ? <SymbolView name="chevron.right" size={10} tintColor={color.muted} /> : null}
    </PressScale>
  );
}

export default function ReciteScreen() {
  const { task: taskId, started, reps } = useLocalSearchParams<{ task: string; started?: string; reps?: string }>();
  const { plan, completeTask, settings, updateSettings, snapshot } = useStore();
  // Captured once, so a rollover or rebuild while this screen is open cannot swap or remove it.
  const [task] = useState(() => plan.find((t) => t.id === taskId));
  // Read once as the screen opens, against what the reciter knew before this recitation.
  const [watch] = useState(() => (task ? watchFor(task.ranges, snapshot) : null));
  const [choice, setChoice] = useState<Confidence | null>(null);
  const [rated, setRated] = useState<{ rating: Confidence; result: TaskResult } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // What follows the result, one screen at a time, and where to go afterwards.
  const [after, setAfter] = useState<{ step: 'streak' | 'goal'; next: string | null } | null>(null);
  // Arriving from a Lock in session, the recitation began when the session did.
  const [openedAt] = useState(() => {
    const from = Number(started);
    return Number.isFinite(from) && from > 0 && from <= Date.now() ? from : Date.now();
  });
  const repetitions = Number(reps);
  const fromFocus = reps !== undefined && Number.isFinite(repetitions);
  // A second tap can arrive before `busy` re-renders the button as disabled.
  const lock = useRef(false);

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

  const complete = async () => {
    if (!choice || lock.current) return;
    lock.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const result = await completeTask(task.id, choice, openedAt);
      if (result) {
        feel.success();
        setRated({ rating: choice, result });
      } else router.back();
    } catch {
      feel.error();
      setFailed(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  if (rated) {
    const { result, rating } = rated;
    const next = plan.find((t) => !t.done && t.id !== task.id && t.kind !== 'rescue');
    const leave = (nextId: string | null) =>
      nextId ? router.replace({ pathname: '/recite', params: { task: nextId } }) : router.back();
    // The day's first recitation gets the streak moment, and the first streak a goal to commit to.
    const proceed = (nextId: string | null) => (result.streakGrew ? setAfter({ step: 'streak', next: nextId }) : leave(nextId));

    if (after?.step === 'streak') {
      return <StreakMoment streak={result.streak} onDone={() => (settings.streakGoal ? leave(after.next) : setAfter({ step: 'goal', next: after.next }))} />;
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

    const doneToday = plan.filter((t) => t.done);
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.result}>
          <Rise>
            <Txt variant="display" center accessibilityRole="header">
              Recitation complete
            </Txt>
          </Rise>
          <Rise delay={120}>
            <Txt variant="body" tone="muted" center style={styles.resultLine}>
              {task.title}, {RATING_WORD[rating]}. You earned {result.earned} noor, and you are {result.levelAfter.into} of{' '}
              {result.levelAfter.needed} into level {result.levelAfter.level}.
            </Txt>
          </Rise>
          <Pop delay={250}>
            <HomeRing
              done={doneToday.map((t) => kindHue[t.kind])}
              total={plan.length}
              label=""
              symbol="checkmark"
              onPress={() => proceed(next ? next.id : null)}
              accessibilityLabel={`${doneToday.length} of ${plan.length} recited today. ${next ? `Next: ${next.title}` : 'Done'}`}
            />
          </Pop>
        </View>
        <Rise delay={400} style={styles.footer}>
          <Button label={next ? `Next: ${next.title}` : 'Done'} onPress={() => proceed(next ? next.id : null)} />
          {next ? <Button kind="text" label="Done for now" onPress={() => proceed(null)} /> : null}
        </Rise>
      </SafeAreaView>
    );
  }

  const pages = [...new Set(task.ranges.map((range) => pageOfAyah(range.start)))];
  // The passages and pages lead to their juz, where each page's strength can be seen and set.
  const openJuz = (ayah: number) => {
    feel.select();
    router.push({ pathname: '/juz/[juz]', params: { juz: String(juzOfAyah(ayah)) } });
  };
  const minutes = Math.max(1, Math.round(task.minutes ?? 0));
  const time = new Date(openedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.nav}>
        <IconButton symbol="arrow.left" label="Back" onPress={() => router.back()} />
      </View>
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Pop style={styles.hero}>
          <Shape form={kindForm[task.kind]} tone={tone} size={230} />
        </Pop>
        <Rise delay={120}>
          <Txt variant="voice" center style={styles.voice}>
            {KIND_VERB[task.kind]}
          </Txt>
          <Txt variant="display" tone={tone} center>
            {task.title}
          </Txt>
        </Rise>
        <Rise delay={200} style={styles.meta}>
          <Chip symbol="clock" label={`Today, ${time}`} />
          <Chip symbol="hourglass" label={`About ${minutes} min`} />
          {fromFocus ? <Chip symbol="repeat" label={`${repetitions} repetition${repetitions === 1 ? '' : 's'}`} /> : null}
        </Rise>

        <Rise delay={280} style={styles.section}>
          <Txt variant="body">What you will recite</Txt>
          <View style={styles.chips}>
            {task.ranges.map((range) => (
              <Chip key={`${range.start}-${range.end}`} label={describeRange(range)} hint="Open its juz" onPress={() => openJuz(range.start)} />
            ))}
          </View>
        </Rise>
        <Rise delay={340} style={styles.section}>
          <Txt variant="body">Where it is in your mushaf</Txt>
          <View style={styles.chips}>
            {pages.map((page) => (
              <Chip key={page} label={`Page ${page}`} hint="Open its juz" onPress={() => openJuz(pageRange(page).start)} />
            ))}
          </View>
        </Rise>
        {watch && watch.known.length + watch.unknown.length > 0 ? (
          <Rise delay={370} style={styles.section}>
            <Txt variant="body">Similar verses to watch</Txt>
            <Txt variant="caption">
              {task.kind === 'new' && watch.known.length > 0
                ? 'Part of what you are learning today resembles verses you have already memorized. Notice where they differ as you learn it.'
                : 'These verses are easily mixed up with verses elsewhere. Tap one to open its juz.'}
            </Txt>
            <View>
              {[...watch.known, ...watch.unknown].map((item) => (
                <ResemblanceRow key={`${item.verse.start}-${item.verse.end}>${item.like.start}-${item.like.end}`} item={item} />
              ))}
            </View>
            {watch.hidden > 0 ? (
              <Txt variant="caption">
                {watch.hidden} more {watch.hidden === 1 ? 'resemblance' : 'resemblances'} in this passage are not listed.
              </Txt>
            ) : null}
          </Rise>
        ) : null}
        <Rise delay={400} style={styles.section}>
          <Txt variant="body">How did it go?</Txt>
          <Txt variant="caption">Recite from memory with your mushaf closed, check yourself, then be honest.</Txt>
          <View style={styles.chips} accessibilityRole="radiogroup">
            {RATINGS.map((option) => (
              <Chip
                key={option.value}
                label={option.label}
                tone={ratingHue[option.value]}
                on={choice === option.value}
                onPress={() => {
                  feel.select();
                  setChoice(option.value);
                }}
              />
            ))}
          </View>
        </Rise>
      </ScrollView>
      <View style={styles.footer}>
        {failed ? (
          <Txt variant="caption" tone="coral" center accessibilityRole="alert">
            That did not save. Try again.
          </Txt>
        ) : null}
        <View style={styles.actions}>
          {/* Kept down here, beside the main action, rather than in the corner where it competes with Back. */}
          {fromFocus ? null : (
            <Button
              kind="outline"
              label="Lock in"
              onPress={() => router.replace({ pathname: '/focus', params: { task: task.id, from: 'recite' } })}
            />
          )}
          <Button label="Complete recitation" disabled={!choice} busy={busy} onPress={complete} style={styles.grow} />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  nav: { height: 52, paddingHorizontal: margin.screen, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  actions: { flexDirection: 'row', gap: space.s },
  grow: { flex: 1 },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl, gap: space.l },
  wide: { alignSelf: 'stretch' },
  body: { paddingHorizontal: margin.screen, paddingBottom: space.xl, gap: space.l },
  hero: { alignItems: 'center' },
  voice: { fontSize: 34, lineHeight: 38 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.s },
  section: { gap: space.m, marginTop: space.s },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: space.l,
    borderRadius: radius.full,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.surface,
  },
  info: { backgroundColor: 'transparent', borderColor: color.hairline, minHeight: 36 },
  footer: { paddingHorizontal: margin.screen, paddingBottom: space.m, paddingTop: space.s, gap: space.s },
  result: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.l, paddingHorizontal: space.xl },
  resultLine: { maxWidth: 300 },
});
