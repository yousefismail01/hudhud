import { SymbolView } from 'expo-symbols';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Animated, BackHandler, Easing, FlatList, ScrollView, StyleSheet, useAnimatedValue, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressScale, Rise, useReducedMotion } from '@/components/motion';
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
  Segmented,
  TopBar,
} from '@/components/onboarding-parts';
import { LONG_SURAH_SECTIONS, passagesOf, SectionPickerSheet } from '@/components/onboarding-pages';
import { PlanPreview } from '@/components/plan-preview';
import { juzRange, type Surah, surahRange, surahs, TOTAL_JUZ } from '@/data/quran';
import { amountWord, type KhatmPace, khatmOutlook, NO_KHATM, READ_SECONDS_PER_LINE, shortDate, startKhatm } from '@/lib/khatm';
import { type KnownPart, partRanges, rowsForParts } from '@/lib/parts';
import { DEFAULT_SETTINGS, type Goal, type PlanSettings, projectCurve } from '@/lib/plan';
import { measureRanges } from '@/lib/ranges';
import { emptySnapshot, withRows } from '@/lib/snapshot';
import { type Confidence, DAY_MS, dayKey } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Bird, BirdStage } from '@/ui/bird';
import { Button, feel, Wash } from '@/ui/core';
import { Front } from '@/ui/intro';
import { PacePicker } from '@/ui/khatm-pace';
import { goalArt } from '@/ui/onboarding-art';
import { Sheet } from '@/ui/sheet';
import { color, hue, type HueName, margin, motion, radius, ratingHue, readHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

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
type Reviewed = 'week' | 'month' | 'longer';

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
/** How long ago each answer is taken to mean, in days. */
const REVIEW_DAYS: Record<Reviewed, number> = { week: 3, month: 15, longer: 60 };
const MINUTES = [15, 30, 45, 60, 90];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const JUZ_COLUMNS = 5;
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
  const [now] = useState(() => Date.now());
  const [step, setStep] = useState<Step>('front');
  const [forwards, setForwards] = useState(true);
  // The goal starts with nothing chosen, so Continue stays pale until one is.
  const [goalChosen, setGoalChosen] = useState(false);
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
  // "How well do you hold it?" answers for all of it at once; this opens an answer for each part.
  const [each, setEach] = useState(false);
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
  const keeping = settings.goal === 'keep' && !readingOnly;

  // Each juz or surah they picked, whole or in part, is a part they rate on its own.
  const picked = useMemo(() => {
    if (readingOnly) return [];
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
  }, [readingOnly, juzSelected, surahsSelected, juzPicks, surahPicks]);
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
      targetAt: settings.goal === 'keep' || readingOnly ? 0 : settings.targetAt,
      // A reader who does no hifz: nothing to memorize or keep, and no hifz plan.
      ...(readingOnly ? { goal: 'keep' as const, hifz: false } : {}),
    }),
    [settings, goalJuz, readingOnly],
  );
  const preview = useMemo(() => withRows(emptySnapshot(), rowsForParts(parts, now)), [parts, now]);
  const curve = useMemo(() => projectCurve(preview, chosen, now), [preview, chosen, now]);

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
      juzGrid(goalJuz, (juz) => setGoalJuz((set) => toggled(set, juz))),
      'Continue',
      goalJuz.size === 0,
      goalJuz.size ? `${goalJuz.size} juz chosen` : undefined,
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
    // One answer for all of it; each part's own answer is a tap away, for the juz that slipped or was forgotten.
    const one = picked.length === 1;
    const strength = strengthOf(picked[0].key);
    const sameStrength = picked.every((part) => strengthOf(part.key) === strength);
    const review = kept.length ? reviewOf(kept[0].key) : null;
    const sameReview = kept.every((part) => reviewOf(part.key) === review);
    const setStrength = (keys: string[], value: Confidence) => setStrengths((current) => ({ ...current, ...Object.fromEntries(keys.map((key) => [key, value])) }));
    const setReview = (keys: string[], value: Reviewed) => setReviews((current) => ({ ...current, ...Object.fromEntries(keys.map((key) => [key, value])) }));
    const all = picked.map((part) => part.key);
    return question(
      'How well do you hold it?',
      'Forgotten is relearned first.',
      <FadingScroll contentContainerStyle={styles.ratings} showsVerticalScrollIndicator={false}>
        <View style={[styles.rating, styles.ratingAll]}>
          <Txt variant="label" style={styles.ratingTitle}>
            {one ? picked[0].label : 'All of it'}
          </Txt>
          <Segmented options={STRENGTHS} value={sameStrength ? strength : null} onPick={(value) => setStrength(all, value)} label={one ? picked[0].label : 'All of it'} />
          {kept.length > 0 ? (
            <>
              <Txt variant="caption" style={styles.ratingSub}>
                Last reviewed
              </Txt>
              <Segmented options={REVIEWS} value={sameReview ? review : null} onPick={(value) => setReview(all, value)} label="Last reviewed" />
            </>
          ) : null}
        </View>
        {one ? null : <PillRow role="checkbox" label="Answer for each part" hint={`${picked.length} parts`} selected={each} onPress={() => setEach((on) => !on)} />}
        {each && !one
          ? picked.map((part) => (
              <View key={part.key} style={styles.rating}>
                <Txt variant="label" style={styles.ratingTitle}>
                  {part.label}
                </Txt>
                <Segmented options={STRENGTHS} value={strengthOf(part.key)} onPick={(value) => setStrength([part.key], value)} label={part.label} />
                {strengthOf(part.key) === 'weak' ? null : (
                  <Segmented options={REVIEWS} value={reviewOf(part.key)} onPick={(value) => setReview([part.key], value)} label={`${part.label}, last reviewed`} />
                )}
              </View>
            ))
          : null}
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
                  : finishLabel
                    ? `Finish around ${finishLabel}`
                    : 'A plan you can grow into'}
            </Txt>
            {readingOnly || keeping ? null : (
              // The finish date is the plan's own projection; a date of their own is a tap away, not a question.
              <Button kind="text" small label={settings.targetAt ? 'Change date' : finishLabel ? 'Adjust' : 'Set a date'} accessibilityHint="Set a finish date" onPress={() => setTargetOpen(true)} style={styles.adjust} />
            )}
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
            <PlanPreview snapshot={preview} settings={chosen} now={now} onChange={setSettings} path />
          </Rise>
        )}
      </FadingScroll>
      <Rise delay={500} style={styles.footer}>
        {failed && (
          <Txt variant="caption" tone="coral" center accessibilityRole="alert" accessibilityLiveRegion="polite">
            Your plan did not save. Try again.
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
  ratingSub: { paddingHorizontal: space.xs, marginTop: space.xs },
  adjust: { alignSelf: 'flex-start', marginLeft: -space.l, marginBottom: -space.m },
  ratingTitle: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 17, paddingHorizontal: space.xs },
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
  readCard: { gap: space.xs, padding: space.l, borderRadius: radius.card, borderWidth: 2, borderColor: hue[readHue].wash, backgroundColor: color.raised },
  readLine: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 18 },
});
