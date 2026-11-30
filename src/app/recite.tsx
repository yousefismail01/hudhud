import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { SymbolView } from 'expo-symbols';
import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useActiveClock } from '@/components/active-clock';
import { Rise } from '@/components/motion';
import { AskFlow, useNextAsk } from '@/components/asks';
import { type AyahRange, ayahRef, juzOfAyah, surahOfAyah, surahRange } from '@/data/quran';
import { mushafOf } from '@/data/mushafs';
import { clockText, heldClock, IDLE_CLOCK, spokenClock } from '@/lib/clock';
import { labelOf, mergeRanges, titleOf } from '@/lib/labels';
import { watchFor } from '@/lib/similar';
import type { Ask } from '@/lib/asks';
import { offersParts, partsOf, ratingsFor } from '@/lib/rate-parts';
import { showsTimerNote, startLabel, TIMER_NOTE, timedKindOf } from '@/lib/shown';
import { offersStop, STOP_WORDS, stopLabel, stoppedTask, stopPoints, stopSummary } from '@/lib/stopped';
import { type Confidence, dayKey } from '@/lib/strength';
import { type TaskResult, useStore } from '@/state/store';
import { Bolt } from '@/ui/art';
import { Bird, BirdStage, useBird, useBirdEvent, useBirdQuiet } from '@/ui/bird';
import { DoMore } from '@/ui/do-more';
import { CompletionMoment } from '@/ui/completion';
import { Button, feel, IconButton, KeyChip, Lipped } from '@/ui/core';
import { LessonBar } from '@/ui/data';
import { FreezeMoment, GoalMoment, LevelUpMoment, StreakMoment } from '@/ui/moments';
import { play, usePlayer } from '@/lib/ayah-player';
import { highlightMap, isBookmarked } from '@/lib/marks';
import { readerPrefs } from '@/lib/mushaf-place';
import { MushafPages } from '@/ui/mushaf-page';
import { AyahSheet } from '@/ui/ayah-sheet';
import { PlayerCard } from '@/ui/player-card';
import { PlaceLine } from '@/ui/mushaf-sheet';
import { Sheet } from '@/ui/sheet';
import { Chips } from '@/ui/social';
import { SurahHeader } from '@/ui/surah';
import { WhySheet } from '@/ui/why-sheet';
import { ResemblanceRow } from '@/ui/similar';
import { inThen, lookOf, mainRanges, mainTitle, thenLine } from '@/ui/task-look';
import { color, hue, margin, outline, radius, ratingHue, space } from '@/ui/tokens';
import { RatingTiles } from '@/ui/rating-tiles';
import { Txt } from '@/ui/type';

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

const KEEP_AWAKE_TAG = 'hifz-recite-timer';
/** Listen and Repeat play each ayah this many times. */
const LISTEN_TIMES = 3;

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
 * rating, then the completion screen, then the streak moment, then at most
 * two questions a day (lib/asks): a streak goal, reminders, a free profile.
 */
export default function ReciteScreen() {
  const params = useLocalSearchParams<{ task: string; started?: string; reps?: string; active?: string }>();
  return (
    <BirdStage>
      <Recite params={params} />
    </BirdStage>
  );
}

/**
 * Where a /dev bench opens the screen (development only): a step and a rating already chosen, or
 * (`rated`) the result sheet as it rises after an untimed recitation (`note`: with the timer's line).
 * `stop`: "Stopped early?" open, that stop point chosen (null: open, none chosen yet).
 */
export type RecitePreview = { step?: 'rate' | 'parts'; choice?: Confidence; rated?: TaskResult; note?: boolean; stop?: number | null };

/** The recite screen over whatever store is above it: the route's, or a /dev bench's fixture (`StoreFixture`). */
export function ReciteBench({ task, preview }: { task: string; preview?: RecitePreview }) {
  return (
    <BirdStage>
      <Recite params={{ task }} preview={preview} />
    </BirdStage>
  );
}

