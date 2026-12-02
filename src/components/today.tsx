import { router } from '@/lib/router';
import { type SFSymbol, SymbolView } from 'expo-symbols';
import { useScrollToTop } from 'expo-router';
import { IsFocusedContext } from 'expo-router/build/react-navigation/core/useIsFocused';
import { type ComponentRef, createContext, type ReactNode, use, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Rise, useReducedMotion } from '@/components/motion';
import { MAX_MINUTES, MIN_MINUTES, STEP } from '@/components/plan-summary';
import { TabInset } from '@/constants/theme';
import { thePrint } from '@/data/mushafs';
import { amountWord, linesOf, READ_LOG, readNoor, readTitle, type ReadingToday } from '@/lib/khatm';
import { labelOf, titleOfRanges } from '@/lib/labels';
import { type BirdMood, restingMood } from '@/lib/bird-director';
import { forecast } from '@/lib/forecast';
import { overview } from '@/lib/overview';
import { goalToSay } from '@/lib/goals';
import { orderKeyOf } from '@/lib/order';
import { qcfPageOf } from '@/lib/qcf';
import { chipWord, companionLine, minutesPill, dayShare, weekGlance, companionOfNew, type CompanionInput, dayLine, type DayRow, dayWord, focusLine, type FocusLine, type FocusTarget, nearestJuz, type Nothing, type NothingAction, nextLine, nothingToday, restWord, showsLogSession, showsMemorizeNow, showsTomorrow, showsWeekAhead, showsWeeklyReview, surahToFinish, tomorrowLine } from '@/lib/shown';
import { isActiveDay, type Task } from '@/lib/plan';
import { dayKey, shiftDay } from '@/lib/strength';
import { useProgress, useSettings, useStoreActions, useToday } from '@/state/store';
import { Art, FinishArt } from '@/ui/art';
import { Bird, BirdStage, useBirdEvent } from '@/ui/bird';
import { MAX_NOTES, MotiveNotes } from '@/ui/motive-notes';
import { DoMore } from '@/ui/do-more';
import { FocusSheet } from '@/ui/focus-picker';
import { HeartSheet } from '@/ui/heart-sheet';
import { LIGHTER_MESSAGE, LighterChoices, LighterPill, LighterSheet } from '@/ui/lighter-sheet';
import { awayLine } from '@/lib/away';
import { MemorizeNow } from '@/ui/memorize-now';
import { TodayOnlyLine } from '@/ui/today-only';
import { Button, Card, feel, Lipped, IconButton } from '@/ui/core';
import { StreakPill } from '@/ui/data';
import { PathNode } from '@/ui/path-node';
import { Sheet } from '@/ui/sheet';
import { announce } from '@/ui/states';
import { tabPillTop } from '@/ui/tab-bar';
import { lookOf, READING, mainRanges, mainTitle, type Mark, marksOf, shortTitle, startWord, thenLine } from '@/ui/task-look';
import { actionMenu } from '@/ui/action-menu';
import { color, control, hue, type HueName, margin, outline, radius, space, useLines, usePalette, opacity } from '@/ui/tokens';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { TomorrowCard } from '@/ui/tomorrow';
import { face, Txt } from '@/ui/type';
import { useShortWhy, useWhy, WhyFacts, WhySheet } from '@/ui/why-sheet';

const RATING_WORD = { solid: 'Solid', shaky: 'Shaky', weak: 'Forgot' } as const;
/**
 * How the first screen is shared. It is exactly the height between the status bar and the
 * tab pill (less PILL_CLEAR), so the card, its Start and the quiet row under it are always
 * wholly above the pill. The top row, the chips, the card and the quiet row take what they need
 * (measured). Of the room between them, less a plain page's words (PLAIN_WORDS), Hudhud takes
 * BIRD_ROOM (never more than BIRD_SHARE of the width) and is the same size on every page; each
 * page's words take what they need (marks, a second line, larger text), and its art fills what
 * is left, up to ART_SHARE of the width. Pages are PEEK_SHARE of the width narrower than the
 * screen, so a sliver of the next page's art shows at the right edge. Nothing here depends on
 * which phone it is: a short phone or large text leaves less room, Hudhud and the art share the
 * loss, and a page with more words takes it from its art.
 */
const PILL_CLEAR = 12;
/** How far the quiet row's tap room reaches into PILL_CLEAR (it never reaches the pill). */
const QUIET_TUCK = 10;
/** The top row's height. */
const TOP = 60;
/** A plain page's title, line and why: what Hudhud and the art do not share. */
const PLAIN_WORDS = 104;
/** Hudhud's share of the room a plain page leaves, and the most of the width he takes. */
const BIRD_ROOM = 0.4;
const BIRD_SHARE = 0.34;
/** How far Hudhud's feet overlap the card's top edge. */
const PERCH = 22;
/** The space between Hudhud and his line, as a share of his size (at the largest text the line had crowded him). */
const CHEER_GAP = 0.08;
/** How far his line grows with the reader's text size: it wraps to two lines beside him, never under his wing. */
const CHEER_SCALE = 1.3;
/** The art's largest size, as a share of the width; and the podium's and the sleeping Hudhud's. */
const ART_SHARE = 0.45;
const ART_MAX = 200;
const FINISH_SHARE = 0.84;
const FINISH_MAX = 360;
const SLEEP_SHARE = 0.56;
/** Art with less room than this is not drawn: a smudge says nothing. */
const ART_MIN = 64;
/** How much narrower than the screen a page is: the next page's art peeks in that sliver. */
const PEEK_SHARE = 0.08;
/** How much of the peek the next page's art shows. */
const PEEK_SHOWN = 0.7;
/** The clear margin inside an art file, as a share of its size: the peek reaches past it to the drawing. */
const ART_PAD = 0.1;
/** Heights before they are measured: what sits under the carousel (card and quiet row), and the chips. */
const LOWER_GUESS = 220;
const CHIPS_GUESS = 44;

/**
 * For the /dev/today bench: the page to open on, a task to treat as skipped a moment ago (its Undo shows),
 * whether to open scrolled to what is below the first screen, a task (by id) or "Memorize now" to open in its
 * sheet, and a task to show as just finished (its chip's check plays, as after a recitation).
 */
export type TodayPreview = { page?: number; skipped?: string; below?: boolean; open?: string; justDone?: string };

/**
 * What the pages that are not a task say (lib/shown): why a day is empty and what fits it,
 * what comes next and when, tomorrow in a line. From the forecast, so it is what the plan will do.
 */
type DayInfo = { nothing: Nothing; next: string | null; tomorrow: string | null; streak: number; weekAhead: boolean; night: BirdRest; /** Passages late now (`status.behind`): what a catching-up mark counts. */ behind: number };
type BirdRest = ReturnType<typeof restingMood>;
const Info = createContext<DayInfo | null>(null);
/** Days of forecast read on an empty day (to find what comes next), and on any other (tomorrow only). */
const AHEAD_EMPTY = 8;
const AHEAD = 2;

/** Start leads straight into the recitation, which lists everything the task covers. */
function start(task: Task) {
  router.push({ pathname: '/recite', params: { task: task.id } });
}

type Page =
  | { type: 'task'; task: Task }
  | { type: 'skipped'; task: Task }
  /** Today's reading for the khatm going (lib/khatm): beside the hifz tasks, never one of them. */
  | { type: 'read'; reading: ReadingToday }
  /** A reader with no khatm going: start one. */
  | { type: 'startRead' }
  | { type: 'finished'; noor: number }
  | { type: 'rest'; resting: boolean };

const keyOf = (p: Page) => (p.type === 'task' || p.type === 'skipped' ? `${p.type}-${p.task.id}` : p.type);
/** A page as the day line and the chips count it; null for the pages that are not the day's work. */
function rowOf(p: Page): DayRow | null {
  if (p.type === 'task') return { state: p.task.done ? 'done' : 'pending', minutes: p.task.minutes ?? 0 };
  if (p.type === 'skipped') return { state: 'skipped', minutes: p.task.minutes ?? 0 };
  if (p.type === 'read' && !p.reading.rest && (p.reading.portion || p.reading.done)) return { state: p.reading.left ? 'pending' : 'done', minutes: p.reading.minutes };
  return null;
}

/**
 * Today: one task a page, as the reference's home carousel (#65–#67), with a sliver of the next
 * page's art at the right edge. Over it, a chip per page (its kind, minutes, a check once done) that
 * jumps to it; on each page the kind of work, a few words of why and its art; under it a card with
 * what the task covers, Start, Not today and Why?, and the quiet row (Memorize now, Log a session).
 * Hudhud stands on the card's edge beside the one line. After a recitation Today lands on the next
 * pending page and the finished task's chip checks itself.
 */
export function TodayScreen({ preview }: { preview?: TodayPreview }) {
  return (
    <BirdStage>
      <Today preview={preview} />
    </BirdStage>
  );
}

