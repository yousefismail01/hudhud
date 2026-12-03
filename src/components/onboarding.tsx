import { WEEK_ORDER } from '@/lib/calendar';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Animated, BackHandler, Easing, ScrollView, StyleSheet, useAnimatedValue, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { THE_PRINT } from '@/data/mushafs';
import { Rise, useReducedMotion } from '@/components/motion';
import {
  type Answer,
  AnswerGrid,
  Building,
  ProgressChart,
  Question,
  TopBar,
} from '@/components/onboarding-parts';
import { Cell, FadingScroll, PillRow } from '@/ui/controls';
import { HowWell, JuzPickGrid, MEMORIZED_LINE, MemorizedPicker, type PickKind, pickerStyles, REVIEW_DAYS, type Reviewed } from '@/components/memorized-picker';
import { allKnown, knownByJuz, knownPassages, knownShare, partlyKnown, withKnown, withSections } from '@/lib/memorized';
import { PlanPreview } from '@/components/plan-preview';
import { juzRange, surahRange, TOTAL_AYAHS } from '@/data/quran';
import { titleOfRanges } from '@/lib/labels';
import { amountWord, type KhatmPace, khatmOutlook, NO_KHATM, READ_SECONDS_PER_LINE, shortDate, startKhatm } from '@/lib/khatm';
import { type KnownPart, partRanges, rowsForParts } from '@/lib/parts';
import { newOutlook } from '@/lib/attendance';
import { DEFAULT_SETTINGS, finishWindow, type Goal, type PlanSettings, projectCurve } from '@/lib/plan';
import { finishRow } from '@/components/plan-summary';
import { measureRanges } from '@/lib/ranges';
import { emptySnapshot, withRows } from '@/lib/snapshot';
import { type Confidence, DAY_MS, dayKey } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Bird, BirdStage } from '@/ui/bird';
import { Button, Wash } from '@/ui/core';
import { Front } from '@/ui/intro';
import { PacePicker } from '@/ui/khatm-pace';
import { goalArt } from '@/ui/onboarding-art';
import { Sheet } from '@/ui/sheet';
import { color, margin, motion, radius, readHue, space, useLines } from '@/ui/tokens';
import { Txt } from '@/ui/type';
import { useAnnounce } from '@/ui/states';

/**
 * The opening flow, kept to what the first day's plan cannot be built without:
 * the front page, what they want, what they have memorized and how well they
 * hold it, when they can recite, then the plan being built and shown. Built
 * from the reference's onboarding (#2–#27): answer tiles in a two-column grid,
 * pill rows, a pale Continue until something is chosen.
 *
 * Everything else has a default and a place in Settings (the order, the print,
 * the focus, what matters, a finish date: the summary's "Adjust"), or is asked
 * when it matters: reminders and a profile after a recitation (lib/asks), by
 * heart on Today, a khatm beside hifz from You.
 */
type Step = 'front' | 'goal' | 'goalJuz' | 'khatmPace' | 'memorized' | 'strength' | 'schedule' | 'building' | 'summary';

/** The goal question's answers: the hifz goals, and reading the whole Quran (a khatm) with no hifz. */
type GoalAnswer = Goal | 'read';
const GOALS: Answer<GoalAnswer>[] = [
  { value: 'all', label: 'Memorize the Quran', hint: 'New or continuing', art: goalArt.all },
  { value: 'parts', label: 'Memorize certain juz', hint: 'New or continuing', art: goalArt.parts },
  { value: 'keep', label: 'Keep what I know', hint: 'Review only', art: goalArt.keep },
  // A mushaf with an arrow setting out from its first pages: reading cover to cover.
  { value: 'read', label: 'Read it through', hint: 'A khatm', art: goalArt.read },
];
const TARGETS: { value: number; label: string; hint?: string }[] = [
  { value: 0, label: 'No finish date' },
  { value: 1, label: 'In 1 year', hint: 'Intensive' },
  { value: 2, label: 'In 2 years' },
  { value: 3, label: 'In 3 years' },
  { value: 5, label: 'In 5 years' },
  { value: 10, label: 'In 10 years' },
];
const MINUTES = [15, 30, 45, 60, 90];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/**
 * How far along the bar is on each question: fixed per step, so an answer that
 * adds or removes later questions never moves it under the finger, and it only
 * ever grows along either flow (memorizing: goal, juz, memorized, how well,
 * schedule; reading: goal, pace, schedule).
 */
