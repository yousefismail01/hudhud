import { daysShown } from '@/lib/schedule';
import { weekStartOf } from '@/lib/calendar';
import { qualitySummary, type WeekReport, weekReport } from '@/lib/week-report';
import { router } from '@/lib/router';
import { type SFSymbol, SymbolView } from 'expo-symbols';
import { useScrollToTop } from 'expo-router';
import { IsFocusedContext } from 'expo-router/build/react-navigation/core/useIsFocused';
import { type ComponentRef, createContext, type ReactNode, use, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, LayoutAnimation, type NativeScrollEvent, type NativeSyntheticEvent, Pressable, type ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Rise, useReducedMotion } from '@/components/motion';
import { PlanRows } from '@/components/plan-preview';
import { MAX_MINUTES, MIN_MINUTES, planRows, STEP } from '@/components/plan-summary';
import { TabInset } from '@/constants/theme';
import { thePrint } from '@/data/mushafs';
import { amountWord, linesOf, READ_LOG, khatmPercent, type ReadingDay, readingAhead, readNoor, readTitle, type ReadingToday } from '@/lib/khatm';
import { counted, joinSpoken, labelOf, placeParts, spokenText, unbroken } from '@/lib/labels';
import { type BirdMood, restingMood } from '@/lib/bird-director';
import { forecast, type ForecastDay } from '@/lib/forecast';
import { adoptLabel, goalsRowDetail } from '@/lib/goal-words';
import { overview } from '@/lib/overview';
import { goalToSay } from '@/lib/goals';
import { orderKeyOf } from '@/lib/order';
import { qcfPageOf } from '@/lib/qcf';
import { beganOn, companionLine, minutesPill, minutesReadingNote, minutesSheetLine, companionOfNew, companionSays, type CompanionInput, type DayFact, dayFacts, dayRows, type DaySummary, daySummary, dayWord, focusLine, type FocusLine, type FocusTarget, nearestJuz, type Nothing, type NothingAction, nextLine, nothingToday, planRowDetail, plannedMinutes, restWord, reviewAdvice, showsGoalsRow, showsKhatmRow, showsLogSession, showsPlanRow, showsMemorizeNow, showsWeekAhead, showsWeeklyReview, surahToFinish, tomorrowLine } from '@/lib/shown';
import { isActiveDay, keepingShort, summarizePlan, type Task } from '@/lib/plan';
import { dayKey, dayStart, shiftDay } from '@/lib/strength';
import { useProgress, useSettings, useStore, useStoreActions, useToday } from '@/state/store';
import { Art, type ArtName, FinishArt } from '@/ui/art';
import { Bird, BirdStage, useBirdEvent } from '@/ui/bird';
import { MAX_NOTES, MotiveNotes } from '@/ui/motive-notes';
import { DoMore } from '@/ui/do-more';
import { FocusSheet } from '@/ui/focus-picker';
import { HeartSheet } from '@/ui/heart-sheet';
import { LIGHTER_MESSAGE, LighterChoices, LighterPill, LighterSheet } from '@/ui/lighter-sheet';
import { awayLine } from '@/lib/away';
import { GroupedList, KindTile, ListRow, PlainTile } from '@/ui/list';
import { MemorizeNow } from '@/ui/memorize-now';
import { TodayOnlyLine } from '@/ui/today-only';
import { Button, Card, feel, IconButton } from '@/ui/core';
import { StreakPill } from '@/ui/data';
import { useGuardedPress } from '@/ui/press-guard';
import { Stepper } from '@/ui/controls';
import { Sheet } from '@/ui/sheet';
import { heldTitle, TaskDetailBody, type TaskDetailConfig, type TaskDetailFact } from '@/ui/task-detail';
import { announce, Notice, Skeleton, useAnnounce } from '@/ui/states';
import { SKIP_ALL, SkipAllSheet, skipLabel } from '@/ui/skip-flow';
import { TaskRow } from '@/ui/task-row';
import { useTodayHandoff } from '@/components/today-handoff';
import { ProgressBar, ProgressRing, SectionHeader } from '@/ui/stats';
import { lookOf, READING, READING_SYMBOL, mainRanges, mainTitle, type Mark, marksOf, partProgress, startWord, thenLine } from '@/ui/task-look';
import { actionMenu } from '@/ui/action-menu';
import { color, control, hue, type HueName, icon, lip, margin, motion, outline, radius, ratingHue, space, stroke, useLines, usePalette, opacity } from '@/ui/tokens';
import { face, STACK_SCALE, Txt } from '@/ui/type';
import { whyTitle } from '@/lib/why';
import { useShortWhy, useWhy, WhyFacts, WhySheet } from '@/ui/why-sheet';
import { dayName, dayShort, hifzMinutesOf, weekInsight, weekLoad } from '@/lib/week-words';
import { WeekChart } from '@/ui/week-chart';
import { DAY_WORDS, DayMark, MARK_OF } from '@/ui/calendar';

const RATING_WORD = { solid: 'Solid', shaky: 'Shaky', weak: 'Forgot' } as const;
/** The featured card's label row as it is drawn; its touch area is the full 44 points around it. */
const FEATURE_HEAD = 24;

/**
 * How Today is laid out. One list that scrolls, in the order a day is worked through: the title and the date;
 * the day's summary (a ring, how much is done, the minutes left; it opens to the day's plan); Hudhud with his
 * one line, standing on the featured card; the featured task (the first the plan has pending) with its art and
 * its Start; then Up next, Skipped and Completed as grouped lists; the day's notes; the week ahead as bars;
 * the plan and goals as rows; and Memorize now and Log a session. A section with nothing behind it is not drawn.
 * Nothing is measured to the screen: a section takes what its words need, and large text makes the page longer.
 */
/** Hudhud beside his line: small, a companion to the card under him (owner, 2026-12-02: a compact recommendation, not a stage). */
const HUDHUD = 48;
/** The featured card's art: a share of the width, never larger than this. */
const ART_SHARE = 0.29;
const ART_MAX = 116;
/** Text larger than this draws the week as a list (`STACK_SCALE`, from ui/type, gives the featured card's width to its words: the art is not drawn, Start stays on the first screen). */
const LIST_SCALE = 1.4;
/** The podium's and the sleeping Hudhud's size, as a share of the width. */
const FINISH_SHARE = 0.38;
const FINISH_MAX = 176;
const SLEEP_SHARE = 0.3;
const SLEEP_MAX = 128;
/** The week's bars on Today. */
/** Today's week cards: the compact bars' height, and the skeleton's while the week is read. */
const WEEK_CARD_BARS = 40;
const WEEK_CARD = 150;
/** Where the small title in the top bar begins to show as the large one scrolls away, and where it is whole. */
const BAR_FROM = 28;
const BAR_TO = 52;
/** The bar's row: the streak pill and Settings stay in it as the page scrolls. */
const BAR_ROW = 52;
/** Where the bench opens scrolled to (`below`). */
const BELOW = 520;

/**
 * For the /dev/today bench: a task to treat as skipped a moment ago (its Undo shows), whether to open scrolled
 * down, a task (by id) or "Memorize now" to open in its sheet (`why-<id>` for its Why sheet), and which folded parts to open
 * (the summary, Completed).
 */
export type TodayPreview = { skipped?: string; below?: boolean | number; open?: string; expand?: string };

/**
 * What the cards that are not a task say (lib/shown): why a day is empty and what fits it,
 * what comes next and when, tomorrow in a line. From the forecast, so it is what the plan will do.
 */
type DayInfo = { nothing: Nothing; next: string | null; tomorrow: string | null; streak: number; night: BirdRest; /** Passages late now (`status.behind`): what a catching-up mark counts. */ behind: number };
type BirdRest = ReturnType<typeof restingMood>;
const Info = createContext<DayInfo | null>(null);
/** Days of forecast read on an empty day (to find what comes next), and on any other (tomorrow only). */
const AHEAD_EMPTY = 8;
const AHEAD = 2;
/**
 * An empty day whose 8 days show nothing next (everything recited lately, as a hafiz who marks it all reviewed this week:
 * the fresh rule holds it all for about a third of its interval, Q-056) reads this far, after the screen is drawn.
 */
const AHEAD_FAR = 22;
/** The days the week's bars show: read after the screen is drawn, never in its render. */
const WEEK_DAYS = 7;

/** Start leads straight into the recitation, which lists everything the task covers. */
function start(task: Task) {
  router.push({ pathname: '/recite', params: { task: task.id } });
}

/** What is still to do today, in the plan's order: the hifz tasks, then the reading still to read. The first is featured. */
type Item = { type: 'task'; task: Task } | { type: 'read'; reading: ReadingToday };

/** What is said once a skipped task is asked back: that it is back only when it is, and a failed save is never silent. */
async function broughtBack(undo: Promise<boolean>): Promise<void> {
  try {
    if (await undo) announce('Brought back.');
  } catch {
    announce('Not saved. Try again.');
  }
}