function Today({ preview }: { preview?: TodayPreview }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { markFreezeSeen, undoSkip, updateSettings, answerHeartSuggestion } = useStoreActions();
  const { asides, extras, plan, freezeNotice, agenda, skippedToday, status, reading, heartSuggestion, pause } = useToday();
  const { streak, now, log, freezes, maxFreezes, snapshot } = useProgress();
  const { settings } = useSettings();
  const resting = !isActiveDay(settings, now);
  const pending = useMemo(() => plan.filter((task) => !task.done), [plan]);
  const done = useMemo(() => plan.filter((task) => task.done), [plan]);
  const today = dayKey(now);
  const recitedToday = log.some((row) => row.day === today);
  // A reader who does no hifz: Today is their reading, with no hifz nags.
  const hifz = settings.hifz !== false;
  const readLeft = !!reading?.left;
  // Read today: the portion, or (with no khatm going, as after finishing one) any reading logged today.
  const readDone = !!reading?.done || (!reading && log.some((row) => row.day === today && row.kind === READ_LOG));
  const [why, setWhy] = useState<Task | null>(null);
  const [lastSkip, setLastSkip] = useState<Task | null>(() => skippedToday.find((t) => t.id === preview?.skipped) ?? null);
  // Said too: the page changes under VoiceOver without moving its focus.
  const skipped = (task: Task) => {
    setLastSkip(task);
    announce('Skipped for today. Undo is under the page.');
  };
  const [minutesOpen, setMinutesOpen] = useState(false);
  // The minutes sheet steps to the lighter-days choice in place; it opens on the minutes each time.
  const [minutesStep, setMinutesStep] = useState<'minutes' | 'lighter'>('minutes');
  const openMinutes = () => {
    setMinutesStep('minutes');
    setMinutesOpen(true);
  };
  // Lighter days, offered where they help: beside the welcome back and in the minutes sheet (UX_JOURNEY_AUDIT 4).
  const [lighterOpen, setLighterOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const [heartOpen, setHeartOpen] = useState(false);
  const [opened, setOpened] = useState<string | null>(preview?.open && preview.open !== 'memorize' ? preview.open : null);
  const undoable = !!lastSkip && skippedToday.some((t) => t.id === lastSkip.id);

  const pages: Page[] = useMemo(() => {
    // Reading still to do sits after the hifz still to do; reading done (or a rest day's) after everything.
    const read: Page[] = reading ? [{ type: 'read', reading }] : hifz ? [] : [{ type: 'startRead' }];
    const list: Page[] = [...pending.map((task) => ({ type: 'task' as const, task })), ...(readLeft ? read : []), ...skippedToday.map((task) => ({ type: 'skipped' as const, task })), ...done.map((task) => ({ type: 'task' as const, task })), ...(readLeft ? [] : read)];
    const nothing = pending.length + done.length + skippedToday.length === 0 && !readLeft && !readDone;
    // A reader with no khatm going: starting one is the day, unless it is a rest day.
    if (nothing && !hifz && !reading && !resting) return read;
    if (nothing) return [{ type: 'rest', resting }, ...read];
    if (pending.length === 0 && !readLeft && (done.length > 0 || readDone) && skippedToday.length === 0)
      list.unshift({
        type: 'finished',
        // Everything earned today, reading included.
        noor: log.filter((row) => row.day === today).reduce((sum, row) => sum + row.noor, 0),
      });
    return list;
  }, [pending, done, skippedToday, resting, reading, hifz, readLeft, readDone, log, today]);
  // Nothing is shown without data behind it (lib/shown). An empty day reads further ahead, to say what comes next.
  const idle = hifz && plan.length === 0 && skippedToday.length === 0;
  const ahead = useMemo(() => (hifz ? forecast(snapshot, settings, now, plan, idle ? AHEAD_EMPTY : AHEAD, agenda) : []), [hifz, snapshot, settings, now, plan, idle, agenda]);
  const known = useMemo(() => overview(snapshot, now).ayahs, [snapshot, now]);
  const info: DayInfo = useMemo(
    () => ({
      nothing: nothingToday({
        settings,
        known,
        learning: settings.goal !== 'keep' && (known === 0 || status.finishAt !== null || status.targetMissed),
        paused: status.slowed === 'paused',
        asides: asides.length,
        canDoMore: !!(extras.new || extras.review),
        // Reading is offered as a way on only to a reader: a khatm is going. (Starting one is on the You tab.)
        canRead: !!reading,
        lighter: !!pause,
      }),
      next: nextLine(ahead, today),
      tomorrow: tomorrowLine(ahead[1]),
      streak,
      weekAhead: showsWeekAhead(ahead),
      // Asleep only on a rest day or at night: an empty day in the daytime is not a day of rest.
      night: restingMood({ now: new Date(now), restDay: resting }),
      behind: hifz ? status.behind : 0,
    }),
    [settings, known, status, asides, extras, reading, ahead, today, streak, now, resting, pause, hifz],
  );

  // Pages are a little narrower than the screen, so the next page's art peeks in at the right edge.
  const peek = Math.round(width * PEEK_SHARE);
  const pageWidth = width - peek;
  const [first] = useState(() => Math.max(0, Math.min(pages.length - 1, preview?.page ?? 0)));
  const [swiped, setIndex] = useState(first);
  const [scrollX] = useState(() => new Animated.Value(first * pageWidth));
  const pager = useRef<ComponentRef<typeof ScrollView>>(null);
  // The pages change under the carousel (a task recited, a skip undone): the page shown is always one that exists,
  // so the chips, the colour, the card and the podium's Hudhud never belong to a page that is gone.
  const index = Math.min(swiped, pages.length - 1);
  const page = pages[index];
  // A tap on a chip slides the carousel past the pages between; while it does, the page stays the one tapped
  // (the colour, chips and card would otherwise flick through each page passed, and each would buzz).
  const [jumping, setJumping] = useState<number | null>(null);
  const goTo = (i: number, animated = true) => {
    setIndex(i);
    const slides = animated && !reduced;
    setJumping(slides && i !== index ? i : null);
    pager.current?.scrollTo({ x: i * pageWidth, y: 0, animated: slides });
  };

  // After a recitation (or reading) the screen comes back with one more thing done: land on the next pending page
  // (pending pages come first, so it is the first page: the podium once the day is done) and let the finished chip check itself.
  const [justDone, setJustDone] = useState<string | null>(preview?.justDone ? `task-${preview.justDone}` : null);
  const seenDone = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(done.map((t) => `task-${t.id}`));
    if (readDone && reading) ids.add('read');
    const before = seenDone.current;
    seenDone.current = ids;
    if (!before) return;
    const fresh = [...ids].filter((id) => !before.has(id));
    if (!fresh.length) return;
    setJustDone(fresh[fresh.length - 1]);
    setIndex(0);
    pager.current?.scrollTo({ x: 0, y: 0, animated: false });
  }, [done, readDone, reading]);

  useBirdEvent(page.type === 'rest' && page.resting ? 'restDay' : null);
  // Back after days away: one warm line, never scolding; it says what the absence changed (lib/away awayLine).
  const away = status.away;
  const welcome = away ? awayLine(away) : null;
  // New work held for repair has no task to carry the mark, so the first review task carries it.
  const newPaused = status.slowed === 'paused' && !plan.some((t) => t.kind === 'new');
  const mood = restingMood({ now: new Date(now), dayDone: pending.length === 0 && !readLeft && (done.length > 0 || readDone), restDay: resting });
  const tone: HueName = page.type === 'task' || page.type === 'skipped' ? lookOf(page.task).tone : page.type === 'read' || page.type === 'startRead' ? READING.tone : 'emerald';
  const opening = opened ? (plan.find((t) => t.id === opened) ?? skippedToday.find((t) => t.id === opened) ?? null) : null;

  // The day line beside the streak (lib/shown): shorter when a pill shares the row.
  const rows = useMemo(() => pages.map(rowOf).filter((r): r is DayRow => !!r), [pages]);
  // The minutes pill (lib/shown `minutesPill`): "Needs N min", or "Catching up" when the minutes are enough and only a late backlog is left.
  // After an absence the welcome speaks first (it offers lighter days); the minutes ask waits for the next day.
  const minutesNote = away ? null : minutesPill(status, settings.minutes);
  // Back after days away (and no lighter days yet): the pill offers them, one tap from Today (UX_JOURNEY_AUDIT 4).
  const easeIn = hifz && !!away && !pause;
  const pill = hifz && (!!pause || !!minutesNote || easeIn);
  const line = hifz || reading ? dayLine(rows, pill) : null;
  const share = line ? dayShare(rows) : null;
  const week = useMemo(() => weekGlance(log, snapshot, today, settings.days), [log, snapshot, today, settings.days]);

  // The one line beside Hudhud: the single most useful thing now. It counts as one of Today's notes (MotiveNotes), and a goal it names is not said there again.
  const reviewTask = pending.find((t) => t.kind === 'old' || t.kind === 'recent' || t.kind === 'rescue')?.id ?? null;
  const newTask = pending.find((t) => t.kind === 'new') ?? null;
  const goal = hifz ? goalToSay(status.goals) : null;
  const finishing = useMemo(() => (hifz ? surahToFinish(snapshot, newTask, orderKeyOf(settings)) : null), [hifz, snapshot, newTask, settings]);
  const nearest = useMemo(() => (hifz && pending.length ? nearestJuz(snapshot) : null), [hifz, pending.length, snapshot]);
  const restPage = pages.length === 1 && pages[0].type === 'rest';
  const focus: FocusLine | null =
    restPage || pages[0]?.type === 'startRead' || pages[0]?.type === 'finished'
      ? null
      : focusLine({
          dayDone: false,
          rest: false,
          streak,
          tomorrow: info.tomorrow,
          away: hifz && away ? { reviewFirst: away.reviewFirst } : null,
          behind: hifz ? status.behind : 0,
          reviewTask,
          goal: goal ? { id: goal.goal.id, title: goal.title, status: goal.status, by: dayWord(goal.goal.by, today) } : null,
          finishing,
          nearest,
        });
  const lineGo = (target: FocusTarget) => {
    if (target.to === 'task') {
      // A line about a task goes to its page.
      const i = pages.findIndex((p) => p.type === 'task' && p.task.id === target.id);
      if (i >= 0) goTo(i);
      else setOpened(target.id);
    } else if (target.to === 'goal') router.push({ pathname: '/goals', params: { id: target.id } });
    else if (target.to === 'juz') router.push({ pathname: '/juz/[juz]', params: { juz: String(target.juz) } });
    else router.push(target.to === 'week' ? '/week' : '/streak');
  };

  // The first screen ends above the tab pill; see the constants for how it is shared.
  const screen = height - insets.top - tabPillTop(insets.bottom) - PILL_CLEAR;
  // What is below the first screen follows it after ordinary section spacing (a pill-high gap read as an empty hole
  // once scrolled; the glass pill may show the first card faintly through it on first paint).
  const [belowHeight, setBelowHeight] = useState(0);
  // 16 in all with `below`'s own top (owner's notes, 2026-11-30: the gap under the quiet row read as too large).
  const fold = belowHeight > space.l + 1 ? space.s : 0;
  const [lower, setLower] = useState(LOWER_GUESS);
  const [chipsHeight, setChipsHeight] = useState(CHIPS_GUESS);
  const measured = (set: (n: number) => void, was: number) => (event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.height);
    if (Math.abs(next - was) > 1) set(next);
  };
  const chips = pages.length > 1;
  const bird = Math.round(Math.max(0, Math.min(width * BIRD_SHARE, (screen - TOP - (chips ? chipsHeight : 0) - lower - PLAIN_WORDS + PERCH) * BIRD_ROOM)));
  // Hudhud as a companion (lib/shown companionLine): the greeting once, on the first page before anything is recited;
  // late review or a goal on the first page (focusLine, it leads where it says); otherwise a line for the page in view.
  const untouched = index === 0 && done.length === 0 && !readDone;
  const greeting = untouched && welcome ? welcome : null;
  const shownFocus = !greeting && index === 0 && focus && (focus.kind === 'away' || focus.kind === 'late' || focus.kind === 'goal') ? focus : null;
  const companion: CompanionInput | null =
    page.type === 'task' && !page.task.done
      ? page.task.kind === 'new'
        ? companionOfNew(snapshot, page.task)
        : { kind: page.task.kind }
      : page.type === 'skipped'
        ? { kind: 'skipped' }
        : page.type === 'read' || page.type === 'startRead'
          ? { kind: 'read' }
          : null;
  const said = companion ? companionLine(companion) : null;
  const cheerWords = undoable
    ? 'Skipped'
    : greeting
      ? greeting
      : shownFocus
        ? shownFocus.text
        : said
          ? said.text
          : cheer(done.length + (readDone ? 1 : 0), plan.length + (reading?.portion ? 1 : 0));
  // His pose goes with the words (asleep at night whatever they are).
  const birdMood: BirdMood = greeting ? 'wave' : mood === 'sleep' ? mood : shownFocus?.kind === 'late' ? 'determined' : said && said.pose !== 'idle' ? said.pose : mood;

  // The tab pressed again while in front: back to the first screen.
  const whole = useRef<ComponentRef<typeof ScrollView>>(null);
  useScrollToTop(whole);

  return (
    <Info value={info}>
      <SafeAreaView style={styles.screen} edges={['top']}>
        <ToneWash tone={tone} reduced={reduced} />
        <ScrollView ref={whole} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} contentOffset={preview?.below ? { x: 0, y: screen + fold } : undefined}>
          <View style={{ minHeight: screen }}>
            <View style={styles.top}>
              <IconButton symbol="gearshape" label="Settings" onPress={() => router.push('/settings')} />
              <View style={styles.topMiddle}>
                {pause && hifz ? (
                  // Lighter days (lib/pause): said on the first screen, in place of the minutes nag (the reciter chose a small day).
                  <LighterPill />
                ) : easeIn ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Lighter days"
                    accessibilityHint="A third of your minutes, review only"
                    hitSlop={{ top: 8, bottom: 8 }}
                    onPress={() => {
                      feel.select();
                      setLighterOpen(true);
                    }}
                    style={({ pressed }) => [styles.mark, styles.easeIn, pressed && { opacity: opacity.pressedFace }]}>
                    <Txt variant="caption" numberOfLines={1} style={[styles.markText, { color: hue.emerald.text }]}>
                      Lighter days?
                    </Txt>
                  </Pressable>
                ) : minutesNote && hifz ? (
                  // More to keep than the day's minutes allow, or a late backlog being paid: one compact line that opens the minutes.
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={minutesNote.label}
                    accessibilityHint="Opens your daily minutes"
                    hitSlop={{ top: 8, bottom: 8 }}
                    onPress={() => {
                      feel.select();
                      openMinutes();
                    }}
                    style={({ pressed }) => [styles.mark, styles.overloaded, pressed && { opacity: opacity.pressedFace }]}>
                    <Txt variant="caption" numberOfLines={1} style={[styles.markText, { color: hue.coral.text }]}>
                      {minutesNote.text}
                    </Txt>
                  </Pressable>
                ) : null}
                {line ? (
                  <View style={styles.dayLineWrap}>
                    <Txt variant="caption" tone="text" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={styles.dayLine}>
                      {line}
                    </Txt>
                    {/* How much of the day is done, by minutes: always in view (owner's notes, 2026-11-30). */}
                    {share !== null ? (
                      <View style={styles.dayBar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                        <View style={[styles.dayBarFill, { width: `${Math.round(share * 100)}%`, backgroundColor: hue[tone].base }]} />
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>
              <StreakPill days={streak} lit={recitedToday} freezes={freezes} onPress={() => router.push('/streak')} />
            </View>

            {chips ? <Chips pages={pages} index={index} justDone={justDone} onPick={(i) => goTo(i)} onLayout={measured(setChipsHeight, chipsHeight)} /> : null}

            <Animated.ScrollView
              ref={pager}
              horizontal
              scrollsToTop={false}
              scrollEventThrottle={16}
              onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], {
                useNativeDriver: true,
                // The chips, the card and the colour follow the finger: the page changes the moment the swipe passes halfway, not when it comes to rest.
                listener: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
                  const next = Math.max(0, Math.min(pages.length - 1, Math.round(event.nativeEvent.contentOffset.x / pageWidth)));
                  if (jumping !== null) {
                    if (next === jumping) setJumping(null);
                    return;
                  }
                  if (next !== index) {
                    feel.swipe();
                    setIndex(next);
                  }
                },
              })}
              // A finger takes over from a chip's slide.
              onScrollBeginDrag={() => setJumping(null)}
              onMomentumScrollEnd={() => setJumping(null)}
              snapToInterval={pageWidth}
              decelerationRate="fast"
              disableIntervalMomentum
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingRight: peek }}
              contentOffset={{ x: first * pageWidth, y: 0 }}>
              {pages.map((p, i) => (
                // The page's left inset matches the peek on the right, so its words and art centre on the screen
                // (and over the card), not on the narrower page.
                <View key={keyOf(p)} style={{ width: pageWidth, paddingLeft: peek }} accessibilityElementsHidden={i !== index} importantForAccessibility={i === index ? 'auto' : 'no-hide-descendants'}>
                  <Hero
                    page={p}
                    first={i === 0}
                    current={i === index}
                    width={pageWidth}
                    peek={peek}
                    onWhy={setWhy}
                    newPaused={newPaused && p.type === 'task' && p.task === pending[0]}
                    // A page's words fade as it leaves, a little ahead of its art.
                    words={scrollX.interpolate({ inputRange: [(i - 0.6) * pageWidth, i * pageWidth, (i + 0.6) * pageWidth], outputRange: [0, 1, 0], extrapolate: 'clamp' })}
                    picture={scrollX.interpolate({ inputRange: [(i - 1) * pageWidth, i * pageWidth, (i + 1) * pageWidth], outputRange: [0.5, 1, 0.5], extrapolate: 'clamp' })}
                    // 1 while this page is the next one (peeking), 0 once it is in view.
                    peeking={scrollX.interpolate({ inputRange: [(i - 1) * pageWidth, i * pageWidth], outputRange: [1, 0], extrapolate: 'clamp' })}
                  />
                </View>
              ))}
            </Animated.ScrollView>

            <View style={styles.cardWrap}>
              {/* The finished page says it in its title and he stands on its podium (one bird per screen), and on a
                  rest page he sleeps in the art: no line here, which would float beside an empty space. */}
              {page.type !== 'rest' && page.type !== 'finished' ? (
                <View style={[styles.cheer, { gap: Math.max(space.xs, Math.round(bird * CHEER_GAP)) }]}>
                  <Bird mood={birdMood} size={bird} arrive greet tappable label="Hudhud" />
                  {/* One line beside him: the one line (lib/shown focusLine) when there is one; it leads where it says. */}
                  <Pressable
                    disabled={undoable || !shownFocus?.target}
                    accessibilityRole={shownFocus?.target && !undoable ? 'button' : 'text'}
                    onPress={() => {
                      if (!shownFocus?.target) return;
                      feel.select();
                      lineGo(shownFocus.target);
                    }}
                    style={({ pressed }) => [styles.cheerPress, { marginBottom: bird * 0.32 }, pressed && { opacity: opacity.pressedFace }]}>
                    <Txt variant="voice" numberOfLines={greeting ? 3 : 2} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={CHEER_SCALE} style={[styles.cheerText, shownFocus && !undoable ? { color: hue[shownFocus.tone].text } : null]}>
                      {cheerWords}
                    </Txt>
                  </Pressable>
                  {undoable ? (
                    // The undo sits where the skip happened, as the reference's inline actions do.
                    <Button
                      kind="outline"
                      small
                      label="Undo"
                      onPress={() => {
                        const t = lastSkip;
                        setLastSkip(null);
                        if (t) void undoSkip(t.id).then(() => announce('Brought back.'));
                      }}
                      style={{ marginBottom: bird * 0.26, marginLeft: 'auto', marginRight: space.s }}
                    />
                  ) : null}
                </View>
              ) : null}
              <View onLayout={measured(setLower, lower)} style={styles.lower}>
                <TaskCard page={page} onWhy={setWhy} onSkipped={skipped} onOpen={(task) => setOpened(task.id)} />
                {/* "Memorize now" and "Log a session": one quiet row under the card, on every page. */}
                <QuietActions hifz={hifz} openMemorize={preview?.open === 'memorize'} />
              </View>
            </View>
          </View>

          <View onLayout={measured(setBelowHeight, belowHeight)} style={[styles.below, { marginTop: fold }]}>
            {/* Only new work or only review, today (lib/agenda): one quiet line while both are pending. */}
            {hifz ? <TodayOnlyLine /> : null}
            {/* Today's notes and suggestions: two at most in all, and one suggestion at a time. The by-heart card (below)
                counts as one of the two and, while it shows, the focus suggestion waits (it is the rarer, one-time question).
                The one line beside Hudhud counts as one of the two, and a goal it names is not said again. */}
            <MotiveNotes
              onMinutes={openMinutes}
              onFocus={() => setFocusOpen(true)}
              onHeart={() => setHeartOpen(true)}
              room={MAX_NOTES - (hifz && heartSuggestion ? 1 : 0) - (focus ? 1 : 0)}
              suggesting={hifz && !!heartSuggestion}
              saidGoal={focus?.kind === 'goal'}
            />
            {hifz && heartSuggestion ? (
              // Offered once, quietly: a short surah settled for months. Either answer puts it away.
              <Card style={styles.review}>
                <Txt variant="title">
                  {heartSuggestion.title} has been solid for {heartSuggestion.months} months. Stop reviewing it?
                </Txt>
                <Txt variant="caption">By heart: one check a year.</Txt>
                <View style={styles.heartActions}>
                  <Button label="By heart" kind="go" tone="gold" small onPress={() => void answerHeartSuggestion(heartSuggestion.surah, true)} style={styles.grow} />
                  <Button label="Keep reviewing" kind="outline" small onPress={() => void answerHeartSuggestion(heartSuggestion.surah, false)} style={styles.wider} />
                </View>
              </Card>
            ) : null}
            {/* Tomorrow only when something is planned for it (or it is a rest day in a plan that has anything in it), and once:
                not when the rest or finished page in view already says it. */}
            {hifz && ahead[1] && showsTomorrow(ahead[1], known > 0 || plan.length > 0, !!info.tomorrow && ((page.type === 'rest' && page.resting) || page.type === 'finished')) ? (
              <TomorrowCard tomorrow={ahead[1]} />
            ) : null}
            {/* A week to look back on first: nothing for a reciter who joined today. */}
            {showsWeeklyReview(log, today) ? (
              <Rise>
                <Card style={styles.review}>
                  <Txt variant="title">
                    This week
                  </Txt>
                  {/* The week at a glance on the card itself (lib/shown weekGlance): consistency, retention, ayahs memorized. */}
                  <View style={styles.glance}>
                    <Glance value={`${week.days}/${week.planned}`} label="Days" tone="emerald" />
                    <Glance value={week.solidShare === null ? '–' : `${Math.round(week.solidShare * 100)}%`} label="Solid" tone="blue" />
                    <Glance value={`${week.ayahs}`} label="Ayahs learned" tone="gold" />
                  </View>
                  <Button label="See insights" kind="outline" onPress={() => router.push('/review')} />
                </Card>
              </Rise>
            ) : null}
          </View>
        </ScrollView>

        {freezeNotice ? (
          <Sheet visible title={coveredTitle(freezeNotice, now)} message="Your streak is safe." onClose={() => void markFreezeSeen()}>
            <View style={styles.noticeArt}>
              <Art name="streakFreeze" size={120} />
              <Txt variant="caption" center>
                {freezes} of {maxFreezes} freezes left
              </Txt>
            </View>
            <Button label="Continue" onPress={() => void markFreezeSeen()} />
          </Sheet>
        ) : null}
        <TaskSheet
          task={opening}
          skipped={!!opening && skippedToday.some((t) => t.id === opening.id)}
          newPaused={newPaused && !!opening && opening === pending[0]}
          onClose={() => setOpened(null)}
          onSkipped={skipped}
        />
        <WhySheet task={why} onClose={() => setWhy(null)} />
        <FocusSheet visible={focusOpen} onClose={() => setFocusOpen(false)} />
        <HeartSheet visible={heartOpen} onClose={() => setHeartOpen(false)} />
        <Sheet
          visible={minutesOpen}
          title={minutesStep === 'lighter' ? 'Lighter days' : 'Minutes a day'}
          message={minutesStep === 'lighter' ? LIGHTER_MESSAGE : recitedToday ? 'Applies from tomorrow.' : (minutesNote?.sheet ?? (status.targetMissed ? `About ${status.neededMinutes} meets your date.` : `About ${status.neededMinutes} keeps everything.`))}
          onClose={() => setMinutesOpen(false)}>
          {minutesStep === 'lighter' ? (
            <>
              <LighterChoices onClose={() => setMinutesOpen(false)} />
              <Button kind="text" label="Back" onPress={() => setMinutesStep('minutes')} />
            </>
          ) : (
            <>
              <Card style={styles.minutes}>
                <Txt variant="title" style={styles.grow}>
                  {settings.minutes} min
                </Txt>
                <IconButton symbol="minus" label={`Fewer minutes, now ${settings.minutes}`} onPress={() => void updateSettings({ ...settings, minutes: Math.max(MIN_MINUTES, settings.minutes - STEP) })} />
                <IconButton symbol="plus" label={`More minutes, now ${settings.minutes}`} onPress={() => void updateSettings({ ...settings, minutes: Math.min(MAX_MINUTES, settings.minutes + STEP) })} />
              </Card>
              {status.neededMinutes > settings.minutes ? (
                <Button
                  label={`Use ${status.neededMinutes} min`}
                  onPress={() => {
                    void updateSettings({ ...settings, minutes: Math.min(MAX_MINUTES, status.neededMinutes) });
                    setMinutesOpen(false);
                  }}
                />
              ) : (
                <Button label="Done" onPress={() => setMinutesOpen(false)} />
              )}
              {/* More than the minutes allow: lighter days are the other way through a hard stretch (a step of this sheet, never a second one). */}
              {!pause ? (
                <Button kind="text" label="Lighter days" onPress={() => setMinutesStep('lighter')} />
              ) : null}
            </>
          )}
        </Sheet>
        <LighterSheet visible={lighterOpen} onClose={() => setLighterOpen(false)} />
      </SafeAreaView>
    </Info>
  );
}

