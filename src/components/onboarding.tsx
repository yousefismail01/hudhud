import { SymbolView, type SFSymbol } from 'expo-symbols';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Animated, BackHandler, Easing, FlatList, Pressable, ScrollView, StyleSheet, useAnimatedValue, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ring, Week } from '@/components/intro';
import type { Hue } from '@/components/motion';
import { Pop, Rise } from '@/components/motion';
import { Bubble, Building, Choice, Glow, Headline, ProgressChart, TopBar, TrackChart, WhyCards } from '@/components/onboarding-parts';
import { PlanSummaryCard } from '@/components/plan-summary';
import { Button, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { type AyahRange, juzRange, type Surah, surahRange, surahs, TOTAL_JUZ } from '@/data/quran';
import { useTheme } from '@/hooks/use-theme';
import { type KnownPart, rowsForParts } from '@/lib/parts';
import { DEFAULT_SETTINGS, type Goal, type PlanSettings, projectCurve } from '@/lib/plan';
import { measureRanges } from '@/lib/ranges';
import { emptySnapshot, withRows } from '@/lib/snapshot';
import { type Confidence, DAY_MS } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Front } from '@/ui/intro';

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
type Option<V> = { value: V; label: string; hint?: string; symbol: SFSymbol; hue: Hue };