/** Sections open and close in place; under Reduce Motion they are drawn at once. */
function fold(reduced: boolean) {
  if (!reduced) LayoutAnimation.configureNext(LayoutAnimation.create(motion.fade, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
}

/**
 * Today: the day's plan as one scrolling list. Its title and date; a summary of how much is done; the task to
 * begin with, featured with its art and its Start; the rest of the day as rows; then the week ahead, the plan
 * and goals, and the quiet actions. Hudhud stands on the featured card with his one line.
 */
export function TodayScreen({ preview }: { preview?: TodayPreview }) {
  return (
    <BirdStage>
      <Today preview={preview} />
    </BirdStage>
  );
}

function Today({ preview }: { preview?: TodayPreview }) {
  const reduced = useReducedMotion();
  const lines = useLines();
  const insets = useSafeAreaInsets();
  const { markFreezeSeen, undoSkip, updateSettings, answerHeartSuggestion, weekEntries } = useStoreActions();
  const { asides, extras, plan, freezeNotice, agenda, skippedToday, status, reading, heartSuggestion, pause } = useToday();
  const { streak, now, log, freezes, maxFreezes, snapshot, khatm, readSpeed, pausedDays, frozenDays: freezeDays, schedule, travel } = useProgress();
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
  // The bench opens a task's Why sheet with `open=why-<id>`.
  const [why, setWhy] = useState<Task | null>(() => (preview?.open?.startsWith('why-') ? (plan.find((t) => t.id === preview.open!.slice(4)) ?? null) : null));
  // The task skipped a moment ago, by id: found among today's skipped as the store publishes it (a skip from
  // Recite is handed back before Today has drawn it).
  const [lastSkipId, setLastSkipId] = useState<string | null>(preview?.skipped ?? null);
  const lastSkip = lastSkipId ? (skippedToday.find((t) => t.id === lastSkipId) ?? null) : null;
  // Said too: the list changes under VoiceOver without moving its focus.
  const skippedId = (id: string, extra: boolean) => {
    // An extra is removed, not skipped: there is nothing to undo (Extra practice offers it again).
    if (extra) {
      announce('Extra removed.');
      return;
    }
    setLastSkipId(id);
    announce('Skipped for today. Undo is under the card.');
  };
  const skipped = (task: Task) => skippedId(task.id, !!task.extra);
  const [minutesOpen, setMinutesOpen] = useState(preview?.open === 'minutes');
  // The minutes before "Use N min", while its Undo shows.
  const [minutesWas, setMinutesWas] = useState<number | null>(null);
  // The minutes sheet steps to the lighter-days choice in place; it opens on the minutes each time.
  const [minutesStep, setMinutesStep] = useState<'minutes' | 'lighter'>('minutes');
  const openMinutes = () => {
    setMinutesStep('minutes');
    setMinutesOpen(true);
  };
  // "Use N min": the plan's needed figure, with Undo on Today while it shows. Always the outline offer beside Done (Q-039,
  // Q-058): lowering the minutes on purpose is never pushed back up.
  const takeNeeded = () => {
    const was = settings.minutes;
    void updateSettings({ ...settings, minutes: Math.min(MAX_MINUTES, status.neededMinutes) }).then(() => setMinutesWas((kept) => kept ?? was));
    setMinutesOpen(false);
  };
  // Lighter days, offered where they help: beside the welcome back and in the minutes sheet (UX_JOURNEY_AUDIT 4).
  const [lighterOpen, setLighterOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const [heartOpen, setHeartOpen] = useState(false);
  const [opened, setOpened] = useState<string | null>(preview?.open && preview.open !== 'memorize' && preview.open !== 'minutes' && !preview.open.startsWith('why-') ? preview.open : null);
  const [summaryOpen, setSummaryOpen] = useState(preview?.expand === 'summary');
  const [completedOpen, setCompletedOpen] = useState(preview?.expand === 'completed');
  // Skipped opens by itself when it is all that is left of the day (the card over it points there), until it is folded by hand.
  const [skippedChoice, setSkippedOpen] = useState<boolean | null>(preview?.expand === 'skipped' ? true : null);
  const undoable = !!lastSkip;
  // Handed back by Recite (a skip there shows its Undo here) or Week ahead (one of today's tasks, opened in its sheet).
  useTodayHandoff((handoff) => {
    if ('skipped' in handoff) skippedId(handoff.skipped, handoff.extra);
    else setOpened(handoff.open);
  });

  // What is still to do, the plan's own order: the first is the one to begin with.
  const queue: Item[] = useMemo(() => [...pending.map((task) => ({ type: 'task' as const, task })), ...(reading && readLeft ? [{ type: 'read' as const, reading }] : [])], [pending, reading, readLeft]);
  const featured = queue[0] ?? null;
  const skippedOpen = skippedChoice ?? queue.length === 0;
  const upNext = queue.slice(1);
  const anything = plan.length + skippedToday.length > 0 || readLeft || readDone;
  // Done is everything recited and nothing set aside: never a rest day or an empty one (they have nothing to complete).
  const dayDone = queue.length === 0 && (done.length > 0 || readDone) && skippedToday.length === 0;
  // A reader with no khatm going: starting one is the day, unless it is a rest day.
  const startRead = !anything && !hifz && !reading && !resting;
  const idle = !anything && !startRead;
  // Everything earned today, reading included.
  const noorToday = useMemo(() => log.filter((row) => row.day === today).reduce((sum, row) => sum + row.noor, 0), [log, today]);

  // Nothing is shown without data behind it (lib/shown). An empty day reads further ahead, to say what comes next.
  const empty = hifz && plan.length === 0 && skippedToday.length === 0;
  const ahead = useMemo(() => (hifz ? forecast(snapshot, settings, now, plan, empty ? AHEAD_EMPTY : AHEAD, agenda) : []), [hifz, snapshot, settings, now, plan, empty, agenda]);
  // The week's bars are read once the screen is drawn (a week of plans is the costliest thing here), and kept while a newer week is read.
  // Not while Today is covered (a recitation saving behind /recite would pay for a week nobody sees): once, on return.
  const focused = use(IsFocusedContext) ?? true;
  // How far the khatm has come, for its row.
  const khatmPct = reading ? khatmPercent(khatm) : null;
  const [weekDays, setWeekDays] = useState<{ days: ForecastDay[]; reads: ReadingDay[] } | null>(null);
  useEffect(() => {
    if (!hifz || !focused) return;
    const timer = setTimeout(() => {
      const days = forecast(snapshot, settings, now, plan, WEEK_DAYS, agenda);
      // Each day's reading for the khatm going, as the Week screen counts it: the same minutes for a day on both.
      setWeekDays({ days, reads: days.length ? readingAhead(khatm, days[0].day, settings.days, readSpeed, days.length) : [] });
    }, 0);
    return () => clearTimeout(timer);
  }, [hifz, focused, snapshot, settings, now, plan, agenda, khatm, readSpeed]);
  // Further ahead only for an empty day with nothing in its 8 days: once drawn, never in the render (a forecast is costly).
  const nearNext = useMemo(() => nextLine(ahead, today), [ahead, today]);
  const [farNext, setFarNext] = useState<{ key: object; line: string | null } | null>(null);
  useEffect(() => {
    if (!hifz || !empty || nearNext || !focused) return;
    const timer = setTimeout(() => setFarNext({ key: ahead, line: nextLine(forecast(snapshot, settings, now, plan, AHEAD_FAR, agenda), today) }), 0);
    return () => clearTimeout(timer);
  }, [hifz, empty, nearNext, focused, ahead, snapshot, settings, now, plan, agenda, today]);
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
      next: nearNext ?? (farNext?.key === ahead ? farNext.line : null),
      // With tomorrow's reading, the convention the Week ahead card uses for the same day.
      tomorrow: tomorrowLine(ahead[1], reading && ahead[0] ? (readingAhead(khatm, ahead[0].day, settings.days, readSpeed, 2)[1]?.minutes ?? 0) : 0),
      streak,
      // Asleep only on a rest day or at night: an empty day in the daytime is not a day of rest.
      night: restingMood({ now: new Date(now), restDay: resting }),
      behind: hifz ? status.behind : 0,
    }),
    [settings, known, status, asides, extras, reading, ahead, streak, now, resting, pause, hifz, khatm, readSpeed, nearNext, farNext],
  );

  // After a recitation (or reading) the screen comes back with one more thing done: back at the top, where the
  // summary's ring moves on and the next task is featured.
  const whole = useRef<ComponentRef<typeof ScrollView>>(null);
  const seenDone = useRef<number | null>(null);
  useEffect(() => {
    const count = done.length + (readDone ? 1 : 0);
    const before = seenDone.current;
    seenDone.current = count;
    if (before !== null && count > before) whole.current?.scrollTo({ x: 0, y: 0, animated: false });
  }, [done, readDone]);

  useBirdEvent(idle && resting ? 'restDay' : null);
  // Back after days away: one warm line, never scolding; it says what the absence changed (lib/away awayLine).
  const away = status.away;
  const welcome = away ? awayLine(away) : null;
  // New work held for repair has no task to carry the mark, so the first review task carries it.
  const newPaused = status.slowed === 'paused' && !plan.some((t) => t.kind === 'new');
  const mood = restingMood({ now: new Date(now), dayDone, restDay: resting });
  const opening = opened ? (plan.find((t) => t.id === opened) ?? skippedToday.find((t) => t.id === opened) ?? null) : null;

  // The day as the summary counts it (lib/shown): the tasks, done or not, the reading when there is a portion; skipped work counts in nothing.
  const rows = useMemo(() => dayRows(plan, skippedToday, reading), [plan, skippedToday, reading]);
  const summary = hifz || reading ? daySummary(rows) : null;
  // The ring moves on once Today is in front again, not behind the recitation that moved it.
  const [ringShare, setRingShare] = useState(summary?.share ?? 0);
  if (focused && summary && summary.share !== ringShare) setRingShare(summary.share);
  // The minutes pill (lib/shown `minutesPill`): "Needs N min", or "Catching up" when the minutes are enough and only a late backlog is left.
  // After an absence the welcome speaks first (it offers lighter days); the minutes ask waits for the next day.
  // Whether keeping is the cause (the summary's `slipping`), asked only while the pill could name minutes.
  const slipping = useMemo(
    () => (!away && status.overloaded && status.neededMinutes > settings.minutes ? keepingShort(snapshot, settings, dayStart(now), agenda) : false),
    [away, status.overloaded, status.neededMinutes, snapshot, settings, now, agenda],
  );
  const minutesNote = away ? null : minutesPill({ ...status, slipping }, settings.minutes);
  // Back after days away (and no lighter days yet): the pill offers them, one tap from Today (UX_JOURNEY_AUDIT 4).
  const easeIn = hifz && !!away && !pause;
  const began = useMemo(() => beganOn(log), [log]);
  // New ayahs this week as Weekly insights counts them (lib/week-report: from the sessions' own records, never from what
  // is marked memorized, which edits, setup and restores also set; docs/METRICS.md C1). Read after the log changes.
  // The week as Weekly insights reports it (the same function and inputs: the days set as they were, travel days),
  // so the card and the page never disagree. The week before is read too, for the ratings' comparison.
  const [weekNow, setWeekNow] = useState<{ report: WeekReport; before: WeekReport; todayAyahs: number | null } | null | undefined>(undefined);
  // The log's last entry: what changes the week's rows.
  const lastAt = log.length ? log[log.length - 1].at : 0;
  useEffect(() => {
    let live = true;
    const start = weekStartOf(today);
    const travelDays = new Set(travel);
    weekEntries(shiftDay(start, -7), today)
      .then((rows) => {
        if (!live) return;
        const input = { rows, today, activeDays: daysShown(schedule, settings.days, today, travelDays), frozenDays: freezeDays, pausedDays, travelDays, began, memorizedNow: () => false };
        // Today's new ayahs for the finished card, by the same per-ayah rule (Q-003): the week's report over today's rows.
        const todayAyahs = weekReport({ ...input, rows: rows.filter((r) => r.day === today), day: today }).newAyahs;
        setWeekNow({ report: weekReport({ ...input, day: today }), before: weekReport({ ...input, day: shiftDay(start, -7) }), todayAyahs });
      })
      .catch(() => live && setWeekNow(null));
    return () => {
      live = false;
    };
  }, [weekEntries, today, lastAt, log.length, settings.days, schedule, travel, freezeDays, pausedDays, began]);

  // The one line beside Hudhud: the single most useful thing now. It counts as one of Today's notes (MotiveNotes), and a goal it names is not said there again.
  const reviewTask = pending.find((t) => t.kind === 'old' || t.kind === 'recent' || t.kind === 'rescue')?.id ?? null;
  const newTask = pending.find((t) => t.kind === 'new') ?? null;
  const goal = hifz ? goalToSay(status.goals) : null;
  const finishing = useMemo(() => (hifz ? surahToFinish(snapshot, newTask, orderKeyOf(settings)) : null), [hifz, snapshot, newTask, settings]);
  const nearest = useMemo(() => (hifz && pending.length ? nearestJuz(snapshot) : null), [hifz, pending.length, snapshot]);
  const focus: FocusLine | null =
    idle || startRead || dayDone
      ? null
      : focusLine({
          dayDone: false,
          rest: false,
          streak,
          tomorrow: info.tomorrow,
          away: hifz && away ? { reviewFirst: away.reviewFirst } : null,
          behind: hifz ? status.behind : 0,
          reviewTask,
          goal: goal ? { id: goal.goal.id, title: goal.title, status: goal.status, by: dayWord(goal.goal.by, today), daysLeft: goal.daysLeft } : null,
          finishing,
          nearest,
        });
  const lineGo = (target: FocusTarget) => {
    // A line about a task opens it.
    if (target.to === 'task') setOpened(target.id);
    else if (target.to === 'goal') router.push({ pathname: '/goals', params: { id: target.id } });
    else if (target.to === 'juz') router.push({ pathname: '/juz/[juz]', params: { juz: String(target.juz) } });
    else router.push(target.to === 'week' ? '/week' : '/streak');
  };

  // Hudhud as a companion (lib/shown companionLine): the greeting once, before anything is recited; late review or
  // a goal (focusLine, it leads where it says); otherwise a line for the task that is featured.
  const untouched = done.length === 0 && !readDone;
  const greeting = untouched && welcome ? welcome : null;
  // Late review is advice only when it can be acted on and is not the card already featured (lib/shown reviewAdvice):
  // "Review first" is never said over another task without leading to that review.
  const featuredId = featured?.type === 'task' ? featured.task.id : null;
  const lateTask = pending.find((t) => t.kind === 'old' && (t.catchUp || t.overdue))?.id ?? null;
  const advice = hifz && !greeting ? reviewAdvice({ behind: status.behind, reviewTask: lateTask, featured: featuredId }) : null;
  // A goal's line or a milestone. The welcome is the greeting, said once before anything is recited: it does not come back as a line.
  const lineFocus = !greeting && !advice && focus && (focus.kind === 'goal' || focus.kind === 'finish' || focus.kind === 'progress') ? focus : null;
  const companion: CompanionInput | null = featured ? (featured.type === 'read' ? { kind: 'read' } : featured.task.kind === 'new' ? companionOfNew(snapshot, featured.task) : { kind: featured.task.kind }) : startRead ? { kind: 'read' } : skippedToday.length ? { kind: 'skipped' } : null;
  // His word for the featured task only at a milestone (a surah begins, its last ayahs): a line that only names the kind of work is not said.
  const said = companion && companionSays(companion) ? companionLine(companion) : null;
  const cheerWords = greeting ?? advice?.title ?? lineFocus?.text ?? said?.text ?? '';
  // His pose goes with the words (asleep at night whatever they are).
  const birdMood: BirdMood = greeting ? 'wave' : mood === 'sleep' ? mood : advice ? 'determined' : said && said.pose !== 'idle' ? (said.pose === 'reading' ? 'encourage' : said.pose) : mood;
  // (His reading pose, the mushaf held open, is drawn for a large Hudhud and does not show at this size: a milestone takes the encouraging one.)

  // The tab pressed again while in front: back to the top.
  useScrollToTop(whole);
  // The small title in the bar shows as the large one scrolls under it: drawn natively, no state per scroll event.
  const belowAt = typeof preview?.below === 'number' ? preview.below : preview?.below ? BELOW : 0;
  const [scrollY] = useState(() => new Animated.Value(belowAt));
  // Once the bar's face is shown it is a bar: a tap on it must not reach a row scrolled under it. Set only as the scroll crosses, never per event.
  const [barSolid, setBarSolid] = useState(!!preview?.below);
  const [onScroll] = useState(() =>
    Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
      useNativeDriver: true,
      // The same value leaves the state as it is (no render): it changes only as the scroll crosses the line.
      listener: (event: NativeSyntheticEvent<NativeScrollEvent>) => setBarSolid(event.nativeEvent.contentOffset.y >= BAR_TO),
    }),
  );
  const barShown = scrollY.interpolate({ inputRange: [BAR_FROM, BAR_TO], outputRange: [0, 1], extrapolate: 'clamp' });

  const date = new Date(now).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const bottomRows = showsPlanRow(settings.hifz) || showsGoalsRow(settings.hifz) || showsKhatmRow(reading);

  return (
    <Info value={info}>
      <SafeAreaView style={styles.screen} edges={['top']}>
        <Animated.ScrollView
          ref={whole}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          onScroll={onScroll}
          contentOffset={belowAt ? { x: 0, y: belowAt } : undefined}>
          <View style={styles.top}>
          <View style={styles.head}>
            <View style={styles.titleRow}>
              <Txt variant="display" accessibilityRole="header" style={styles.grow}>
                Today
              </Txt>
            </View>
            <View style={styles.dateRow}>
              <Txt variant="caption" style={styles.date}>
                {date}
              </Txt>
              {pause && hifz ? (
                // Lighter days (lib/pause): said under the title, in place of the minutes ask (the reciter chose a small day).
                <LighterPill />
              ) : easeIn ? (
                <StatusPill text="Lighter days?" label="Lighter days" hint="A third of your minutes, review only" tone="emerald" onPress={() => setLighterOpen(true)} />
              ) : minutesNote && hifz ? (
                // More to keep than the day's minutes allow, or a late backlog being paid: one compact line that opens the minutes.
                <StatusPill text={minutesNote.text} label={minutesNote.label} hint="Opens minutes a day" tone="coral" onPress={openMinutes} />
              ) : null}
            </View>
          </View>

          {minutesWas !== null ? (
            // "Use N min" reaches past today: what it was is kept, said, and can be put back (as on Goals).
            <Notice
              tone="emerald"
              text={`Now ${settings.minutes} min a day`}
              action={{
                label: 'Undo',
                onPress: () => {
                  const was = minutesWas;
                  void updateSettings({ ...settings, minutes: was }).then(() => setMinutesWas(null));
                },
              }}
            />
          ) : null}

          {summary ? (
            <Summary
              summary={summary}
              share={ringShare}
              open={summaryOpen}
              onToggle={() => {
                fold(reduced);
                setSummaryOpen((was) => !was);
              }}>
              <PlanLines plan={plan} reading={reading} minutes={settings.minutes} lighter={!!pause} hifz={hifz} onMinutes={openMinutes} />
            </Summary>
          ) : null}

          <View style={styles.lead}>
            {/* Hudhud, small, with his one line over the card: advice that leads to a pending review, a goal, a greeting, or a
                word for the task featured. The finished card has him on its podium and the rest card asleep (one bird a screen). */}
            {!dayDone && !idle && cheerWords ? (
              <HudhudLine
                mood={birdMood}
                text={cheerWords}
                action={advice?.action}
                advice={!!advice}
                tone={lineFocus?.tone}
                onPress={advice ? () => setOpened(advice.task) : lineFocus?.target ? () => lineGo(lineFocus.target!) : undefined}
              />
            ) : null}
            {featured ? (
              // The next task takes the card as the one before it is finished: it rises into place.
              <Rise key={featured.type === 'task' ? featured.task.id : 'read'} distance={10}>
                {featured.type === 'task' ? (
                  <TaskFeature task={featured.task} newPaused={newPaused && featured.task === pending[0]} onWhy={setWhy} onSkipped={skipped} onOpen={(task) => setOpened(task.id)} />
                ) : (
                  <ReadFeature reading={featured.reading} />
                )}
              </Rise>
            ) : dayDone ? (
              <FinishedCard facts={dayFacts(done, noorToday, weekNow?.todayAyahs)} startKhatm={!hifz && !reading} />
            ) : startRead ? (
              <ReadFeature reading={null} />
            ) : idle ? (
              <RestCard resting={resting} />
            ) : (
              <SetAsideCard skipped={skippedToday} />
            )}
          </View>
          </View>

          {undoable ? (
            // The undo sits where the skip happened.
            // Already said as the skip landed (`skipped`): the notice stays quiet.
            <Notice
              quiet
              tone="emerald"
              text={lastSkip ? `${lookOf(lastSkip).label} skipped` : 'Skipped'}
              action={{
                label: 'Undo',
                onPress: () => {
                  // The row leaves with the task's return (it shows only while the task is still skipped): one change, drawn together.
                  const t = lastSkip;
                  fold(reduced);
                  if (t) void broughtBack(undoSkip(t.id)).then(() => setLastSkipId(null));
                },
              }}
            />
          ) : null}

          {upNext.length ? (
            <View style={styles.section}>
              <SectionHeader large title="Up next" />
              <GroupedList led>
                {upNext.map((item) =>
                  item.type === 'task' ? (
                    <TaskRow key={item.task.id} task={item.task} onPress={() => setOpened(item.task.id)} />
                  ) : (
                    <ListRow
                      key="read"
                      strong
                      leading={<KindTile tone={READING.tone} symbol={READING_SYMBOL} />}
                      title={READING.label}
                      subtitle={readTitle(item.reading.left ?? item.reading.portion!)}
                      detail={`${Math.max(1, Math.round(item.reading.minutes))} min`}
                      spoken={spokenText(`${READING.label}, ${readTitle(item.reading.left ?? item.reading.portion!)}, ${counted(Math.max(1, Math.round(item.reading.minutes)), 'minute')}`)}
                      accessibilityHint="Opens today’s reading"
                      onPress={() => router.push('/read')}
                    />
                  ),
                )}
              </GroupedList>
            </View>
          ) : null}

          {/* What is finished and what was set aside, folded, in one quiet group. Skipped is never counted as completed. */}
          {done.length || (readDone && reading) || skippedToday.length ? (
            <GroupedList led quiet>
              {done.length || (readDone && reading) ? (
                <ListRow
                  key="completed"
                  strong
                  leading={<KindTile tone="emerald" symbol="checkmark" />}
                  title="Completed"
                  detail={tasksWord(done.length + (readDone && reading ? 1 : 0))}
                  spoken={`Completed, ${tasksWord(done.length + (readDone && reading ? 1 : 0))}`}
                  expanded={completedOpen}
                  accessibilityHint={completedOpen ? 'Hides what is done' : 'Shows what is done'}
                  onPress={() => {
                    fold(reduced);
                    setCompletedOpen((was) => !was);
                  }}
                />
              ) : null}
              {completedOpen ? done.map((task) => <TaskRow key={task.id} task={task} state="done" onPress={() => setOpened(task.id)} />) : null}
              {completedOpen && readDone && reading ? (
                <ListRow
                  key="read"
                  quiet
                  strong
                  leading={<KindTile tone={READING.tone} symbol={READING_SYMBOL} quiet />}
                  title={READING.label}
                  subtitle={reading.portion ? readTitle(reading.portion) : undefined}
                  detail="Read more"
                  accessibilityHint="Reads on past today’s portion"
                  onPress={() => router.push({ pathname: '/read', params: { more: '1' } })}
                />
              ) : null}
              {skippedToday.length ? (
                <ListRow
                  key="skipped"
                  strong
                  leading={<KindTile tone="sand" symbol="forward.end" />}
                  title="Skipped"
                  detail={tasksWord(skippedToday.length)}
                  spoken={`Skipped, ${tasksWord(skippedToday.length)}`}
                  expanded={skippedOpen}
                  accessibilityHint={skippedOpen ? 'Hides what was skipped' : 'Shows what was skipped, to bring it back'}
                  onPress={() => {
                    fold(reduced);
                    setSkippedOpen(!skippedOpen);
                  }}
                />
              ) : null}
              {skippedOpen ? skippedToday.map((task) => <TaskRow key={`skipped-${task.id}`} task={task} state="skipped" onPress={() => setOpened(task.id)} />) : null}
            </GroupedList>
          ) : null}

          {/* Only new work or only review, today (lib/agenda): one quiet line while both are pending. */}
          {hifz ? <TodayOnlyLine /> : null}
          {/* Today's notes and suggestions: two at most in all, and one suggestion at a time. The by-heart card (below)
              counts as one of the two and, while it shows, the focus suggestion waits (it is the rarer, one-time question).
              The one line beside Hudhud counts as one of the two, and a goal it names is not said again. */}
          <MotiveNotes
            onMinutes={openMinutes}
            onFocus={() => setFocusOpen(true)}
            onHeart={() => setHeartOpen(true)}
            room={MAX_NOTES - (hifz && heartSuggestion ? 1 : 0) - (advice || lineFocus ? 1 : 0)}
            suggesting={hifz && !!heartSuggestion}
            saidGoal={lineFocus?.kind === 'goal'}
          />
          {hifz && heartSuggestion ? (
            // Offered once, quietly: a short surah settled for months. Either answer puts it away.
            <View style={[styles.surface, styles.question, { borderColor: lines.hairline }]}>
              <Txt variant="card">
                {heartSuggestion.title} has been solid for {heartSuggestion.months} months. Stop reviewing it?
              </Txt>
              <Txt variant="caption">By heart: one check a year.</Txt>
              <View style={styles.heartActions}>
                <Button label="By heart" kind="outline" small onPress={() => void answerHeartSuggestion(heartSuggestion.surah, true)} style={styles.grow} />
                <Button label="Keep reviewing" kind="outline" small onPress={() => void answerHeartSuggestion(heartSuggestion.surah, false)} style={styles.wider} />
              </View>
            </View>
          ) : null}

          {hifz && (weekDays || known > 0 || plan.length > 0) ? <WeekAhead week={weekDays} minutes={settings.minutes} /> : null}

          {/* A week to look back on first: nothing for a reciter who joined today. */}
          {showsWeeklyReview(log, today) && weekNow !== null ? <WeekProgress week={weekNow} today={today} hifz={hifz} /> : null}

          {/* What is set, as rows that open it: the plan (minutes and days), the goals, a khatm going. */}
          {bottomRows ? (
            <GroupedList led>
              {showsPlanRow(settings.hifz) ? (
                <ListRow strong leading={<PlainTile symbol="calendar" />} title="Your plan" subtitle={planRowDetail(settings.minutes, settings.days)} onPress={() => router.push('/plan')} />
              ) : null}
              {showsGoalsRow(settings.hifz) ? (
                // With no goal the line under the name is the invitation: said once.
                <ListRow strong leading={<PlainTile symbol="target" />} title="Goals" subtitle={status.goals.length ? goalsRowDetail(status.goals) : 'Set a surah or juz by a date'} onPress={() => router.push('/goals')} />
              ) : null}
              {reading && showsKhatmRow(reading) ? (
                <ListRow
                  strong
                  leading={<PlainTile symbol={READING_SYMBOL} />}
                  title="Your khatm"
                  subtitle={[khatmPct !== null ? `${khatmPct}% read` : null, reading.rest ? 'no reading today' : reading.left ? 'not read yet today' : reading.done ? 'read today' : null].filter(Boolean).join(', ') || undefined}
                  onPress={() => router.push('/khatm')}
                />
              ) : null}
            </GroupedList>
          ) : null}

          {/* "Memorize now" and "Log a session": the quiet actions, after everything planned. */}
          <QuietActions hifz={hifz} openMemorize={preview?.open === 'memorize'} />
        </Animated.ScrollView>

        {/* The bar: the streak and Settings stay in it as the page scrolls (as bar buttons do when a large title collapses);
            its face, hairline and small title show once the large title has scrolled under it, and from then it takes the touches on it. The small title is not for
            VoiceOver: the large one is the heading. */}
        <View pointerEvents={barSolid ? 'auto' : 'box-none'} style={[styles.bar, { height: insets.top + BAR_ROW, paddingTop: insets.top }]}>
          <Animated.View pointerEvents="none" style={[styles.barFace, { opacity: barShown, borderBottomColor: lines.hairline }]} />
          {/* Centred in the room beside the controls and kept to one line, so it never runs under the streak capsule; a bar title does not grow past 1.3 (the large title scales). */}
          <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.barTitle, { opacity: barShown }]}>
            <Txt variant="label" numberOfLines={1} maxFontSizeMultiplier={1.3}>
              Today
            </Txt>
          </Animated.View>
          <StreakPill compact days={streak} lit={recitedToday} freezes={freezes} onPress={() => router.push('/streak')} />
          {/* Level with the capsule's face, which stands a lip above its foot. */}
          <View style={styles.gear}>
            <IconButton symbol="gearshape" label="Settings" onPress={() => router.push('/settings')} />
          </View>
        </View>

        {freezeNotice ? (
          <Sheet visible title={coveredTitle(freezeNotice, now)} message="Your streak is safe." onClose={() => void markFreezeSeen()}>
            <View style={styles.noticeArt}>
              <Art name="streakFreeze" size={120} />
              <Txt variant="caption" center>
                {freezes} of {maxFreezes} freezes held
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
          message={minutesStep === 'lighter' ? LIGHTER_MESSAGE : minutesSheetLine(minutesNote?.sheet ?? null, recitedToday)}
          onClose={() => setMinutesOpen(false)}>
          {minutesStep === 'lighter' ? (
            <>
              <LighterChoices onClose={() => setMinutesOpen(false)} />
              <Button kind="text" label="Back" onPress={() => setMinutesStep('minutes')} />
            </>
          ) : (
            <>
              <Card>
                <Stepper
                  text={`${settings.minutes} min`}
                  label="Minutes a day"
                  onLess={settings.minutes > MIN_MINUTES ? () => void updateSettings({ ...settings, minutes: Math.max(MIN_MINUTES, settings.minutes - STEP) }) : null}
                  onMore={settings.minutes < MAX_MINUTES ? () => void updateSettings({ ...settings, minutes: Math.min(MAX_MINUTES, settings.minutes + STEP) }) : null}
                />
              </Card>
              {/* Reading is never in these minutes: said apart while a khatm is going (lib/shown). */}
              {minutesReadingNote(!!khatm.current, reading) ? <Txt variant="caption">{minutesReadingNote(!!khatm.current, reading)}</Txt> : null}
              {/* What the minutes chosen mean, as the plan says it (Q-058): only while the sheet is open. */}
              {minutesOpen ? <MinutesOutcome /> : null}
              {status.neededMinutes > settings.minutes ? (
                <Button
                  kind="outline"
                  label={adoptLabel(status.neededMinutes)}
                  onPress={takeNeeded}
                />
              ) : null}
              <Button label="Done" onPress={() => setMinutesOpen(false)} />
              {/* More than the minutes allow: lighter days are the other way through a hard stretch (a step of this sheet, never a second one). */}
              {!pause ? <Button kind="text" label="Lighter days" onPress={() => setMinutesStep('lighter')} /> : null}
            </>
          )}
        </Sheet>
        <LighterSheet visible={lighterOpen} onClose={() => setLighterOpen(false)} />
      </SafeAreaView>
    </Info>
  );
}