/** "Yesterday was covered", in plain words, whichever day it was. */
function coveredTitle(notice: { day: string; count: number }, now: number) {
  if (notice.count > 1) return `${notice.count} days were covered`;
  const yesterday = shiftDay(dayKey(now), -1);
  if (notice.day === yesterday) return 'Yesterday was covered';
  return `${new Date(`${notice.day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long' })} was covered`;
}

function cheer(done: number, total: number) {
  if (total === 0) return 'Rest well';
  if (done === 0) return 'Ready when you are';
  if (done === total) return 'All done today';
  return 'Keep going';
}

/** One figure of the weekly card: the number in its colour, a word under it. */
function Glance({ value, label, tone }: { value: string; label: string; tone: HueName }) {
  return (
    <View style={styles.glanceItem} accessible accessibilityLabel={`${label}: ${value}`}>
      <Txt variant="title" style={{ color: hue[tone].text }}>
        {value}
      </Txt>
      <Txt variant="caption" numberOfLines={1}>
        {label}
      </Txt>
    </View>
  );
}

/** Each kind's symbol on its chip. */
const KIND_SYMBOL: Record<string, SFSymbol> = { old: 'books.vertical', recent: 'clock.arrow.circlepath', new: 'sparkles', rescue: 'cross.case', relearn: 'arrow.counterclockwise', read: 'book', finished: 'trophy', rest: 'moon', startRead: 'book' };

/**
 * The chips over the carousel, in place of page dots: one per page, its kind, a short name and its
 * minutes ("Old 11m"), checked once done, the page in view highlighted; a tap goes to that page.
 * They scroll sideways when they do not fit, keeping the one in view in sight.
 */
/**
 * The page's colour under the carousel, eased from one page's colour to the next rather than cut (a cut from blue
 * to gold reads as a flash). The old colour stays underneath while the new one fades in on top.
 */
function ToneWash({ tone, reduced }: { tone: HueName; reduced: boolean }) {
  const [layers, setLayers] = useState({ top: tone, under: tone });
  const [fade] = useState(() => new Animated.Value(1));
  if (layers.top !== tone) {
    // Set while rendering, so the new colour is never drawn at full strength for a frame before its fade starts.
    fade.setValue(reduced ? 1 : 0);
    setLayers({ top: tone, under: layers.top });
  }
  useEffect(() => {
    if (reduced) return;
    const run = Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [layers, fade, reduced]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Glow tone={layers.under} />
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: fade }]}>
        <Glow tone={layers.top} />
      </Animated.View>
    </View>
  );
}

