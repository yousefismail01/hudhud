import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useActiveClock } from '@/components/active-clock';
import { Rise } from '@/components/motion';
import { StreakGoal } from '@/components/streak-celebration';
import { type AyahRange, ayahRef, juzOfAyah, surahOfAyah, surahRange } from '@/data/quran';
import { mushafOf } from '@/data/mushafs';
import { clockText, heldClock, IDLE_CLOCK, spokenClock } from '@/lib/clock';
import { labelOf, mergeRanges, titleOf } from '@/lib/labels';
import { watchFor } from '@/lib/similar';
import { type Confidence, dayKey } from '@/lib/strength';
import { type TaskResult, useStore } from '@/state/store';
import { Art, Bolt, FinishArt, Sparkle } from '@/ui/art';
import { Bird, BirdStage, useBird, useBirdEvent, useBirdQuiet } from '@/ui/bird';
import { DoMore } from '@/ui/do-more';
import { Confetti } from '@/ui/confetti';
import { Button, feel, IconButton, KeyChip, Lipped, Tile, Wash } from '@/ui/core';
import { LessonBar } from '@/ui/data';
import { FreezeMoment, LevelUpMoment, StreakMoment } from '@/ui/moments';
import { PathNode, type PathNodeState } from '@/ui/path-node';
import { Sheet } from '@/ui/sheet';
import { SurahHeader } from '@/ui/surah';
import { WhySheet } from '@/ui/why-sheet';
import { ResemblanceRow } from '@/ui/similar';
import { inThen, lookOf, mainRanges, mainTitle, thenLine } from '@/ui/task-look';
import { color, hue, margin, outline, radius, ratingHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

// Each rating wears the path platform of the state it leaves the passage in: the owner's art, the same the Quran tab shows.
const RATINGS: { value: Confidence; label: string; hint: string; node: PathNodeState }[] = [
  { value: 'solid', label: 'Solid', hint: 'No slips', node: 'solid' },
  { value: 'shaky', label: 'Shaky', hint: 'A few slips', node: 'shaky' },
  { value: 'weak', label: 'Forgot', hint: 'Needed to look', node: 'slipping' },
];

/**
 * "Ayahs 1–10" of one surah, or "Whole surah": the surah is named by the
 * heading above. One chip per stretch read straight through, however many
 * sections it spans, so a whole surah is one chip, never one per section.
 */
function ayahSpan({ start, end }: AyahRange): string {
  const whole = surahRange(surahOfAyah(start).n);
  if (whole.start === start && whole.end === end && whole.end > whole.start) return 'Whole surah';
  const a = ayahRef(start).ayah;
  const b = ayahRef(end).ayah;
  return a === b ? `Ayah ${a}` : `Ayahs ${a}–${b}`;
}

/** Surah names keep their hyphen on one line ("At-Talaaq"), so a title never breaks inside a name. */
const unbroken = (text: string) => text.replace(/-/g, '\u2011');

/**
 * "Not now" on the streak goal: not asked again until the app is next opened.
 * Kept in memory only; the goal itself is a setting, and Settings can set it any time.
 */
let goalDeclined = false;
const asksGoal = (streakGoal: number) => !streakGoal && !goalDeclined;

const KEEP_AWAKE_TAG = 'hifz-recite-timer';

/** Arriving from a Lock in session the passage has already been recited, so the lesson opens on the question. */
const fromFocusParam = (reps?: string) => reps !== undefined && Number.isFinite(Number(reps));
/** What the result sheet says, by rating. Warm whichever way it went. */
const RESULT: Record<Confidence, { title: string; line: string }> = {
  solid: { title: 'Solid!', line: 'Holding well.' },
  shaky: { title: 'Kept.', line: 'Back again soon.' },
  weak: { title: 'Noted.', line: 'Back sooner. It gets easier.' },
};
/** New lines rated Forgot are not memorized yet: they come back tomorrow to learn, so nothing here says they were kept. */
const NOT_YET = { title: 'Not yet.', line: 'Back tomorrow to learn.' };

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
  const { task: taskId, started, reps, active } = useLocalSearchParams<{ task: string; started?: string; reps?: string; active?: string }>();
  const { plan, completeTask, settings, updateSettings, snapshot, log, now, freezes, maxFreezes, skipTask, skipMissesDay } = useStore();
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
  const [after, setAfter] = useState<{ step: 'complete' | 'level' | 'streak' | 'freeze' | 'goal'; next: string | null } | null>(null);
  // Arriving from a Lock in session, the recitation began when the session did.
  const [openedAt] = useState(() => {
    const from = Number(started);
    return Number.isFinite(from) && from > 0 && from <= Date.now() ? from : Date.now();
  });
  // The recitation timer: the reciter starts it on purpose; it counts active time only. A Lock in
  // session hands on its own active time, paused, so the rating reads the same measurement.
  const timer = useActiveClock(fromFocusParam(reps) ? heldClock(openedAt, Number(active) || 0) : IDLE_CLOCK);
  const timing = timer.state !== 'idle';
  // Reciting from the mushaf, the phone sits untouched: keep the screen on while the timer runs,
  // or it would lock, send the app to the background and pause the timer.
  const keepAwake = timer.state === 'running';
  useEffect(() => {
    if (!keepAwake) return;
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
  }, [keepAwake]);
  const repetitions = Number(reps);
  const fromFocus = reps !== undefined && Number.isFinite(repetitions);
  // A second tap can arrive before `busy` re-renders the button as disabled.
  const lock = useRef(false);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const rateBird = Math.round(width * 0.36);
  const [whyOpen, setWhyOpen] = useState(false);
  const bird = useBird();
  const toRate = () => {
    timer.pause();
    setStep('rate');
    bird.react('ratingOpen');
  };
  const choose = (value: Confidence) => setChoice(value);
  // While the passage is recited he keeps still; reactions wait until it is over.
  useBirdQuiet(step === 'read' && !rated);
  // Read once, as the completion screen opens: was that the day's last task?
  const [lastOfDay] = useState(() => plan.filter((t) => !t.done).length <= 1);
  // An extra ("Do more") comes after the day was already done: it is a task's finish, never the day's again.
  const dayFinish = lastOfDay && !task?.extra;
  useBirdEvent(after?.step === 'complete' ? (dayFinish ? 'dayDone' : 'taskDone') : null);
  const completing = after?.step === 'complete';
  useEffect(() => {
    if (completing) (dayFinish ? feel.day : feel.task)();
  }, [completing, dayFinish]);
  const [asking, setAsking] = useState(false);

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

  const look = lookOf(task);
  const tone = look.tone;
  // Forgot on new lines: they were not learned, so the finish speaks of the effort, not of memorizing.
  const notYet = rated?.rating === 'weak' && task.kind === 'new';
  const skip = () => {
    if (skipMissesDay(task.id)) setAsking(true);
    else void skipTask(task.id).then(() => router.back());
  };
  const recitedToday = log.some((row) => row.day === dayKey(now));

  const complete = async () => {
    if (!choice || lock.current) return;
    lock.current = true;
    setBusy(true);
    setFailed(false);
    try {
      // Timed: its active seconds are a pace sample. Not timed: recorded as usual, no sample.
      const seconds = timer.clock.started ? timer.read() / 1000 : null;
      const result = await completeTask(task.id, choice, timer.clock.started || openedAt, seconds);
      if (result) {
        feel.rated(choice);
        setRated({ rating: choice, result });
        bird.react(choice === 'weak' ? 'forgot' : choice);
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
        result.freezeEarned ? setAfter({ step: 'freeze', next: after.next }) : asksGoal(settings.streakGoal) ? setAfter({ step: 'goal', next: after.next }) : leave(after.next);
      return <StreakMoment streak={result.streak} onDone={afterStreak} />;
    }
    if (after.step === 'level') {
      const toStreak = () => (result.streakGrew ? setAfter({ step: 'streak', next: after.next }) : leave(after.next));
      return <LevelUpMoment level={result.levelAfter.level} needed={result.levelAfter.needed - result.levelAfter.into} onDone={toStreak} />;
    }
    if (after.step === 'freeze') {
      return <FreezeMoment held={freezes} max={maxFreezes} onDone={() => (asksGoal(settings.streakGoal) ? setAfter({ step: 'goal', next: after.next }) : leave(after.next))} />;
    }
    if (after.step === 'goal') {
      return (
        <StreakGoal
          onDone={async (days) => {
            await updateSettings({ ...settings, streakGoal: days });
            leave(after.next);
          }}
          onSkip={() => {
            goalDeclined = true;
            leave(after.next);
          }}
        />
      );
    }
    // The completion screen. The day's first recitation then gets the streak moment.
    // `next` is where to go after the moments: the next task, an extra just added ("Do more"), or back.
    const proceed = (next: string | null = after.next) =>
      result.levelAfter.level > result.levelBefore.level
        ? setAfter({ step: 'level', next })
        : result.streakGrew
          ? setAfter({ step: 'streak', next })
          : leave(next);
    const lvl = result.levelAfter;
    return (
      <SafeAreaView style={styles.screen}>
        {/* The day's last task, recited and not forgotten: confetti over the finish. */}
        {dayFinish && rated?.rating !== 'weak' ? <Confetti /> : null}
        <View style={styles.finish}>
          <Rise>
            <FinishArt size={300} tone={tone} />
          </Rise>
          <Rise delay={140}>
            <Txt variant="display" center accessibilityRole="header" style={styles.finishTitle}>
              {notYet ? 'Good effort!' : 'Recitation\ncomplete!'}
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
          {result.leftByHeart.length ? (
            // Known by heart, not Solid this time: back in ordinary review, said in one line.
            <Rise delay={320}>
              <Txt variant="label" tone="muted" center>
                {result.leftByHeart[0]}
                {result.leftByHeart.length > 1 ? ` and ${result.leftByHeart.length - 1} more` : ''} is back in review.
              </Txt>
            </Rise>
          ) : null}
        </View>
        <View style={styles.footer}>
          <Button label="Continue" onPress={() => proceed()} />
          {/* The day's last task: one more for today (lib/extra), after the moments; nothing when none can be added. */}
          {lastOfDay ? <DoMore kind="text" onAdded={(id) => proceed(id)} /> : null}
        </View>
      </SafeAreaView>
    );
  }

  // The passages lead to their juz, where each section's strength can be seen and set.
  const openJuz = (ayah: number) => router.push({ pathname: '/juz/[juz]', params: { juz: String(juzOfAyah(ayah)) } });
  const label = labelOf(mainRanges(task), mushafOf(settings.mushaf));
  // The task's stretches, grouped under the surah each lies in, for the mushaf-style headings: relearning
  // and the new lines after it (`then`) stay apart, as they are coloured apart.
  const bySurah: { surah: number; ranges: AyahRange[] }[] = [];
  const stretches = [...mergeRanges(mainRanges(task)), ...mergeRanges(task.then?.ranges ?? [])].sort((a, b) => a.start - b.start);
  for (const range of stretches) {
    for (let id = range.start; id <= range.end; ) {
      const surah = surahOfAyah(id);
      const end = Math.min(range.end, surahRange(surah.n).end);
      const last = bySurah[bySurah.length - 1];
      if (last && last.surah === surah.n) last.ranges.push({ start: id, end });
      else bySurah.push({ surah: surah.n, ranges: [{ start: id, end }] });
      id = end + 1;
    }
  }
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
          <Art name={look.art} size={190} />
        </Rise>
        <Rise delay={100} style={styles.headBlock}>
          <Txt variant="micro" tone={tone}>
            {look.label}
          </Txt>
          <Txt variant="display" accessibilityRole="header">
            {unbroken(mainTitle(task))}
          </Txt>
          {thenLine(task) ? (
            <Txt variant="label" tone="gold" style={styles.bold}>
              {thenLine(task)}
            </Txt>
          ) : null}
          <Txt variant="caption">{[label.place, label.pageRef].filter(Boolean).join(' · ')}</Txt>
          <View style={styles.metaRow}>
            <Txt variant="caption" style={styles.flex}>
              {time} · {minutes} min{fromFocus ? ` · ${repetitions}×` : ''}
            </Txt>
            {!rated ? (
              <>
                <Button kind="outline" small label="Not today" onPress={skip} />
                <Button kind="outline" small label="Why?" onPress={() => setWhyOpen(true)} />
              </>
            ) : null}
          </View>
        </Rise>

        <Rise delay={180} style={styles.lessonCard}>
          {bySurah.map((group) => (
            <View key={group.surah} style={styles.cardBody}>
              <SurahHeader surah={group.surah} tone={inThen(task, group.ranges[0].start) ? 'gold' : tone} details={false} />
              <View style={styles.chips}>
                {group.ranges.map((range) => (
                  <KeyChip
                    key={`${range.start}-${range.end}`}
                    tone={inThen(task, range.start) ? 'gold' : tone}
                    label={ayahSpan(range)}
                    hint={`${titleOf(range)}. Opens its juz`}
                    onPress={() => openJuz(range.start)}
                  />
                ))}
              </View>
            </View>
          ))}
        </Rise>

        {watch && watch.known.length + watch.unknown.length > 0 ? (
          <Rise delay={240} style={styles.section}>
            <View style={styles.watchHead}>
              <View style={styles.flex}>
                <Txt variant="label" style={styles.bold}>
                  Similar verses to watch
                </Txt>

              </View>
            </View>
            <View>
              {[...watch.known, ...watch.unknown].map((item) => (
                <ResemblanceRow key={`${item.verse.start}-${item.verse.end}>${item.like.start}-${item.like.end}`} item={item} />
              ))}
            </View>
            {watch.hidden > 0 ? <Txt variant="caption">+{watch.hidden} more</Txt> : null}
          </Rise>
        ) : null}

          </>
        ) : (
        <View style={styles.question}>
          <Rise style={styles.askRow}>
            {/* Once the result sheet rises it takes Hudhud; nothing is drawn here then, so there is never a second bird. */}
            {rated ? <View style={{ height: rateBird }} /> : <Bird mood={choice ? 'guide' : 'listening'} size={rateBird} arrive />}
            <Txt variant="title" center accessibilityRole="header">
              How did it go?
            </Txt>
          </Rise>
          <View style={styles.tiles} accessibilityRole="radiogroup">
            {RATINGS.map((option, index) => {
              const on = choice === option.value;
              const dim = choice !== null && !on;
              return (
                <Rise key={option.value} delay={80 + index * 60}>
                  <Tile
                    label={option.label}
                    selected={on}
                    tone={ratingHue[option.value]}
                    onPress={() => !rated && choose(option.value)}
                    style={styles.rateTile}>
                    <View style={[styles.tileBody, dim && { opacity: 0.45 }]}>
                      <PathNode state={option.node} size={64} />
                      <View style={styles.flex}>
                        <Txt variant="label" style={styles.tileTitle}>
                          {option.label}
                        </Txt>
                      </View>
                      {on ? <SymbolView accessible={false} name="checkmark.circle.fill" size={26} tintColor={hue[ratingHue[option.value]].mark} /> : null}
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
          words={notYet ? NOT_YET : RESULT[rated.rating]}
          rating={rated.rating}
          earned={rated.result.earned}
          nextTitle={next?.title ?? null}
          onNext={() => setAfter({ step: 'complete', next: next ? next.id : null })}
          onDone={() => setAfter({ step: 'complete', next: null })}
          bottom={insets.bottom}
          bird={Math.round(width * 0.32)}
        />
      ) : (
        <View style={[styles.footer, { paddingBottom: insets.bottom + space.xs }]}>
          {failed ? (
            <Txt variant="caption" tone="coral" center accessibilityRole="alert">
              That did not save. Try again.
            </Txt>
          ) : null}
          {step === 'read' && timing ? (
            <View style={styles.actions}>
              <Lipped
                accessibilityRole="button"
                accessibilityLabel={timer.state === 'paused' ? 'Resume timer' : 'Pause timer'}
                onPress={() => {
                  if (timer.state === 'paused') {
                    feel.start();
                    timer.start();
                  } else {
                    feel.pause();
                    timer.pause();
                  }
                }}
                face={color.raised}
                edge={color.hairline}
                depth={3}
                faceStyle={styles.control}>
                <SymbolView accessible={false} name={timer.state === 'paused' ? 'play.fill' : 'pause.fill'} size={18} weight="semibold" tintColor={color.text} />
              </Lipped>
              <View
                style={styles.clockBox}
                accessible
                accessibilityLabel={`${spokenClock(timer.elapsed)}${timer.state === 'paused' ? ', paused' : ''}`}>
                <Txt variant="numeral" style={styles.clock}>
                  {clockText(timer.elapsed)}
                </Txt>
                <Txt variant="micro" tone={timer.state === 'paused' ? tone : 'muted'}>
                  {timer.state === 'paused' ? 'Paused' : `of ${minutes} min`}
                </Txt>
              </View>
              <Button label="Done" onPress={toRate} feedback={feel.done} style={styles.flex} />
            </View>
          ) : step === 'read' ? (
            <>
              <View style={styles.actions}>
                <Bird mood="reading" size={Math.round(width * 0.24)} style={styles.footBird} />
                {fromFocus ? null : (
                  <Button
                    kind="outline"
                    label="Lock in"
                    accessibilityHint="A focused session with a timer and repetitions"
                    onPress={() => router.replace({ pathname: '/focus', params: { task: task.id, from: 'recite' } })}
                  />
                )}
                <Button label="Start" symbol="play.fill" accessibilityHint="Starts the timer" onPress={timer.start} feedback={feel.start} style={styles.flex} />
              </View>
              <Button kind="text" small label="Skip timer" accessibilityHint="Rate it without timing" onPress={toRate} style={styles.skipTimer} />
            </>
          ) : (
            <Button label="Check" disabled={!choice} busy={busy} onPress={complete} feedback={feel.hush} />
          )}
        </View>
      )}
      <WhySheet task={whyOpen ? task : null} onClose={() => setWhyOpen(false)} />
      <Sheet visible={asking} title="Skip everything?" message="Nothing recited today counts as a missed day." onClose={() => setAsking(false)}>
        <Button label="Keep it" onPress={() => setAsking(false)} />
        <Button
          label="Skip anyway"
          kind="text"
          onPress={() => {
            setAsking(false);
            void skipTask(task.id).then(() => router.back());
          }}
        />
      </Sheet>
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
  bird,
  words,
}: {
  words: { title: string; line: string };
  bird: number;
  bottom: number;
  rating: Confidence;
  earned: number;
  nextTitle: string | null;
  onNext: () => void;
  onDone: () => void;
}) {
  const ramp = hue[ratingHue[rating]];
  return (
    <Rise distance={60} style={[styles.sheet, { backgroundColor: ramp.wash, paddingBottom: bottom + space.s }]}>
      <View style={styles.sheetHead} accessible accessibilityRole="alert" accessibilityLabel={`${words.title} Plus ${earned} noor. ${words.line}`}>
        <Bird mood={rating === 'solid' ? 'celebrate' : rating === 'shaky' ? 'encourage' : 'comfort'} size={bird} priority={1} arrive from="above" style={[styles.sheetBird, { marginTop: -bird * 0.55 }]} />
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
  lessonCard: { borderRadius: radius.tile, borderWidth: outline, borderColor: color.hairline, overflow: 'hidden', marginTop: space.s },
  cardBody: { padding: space.l, gap: space.m },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  lineNo: { width: 14, textAlign: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  section: { gap: space.m, marginTop: space.s },
  watchHead: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  tiles: { gap: space.m },
  tileBody: { flexDirection: 'row', alignItems: 'center', gap: space.l, alignSelf: 'stretch' },
  tileTitle: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 18 },
  rateTile: { minHeight: 88 },
  question: { flex: 1, gap: space.xl, paddingTop: space.s },
  askRow: { alignItems: 'center', gap: space.s, paddingHorizontal: space.l },
  footBird: { marginVertical: -10 },
  skipTimer: { alignSelf: 'center' },
  control: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: color.hairline },
  clockBox: { minWidth: 92, alignItems: 'center' },
  clock: { fontSize: 34, lineHeight: 38, letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
  sheetBird: { marginBottom: -8 },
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