/**
 * Under the minutes sheet's stepper: the plan's own rows at the minutes now set (components/plan-preview `PlanRows`), so a
 * change shows what it does (new lines a day, the review cycle, the finish). `summarizePlan` only: Today never asks
 * the costly `finishWindow`. The days row is left out: the sheet sets minutes, not days.
 */
function MinutesOutcome() {
  const { snapshot, settings, now, agenda, outlook } = useStore();
  const plan = useMemo(() => summarizePlan(snapshot, settings, dayStart(now), agenda, outlook), [snapshot, settings, now, agenda, outlook]);
  const rows = useMemo(() => planRows(plan, now).filter((row) => row.symbol !== 'calendar'), [plan, now]);
  return <PlanRows rows={rows} />;
}

/** "A freeze covered yesterday", in plain words, whichever day it was. */
function coveredTitle(notice: { day: string; count: number }, now: number) {
  if (notice.count > 1) return `Freezes covered ${notice.count} days`;
  const yesterday = shiftDay(dayKey(now), -1);
  if (notice.day === yesterday) return 'A freeze covered yesterday';
  return `${new Date(`${notice.day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long' })} was covered`;
}

const tasksWord = (n: number) => `${n} ${n === 1 ? 'task' : 'tasks'}`;

/**
 * Hudhud, small, beside his one line over the featured card. Advice (late review that can be acted on) sits on a
 * restrained wash of its colour with its action under the words and leads to that review; a goal's line leads to
 * the goal; a greeting or a word for the featured task is plain and leads nowhere. Hudhud is his own stop for
 * VoiceOver; the words are a button only when they lead somewhere.
 */
function HudhudLine({ mood, text, action, advice, tone, onPress }: { mood: BirdMood; text: string; action?: string; advice?: boolean; tone?: HueName; onPress?: () => void }) {
  const words = (
    <View style={styles.hudhudWords}>
      <Txt variant="label" style={advice ? undefined : tone ? { color: hue[tone].text } : styles.cheerText}>
        {text}
      </Txt>
      {action ? (
        <Txt variant="caption" tone="coral" style={styles.markText}>
          {action}
        </Txt>
      ) : null}
    </View>
  );
  return (
    <View style={[styles.hudhud, advice && styles.hudhudAdvice]}>
      <Bird mood={mood} size={HUDHUD} greet tappable />
      {onPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={action ? `${text}. ${action}` : text}
          accessibilityHint={advice ? 'Opens that review' : 'Opens what it names'}
          onPress={() => {
            feel.select();
            onPress();
          }}
          style={({ pressed }) => [styles.hudhudPress, pressed && { opacity: opacity.pressedFace }]}>
          {words}
          <SymbolView accessible={false} name="chevron.right" size={icon.xs} weight="semibold" tintColor={color.faint} />
        </Pressable>
      ) : (
        <View style={styles.hudhudPress}>{words}</View>
      )}
    </View>
  );
}

