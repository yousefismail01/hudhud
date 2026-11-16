import { SymbolView } from 'expo-symbols';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, BackHandler, Easing, FlatList, ScrollView, StyleSheet, useAnimatedValue, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressScale, Rise, useReducedMotion } from '@/components/motion';
import { AccountStep } from '@/components/onboarding-account';
import { RemindStep, TimeOfDayChoice } from '@/components/onboarding-time';
import {
  type Answer,
  AnswerGrid,
  Building,
  Cell,
  chosen as chosenWash,
  FadingScroll,
  pale,
  PillRow,
  ProgressChart,
  Question,
  Ring,
  Segmented,
  TopBar,
  TrackChart,
} from '@/components/onboarding-parts';
import { LONG_SURAH_SECTIONS, passagesOf, SectionPickerSheet } from '@/components/onboarding-pages';
import { MUSHAFS } from '@/data/mushafs';
import { PlanPreview } from '@/components/plan-preview';
import { juzRange, type Surah, surahRange, surahs, TOTAL_JUZ } from '@/data/quran';
import { amountWord, type KhatmPace, khatmOutlook, NO_KHATM, READ_SECONDS_PER_LINE, shortDate, startKhatm } from '@/lib/khatm';
import { type Motive, MOTIVE_LABEL, MOTIVES as MOTIVE_LIST, wantsReminders } from '@/lib/motives';
import { HEART_PRESELECT, heartChoices, markHeart, type ByHeart } from '@/lib/heart';
import { type KnownPart, partRanges, rowsForParts } from '@/lib/parts';
import { type Focus } from '@/lib/focus';
import { FocusStep } from '@/components/onboarding-focus';
import { DEFAULT_SETTINGS, focusOffered, type Goal, NO_AGENDA, type PlanSettings, projectCurve } from '@/lib/plan';
import { measureRanges } from '@/lib/ranges';
import { emptySnapshot, withRows } from '@/lib/snapshot';
import { readTimeOfDay } from '@/lib/reminders';
import { type Confidence, DAY_MS, dayKey } from '@/lib/strength';
import { useAccount } from '@/state/account';
import { useNotificationPermission } from '@/state/reminders';
import { useStore } from '@/state/store';
import { Bird, BirdStage } from '@/ui/bird';
import { Button, feel, Wash } from '@/ui/core';
import { Front, Hello } from '@/ui/intro';
import { PacePicker } from '@/ui/khatm-pace';
import { goalArt, motiveArt, OnboardingArt, type OnboardingArtName, orderArt, startArt } from '@/ui/onboarding-art';
import { color, hue, type HueName, margin, motion, radius, ratingHue, readHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * The opening flow, in the order a reciter meets it: the front page and
 * Hudhud's greeting, what they want, why this works, what they know, when they
 * can recite, then the plan being built and shown. Built from the reference's
 * onboarding (#2–#27): answer tiles in a two-column grid, pill rows, one
 * centred line on a pause, a pale Continue until something is chosen.
 */
type Step =
  | 'front'
  | 'hello'
  | 'goal'
  | 'goalJuz'
  | 'motives'
  | 'khatmAsk'
  | 'khatmPace'
  | 'track'
  | 'why'
  | 'knowIntro'
  | 'start'
  | 'memorized'
  | 'strength'
  | 'reviewed'
  | 'byHeart'
  | 'fact'
  | 'order'
  | 'mushaf'
  | 'schedule'
  | 'focus'
  | 'timeOfDay'
  | 'remind'
  | 'target'
  | 'streakGoal'
  | 'account'
  | 'building'
  | 'summary';
type Start = 'none' | 'some' | 'most';
type Reviewed = 'week' | 'month' | 'longer';

/** The goal question's answers: the hifz goals, and reading the whole Quran (a khatm) with no hifz. */
type GoalAnswer = Goal | 'read';
const GOALS: Answer<GoalAnswer>[] = [
  { value: 'all', label: 'Memorize the Quran', hint: 'New or continuing', art: goalArt.all },
  { value: 'parts', label: 'Memorize certain juz', hint: 'New or continuing', art: goalArt.parts },
  { value: 'keep', label: 'Keep what I know', hint: 'Review only', art: goalArt.keep },
  // A mushaf with an arrow setting out from its first pages: reading cover to cover.
  { value: 'read', label: 'Read it through', hint: 'A khatm', art: orderArt.start },
];
/**
 * What each changes is in lib/motives. ('prayer' and 'teacher' are no longer asked: they need features not built yet.
 * 'forgetting' is the focus question's "Keep it strong" now: lib/focus.)
 */
const MOTIVES: Answer<Motive>[] = MOTIVE_LIST.map((value) => ({ value, label: MOTIVE_LABEL[value], art: motiveArt[value] }));
/** Offered to "Build a daily habit" during setup; everyone else is asked after their first streak (recite). */
const STREAK_GOALS: { value: number; label: string; hint?: string }[] = [
  { value: 7, label: '7-day streak', hint: 'A good start' },
  { value: 14, label: '14-day streak' },
  { value: 30, label: '30-day streak' },
  { value: 50, label: '50-day streak' },
  { value: 0, label: 'Not now' },
];
const STARTS: Answer<Start>[] = [
  { value: 'none', label: 'I am just starting', hint: 'Nothing memorized yet', art: startArt.none },
  { value: 'some', label: 'I have memorized some', hint: 'A few surahs or juz', art: startArt.some },
  { value: 'most', label: 'I have memorized most or all', hint: 'I mainly need to keep it', art: startArt.most },
];
const ORDERS: Answer<PlanSettings['direction']>[] = [
  { value: 'end', label: 'From the end', hint: `Start at ${surahs[surahs.length - 1].en}`, art: orderArt.end },
  { value: 'start', label: 'From the beginning', hint: `Start at ${surahs[0].en}`, art: orderArt.start },
];
const TARGETS: { value: number; label: string; hint?: string }[] = [
  { value: 0, label: 'No target date' },
  { value: 1, label: 'In 1 year', hint: 'Intensive' },
  { value: 2, label: 'In 2 years' },
  { value: 3, label: 'In 3 years' },
  { value: 5, label: 'In 5 years' },
  { value: 10, label: 'In 10 years' },
];
/** Each answer takes the colour that rating has everywhere in the app. */
const STRENGTHS: { value: Confidence; label: string; tone: HueName }[] = [
  { value: 'solid', label: 'Strong', tone: ratingHue.solid },
  { value: 'shaky', label: 'Shaky', tone: ratingHue.shaky },
  { value: 'weak', label: 'Forgotten', tone: ratingHue.weak },
];
const REVIEWS: { value: Reviewed; label: string }[] = [
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'longer', label: 'Longer' },
];
/** Why the plan works: each reason beside the supplied art that says the same thing. */
const REASONS: { art: OnboardingArtName; text: string }[] = [
  { art: 'goalKeep', text: 'Review comes first, every day' },
  { art: 'motiveDate', text: 'New lines sized to your minutes' },
  { art: 'motiveHabit', text: 'A streak that respects rest days' },
];
/** How long ago each answer is taken to mean, in days. */
const REVIEW_DAYS: Record<Reviewed, number> = { week: 3, month: 15, longer: 60 };
const MINUTES = [15, 30, 45, 60, 90];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const JUZ_COLUMNS = 5;
/** The steps that count towards the progress bar, in order. */
const QUESTIONS: Step[] = [
  'goal',
  'goalJuz',
  'motives',
  'khatmAsk',
  'start',
  'memorized',
  'strength',
  'reviewed',
  'byHeart',
  'order',
  'mushaf',
  'schedule',
  'focus',
  'timeOfDay',
  'remind',
  'streakGoal',
  'target',
  'khatmPace',
];

function toggled<V>(set: ReadonlySet<V>, value: V): Set<V> {
  const next = new Set(set);
  if (!next.delete(value)) next.add(value);
  return next;
}

/** "3 of 9 sections". */
function sectionsWord(picked: number, total: number): string {
  return `${picked} of ${total} ${total === 1 ? 'section' : 'sections'}`;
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
  const { width, height } = useWindowDimensions();
  const { finishOnboarding } = useStore();
  const account = useAccount();
  const permission = useNotificationPermission();
  const [askedReminders, setAskedReminders] = useState(false);
  const [now] = useState(() => Date.now());
  const [step, setStep] = useState<Step>('front');
  const [forwards, setForwards] = useState(true);
  // The single-answer questions start with nothing chosen, so Continue stays pale until one is.
  const [goalChosen, setGoalChosen] = useState(false);
  const [start, setStart] = useState<Start | null>(null);
  const [orderChosen, setOrderChosen] = useState(false);
  const [targetYears, setTargetYears] = useState<number | null>(null);
  const [streakChoice, setStreakChoice] = useState<number | null>(null);
  const [mode, setMode] = useState<'juz' | 'surah'>('juz');
  const [juzSelected, setJuzSelected] = useState<ReadonlySet<number>>(new Set());
  const [surahsSelected, setSurahsSelected] = useState<ReadonlySet<number>>(new Set());
  // Sections (passages) picked from a juz or a surah that is only partly known (a whole one lives in the sets above).
  const [juzPicks, setJuzPicks] = useState<Record<number, number[]>>({});
  const [surahPicks, setSurahPicks] = useState<Record<number, number[]>>({});
  // While on, tapping a juz opens its sections instead of toggling all of it.
  const [detail, setDetail] = useState(false);
  const [opened, setOpened] = useState<{ kind: 'juz' | 'surah'; n: number } | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [strengths, setStrengths] = useState<Record<string, Confidence>>({});
  const [reviews, setReviews] = useState<Record<string, Reviewed>>({});
  const [goalJuz, setGoalJuz] = useState<ReadonlySet<number>>(new Set());
  const [motives, setMotives] = useState<ReadonlySet<string>>(new Set());
  const [settings, setSettings] = useState<PlanSettings>(DEFAULT_SETTINGS);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  // Reading (a khatm): only reading, reading beside hifz, or not now. Null until asked.
  const [reader, setReader] = useState<'only' | 'also' | 'no' | null>(null);
  const [khatmPace, setKhatmPace] = useState<KhatmPace | null>(null);
  const readingOnly = reader === 'only';
  const reads = reader === 'only' || reader === 'also';
  const today = dayKey(now);
  // The height the answers have on a question page, measured, so two rows of tiles fit above Continue.
  const [bodyHeight, setBodyHeight] = useState(0);

  const inner = Math.min(width, 480) - margin.screen * 2;
  const gap = space.s;
  const fit = (columns: number) => Math.floor((inner - gap * (columns - 1)) / columns);
  const juzSize = fit(JUZ_COLUMNS);
  // All thirty juz on one screen: five across where they fit the room, else six, else six made smaller.
  const [juzRoom, setJuzRoom] = useState(0);
  const juzFit = (() => {
    const pad = space.xs * 2;
    for (const columns of [JUZ_COLUMNS, 6]) {
      const size = fit(columns);
      const rows = Math.ceil(TOTAL_JUZ / columns);
      if (juzRoom === 0 || rows * size + (rows - 1) * gap + pad <= juzRoom) return { columns, size: juzRoom === 0 ? juzSize : size };
    }
    return { columns: 6, size: Math.max(40, Math.floor((juzRoom - pad - 4 * gap) / 5)) };
  })();
  const tileWidth = Math.floor((inner - space.m) / 2);
  const tileHeight = Math.max(150, Math.min(Math.round(tileWidth * 1.3), Math.floor(((bodyHeight || height * 0.5) - space.m) / 2)));
  /** Hudhud beside a question: about a third of the screen, never icon-sized. */
  const questionBird = Math.round(Math.min(width, 480) * 0.3);
  /** Hudhud standing on a card on a pause page: a third of the screen and more. */
  const perchBird = Math.round(Math.min(width, 480) * 0.38);
  const keeping = settings.goal === 'keep' && !readingOnly;
  const knows = !readingOnly && (keeping || (start !== null && start !== 'none'));

  // Each juz or surah they picked, whole or in part, is a part they rate on its own.
  const picked = useMemo(() => {
    if (!knows) return [];
    const numbers = (record: Record<number, number[]>) => Object.keys(record).map(Number).sort((a, b) => a - b);
    const juz = [...juzSelected].sort((a, b) => a - b).map((n) => ({ key: `j${n}`, label: `Juz ${n}`, known: { juz: [n] } }));
    const someJuz = numbers(juzPicks).map((n) => ({
      key: `jp${n}`,
      label: `Juz ${n}, ${sectionsWord(juzPicks[n].length, passagesOf(juzRange(n)).length)}`,
      known: { sections: [{ within: juzRange(n), passages: juzPicks[n] }] },
    }));
    const whole = [...surahsSelected].sort((a, b) => a - b).map((n) => ({ key: `s${n}`, label: surahs[n - 1].en, known: { surahs: [n] } }));
    const someSurahs = numbers(surahPicks).map((n) => ({
      key: `sp${n}`,
      label: `${surahs[n - 1].en}, ${sectionsWord(surahPicks[n].length, passagesOf(surahRange(n)).length)}`,
      known: { sections: [{ within: surahRange(n), passages: surahPicks[n] }] },
    }));
    return [...juz, ...someJuz, ...whole, ...someSurahs];
  }, [knows, juzSelected, surahsSelected, juzPicks, surahPicks]);
  const size = useMemo(() => measureRanges(picked.flatMap((part) => partRanges({ ...part.known, confidence: 'solid', reviewedAt: 0 }))), [picked]);
  const hasMemorized = picked.length > 0;
  const strengthOf = (key: string): Confidence => strengths[key] ?? 'solid';
  const reviewOf = (key: string): Reviewed => reviews[key] ?? 'week';
  const kept = picked.filter((part) => strengthOf(part.key) !== 'weak');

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
      motives: [...motives],
      targetAt: settings.goal === 'keep' || readingOnly ? 0 : settings.targetAt,
      // A reader who does no hifz: nothing to memorize or keep, and no hifz plan.
      ...(readingOnly ? { goal: 'keep' as const, hifz: false } : {}),
    }),
    [settings, goalJuz, motives, readingOnly],
  );
  const preview = useMemo(() => withRows(emptySnapshot(), rowsForParts(parts, now)), [parts, now]);
  // Short surahs they know (Al-Fatiha, most of Juz 30): offered as known by heart, only to those who have any.
  const heartOffer = useMemo(() => (readingOnly ? [] : heartChoices(preview)), [preview, readingOnly]);
  // Until answered, Al-Fatiha and the last three surahs (recited in every prayer) are chosen.
  const [heartPicked, setHeartPicked] = useState<ReadonlySet<number> | null>(null);
  const heartOn = useMemo(
    () => new Set([...(heartPicked ?? HEART_PRESELECT)].filter((n) => heartOffer.includes(n))),
    [heartPicked, heartOffer],
  );
  // The plan previewed with them, so its figures are the plan's own.
  const previewAgenda = useMemo(() => {
    let byHeart: ByHeart | undefined;
    for (const n of heartOn) byHeart = markHeart(byHeart, { unit: 'surah', n }, preview, now) ?? byHeart;
    return byHeart ? { ...NO_AGENDA, byHeart } : NO_AGENDA;
  }, [heartOn, preview, now]);
  const curve = useMemo(() => projectCurve(preview, chosen, now, previewAgenda), [preview, chosen, now, previewAgenda]);
  // "What matters more right now?" (lib/focus): only for someone memorizing with half a juz or more memorized.
  const asksFocus = useMemo(() => !readingOnly && !keeping && focusOffered(preview, chosen, now, previewAgenda), [readingOnly, keeping, preview, chosen, now, previewAgenda]);
  const pickFocus = useCallback((focus: Focus) => setSettings((current) => ({ ...current, focus })), []);

  const flow: Step[] = readingOnly
    ? ['front', 'hello', 'goal', 'khatmPace', 'mushaf', 'schedule', 'summary']
    : [
    'front',
    'hello',
    'goal',
    ...(settings.goal === 'parts' ? (['goalJuz'] as Step[]) : []),
    'motives',
    'khatmAsk',
    'track',
    'why',
    'knowIntro',
    ...(keeping ? [] : (['start'] as Step[])),
    ...(knows ? (['memorized'] as Step[]) : []),
    ...(hasMemorized ? (['strength'] as Step[]) : []),
    ...(kept.length > 0 ? (['reviewed'] as Step[]) : []),
    ...(heartOffer.length > 0 ? (['byHeart'] as Step[]) : []),
    'fact',
    ...(keeping ? [] : (['order'] as Step[])),
    'mushaf',
    'schedule',
    ...(asksFocus ? (['focus'] as Step[]) : []),
    'timeOfDay',
    // The reminder primer, unless notifications are already refused (it could not ask); kept once it has asked.
    ...(permission.status !== 'denied' || askedReminders ? (['remind'] as Step[]) : []),
    // "Build a daily habit": a streak goal now, before the target that ends the questions.
    ...(motives.has('habit') ? (['streakGoal'] as Step[]) : []),
    ...(keeping ? [] : (['target'] as Step[])),
    ...(reads ? (['khatmPace'] as Step[]) : []),
    // A free profile, offered once the questions are done and before the plan is shown (reference: sign-up). Optional.
    ...(account.configured ? (['account'] as Step[]) : []),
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
  // The bar goes by the question's place among every question there is, not among those this
  // reciter will be asked: an answer on the screen adds or removes later questions, and the bar must not move under the finger.
  const progress = QUESTIONS.includes(step) ? (QUESTIONS.indexOf(step) + 1) / (QUESTIONS.length + 1) : undefined;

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
      await finishOnboarding(chosen, readingOnly ? [] : parts, reads ? khatmPace : null, [...heartOn]);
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
  /** A pause between questions (reference #8, #27): one centred bold line, a large picture, Continue. */
  const pause = (title: string, art: ReactNode, action: string, text?: string) => (
    <SafeAreaView style={styles.screen}>
      <TopBar onBack={back} />
      <Slide id={step} forward={forwards}>
        <Rise style={styles.head}>
          <Txt variant="voice" center accessibilityRole="header" lineBreakStrategyIOS="push-out" style={styles.pauseTitle}>
            {title}
          </Txt>
          {text ? (
            <Txt variant="body" tone="muted" center>
              {text}
            </Txt>
          ) : null}
        </Rise>
        <View style={styles.art}>{art}</View>
        <View style={styles.footer}>
          <Button label={action} onPress={next} />
        </View>
      </Slide>
    </SafeAreaView>
  );
  const grid = <V extends string | number>(answers: Answer<V>[], isOn: (value: V) => boolean, pick: (value: V) => void, multiple = false) => (
    <FadingScroll contentContainerStyle={styles.gridScroll} showsVerticalScrollIndicator={false}>
      <AnswerGrid answers={answers} isOn={isOn} onPick={pick} multiple={multiple} width={inner} height={tileHeight} />
    </FadingScroll>
  );
  /** One card per part, each with its own answer, and a card on top that sets them all. */
  function ratings<V extends string>(
    list: typeof picked,
    options: { value: V; label: string; tone?: HueName }[],
    valueOf: (key: string) => V,
    setAll: (value: V) => void,
    setOne: (key: string, value: V) => void,
  ) {
    const first = list.length ? valueOf(list[0].key) : null;
    const same = list.every((part) => valueOf(part.key) === first);
    return (
      <FadingScroll contentContainerStyle={styles.ratings} showsVerticalScrollIndicator={false}>
        {list.length > 1 && (
          <View style={[styles.rating, styles.ratingAll]}>
            <Txt variant="label" style={styles.ratingTitle}>
              All of it
            </Txt>
            <Segmented options={options} value={same ? first : null} onPick={setAll} label="All of it" />
          </View>
        )}
        {list.map((part) => (
          <View key={part.key} style={styles.rating}>
            <Txt variant="label" style={styles.ratingTitle}>
              {part.label}
            </Txt>
            <Segmented options={options} value={valueOf(part.key)} onPick={(value) => setOne(part.key, value)} label={part.label} />
          </View>
        ))}
      </FadingScroll>
    );
  }
  const juzGrid = (
    selected: ReadonlySet<number>,
    onToggle: (juz: number) => void,
    /** Passing these lets a juz be opened to its sections. */
    pages?: { picks: Record<number, number[]>; onOpen: (juz: number) => void },
  ): ReactNode => (
    <View style={styles.grow} onLayout={(event) => setJuzRoom(Math.floor(event.nativeEvent.layout.height))}>
    <FadingScroll contentContainerStyle={[styles.juzGrid, { gap, width: juzFit.columns * juzFit.size + (juzFit.columns - 1) * gap }]} showsVerticalScrollIndicator={false}>
      {Array.from({ length: TOTAL_JUZ }, (_, i) => i + 1).map((juz) => {
        const on = selected.has(juz);
        const some = pages?.picks[juz]?.length ?? 0;
        const total = pages ? passagesOf(juzRange(juz)).length : 0;
        const part = !on && some > 0;
        return (
          <Cell
            key={juz}
            size={juzFit.size}
            label={String(juz)}
            sub="juz"
            selected={on}
            share={part ? some / total : 0}
            accessibilityLabel={part ? `Juz ${juz}, ${sectionsWord(some, total)}` : `Juz ${juz}`}
            accessibilityActions={pages ? [{ name: 'activate', label: 'Choose sections' }, { name: 'longpress', label: 'Choose sections' }] : undefined}
            onAccessibilityAction={pages ? () => pages.onOpen(juz) : undefined}
            onLongPress={
              pages
                ? () => {
                    feel.select();
                    pages.onOpen(juz);
                  }
                : undefined
            }
            onPress={() => (pages && detail ? pages.onOpen(juz) : onToggle(juz))}
          />
        );
      })}
    </FadingScroll>
    </View>
  );

  /** Pick sections of a juz or surah: all of them is the whole, none is nothing, anything between is a part. */
  const setSections = (kind: 'juz' | 'surah', n: number, chosen: ReadonlySet<number>, every: number) => {
    const whole = chosen.size === every;
    (kind === 'juz' ? setJuzSelected : setSurahsSelected)((set) => {
      const next = new Set(set);
      if (whole) next.add(n);
      else next.delete(n);
      return next;
    });
    (kind === 'juz' ? setJuzPicks : setSurahPicks)((record) => {
      const next = { ...record };
      delete next[n];
      if (!whole && chosen.size > 0) next[n] = [...chosen].sort((a, b) => a - b);
      return next;
    });
  };
  const open = (kind: 'juz' | 'surah', n: number) => {
    setOpened({ kind, n });
    setSheetOpen(true);
  };

  if (step === 'front') {
    return (
      <Front onStart={next} />
    );
  }

  if (step === 'hello') return <Hello onBack={back} onNext={next} />;

  if (step === 'goal') {
    return question(
      'What brings you here?',
      undefined,
      grid(
        GOALS,
        (value) => goalChosen && (value === 'read' ? readingOnly : !readingOnly && settings.goal === value),
        (goal) => {
          setGoalChosen(true);
          if (goal === 'read') {
            setReader('only');
            return;
          }
          // Leaving reading-only: whether to read too is asked after the goal.
          if (readingOnly) setReader(null);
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
      juzGrid(goalJuz, (juz) => setGoalJuz((set) => toggled(set, juz))),
      'Continue',
      goalJuz.size === 0,
      goalJuz.size ? `${goalJuz.size} juz chosen` : undefined,
    );
  }

  if (step === 'motives') {
    return question(
      'Anything else you want?',
      undefined,
      grid(MOTIVES, (value) => motives.has(value), (value) => setMotives((set) => toggled(set, value)), true),
      motives.size === 0 ? 'Nothing else' : 'Continue',
    );
  }

  if (step === 'khatmAsk') {
    return question(
      'Read the whole Quran too?',
      'A khatm beside your hifz.',
      <View style={styles.pills} accessibilityRole="radiogroup">
        <PillRow label="Yes, a khatm too" hint="Reading, not memorizing" selected={reader === 'also'} dim={reader === 'no'} onPress={() => setReader('also')} />
        <PillRow label="Not now" hint="You can add it later" selected={reader === 'no'} dim={reader === 'also'} onPress={() => setReader('no')} />
      </View>,
      'Continue',
      reader !== 'also' && reader !== 'no',
    );
  }

  if (step === 'khatmPace') {
    return question(
      'How fast will you read?',
      'Al-Fatiha to An-Nas.',
      <FadingScroll contentContainerStyle={styles.pills} showsVerticalScrollIndicator={false}>
        <PacePicker value={khatmPace} onChange={setKhatmPace} today={today} />
      </FadingScroll>,
      'Continue',
      !khatmPace,
    );
  }

  if (step === 'track') {
    return pause(
      'Review keeps it safe',
      <Rise delay={250} style={styles.perchWrap}>
        <View style={{ paddingTop: perchBird * 0.9 }}>
          <TrackChart />
        </View>
        <Bird mood="encourage" size={perchBird} style={styles.perch} />
      </Rise>,
      'Continue',
    );
  }

  if (step === 'why') {
    return pause(
      'Why this plan works',
      <View style={styles.why}>
        <Bird mood="guide" size={Math.round(width * 0.36)} />
        <View style={styles.reasons}>
          {REASONS.map((reason, index) => (
            <Rise key={reason.text} delay={250 + index * 150}>
              <View style={styles.reason}>
                <Wash from={pale.from} to={pale.to} round={14} />
                <OnboardingArt name={reason.art} size={56} />
                <Txt variant="label" style={styles.reasonText}>
                  {reason.text}
                </Txt>
              </View>
            </Rise>
          ))}
        </View>
      </View>,
      'Let’s go',
    );
  }

  if (step === 'knowIntro') {
    return (
      <SafeAreaView style={styles.screen}>
        <TopBar onBack={back} />
        <Slide id={step} forward={forwards}>
          <View style={styles.centre}>
            <Bird mood="encourage" size={Math.round(width * 0.5)} arrive />
            <Rise delay={250}>
              <Txt variant="voice" center accessibilityRole="header" style={styles.pauseTitle}>
                {keeping ? 'Now, what have you memorized?' : 'Now let’s talk about what you know'}
              </Txt>
            </Rise>
          </View>
          <View style={styles.footer}>
            <Button label="Let’s go" onPress={next} />
          </View>
        </Slide>
      </SafeAreaView>
    );
  }

  if (step === 'start') {
    return question('Where are you starting?', undefined, grid(STARTS, (value) => start === value, setStart), 'Continue', start === null);
  }

  if (step === 'memorized') {
    const toggleWhole = (kind: 'juz' | 'surah', n: number) => {
      const set = kind === 'juz' ? juzSelected : surahsSelected;
      (kind === 'juz' ? setJuzSelected : setSurahsSelected)(toggled(set, n));
      (kind === 'juz' ? setJuzPicks : setSurahPicks)((record) => {
        const next = { ...record };
        delete next[n];
        return next;
      });
    };
    const renderSurah = ({ item }: { item: Surah }) => {
      const selected = surahsSelected.has(item.n);
      const total = passagesOf(surahRange(item.n)).length;
      const long = total > LONG_SURAH_SECTIONS;
      const some = surahPicks[item.n]?.length ?? 0;
      const part = !selected && some > 0;
      return (
        <View style={styles.surahItem}>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel={part ? `${item.en}, part, ${sectionsWord(some, total)}` : `${item.en}, ${item.ayahs} ayahs`}
            accessibilityState={{ selected }}
            onPress={() => {
              feel.select();
              toggleWhole('surah', item.n);
            }}
            style={styles.surahRow}>
            <Wash from={selected ? color.pillChosen : pale.from} to={selected ? chosenWash.to : pale.from} angle="across" round={14} />
            <View style={[styles.surahNumber, (selected || part) && { backgroundColor: hue.emerald.solid }]}>
              <Txt variant="caption" style={[styles.surahNumberText, (selected || part) && { color: hue.emerald.ink }]}>
                {item.n}
              </Txt>
            </View>
            <View style={styles.grow}>
              <Txt variant="label" style={styles.surahName}>
                {item.en}
              </Txt>
              <Txt variant="caption" style={selected ? { color: color.text } : undefined}>
                {part ? `Part, ${sectionsWord(some, total)}` : `${item.ayahs} ayahs`}
              </Txt>
            </View>
            <Txt variant="arabic" style={styles.surahArabic}>
              {item.ar}
            </Txt>
            <SymbolView
              accessible={false}
              name={selected ? 'checkmark.circle.fill' : part ? 'circle.lefthalf.filled' : 'circle'}
              size={24}
              tintColor={selected || part ? hue.emerald.solid : color.faint}
            />
          </PressScale>
          {long ? (
            <PressScale
              accessibilityRole="button"
              accessibilityLabel={`Choose sections of ${item.en}`}
              onPress={() => {
                feel.select();
                open('surah', item.n);
              }}
              style={styles.sectionsButton}>
              <Txt variant="caption" tone="emerald" style={styles.sectionsLabel}>
                Sections
              </Txt>
              <SymbolView accessible={false} name="chevron.right" size={11} weight="semibold" tintColor={hue.emerald.text} />
            </PressScale>
          ) : null}
        </View>
      );
    };
    const within = opened ? (opened.kind === 'juz' ? juzRange(opened.n) : surahRange(opened.n)) : null;
    const openedPassages = within ? passagesOf(within) : [];
    const openedPicked: ReadonlySet<number> = !opened
      ? new Set()
      : (opened.kind === 'juz' ? juzSelected : surahsSelected).has(opened.n)
        ? new Set(openedPassages)
        : new Set((opened.kind === 'juz' ? juzPicks : surahPicks)[opened.n] ?? []);
    return question(
      'What have you memorized?',
      'Include what you have forgotten.',
      <>
        <Segmented
          options={[
            { value: 'juz', label: 'By juz' },
            { value: 'surah', label: 'By surah' },
          ]}
          value={mode}
          onPick={setMode}
          label="Choose by"
        />
        <View style={styles.grow}>
          {mode === 'juz' ? (
            juzGrid(juzSelected, (juz) => toggleWhole('juz', juz), { picks: juzPicks, onOpen: (juz) => open('juz', juz) })
          ) : (
            <FlatList
              data={surahs}
              keyExtractor={(item) => String(item.n)}
              renderItem={renderSurah}
              extraData={[surahsSelected, surahPicks]}
              initialNumToRender={12}
              contentContainerStyle={styles.surahList}
              showsVerticalScrollIndicator={false}
            />
          )}
        </View>
        {mode === 'juz' ? (
          <PillRow
            role="checkbox"
            label={detail ? 'Tap a juz to choose its sections' : 'Part of a juz?'}
            hint={detail ? 'Done' : 'Choose sections'}
            selected={detail}
            onPress={() => setDetail((on) => !on)}
          />
        ) : null}
        <SectionPickerSheet
          visible={sheetOpen}
          title={opened ? (opened.kind === 'juz' ? `Juz ${opened.n}` : surahs[opened.n - 1].en) : ''}
          within={within ?? { start: 1, end: 1 }}
          passages={openedPassages}
          mushaf={settings.mushaf}
          selected={openedPicked}
          onChange={(next) => opened && setSections(opened.kind, opened.n, next, openedPassages.length)}
          onClose={() => setSheetOpen(false)}
        />
      </>,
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
    return question(
      'How well do you know it?',
      undefined,
      ratings(
        picked,
        STRENGTHS,
        strengthOf,
        (value) => setStrengths(Object.fromEntries(picked.map((part) => [part.key, value]))),
        (key, value) => setStrengths((current) => ({ ...current, [key]: value })),
      ),
    );
  }

  if (step === 'reviewed') {
    return question(
      'When did you last review it?',
      undefined,
      ratings(
        kept,
        REVIEWS,
        reviewOf,
        (value) => setReviews((current) => ({ ...current, ...Object.fromEntries(kept.map((part) => [part.key, value])) })),
        (key, value) => setReviews((current) => ({ ...current, [key]: value })),
      ),
    );
  }

  if (step === 'byHeart') {
    const all = heartOn.size === heartOffer.length;
    return question(
      'Recite any of these by heart?',
      'No review needed. One check a year.',
      <FadingScroll contentContainerStyle={styles.pills} showsVerticalScrollIndicator={false}>
        <PillRow role="checkbox" label="Select all" selected={all} onPress={() => setHeartPicked(all ? new Set() : new Set(heartOffer))} />
        {heartOffer.map((n) => (
          <PillRow key={n} role="checkbox" label={surahs[n - 1].en} selected={heartOn.has(n)} onPress={() => setHeartPicked(toggled(heartOn, n))} />
        ))}
      </FadingScroll>,
      heartOn.size === 0 ? 'None' : 'Continue',
    );
  }

  if (step === 'fact') {
    const ring = Math.round(Math.min(width - 120, 260));
    return pause(
      hasMemorized ? 'We will keep it' : 'A small start, daily',
      <Rise delay={200}>
        <Ring size={ring}>
          <Bird mood="proud" size={Math.round(ring * 0.62)} />
        </Ring>
      </Rise>,
      'Continue',
    );
  }

  if (step === 'order') {
    return question(
      'Which order will you memorize in?',
      undefined,
      grid(
        ORDERS,
        (value) => orderChosen && settings.direction === value,
        (direction) => {
          setOrderChosen(true);
          setSettings((current) => ({ ...current, direction }));
        },
      ),
      'Continue',
      !orderChosen,
    );
  }

  if (step === 'mushaf') {
    return question(
      'Which mushaf do you use?',
      undefined,
      <View style={styles.pills} accessibilityRole="radiogroup">
        {MUSHAFS.map((m, index) => (
          <Rise key={m.id} delay={60 + index * 50}>
            <PillRow
              label={m.name}
              hint={m.layout ? `${m.layout.lines} lines` : 'No page numbers'}
              selected={settings.mushaf === m.id}
              dim={settings.mushaf !== m.id}
              onPress={() => setSettings((current) => ({ ...current, mushaf: m.id }))}
            />
          </Rise>
        ))}
      </View>,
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
          {WEEKDAYS.map((name, index) => {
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
        <View style={[styles.cells, { gap }]} accessibilityRole="radiogroup">
          {MINUTES.map((minutes) => (
            <Cell
              key={minutes}
              role="radio"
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

  if (step === 'focus') return question('What matters more right now?', 'You can change it later.', <FocusStep snapshot={preview} settings={chosen} now={now} agenda={previewAgenda} onChange={pickFocus} />);
  if (step === 'timeOfDay') {
    return question(
      'How will reciting fit into your day?',
      undefined,
      <TimeOfDayChoice
        value={readTimeOfDay(settings.timeOfDay)}
        onChange={(timeOfDay) => setSettings((current) => ({ ...current, timeOfDay }))}
        width={inner}
        height={Math.max(150, tileHeight - 30)}
      />,
      'Continue',
      !settings.timeOfDay,
    );
  }

  if (step === 'remind') {
    const remind = (on: boolean) => setSettings((current) => ({ ...current, reminders: { on, streak: true } }));
    return (
      <RemindStep
        time={readTimeOfDay(settings.timeOfDay)}
        // "Build a daily habit": reminders are the suggested answer (still only through the system prompt).
        recommended={wantsReminders(chosen)}
        progress={progress}
        onBack={back}
        onSkip={() => {
          remind(false);
          next();
        }}
        onAllow={async () => {
          // The system prompt only from here, and only while it has never been answered.
          setAskedReminders(true);
          const granted = permission.status === 'granted' || (permission.status !== 'denied' && (await permission.ask()) === 'granted');
          remind(granted);
          next();
        }}
      />
    );
  }

  if (step === 'target') {
    return question(
      'A finish date in mind?',
      undefined,
      <FadingScroll contentContainerStyle={styles.pills} showsVerticalScrollIndicator={false} accessibilityRole="radiogroup">
        {TARGETS.map((t, index) => (
          <Rise key={t.value} delay={60 + index * 40}>
            <PillRow
              label={t.label}
              hint={t.hint}
              selected={targetYears === t.value}
              dim={targetYears !== null && targetYears !== t.value}
              onPress={() => {
                setTargetYears(t.value);
                setSettings((current) => ({ ...current, targetAt: t.value ? now + t.value * 365 * DAY_MS : 0 }));
              }}
            />
          </Rise>
        ))}
      </FadingScroll>,
      'Build my plan',
      targetYears === null,
    );
  }

  if (step === 'streakGoal') {
    return question(
      'Choose a streak goal',
      'Rest days never break it.',
      <FadingScroll contentContainerStyle={styles.pills} showsVerticalScrollIndicator={false} accessibilityRole="radiogroup">
        {STREAK_GOALS.map((g, index) => (
          <Rise key={g.value} delay={60 + index * 40}>
            <PillRow
              label={g.label}
              hint={g.hint}
              selected={streakChoice === g.value}
              dim={streakChoice !== null && streakChoice !== g.value}
              onPress={() => {
                setStreakChoice(g.value);
                setSettings((current) => ({ ...current, streakGoal: g.value }));
              }}
            />
          </Rise>
        ))}
      </FadingScroll>,
      'Continue',
      streakChoice === null,
    );
  }

  if (step === 'account') return <AccountStep onBack={back} onNext={next} />;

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
  const readingPlan = reads && khatmPace ? khatmOutlook(startKhatm(NO_KHATM, khatmPace, today, chosen.days), today, chosen.days) : null;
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
                  : finishLabel
                    ? `Finish around ${finishLabel}`
                    : 'A plan you can grow into'}
            </Txt>
          </View>
          <Bird mood="proud" size={summaryBird} style={styles.summaryBird} />
        </Rise>
        {readingPlan ? (
          <Rise delay={150}>
            <View style={styles.readCard} accessible accessibilityLabel={`Reading: about ${amountWord(readingPlan.perDay)} a day${readingPlan.finish ? `, finish around ${shortDate(readingPlan.finish, today)}` : ''}`}>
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
            <PlanPreview snapshot={preview} settings={chosen} now={now} onChange={setSettings} path agenda={previewAgenda} />
          </Rise>
        )}
      </FadingScroll>
      <Rise delay={500} style={styles.footer}>
        {failed && (
          <Txt variant="caption" tone="coral" center accessibilityRole="alert" accessibilityLiveRegion="polite">
            Your plan did not save. Try again.
          </Txt>
        )}
        <Button label={failed ? 'Try again' : 'Commit to my plan'} busy={saving} onPress={finish} />
      </Rise>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas, paddingHorizontal: margin.screen },
  centreScreen: { justifyContent: 'center' },
  flex: { flex: 1, gap: space.l },
  grow: { flex: 1 },
  body: { flex: 1, gap: space.m },
  art: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.xl },
  head: { gap: space.s, paddingTop: space.s, paddingHorizontal: space.s },
  pauseTitle: { fontSize: 22, lineHeight: 28 },
  footer: { gap: space.s, paddingTop: space.s, paddingBottom: space.s },
  gridScroll: { paddingBottom: space.l },
  perchWrap: { alignSelf: 'stretch' },
  perch: { position: 'absolute', left: space.s, top: 0 },
  why: { alignSelf: 'stretch', alignItems: 'center', gap: space.l },
  reasons: { alignSelf: 'stretch', gap: space.s },
  reason: { flexDirection: 'row', alignItems: 'center', gap: space.m, borderRadius: 14, overflow: 'hidden', padding: space.s, paddingRight: space.l },
  reasonText: { flex: 1, fontSize: 17, lineHeight: 22, fontFamily: 'HankenGrotesk_700Bold' },
  juzGrid: { flexDirection: 'row', flexWrap: 'wrap', alignSelf: 'center', paddingVertical: space.xs },
  surahList: { gap: space.s, paddingVertical: space.xs, paddingBottom: space.l },
  surahItem: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  surahRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 60,
    paddingVertical: space.s,
    paddingHorizontal: space.m,
    borderRadius: 14,
    overflow: 'hidden',
  },
  surahNumber: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: color.badge },
  surahNumberText: { fontFamily: 'HankenGrotesk_700Bold', color: color.text, fontSize: 13 },
  surahName: { fontFamily: 'HankenGrotesk_700Bold' },
  surahArabic: { color: color.muted },
  sectionsButton: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, minWidth: 44, paddingLeft: space.xs },
  sectionsLabel: { fontFamily: 'HankenGrotesk_700Bold' },
  ratings: { gap: space.m, paddingBottom: space.l },
  rating: { gap: space.s, padding: space.m, borderRadius: 18, backgroundColor: color.wellSoft },
  ratingAll: { backgroundColor: hue.emerald.wash },
  ratingTitle: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 17, paddingHorizontal: space.xs },
  schedule: { gap: space.s, paddingBottom: space.l },
  cells: { flexDirection: 'row' },
  sectionTitle: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 17 },
  sectionGap: { marginTop: space.l },
  pills: { gap: space.s, paddingBottom: space.l },
  pillNote: { paddingHorizontal: space.xl, paddingTop: space.xs, paddingBottom: space.s },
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
  readCard: { gap: space.xs, padding: space.l, borderRadius: radius.card, borderWidth: 2, borderColor: hue[readHue].wash, backgroundColor: color.raised },
  readLine: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 18 },
});