/**
 * A soft radial glow of the page's colour behind its illustration (owner's notes, 2026-11-30: a glow, not a
 * heavy gradient), fading to the plain canvas; the rest of the screen stays neutral.
 */
function Glow({ tone }: { tone: HueName }) {
  const palette = usePalette();
  const id = `glow-${tone}`;
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
      <Defs>
        <RadialGradient id={id} cx="50%" cy="34%" rx="70%" ry="38%">
          <Stop offset="0" stopColor={palette.hue[tone].base} stopOpacity={0.22} />
          <Stop offset="1" stopColor={palette.hue[tone].base} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}

function Chips({ pages, index, justDone, onPick, onLayout }: { pages: Page[]; index: number; justDone: string | null; onPick: (i: number) => void; onLayout: (event: LayoutChangeEvent) => void }) {
  const row = useRef<ComponentRef<typeof ScrollView>>(null);
  const [xs, setXs] = useState<number[]>([]);
  useEffect(() => {
    const x = xs[index];
    if (x !== undefined) row.current?.scrollTo({ x: Math.max(0, x - margin.screen * 2), y: 0, animated: true });
  }, [index, xs]);
  return (
    <View onLayout={onLayout}>
      <ScrollView ref={row} horizontal scrollsToTop={false} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {pages.map((p, i) => {
          const key = keyOf(p);
          return (
            <View
              key={key}
              onLayout={(event) => {
                const x = event.nativeEvent.layout.x;
                setXs((was) => (was[i] === x ? was : Object.assign([...was], { [i]: x })));
              }}>
              <Chip page={p} current={i === index} pop={justDone === key} onPress={() => onPick(i)} />
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

function Chip({ page, current, pop, onPress }: { page: Page; current: boolean; pop: boolean; onPress: () => void }) {
  const reduced = useReducedMotion();
  const focused = use(IsFocusedContext) ?? true;
  const [scale] = useState(() => new Animated.Value(1));
  const played = useRef(false);
  // The check of a task just finished plays once Today is in view again (not under the recitation); never with Reduce Motion.
  useEffect(() => {
    if (!pop || !focused || played.current || reduced) return;
    played.current = true;
    scale.setValue(0.2);
    Animated.spring(scale, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }).start();
  }, [pop, focused, reduced, scale]);
  const row = rowOf(page);
  const look = page.type === 'task' || page.type === 'skipped' ? lookOf(page.task) : page.type === 'read' || page.type === 'startRead' ? READING : null;
  const kind = page.type === 'task' || page.type === 'skipped' ? (page.task.kind === 'new' && page.task.relearn ? 'relearn' : page.task.kind) : page.type;
  const tone: HueName = look?.tone ?? 'emerald';
  const done = row?.state === 'done' || page.type === 'finished';
  const edges = useLines();
  const words = page.type === 'finished' ? 'Done' : page.type === 'rest' ? 'Rest' : page.type === 'startRead' ? 'Reading' : row && look ? chipWord(look.label, row) : (look?.label.split(' ')[0] ?? '');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: current }}
      accessibilityLabel={`${words.replace(/(\d+)m$/, '$1 minutes')}${done && page.type !== 'finished' ? ', done' : ''}`}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={({ pressed }) => [styles.chipTouch, pressed && { opacity: opacity.pressedFace }]}>
      <View style={[styles.chip, { borderColor: edges.hairline }, current ? { backgroundColor: hue[tone].wash, borderColor: edges.hue[tone].base } : null]}>
        {done ? (
          <Animated.View style={{ transform: [{ scale }] }}>
            <SymbolView accessible={false} name="checkmark.circle.fill" size={16} tintColor={hue[tone].mark} />
          </Animated.View>
        ) : (
          <SymbolView accessible={false} name={KIND_SYMBOL[kind] ?? 'circle'} size={14} weight="semibold" tintColor={row?.state === 'skipped' ? color.faint : hue[tone].text} />
        )}
        <Txt variant="caption" numberOfLines={1} style={[styles.chipText, { color: current ? hue[tone].text : row?.state === 'skipped' || done ? color.muted : color.text }]}>
          {words}
        </Txt>
      </View>
    </Pressable>
  );
}

/**
 * The room a page's words leave: its child is told the largest square that fits (never more than `max`),
 * and is not drawn at all below ART_MIN. Measured, so the art follows whatever the words needed.
 */
function Stage({ max, faded, children }: { max: number; faded?: boolean; children: (size: number) => ReactNode }) {
  const [room, setRoom] = useState<number | null>(null);
  const size = room === null ? 0 : Math.floor(Math.min(room, max));
  return (
    <View
      style={[styles.stage, faded && styles.faded]}
      onLayout={(event) => {
        const next = Math.floor(event.nativeEvent.layout.height);
        if (next !== room) setRoom(next);
      }}>
      {/* Out of the flow: art sized from the room must not itself hold the room open, or a page could never give any back. */}
      <View style={styles.staged}>{size >= ART_MIN ? children(size) : null}</View>
    </View>
  );
}

type Fade = Animated.AnimatedInterpolation<number>;

/** How far, and how slowly, the page's art floats while its page is in view (owner's notes: the art animated subtly). */
const FLOAT_RISE = 5;
const FLOAT_MS = 2600;

/**
 * The art of the page in view, rising and settling a few points, slowly, on the native driver. Still
 * under Reduce Motion, on other pages and while Today is out of focus.
 */
function Float({ active, children }: { active: boolean; children: ReactNode }) {
  const reduced = useReducedMotion();
  const focused = use(IsFocusedContext) ?? true;
  const [y] = useState(() => new Animated.Value(0));
  const moving = active && focused && !reduced;
  useEffect(() => {
    if (!moving) {
      y.setValue(0);
      return;
    }
    const ease = Easing.inOut(Easing.sin);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(y, { toValue: -FLOAT_RISE, duration: FLOAT_MS, easing: ease, useNativeDriver: true }),
        Animated.timing(y, { toValue: 0, duration: FLOAT_MS, easing: ease, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [moving, y]);
  return <Animated.View style={{ transform: [{ translateY: y }] }}>{children}</Animated.View>;
}

/**
 * A page's art, drawn toward the page's left edge while the page is the next one, so a sliver of it
 * shows in the peek at the screen's right edge; centred once it is in view. The shift is worked out
 * from the art's own size, so it never reaches over the page in view. `width` is the page's; its content
 * sits inside a left inset of `peek` (centred on the screen), half a peek right of the page's centre,
 * hence the extra half peek.
 */
function Peeking({ size, width, peek, peeking, children }: { size: number; width: number; peek: number; peeking: Fade; children: ReactNode }) {
  const shift = Math.max(0, Math.min(width - size - peek, (width - size) / 2 - peek * PEEK_SHOWN - size * ART_PAD) + peek / 2);
  return <Animated.View style={{ transform: [{ translateX: Animated.multiply(peeking, -shift) }] }}>{children}</Animated.View>;
}

/** The top of a page: what it is, a few words of why, and the art. `current` is the page in view: only it may ask for Hudhud. */
function Hero({ page, first, current, width, peek, onWhy, newPaused, words, picture, peeking }: { page: Page; first: boolean; current: boolean; width: number; peek: number; onWhy: (task: Task) => void; newPaused: boolean; words: Fade; picture: Fade; peeking: Fade }) {
  const info = use(Info);
  const artMax = Math.min(ART_MAX, width * ART_SHARE);
  const task = page.type === 'task' || page.type === 'skipped' ? page.task : null;
  const short = useShortWhy(task && !task.done && page.type === 'task' ? task : null);
  if (task) {
    const look = lookOf(task);
    // What it covers is on the card; here the state and a few words of why.
    const line = page.type === 'skipped' ? 'Not today' : task.done ? `${RATING_WORD[task.rating ?? 'solid']} · +${task.earned ?? 0} noor` : [task.extra && !task.logged ? 'Extra' : task.logged ? 'Logged' : '', short].filter(Boolean).join(' · ');
    const then = thenLine(task);
    // The engine's flags, under the line of why; each opens the Why sheet. The art gives up their room.
    const marks = task.done || page.type === 'skipped' ? [] : marksOf(task, { newPaused, behind: info?.behind });
    return (
      <View style={styles.hero}>
        <Animated.View style={[styles.words, { opacity: words }]}>
          <Txt variant="display" center accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit>
            {look.label}
          </Txt>
          <Txt variant="caption" tone={look.tone} center numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.85} style={styles.level}>
            {line || ' '}
          </Txt>
          {then ? (
            <Txt variant="caption" tone="gold" center numberOfLines={1} adjustsFontSizeToFit style={styles.then}>
              {then}
            </Txt>
          ) : null}
          {marks.length ? <Marks marks={marks} onPress={() => onWhy(task)} /> : null}
        </Animated.View>
        <Animated.View style={[styles.picture, { opacity: picture }]}>
          <Stage max={artMax} faded={task.done || page.type === 'skipped'}>
            {(size) => (
              <Peeking size={size} width={width} peek={peek} peeking={peeking}>
                {first ? (
                  <Rise distance={10}>
                    <Float active={current && !task.done && page.type === 'task'}>
                      <Art name={look.art} size={size} />
                    </Float>
                  </Rise>
                ) : (
                  <Float active={current && !task.done && page.type === 'task'}>
                    <Art name={look.art} size={size} />
                  </Float>
                )}
              </Peeking>
            )}
          </Stage>
        </Animated.View>
      </View>
    );
  }
  if (page.type === 'read' || page.type === 'startRead') {
    const r = page.type === 'read' ? page.reading : null;
    const line = !r ? 'Start a khatm' : r.rest ? 'Rest day' : r.done ? 'Read today' : 'Today’s portion';
    return (
      <View style={styles.hero}>
        <Animated.View style={[styles.words, { opacity: words }]}>
          <Txt variant="display" center accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit>
            {READING.label}
          </Txt>
          <Txt variant="caption" tone={READING.tone} center numberOfLines={1} adjustsFontSizeToFit style={styles.level}>
            {line}
          </Txt>
        </Animated.View>
        <Animated.View style={[styles.picture, { opacity: picture }]}>
          <Stage max={artMax} faded={!!r && (r.done || r.rest)}>
            {(size) => (
              <Peeking size={size} width={width} peek={peek} peeking={peeking}>
                <Art name={READING.art} size={size} />
              </Peeking>
            )}
          </Stage>
        </Animated.View>
      </View>
    );
  }
  if (page.type === 'finished') {
    return (
      <View style={styles.hero}>
        <Animated.View style={[styles.words, { opacity: words }]}>
          <Txt variant="display" center accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit>
            Alhamdulillah
          </Txt>
          <Txt variant="caption" center numberOfLines={1} adjustsFontSizeToFit>
            {companionLine({ kind: 'done' }).text.replace('Alhamdulillah. ', '')}
          </Txt>
          <Txt variant="caption" tone="emerald" center numberOfLines={1} style={styles.level}>
            +{page.noor} noor{info && info.streak > 0 ? ` · ${info.streak}-day streak` : ''}
          </Txt>
          {/* What comes tomorrow, when the forecast knows. */}
          <Txt variant="caption" center numberOfLines={1} adjustsFontSizeToFit style={styles.why}>
            {info?.tomorrow ?? ' '}
          </Txt>
        </Animated.View>
        <Animated.View style={[styles.picture, { opacity: picture }]}>
          <Stage max={Math.min(FINISH_MAX, width * FINISH_SHARE)}>{(size) => <FinishArt size={size} tone="emerald" bird={current} />}</Stage>
        </Animated.View>
      </View>
    );
  }
  const resting = page.type === 'rest' && page.resting;
  return (
    <View style={styles.hero}>
      <Animated.View style={[styles.words, { opacity: words }]}>
        <Txt variant="display" center accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit>
          {resting ? 'Rest day' : 'Nothing today'}
        </Txt>
        <Txt variant="caption" tone="blue" center numberOfLines={1} style={styles.level}>
          {resting ? restWord(info?.streak ?? 0) : (info?.nothing.line ?? 'Nothing is due today')}
        </Txt>
        {/* What comes next and when, from the forecast: never an empty promise. */}
        <Txt variant="caption" center numberOfLines={1} adjustsFontSizeToFit style={styles.why}>
          {(resting ? (info?.tomorrow ?? info?.next) : info?.next) ?? ' '}
        </Txt>
      </Animated.View>
      <Animated.View style={[styles.picture, { opacity: picture }]}>
        {/* Only the page in view may hold Hudhud: one bird a screen. */}
        <Stage max={width * SLEEP_SHARE}>{(size) => (current ? <Bird mood={info?.night ?? 'idle'} size={size} tappable label="Hudhud" /> : null)}</Stage>
      </Animated.View>
    </View>
  );
}

/**
 * The card under the carousel: what the task covers ("Ar-Rahman 1–44 · pages 531–545"), its minutes
 * and noor, and Start, Not today and Why?. The row opens the task's sheet ("Done it already?").
 */
function TaskCard({ page, onWhy, onSkipped, onOpen }: { page: Page; onWhy: (task: Task) => void; onSkipped: (task: Task) => void; onOpen: (task: Task) => void }) {
  const { skipTask, undoSkip, skipMissesDay } = useStoreActions();
  const edges = useLines();
  const [asking, setAsking] = useState<Task | null>(null);
  if (page.type === 'task' || page.type === 'skipped') {
    const { task } = page;
    const { tone } = lookOf(task);
    const minutes = Math.max(1, Math.round(task.minutes ?? 0));
    const skipped = page.type === 'skipped';
    const label = labelOf(mainRanges(task), thePrint());
    // The place in bold and its pages after it in the quiet weight: type sets them apart, no separator to strand at a line's end.
    const place = shortTitle(task, titleOfRanges);
    const covers = [place, label.pageRef].filter(Boolean).join(', ');
    const detail = task.done ? `${RATING_WORD[task.rating ?? 'solid']} · +${task.earned ?? 0} noor` : [task.subtitle, `${minutes} min`, `${task.noor} noor`].filter(Boolean).join(' · ');
    const skip = () => {
      if (skipMissesDay(task.id)) setAsking(task);
      else {
        feel.select();
        void skipTask(task.id).then((ok) => ok && onSkipped(task));
      }
    };
    return (
      <View style={[styles.card, { borderColor: edges.hairline }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${covers}, ${detail}`}
          accessibilityHint="Opens its details"
          onPress={() => {
            feel.select();
            onOpen(task);
          }}
          style={({ pressed }) => [styles.row, pressed && { opacity: opacity.pressedFace }]}>
          <PathNode state={task.done ? 'solid' : skipped ? 'locked' : 'current'} size={56} />
          <View style={styles.rowText}>
            <Txt variant="card" numberOfLines={3} style={(task.done || skipped) && { color: color.muted }}>
              {place}
              {label.pageRef ? (
                <Txt variant="label" tone="muted">
                  {`  ${label.pageRef}`}
                </Txt>
              ) : null}
            </Txt>
            <Txt variant="caption" numberOfLines={2}>
              {detail}
            </Txt>
          </View>
          <SymbolView accessible={false} name="chevron.right" size={13} weight="semibold" tintColor={color.faint} />
        </Pressable>
        {task.done ? (
          <Button label="See in History" kind="outline" onPress={() => router.push({ pathname: '/history', params: { day: dayKey(Date.now()) } })} />
        ) : skipped ? (
          <Button label="Bring back" kind="outline" onPress={() => void undoSkip(task.id)} />
        ) : (
          <View style={styles.actions}>
            <Button label={startWord(task)} kind="go" tone={tone} onPress={() => start(task)} feedback={feel.commit} style={styles.grow} />
            {/* The secondary actions, Not today and Why, behind one button (the owner's notes: Start stands alone). */}
            <Lipped
              accessibilityRole="button"
              accessibilityLabel="More"
              accessibilityHint={task.extra ? 'Remove this extra, or why it is here' : 'Not today, or why it is here'}
              onPress={async () => {
                feel.select();
                const picked = await actionMenu([
                  { key: 'skip', label: task.extra ? 'Remove this extra' : 'Not today' },
                  { key: 'why', label: 'Why this?' },
                ]);
                if (picked === 'skip') skip();
                else if (picked === 'why') onWhy(task);
              }}
              face={color.raised}
              edge={color.hairline}
              depth={3}
              faceStyle={[styles.round, { borderColor: edges.hairline }]}>
              <SymbolView accessible={false} name="ellipsis" size={19} weight="bold" tintColor={color.text} />
            </Lipped>
          </View>
        )}
        <Sheet visible={!!asking} title={SKIP_ALL.title} message={SKIP_ALL.message} onClose={() => setAsking(null)}>
          <Button label="Keep it" onPress={() => setAsking(null)} />
          <Button
            label="Skip anyway"
            kind="text"
            onPress={() => {
              const t = asking;
              setAsking(null);
              if (t) void skipTask(t.id).then((ok) => ok && onSkipped(t));
            }}
          />
        </Sheet>
      </View>
    );
  }
  if (page.type === 'read' || page.type === 'startRead') return <ReadCard reading={page.type === 'read' ? page.reading : null} />;
  if (page.type === 'finished') return <FinishedCard />;
  return <RestCard resting={page.resting} />;
}

/** The finished day: one more for today (lib/extra; nothing when none can be added) and the week ahead. */
function FinishedCard() {
  const { extras } = useToday();
  const info = use(Info);
  const edges = useLines();
  return (
    <View style={[styles.card, { borderColor: edges.hairline }]}>
      <DoMore kind="primary" onAdded={(id) => router.push({ pathname: '/recite', params: { task: id } })} />
      {info?.weekAhead ? <Button label="Week ahead" kind={extras.new || extras.review ? 'outline' : 'primary'} onPress={() => router.push('/week')} /> : null}
    </View>
  );
}

/** Today's first screen is measured to the tab pill: the quiet row stays one line (shrunk to fit) at the largest text sizes (seen clipped on an SE at AX5). */
const QUIET_SCALE = 1.4;

/** "Memorize now" and "Log a session", side by side under the card, for anyone doing hifz. */
function QuietActions({ hifz, openMemorize }: { hifz: boolean; openMemorize?: boolean }) {
  const { extras } = useToday();
  const memorize = showsMemorizeNow(hifz, extras);
  if (!memorize && !showsLogSession(hifz)) return null;
  return (
    <View style={styles.quiet}>
      {memorize ? <MemorizeNow startOpen={openMemorize} maxScale={QUIET_SCALE} style={styles.grow} /> : null}
      {showsLogSession(hifz) ? <Button kind="text" label="Log a session" maxScale={QUIET_SCALE} accessibilityHint="Records something recited away from the app" onPress={() => router.push('/log-session')} style={styles.grow} /> : null}
    </View>
  );
}

/** Asked before a skip that leaves the day with nothing recited: one wording, on the card and in the task's sheet. */
const SKIP_ALL = { title: 'Skip everything?', message: 'Your streak needs one recitation a day.' } as const;

/**
 * A task of today's in a sheet, opened from its card: its art, what it covers, a few words of why,
 * its flags, and Start, Not today and Why?, with "Done it already?". Done, it offers History; skipped, Bring back.
 * The skip question and the reasons are steps of this sheet.
 */
function TaskSheet({ task, skipped: skippedNow, newPaused, onClose, onSkipped }: { task: Task | null; skipped: boolean; newPaused: boolean; onClose: () => void; onSkipped: (task: Task) => void }) {
  const info = use(Info);
  const { skipTask, undoSkip, skipMissesDay } = useStoreActions();
  const edges = useLines();
  // One sheet whose content steps (never a sheet from a sheet): the task, the question before a skip that leaves the
  // day with nothing recited, or the reasons. It opens on the task each time; the step stays while it slides away.
  const [step, setStep] = useState<'task' | 'skip' | 'why'>('task');
  const [open, setOpen] = useState(!!task);
  if (!!task !== open) {
    setOpen(!!task);
    if (task) setStep('task');
  }
  // Kept while the sheet slides away, so its words do not vanish under it.
  const [shown, setShown] = useState<Task | null>(task);
  if (task && task !== shown) setShown(task);
  const t = task ?? shown;
  // Whether it is skipped is held the same way: the parent knows only while the sheet is open.
  const [heldSkipped, setHeldSkipped] = useState(skippedNow);
  if (task && skippedNow !== heldSkipped) setHeldSkipped(skippedNow);
  const skipped = task ? skippedNow : heldSkipped;
  const short = useShortWhy(task && !task.done && !skipped ? task : null);
  const why = useWhy(step === 'why' ? t : null);
  if (!t) return <Sheet visible={false} title="" onClose={onClose}>{null}</Sheet>;
  const look = lookOf(t);
  const label = labelOf(mainRanges(t), thePrint());
  const then = thenLine(t);
  const marks = t.done || skipped ? [] : marksOf(t, { newPaused, behind: info?.behind });

  const minutes = Math.max(1, Math.round(t.minutes ?? 0));
  const skip = () => {
    if (skipMissesDay(t.id)) setStep('skip');
    else {
      feel.select();
      onClose();
      void skipTask(t.id).then((ok) => ok && onSkipped(t));
    }
  };
  if (step === 'skip') {
    return (
      <Sheet visible={!!task} title={SKIP_ALL.title} message={SKIP_ALL.message} onClose={onClose}>
        <Button label="Keep it" onPress={() => setStep('task')} />
        <Button
          label="Skip anyway"
          kind="text"
          onPress={() => {
            onClose();
            void skipTask(t.id).then((ok) => ok && onSkipped(t));
          }}
        />
      </Sheet>
    );
  }
  if (step === 'why') {
    return (
      <Sheet visible={!!task} title="Why this?" message={why?.summary} onClose={onClose}>
        <WhyFacts task={t} why={why} onClose={onClose} />
        <Button label="Got it" onPress={onClose} />
        <Button kind="text" label="Back" onPress={() => setStep('task')} />
      </Sheet>
    );
  }
  return (
    <Sheet visible={!!task} title={look.label} message={t.extra && !t.logged ? `Extra: ${mainTitle(t)}` : mainTitle(t)} onClose={onClose}>
      <View style={styles.sheetTop}>
        <Art name={look.art} size={SHEET_ART} style={t.done || skipped ? styles.faded : undefined} />
        {then ? (
          <Txt variant="caption" tone="gold" center numberOfLines={1} adjustsFontSizeToFit>
            {then}
          </Txt>
        ) : null}
        <Txt variant="caption" center numberOfLines={2}>
          {t.done ? `${RATING_WORD[t.rating ?? 'solid']} · +${t.earned ?? 0} noor` : [`${t.subtitle ? `${t.subtitle} · ` : ''}${minutes} min`, short, label.pageRef].filter(Boolean).join(' · ')}
        </Txt>
        {marks.length ? <Marks marks={marks} onPress={() => setStep('why')} /> : null}
      </View>
      {t.done ? (
        <Button
          label="See in History"
          kind="outline"
          onPress={() => {
            onClose();
            router.push({ pathname: '/history', params: { day: dayKey(Date.now()) } });
          }}
        />
      ) : skipped ? (
        <Button
          label="Bring back"
          kind="outline"
          onPress={() => {
            onClose();
            void undoSkip(t.id);
          }}
        />
      ) : (
        <View style={styles.actions}>
          <Button
            label="Start"
            kind="go"
            tone={look.tone}
            onPress={() => {
              onClose();
              start(t);
            }}
            feedback={feel.commit}
            style={styles.grow}
          />
          <Lipped accessibilityRole="button" accessibilityLabel={t.extra ? 'Remove this extra' : 'Not today'} accessibilityHint={t.extra ? undefined : 'Skips this for today'} onPress={skip} face={color.raised} edge={color.hairline} depth={3} faceStyle={[styles.round, { borderColor: edges.hairline }]}>
            <SymbolView accessible={false} name="forward.end.fill" size={17} tintColor={color.text} />
          </Lipped>
          <Lipped
            accessibilityRole="button"
            accessibilityLabel="Why this?"
            onPress={() => {
              feel.select();
              setStep('why');
            }}
            face={color.raised}
            edge={color.hairline}
            depth={3}
            faceStyle={[styles.round, { borderColor: edges.hairline }]}>
            <SymbolView accessible={false} name="questionmark" size={19} weight="bold" tintColor={color.text} />
          </Lipped>
        </View>
      )}
      {t.ranges.length ? (
        <Button
          kind="text"
          label="Open in mushaf"
          accessibilityHint="Its pages in the mushaf"
          onPress={() => {
            onClose();
            router.push({ pathname: '/mushaf', params: { page: String(qcfPageOf(t.ranges[0].start)) } });
          }}
        />
      ) : null}
      {!t.done && !skipped ? (
        <Button
          kind="text"
          label="Done it already?"
          accessibilityHint="Log it as recited away from the app"
          onPress={() => {
            onClose();
            router.push({ pathname: '/log-session', params: { task: t.id } });
          }}
        />
      ) : null}
    </Sheet>
  );
}
/** A task's art in its sheet. */
const SHEET_ART = 132;

/** Where each way on from an empty day leads (lib/shown decides which fit). */
const WAYS: Record<Exclude<NothingAction, 'more' | 'read'>, { label: string; go: () => void }> = {
  // The memorized editor: mark what is already known.
  add: { label: 'What you’ve memorized', go: () => router.push('/memorized') },
  plan: { label: 'Change your plan', go: () => router.push('/plan') },
  goal: { label: 'Set a goal', go: () => router.push('/goals') },
  // The You tab lists what is set aside, each with Bring back.
  asides: { label: 'See set aside', go: () => router.navigate('/you') },
};

/**
 * Under a rest day or an empty day: a rest day offers a session and the week ahead when it has
 * anything in it; an empty day offers the one or two ways on that fit why it is empty.
 */
function RestCard({ resting }: { resting: boolean }) {
  const info = use(Info);
  const { reading, extras } = useToday();
  const edges = useLines();
  if (resting || !info) {
    return (
      <View style={[styles.card, { borderColor: edges.hairline }]}>
        <Txt variant="card" center>
          Rest today.
        </Txt>
        {/* A rest day is a day off, never a locked one: a session can still be started. */}
        <DoMore kind="primary" onAdded={(id) => router.push({ pathname: '/recite', params: { task: id } })} />
        {info?.weekAhead ? <Button kind={extras.new || extras.review ? 'outline' : 'primary'} label="Week ahead" onPress={() => router.push('/week')} /> : null}
      </View>
    );
  }
  return (
    <View style={[styles.card, { borderColor: edges.hairline }]}>
      {info.nothing.actions.map((action, i) => {
        const kind = i === 0 ? 'primary' : 'outline';
        if (action === 'more') return <DoMore key={action} kind={kind} onAdded={(id) => router.push({ pathname: '/recite', params: { task: id } })} />;
        if (action === 'read') return <Button key={action} kind={kind} label={reading ? 'Read today' : 'Start a khatm'} onPress={() => router.push(reading ? '/read' : '/khatm')} />;
        return <Button key={action} kind={kind} label={WAYS[action].label} onPress={WAYS[action].go} />;
      })}
    </View>
  );
}

/**
 * Today's reading under the carousel: what it covers, how much, its minutes and noor, then
 * Start (or Read more once it is read, or on a rest day). The book opens the khatm.
 */
function ReadCard({ reading }: { reading: ReadingToday | null }) {
  const edges = useLines();
  if (!reading) {
    return (
      <View style={[styles.card, { borderColor: edges.hairline }]}>
        <Txt variant="card" center>
          Al-Fatiha to An-Nas
        </Txt>
        <Button kind="go" tone={READING.tone} label="Start a khatm" onPress={() => router.push('/khatm')} />
      </View>
    );
  }
  const shown = reading.left ?? reading.portion;
  const lines = shown ? linesOf(shown.start, shown.end) : 0;
  const minutes = Math.max(1, Math.round(reading.minutes));
  const more = !reading.left;
  const label = shown ? labelOf(shown, thePrint()) : null;
  // The place in the card's weight, its pages muted beside it, as on a task's card.
  const covers = reading.rest ? 'No reading today' : shown ? readTitle(shown) : `About ${amountWord(lines)}`;
  const pages = !reading.rest && shown ? (label?.pageRef ?? null) : null;
  return (
    <View style={[styles.card, { borderColor: edges.hairline }]}>
      <View style={styles.row}>
        <Art name={READING.art} size={56} style={more ? { opacity: 0.6 } : undefined} />
        <View style={styles.rowText}>
          <Txt variant="card" numberOfLines={2} style={more && { color: color.muted }}>
            {covers}
            {pages ? (
              <Txt variant="label" tone="muted">
                {`  ${pages}`}
              </Txt>
            ) : null}
          </Txt>
          <Txt variant="caption" numberOfLines={1}>
            {reading.rest ? 'Rest day' : reading.done ? 'Read today' : `About ${amountWord(lines)} · ${minutes} min · ${shown ? readNoor(shown) : 0} noor`}
          </Txt>
        </View>
      </View>
      <View style={styles.actions}>
        {more ? (
          <Button label="Read more" kind="outline" onPress={() => router.push({ pathname: '/read', params: { more: '1' } })} style={styles.grow} />
        ) : (
          <Button label="Start" kind="go" tone={READING.tone} feedback={feel.commit} onPress={() => router.push('/read')} style={styles.grow} />
        )}
        <Lipped
          accessibilityRole="button"
          accessibilityLabel="Your khatm"
          accessibilityHint="Where it stands and its pace"
          onPress={() => {
            feel.select();
            router.push('/khatm');
          }}
          face={color.raised}
          edge={color.hairline}
          depth={3}
          faceStyle={[styles.round, { borderColor: edges.hairline }]}>
          <SymbolView accessible={false} name="book" size={19} weight="semibold" tintColor={color.text} />
        </Lipped>
      </View>
    </View>
  );
}

/** The engine's flags as small pills under the task; each opens the Why sheet, where the reasons are. */
function Marks({ marks, onPress }: { marks: Mark[]; onPress: () => void }) {
  return (
    <View style={styles.marks}>
      {marks.map((mark) => (
        <Pressable
          key={mark.word}
          accessibilityRole="button"
          accessibilityLabel={`${mark.word}. Why?`}
          hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }}
          onPress={() => {
            feel.select();
            onPress();
          }}
          style={({ pressed }) => [styles.mark, { backgroundColor: hue[mark.tone].wash }, pressed && { opacity: opacity.pressedFace }]}>
          <Txt variant="caption" style={[styles.markText, { color: hue[mark.tone].text }]}>
            {mark.word}
          </Txt>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingBottom: TabInset + space.xl },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    paddingHorizontal: margin.screen,
    paddingTop: space.s,
    height: TOP,
  },
  topMiddle: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: space.s },
  dayLine: { flexShrink: 1, fontFamily: face.semibold, textAlign: 'right' },
  // Each chip's touch area is a full 44 (control.minTouch) around its 34-pt face, so the row needs no padding of its own.
  chips: { gap: space.s, paddingHorizontal: margin.screen },
  chipTouch: { minHeight: control.minTouch, justifyContent: 'center' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    minHeight: 34,
    paddingHorizontal: space.m,
    borderRadius: radius.full,
    borderWidth: outline,
    backgroundColor: color.raised,
  },
  chipText: { fontFamily: face.bold },
  hero: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: space.xs,
    paddingTop: space.s,
  },
  picture: { flex: 1, alignSelf: 'stretch' },
  stage: { flex: 1, marginTop: space.xs },
  staged: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  faded: { opacity: 0.5 },
  words: { alignSelf: 'stretch', alignItems: 'center' },
  // Sentence case (docs/CONTENT_STYLE_GUIDE.md: no forced capitals).
  level: { marginTop: space.m, fontFamily: face.semibold },
  why: { marginTop: space.xs },
  then: { marginTop: 2 },
  marks: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: space.s,
    marginTop: space.s,
  },
  mark: {
    borderRadius: radius.full,
    paddingHorizontal: space.m,
    minHeight: 28,
    justifyContent: 'center',
  },
  markText: { fontFamily: face.bold },
  minutes: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  cardWrap: { paddingHorizontal: margin.screen, marginTop: 'auto' },
  lower: { gap: space.xs },
  cheer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.xs,
    marginBottom: -PERCH,
    marginLeft: space.xs,
    zIndex: 1,
  },
  cheerPress: { flexShrink: 1 },
  cheerText: { color: color.cheer },
  card: {
    backgroundColor: color.raised,
    borderRadius: radius.panel,
    borderWidth: outline,
    padding: space.l,
    paddingTop: space.xl,
    gap: space.m,
    shadowColor: color.shadowSoft,
    shadowOpacity: 0.08,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingHorizontal: space.xs,
  },
  rowText: { flex: 1, gap: 2 },
  // The text buttons' own tap room (44 high around 21 of words) reaches into PILL_CLEAR, so the words sit
  // PILL_CLEAR above the pill rather than PILL_CLEAR plus that room; the buttons stay full size.
  quiet: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', marginBottom: -QUIET_TUCK },
  sheetTop: { alignItems: 'center', gap: space.s },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  grow: { flex: 1 },
  // The longer of two labels side by side gets the room to stay on one line on a narrow phone.
  wider: { flex: 1.5 },
  round: {
    width: control.field,
    height: control.field,
    borderRadius: radius.full,
    borderWidth: outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noticeArt: { alignItems: 'center', gap: space.s },
  overloaded: { backgroundColor: hue.coral.wash, minHeight: 32 },
  easeIn: { backgroundColor: hue.emerald.wash, minHeight: 32 },
  dayLineWrap: { flexShrink: 1, alignItems: 'center', gap: space.xs },
  dayBar: { width: 96, height: 4, borderRadius: radius.full, backgroundColor: color.track, overflow: 'hidden' },
  dayBarFill: { height: 4, borderRadius: radius.full },
  below: {
    gap: space.l,
    paddingHorizontal: margin.screen,
    paddingTop: space.s,
  },
  review: { padding: space.xl, gap: space.l },
  glance: { flexDirection: 'row', gap: space.s },
  glanceItem: { flex: 1, alignItems: 'center', gap: 2 },
  heartActions: { flexDirection: 'row', gap: space.m },
});
