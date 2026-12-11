import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useLocalSearchParams, useNavigation } from 'expo-router';
import { router } from '@/lib/router';
import { SymbolView } from 'expo-symbols';
import { type ComponentRef, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useActiveClock } from '@/components/active-clock';
import { useTimerGuard } from '@/components/timer-guard';
import { Rise } from '@/components/motion';
import { AskFlow, useNextAsk } from '@/components/asks';
import { surahOfAyah } from '@/data/quran';
import { thePrint } from '@/data/mushafs';
import { clockText, heldClock, IDLE_CLOCK, spokenClock } from '@/lib/clock';
import { joinSpoken, mergeRanges, noorText, pageRefOf, unbroken } from '@/lib/labels';
import type { Ask } from '@/lib/asks';
import { offersParts, partsOf, ratingsFor } from '@/lib/rate-parts';
import { passageOutlook } from '@/lib/plan';
import { stepLine } from '@/lib/goal-words';
import type { GoalStep } from '@/lib/goals';
import { goalStepToSay, otherTasksDone, returnLine, showsTimerNote, TIMER_NOTE, timedKindOf } from '@/lib/shown';
import { ProgressBar } from '@/ui/stats';
import { offersStop, STOP_WORDS, stopLabel, stoppedTask, stopPoints, stopSummary } from '@/lib/stopped';
import { type Confidence, dayKey } from '@/lib/strength';
import { isRefusal, type TaskResult, useStore } from '@/state/store';
import { Bolt } from '@/ui/art';
import { Bird, BirdStage, useBird, useBirdEvent, useBirdQuiet } from '@/ui/bird';
import { DoMore } from '@/ui/do-more';
import { finishLine, finishOnSheet, type Moment, type MomentFacts, nextMoment } from '@/lib/moments';
import { Button, feel, IconButton, Lipped } from '@/ui/core';
import { LessonBar } from '@/ui/data';
import { FreezeMoment, GoalMoment, LevelUpMoment, StreakMoment } from '@/ui/moments';
import { play, playStretches, stop as stopAudio, usePlayer } from '@/lib/ayah-player';
import { qcfPageOf } from '@/lib/qcf';
import { highlightMap, isBookmarked } from '@/lib/marks';
import { readerPrefs } from '@/lib/mushaf-place';
import { MushafPages } from '@/ui/mushaf-page';
import { TaskMeaning } from '@/ui/task-meaning';
import { AyahSheet } from '@/ui/ayah-sheet';
import { PlayerBar, PlayerCard } from '@/ui/player-card';
import { useAnnounce } from '@/ui/states';
import { Chips } from '@/ui/social';
import { actionMenu } from '@/ui/action-menu';
import { WhySheet } from '@/ui/why-sheet';
import { SkipAllSheet, skipLabel } from '@/ui/skip-flow';
import { backToToday } from '@/components/today-handoff';
import { whyTitle } from '@/lib/why';
import { refusalLine } from '@/lib/completion';
import { heardStretches, lookOf, mainRanges, mainTitle, thenLine } from '@/ui/task-look';
import { color, control, hue, icon, margin, radius, ratingHue, space, stroke, useLines } from '@/ui/tokens';
import { RatingChoices } from '@/ui/rating-choice';
import { face, Txt } from '@/ui/type';
import { SegmentedControl } from '@/ui/controls';

const KEEP_AWAKE_TAG = 'hifz-recite-timer';
/** New lines are played each ayah this many times (the player bar), as is Repeat in the ayah's sheet. */
const LISTEN_TIMES = 3;