const GOALS: Option<Goal>[] = [
  { value: 'all', label: 'Memorize the whole Quran', symbol: 'book.closed.fill', hue: 'emerald' },
  { value: 'parts', label: 'Memorize certain juz', symbol: 'square.grid.2x2.fill', hue: 'gold' },
  { value: 'keep', label: 'Keep what I have memorized', symbol: 'shield.lefthalf.filled', hue: 'blue' },
];
const MOTIVES: Option<string>[] = [
  { value: 'habit', label: 'Build a daily habit', symbol: 'flame.fill', hue: 'amber' },
  { value: 'forgetting', label: 'Stop forgetting old parts', symbol: 'arrow.triangle.2.circlepath', hue: 'blue' },
  { value: 'weak', label: 'Fix my weak spots', symbol: 'bandage.fill', hue: 'gold' },
  { value: 'prayer', label: 'Recite more in prayer', symbol: 'moon.stars.fill', hue: 'emerald' },
  { value: 'teacher', label: 'Keep up with a teacher', symbol: 'person.2.fill', hue: 'blue' },
  { value: 'date', label: 'Finish by a certain date', symbol: 'flag.fill', hue: 'amber' },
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
  { value: 1, label: 'In 1 year', hint: 'Intensive', symbol: 'hare.fill', hue: 'amber' },
  { value: 2, label: 'In 2 years', symbol: 'flag.fill', hue: 'gold' },
  { value: 3, label: 'In 3 years', symbol: 'flag.fill', hue: 'gold' },
  { value: 5, label: 'In 5 years', symbol: 'flag.fill', hue: 'blue' },
  { value: 10, label: 'In 10 years', symbol: 'tortoise.fill', hue: 'blue' },
];
const STRENGTHS: { value: Confidence; label: string }[] = [
  { value: 'solid', label: 'Strong' },
  { value: 'shaky', label: 'Shaky' },
  { value: 'weak', label: 'Forgotten' },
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
/** Brings the 34-point segments up to a comfortable touch height. */
const SEGMENT_SLOP = { top: 5, bottom: 5 };
/** The steps that count towards the progress bar, in order. */
const QUESTIONS: Step[] = ['goal', 'goalJuz', 'motives', 'start', 'memorized', 'strength', 'reviewed', 'order', 'schedule', 'target'];

function toggled<V>(set: ReadonlySet<V>, value: V): Set<V> {
  const next = new Set(set);
  if (!next.delete(value)) next.add(value);
  return next;
}

/** Each step slides in from the side it came from. */
function Slide({ id, forward, children }: { id: string; forward: boolean; children: ReactNode }) {
  const value = useAnimatedValue(0);
  useEffect(() => {
    value.setValue(0);
    Animated.timing(value, { toValue: 1, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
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
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const { finishOnboarding } = useStore();
  const [now] = useState(() => Date.now());
  const [step, setStep] = useState<Step>('front');
  const [forwards, setForwards] = useState(true);
  const [start, setStart] = useState<Start>('some');
  const [mode, setMode] = useState<'juz' | 'surah'>('juz');
  const [juzSelected, setJuzSelected] = useState<ReadonlySet<number>>(new Set());
  const [surahsSelected, setSurahsSelected] = useState<ReadonlySet<number>>(new Set());
  const [strengths, setStrengths] = useState<Record<string, Confidence>>({});
  const [reviews, setReviews] = useState<Record<string, Reviewed>>({});
  const [goalJuz, setGoalJuz] = useState<ReadonlySet<number>>(new Set());
  const [motives, setMotives] = useState<ReadonlySet<string>>(new Set());
  const [targetYears, setTargetYears] = useState(0);
  const [settings, setSettings] = useState<PlanSettings>(DEFAULT_SETTINGS);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const gap = Spacing.three;
  const juzSize = Math.floor((Math.min(width, 480) - Spacing.five * 2 - gap * (JUZ_COLUMNS - 1)) / JUZ_COLUMNS);
  const keeping = settings.goal === 'keep';
  const knows = keeping || start !== 'none';

  // Each juz or surah they picked is a part they rate on its own.
  const picked = useMemo(() => {
    if (!knows) return [];
    const juz = [...juzSelected].sort((a, b) => a - b).map((n) => ({ key: `j${n}`, label: `Juz ${n}`, ranges: [juzRange(n)] }));
    const whole = [...surahsSelected]
      .sort((a, b) => a - b)
      .map((n) => ({ key: `s${n}`, label: surahs[n - 1].en, ranges: [surahRange(n)] }));
    return [...juz, ...whole];
  }, [knows, juzSelected, surahsSelected]);
  const size = useMemo(() => measureRanges(picked.flatMap((part) => part.ranges)), [picked]);
  const hasMemorized = picked.length > 0;
  const strengthOf = (key: string): Confidence => strengths[key] ?? 'solid';
  const reviewOf = (key: string): Reviewed => reviews[key] ?? 'week';
  const kept = picked.filter((part) => strengthOf(part.key) !== 'weak');

  const parts = useMemo<KnownPart[]>(
    () =>
      picked.map((part) => ({
        ranges: part.ranges as AyahRange[],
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

  /** A question: the bar, the bubble, the answers, and one way on. */
  const question = (ask: string, hint: string | undefined, body: ReactNode, action = 'Next', disabled = false, note?: string) => (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
      <TopBar onBack={back} progress={progress} />
      <Slide id={step} forward={forwards}>
        <Bubble question={ask} hint={hint} />
        <View style={styles.body}>{body}</View>
        {note ? (
          <T type="caption" style={styles.centered}>
            {note}
          </T>
        ) : null}
        <Button label={action} onPress={next} disabled={disabled} style={styles.next} />
      </Slide>
    </SafeAreaView>
  );
  /** A pause between questions: a wash of colour, one large line, a picture. */
  const pause = (hue: Hue, title: string, art: ReactNode, action: string, text?: string) => (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
      <Glow hue={hue} />
      <TopBar onBack={back} />
      <Slide id={step} forward={forwards}>
        <Rise>
          <Headline>{title}</Headline>
        </Rise>
        {text ? (
          <Rise delay={120}>
            <T color="textSecondary" style={styles.centered}>
              {text}
            </T>
          </Rise>
        ) : null}
        <View style={styles.art}>{art}</View>
        <Button label={action} onPress={next} style={styles.next} />
      </Slide>
    </SafeAreaView>
  );
  function choices<V extends string | number>(options: Option<V>[], isOn: (value: V) => boolean, pick: (value: V) => void, multiple = false) {
    return (
      <ScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
        {options.map((o, index) => (
          <Rise key={o.value} delay={80 + index * 60}>
            <Choice label={o.label} hint={o.hint} symbol={o.symbol} hue={o.hue} selected={isOn(o.value)} multiple={multiple} onPress={() => pick(o.value)} />
          </Rise>
        ))}
      </ScrollView>
    );
  }
  function segments<V extends string>(options: { value: V; label: string }[], value: V | null, onPick: (value: V) => void) {
    return (
      <View style={[styles.segments, { backgroundColor: theme.fill }]}>
        {options.map((o) => (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: value === o.value }}
            onPress={() => onPick(o.value)}
            hitSlop={SEGMENT_SLOP}
            style={[styles.segment, value === o.value && { backgroundColor: theme.pill }]}>
            <T type="caption" bold style={{ color: value === o.value ? theme.onPill : theme.text }}>
              {o.label}
            </T>
          </Pressable>
        ))}
      </View>
    );
  }
  /** One row per part, each with its own answer, and a row on top that sets them all. */
  function ratings<V extends string>(
    list: typeof picked,
    options: { value: V; label: string }[],
    valueOf: (key: string) => V,
    setAll: (value: V) => void,
    setOne: (key: string, value: V) => void,
  ) {
    const first = list.length ? valueOf(list[0].key) : null;
    const same = list.every((part) => valueOf(part.key) === first);
    return (
      <ScrollView contentContainerStyle={styles.ratings} showsVerticalScrollIndicator={false}>
        {list.length > 1 && (
          <View style={styles.rating}>
            <T type="headline">All of it</T>
            {segments(options, same ? first : null, setAll)}
          </View>
        )}
        {list.map((part) => (
          <View key={part.key} style={styles.rating}>
            <T bold>{part.label}</T>
            {segments(options, valueOf(part.key), (value) => setOne(part.key, value))}
          </View>
        ))}
      </ScrollView>
    );
  }
  const juzGrid = (selected: ReadonlySet<number>, onToggle: (juz: number) => void): ReactNode => (
    <ScrollView contentContainerStyle={[styles.juzGrid, { gap }]} showsVerticalScrollIndicator={false}>
      {Array.from({ length: TOTAL_JUZ }, (_, i) => i + 1).map((juz) => {
        const on = selected.has(juz);
        return (
          <Pressable
            key={juz}
            accessibilityRole="checkbox"
            accessibilityLabel={`Juz ${juz}`}
            accessibilityState={{ checked: on }}
            onPress={() => onToggle(juz)}
            style={[styles.juz, { width: juzSize, height: juzSize, borderRadius: juzSize / 2, backgroundColor: on ? theme.pill : theme.card }]}>
            <T type="headline" style={{ color: on ? theme.onPill : theme.text }}>
              {juz}
            </T>
          </Pressable>
        );
      })}
    </ScrollView>
  );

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
      juzGrid(goalJuz, (juz) => setGoalJuz((set) => toggled(set, juz))),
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
      <Pop delay={200}>
        <Week width={width - Spacing.five * 2} height={280} />
      </Pop>,
      "Let's go",
    );
  }

  if (step === 'start') {
    return question('Where are you starting?', undefined, choices(STARTS, (value) => start === value, setStart));
  }

  if (step === 'memorized') {
    const renderSurah = ({ item }: { item: Surah }) => {
      const selected = surahsSelected.has(item.n);
      return (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={`${item.en}, ${item.ayahs} ayahs`}
          accessibilityState={{ checked: selected }}
          onPress={() => setSurahsSelected((set) => toggled(set, item.n))}
          style={[styles.surahRow, { borderBottomColor: theme.line }]}>
          <T type="caption" bold style={styles.surahNumber}>
            {item.n}
          </T>
          <View style={styles.flex}>
            <T bold={selected}>{item.en}</T>
            <T type="caption">{item.ayahs} ayahs</T>
          </View>
          <T color="textSecondary">{item.ar}</T>
          <SymbolView name={selected ? 'checkmark.circle.fill' : 'circle'} size={24} tintColor={selected ? theme.accent : theme.line} />
        </Pressable>
      );
    };
    return question(
      'What have you memorized?',
      'Include parts you have forgotten.',
      <>
        {segments(
          [
            { value: 'juz', label: 'By juz' },
            { value: 'surah', label: 'By surah' },
          ],
          mode,
          setMode,
        )}
        <View style={styles.flex}>
          {mode === 'juz' ? (
            juzGrid(juzSelected, (juz) => setJuzSelected((set) => toggled(set, juz)))
          ) : (
            <FlatList
              data={surahs}
              keyExtractor={(item) => String(item.n)}
              renderItem={renderSurah}
              extraData={surahsSelected}
              initialNumToRender={12}
              showsVerticalScrollIndicator={false}
            />
          )}
        </View>
      </>,
      hasMemorized ? 'Next' : 'Nothing yet',
      keeping && !hasMemorized,
      hasMemorized
        ? `About ${Math.max(1, Math.round(size.pages))} pages selected`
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
      <ScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
        <T type="headline">Days</T>
        <View style={styles.days}>
          {WEEKDAYS.map((name, index) => {
            const on = settings.days[index];
            return (
              <Pressable
                key={name}
                accessibilityRole="checkbox"
                accessibilityLabel={name}
                accessibilityState={{ checked: on, disabled: on && count === 1 }}
                onPress={() => toggleDay(index)}
                style={[styles.day, { backgroundColor: on ? theme.pill : theme.card }]}>
                <T bold style={{ color: on ? theme.onPill : theme.textSecondary }}>
                  {name[0]}
                </T>
              </Pressable>
            );
          })}
        </View>
        <T type="caption">
          {count === 7
            ? 'Every day'
            : count === 1
              ? '1 day a week. The plan needs at least one day.'
              : `${count} days a week. The others are rest days.`}
        </T>
        <T type="headline" style={styles.sectionTitle}>
          Minutes on those days
        </T>
        <View style={styles.minutes}>
          {MINUTES.map((minutes) => {
            const on = settings.minutes === minutes;
            return (
              <Pressable
                key={minutes}
                accessibilityRole="radio"
                accessibilityLabel={`${minutes} minutes`}
                accessibilityState={{ selected: on }}
                onPress={() => setSettings((current) => ({ ...current, minutes }))}
                style={[styles.minute, on ? { backgroundColor: theme.pill } : { borderWidth: 1, borderColor: theme.line }]}>
                <T type="title" style={{ color: on ? theme.onPill : theme.text }}>
                  {minutes}
                </T>
                <T type="caption" style={{ color: on ? theme.onPill : theme.textSecondary }}>
                  min
                </T>
              </Pressable>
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
      <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
        <Glow hue="emerald" />
        <View style={styles.building}>
          <Rise>
            <Headline>Building your plan</Headline>
          </Rise>
          <Building onDone={next} />
        </View>
      </SafeAreaView>
    );
  }

  const finishLabel = curve.finishAt ? new Date(curve.finishAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : null;
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
      <Glow hue="emerald" />
      <TopBar onBack={saving ? undefined : back} />
      <ScrollView contentContainerStyle={styles.summary} showsVerticalScrollIndicator={false}>
        <Rise>
          <T type="caption" bold color="accent" style={styles.centered}>
            Your plan is ready
          </T>
          <Headline>{keeping ? 'Keep what you have, for life' : finishLabel ? `Finish around ${finishLabel}` : 'A plan you can grow into'}</Headline>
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
          <PlanSummaryCard snapshot={preview} settings={chosen} now={now} onChange={setSettings} />
        </Rise>
      </ScrollView>
      {failed && (
        <T type="caption" color="warn" accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.centered}>
          Your plan did not save. Your answers are still here, so try again.
        </T>
      )}
      <Rise delay={500}>
        <Button label={failed ? 'Try again' : 'Commit to my plan'} busy={saving} onPress={finish} style={styles.next} />
      </Rise>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: Spacing.five, paddingBottom: Spacing.three, gap: Spacing.three },
  flex: { flex: 1, gap: Spacing.four },
  body: { flex: 1, gap: Spacing.three },
  art: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  stretch: { alignSelf: 'stretch' },
  centered: { textAlign: 'center' },
  next: { alignSelf: 'center', minWidth: 200 },
  list: { gap: Spacing.three, paddingBottom: Spacing.four },
  segments: { flexDirection: 'row', borderRadius: 20, padding: 3 },
  segment: { flex: 1, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 17 },
  juzGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingVertical: Spacing.two },
  juz: { alignItems: 'center', justifyContent: 'center' },
  surahRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 56, borderBottomWidth: StyleSheet.hairlineWidth },
  surahNumber: { width: 28, textAlign: 'center' },
  ratings: { gap: Spacing.four, paddingBottom: Spacing.four },
  rating: { gap: Spacing.two },
  days: { flexDirection: 'row', justifyContent: 'space-between' },
  day: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  minutes: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three, justifyContent: 'center' },
  minute: { width: 92, height: 92, borderRadius: 46, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { marginTop: Spacing.three },
  building: { flex: 1, justifyContent: 'center', gap: Spacing.six },
  summary: { gap: Spacing.four, paddingBottom: Spacing.four },
});