function Recite({ params, preview }: { params: { task: string; started?: string; reps?: string; active?: string }; preview?: RecitePreview }) {
  const { task: taskId, started, reps, active } = params;
  const { plan, completeTask, settings, snapshot, log, now, freezes, maxFreezes, skipTask, skipMissesDay, pace, motiveHints, markTimerNoted } = useStore();
  const nextAsk = useNextAsk();
  // Captured once, so a rollover or rebuild while this screen is open cannot swap or remove it.
  const [task] = useState(() => plan.find((t) => t.id === taskId));
  // Read once as the screen opens, against what the reciter knew before this recitation.
  const [watch] = useState(() => (task ? watchFor(task.ranges, snapshot) : null));
  const [choice, setChoice] = useState<Confidence | null>(preview?.choice ?? null);
  // The lesson's steps: the passage, then the question of how it went, then (Shaky or Forgot on several passages) which parts.
  const [step, setStep] = useState<'read' | 'rate' | 'parts'>(preview?.step ?? (fromFocusParam(reps) ? 'rate' : 'read'));
  // "Which parts?": the passages tapped as the shaky (or forgotten) ones.
  const [picked, setPicked] = useState<ReadonlySet<number>>(() => new Set());
  // "Stopped early?" (lib/stopped): open or not, and the stop point chosen (the ayah stopped after).
  const [stopOpen, setStopOpen] = useState(preview?.stop !== undefined);
  const [stop, setStop] = useState<number | null>(preview?.stop ?? null);
  // Where one can say they stopped (none for a task of one stop point or a long ayah's day), and
  // the task as far as it was recited: what the rating, "Which parts?" and the finish speak of.
  // The body scrolls; opening "Stopped early?" brings its choices into view above the pinned Check.
  const body = useRef<ComponentRef<typeof ScrollView>>(null);
  const points = useMemo(() => (task && offersStop(task) ? stopPoints(task) : []), [task]);
  const credited = useMemo(() => (task && stop !== null ? (stoppedTask(task, stop, snapshot) ?? task) : task), [task, stop, snapshot]);
  // "Timing helps the plan learn your pace.", decided once as the result sheet rises.
  const [timerNote, setTimerNote] = useState(preview?.note === true);
  const [rated, setRated] = useState<{ rating: Confidence; result: TaskResult } | null>(
    preview?.rated && preview.choice ? { rating: preview.choice, result: preview.rated } : null,
  );
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // What follows the result sheet, one screen at a time, and where to go afterwards.
  const [after, setAfter] = useState<{ step: 'complete' | 'goal' | 'level' | 'streak' | 'freeze'; next: string | null } | { step: 'ask'; ask: Ask; next: string | null } | null>(null);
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
  const player = usePlayer();
  const { marks, toggleBookmark, setHighlight } = useStore();
  const [held, setHeld] = useState<number | null>(null);
  const rateBird = Math.round(width * 0.36);
  const [whyOpen, setWhyOpen] = useState(false);
  const bird = useBird();
  const toRate = () => {
    timer.pause();
    setStep('rate');
    bird.react('ratingOpen');
  };
  const choose = (value: Confidence) => {
    setChoice(value);
    setPicked(new Set());
  };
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
  // The pace this task's timing would teach is not yet the reciter's own: the timer is the gentle default.
  const paceSure = pace[timedKindOf(task)].sure;
  const recited = credited ?? task;
  const parts = partsOf(recited);
  const chooseStop = (upTo: number) => {
    if (rated) return;
    setStop(upTo === stop ? null : upTo);
    setPicked(new Set());
  };
  const toggleStop = () => {
    if (rated) return;
    // Closed again, the whole task counts.
    if (stopOpen) setStop(null);
    else requestAnimationFrame(() => body.current?.scrollToEnd({ animated: true }));
    setStopOpen(!stopOpen);
    setPicked(new Set());
  };

  // `wholeTask`: "All of it" on the parts step, or no parts step at all.
  const complete = async (wholeTask = true) => {
    if (!choice || lock.current) return;
    lock.current = true;
    setBusy(true);
    setFailed(false);
    try {
      // Timed: its active seconds are a pace sample. Not timed: recorded as usual, no sample.
      const seconds = timer.clock.started ? timer.read() / 1000 : null;
      const rated = wholeTask ? { rating: choice, parts: null } : ratingsFor(parts, picked, choice);
      const result = await completeTask(task.id, rated.rating, timer.clock.started || openedAt, seconds, rated.parts, stop);
      if (result) {
        feel.rated(choice);
        const note = showsTimerNote({ timed: seconds !== null, sure: paceSure, notedOn: motiveHints.timerNoted, today: dayKey(now) });
        setTimerNote(note);
        if (note) void markTimerNoted();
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
    // The moments are over: a question if the rule allows one now (lib/asks), else on.
    const finish = (next: string | null, afterStreak: boolean) => {
      const ask = nextAsk(afterStreak);
      if (ask) setAfter({ step: 'ask', ask, next });
      else leave(next);
    };
    if (after.step === 'ask') return <AskFlow first={after.ask} onDone={() => leave(after.next)} />;
    if (after.step === 'streak') {
      return <StreakMoment streak={result.streak} onDone={() => (result.freezeEarned ? setAfter({ step: 'freeze', next: after.next }) : finish(after.next, true))} />;
    }
    if (after.step === 'level') {
      const toStreak = () => (result.streakGrew ? setAfter({ step: 'streak', next: after.next }) : finish(after.next, false));
      return <LevelUpMoment level={result.levelAfter.level} needed={result.levelAfter.needed - result.levelAfter.into} onDone={toStreak} />;
    }
    if (after.step === 'freeze') {
      return <FreezeMoment held={freezes} max={maxFreezes} onDone={() => finish(after.next, true)} />;
    }
    // After the completion screen (and a goal's moment): a new level, then the day's first recitation's streak.
    const onward = (next: string | null) =>
      result.levelAfter.level > result.levelBefore.level
        ? setAfter({ step: 'level', next })
        : result.streakGrew
          ? setAfter({ step: 'streak', next })
          : finish(next, false);
    if (after.step === 'goal') return <GoalMoment titles={result.goalsMet} onDone={() => onward(after.next)} />;
    // The completion screen. A dated goal this recitation met gets its moment first (lib/goals).
    // `next` is where to go after the moments: the next task, an extra just added ("Do more"), or back.
    const proceed = (next: string | null = after.next) =>
      result.goalsMet.length
        ? setAfter({ step: 'goal', next })
        : result.levelAfter.level > result.levelBefore.level
        ? setAfter({ step: 'level', next })
        : result.streakGrew
          ? setAfter({ step: 'streak', next })
          : finish(next, false);
    const lvl = result.levelAfter;
    return (
      <CompletionMoment
        title={notYet ? 'Good effort!' : dayFinish ? 'Done for today!' : 'Recitation complete!'}
        line={notYet ? 'Back tomorrow to learn.' : mainTitle(recited)}
        earned={result.earned}
        level={lvl}
        confetti={dayFinish && rated?.rating !== 'weak'}
        note={
          result.leftByHeart.length
            ? `${result.leftByHeart[0]}${result.leftByHeart.length > 1 ? ` and ${result.leftByHeart.length - 1} more` : ''} is back in review.`
            : null
        }>
        <Button label="Continue" onPress={() => proceed()} />
        {/* The day's last task: one more for today (lib/extra), after the moments; nothing when none can be added. */}
        {lastOfDay ? <DoMore kind="text" onAdded={(id) => proceed(id)} /> : null}
      </CompletionMoment>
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
  const progress = rated ? 1 : step === 'parts' ? 0.8 : step === 'rate' ? 0.6 : 0.25;
  const others = plan.filter((t) => t.id !== task.id);

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.nav}>
        <IconButton
          symbol={step !== 'read' && !rated ? 'chevron.left' : 'xmark'}
          label={step === 'parts' && !rated ? 'Back to the rating' : step === 'rate' && !rated ? 'Back to the passage' : 'Close'}
          onPress={() => (step === 'parts' && !rated ? setStep('rate') : step === 'rate' && !rated ? setStep('read') : router.back())}
        />
        <LessonBar value={progress} dots={others.map((t) => t.done)} />
        <View style={styles.bolt} accessible accessibilityLabel={recitedToday ? 'Streak kept today' : 'Streak not yet kept today'}>
          <Bolt size={24} lit={recitedToday || !!rated} />
        </View>
      </View>
      <ScrollView ref={body} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {step === 'read' ? (
          <>
        <Rise style={styles.headBlock}>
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
          <PlaceLine place={label.place} pageRef={label.pageRef} />
          <View style={styles.metaRow}>
            {/* One line, never squeezed: the buttons wrap under it when the row is full. */}
            <Txt variant="caption" numberOfLines={1} style={styles.meta}>
              {time} · {minutes} min{fromFocus ? ` · ${repetitions}×` : ''}
            </Txt>
            {!rated ? (
              <>
                <Button kind="outline" small label="Not today" onPress={skip} />
                <Button kind="outline" small label="Why?" onPress={() => setWhyOpen(true)} />
                {/* New lines: hear them first, each ayah three times, then recite them back. */}
                {task.kind === 'new' && !preview ? (
                  <Button kind="outline" small symbol="headphones" label="Listen" onPress={() => play(stretches[0].start, stretches[stretches.length - 1].end, readerPrefs().reciter, LISTEN_TIMES)} />
                ) : null}
              </>
            ) : null}
          </View>
        </Rise>

        {/* The mushaf: the task's pages as printed, its ayahs in full ink. */}
        <Rise delay={100} style={styles.mushaf}>
          <MushafPages ranges={stretches} width={width - margin.screen * 2} offline={!!preview} active={player.queue?.ayah ?? held} onHold={setHeld} />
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
        ) : step === 'parts' && choice ? (
        <View style={styles.question}>
          <Rise style={styles.askRow}>
            {rated ? <View style={{ height: Math.round(rateBird * 0.6) }} /> : <Bird mood="guide" size={Math.round(rateBird * 0.6)} arrive />}
            <Txt variant="title" center accessibilityRole="header">
              Which parts?
            </Txt>
            <Txt variant="caption" center>
              {choice === 'weak' ? 'Tap the ones you forgot.' : 'Tap the shaky ones.'} The rest count as Solid.
            </Txt>
          </Rise>
          <Rise delay={80}>
            <Chips
              options={parts.map((p) => ({ key: p.key, label: p.title }))}
              value={null}
              chosen={[...picked]}
              tone={ratingHue[choice]}
              onChange={(key) => {
                if (rated) return;
                const next = new Set(picked);
                if (next.has(key)) next.delete(key);
                else next.add(key);
                setPicked(next);
              }}
            />
          </Rise>
        </View>
        ) : (
        <View style={styles.question}>
          <Rise style={styles.askRow}>
            {/* Once the result sheet rises it takes Hudhud; nothing is drawn here then, so there is never a second bird. */}
            {rated ? <View style={{ height: rateBird }} /> : <Bird mood={choice ? 'guide' : 'listening'} size={rateBird} arrive />}
            <Txt variant="title" center accessibilityRole="header">
              How did it go?
            </Txt>
          </Rise>
          {/* With "Stopped early?" under them the tiles sit side by side (compact), so it and its choices fit above
              the pinned Check on a short phone; otherwise the large tiles, one a row. */}
          <RatingTiles
            value={choice}
            onChange={(rating) => !rated && choose(rating)}
            size={points.length > 1 ? 'compact' : 'large'}
            wrap={(tile, index) => (
              <Rise delay={80 + index * 60} style={points.length > 1 ? styles.flex : undefined}>
                {tile}
              </Rise>
            )}
          />
          {points.length > 1 ? (
            <Rise delay={280} style={styles.stop}>
              <Button
                kind="text"
                small
                label={STOP_WORDS.ask}
                accessibilityHint={stopOpen ? 'Counts all of it again' : 'Say where you stopped'}
                onPress={toggleStop}
                style={styles.stopAsk}
              />
              {stopOpen ? (
                <View style={styles.stopBody}>
                  <Txt variant="caption" center>
                    {stop !== null ? `${stopSummary(task, stop)}.` : STOP_WORDS.where}
                  </Txt>
                  {/* The last stop point is all of it: not a choice here. */}
                  <Chips options={points.slice(0, -1).map((p) => ({ key: p.upTo, label: stopLabel(task, p) }))} value={stop} onChange={chooseStop} tone={tone} />
                </View>
              ) : null}
            </Rise>
          ) : null}
        </View>
        )}
      </ScrollView>

      {step === 'read' && player.queue ? (
        <View style={styles.player}>
          <PlayerCard player={player} />
        </View>
      ) : null}
      {rated ? (
        <ResultSheet
          words={notYet ? NOT_YET : RESULT[rated.rating]}
          rating={rated.rating}
          earned={rated.result.earned}
          note={timerNote ? TIMER_NOTE : null}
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
                {/* No play symbol: beside Hudhud and Lock in, "Start timer" needs the room on an SE. */}
                <Button label={startLabel(paceSure)} accessibilityHint="Starts the timer" onPress={timer.start} feedback={feel.start} style={styles.flex} />
              </View>
              <Button kind="text" small label="Skip timer" accessibilityHint="Rate it without timing" onPress={toRate} style={styles.skipTimer} />
            </>
          ) : step === 'parts' ? (
            <View style={styles.actions}>
              <Button kind="outline" label="All of it" disabled={busy} onPress={() => complete(true)} feedback={feel.hush} />
              <Button label="Save" disabled={picked.size === 0} busy={busy} onPress={() => complete(false)} feedback={feel.hush} style={styles.flex} />
            </View>
          ) : (
            <Button
              label="Check"
              disabled={!choice}
              busy={busy}
              onPress={() => (offersParts(recited, choice) ? setStep('parts') : complete())}
              feedback={offersParts(recited, choice) ? feel.press : feel.hush}
            />
          )}
        </View>
      )}
      <WhySheet task={whyOpen ? task : null} onClose={() => setWhyOpen(false)} />
      <AyahSheet
        ayah={held}
        translation={readerPrefs().translation}
        saved={held !== null && isBookmarked(marks, held)}
        highlight={held !== null ? (highlightMap(marks).get(held) ?? null) : null}
        onClose={() => setHeld(null)}
        onSave={() => held !== null && void toggleBookmark(held)}
        onHighlight={(c) => {
          if (held !== null) void setHighlight(held, c);
          setHeld(null);
        }}
        onPlay={() => {
          if (held === null) return;
          play(held, stretches[stretches.length - 1].end, readerPrefs().reciter);
          setHeld(null);
        }}
        onRepeat={() => {
          if (held === null) return;
          play(held, held, readerPrefs().reciter, LISTEN_TIMES);
          setHeld(null);
        }}
        onLibrary={() => {
          setHeld(null);
          router.push('/mushaf-settings');
        }}
      />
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
  note,
}: {
  words: { title: string; line: string };
  /** One quiet line under the result (the timer's, after an untimed recitation), or null. */
  note?: string | null;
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
      <View style={styles.sheetHead} accessible accessibilityRole="alert" accessibilityLabel={`${words.title} Plus ${earned} noor. ${words.line}${note ? ` ${note}` : ''}`}>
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
          {note ? <Txt variant="caption">{note}</Txt> : null}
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
  mushaf: { marginTop: space.xs },
  headBlock: { gap: space.s },
  lessonCard: { borderRadius: radius.tile, borderWidth: outline, borderColor: color.hairline, overflow: 'hidden', marginTop: space.s },
  cardBody: { padding: space.l, gap: space.m },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  lineNo: { width: 14, textAlign: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.s },
  meta: { flexGrow: 1, flexShrink: 0 },
  section: { gap: space.m, marginTop: space.s },
  watchHead: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  question: { flex: 1, gap: space.xl, paddingTop: space.s },
  askRow: { alignItems: 'center', gap: space.s, paddingHorizontal: space.l },
  stop: { gap: space.m },
  stopAsk: { alignSelf: 'center' },
  stopBody: { gap: space.m },
  footBird: { marginVertical: -10 },
  player: { paddingHorizontal: margin.screen - 6, paddingBottom: space.xs },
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
