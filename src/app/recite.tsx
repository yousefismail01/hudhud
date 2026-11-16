import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Rise } from '@/components/motion';
import { StreakGoal } from '@/components/streak-celebration';
import { juzOfAyah, pageOfAyah, pageRange } from '@/data/quran';
import { describeRange, type TaskKind } from '@/lib/plan';
import { watchFor } from '@/lib/similar';
import { type Confidence, dayKey } from '@/lib/strength';
import { type TaskResult, useStore } from '@/state/store';
import { Bolt, FinishArt, KindArt, Sparkle } from '@/ui/art';
import { Bird, BirdStage } from '@/ui/bird';
import { Button, feel, IconButton, KeyChip, Tile, Wash } from '@/ui/core';
import { LessonBar } from '@/ui/data';
import { FreezeMoment, StreakMoment } from '@/ui/moments';
import { kindForm, Shape } from '@/ui/shapes';
import { ResemblanceRow } from '@/ui/similar';
import { color, hue, kindHue, margin, outline, radius, ratingHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const RATINGS: { value: Confidence; label: string; hint: string; form: number }[] = [
  { value: 'solid', label: 'Solid', hint: 'Fluent, with no slips', form: 6 },
  { value: 'shaky', label: 'Shaky', hint: 'A few hesitations or slips', form: 4 },
  { value: 'weak', label: 'Forgot', hint: 'I needed to look', form: 3 },
];

/** Arriving from a Lock in session the passage has already been recited, so the lesson opens on the question. */
const fromFocusParam = (reps?: string) => reps !== undefined && Number.isFinite(Number(reps));
const KIND_LABEL: Record<TaskKind, string> = { new: 'New lines', recent: 'Recent review', old: 'Old review', rescue: 'Rescue' };
const KIND_LINE: Record<TaskKind, string> = {
  new: 'Learn it a line at a time until you can say it without looking, then recite it whole.',
  recent: 'Recite from memory with your mushaf closed, then open it and check yourself.',
  old: 'Recite from memory with your mushaf closed, then open it and check yourself.',
  rescue: 'This page has been slipping. Read it through once, then recite it from memory.',
};
/** What the result sheet says, by rating. Warm whichever way it went. */
const RESULT: Record<Confidence, { title: string; line: string }> = {
  solid: { title: 'Solid!', line: 'That one is holding well.' },
  shaky: { title: 'Kept.', line: 'A little shaky, so it will come round again soon.' },
  weak: { title: 'Noted.', line: 'It will come back sooner, and it will get easier.' },
};

/**
 * Reciting one task, in the reference's lesson form: close, the day's progress
 * and the bolt across the top; the passage as a lesson card; the three ratings
 * as tiles; Complete beside Hudhud. Then a result sheet rises tinted by the
 * rating, then the completion screen, then the streak moment.
 */
export default function ReciteScreen() {
  return (
    <BirdStage>
      <Recite />
    </BirdStage>
  );
}

function Recite() {
  const { task: taskId, started, reps } = useLocalSearchParams<{ task: string; started?: string; reps?: string }>();
  const { plan, completeTask, settings, updateSettings, snapshot, log, now, freezes, maxFreezes } = useStore();
  // Captured once, so a rollover or rebuild while this screen is open cannot swap or remove it.
  const [task] = useState(() => plan.find((t) => t.id === taskId));
  // Read once as the screen opens, against what the reciter knew before this recitation.
  const [watch] = useState(() => (task ? watchFor(task.ranges, snapshot) : null));
  const [choice, setChoice] = useState<Confidence | null>(null);
  // The lesson's two steps: the passage, then the question of how it went.
  const [step, setStep] = useState<'read' | 'rate'>(fromFocusParam(reps) ? 'rate' : 'read');
  const [rated, setRated] = useState<{ rating: Confidence; result: TaskResult } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // What follows the result sheet, one screen at a time, and where to go afterwards.
  const [after, setAfter] = useState<{ step: 'complete' | 'streak' | 'freeze' | 'goal'; next: string | null } | null>(null);
  // Arriving from a Lock in session, the recitation began when the session did.
  const [openedAt] = useState(() => {
    const from = Number(started);
    return Number.isFinite(from) && from > 0 && from <= Date.now() ? from : Date.now();
  });
  const repetitions = Number(reps);
  const fromFocus = reps !== undefined && Number.isFinite(repetitions);
  // A second tap can arrive before `busy` re-renders the button as disabled.
  const lock = useRef(false);
  const insets = useSafeAreaInsets();

  if (!task) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.centre}>
          <Bird mood="thinking" size={140} />
          <Txt variant="title" center>
            This task is no longer in the plan
          </Txt>
          <Button label="Back to Today" onPress={() => router.back()} style={styles.wide} />
        </View>
      </SafeAreaView>
    );
  }

  const tone = kindHue[task.kind];
  const recitedToday = log.some((row) => row.day === dayKey(now));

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

  const leave = (nextId: string | null) => (nextId ? router.replace({ pathname: '/recite', params: { task: nextId } }) : router.back());

  if (rated && after) {
    const { result } = rated;
    if (after.step === 'streak') {
      const afterStreak = () =>
        result.freezeEarned ? setAfter({ step: 'freeze', next: after.next }) : settings.streakGoal ? leave(after.next) : setAfter({ step: 'goal', next: after.next });
      return <StreakMoment streak={result.streak} onDone={afterStreak} />;
    }
    if (after.step === 'freeze') {
      return <FreezeMoment held={freezes} max={maxFreezes} onDone={() => (settings.streakGoal ? leave(after.next) : setAfter({ step: 'goal', next: after.next }))} />;
    }
    if (after.step === 'goal') {
      return (
        <StreakGoal
          onDone={async (days) => {
            await updateSettings({ ...settings, streakGoal: days });
            leave(after.next);
          }}
        />
      );
    }
    // The completion screen. The day's first recitation then gets the streak moment.
    const proceed = () => (result.streakGrew ? setAfter({ step: 'streak', next: after.next }) : leave(after.next));
    const lvl = result.levelAfter;
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.finish}>
          <Rise>
            <FinishArt size={300} tone={tone} />
          </Rise>
          <Rise delay={140}>
            <Txt variant="display" center accessibilityRole="header" style={styles.finishTitle}>
              Recitation{'\n'}complete!
            </Txt>
          </Rise>
          <Rise delay={240} style={styles.stats}>
            <View style={[styles.stat, { borderColor: hue.emerald.wash }]} accessible accessibilityLabel={`${result.earned} noor earned`}>
              <Wash from={color.raised} to={hue.emerald.wash} />
              <View style={styles.statRow}>
                <Txt variant="numeral" style={styles.statValue}>
                  {result.earned}
                </Txt>
                <Sparkle size={22} color={hue.emerald.base} />
              </View>
              <Txt variant="micro" tone="muted">
                Noor
              </Txt>
            </View>
            <View style={[styles.stat, { borderColor: hue.gold.wash }]} accessible accessibilityLabel={`Level ${lvl.level}, ${lvl.into} of ${lvl.needed}`}>
              <Wash from={color.raised} to={hue.gold.wash} />
              <Txt variant="numeral" style={styles.statValue}>
                {lvl.level}
              </Txt>
              <Txt variant="micro" tone="muted">
                Level · {lvl.into}/{lvl.needed}
              </Txt>
            </View>
          </Rise>
        </View>
        <View style={styles.footer}>
          <Button label="Continue" onPress={proceed} />
        </View>
      </SafeAreaView>
    );
  }

  const pages = [...new Set(task.ranges.map((range) => pageOfAyah(range.start)))];
  // The passages and pages lead to their juz, where each page's strength can be seen and set.
  const openJuz = (ayah: number) => router.push({ pathname: '/juz/[juz]', params: { juz: String(juzOfAyah(ayah)) } });
  const minutes = Math.max(1, Math.round(task.minutes ?? 0));
  const time = new Date(openedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const next = plan.find((t) => !t.done && t.id !== task.id && t.kind !== 'rescue');
  const progress = rated ? 1 : step === 'rate' ? 0.6 : 0.25;
  const others = plan.filter((t) => t.id !== task.id);

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.nav}>
        <IconButton
          symbol={step === 'rate' && !rated ? 'chevron.left' : 'xmark'}
          label={step === 'rate' && !rated ? 'Back to the passage' : 'Close'}
          onPress={() => (step === 'rate' && !rated ? setStep('read') : router.back())}
        />
        <LessonBar value={progress} dots={others.map((t) => t.done)} />
        <View style={styles.bolt} accessible accessibilityLabel={recitedToday ? 'Streak kept today' : 'Streak not yet kept today'}>
          <Bolt size={24} lit={recitedToday || !!rated} />
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {step === 'read' ? (
          <>
        <Rise style={styles.hero}>
          <KindArt kind={task.kind} size={190} />
        </Rise>
        <Rise delay={100} style={styles.headBlock}>
          <Txt variant="micro" tone={tone}>
            {KIND_LABEL[task.kind]}
          </Txt>
          <Txt variant="display" accessibilityRole="header">
            {task.title}
          </Txt>
          <Txt variant="body" style={styles.lead}>
            {KIND_LINE[task.kind]}
          </Txt>
          <Txt variant="caption">
            Today, {time} · about {minutes} min{fromFocus ? ` · ${repetitions} repetition${repetitions === 1 ? '' : 's'}` : ''}
          </Txt>
        </Rise>

        <Rise delay={180} style={styles.lessonCard}>
          <View style={styles.cardHead}>
            <Shape form={kindForm[task.kind]} tone={tone} size={20} />
            <Txt variant="label" style={styles.cardHeadText}>
              What you will recite
            </Txt>
          </View>
          <View style={styles.cardBody}>
            {task.ranges.map((range, i) => (
              <View key={`${range.start}-${range.end}`} style={styles.line}>
                <Txt variant="body" tone="muted" style={styles.lineNo}>
                  {i + 1}
                </Txt>
                <KeyChip label={describeRange(range)} hint="Opens its juz" onPress={() => openJuz(range.start)} />
              </View>
            ))}
            <View style={styles.pages}>
              {pages.map((page) => (
                <KeyChip key={page} tone="emerald" label={`Page ${page}`} hint="Opens its juz" onPress={() => openJuz(pageRange(page).start)} />
              ))}
            </View>
          </View>
        </Rise>

        {watch && watch.known.length + watch.unknown.length > 0 ? (
          <Rise delay={240} style={styles.section}>
            <View style={styles.watchHead}>
              <View style={styles.flex}>
                <Txt variant="label" style={styles.bold}>
                  Similar verses to watch
                </Txt>
                <Txt variant="caption">
                  {task.kind === 'new' && watch.known.length > 0
                    ? 'Part of this resembles verses you already know. Notice where they differ.'
                    : 'Easily mixed up with verses elsewhere. Tap one to open its juz.'}
                </Txt>
              </View>
            </View>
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

          </>
        ) : (
        <View style={styles.question}>
          <Rise style={styles.askRow}>
            <Bird mood={choice ? 'guide' : 'listening'} size={132} arrive />
            <Txt variant="title" center accessibilityRole="header">
              How did it go?
            </Txt>
            <Txt variant="caption" center>
              Check yourself against the mushaf, then be honest. It only changes when this comes round again.
            </Txt>
          </Rise>
          <View style={styles.tiles} accessibilityRole="radiogroup">
            {RATINGS.map((option, index) => {
              const on = choice === option.value;
              const dim = choice !== null && !on;
              return (
                <Rise key={option.value} delay={80 + index * 60}>
                  <Tile
                    label={`${option.label}. ${option.hint}`}
                    selected={on}
                    tone={ratingHue[option.value]}
                    onPress={() => !rated && setChoice(option.value)}
                    style={styles.rateTile}>
                    <View style={[styles.tileBody, dim && { opacity: 0.45 }]}>
                      <Shape form={option.form} tone={ratingHue[option.value]} size={48} />
                      <View style={styles.flex}>
                        <Txt variant="label" style={styles.tileTitle}>
                          {option.label}
                        </Txt>
                        <Txt variant="caption">{option.hint}</Txt>
                      </View>
                    </View>
                  </Tile>
                </Rise>
              );
            })}
          </View>
        </View>
        )}
      </ScrollView>

      {rated ? (
        <ResultSheet
          rating={rated.rating}
          earned={rated.result.earned}
          nextTitle={next?.title ?? null}
          onNext={() => setAfter({ step: 'complete', next: next ? next.id : null })}
          onDone={() => setAfter({ step: 'complete', next: null })}
          bottom={insets.bottom}
        />
      ) : (
        <View style={[styles.footer, { paddingBottom: insets.bottom + space.xs }]}>
          {failed ? (
            <Txt variant="caption" tone="coral" center accessibilityRole="alert">
              That did not save. Try again.
            </Txt>
          ) : null}
          {step === 'read' ? (
            <View style={styles.actions}>
              <Bird mood="thinking" size={68} style={styles.footBird} />
              {fromFocus ? null : (
                <Button
                  kind="outline"
                  label="Lock in"
                  accessibilityHint="A focused session with a timer and repetitions"
                  onPress={() => router.replace({ pathname: '/focus', params: { task: task.id, from: 'recite' } })}
                />
              )}
              <Button label="I've recited it" onPress={() => setStep('rate')} style={styles.flex} />
            </View>
          ) : (
            <Button label="Check" disabled={!choice} busy={busy} onPress={complete} />
          )}
        </View>
      )}
    </SafeAreaView>
  );
}