/** A short status under the title that opens what it names: the minutes, or lighter days. */
function StatusPill({ text, label, hint, tone, onPress }: { text: string; label: string; hint: string; tone: HueName; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={({ pressed }) => [styles.status, { backgroundColor: hue[tone].wash }, pressed && { opacity: opacity.pressedFace }]}>
      <Txt variant="small" numberOfLines={1} style={[styles.statusText, { color: hue[tone].text }]}>
        {text}
      </Txt>
    </Pressable>
  );
}


/**
 * The day's summary: a ring of how much is done, the count and the minutes left, and a chevron. The whole row
 * opens the day's plan in place (what each task asks for, and the minutes set beside the minutes planned).
 */
function Summary({ summary, share, open, onToggle, children }: { summary: DaySummary; /** The ring's share: the summary's, held while Today is covered. */ share: number; open: boolean; onToggle: () => void; children: ReactNode }) {
  const palette = usePalette();
  const lines = useLines();
  return (
    <View style={styles.summarySurface}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={summary.spoken}
        accessibilityHint={open ? 'Hides today’s plan' : 'Shows today’s plan'}
        accessibilityState={{ expanded: open }}
        onPress={() => {
          feel.select();
          onToggle();
        }}
        style={({ pressed }) => [styles.summary, pressed && styles.rowPressed]}>
        <ProgressRing value={share} track={palette.color.grabber} />
        <View style={styles.summaryWords}>
          <Txt variant="label">{summary.title}</Txt>
          {summary.line ? <Txt variant="caption">{summary.line}</Txt> : null}
        </View>
        <SymbolView accessible={false} name={open ? 'chevron.up' : 'chevron.down'} size={icon.xs} weight="semibold" tintColor={color.faint} />
      </Pressable>
      {open ? <View style={[styles.planLines, { borderTopColor: lines.hairline }]}>{children}</View> : null}
    </View>
  );
}

