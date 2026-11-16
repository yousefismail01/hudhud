import { SymbolView, type SFSymbol } from 'expo-symbols';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Animated, BackHandler, Easing, FlatList, ScrollView, StyleSheet, useAnimatedValue, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Pop, PressScale, Rise } from '@/components/motion';
import {
  Building,
  Choice,
  FadingScroll,
  Glow,
  KnownCluster,
  ProgressChart,
  Question,
  Ring,
  Segmented,
  TopBar,
  TrackChart,
  WhyCards,
} from '@/components/onboarding-parts';
import { LONG_SURAH_PAGES, PagePickerSheet, PartialFill, pagesOfRange } from '@/components/onboarding-pages';
import { PlanPreview } from '@/components/plan-preview';
import { juzRange, type Surah, surahRange, surahs, TOTAL_JUZ } from '@/data/quran';
import { type KnownPart, partRanges, rowsForParts } from '@/lib/parts';
import { DEFAULT_SETTINGS, type Goal, type PlanSettings, projectCurve } from '@/lib/plan';
import { measureRanges } from '@/lib/ranges';
import { emptySnapshot, withRows } from '@/lib/snapshot';
import { type Confidence, DAY_MS } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Bird, BirdStage } from '@/ui/bird';
import { Button, feel } from '@/ui/core';
import { Front } from '@/ui/intro';
import { SurahName } from '@/ui/surah';
import { color, hue, type HueName, margin, motion, radius, ratingHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * The opening flow, in the order a reciter meets it: the front screen, what
 * they want, why this works, what they know, when they can recite, then the
 * plan being built and shown.
 */
type Step =
  | 'front'
  | 'goal'
  | 'goalJuz'
  | 'motives'
  | 'track'
  | 'why'
  | 'knowIntro'
  | 'start'
  | 'memorized'
  | 'strength'
  | 'reviewed'
  | 'fact'
  | 'order'
  | 'schedule'
  | 'target'
  | 'building'
  | 'summary';
type Start = 'none' | 'some' | 'most';
type Reviewed = 'week' | 'month' | 'longer';
type Option<V> = { value: V; label: string; hint?: string; symbol: SFSymbol; hue: HueName };

const GOALS: Option<Goal>[] = [
  { value: 'all', label: 'Memorize the whole Quran', symbol: 'book.closed.fill', hue: 'emerald' },
  { value: 'parts', label: 'Memorize certain juz', symbol: 'square.grid.2x2.fill', hue: 'gold' },
  { value: 'keep', label: 'Keep what I have memorized', symbol: 'shield.lefthalf.filled', hue: 'blue' },
];
const MOTIVES: Option<string>[] = [
  { value: 'habit', label: 'Build a daily habit', symbol: 'flame.fill', hue: 'gold' },
  { value: 'forgetting', label: 'Stop forgetting old parts', symbol: 'arrow.triangle.2.circlepath', hue: 'blue' },
  { value: 'weak', label: 'Fix my weak spots', symbol: 'bandage.fill', hue: 'sand' },
  { value: 'prayer', label: 'Recite more in prayer', symbol: 'moon.stars.fill', hue: 'emerald' },
  { value: 'teacher', label: 'Keep up with a teacher', symbol: 'person.2.fill', hue: 'blue' },
  { value: 'date', label: 'Finish by a certain date', symbol: 'flag.fill', hue: 'coral' },
  { value: 'steady', label: 'Go at a pace I can keep', symbol: 'tortoise.fill', hue: 'emerald' },
];
const STARTS: Option<Start>[] = [
  { value: 'none', label: 'I am just starting', hint: 'Nothing memorized yet', symbol: 'leaf.fill', hue: 'emerald' },
  { value: 'some', label: 'I have memorized some', hint: 'A few surahs or juz', symbol: 'book.fill', hue: 'gold' },
  { value: 'most', label: 'I have memorized most or all', hint: 'I mainly need to keep it', symbol: 'checkmark.seal.fill', hue: 'blue' },
];
const ORDERS: Option<PlanSettings['direction']>[] = [
  { value: 'end', label: 'From the end', hint: `Start at ${surahs[surahs.length - 1].en} and work backward. The usual way to begin.`, symbol: 'arrow.uturn.backward', hue: 'emerald' },
  { value: 'start', label: 'From the beginning', hint: `Start at ${surahs[0].en} and work forward`, symbol: 'arrow.forward', hue: 'gold' },
];
const TARGETS: Option<number>[] = [
  { value: 0, label: 'No target date', hint: 'Show me when I would finish', symbol: 'infinity', hue: 'emerald' },
  { value: 1, label: 'In 1 year', hint: 'Intensive', symbol: 'hare.fill', hue: 'coral' },
  { value: 2, label: 'In 2 years', symbol: 'flag.fill', hue: 'gold' },
  { value: 3, label: 'In 3 years', symbol: 'flag.fill', hue: 'gold' },
  { value: 5, label: 'In 5 years', symbol: 'flag.fill', hue: 'blue' },
  { value: 10, label: 'In 10 years', symbol: 'tortoise.fill', hue: 'blue' },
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
const JUZ_COLUMNS = 6;
/** Below this a juz dot is too small to tap, so the grid drops a column. */
const MIN_TARGET = 44;
/** The steps that count towards the progress bar, in order. */
const QUESTIONS: Step[] = ['goal', 'goalJuz', 'motives', 'start', 'memorized', 'strength', 'reviewed', 'order', 'schedule', 'target'];

function toggled<V>(set: ReadonlySet<V>, value: V): Set<V> {
  const next = new Set(set);
  if (!next.delete(value)) next.add(value);
  return next;
}

/** "8 of 20 pages", or "1 page" when the whole is not worth saying. */
function pagesWord(picked: number, total: number): string {
  return `${picked} of ${total} ${total === 1 ? 'page' : 'pages'}`;
}

/** Each step slides in from the side it came from. */
function Slide({ id, forward, children }: { id: string; forward: boolean; children: ReactNode }) {
  const value = useAnimatedValue(0);
  useEffect(() => {
    value.setValue(0);
    Animated.timing(value, { toValue: 1, duration: motion.step, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [id, value]);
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
  const { width } = useWindowDimensions();
  const { finishOnboarding } = useStore();
  const [now] = useState(() => Date.now());
  const [step, setStep] = useState<Step>('front');
  const [forwards, setForwards] = useState(true);
  const [start, setStart] = useState<Start>('some');
  const [mode, setMode] = useState<'juz' | 'surah'>('juz');
  const [juzSelected, setJuzSelected] = useState<ReadonlySet<number>>(new Set());
  const [surahsSelected, setSurahsSelected] = useState<ReadonlySet<number>>(new Set());
  // Pages picked from a juz or a surah that is only partly known (a whole one lives in the sets above).
  const [juzPicks, setJuzPicks] = useState<Record<number, number[]>>({});
  const [surahPicks, setSurahPicks] = useState<Record<number, number[]>>({});
  // While on, tapping a juz opens its pages instead of toggling all of it.
  const [detail, setDetail] = useState(false);
  const [opened, setOpened] = useState<{ kind: 'juz' | 'surah'; n: number } | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [strengths, setStrengths] = useState<Record<string, Confidence>>({});
  const [reviews, setReviews] = useState<Record<string, Reviewed>>({});
  const [goalJuz, setGoalJuz] = useState<ReadonlySet<number>>(new Set());
  const [motives, setMotives] = useState<ReadonlySet<string>>(new Set());
  const [targetYears, setTargetYears] = useState(0);
  const [settings, setSettings] = useState<PlanSettings>(DEFAULT_SETTINGS);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const gap = space.s;
  const inner = Math.min(width, 480) - margin.screen * 2;
  const fit = (columns: number) => Math.floor((inner - gap * (columns - 1)) / columns);
  const juzSize = fit(JUZ_COLUMNS) >= MIN_TARGET ? fit(JUZ_COLUMNS) : fit(JUZ_COLUMNS - 1);
  // The minute choices sit five across in one row, like the days above them.
  const minuteSize = Math.min(80, fit(MINUTES.length));
  const keeping = settings.goal === 'keep';
  const knows = keeping || start !== 'none';

  // Each juz or surah they picked, whole or in part, is a part they rate on its own.
  const picked = useMemo(() => {
    if (!knows) return [];
    const numbers = (record: Record<number, number[]>) => Object.keys(record).map(Number).sort((a, b) => a - b);
    const juz = [...juzSelected].sort((a, b) => a - b).map((n) => ({ key: `j${n}`, label: `Juz ${n}`, known: { juz: [n] } }));
    const someJuz = numbers(juzPicks).map((n) => ({
      key: `jp${n}`,
      label: `Juz ${n}, ${pagesWord(juzPicks[n].length, pagesOfRange(juzRange(n)).length)}`,
      known: { pages: [{ within: juzRange(n), pages: juzPicks[n] }] },
    }));
    const whole = [...surahsSelected].sort((a, b) => a - b).map((n) => ({ key: `s${n}`, label: surahs[n - 1].en, known: { surahs: [n] } }));
    const someSurahs = numbers(surahPicks).map((n) => ({
      key: `sp${n}`,
      label: `${surahs[n - 1].en}, ${pagesWord(surahPicks[n].length, pagesOfRange(surahRange(n)).length)}`,
      known: { pages: [{ within: surahRange(n), pages: surahPicks[n] }] },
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
      targetAt: settings.goal === 'keep' ? 0 : settings.targetAt,
    }),
    [settings, goalJuz, motives],
  );
  const preview = useMemo(() => withRows(emptySnapshot(), rowsForParts(parts, now)), [parts, now]);
  const curve = useMemo(() => projectCurve(preview, chosen, now), [preview, chosen, now]);

  const flow: Step[] = [
    'front',
    'goal',
    ...(settings.goal === 'parts' ? (['goalJuz'] as Step[]) : []),
    'motives',
    'track',
    'why',
    'knowIntro',
    ...(keeping ? [] : (['start'] as Step[])),
    ...(knows ? (['memorized'] as Step[]) : []),
    ...(hasMemorized ? (['strength'] as Step[]) : []),
    ...(kept.length > 0 ? (['reviewed'] as Step[]) : []),
    'fact',
    ...(keeping ? [] : (['order'] as Step[])),
    'schedule',
    ...(keeping ? [] : (['target'] as Step[])),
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
  const asked = flow.filter((s) => QUESTIONS.includes(s));
  const progress = QUESTIONS.includes(step) ? (asked.indexOf(step) + 1) / (asked.length + 1) : undefined;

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
      await finishOnboarding(chosen, parts);
    } catch {
      setSaving(false);
      setFailed(true);
    }
  };

  /** A question: the bar, the question, the answers, and one white way on. */
  const question = (ask: string, hint: string | undefined, body: ReactNode, action = 'Next', disabled = false, note?: string) => (
    <SafeAreaView style={styles.screen}>
      <TopBar onBack={back} progress={progress} />
      <Slide id={step} forward={forwards}>
        <Question question={ask} hint={hint} />
        <View style={styles.body}>{body}</View>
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
  /** A pause between questions: a wash of colour, one large line, a picture. */
  const pause = (tone: HueName, title: string, art: ReactNode, action: string, text?: string) => (
    <SafeAreaView style={styles.screen}>
      <Glow tone={tone} />
      <TopBar onBack={back} />
      <Slide id={step} forward={forwards}>
        <Rise style={styles.head}>
          <Bird mood="encourage" size={128} />
          <Txt variant="display" center accessibilityRole="header" lineBreakStrategyIOS="push-out">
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
  function choices<V extends string | number>(options: Option<V>[], isOn: (value: V) => boolean, pick: (value: V) => void, multiple = false) {
    return (
      <FadingScroll
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        accessibilityRole={multiple ? undefined : 'radiogroup'}>
        {options.map((o, index) => (
          <Rise key={o.value} delay={80 + index * 60}>
            <Choice label={o.label} hint={o.hint} symbol={o.symbol} tone={o.hue} selected={isOn(o.value)} multiple={multiple} onPress={() => pick(o.value)} />
          </Rise>
        ))}
      </FadingScroll>
    );
  }
  /** One row per part, each with its own answer, and a row on top that sets them all. */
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
            <Txt variant="title">All of it</Txt>
            <Segmented options={options} value={same ? first : null} onPick={setAll} label="All of it" />
          </View>
        )}
        {list.map((part) => (
          <View key={part.key} style={styles.rating}>
            <Txt variant="label">{part.label}</Txt>
            <Segmented options={options} value={valueOf(part.key)} onPick={(value) => setOne(part.key, value)} label={part.label} />
          </View>
        ))}
      </FadingScroll>
    );
  }
  const juzGrid = (
    selected: ReadonlySet<number>,
    onToggle: (juz: number) => void,
    tone: HueName,
    /** Passing these lets a juz be opened to its pages. */
    pages?: { picks: Record<number, number[]>; onOpen: (juz: number) => void },
  ): ReactNode => (
    <ScrollView contentContainerStyle={[styles.juzGrid, { gap }]} showsVerticalScrollIndicator={false}>
      {Array.from({ length: TOTAL_JUZ }, (_, i) => i + 1).map((juz) => {
        const on = selected.has(juz);
        const some = pages?.picks[juz]?.length ?? 0;
        const total = pages ? pagesOfRange(juzRange(juz)).length : 0;
        const part = !on && some > 0;
        return (
          <PressScale
            key={juz}
            accessibilityRole="checkbox"
            accessibilityLabel={part ? `Juz ${juz}, ${pagesWord(some, total)}` : `Juz ${juz}`}
            accessibilityState={{ checked: part ? 'mixed' : on }}
            accessibilityActions={pages ? [{ name: 'activate', label: 'Choose pages' }, { name: 'longpress', label: 'Choose pages' }] : undefined}
            onAccessibilityAction={pages ? () => pages.onOpen(juz) : undefined}
            onLongPress={pages ? () => {
              feel.select();
              pages.onOpen(juz);
            } : undefined}
            onPress={() => {
              feel.select();
              if (pages && detail) pages.onOpen(juz);
              else onToggle(juz);
            }}
            style={[
              styles.juz,
              { width: juzSize, height: juzSize, borderRadius: juzSize / 2 },
              on && { backgroundColor: hue[tone].base, borderColor: hue[tone].base },
              part && { borderColor: hue[tone].base },
            ]}>
            {part ? <PartialFill share={some / total} size={juzSize} tone={tone} /> : null}
            <Txt variant="label" numberOfLines={1} adjustsFontSizeToFit style={[styles.juzLabel, on && { color: hue[tone].ink }]}>
              {juz}
            </Txt>
          </PressScale>
        );
      })}
    </ScrollView>
  );

  /** Pick pages of a juz or surah: all of them is the whole, none is nothing, anything between is a part. */
  const setPages = (kind: 'juz' | 'surah', n: number, pages: ReadonlySet<number>, every: number) => {
    const whole = pages.size === every;
    (kind === 'juz' ? setJuzSelected : setSurahsSelected)((set) => {
      const next = new Set(set);
      if (whole) next.add(n);
      else next.delete(n);
      return next;
    });
    (kind === 'juz' ? setJuzPicks : setSurahPicks)((record) => {
      const next = { ...record };
      delete next[n];
      if (!whole && pages.size > 0) next[n] = [...pages].sort((a, b) => a - b);
      return next;
    });
  };
  const open = (kind: 'juz' | 'surah', n: number) => {
    setOpened({ kind, n });
    setSheetOpen(true);
  };

  if (step === 'front') return <Front onDone={next} />;

  if (step === 'goal') {
    return question(
      'What is your main goal?',
      undefined,
      choices(GOALS, (value) => settings.goal === value, (goal) => setSettings((current) => ({ ...current, goal }))),
    );
  }

  if (step === 'goalJuz') {
    return question(
      'Which juz do you want?',
      'Choose as many as you like.',
      juzGrid(goalJuz, (juz) => setGoalJuz((set) => toggled(set, juz)), 'gold'),
      'Next',
      goalJuz.size === 0,
    );
  }

  if (step === 'motives') {
    return question(
      'Anything else you want from this?',
      undefined,
      choices(MOTIVES, (value) => motives.has(value), (value) => setMotives((set) => toggled(set, value)), true),
      motives.size === 0 ? 'Nothing else' : 'Next',
    );
  }

  if (step === 'track') {
    return pause(
      'emerald',
      'Review is what keeps you on track',
      <Rise delay={250} style={styles.stretch}>
        <TrackChart />
      </Rise>,
      'Next',
      'What you review stays with you. What you leave alone fades.',
    );
  }

  if (step === 'why') return pause('blue', 'Why this plan works', <WhyCards />, "Let's go");

  if (step === 'knowIntro') {
    return pause(
      'gold',
      keeping ? 'Now, what have you memorized?' : "Now let's talk about what you know",
      <KnownCluster width={width - margin.screen * 2} height={280} />,
      "Let's go",
    );
  }

  if (step === 'start') {
    return question('Where are you starting?', undefined, choices(STARTS, (value) => start === value, setStart));
  }

  if (step === 'memorized') {
    const renderSurah = ({ item }: { item: Surah }) => {
      const selected = surahsSelected.has(item.n);
      const total = pagesOfRange(surahRange(item.n)).length;
      const long = total > LONG_SURAH_PAGES;
      const some = surahPicks[item.n]?.length ?? 0;
      const part = !selected && some > 0;
      return (
        <View style={styles.surahItem}>
          <PressScale
            accessibilityRole="checkbox"
            accessibilityLabel={part ? `${item.en}, part, ${pagesWord(some, total)}` : `${item.en}, ${item.ayahs} ayahs`}
            accessibilityState={{ checked: part ? 'mixed' : selected }}
            onPress={() => {
              feel.select();
              toggleWhole('surah', item.n);
            }}
            style={styles.surahRow}>
            <Txt variant="caption" style={styles.surahNumber}>
              {item.n}
            </Txt>
            <View style={styles.grow}>
              <Txt variant="label" tone={selected || part ? 'emerald' : 'text'}>
                {item.en}
              </Txt>
              <Txt variant="caption">{part ? `Part, ${pagesWord(some, total)}` : `${item.ayahs} ayahs`}</Txt>
            </View>
            <SurahName surah={item} tone="muted" />
            <SymbolView
              name={selected ? 'checkmark.circle.fill' : part ? 'circle.lefthalf.filled' : 'circle'}
              size={24}
              tintColor={selected || part ? hue.emerald.base : color.faint}
            />
          </PressScale>
          {long ? (
            <PressScale
              accessibilityRole="button"
              accessibilityLabel={`Choose pages of ${item.en}`}
              onPress={() => {
                feel.select();
                open('surah', item.n);
              }}
              style={styles.pagesButton}>
              <Txt variant="caption" tone="emerald">
                Pages
              </Txt>
              <SymbolView name="chevron.right" size={11} weight="semibold" tintColor={hue.emerald.base} />
            </PressScale>
          ) : null}
        </View>
      );
    };
    const toggleWhole = (kind: 'juz' | 'surah', n: number) => {
      const set = kind === 'juz' ? juzSelected : surahsSelected;
      (kind === 'juz' ? setJuzSelected : setSurahsSelected)(toggled(set, n));
      (kind === 'juz' ? setJuzPicks : setSurahPicks)((record) => {
        const next = { ...record };
        delete next[n];
        return next;
      });
    };
    const within = opened ? (opened.kind === 'juz' ? juzRange(opened.n) : surahRange(opened.n)) : null;
    const openedPages = within ? pagesOfRange(within) : [];
    const openedPicked: ReadonlySet<number> = !opened
      ? new Set()
      : (opened.kind === 'juz' ? juzSelected : surahsSelected).has(opened.n)
        ? new Set(openedPages)
        : new Set((opened.kind === 'juz' ? juzPicks : surahPicks)[opened.n] ?? []);
    return question(
      'What have you memorized?',
      'Include parts you have forgotten.',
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
            juzGrid(juzSelected, (juz) => toggleWhole('juz', juz), 'emerald', { picks: juzPicks, onOpen: (juz) => open('juz', juz) })
          ) : (
            <FlatList
              data={surahs}
              keyExtractor={(item) => String(item.n)}
              renderItem={renderSurah}
              extraData={[surahsSelected, surahPicks]}
              initialNumToRender={12}
              showsVerticalScrollIndicator={false}
            />
          )}
        </View>
        {mode === 'juz' ? (
          <PressScale
            accessibilityRole="button"
            accessibilityLabel={detail ? 'Done choosing pages' : 'Part of a juz? Choose pages'}
            accessibilityState={{ selected: detail }}
            onPress={() => {
              feel.select();
              setDetail((on) => !on);
            }}
            style={[styles.partToggle, detail && { backgroundColor: hue.emerald.wash, borderColor: hue.emerald.base }]}>
            <SymbolView name="square.grid.3x3" size={18} tintColor={detail ? hue.emerald.base : color.muted} />
            <Txt variant="label" style={styles.grow}>
              {detail ? 'Tap a juz to choose its pages' : 'Part of a juz?'}
            </Txt>
            <Txt variant="label" tone="emerald">
              {detail ? 'Done' : 'Choose pages'}
            </Txt>
          </PressScale>
        ) : null}
        <PagePickerSheet
          visible={sheetOpen}
          title={opened ? (opened.kind === 'juz' ? `Juz ${opened.n}` : surahs[opened.n - 1].en) : ''}
          within={within ?? { start: 1, end: 1 }}
          pages={openedPages}
          selected={openedPicked}
          onChange={(next) => opened && setPages(opened.kind, opened.n, next, openedPages.length)}
          onClose={() => setSheetOpen(false)}
        />
      </>,
      // When keeping, the button waits for a choice, so it says Next rather than offering a disabled "Nothing yet".
      hasMemorized || keeping ? 'Next' : 'Nothing yet',
      keeping && !hasMemorized,
      hasMemorized
        ? `About ${Math.max(1, Math.round(size.pages))} ${Math.round(size.pages) <= 1 ? 'page' : 'pages'} selected`
        : keeping
          ? 'Choose what you know, or go back and pick a goal to memorize.'
          : undefined,
    );
  }

  if (step === 'strength') {
    return question(
      'How well do you know it?',
      'Be honest. The plan repairs what is shaky and brings back what is forgotten.',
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
      'What has waited longest comes up first.',
      ratings(
        kept,
        REVIEWS,
        reviewOf,
        (value) => setReviews((current) => ({ ...current, ...Object.fromEntries(kept.map((part) => [part.key, value])) })),
        (key, value) => setReviews((current) => ({ ...current, [key]: value })),
      ),
    );
  }

  if (step === 'fact') {
    return pause(
      'emerald',
      hasMemorized ? 'Got it. We will keep it safe' : 'A small start, kept daily',
      <Pop delay={200}>
        <Ring size={Math.min(width - 140, 230)} />
      </Pop>,
      'Set up my days',
      hasMemorized
        ? 'Everything you know comes round on a cycle, and weaker pages come round twice as often.'
        : 'A few lines a day, reviewed before anything new, is how the whole Quran gets memorized.',
    );
  }

  if (step === 'order') {
    return question(
      'Which order will you memorize in?',
      undefined,
      choices(ORDERS, (value) => settings.direction === value, (direction) => setSettings((current) => ({ ...current, direction }))),
    );
  }

  if (step === 'schedule') {
    const count = settings.days.filter(Boolean).length;
    const toggleDay = (index: number) =>
      setSettings((current) => {
        const days = current.days.map((on, i) => (i === index ? !on : on));
        return days.some(Boolean) ? { ...current, days } : current;
      });
    return question(
      'When will you recite?',
      'Less, kept daily, beats more that slips.',
      <ScrollView contentContainerStyle={styles.schedule} showsVerticalScrollIndicator={false}>
        <Txt variant="body">Days</Txt>
        <View style={styles.days}>
          {WEEKDAYS.map((name, index) => {
            const on = settings.days[index];
            return (
              <View key={name} style={styles.daySlot}>
                <PressScale
                  accessibilityRole="checkbox"
                  accessibilityLabel={name}
                  accessibilityState={{ checked: on, disabled: on && count === 1 }}
                  // The last day left cannot be turned off, so it takes no press at all rather than giving under the finger and doing nothing.
                  disabled={on && count === 1}
                  onPress={() => {
                    feel.select();
                    toggleDay(index);
                  }}
                  style={[styles.day, on && { backgroundColor: hue.emerald.base, borderColor: hue.emerald.base }]}>
                  <Txt variant="label" numberOfLines={1} adjustsFontSizeToFit style={{ color: on ? hue.emerald.ink : color.muted }}>
                    {name[0]}
                  </Txt>
                </PressScale>
              </View>
            );
          })}
        </View>
        <Txt variant="caption">
          {count === 7
            ? 'Every day'
            : count === 1
              ? '1 day a week. The plan needs at least one day.'
              : `${count} days a week. The others are rest days.`}
        </Txt>
        <Txt variant="body" style={styles.sectionTitle}>
          Minutes on those days
        </Txt>
        <View style={styles.minutes} accessibilityRole="radiogroup">
          {MINUTES.map((minutes) => {
            const on = settings.minutes === minutes;
            return (
              <PressScale
                key={minutes}
                accessibilityRole="radio"
                accessibilityLabel={`${minutes} minutes`}
                accessibilityState={{ selected: on }}
                onPress={() => {
                  feel.select();
                  setSettings((current) => ({ ...current, minutes }));
                }}
                style={[styles.minute, { width: minuteSize, height: minuteSize }, on && { backgroundColor: hue.emerald.base, borderColor: hue.emerald.base }]}>
                <Txt variant="title" style={on ? { color: hue.emerald.ink } : undefined}>
                  {minutes}
                </Txt>
                <Txt variant="caption" style={on ? { color: hue.emerald.ink } : undefined}>
                  min
                </Txt>
              </PressScale>
            );
          })}
        </View>
      </ScrollView>,
    );
  }

  if (step === 'target') {
    return question(
      'Do you have a finish date in mind?',
      'We will tell you plainly whether your minutes can reach it.',
      choices(
        TARGETS,
        (value) => targetYears === value,
        (years) => {
          setTargetYears(years);
          setSettings((current) => ({ ...current, targetAt: years ? now + years * 365 * DAY_MS : 0 }));
        },
      ),
      'Build my plan',
    );
  }

  if (step === 'building') {
    return (
      <SafeAreaView style={styles.screen}>
        <Glow tone="emerald" />
        <View style={styles.building}>
          <Building onDone={next} />
        </View>
      </SafeAreaView>
    );
  }

  const finishLabel = curve.finishAt ? new Date(curve.finishAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : null;
  return (
    <SafeAreaView style={styles.screen}>
      <Glow tone="emerald" />
      <TopBar onBack={saving ? undefined : back} />
      <FadingScroll contentContainerStyle={styles.summary} showsVerticalScrollIndicator={false}>
        <Rise style={styles.head}>
          <Txt variant="micro" tone="emerald" center>
            Your plan is ready
          </Txt>
          <Txt variant="display" center accessibilityRole="header" lineBreakStrategyIOS="push-out">
            {keeping ? 'Keep what you have, for life' : finishLabel ? `Finish around ${finishLabel}` : 'A plan you can grow into'}
          </Txt>
        </Rise>
        {!keeping && curve.pages.length > 1 && (
          <Rise delay={200}>
            <ProgressChart
              pages={curve.pages}
              startLabel={`Today, ${Math.round(curve.pages[0])} pages`}
              endLabel={
                finishLabel
                  ? `${finishLabel}, ${Math.round(curve.pages[curve.pages.length - 1])} pages`
                  : `${Math.round(curve.pages[curve.pages.length - 1])} pages in 10 years`
              }
            />
          </Rise>
        )}
        <Rise delay={350}>
          <PlanPreview snapshot={preview} settings={chosen} now={now} onChange={setSettings} />
        </Rise>
      </FadingScroll>
      <Rise delay={500} style={styles.footer}>
        {failed && (
          <Txt variant="caption" tone="coral" center accessibilityRole="alert" accessibilityLiveRegion="polite">
            Your plan did not save. Your answers are still here, so try again.
          </Txt>
        )}
        <Button label={failed ? 'Try again' : 'Commit to my plan'} busy={saving} onPress={finish} />
      </Rise>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas, paddingHorizontal: margin.screen },
  flex: { flex: 1, gap: space.xl },
  grow: { flex: 1 },
  body: { flex: 1, gap: space.l },
  art: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  stretch: { alignSelf: 'stretch' },
  head: { gap: space.m, paddingTop: space.l },
  footer: { gap: space.s, paddingTop: space.s, paddingBottom: space.s },
  list: { flexGrow: 1, justifyContent: 'flex-end', gap: space.s, paddingBottom: space.s },
  juzGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingVertical: space.s },
  juz: { alignItems: 'center', justifyContent: 'center', backgroundColor: color.surface, borderWidth: 1, borderColor: color.hairline },
  juzLabel: { fontSize: 17, lineHeight: 22 },
  surahRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    flex: 1,
    minHeight: 60,
    paddingVertical: space.s,
  },
  surahItem: { flexDirection: 'row', alignItems: 'center', gap: space.s, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.hairline },
  pagesButton: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, minWidth: 44, paddingLeft: space.s },
  partToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 48,
    paddingHorizontal: space.l,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: color.hairline,
    backgroundColor: color.surface,
  },
  surahNumber: { width: 28, textAlign: 'center' },
  ratings: { gap: space.xl, paddingBottom: space.l },
  rating: { gap: space.s },
  ratingAll: { paddingBottom: space.l, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.hairline },
  schedule: { gap: space.m, paddingBottom: space.l },
  days: { flexDirection: 'row', gap: space.xs },
  daySlot: { flex: 1, maxWidth: 56 },
  day: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.hairline,
  },
  minutes: { flexDirection: 'row', gap: space.s },
  // Five across in one row, like the days above, rather than three and two.
  minute: {
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.hairline,
  },
  sectionTitle: { marginTop: space.l },
  building: { flex: 1, justifyContent: 'center' },
  summary: { gap: space.xl, paddingBottom: space.l },
});