const PLACE: Partial<Record<Step, number>> = { goal: 1 / 6, goalJuz: 2 / 6, khatmPace: 3 / 6, memorized: 3 / 6, strength: 4 / 6, schedule: 5 / 6 };

function toggled<V>(set: ReadonlySet<V>, value: V): Set<V> {
  const next = new Set(set);
  if (!next.delete(value)) next.add(value);
  return next;
}

/** A Madinah-page measure of size, said in juz: the quantity, never a target. */
function juzWord(pages: number): string {
  const juz = pages / (604 / 30);
  return juz < 0.95 ? `${Math.max(0.1, Math.round(juz * 10) / 10)} juz` : `${Math.round(juz * 10) / 10} juz`;
}

/** Each step slides in from the side it came from; under Reduce Motion it simply appears. */
function Slide({ id, forward, children }: { id: string; forward: boolean; children: ReactNode }) {
  const value = useAnimatedValue(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) {
      value.setValue(1);
      return;
    }
    value.setValue(0);
    Animated.timing(value, { toValue: 1, duration: motion.step, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [id, value, reduced]);
  return (
    <Animated.View
      style={[
        styles.flex,
        { opacity: value, transform: [{ translateX: value.interpolate({ inputRange: [0, 1], outputRange: [forward ? 36 : -36, 0] }) }] },
      ]}>
      {children}
    </Animated.View>
  );
}

export function Onboarding() {
  return (
    <BirdStage>
      <Flow />
    </BirdStage>
  );
}

function Flow() {
  const lines = useLines();
  const { width, height } = useWindowDimensions();
  const { finishOnboarding } = useStore();
  const [now] = useState(() => Date.now());
  const [step, setStep] = useState<Step>('front');
  const [forwards, setForwards] = useState(true);
  // The goal starts with nothing chosen, so Continue stays pale until one is.
  const [goalChosen, setGoalChosen] = useState(false);
  // What they know, ayah by ayah: the one record both the juz and the surah views read and write (lib/memorized).
  const [known, setKnown] = useState<Uint8Array>(() => new Uint8Array(TOTAL_AYAHS + 1));
  const [strengths, setStrengths] = useState<Record<string, Confidence>>({});
  const [reviews, setReviews] = useState<Record<string, Reviewed>>({});
  const [goalJuz, setGoalJuz] = useState<ReadonlySet<number>>(new Set());
  const [settings, setSettings] = useState<PlanSettings>(DEFAULT_SETTINGS);
  // The finish date, set from the summary's "Adjust" (null: never opened, the plan's own projection).
  const [targetYears, setTargetYears] = useState<number | null>(null);
  const [targetOpen, setTargetOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  // Reading the whole Quran (a khatm) with no hifz: the goal question's fourth answer.
  const [readingOnly, setReadingOnly] = useState(false);
  const [khatmPace, setKhatmPace] = useState<KhatmPace | null>(null);
  const today = dayKey(now);
  // The height the answers have on a question page, measured, so two rows of tiles fit above Continue.
  const [bodyHeight, setBodyHeight] = useState(0);

  const inner = Math.min(width, 480) - margin.screen * 2;
  const gap = space.s;
  const fit = (columns: number) => Math.floor((inner - gap * (columns - 1)) / columns);
  const tileWidth = Math.floor((inner - space.m) / 2);
  const tileHeight = Math.max(150, Math.min(Math.round(tileWidth * 1.3), Math.floor(((bodyHeight || height * 0.5) - space.m) / 2)));
  /** Hudhud beside a question: about a third of the screen, never icon-sized. */
  const questionBird = Math.round(Math.min(width, 480) * 0.3);
  const keeping = settings.goal === 'keep' && !readingOnly;

  // Each juz they know all or some of is a part they rate on its own.
  const picked = useMemo(() => {
    if (readingOnly) return [];
    return knownByJuz(known).map(({ juz, ranges, whole }) => ({ key: `j${juz}`, label: whole ? `Juz ${juz}` : titleOfRanges(ranges), known: { ranges } }));
  }, [readingOnly, known]);
  const size = useMemo(() => measureRanges(picked.flatMap((part) => partRanges({ ...part.known, confidence: 'solid', reviewedAt: 0 }))), [picked]);
  const hasMemorized = picked.length > 0;
  const strengthOf = (key: string): Confidence => strengths[key] ?? 'solid';
  const reviewOf = (key: string): Reviewed => reviews[key] ?? 'week';

  const parts = useMemo<KnownPart[]>(
    () =>
      picked.map((part) => ({
        ...part.known,
        confidence: strengths[part.key] ?? 'solid',
        reviewedAt: now - REVIEW_DAYS[reviews[part.key] ?? 'week'] * DAY_MS,
      })),
    [picked, strengths, reviews, now],
  );
  const chosen = useMemo<PlanSettings>(
    () => ({
      ...settings,
      goalJuz: [...goalJuz].sort((a, b) => a - b),
      targetAt: settings.goal === 'keep' || readingOnly ? 0 : settings.targetAt,
      // A reader who does no hifz: nothing to memorize or keep, and no hifz plan.
      ...(readingOnly ? { goal: 'keep' as const, hifz: false } : {}),
    }),
    [settings, goalJuz, readingOnly],
  );
  const preview = useMemo(() => withRows(emptySnapshot(), rowsForParts(parts, now)), [parts, now]);
  const curve = useMemo(() => projectCurve(preview, chosen, now), [preview, chosen, now]);
  // No history yet: every active day, with the window from the priors (lib/attendance), said as a range.
  const firstOutlook = useMemo(() => newOutlook(), []);
  const finishSaid = useMemo(() => {
    if (curve.finishAt === null) return null;
    const w = finishWindow(preview, chosen, now, undefined, firstOutlook);
    return finishRow(w.finish, w.firm, now);
  }, [curve.finishAt, preview, chosen, now, firstOutlook]);

  const flow: Step[] = readingOnly
    ? ['front', 'goal', 'khatmPace', 'schedule', 'summary']
    : [
        'front',
        'goal',
        ...(settings.goal === 'parts' ? (['goalJuz'] as Step[]) : []),
        // Everyone memorizing is asked what they know; "Nothing yet" is its answer for a beginner.
        'memorized',
        ...(hasMemorized ? (['strength'] as Step[]) : []),
        'schedule',
        'building',
        'summary',
      ];
  const at = Math.max(0, flow.indexOf(step));
  const go = (to: Step, forward: boolean) => {
    setForwards(forward);
    setStep(to);
  };
  const next = () => go(flow[Math.min(flow.length - 1, at + 1)], true);
  // Going back from the finished plan skips the screen that only builds it.
  const back = () => {
    let to = Math.max(0, at - 1);
    if (flow[to] === 'building') to -= 1;
    go(flow[to], false);
  };
  const progress = PLACE[step];

  // Android's back button walks the flow like the arrow does, and leaves the app only from the front screen.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step === 'front') return false;
      if (step !== 'building' && !saving) back();
      return true;
    });
    return () => subscription.remove();
  });

  const finish = async () => {
    setSaving(true);
    setFailed(false);
    try {
      // What they know and their settings are saved together, so a failure leaves nothing half done.
      await finishOnboarding(chosen, readingOnly ? [] : parts, readingOnly ? khatmPace : null);
    } catch {
      setSaving(false);
      setFailed(true);
    }
  };

  /** A question (reference #4): the bar, Hudhud beside the question, the answers, and Continue, pale until it can be pressed. */
  const question = (ask: string, hint: string | undefined, body: ReactNode, action = 'Continue', disabled = false, note?: string) => (
    <SafeAreaView style={styles.screen}>
      <TopBar onBack={back} progress={progress} />
      <Slide id={step} forward={forwards}>
        <Question question={ask} hint={hint} bird={questionBird} />
        <View style={styles.body} onLayout={(event) => setBodyHeight(event.nativeEvent.layout.height)}>
          {body}
        </View>
        <View style={styles.footer}>
          {note ? (
            <Txt variant="caption" center>
              {note}
            </Txt>
          ) : null}
          <Button label={action} onPress={next} disabled={disabled} />
        </View>
      </Slide>
    </SafeAreaView>
  );
  const grid = <V extends string | number>(answers: Answer<V>[], isOn: (value: V) => boolean, pick: (value: V) => void, multiple = false) => (
    <FadingScroll contentContainerStyle={styles.gridScroll} showsVerticalScrollIndicator={false}>
      <AnswerGrid answers={answers} isOn={isOn} onPick={pick} multiple={multiple} width={inner} height={tileHeight} />
    </FadingScroll>
  );
  const rangeOf = (kind: PickKind, n: number) => (kind === 'juz' ? juzRange(n) : surahRange(n));
  /** The sections a sheet changed; one left alone keeps its ayahs. */
  const setSections = (kind: PickKind, n: number, chosen: ReadonlySet<number>, _every: number, before: ReadonlySet<number>, touched: ReadonlySet<number>) =>
    setKnown((mask) => withSections(mask, rangeOf(kind, n), chosen, before, touched));
  useAnnounce(failed ? 'Not saved. Try again.' : null);
  if (step === 'front') {
    return (
      <Front onStart={next} />
    );
  }

  if (step === 'goal') {
    return question(
      'What brings you here?',
      undefined,
      grid(
        GOALS,
        (value) => goalChosen && (value === 'read' ? readingOnly : !readingOnly && settings.goal === value),
        (goal) => {
          setGoalChosen(true);
          setReadingOnly(goal === 'read');
          if (goal === 'read') return;
          setSettings((current) => ({ ...current, goal }));
        },
      ),
      'Continue',
      !goalChosen,
    );
  }

  if (step === 'goalJuz') {
    return question(
      'Which juz do you want?',
      undefined,
      <JuzPickGrid width={inner} isOn={(juz) => goalJuz.has(juz)} onToggle={(juz) => setGoalJuz((set) => toggled(set, juz))} />,
      'Continue',
      goalJuz.size === 0,
      goalJuz.size ? `${goalJuz.size} juz chosen` : undefined,
    );
  }

  if (step === 'khatmPace') {
    return question(
      'How fast will you read?',
      'Al-Fatihah to An-Nas.',
      <FadingScroll contentContainerStyle={styles.pills} showsVerticalScrollIndicator={false}>
        <PacePicker value={khatmPace} onChange={setKhatmPace} today={today} />
      </FadingScroll>,
      'Continue',
      !khatmPace,
    );
  }

  if (step === 'memorized') {
    const toggleWhole = (kind: PickKind, n: number) => setKnown((mask) => withKnown(mask, [rangeOf(kind, n)], !allKnown(mask, rangeOf(kind, n))));
    return question(
      'What have you memorized?',
      MEMORIZED_LINE,
      <MemorizedPicker
        width={inner}
        whole={(kind, n) => allKnown(known, rangeOf(kind, n))}
        picks={(kind, n) => knownPassages(known, rangeOf(kind, n))}
        onWhole={toggleWhole}
        onSections={setSections}
        shareOf={(kind, n) => knownShare(known, rangeOf(kind, n))}
        partOf={(passage, range) => partlyKnown(known, passage, range)}
        onRange={(range) => setKnown((mask) => withKnown(mask, [range], true))}
        onAll={() => {
          const before = known;
          setKnown((mask) => withKnown(mask, [{ start: 1, end: TOTAL_AYAHS }], true));
          return () => setKnown(before);
        }}
        mushaf={THE_PRINT}
      />,
      // When keeping, the button waits for a choice, so it says Continue rather than offering a disabled "Nothing yet".
      hasMemorized || keeping ? 'Continue' : 'Nothing yet',
      keeping && !hasMemorized,
      hasMemorized
        ? `About ${juzWord(size.pages)} chosen`
        : keeping
          ? 'Choose what you know'
          : undefined,
    );
  }

  if (step === 'strength') {
    const setStrength = (keys: string[], value: Confidence) => setStrengths((current) => ({ ...current, ...Object.fromEntries(keys.map((key) => [key, value])) }));
    const setReview = (keys: string[], value: Reviewed) => setReviews((current) => ({ ...current, ...Object.fromEntries(keys.map((key) => [key, value])) }));
    return question(
      'How well do you hold it?',
      'Forgotten is relearned first.',
      <FadingScroll contentContainerStyle={pickerStyles.ratings} showsVerticalScrollIndicator={false}>
        <HowWell parts={picked} strengthOf={strengthOf} reviewOf={reviewOf} onStrength={setStrength} onReview={setReview} />
      </FadingScroll>,
    );
  }

  if (step === 'schedule') {
    const count = settings.days.filter(Boolean).length;
    const toggleDay = (index: number) =>
      setSettings((current) => {
        const days = current.days.map((on, i) => (i === index ? !on : on));
        return days.some(Boolean) ? { ...current, days } : current;
      });
    const day = fit(7);
    const minute = fit(MINUTES.length);
    return question(
      readingOnly ? 'When will you read?' : 'When will you recite?',
      undefined,
      <ScrollView contentContainerStyle={styles.schedule} showsVerticalScrollIndicator={false}>
        <Txt variant="label" style={styles.sectionTitle}>
          Days
        </Txt>
        <View style={[styles.cells, { gap }]}>
          {/* Monday first (lib/calendar); each day keeps its own index in settings.days (Sunday first). */}
          {WEEK_ORDER.map((index) => {
            const name = WEEKDAYS[index];
            const on = settings.days[index];
            return (
              <Cell
                key={name}
                size={day}
                height={Math.round(day * 1.5)}
                label={name.slice(0, 2)}
                selected={on}
                accessibilityLabel={name}
                // The last day left cannot be turned off, so it takes no press at all rather than giving under the finger and doing nothing.
                disabled={on && count === 1}
                onPress={() => toggleDay(index)}
              />
            );
          })}
        </View>
        <Txt variant="caption">
          {count === 7 ? 'Every day' : count === 1 ? '1 day a week' : `${count} days a week`}
        </Txt>
        {readingOnly ? null : (
        <>
        <Txt variant="label" style={[styles.sectionTitle, styles.sectionGap]}>
          Minutes on those days
        </Txt>
        <View style={[styles.cells, { gap }]}>
          {MINUTES.map((minutes) => (
            <Cell
              key={minutes}
              many={false}
              size={minute}
              label={String(minutes)}
              sub="min"
              selected={settings.minutes === minutes}
              accessibilityLabel={`${minutes} minutes`}
              onPress={() => setSettings((current) => ({ ...current, minutes }))}
            />
          ))}
        </View>
        </>
        )}
      </ScrollView>,
    );
  }

  if (step === 'building') {
    return (
      <SafeAreaView style={[styles.screen, styles.centreScreen]}>
        <Building onDone={next} art={Math.round(width * 0.5)} />
      </SafeAreaView>
    );
  }

  const finishLabel = curve.finishAt ? new Date(curve.finishAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : null;
  const summaryBird = Math.round(width * 0.34);
  // The khatm chosen, as it would go from today on the days chosen.
  const readingPlan = readingOnly && khatmPace ? khatmOutlook(startKhatm(NO_KHATM, khatmPace, today, chosen.days), today, chosen.days) : null;
  return (
    <SafeAreaView style={styles.screen}>
      <TopBar onBack={saving ? undefined : back} />
      <FadingScroll contentContainerStyle={styles.summary} showsVerticalScrollIndicator={false}>
        {/* The plan's header, as the reference's course-list header (#26): a mint wash, an eyebrow, the title, and Hudhud. */}
        <Rise style={styles.summaryHead}>
          <Wash from={color.mintSoftFrom} to={color.mintSoftTo} angle="diagonal" round={radius.card} />
          <View style={styles.summaryWords}>
            <Txt variant="micro" tone="emerald">
              Your plan is ready
            </Txt>
            <Txt variant="voice" accessibilityRole="header" lineBreakStrategyIOS="push-out" style={styles.summaryTitle}>
              {readingOnly
                ? readingPlan?.finish
                  ? `Finish your khatm around ${shortDate(readingPlan.finish, today)}`
                  : 'Read the whole Quran'
                : keeping
                  ? 'Keep what you have, for life'
                  : finishSaid
                    ? finishSaid.title
                    : 'A plan you can grow into'}
            </Txt>
            {!readingOnly && !keeping && finishSaid ? <Txt variant="caption">{finishSaid.detail}</Txt> : null}
            {readingOnly || keeping ? null : (
              // The finish date is the plan's own projection; a date of their own is a tap away, not a question.
              <Button kind="text" small label={settings.targetAt ? 'Change date' : finishLabel ? 'Adjust' : 'Set a date'} accessibilityHint="Set a finish date" onPress={() => setTargetOpen(true)} style={styles.adjust} />
            )}
          </View>
          <Bird mood="proud" size={summaryBird} style={styles.summaryBird} />
        </Rise>
        {readingPlan ? (
          <Rise delay={150}>
            <View style={[styles.readCard, { borderColor: lines.hue[readHue].wash }]} accessible accessibilityLabel={`Reading: about ${amountWord(readingPlan.perDay)} a day${readingPlan.finish ? `, finish around ${shortDate(readingPlan.finish, today)}` : ''}`}>
              <Txt variant="micro" tone={readHue}>
                Reading
              </Txt>
              <Txt variant="label" style={styles.readLine}>
                About {amountWord(readingPlan.perDay)} a day · {Math.max(1, Math.round((readingPlan.perDay * READ_SECONDS_PER_LINE) / 60))} min
              </Txt>
              {readingPlan.finish ? <Txt variant="caption">Khatm by {shortDate(readingPlan.finish, today)}</Txt> : null}
            </View>
          </Rise>
        ) : null}
        {!readingOnly && !keeping && curve.pages.length > 1 && (
          <Rise delay={200}>
            <ProgressChart
              pages={curve.pages}
              startLabel={`Today, ${juzWord(curve.pages[0])}`}
              endLabel={
                finishLabel
                  ? `${finishLabel}, ${juzWord(curve.pages[curve.pages.length - 1])}`
                  : `${juzWord(curve.pages[curve.pages.length - 1])} in 10 years`
              }
            />
          </Rise>
        )}
        {readingOnly ? null : (
          <Rise delay={350}>
            <PlanPreview snapshot={preview} settings={chosen} now={now} onChange={setSettings} path outlook={firstOutlook} />
          </Rise>
        )}
      </FadingScroll>
      <Rise delay={500} style={styles.footer}>
        {failed && (
          <Txt variant="caption" tone="coral" center accessibilityRole="alert">
            Not saved. Try again.
          </Txt>
        )}
        <Txt variant="caption" center>
          Change anything later in Settings.
        </Txt>
        <Button label={failed ? 'Try again' : 'Commit to my plan'} busy={saving} onPress={finish} />
      </Rise>
      <Sheet visible={targetOpen} title="A finish date?" message="The plan shows the minutes it needs." onClose={() => setTargetOpen(false)}>
        <View style={styles.pills}>
          {TARGETS.map((t) => {
            const on = (targetYears ?? 0) === t.value;
            return (
              <PillRow
                key={t.value}
                label={t.label}
                hint={t.hint}
                selected={on}
                dim={!on}
                onPress={() => {
                  setTargetYears(t.value);
                  setSettings((current) => ({ ...current, targetAt: t.value ? now + t.value * 365 * DAY_MS : 0 }));
                  setTargetOpen(false);
                }}
              />
            );
          })}
        </View>
      </Sheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas, paddingHorizontal: margin.screen },
  centreScreen: { justifyContent: 'center' },
  flex: { flex: 1, gap: space.l },
  grow: { flex: 1 },
  body: { flex: 1, gap: space.m },
  footer: { gap: space.s, paddingTop: space.s, paddingBottom: space.s },
  gridScroll: { paddingBottom: space.l },
  adjust: { alignSelf: 'flex-start', marginLeft: -space.l, marginBottom: -space.m },
  schedule: { gap: space.s, paddingBottom: space.l },
  cells: { flexDirection: 'row' },
  sectionTitle: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 17 },
  sectionGap: { marginTop: space.l },
  pills: { gap: space.s, paddingBottom: space.l },
  summary: { gap: space.l, paddingBottom: space.l },
  summaryHead: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    borderRadius: radius.card,
    borderCurve: 'continuous',
    overflow: 'hidden',
    paddingLeft: space.l,
    paddingTop: space.l,
    minHeight: 150,
  },
  summaryWords: { flex: 1, gap: space.xs, alignSelf: 'center', paddingBottom: space.l },
  summaryTitle: { fontSize: 24, lineHeight: 30 },
  summaryBird: { marginBottom: -space.s },
  readCard: { gap: space.xs, padding: space.l, borderRadius: radius.card, borderWidth: 2, backgroundColor: color.raised },
  readLine: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 18 },
});