/**
 * The summary, opened: each task of the day with what it asks for (its amount; its rating once it is recited),
 * the reading, then the minutes set for a day beside the minutes this day was planned at when they differ.
 * The count and the minutes left are on the summary's own row and are not said again here.
 */
function PlanLines({ plan, reading, minutes, lighter, hifz, onMinutes }: { plan: Task[]; reading: ReadingToday | null; minutes: number; lighter: boolean; hifz: boolean; onMinutes: () => void }) {
  const lines = useLines();
  // What the plan gave the day's minutes (lib/shown `plannedMinutes`, hifz only): its own tasks. Not an extra or a logged session (added to the day), and never reading (outside the budget).
  const total = Math.round(plannedMinutes(plan).hifz);
  const portion = portion0(reading);
  // The figure is hifz only: said so when the day also has reading, which is listed just above it.
  const workWord = ['Planned workload', lighter ? 'lighter day' : null, portion ? 'without reading' : null].filter(Boolean).join(', ');
  const amount = reading?.left ?? portion;
  const over = Math.max(0, total - minutes);
  return (
    <>
      <Txt variant="micro" tone="muted" accessibilityRole="header" style={styles.planHead}>
        Today’s tasks
      </Txt>
      {plan.map((task) => {
        const look = lookOf(task);
        // A task still to do says what it asks for. A recited one says so, and how it was rated: the rating is the reciter's own recall, not a target.
        return <PlanLine key={task.id} tone={look.tone} label={look.label} value={task.done ? (task.rating ? `Done, rated ${RATING_WORD[task.rating]}` : 'Done') : (task.subtitle ?? mainTitle(task))} />;
      })}
      {portion ? <PlanLine tone={READING.tone} label={READING.label} value={reading?.left && amount ? `About ${amountWord(linesOf(amount.start, amount.end))}` : 'Done'} /> : null}
      {hifz ? (
        // What the plan gave today of the minutes set for a day, as one figure and one bar; it opens the minutes.
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${workWord}, ${total} of ${counted(minutes, 'minute')}${over ? `, ${counted(over, 'minute')} above your ${counted(minutes, 'minute')} a day` : ''}`}
          accessibilityHint="Opens minutes a day"
          onPress={() => {
            feel.select();
            onMinutes();
          }}
          style={({ pressed }) => [styles.workload, { borderTopColor: lines.hairline }, pressed && { opacity: opacity.pressedFace }]}>
          <View style={styles.planLine}>
            <Txt variant="micro" tone="muted" style={styles.grow}>
              {workWord}
            </Txt>
            <Txt variant="caption" tone="text">
              {total} of {minutes} min
            </Txt>
            <SymbolView accessible={false} name="chevron.right" size={icon.xs} weight="semibold" tintColor={color.faint} />
          </View>
          {/* Planned against the minutes set, on one scale: within them the bar stops short; past them the part above is drawn apart, in sand. Never what is recited (the ring is). */}
          <View style={styles.workBar}>
            <View style={[styles.workFill, { flex: Math.min(total, minutes) }]} />
            {over ? <View style={[styles.workOver, { flex: over }]} /> : <View style={{ flex: Math.max(0, minutes - total) }} />}
          </View>
          {over ? (
            <Txt variant="caption">
              {over} min above your {minutes} min a day
            </Txt>
          ) : null}
        </Pressable>
      ) : null}
    </>
  );
}

/** The khatm's portion today, when it is a reading day. */
const portion0 = (reading: ReadingToday | null) => (reading && !reading.rest ? reading.portion : null);

function PlanLine({ tone, label, value }: { tone: HueName; label: string; value: string }) {
  return (
    <View style={styles.planLine} accessible accessibilityLabel={`${label}, ${value}`}>
      <View style={[styles.planDot, { backgroundColor: hue[tone].base }]} />
      <Txt variant="caption" tone="text" style={styles.planLabel}>
        {label}
      </Txt>
      <Txt variant="caption">{value}</Txt>
    </View>
  );
}

/**
 * The featured card, one layout for every kind of work (and for reading), on the kind's wash. A header: the kind
 * in its colour, and ⋯ at the trailing corner for everything else that can be done with it. The content: what it
 * covers in the card's largest words, its ayahs and where it is under them, and the kind's art at the trailing
 * side; then how long and what it earns. Then one action, the full width. Under it the engine's marks, so more
 * marks never push the action away. The words and art open the task's details. At large text the art is not drawn.
 */
function FeatureCard({
  tone,
  label,
  title,
  under,
  where,
  minutes,
  noor,
  note,
  then,
  art,
  marks,
  onMarks,
  progress,
  spoken,
  onOpen,
  onMenu,
  menuHint,
  children,
}: {
  tone: HueName;
  label: string;
  title: string;
  /** Under the title, in the body weight: its ayahs, or what follows the first stretch. */
  under?: string | null;
  /** How much and where, always the quiet line. */
  where?: string | null;
  minutes?: number;
  noor?: number;
  /** A few words of why. */
  note?: string | null;
  /** New lines that follow relearning. */
  then?: string | null;
  art: ArtName;
  marks?: Mark[];
  onMarks?: () => void;
  /** A task carried over days: how many of its days are done. */
  progress?: { done: number; of: number } | null;
  spoken: string;
  onOpen?: () => void;
  onMenu?: () => void;
  menuHint?: string;
  /** The one action. */
  children: ReactNode;
}) {
  const { width, fontScale } = useWindowDimensions();
  const wide = fontScale <= STACK_SCALE;
  const size = Math.round(Math.min(ART_MAX, width * ART_SHARE));
  // One menu per tap (a second tap would ask for a second action sheet).
  const menu = useGuardedPress(onMenu ?? null);
  const top = (
    <>
      <View style={styles.featureWords}>
        {/* The card's title does not outgrow the page's at large text. */}
        <Txt variant="heading" maxFontSizeMultiplier={1.3}>
          {title}
        </Txt>
        {under ? <Txt variant="body">{under}</Txt> : null}
        {where ? <Txt variant="caption">{where}</Txt> : null}
        {/* How long and what it earns, with the words they belong to: the art beside them sets the height, not an empty band. */}
        {minutes !== undefined ? (
          <View style={styles.featureFacts}>
            <Fact symbol="clock" text={`${minutes} min`} />
            {noor !== undefined ? <Fact symbol="sun.max" text={`${noor} Noor`} /> : null}
          </View>
        ) : null}
      </View>
      {wide ? <FittedArt name={art} size={size} /> : null}
    </>
  );
  return (
    <View style={[styles.feature, { backgroundColor: hue[tone].wash }]}>
      <View style={styles.featureHead}>
        {/* The card's own label begins with the kind: said once. */}
        <Txt variant="label" tone={tone} accessible={false} style={styles.grow}>
          {label}
        </Txt>
        {onMenu ? (
          // The whole 44-point square is the button, inside its row's bounds (Q-067): iOS does not hit-test outside a
          // parent's frame, so a touch area made of negative margins and hitSlop missed taps (VoiceOver's at its centre).
          <Pressable accessibilityRole="button" accessibilityLabel="More" accessibilityHint={menuHint} onPress={menu} style={({ pressed }) => [styles.featureMenu, pressed && { opacity: opacity.pressed }]}>
            <SymbolView accessible={false} name="ellipsis" size={icon.l} weight="semibold" tintColor={hue[tone].text} />
          </Pressable>
        ) : null}
      </View>
      {onOpen ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={spoken}
          accessibilityHint="Opens its details"
          onPress={() => {
            feel.select();
            onOpen();
          }}
          style={({ pressed }) => [styles.featureTop, pressed && { opacity: opacity.pressedFace }]}>
          {top}
        </Pressable>
      ) : (
        <View accessible accessibilityLabel={spoken} style={styles.featureTop}>
          {top}
        </View>
      )}
      {then || note ? (
        <View style={styles.featureMeta} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {then ? (
            <Txt variant="caption" tone="gold">
              {then}
            </Txt>
          ) : null}
          {note ? <Txt variant="caption">{note}</Txt> : null}
        </View>
      ) : null}
      {progress ? (
        <View style={styles.featureProgress} accessible accessibilityLabel={`${progress.done} of ${progress.of} days done`}>
          <ProgressBar value={progress.done / progress.of} tone={tone} track={color.raised} />
          <Txt variant="caption" tone="text">
            {progress.done} of {progress.of} days done
          </Txt>
        </View>
      ) : null}
      {children}
      {marks?.length && onMarks ? <Marks marks={marks} onPress={onMarks} onWash /> : null}
    </View>
  );
}

/**
 * Each kind's art at one optical size and one inset from the card's edge. The drawings fill their square files
 * differently (rescue's is small and sits in from the right, the open mushaf is wide and low), so each is scaled
 * and nudged by a share of the size, measured from the files: the card's trailing column looks the same for every kind.
 */
const ART_FIT: Partial<Record<ArtName, { scale: number; dx: number; dy: number }>> = {
  oldReview: { scale: 1, dx: 0.06, dy: 0 },
  recentReview: { scale: 1, dx: 0.03, dy: 0 },
  newMemorization: { scale: 1.05, dx: -0.025, dy: -0.025 },
  rescue: { scale: 1.15, dx: 0.05, dy: 0 },
  readingHero: { scale: 0.94, dx: 0.02, dy: 0.025 },
};

function FittedArt({ name, size }: { name: ArtName; size: number }) {
  const fit = ART_FIT[name] ?? { scale: 1, dx: 0, dy: 0 };
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', transform: [{ translateX: fit.dx * size }, { translateY: fit.dy * size }] }}>
      <Art name={name} size={Math.round(size * fit.scale)} />
    </View>
  );
}

/** One small fact of the featured card: a symbol and a few words (its minutes, its Noor). */
function Fact({ symbol, text }: { symbol: SFSymbol; text: string }) {
  return (
    <View style={styles.fact}>
      <SymbolView accessible={false} name={symbol} size={icon.xs} weight="semibold" tintColor={color.muted} />
      <Txt variant="caption" tone="text">
        {text}
      </Txt>
    </View>
  );
}

/** "page 523" as a line of its own: "Page 523". */
const sentence = (words: string) => (words ? words[0].toUpperCase() + words.slice(1) : words);

/**
 * The task to begin with, featured: its surah and ayahs, where it is, how long and what it earns, a few words of
 * why and its marks, its art, and Start in its colour, the full width. ⋯ holds Skip for today, Why this? and Mark as …;
 * the words and art open the task's sheet. A long ayah's later days continue, with how many days are done.
 */
function TaskFeature({ task, newPaused, onWhy, onSkipped, onOpen }: { task: Task; newPaused: boolean; onWhy: (task: Task) => void; onSkipped: (task: Task) => void; onOpen: (task: Task) => void }) {
  const info = use(Info);
  const { skipTask, skipMissesDay } = useStoreActions();
  const [asking, setAsking] = useState<Task | null>(null);
  const reduced = useReducedMotion();
  const short = useShortWhy(task);
  const look = lookOf(task);
  const minutes = Math.max(1, Math.round(task.minutes ?? 0));
  const own = mainRanges(task);
  const label = labelOf(own, thePrint());
  // A name and a line under it (lib/labels placeParts): a surah over its ayahs, or the first stretch over what follows it.
  // A review whose round wraps is recited in the order its title says ("Al-Ma'arij, then Al-Qalam 1–33 and
  // Al-Haqqah 38–52"): the card keeps that order and those words, so it says what Recite and the highlighted
  // pages show. (Sorting the stretches into mushaf order glued the end of the round to its new beginning.)
  const said = mainTitle(task);
  const wrap = said.indexOf(', then ');
  const parts = wrap > 0 ? { name: said.slice(0, wrap), under: `then ${said.slice(wrap + 7)}`, whole: false } : placeParts(own);
  const amount = parts.under ? unbroken(parts.under) : null;
  // The amount is said when the line under the name does not already say it ("Ayahs 1–8" is 8 ayahs), then its pages.
  const where = sentence([parts.whole && parts.under ? null : task.subtitle, label.pageRef].filter(Boolean).join(', ')) || null;
  const tag = task.extra && !task.logged ? ', extra' : task.logged ? ', logged' : '';
  const then = thenLine(task);
  const marks = marksOf(task, { newPaused, behind: info?.behind });
  const skip = () => {
    if (skipMissesDay(task.id)) setAsking(task);
    else {
      // The menu already gave its tick. The list's change is drawn with the skip, so the fold is asked for before the write.
      fold(reduced);
      void skipTask(task.id).then((ok) => ok && onSkipped(task));
    }
  };
  return (
    <>
      <FeatureCard
        tone={look.tone}
        label={`${look.label}${tag}`}
        title={unbroken(parts.name)}
        under={amount}
        where={where}
        minutes={minutes}
        noor={task.noor}
        // A reason that only names the surah the card already names ("Begins At-Tur") is not said twice; Why this? has it.
        note={short && !short.includes(parts.name) ? short : null}
        then={then}
        art={look.art}
        marks={marks}
        onMarks={() => onWhy(task)}
        progress={partProgress(task)}
        spoken={spokenText([`${look.label}${tag}`, parts.name, amount, where, counted(minutes, 'minute'), `${task.noor} Noor`, task.then ? `then new, ${task.then.title}, ${counted(Math.max(1, Math.round(task.then.minutes)), 'minute')}` : '', short].filter(Boolean).join(', '))}
        onOpen={() => onOpen(task)}
        menuHint={task.extra ? 'Remove this extra, why it is here, or log it as done' : 'Skip it for today, why it is here, or log it as done'}
        onMenu={async () => {
          feel.select();
          const picked = await actionMenu([
            { key: 'skip', label: skipLabel(task) },
            { key: 'why', label: whyTitle(task) },
            { key: 'log', label: task.kind === 'new' ? (task.relearn ? 'Mark as relearned' : 'Mark as memorized') : 'Mark as reviewed' },
          ]);
          if (picked === 'skip') skip();
          else if (picked === 'why') onWhy(task);
          else if (picked === 'log') router.push({ pathname: '/log-session', params: { task: task.id } });
        }}>
        <Button tall label={startWord(task)} kind="go" tone={look.tone} onPress={() => start(task)} feedback={feel.commit} />
      </FeatureCard>
      <SkipAllSheet
        visible={!!asking}
        onClose={() => setAsking(null)}
        onKeep={() => setAsking(null)}
        onSkip={() => {
          const t = asking;
          setAsking(null);
          if (t) void skipTask(t.id).then((ok) => ok && onSkipped(t));
        }}
      />
    </>
  );
}

/**
 * Today's reading, featured once the hifz is done (or a reader's whole day): what it covers, how much, its
 * minutes and Noor, and Start; ⋯ opens the khatm. With no khatm going, a reader is offered one.
 */
function ReadFeature({ reading }: { reading: ReadingToday | null }) {
  if (!reading) {
    return (
      <FeatureCard tone={READING.tone} label={READING.label} title="Read the Quran" under="Al-Fatihah to An-Nas" art={READING.art} spoken="Reading. Read the Quran, Al-Fatihah to An-Nas">
        <Button tall kind="go" tone={READING.tone} label="Start a khatm" onPress={() => router.push('/khatm')} />
      </FeatureCard>
    );
  }
  const shown = reading.left ?? reading.portion;
  const amount = shown ? `About ${amountWord(linesOf(shown.start, shown.end))}` : null;
  const minutes = Math.max(1, Math.round(reading.minutes));
  const label = shown ? labelOf(shown, thePrint()) : null;
  const title = shown ? readTitle(shown) : 'Today’s portion';
  const noor = shown ? readNoor(shown) : 0;
  return (
    <FeatureCard
      tone={READING.tone}
      label={READING.label}
      title={unbroken(title)}
      where={sentence([amount, label?.pageRef].filter(Boolean).join(', ')) || null}
      minutes={minutes}
      noor={noor}
      art={READING.art}
      spoken={spokenText([READING.label, title, amount, label?.pageRef, counted(minutes, 'minute'), `${noor} Noor`].filter(Boolean).join(', '))}
      menuHint="Your khatm"
      onMenu={async () => {
        feel.select();
        if ((await actionMenu([{ key: 'khatm', label: 'Your khatm' }])) === 'khatm') router.push('/khatm');
      }}>
      <Button tall label="Start reading" kind="go" tone={READING.tone} feedback={feel.commit} onPress={() => router.push('/read')} />
    </FeatureCard>
  );
}

/**
 * The finished day, in place of the featured card: Hudhud on his podium, what the day held (only what
 * happened: lib/shown `dayFacts`), tomorrow in a line when the forecast knows, and one more for today as a
 * quiet offer (lib/extra; nothing when none can be added). The celebration itself is the recitation's; this
 * card is still each time Today is seen.
 */
function FinishedCard({ facts, startKhatm }: { facts: DayFact[]; /** A reader whose khatm ended today: the next one can be started. */ startKhatm?: boolean }) {
  const info = use(Info);
  const { width } = useWindowDimensions();
  const lines = useLines();
  const size = Math.round(Math.min(FINISH_MAX, width * FINISH_SHARE));
  return (
    <View style={[styles.surface, styles.state, { borderColor: lines.hairline }]}>
      <Txt variant="heading" center accessibilityRole="header">
        Daily plan complete
      </Txt>
      <View style={styles.centred}>
        <FinishArt size={size} tone="emerald" />
      </View>
      <Txt variant="body" center>
        {companionLine({ kind: 'done' }).text}
      </Txt>
      {facts.length ? (
        <View style={styles.facts}>
          {facts.map((fact) => (
            <View key={fact.key} style={styles.glanceItem} accessible accessibilityLabel={`${fact.label}: ${fact.value}`}>
              <Txt variant="title">{fact.value}</Txt>
              <Txt variant="caption" center numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                {fact.label}
              </Txt>
            </View>
          ))}
        </View>
      ) : null}
      {/* What comes tomorrow, when the forecast knows. */}
      {info?.tomorrow ? (
        <Txt variant="caption" center>
          {info.tomorrow}
        </Txt>
      ) : null}
      {/* More is an offer, never the day's unfinished business: the quiet button. */}
      <DoMore kind="outline" onAdded={(id) => router.push({ pathname: '/recite', params: { task: id } })} />
      {startKhatm ? <Button kind="outline" label="Start a khatm" onPress={() => router.push('/khatm')} /> : null}
    </View>
  );
}

/** Everything left today was set aside: said plainly, with the way back when there is one thing to bring back. */
function SetAsideCard({ skipped }: { skipped: Task[] }) {
  const lines = useLines();
  const reduced = useReducedMotion();
  const { undoSkip } = useStoreActions();
  const one = skipped.length === 1 ? skipped[0] : null;
  return (
    <View style={[styles.surface, styles.state, { borderColor: lines.hairline }]}>
      <Txt variant="heading" center accessibilityRole="header">
        Nothing left today
      </Txt>
      <Txt variant="body" tone="muted" center>
        {one ? `${lookOf(one).label} is skipped.` : 'Skipped tasks can be brought back below.'}
      </Txt>
      {one ? (
        <Button
          kind="outline"
          label="Bring back"
          onPress={() => {
            fold(reduced);
            void broughtBack(undoSkip(one.id));
          }}
        />
      ) : null}
      <DoMore kind={one ? 'text' : 'outline'} onAdded={(id) => router.push({ pathname: '/recite', params: { task: id } })} />
    </View>
  );
}

/**
 * The week ahead, after today's work (owner's redesign, 2026-12-02): a compact preview of the Week ahead page, the
 * whole card opening it. The average estimated minutes a day (memorizing and review; reading said apart, since the
 * minutes set are without it), the seven days as small bars in the kinds' colours with today marked, the next day
 * with work, and one sand line when days run over the minutes set (lib/week-words `weekLoad`, hifz only). The legend,
 * a day's breakdown and the reasons are on the page. While the week is read a skeleton holds its place; with nothing
 * ahead the section is not drawn. At large text the bars give way to the words.
 */
function WeekAhead({ week, minutes }: { week: { days: ForecastDay[]; reads: ReadingDay[] } | null; /** The minutes set for a day: the dashed line. */ minutes: number }) {
  const { fontScale } = useWindowDimensions();
  const lines = useLines();
  if (week && !showsWeekAhead(week.days)) return null;
  const open = () => {
    feel.select();
    router.push('/week');
  };
  if (!week) {
    return (
      <View style={styles.section}>
        <SectionHeader large title="Week ahead" />
        <Skeleton heading={false} blocks={[WEEK_CARD]} />
      </View>
    );
  }
  const { days, reads } = week;
  const load = weekLoad(days, reads, minutes);
  const average = load.average !== null ? Math.max(1, Math.round(load.average)) : null;
  const reading = load.reading !== null ? Math.max(1, Math.round(load.reading)) : null;
  const next = load.next;
  const nextWords = next ? `${next.index === 1 ? 'Tomorrow' : dayName(next.index, days[next.index].day)}: about ${Math.max(1, Math.round(next.hifz + next.reading))} min` : null;
  const over = weekInsight(days.map((d) => ({ ...d, minutes: hifzMinutesOf(d) })), minutes);
  const spoken = [
    'Week ahead',
    average !== null ? `about ${counted(average, 'minute')} a day for memorizing and review` : null,
    reading !== null ? `reading about ${counted(reading, 'minute')} more` : null,
    nextWords,
    over,
  ]
    .filter(Boolean)
    .join('. ');
  return (
    <View style={styles.section}>
      <SectionHeader large title="Week ahead" />
      <Pressable accessibilityRole="button" accessibilityLabel={spoken} onPress={open} style={({ pressed }) => [styles.surface, styles.weekCard, { borderColor: lines.hairline }, pressed && styles.rowPressed]}>
        <View style={styles.weekCardHead}>
          <View style={styles.grow}>
            {/* A card heading under the section's title, never the same size (Q-059). */}
            <Txt variant="card">{average !== null ? `About ${average} min a day` : 'Reading only'}</Txt>
            {reading !== null ? <Txt variant="caption">{`Reading adds about ${reading} min.`}</Txt> : null}
          </View>
          <SymbolView accessible={false} name="chevron.right" size={icon.xs} weight="semibold" tintColor={color.faint} />
        </View>
        {fontScale > LIST_SCALE ? null : <WeekChart compact days={days} reads={reads} chosen={null} onChoose={() => {}} height={WEEK_CARD_BARS} budget={minutes} />}
        {nextWords || over ? (
          <View style={styles.weekCardFoot}>
            {nextWords ? <Txt variant="caption" tone="text">{nextWords}</Txt> : null}
            {/* Over the minutes set is a caution, not a loss: sand, the warning colour (Q-059). */}
            {over ? <Txt variant="caption" tone="sand">{over}</Txt> : null}
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}

/**
 * This week, beside Today (owner's redesign, 2026-12-02): the week's days as Weekly insights marks them, days recited
 * of the planned days so far, new ayahs memorized, and how sessions were rated (lib/week-report `qualitySummary`:
 * one rated session is said as one, never as 100%). The same report the page reads; the whole card opens it.
 */
function WeekProgress({ week, today, hifz }: { week: { report: WeekReport; before: WeekReport; todayAyahs: number | null } | undefined; today: string; hifz: boolean }) {
  const lines = useLines();
  if (!week) {
    return (
      <View style={styles.section}>
        <SectionHeader large title="This week" />
        <Skeleton heading={false} blocks={[WEEK_CARD]} />
      </View>
    );
  }
  const { report, before } = week;
  const quality = hifz ? qualitySummary(report.ratings, before.ratings) : null;
  // The card's short form of the same summary (a share only with enough sessions; one session said as one).
  const qualityShort = quality && quality.rated ? { value: quality.short, label: quality.label } : null;
  // Planned days recited, day by day (a recitation on a rest day is not a planned day: lib/week-report `plannedRecited`).
  // Against the planned days while they say more than the days recited; once more days were recited than planned
  // (rest days, or days before the set days were tracked), the days recited alone: never "1 of 1" beside three marks.
  const byPlan = report.plannedDays > 0 && report.recitedDays <= report.plannedDays;
  const days = byPlan ? `${report.plannedRecited} of ${report.plannedDays}` : `${report.recitedDays}`;
  const daysLabel = byPlan ? (report.plannedDays === 1 ? 'planned day' : 'planned days') : report.recitedDays === 1 ? 'day recited' : 'days recited';
  const daysSpoken = byPlan ? `${report.plannedRecited} of ${report.plannedDays} ${daysLabel} recited so far` : `${report.recitedDays} ${daysLabel}`;
  const ayahs = hifz ? report.newAyahs : null;
  const marks = report.days.map((d) => `${dayShort(d.day)} ${DAY_WORDS[MARK_OF[d.state]].toLowerCase()}`).join(', ');
  const spoken = ['This week', daysSpoken, ayahs !== null ? `${ayahs} new ${ayahs === 1 ? 'ayah' : 'ayahs'}` : null, quality?.rated ? quality.spoken.replace(/\.$/, '') : null, marks].filter(Boolean).join('. ');
  return (
    <View style={styles.section}>
      <SectionHeader large title="This week" />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={spoken}
        onPress={() => {
          feel.select();
          router.push('/review');
        }}
        style={({ pressed }) => [styles.surface, styles.weekCard, { borderColor: lines.hairline }, pressed && styles.rowPressed]}>
        <View style={styles.weekMarks}>
          {report.days.map((d) => (
            <View key={d.day} style={styles.weekMark}>
              <View style={styles.weekMarkBox}>
                <DayMark state={MARK_OF[d.state]} size={22} />
              </View>
              <Txt variant="small" style={[styles.weekMarkDay, (d.day === today || d.state === 'recited') && { color: color.text }]}>
                {dayShort(d.day).slice(0, 1)}
              </Txt>
              <View style={[styles.todayDot, d.day === today && styles.todayDotOn]} />
            </View>
          ))}
          <SymbolView accessible={false} name="chevron.right" size={icon.xs} weight="semibold" tintColor={color.faint} />
        </View>
        <View style={styles.weekFigures}>
          <WeekFigure value={days} label={daysLabel} />
          {ayahs !== null ? <WeekFigure value={String(ayahs)} label={ayahs === 1 ? 'new ayah' : 'new ayahs'} tone={ayahs ? 'gold' : undefined} /> : null}
          {qualityShort ? <WeekFigure value={qualityShort.value} label={qualityShort.label} /> : null}
        </View>
      </Pressable>
    </View>
  );
}

/** One figure of the week card: the value, its word under it. Read with the card, never alone. */
function WeekFigure({ value, label, tone }: { value: string; label: string; tone?: HueName }) {
  return (
    <View style={styles.weekFigure}>
      <Txt variant="label" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.weekFigureValue, tone && { color: hue[tone].text }]}>
        {value}
      </Txt>
      <Txt variant="small" tone="muted" numberOfLines={2}>
        {label}
      </Txt>
    </View>
  );
}

/** "Memorize now" and "Log a session", after everything planned, for anyone doing hifz: light buttons in the accent, no container. */
function QuietActions({ hifz, openMemorize }: { hifz: boolean; openMemorize?: boolean }) {
  const { extras } = useToday();
  const memorize = showsMemorizeNow(hifz, extras);
  if (!memorize && !showsLogSession(hifz)) return null;
  return (
    <View style={styles.quietActions}>
      {showsLogSession(hifz) ? <Button kind="text" symbol="plus.circle" label="Log a session" accessibilityHint="Records something recited away from the app" onPress={() => router.push('/log-session')} /> : null}
      {memorize ? <MemorizeNow startOpen={openMemorize} symbol="sparkles" /> : null}
    </View>
  );
}

/**
 * A task of today's in a sheet, opened from its card: its art, what it covers, a few words of why,
 * its flags, and Start, with Open in mushaf, Why this?, Mark as memorized or reviewed and Skip for today. Done, it offers History; skipped, Bring back.
 * The skip question and the reasons are steps of this sheet.
 */
function TaskSheet({ task, skipped: skippedNow, newPaused, onClose, onSkipped }: { task: Task | null; skipped: boolean; newPaused: boolean; onClose: () => void; onSkipped: (task: Task) => void }) {
  const info = use(Info);
  const { skipTask, undoSkip, skipMissesDay } = useStoreActions();
  const reduced = useReducedMotion();
  // One sheet whose content steps (never a sheet from a sheet): the task, the question before a skip that leaves the
  // day with nothing recited, or the reasons. It opens on the task each time; the step stays while it slides away.
  const [step, setStep] = useState<'task' | 'skip' | 'why'>('task');
  // Back on the task from the question or the reasons is said too: the button that had focus is gone.
  const [returned, setReturned] = useState(false);
  const [open, setOpen] = useState(!!task);
  if (!!task !== open) {
    setOpen(!!task);
    if (task) {
      setStep('task');
      setReturned(false);
    }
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
  // The sheet's content changes in place: said, since VoiceOver's focus does not move with it.
  const back = () => {
    setStep('task');
    setReturned(true);
  };
  useAnnounce(
    !task || !t
      ? null
      : step === 'why'
        ? joinSpoken([whyTitle(t), why?.summary])
        : step === 'skip'
          ? [SKIP_ALL.title, SKIP_ALL.message].join(' ')
          : returned
            ? `${lookOf(t).label}, ${spokenText(mainTitle(t))}`
            : null,
  );
  if (!t) return <Sheet visible={false} title="" onClose={onClose}>{null}</Sheet>;
  const look = lookOf(t);
  const label = labelOf(mainRanges(t), thePrint());
  const then = thenLine(t);
  const marks = t.done || skipped ? [] : marksOf(t, { newPaused, behind: info?.behind });

  const minutes = Math.max(1, Math.round(t.minutes ?? 0));
  const skip = () => {
    // The button that asks already ticks.
    if (skipMissesDay(t.id)) setStep('skip');
    else {
      onClose();
      fold(reduced);
      void skipTask(t.id).then((ok) => ok && onSkipped(t));
    }
  };
  if (step === 'skip') {
    return (
      <SkipAllSheet
        visible={!!task}
        kicker={{ label: look.label, tone: look.tone }}
        onClose={onClose}
        onKeep={back}
        onSkip={() => {
          onClose();
          void skipTask(t.id).then((ok) => ok && onSkipped(t));
        }}
      />
    );
  }
  if (step === 'why') {
    return (
      <Sheet visible={!!task} title={whyTitle(t)} message={why?.summary} kicker={{ label: look.label, tone: look.tone }} onClose={onClose}>
        <WhyFacts task={t} why={why} onClose={onClose} />
        {/* One way on from the reasons (Q-059): back to the task. The sheet's own close leaves altogether. */}
        <Button kind="outline" label="Back" onPress={back} />
      </Sheet>
    );
  }
  // The assignment is the heading (lib/labels placeParts, as the featured card): a surah over its ayahs, or the
  // first stretch over what follows it; a review whose round wraps keeps the order its title says.
  const said = mainTitle(t);
  const wrap = said.indexOf(', then ');
  const parts = wrap > 0 ? { name: said.slice(0, wrap), under: `then ${said.slice(wrap + 7)}`, whole: false } : placeParts(mainRanges(t));
  const tag = t.extra && !t.logged ? ', extra' : t.logged ? ', logged' : '';
  // How much it is, unless the line under the name already says it ("Ayahs 1–8" is 8 ayahs).
  const count = parts.whole && parts.under ? null : countFact(t.subtitle);
  const notes = [
    // A reason that only names the surah the heading names ("Begins Nuh") is not said twice; Why this? has it.
    ...(short && !short.includes(parts.name) ? [{ text: short, tone: look.tone }] : []),
    ...(then ? [{ text: then, tone: 'gold' as const }] : []),
  ];
  const config: TaskDetailConfig = {
    kind: { label: `${look.label}${tag}`, tone: look.tone, art: look.art },
    // Joined so a range never breaks inside itself ("Al-Hashr 10" stays on one line), as on the featured card.
    title: unbroken(parts.name),
    more: parts.under ? unbroken(parts.under) : null,
    pages: label.pageRef,
    notes: t.done || skipped ? [] : notes,
    marks: marks.length ? <Marks marks={marks} onPress={() => setStep('why')} /> : null,
    status: t.done
      ? { text: `Done${t.rating ? `, rated ${RATING_WORD[t.rating]}` : ''}`, tone: t.rating ? ratingHue[t.rating] : undefined }
      : skipped
        ? { text: t.extra ? 'Removed for today' : 'Skipped for today' }
        : null,
    quiet: t.done || skipped,
    facts: t.done
      ? [...(count ? [count] : []), { value: `+${t.earned ?? 0}`, label: 'Noor earned', spoken: `${t.earned ?? 0} Noor earned` }]
      : [...(count ? [count] : []), { value: String(minutes), label: minutes === 1 ? 'minute' : 'minutes' }, { value: `+${t.noor}`, label: 'Noor', spoken: `${t.noor} Noor` }],
    primary: t.done
      ? {
          label: 'See in History',
          kind: 'outline',
          onPress: () => {
            onClose();
            openTodayInHistory();
          },
        }
      : skipped
        ? {
            label: 'Bring back',
            kind: 'outline',
            onPress: () => {
              onClose();
              fold(reduced);
              void broughtBack(undoSkip(t.id));
            },
          }
        : {
            label: startWord(t),
            kind: 'go',
            onPress: () => {
              onClose();
              start(t);
            },
          },
    actions: [
      ...(t.ranges.length
        ? [
            {
              key: 'mushaf',
              label: 'Open in mushaf',
              symbol: 'book' as const,
              opens: true,
              hint: 'Opens its first page in the mushaf',
              onPress: () => {
                onClose();
                router.push({ pathname: '/mushaf', params: { page: String(qcfPageOf(t.ranges[0].start)), active: String(t.ranges[0].start) } });
              },
            },
          ]
        : []),
      ...(t.done || skipped ? [] : [{ key: 'why', label: whyTitle(t), symbol: 'questionmark.circle' as const, opens: true, onPress: () => setStep('why') }]),
      ...(t.done || skipped
        ? []
        : [
            {
              key: 'log',
              label: t.kind === 'new' ? (t.relearn ? 'Mark as relearned' : 'Mark as memorized') : 'Mark as reviewed',
              symbol: 'checkmark.circle' as const,
              opens: true,
              hint: 'Records it as recited away from the app, with how it went',
              onPress: () => {
                onClose();
                router.push({ pathname: '/log-session', params: { task: t.id } });
              },
            },
            {
              key: 'skip',
              label: skipLabel(t),
              symbol: (t.extra ? 'minus.circle' : 'forward') as 'minus.circle',
              destructive: !!t.extra,
              hint: t.extra ? undefined : 'Leaves it out of today’s plan. You can bring it back.',
              onPress: skip,
            },
          ]),
    ],
  };
  return (
    <Sheet visible={!!task} title={heldTitle(config.title)} kicker={{ label: config.kind.label, tone: config.kind.tone }} onClose={onClose} scroll>
      <TaskDetailBody config={config} />
    </Sheet>
  );
}

/** History on today's date (read when pressed, never during a render). */
function openTodayInHistory() {
  router.push({ pathname: '/history', params: { day: dayKey(Date.now()) } });
}

/** "8 ayahs" or "3 sections" as a fact: the number over its word. */
function countFact(subtitle: string): TaskDetailFact | null {
  const m = /^(\d+)\s+(.+)$/.exec(subtitle.trim());
  if (m) return { value: m[1], label: m[2] };
  // Not a count: left to the heading and the lines under it, never squeezed into a figure's column.
  return null;
}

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
 * A rest day or an empty day, in place of the featured card: Hudhud asleep (or idle in the daytime), what the
 * day is and why, what comes next from the forecast, and the ways on. A rest day offers a session; an empty
 * day offers the one or two ways on that fit why it is empty. Never the finished card: nothing was planned.
 */
function RestCard({ resting }: { resting: boolean }) {
  const info = use(Info);
  const { reading } = useToday();
  const { width } = useWindowDimensions();
  const lines = useLines();
  const size = Math.round(Math.min(SLEEP_MAX, width * SLEEP_SHARE));
  const next = (resting ? (info?.tomorrow ?? info?.next) : info?.next) ?? null;
  return (
    <View style={[styles.surface, styles.state, { borderColor: lines.hairline }]}>
      <View style={styles.centred}>
        <Bird mood={info?.night ?? 'idle'} size={size} tappable />
      </View>
      <View style={styles.stateWords}>
        <Txt variant="heading" center accessibilityRole="header">
          {resting ? 'Rest day' : 'Nothing today'}
        </Txt>
        <Txt variant="body" tone="muted" center>
          {resting ? restWord(info?.streak ?? 0) : (info?.nothing.line ?? 'Nothing is due today')}
        </Txt>
        {/* What comes next and when, from the forecast: never an empty promise. */}
        {next ? (
          <Txt variant="caption" center>
            {next}
          </Txt>
        ) : null}
      </View>
      {resting || !info ? (
        // A rest day is a day off, never a locked one: a session can still be started.
        <DoMore kind="outline" onAdded={(id) => router.push({ pathname: '/recite', params: { task: id } })} />
      ) : (
        info.nothing.actions.map((action, i) => {
          const kind = i === 0 ? 'primary' : 'outline';
          if (action === 'more') return <DoMore key={action} kind={kind} onAdded={(id) => router.push({ pathname: '/recite', params: { task: id } })} />;
          if (action === 'read') return <Button key={action} kind={kind} label={reading ? 'Read today' : 'Start a khatm'} onPress={() => router.push(reading ? '/read' : '/khatm')} />;
          return <Button key={action} kind={kind} label={WAYS[action].label} onPress={WAYS[action].go} />;
        })
      )}
    </View>
  );
}

/** The engine's flags as small pills under the task; each opens the Why sheet, where the reasons are. */
function Marks({ marks, onPress, onWash }: { marks: Mark[]; onPress: () => void; /** On a card that is itself a wash (the featured card): a raised face with a hairline, or the pill would not show. */ onWash?: boolean }) {
  const edges = useLines();
  return (
    <View style={styles.marks}>
      {marks.map((mark) => (
        <Pressable
          key={mark.word}
          accessibilityRole="button"
          accessibilityLabel={`${mark.spoken ?? mark.word}. Why?`}
          hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }}
          onPress={() => {
            feel.select();
            onPress();
          }}
          style={({ pressed }) => [styles.mark, onWash ? [styles.markOnWash, { borderColor: edges.hairline }] : { backgroundColor: hue[mark.tone].wash }, pressed && { opacity: opacity.pressedFace }]}>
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
  content: { paddingHorizontal: margin.screen, paddingBottom: TabInset + space.xl, gap: space.xl },
  // The title, the summary, Hudhud's line and the featured card: one block, closer together than the sections under it.
  top: { gap: space.m },
  lead: { gap: space.m },
  // With the block's 12: the date is 16 from the summary.
  head: { marginBottom: space.xs },
  // The title's row is the bar's: the pinned streak and Settings sit at its trailing side.
  titleRow: { flexDirection: 'row', alignItems: 'center', minHeight: BAR_ROW },
  dateRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.s, marginTop: space.xxs },
  date: { flexGrow: 1 },
  // The small title over the scrolled page: the canvas, with a hairline under it.
  bar: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: space.s, paddingLeft: margin.screen, paddingRight: space.xs },
  gear: { marginBottom: lip },
  barFace: { ...StyleSheet.absoluteFill, backgroundColor: color.canvas, borderBottomWidth: StyleSheet.hairlineWidth },
  barTitle: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  section: { gap: space.m },
  // A neutral grouped surface, as GroupedList's: the summary, the week, the cards that are not a task.
  surface: { backgroundColor: color.raised, borderRadius: radius.soft, borderWidth: stroke.hair, borderCurve: 'continuous', overflow: 'hidden' },
  summary: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 64, paddingHorizontal: space.l, paddingVertical: space.m },
  summaryWords: { flex: 1, gap: space.xxs },
  rowPressed: { backgroundColor: color.surface },
  planLines: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: space.l, paddingTop: space.m, paddingBottom: space.m, gap: space.xxs },
  planLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.s, minHeight: 32 },
  planDot: { width: 8, height: 8, borderRadius: radius.full },
  // His words start where the summary's and the rows' do (the bird's centre under the ring's).
  hudhud: { flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.m },
  hudhudAdvice: { backgroundColor: hue.coral.wash, borderRadius: radius.soft, borderCurve: 'continuous', paddingVertical: space.s },
  hudhudPress: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: control.minTouch },
  hudhudWords: { flex: 1, gap: space.xxs },
  cheerText: { color: color.cheer },
  summarySurface: { backgroundColor: color.surface, borderRadius: radius.soft, borderCurve: 'continuous', overflow: 'hidden' },
  planHead: { marginBottom: space.xs },
  // Grows, never shrinks to a few points: a long value wraps to its own line under it.
  planLabel: { flexGrow: 1 },
  workload: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: space.s, paddingTop: space.s, gap: space.xs },
  workBar: { flexDirection: 'row', height: 6, gap: space.xxs, borderRadius: radius.full, backgroundColor: color.track, overflow: 'hidden' },
  // Neutral: indigo is old review's colour, and this is every planned minute. The part above the minutes is sand.
  workFill: { backgroundColor: color.muted },
  workOver: { backgroundColor: hue.sand.base },
  feature: { borderRadius: radius.round, borderCurve: 'continuous', padding: space.ml, gap: space.m },
  // The row is the menu button's full height, drawn over the card's padding and gap as the 24-point label row was.
  featureHead: { flexDirection: 'row', alignItems: 'center', minHeight: control.minTouch, marginVertical: -(control.minTouch - FEATURE_HEAD) / 2, marginRight: -space.m },
  // The ⋯ at the card's trailing corner: a 44-pt touch area drawn into the card's padding, so the glyph sits on the card's own inset.
  featureMenu: { width: control.minTouch + space.m, height: control.minTouch, alignItems: 'flex-end', justifyContent: 'center', paddingRight: space.m },
  featureMeta: { gap: space.xs },
  featureFacts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.l, rowGap: space.xs, marginTop: space.s },
  fact: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  featureTop: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  featureWords: { flex: 1, gap: space.xxs },
  featureProgress: { gap: space.s },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  state: { alignItems: 'stretch', padding: space.ml, gap: space.l, borderRadius: radius.round },
  // A state card's heading and its lines read as one group, apart from the art over them and the button under.
  stateWords: { gap: space.xs },
  centred: { alignItems: 'center' },
  facts: { flexDirection: 'row', gap: space.s, paddingVertical: space.s },
  quiet: { opacity: 0.6 },
  marks: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  mark: { borderRadius: radius.full, paddingHorizontal: space.m, minHeight: 28, justifyContent: 'center' },
  markOnWash: { backgroundColor: color.raised, borderWidth: stroke.hair },
  markText: { fontFamily: face.bold },
  // The pill beside the date: compact, clear of the streak capsule above it (the touch area kept by hitSlop).
  status: { borderRadius: radius.full, paddingHorizontal: space.s, minHeight: 24, justifyContent: 'center' },
  statusText: { fontFamily: face.semibold },
  grow: { flex: 1 },
  // The longer of two labels side by side gets the room to stay on one line on a narrow phone.
  wider: { flex: 1.5 },
  round: { width: control.field, height: control.field, borderRadius: radius.full, borderWidth: outline, alignItems: 'center', justifyContent: 'center' },
  noticeArt: { alignItems: 'center', gap: space.s },
  question: { padding: space.ml, gap: space.m },
  heartActions: { flexDirection: 'row', gap: space.m },
  glance: { flexDirection: 'row', gap: space.s, padding: space.l },
  glanceItem: { flex: 1, alignItems: 'center', gap: space.xxs },
  // Today's two week cards: one surface each, the whole of it pressable, no borders inside.
  weekCard: { padding: space.l, gap: space.m },
  weekCardHead: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  weekCardFoot: { gap: space.xxs },
  weekMarks: { flexDirection: 'row', alignItems: 'center' },
  weekMark: { flex: 1, alignItems: 'center', gap: space.xxs },
  weekMarkBox: { height: 26, alignItems: 'center', justifyContent: 'center' },
  weekMarkDay: { fontFamily: face.semibold, color: color.muted },
  todayDot: { width: 4, height: 4, borderRadius: radius.full },
  todayDotOn: { backgroundColor: color.text },
  weekFigures: { flexDirection: 'row', gap: space.m },
  weekFigure: { flex: 1, gap: space.xxs },
  weekFigureValue: { fontFamily: face.bold },
  quietActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', columnGap: space.s },
});