/** The sheet that rises from the bottom once a recitation is saved, tinted by how it went. */
function ResultSheet({
  rating,
  earned,
  nextTitle,
  onNext,
  onDone,
  bottom,
}: {
  bottom: number;
  rating: Confidence;
  earned: number;
  nextTitle: string | null;
  onNext: () => void;
  onDone: () => void;
}) {
  const ramp = hue[ratingHue[rating]];
  const words = RESULT[rating];
  return (
    <Rise distance={60} style={[styles.sheet, { backgroundColor: ramp.wash, paddingBottom: bottom + space.s }]}>
      <View style={styles.sheetHead} accessible accessibilityRole="alert" accessibilityLabel={`${words.title} Plus ${earned} noor. ${words.line}`}>
        <Bird mood={rating === 'solid' ? 'celebrate' : rating === 'shaky' ? 'encourage' : 'comfort'} size={112} priority={1} arrive from="above" style={styles.sheetBird} />
        <View style={styles.flex}>
          <View style={styles.sheetTitleRow}>
            <Txt variant="title" style={{ color: ramp.text }}>
              {words.title}
            </Txt>
            <Txt variant="label" style={[styles.bold, { color: hue.gold.text }]}>
              +{earned} noor
            </Txt>
          </View>
          <Txt variant="caption" tone="text">
            {words.line}
          </Txt>
        </View>
      </View>
      <View style={styles.actions}>
        {nextTitle ? <Button kind="outline" label="Done for now" onPress={onDone} /> : null}
        <Button kind="go" tone={ratingHue[rating] === 'sand' ? 'gold' : ratingHue[rating]} label="Continue" onPress={nextTitle ? onNext : onDone} style={styles.flex} />
      </View>
    </Rise>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  nav: { height: 52, paddingHorizontal: margin.screen - 6, flexDirection: 'row', alignItems: 'center', gap: space.s },
  bolt: { width: 36, alignItems: 'center' },
  flex: { flex: 1 },
  bold: { fontFamily: 'HankenGrotesk_700Bold' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl, gap: space.l },
  wide: { alignSelf: 'stretch' },
  body: { paddingHorizontal: margin.screen, paddingBottom: space.xl, gap: space.l },
  hero: { alignItems: 'flex-start', marginTop: space.s },
  headBlock: { gap: space.s },
  lead: { marginTop: space.xs },
  lessonCard: { borderRadius: radius.tile, borderWidth: outline, borderColor: color.hairline, overflow: 'hidden', marginTop: space.s },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.l, height: 48, borderBottomWidth: outline, borderBottomColor: color.hairline },
  cardHeadText: { fontFamily: 'HankenGrotesk_700Bold' },
  cardBody: { padding: space.l, gap: space.m },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  lineNo: { width: 14, textAlign: 'center' },
  pages: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s, paddingLeft: 26 },
  section: { gap: space.m, marginTop: space.s },
  watchHead: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  tiles: { gap: space.m },
  tileBody: { flexDirection: 'row', alignItems: 'center', gap: space.l, alignSelf: 'stretch' },
  tileTitle: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 18 },
  rateTile: { minHeight: 88 },
  question: { flex: 1, gap: space.xl, paddingTop: space.s },
  askRow: { alignItems: 'center', gap: space.s, paddingHorizontal: space.l },
  footBird: { marginVertical: -10 },
  sheetBird: { marginTop: -64, marginBottom: -8 },
  footer: { paddingHorizontal: margin.screen, paddingBottom: space.m, paddingTop: space.s, gap: space.s },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: margin.screen, paddingTop: space.l, paddingBottom: space.xl, gap: space.l },
  sheetHead: { flexDirection: 'row', alignItems: 'flex-end', gap: space.m },
  sheetTitleRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.s },
  finish: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: margin.screen, gap: space.l },
  finishTitle: { fontSize: 34, lineHeight: 40 },
  stats: { flexDirection: 'row', gap: space.m, alignSelf: 'stretch', marginTop: space.s },
  stat: { flex: 1, height: 150, borderRadius: radius.card, borderWidth: outline, alignItems: 'center', justifyContent: 'center', gap: space.s, overflow: 'hidden', backgroundColor: color.raised },
  statRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  statValue: { fontSize: 44, lineHeight: 50, letterSpacing: -1 },
});