/** Arriving from a Lock in session the passage has already been recited, so the lesson opens on the question. */
const fromFocusParam = (reps?: string) => reps !== undefined && Number.isFinite(Number(reps));
/** What the result sheet says, by rating. Warm whichever way it went. */
const RESULT: Record<Confidence, { title: string; line: string }> = {
  solid: { title: 'Solid.', line: 'Holding well.' },
  shaky: { title: 'Kept.', line: 'Back again soon.' },
  weak: { title: 'Noted.', line: 'Back sooner. It gets easier.' },
};
/** Material that was by heart and came back into review with this recitation, in one line, or null. */
const backInReview = (result: TaskResult): string | null =>
  result.leftByHeart.length
    ? `${result.leftByHeart[0]}${result.leftByHeart.length > 1 ? ` and ${result.leftByHeart.length - 1} more` : ''} is back in review.`
    : null;
/** New lines rated Forgot are not memorized yet: they come back tomorrow to learn, so nothing here says they were kept. */
const NOT_YET = { title: 'Not yet.', line: 'Back tomorrow to learn.' };

/**
 * Reciting one task, in the reference's lesson form: close, the day's progress
 * and the bolt across the top; the kind and passage in two lines (⋯ for Skip for today, Why this?, Open in
 * mushaf), its mushaf pages or their meaning (translation, tafsir), the player bar, and Begin (the timer) with
 * Done already beside it (recited away from the timer: straight to the rating, untimed, so no pace sample);
 * then "How was your recitation?": the three ratings as full-width cards (ui/rating-choice, none chosen first), Hudhud
 * answering the one chosen, Continue pinned with "I stopped early" under it. Back (the labelled pill, Android's back)
 * steps from the rating to the passage, the timer paused as it was and nothing saved. Then a result sheet rises tinted by the
 * rating (the task's one confirmation, which on the day's last task says the plan is done: lib/moments),
 * then a goal, level, streak or freeze moment when one happened, then at most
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
export type RecitePreview = { step?: 'rate' | 'parts'; choice?: Confidence; rated?: TaskResult; note?: boolean; stop?: number | null; /** A refusal line already said (dev/recite: lib/completion `refusalLine`). */ failed?: string };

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
  const { plan, completeTask, dataGeneration, snapshot, settings, agenda, log, now, freezes, maxFreezes, skipTask, skipMissesDay, pace, motiveHints, markTimerNoted, feedback } = useStore();
  const nextAsk = useNextAsk();
  const lines = useLines();
  // Captured once, so a rollover or rebuild while this screen is open cannot swap or remove it.
  // Never a task already done: a screen opened (or mounted again) on a saved task offered it again (device check
  // 2026-12-03: Recite came back on the task just saved, and a second Save recorded it twice).
  const [task] = useState(() => plan.find((t) => t.id === taskId && !t.done));
  // The data this screen was opened on: a restore or Start over meanwhile refuses the save (lib/completion).
  const [generation] = useState(dataGeneration);
  // Read once as the screen opens, against what the reciter knew before this recitation.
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
  // The body scrolls; opening "Stopped early?" brings its choices into view above the pinned Save.
  const body = useRef<ComponentRef<typeof ScrollView>>(null);
  const points = useMemo(() => (task && offersStop(task) ? stopPoints(task) : []), [task]);
  const credited = useMemo(() => (task && stop !== null ? (stoppedTask(task, stop, snapshot) ?? task) : task), [task, stop, snapshot]);
  // "Timing helps the plan learn your pace.", decided once as the result sheet rises.
  const [timerNote, setTimerNote] = useState(preview?.note === true);
  const [rated, setRated] = useState<{ rating: Confidence; result: TaskResult } | null>(
    preview?.rated && preview.choice ? { rating: preview.choice, result: preview.rated } : null,
  );
  // Below Solid: the day it comes back, from the plan's outlook as the store has it after the recitation (the juz path's dates).
  const backLine = useMemo(
    () => (rated && rated.rating !== 'solid' && credited && !preview ? returnLine(passageOutlook(snapshot, settings, now, agenda), credited.ranges, dayKey(now)) : null),
    [rated, credited, preview, snapshot, settings, now, agenda],
  );
  const [busy, setBusy] = useState(false);
  // Why nothing was saved, said under the button (lib/completion `refusalLine`): never a silent return.
  const [failed, setFailed] = useState<string | null>(preview?.failed ?? null);
  useAnnounce(failed);
  // What follows the result sheet, one screen at a time, and where to go afterwards.
  const [after, setAfter] = useState<{ step: Moment; next: string | null } | { step: 'ask'; ask: Ask; next: string | null } | null>(null);
  // Arriving from a Lock in session, the recitation began when the session did.
  const [openedAt] = useState(() => {
    const from = Number(started);
    return Number.isFinite(from) && from > 0 && from <= Date.now() ? from : Date.now();
  });
  // The recitation timer: the reciter starts it on purpose; it counts active time only. A Lock in
  // session hands on its own active time, paused, so the rating reads the same measurement.
  const timer = useActiveClock(fromFocusParam(reps) ? heldClock(openedAt, Number(active) || 0) : IDLE_CLOCK);
  const timing = timer.state !== 'idle';
  // Close (or any exit) with time on the timer asks first; after the rating is saved nothing asks.
  const release = useTimerGuard(timer.clock, !rated && !preview, 'This recitation is saved only once you rate it.');
  // Swiping back leaves like Close does (the guard asks once the timer holds time); after the rating, the moments lead out.
  const navigation = useNavigation();
  useEffect(() => navigation.setOptions({ gestureEnabled: !rated }), [navigation, rated]);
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
  const saved = useRef(false);
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  // Hudhud on the rating step: a share of the height with a cap, so Forgot stays above the footer on the
  // smallest phone; at large text the words take his room (Q-048).
  const rateBird = fontScale > RATE_BIRD_FONT ? 0 : Math.min(RATE_BIRD, Math.round(height * RATE_BIRD_SHARE));
  const player = usePlayer();
  const { marks, toggleBookmark, setHighlight } = useStore();
  const [held, setHeld] = useState<number | null>(null);
  // The reading step's middle: the mushaf pages, or the ayahs' meaning (translation and tafsir) before memorizing.
  const [view, setView] = useState<'mushaf' | 'meaning'>('mushaf');
  const openTafsir = (ayah: number) => router.push({ pathname: '/tafsir', params: { ayah: String(ayah) } });
  // Whatever was left playing elsewhere (the reader, another task) stops as the screen opens: Play here is this task's.
  useEffect(() => {
    if (!preview) stopAudio();
  }, [preview]);
  const [whyOpen, setWhyOpen] = useState(false);
  const bird = useBird();
  // Done (the timer's) or Done already (no timer: nothing started, so no pace sample) to the question.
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
  // Read once, as the screen opens: is this the day's last task? Its result sheet then says the plan is complete (lib/moments).
  const [lastOfDay] = useState(() => plan.filter((t) => !t.done).length <= 1);
  // An extra ("Do more") comes after the day was already done: it is a task's finish, never the day's again.
  const dayFinish = lastOfDay && !task?.extra;
  // The day's finish, on the sheet itself: Hudhud's day-done pose (a Forgot keeps his comfort).
  useBirdEvent(rated && dayFinish && rated.rating !== 'weak' ? 'dayDone' : null);
  const [asking, setAsking] = useState(false);
  // Android's back on the rating (or "Which parts?") steps back as the chevron does, saving nothing;
  // on the passage it leaves the screen (the timer guard asks first when time is on the timer).
  const backSteps = step !== 'read' && !rated;
  useEffect(() => {
    if (!backSteps) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setStep((s) => (s === 'parts' ? 'rate' : 'read'));
      return true;
    });
    return () => sub.remove();
  }, [backSteps]);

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
  // The skip Today's card and sheet make (ui/skip-flow): checked, and on success back on Today with its Undo for this task.
  const skipNow = async () => {
    setFailed(null);
    let ok = false;
    try {
      ok = await skipTask(task.id);
    } catch {
      ok = false;
    }
    if (!ok) {
      feel.error();
      setFailed('Not saved. Try again.');
      return;
    }
    release();
    backToToday({ skipped: task.id, extra: !!task.extra });
  };
  const skip = () => {
    if (skipMissesDay(task.id)) setAsking(true);
    else void skipNow();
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
    // Closed again, the whole task counts. Opened, its choices scroll into view once laid out (the
    // `onLayout` below): scrolling before they existed left them under the fold, so the tap seemed to do nothing.
    if (stopOpen) setStop(null);
    setStopOpen(!stopOpen);
    setPicked(new Set());
  };

  // `wholeTask`: "All of it" on the parts step, or no parts step at all.
  const complete = async (wholeTask = true) => {
    if (!choice || lock.current) return;
    lock.current = true;
    setBusy(true);
    setFailed(null);
    try {
      // Timed: its active seconds are a pace sample. Not timed: recorded as usual, no sample.
      const seconds = timer.clock.started ? timer.read() / 1000 : null;
      const rated = wholeTask ? { rating: choice, parts: null } : ratingsFor(parts, picked, choice);
      // The task as this screen showed it, and the data it was shown from (lib/completion, PLAN §7.6).
      const result = await completeTask(task, rated.rating, timer.clock.started || openedAt, seconds, rated.parts, stop, generation);
      if (isRefusal(result)) {
        const line = refusalLine(result.refused);
        if (line) setFailed(line);
      } else {
        // One piece of feedback: the day's on its last task, else the rating's.
        if (dayFinish) feel.day();
        else feel.rated(choice);
        const note = showsTimerNote({ timed: seconds !== null, sure: paceSure, notedOn: motiveHints.timerNoted, today: dayKey(now), timerOff: !feedback.timer });
        setTimerNote(note);
        if (note) void markTimerNoted();
        setRated({ rating: choice, result });
        if (!dayFinish || choice === 'weak') bird.react(choice === 'weak' ? 'forgot' : choice);
        // Saved: the lock stays, so a second tap during the result sheet's rise finds the task done and is ignored,
        // never sent back with a refusal that leaves the screen before the result (Q-065).
        saved.current = true;
      }
    } catch {
      feel.error();
      setFailed('Not saved. Try again.');
    } finally {
      if (!saved.current) lock.current = false;
      setBusy(false);
    }
  };

  const leave = (nextId: string | null) => (nextId ? router.replace({ pathname: '/recite', params: { task: nextId } }) : router.back());

  // What follows the result sheet (lib/moments): a goal met, a new level, the streak and a freeze, each
  // only when it happened. The day's finish is said on the sheet itself.
  const facts: MomentFacts | null = rated
    ? {
        dayFinish,
        goalsMet: rated.result.goalsMet.length,
        levelUp: rated.result.levelAfter.level > rated.result.levelBefore.level,
        streakGrew: rated.result.streakGrew,
        freezeEarned: rated.result.freezeEarned,
      }
    : null;
  // What the sheet says: the rating's words (or the day it comes back), and on the day's last task "Plan complete" once before them.
  const ratedWords = (rating: Confidence) => {
    const base = notYet ? NOT_YET : backLine ? { title: RESULT[rating].title, line: rating === 'weak' ? `${backLine} It gets easier.` : backLine } : RESULT[rating];
    return facts && finishOnSheet(facts) ? { title: base.title, line: finishLine(base.line) } : base;
  };
  // From the sheet or a moment to the next one; when they are over, a question if the rule allows one now (lib/asks), else on.
  const onward = (from: 'rated' | Moment, next: string | null) => {
    if (!facts) return;
    const moment = nextMoment(from, facts);
    if (moment) return setAfter({ step: moment, next });
    const ask = nextAsk(facts.streakGrew);
    if (ask) setAfter({ step: 'ask', ask, next });
    else leave(next);
  };

  if (rated && after) {
    const { result } = rated;
    if (after.step === 'ask') return <AskFlow first={after.ask} onDone={() => leave(after.next)} />;
    if (after.step === 'streak') return <StreakMoment streak={result.streak} onDone={() => onward('streak', after.next)} />;
    if (after.step === 'level') {
      return <LevelUpMoment level={result.levelAfter.level} needed={result.levelAfter.needed - result.levelAfter.into} onDone={() => onward('level', after.next)} />;
    }
    if (after.step === 'freeze') return <FreezeMoment held={freezes} max={maxFreezes} onDone={() => onward('freeze', after.next)} />;
    return <GoalMoment titles={result.goalsMet} onDone={() => onward('goal', after.next)} />;
  }

  // The task's stretches, relearning and the new lines after it (`then`) together, in mushaf order.
  const stretches = [...mergeRanges(mainRanges(task)), ...mergeRanges(task.then?.ranges ?? [])].sort((a, b) => a.start - b.start);
  // "Page 562" in the chosen print (lib/labels: a separate reference, never in the title); none without a print.
  const pageRef = pageRefOf(mainRanges(task), thePrint());
  const pageWord = pageRef ? pageRef.charAt(0).toUpperCase() + pageRef.slice(1) : null;
  const minutes = Math.max(1, Math.round(task.minutes ?? 0));
  // New lines are heard each ayah three times, then recited back; review once through.
  // Exactly the stretches shown, in their order: never the ayahs between them (E2).
  const heard = heardStretches(task);
  const listen = () => playStretches(heard, task.kind === 'new' ? LISTEN_TIMES : 1);
  const openMenu = async () => {
    feel.select();
    const picked = await actionMenu([
      { key: 'skip', label: skipLabel(task) },
      { key: 'why', label: whyTitle(task) },
      { key: 'mushaf', label: 'Open in mushaf' },
    ]);
    if (picked === 'skip') skip();
    else if (picked === 'why') setWhyOpen(true);
    else if (picked === 'mushaf') router.push({ pathname: '/mushaf', params: { page: String(qcfPageOf(stretches[0].start)), active: String(stretches[0].start) } });
  };
  const next = plan.find((t) => !t.done && t.id !== task.id && t.kind !== 'rescue');
  const progress = rated ? 1 : step === 'parts' ? 0.8 : step === 'rate' ? 0.6 : 0.25;
  // The day's other tasks as Today counts them: the plan's own, never a logged session or Extra practice (Q-073).
  const others = otherTasksDone(plan, task.id);

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.nav}>
        {backSteps ? (
          // Back a step, said in words beside the chevron: the bare chevron was missed (owner's notes, 2026-12-01).
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={step === 'parts' ? 'Back to the rating' : 'Back to the ayahs'}
            hitSlop={space.xs}
            onPress={() => {
              feel.select();
              setStep(step === 'parts' ? 'rate' : 'read');
            }}
            style={({ pressed }) => [styles.back, { borderColor: lines.hairline }, pressed && styles.backPressed]}>
            <SymbolView accessible={false} name="chevron.left" size={icon.s} weight="semibold" tintColor={color.text} />
            <Txt variant="label" tone="text" maxFontSizeMultiplier={1.3}>
              Back
            </Txt>
          </Pressable>
        ) : (
          <IconButton symbol="xmark" label="Close" onPress={() => router.back()} />
        )}
        <LessonBar value={progress} dots={others} />
        <View style={styles.bolt} accessible accessibilityLabel={recitedToday ? 'Streak kept today' : 'Streak not yet kept today'}>
          <Bolt size={24} lit={recitedToday || !!rated} />
        </View>
      </View>
      <ScrollView ref={body} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {step === 'read' ? (
          <>
        {/* Two lines: the kind and what it covers in the kind's colour, then the page and minutes; the rest behind ⋯. */}
        <Rise style={styles.head}>
          <View style={styles.flex}>
            <Txt variant="voice" tone={tone} style={styles.bold} accessibilityRole="header">
              {look.label} · {unbroken(mainTitle(task))}
            </Txt>
            {thenLine(task) ? (
              <Txt variant="caption" tone="gold" style={styles.bold}>
                {thenLine(task)}
              </Txt>
            ) : null}
            <Txt variant="caption" numberOfLines={1}>
              {[pageWord, `${minutes} min`, fromFocus ? `${repetitions}×` : null].filter(Boolean).join(' · ')}
            </Txt>
          </View>
          <IconButton symbol="ellipsis" label="More" onPress={openMenu} />
        </Rise>

        {/* The mushaf: the task's pages as printed, its ayahs in full ink. Or what they mean: translation and tafsir. */}
        <Rise delay={60} style={styles.views}>
          <SegmentedControl
            options={[
              { value: 'mushaf', label: 'Mushaf' },
              { value: 'meaning', label: 'Meaning' },
            ]}
            value={view}
            onChange={(v) => {
              if (view !== v) setView(v);
            }}
            accessibilityLabel="Show"
          />
        </Rise>
        <Rise delay={100}>
          {view === 'mushaf' ? (
            <MushafPages ranges={stretches} width={width - margin.screen * 2} offline={!!preview} active={player.queue?.ayah ?? held} onHold={setHeld} />
          ) : (
            <TaskMeaning ranges={stretches} translation={readerPrefs().translation} active={player.queue?.ayah ?? held} onTafsir={openTafsir} onHold={setHeld} />
          )}
        </Rise>
          </>
        ) : step === 'parts' && choice ? (
        <View style={styles.question}>
          <Rise style={styles.askRow}>
            {rated || !rateBird ? null : <Bird mood="guide" size={Math.round(rateBird * 0.8)} arrive />}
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
            {/* Hudhud in a fixed box, so changing the rating never moves the page; he answers the rating chosen
                (proud, encouraging, comforting: never let down). Once the result sheet rises it takes him. */}
            {rated || !rateBird ? null : (
              <View style={[styles.birdBox, { width: rateBird, height: rateBird }]}>
                <Bird mood={choice === 'solid' ? 'proud' : choice === 'shaky' ? 'encourage' : choice === 'weak' ? 'comfort' : 'listening'} size={rateBird} arrive />
              </View>
            )}
            <Txt variant="caption" tone={tone} center style={styles.bold} numberOfLines={2}>
              {look.label} · {unbroken(mainTitle(recited))}
            </Txt>
            <Txt variant="heading" center accessibilityRole="header">
              How was your recitation?
            </Txt>
          </Rise>
          <Rise delay={80}>
            <RatingChoices value={choice} onChange={(rating) => !rated && choose(rating)} disabled={!!rated} />
          </Rise>
          {points.length > 1 && stopOpen ? (
            <View style={styles.stopBody} onLayout={preview ? undefined : () => body.current?.scrollToEnd({ animated: true })}>
              <Txt variant="caption" center>
                {stop !== null ? `${stopSummary(task, stop)}.` : STOP_WORDS.where}
              </Txt>
              {/* The last stop point is all of it: not a choice here. */}
              <Chips options={points.slice(0, -1).map((p) => ({ key: p.upTo, label: stopLabel(task, p) }))} value={stop} onChange={chooseStop} tone={tone} />
            </View>
          ) : null}
        </View>
        )}
      </ScrollView>

      {/* The slim bar, the card only while something plays. A preview never plays (no network). */}
      {step === 'read' && !rated ? (
        <View style={styles.player}>
          {player.queue ? (
            <PlayerCard player={player} />
          ) : (
            <PlayerBar surah={surahOfAyah(stretches[0].start).n} playLabel="Play these ayahs" onPlay={preview ? () => {} : listen} />
          )}
        </View>
      ) : null}
      {rated ? (
        <ResultSheet
          words={ratedWords(rated.rating)}
          rating={rated.rating}
          earned={rated.result.earned}
          note={[timerNote ? TIMER_NOTE : null, backInReview(rated.result)].filter(Boolean).join(' ') || null}
          goal={goalStepToSay(rated.result.goalSteps)}
          nextTitle={next?.title ?? null}
          more={facts && finishOnSheet(facts) ? <DoMore kind="text" onAdded={(id) => onward('rated', id)} /> : null}
          onNext={() => onward('rated', next ? next.id : null)}
          onDone={() => onward('rated', null)}
          bottom={insets.bottom}
          bird={Math.round(width * 0.32)}
        />
      ) : (
        <View style={[styles.footer, { paddingBottom: insets.bottom + space.xs }]}>
          {failed ? (
            <Txt variant="caption" tone="coral" center accessibilityRole="alert">
              {failed}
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
                faceStyle={[styles.control, { borderColor: lines.hairline }]}>
                <SymbolView accessible={false} name={timer.state === 'paused' ? 'play.fill' : 'pause.fill'} size={icon.m} weight="semibold" tintColor={color.text} />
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
            <View style={styles.actions}>
              {/* Begin starts the timer; with "Time my recitations" off (Settings) it is Done, straight to the rating.
                  Done already: recited away from the timer, to the rating untimed (no pace sample). */}
              {feedback.timer ? (
                <>
                  <Button kind="go" tone={tone} label="Begin" accessibilityHint="Starts the timer" onPress={timer.start} feedback={feel.start} style={styles.flex} />
                  <Button kind="text" small label="Done already" accessibilityHint="Rate it without the timer" onPress={toRate} feedback={feel.done} />
                </>
              ) : (
                <Button kind="go" tone={tone} label="Done" accessibilityHint="Rate how it went" onPress={toRate} feedback={feel.done} style={styles.flex} />
              )}
            </View>
          ) : step === 'parts' ? (
            <View style={styles.actions}>
              <Button kind="outline" label="All of it" disabled={busy} onPress={() => complete(true)} feedback={feel.hush} />
              <Button label="Save" disabled={picked.size === 0} busy={busy} onPress={() => complete(false)} feedback={feel.hush} style={styles.flex} />
            </View>
          ) : (
            <>
              <Button
                label={offersParts(recited, choice) ? 'Continue' : 'Save'}
                disabled={!choice}
                busy={busy}
                onPress={() => (busy ? undefined : offersParts(recited, choice) ? setStep('parts') : complete())}
                feedback={offersParts(recited, choice) ? feel.press : feel.hush}
              />
              {/* A toggle: closing it again counts the whole task. Its stop points open above, under the cards. */}
              {points.length > 1 ? (
                <Button
                  kind="text"
                  label={stopOpen ? 'Count all of it' : 'I stopped early'}
                  accessibilityHint={stopOpen ? 'Counts all of it again' : 'Say where you stopped'}
                  onPress={toggleStop}
                />
              ) : null}
            </>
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
          playStretches(heard, 1, held);
          setHeld(null);
        }}
        onRepeat={() => {
          if (held === null) return;
          play(held, held, LISTEN_TIMES);
          setHeld(null);
        }}
        onTafsir={() => {
          if (held === null) return;
          const at = held;
          setHeld(null);
          openTafsir(at);
        }}
      />
      <SkipAllSheet
        visible={asking}
        onClose={() => setAsking(false)}
        onKeep={() => setAsking(false)}
        onSkip={() => {
          setAsking(false);
          void skipNow();
        }}
      />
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
  goal,
  more,
}: {
  words: { title: string; line: string };
  /** Under the buttons on the day's last task: Extra practice (ui/do-more), or null. */
  more?: ReactNode;
  /** A dated goal this recitation moved and did not finish (lib/shown `goalStepToSay`): its count, with a bar filling from where it was. */
  goal?: GoalStep | null;
  /** One quiet line under the result (the timer's, after an untimed recitation), or null. */
  note?: string | null;
  bird: number;
  bottom: number;
  rating: Confidence;
  /** The noor earned, said here only (lib/moments). */
  earned: number;
  nextTitle: string | null;
  onNext: () => void;
  onDone: () => void;
}) {
  const ramp = hue[ratingHue[rating]];
  const said = joinSpoken([words.title, `Plus ${earned} Noor`, words.line, note, goal ? `Your goal, ${stepLine(goal)}` : null]);
  // The result arrives without moving focus: iOS speaks neither a live region nor the alert role, so it is announced.
  useAnnounce(said);
  return (
    <Rise distance={60} style={[styles.sheet, { backgroundColor: ramp.wash, paddingBottom: bottom + space.s }]}>
      <View style={styles.sheetHead} accessible accessibilityRole="alert" accessibilityLabel={said}>
        <Bird mood={rating === 'solid' ? 'celebrate' : rating === 'shaky' ? 'encourage' : 'comfort'} size={bird} priority={1} arrive from="above" style={[styles.sheetBird, { marginTop: -bird * 0.55 }]} />
        <View style={styles.flex}>
          <View style={styles.sheetTitleRow}>
            <Txt variant="title" style={{ color: ramp.text }}>
              {words.title}
            </Txt>
            <Txt variant="label" style={[styles.bold, { color: hue.gold.text }]}>
              {noorText(earned, true)}
            </Txt>
          </View>
          <Txt variant="caption" tone="text">
            {words.line}
          </Txt>
          {note ? <Txt variant="caption">{note}</Txt> : null}
        </View>
      </View>
      {goal ? (
        <View style={styles.goalStep} accessible={false}>
          <Txt variant="caption" tone="text">
            {stepLine(goal)}
          </Txt>
          <ProgressBar tone="gold" value={goal.after.kept / Math.max(1, goal.after.total)} from={goal.before.kept / Math.max(1, goal.before.total)} />
        </View>
      ) : null}
      <View style={styles.actions}>
        {nextTitle ? <Button kind="outline" label="Done for now" onPress={onDone} /> : null}
        <Button kind="go" tone={ratingHue[rating] === 'sand' ? 'gold' : ratingHue[rating]} label="Continue" onPress={nextTitle ? onNext : onDone} style={styles.flex} />
      </View>
      {more}
    </Rise>
  );
}

/** Hudhud's box on the rating step: fixed, so a change of rating (and of his pose) never shifts the page. */
const RATE_BIRD = 112;
/** His share of the window's height (667-pt SE: 80) and the text size above which he is not drawn. */
const RATE_BIRD_SHARE = 0.12;
const RATE_BIRD_FONT = 1.3;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  nav: { height: 52, paddingHorizontal: margin.screen - 6, flexDirection: 'row', alignItems: 'center', gap: space.s },
  bolt: { width: 36, alignItems: 'center' },
  flex: { flex: 1 },
  bold: { fontFamily: face.bold },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl, gap: space.l },
  wide: { alignSelf: 'stretch' },
  body: { paddingHorizontal: margin.screen, paddingBottom: space.xl, gap: space.l },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.s },
  views: { marginTop: -space.s },
  question: { flex: 1, gap: space.l, marginHorizontal: space.xl - margin.screen },
  askRow: { alignItems: 'center', gap: space.xs },
  birdBox: { alignItems: 'center', justifyContent: 'flex-end', marginBottom: space.xs },
  back: { minHeight: control.minTouch, flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingLeft: space.s, paddingRight: space.m, borderRadius: radius.full, borderWidth: stroke.hair, backgroundColor: color.raised },
  backPressed: { backgroundColor: color.surface },
  stopBody: { gap: space.m },
  player: { paddingHorizontal: margin.screen - 6, paddingBottom: space.xs },
  control: { width: control.primary, height: control.primary, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', borderWidth: stroke.strong },
  clockBox: { minWidth: 92, alignItems: 'center' },
  clock: { fontSize: 34, lineHeight: 38, letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
  sheetBird: { marginBottom: -8 },
  footer: { paddingHorizontal: margin.screen, paddingBottom: space.m, paddingTop: space.s, gap: space.s },
  sheet: { borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingHorizontal: margin.screen, paddingTop: space.l, paddingBottom: space.xl, gap: space.l },
  sheetHead: { flexDirection: 'row', alignItems: 'flex-end', gap: space.m },
  goalStep: { gap: space.xs },
  sheetTitleRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.s },
});
