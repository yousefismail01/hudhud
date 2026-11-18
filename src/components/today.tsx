import { router } from '@/lib/router';
import { type SFSymbol, SymbolView } from 'expo-symbols';
import { createContext, type ReactNode, use, useMemo, useState } from 'react';
import { type LayoutChangeEvent, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Rise } from '@/components/motion';
import { MAX_MINUTES, MIN_MINUTES, STEP } from '@/components/plan-summary';
import { TabInset } from '@/constants/theme';
import { mushafOf } from '@/data/mushafs';
import { amountWord, linesOf, READ_LOG, type ReadingToday } from '@/lib/khatm';
import { labelOf } from '@/lib/labels';
import { restingMood } from '@/lib/bird-director';
import { forecast } from '@/lib/forecast';
import { overview } from '@/lib/overview';
import type { LogRow } from '@/lib/db';
import { goalToSay } from '@/lib/goals';
import { orderKeyOf } from '@/lib/order';
import { dayLine, dayRing, dayWord, focusLine, type FocusLine, type FocusTarget, foldedLine, foldsDone, nearestJuz, type Nothing, type NothingAction, nextLine, nothingToday, restWord, showsLogSession, showsMemorizeNow, showsTomorrow, showsWeekAhead, showsWeeklyReview, type SummaryRow, surahToFinish, tomorrowLine, weekDots } from '@/lib/shown';
import { DayRing, RING, RING_MIN, WeekDots } from '@/ui/day-glance';
import { isActiveDay, type Task } from '@/lib/plan';
import { dayKey, shiftDay } from '@/lib/strength';
import { useProgress, useSettings, useStoreActions, useToday } from '@/state/store';
import { Art, type ArtName, FinishArt } from '@/ui/art';
import { Bird, BirdStage, useBirdEvent } from '@/ui/bird';
import { MAX_NOTES, MotiveNotes } from '@/ui/motive-notes';
import { DoMore } from '@/ui/do-more';
import { FocusSheet } from '@/ui/focus-picker';
import { HeartSheet } from '@/ui/heart-sheet';
import { LighterPill } from '@/ui/lighter-sheet';
import { MemorizeNow } from '@/ui/memorize-now';
import { TodayOnlyLine } from '@/ui/today-only';
import { Button, Card, feel, Lipped, IconButton, PressCard, Wash } from '@/ui/core';
import { StreakPill } from '@/ui/data';
import { Sheet } from '@/ui/sheet';
import { tabPillTop } from '@/ui/tab-bar';
import { lookOf, lookOfKind, READING, mainRanges, mainTitle, type Mark, marksOf, thenLine } from '@/ui/task-look';
import { color, hue, type HueName, margin, outline, radius, space } from '@/ui/tokens';
import { TomorrowCard } from '@/ui/tomorrow';
import { Txt } from '@/ui/type';
import { useShortWhy, WhySheet } from '@/ui/why-sheet';

const RATING_WORD = { solid: 'Solid', shaky: 'Shaky', weak: 'Forgot' } as const;
/**
 * How the first screen is shared. It is exactly the height between the status bar and the
 * tab pill (less PILL_CLEAR), so the card and its Start are always wholly above the pill.
 * From the top: the top row, the glance (the day's ring, its minutes and the week's dots), the
 * one line (lib/shown `focusLine`), then the card; all take what they need. On a day with work
 * the room left is spare, shared evenly above and below the glance: Hudhud stands small at the line's
 * end, his feet on the card's edge, BIRD_MIN plus BIRD_ROOM of the lower spare (never more than BIRD_SHARE
 * of the width), drawn out of the flow so he never holds room open. On the other days (finished,
 * rest, nothing) the spare holds the podium or Hudhud asleep or awake, up to its share, not drawn
 * below ART_MIN. Nothing here depends on which phone it is: a short phone, a long day or large
 * text leaves less spare, and the art and Hudhud's extra size give it up first.
 */
const PILL_CLEAR = 12;
/** The top row's height. */
const TOP = 60;
/** Hudhud's share of the spare room, the size he always has, and the most of the width he takes. */
const BIRD_ROOM = 0.6;
const BIRD_MIN = 64;
const BIRD_SHARE = 0.28;
/** How far Hudhud's feet overlap the card's top edge. */
const PERCH = 16;
/** The art's largest size, as a share of the width; and the podium's and the sleeping Hudhud's. */
const ART_SHARE = 0.75;
const ART_MAX = 320;
const FINISH_SHARE = 0.92;
const FINISH_MAX = 400;
const SLEEP_SHARE = 0.6;
/** Art with less room than this is not drawn: a smudge says nothing. */
const ART_MIN = 64;
/** Heights before they are measured: the card, the one line's row, the glance's words. And the glance's and card's gaps. */
const CARD_GUESS = 300;
const LINE_GUESS = 56;
const TEXT_GUESS = 80;
const GLANCE_GAPS = space.xs + space.m;
const COMING_GUESS = 40;
/** The ring's largest size as a share of the width, and the next task's art in the spare room. */
const RING_SHARE = 0.28;
const NEXT_ART_SHARE = 0.46;
/** A task's art in its sheet. */
const SHEET_ART = 132;

/**
 * For the /dev/today bench: a task to treat as skipped a moment ago (its Undo shows), whether to open
 * scrolled to what is below the first screen, and a task (by id) or "Memorize now" to open in its sheet.
 */
export type TodayPreview = { skipped?: string; below?: boolean; open?: string };

/**
 * What the days that are not a list say (lib/shown): why a day is empty and what fits it,
 * what comes next and when, tomorrow in a line. From the forecast, so it is what the plan will do.
 */
type DayInfo = { nothing: Nothing; next: string | null; tomorrow: string | null; streak: number; weekAhead: boolean; night: BirdRest };
type BirdRest = ReturnType<typeof restingMood>;
const Info = createContext<DayInfo | null>(null);
/** Days of forecast read on an empty day (to find what comes next), and on any other (tomorrow only). */
const AHEAD_EMPTY = 8;
const AHEAD = 2;

/** Start leads straight into the recitation, which lists everything the task covers. */
function start(task: Task) {
  router.push({ pathname: '/recite', params: { task: task.id } });
}

/** One row of the day: a task (pending, done or skipped), or today's reading. */
type Item = { type: 'task'; task: Task; state: SummaryRow['state'] } | { type: 'read'; reading: ReadingToday; state: SummaryRow['state'] };

/** What the first screen is: the day's list, or one of the days with no list. */
type Mode = { type: 'day' } | { type: 'finished'; noor: number } | { type: 'rest'; resting: boolean } | { type: 'startRead' };

const minutesOf = (item: Item) => (item.type === 'task' ? (item.task.minutes ?? 0) : item.reading.minutes);
const keyOf = (item: Item) => (item.type === 'task' ? `${item.state}-${item.task.id}` : 'read');

/**
 * Today: a summary of the day first, as the reference's home card (#107) lists a course's
 * lessons under its art: every item of the day in one card, each with what it is, what it covers,
 * its minutes and whether it is done, skipped or waiting; the day's minutes and what is left; and
 * one Start for the next. A row opens its task in a sheet (its art, a few words of why, its marks,
 * Start, Not today, Why?), as a node on the reference's path opens its popover (#64, #69).
 * "Memorize now" and "Log a session" are quiet actions under Start. Hudhud stands on the card's edge.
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
  const { markFreezeSeen, undoSkip, updateSettings, answerHeartSuggestion } = useStoreActions();
  const { asides, extras, plan, freezeNotice, agenda, skippedToday, status, reading, heartSuggestion, pause } = useToday();
  const { streak, now, log, freezes, maxFreezes, snapshot, pausedDays, frozenDays } = useProgress();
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
  const [minutesOpen, setMinutesOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const [heartOpen, setHeartOpen] = useState(false);
  const [opened, setOpened] = useState<string | null>(preview?.open && preview.open !== 'memorize' ? preview.open : null);
  const undoable = !!lastSkip && skippedToday.some((t) => t.id === lastSkip.id);

  // Every item of the day, in the order it is done: pending hifz, reading still to read, skipped, done, reading read.
  const items: Item[] = useMemo(() => {
    const read: Item[] = reading && (reading.portion || reading.done) && !reading.rest ? [{ type: 'read', reading, state: readLeft ? 'pending' : 'done' }] : [];
    return [
      ...pending.map((task) => ({ type: 'task' as const, task, state: 'pending' as const })),
      ...(readLeft ? read : []),
      ...skippedToday.map((task) => ({ type: 'task' as const, task, state: 'skipped' as const })),
      ...done.map((task) => ({ type: 'task' as const, task, state: 'done' as const })),
      ...(readLeft ? [] : read),
    ];
  }, [pending, done, skippedToday, reading, readLeft]);

  const mode: Mode = useMemo(() => {
    const nothing = plan.length + skippedToday.length === 0 && !readLeft && !readDone;
    // A reader with no khatm going: starting one is the day, unless it is a rest day.
    if (nothing && !hifz && !reading && !resting) return { type: 'startRead' };
    if (nothing) return { type: 'rest', resting };
    if (pending.length === 0 && !readLeft && skippedToday.length === 0)
      // Everything earned today, reading included.
      return { type: 'finished', noor: log.filter((row) => row.day === today).reduce((sum, row) => sum + row.noor, 0) };
    return { type: 'day' };
  }, [plan, skippedToday, readLeft, readDone, hifz, reading, resting, pending, log, today]);

  // Nothing is shown without data behind it (lib/shown). An empty day reads further ahead, to say what comes next;
  // any other day reads tomorrow only. Read once here and handed to the Tomorrow card.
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
    }),
    [settings, known, status, asides, extras, reading, ahead, today, streak, now, resting, pause],
  );
  useBirdEvent(mode.type === 'rest' && mode.resting ? 'restDay' : null);
  // Back after days away: one warm line, never scolding; it says what today is when the absence changed it.
  const away = status.away;
  const welcome = away ? (away.reviewFirst ? 'Welcome back! Review first' : 'Welcome back!') : null;
  // New work held for repair has no task to carry the mark, so the first review task carries it.
  const newPaused = status.slowed === 'paused' && !plan.some((t) => t.kind === 'new');
  const mood = restingMood({ now: new Date(now), dayDone: pending.length === 0 && !readLeft && (done.length > 0 || readDone), restDay: resting });
  // The next thing to do: the first pending item (hifz first, then reading), else the first of the day.
  const next = items.find((item) => item.state === 'pending') ?? items[0] ?? null;
  const tone: HueName = mode.type === 'day' && next ? (next.type === 'task' ? lookOf(next.task).tone : READING.tone) : mode.type === 'startRead' ? READING.tone : 'emerald';
  const opening = opened ? (plan.find((t) => t.id === opened) ?? skippedToday.find((t) => t.id === opened) ?? null) : null;

  // The first screen ends above the tab pill; see the constants for how it is shared.
  const screen = height - insets.top - tabPillTop(insets.bottom) - PILL_CLEAR;
  const [spare, setSpare] = useState(0);
  const measureSpare = (event: LayoutChangeEvent) => {
    const next = Math.max(0, Math.round(event.nativeEvent.layout.height));
    if (Math.abs(next - spare) > 1) setSpare(next);
  };
  const bird = Math.round(Math.min(width * BIRD_SHARE, BIRD_MIN + spare * BIRD_ROOM));
  // What gives way on a short phone, a long day or large text, measured (none of it depends on what it decides):
  // first the one line moves below the first screen to the notes, then the ring shrinks, and below RING_MIN it is not drawn.
  const [measured, setMeasured] = useState({ card: CARD_GUESS, line: LINE_GUESS, text: TEXT_GUESS, coming: COMING_GUESS });
  const measure = (key: keyof typeof measured) => (event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.height);
    setMeasured((was) => (Math.abs(was[key] - next) > 1 ? { ...was, [key]: next } : was));
  };
  const perched = mode.type === 'day' || mode.type === 'startRead';

  // The glance (lib/shown): the day's minutes as a ring, filled in the colour of the last kind finished.
  const rows: SummaryRow[] = useMemo(() => items.map((item) => ({ state: item.state, minutes: minutesOf(item) })), [items]);
  const ring = mode.type === 'day' || mode.type === 'finished' ? dayRing(rows) : null;
  const lastKind = useMemo(() => log.filter((row) => row.day === today).reduce<LogRow | null>((last, row) => (!last || row.at >= last.at ? row : last), null)?.kind, [log, today]);
  const ringTone: HueName = lastKind ? lookOfKind(lastKind).tone : tone;
  const dots = useMemo(
    () => weekDots({ today, weekday: new Date(now).getDay(), recited: new Set(log.map((row) => row.day)), frozen: frozenDays, paused: pausedDays, days: settings.days }),
    [today, now, log, frozenDays, pausedDays, settings.days],
  );
  // The one line: the single most useful thing now. It counts as one of Today's notes (MotiveNotes), and a goal it names is not said there again.
  const reviewTask = pending.find((t) => t.kind === 'old' || t.kind === 'recent' || t.kind === 'rescue')?.id ?? null;
  const newTask = pending.find((t) => t.kind === 'new') ?? null;
  const goal = hifz ? goalToSay(status.goals) : null;
  const finishing = useMemo(() => (hifz ? surahToFinish(snapshot, newTask, orderKeyOf(settings)) : null), [hifz, snapshot, newTask, settings]);
  const nearest = useMemo(() => (hifz && mode.type === 'day' ? nearestJuz(snapshot) : null), [hifz, mode.type, snapshot]);
  const line: FocusLine | null =
    mode.type === 'rest' && !mode.resting
      ? // An empty day: what comes next and when, from the forecast.
        info.next
        ? { kind: 'tomorrow', text: info.next, tone: 'blue', target: info.weekAhead ? { to: 'week' } : null }
        : null
      : mode.type === 'startRead'
        ? null
        : focusLine({
            dayDone: mode.type === 'finished',
            rest: mode.type === 'rest',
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
    if (target.to === 'task') setOpened(target.id);
    else if (target.to === 'goal') router.push({ pathname: '/goals', params: { id: target.id } });
    else if (target.to === 'juz') router.push({ pathname: '/juz/[juz]', params: { juz: String(target.juz) } });
    else router.push(target.to === 'week' ? '/week' : '/streak');
  };
  const glanceTitle = mode.type === 'finished' ? 'Today is done' : mode.type === 'rest' ? (mode.resting ? 'Rest day' : 'Nothing today') : 'Today';
  const glanceLine =
    mode.type === 'finished'
      ? `+${mode.noor} noor${streak > 0 ? ` · ${streak}-day streak` : ''}`
      : mode.type === 'rest'
        ? mode.resting
          ? restWord(streak)
          : info.nothing.line
        : ring
          ? `${ring.done} of ${ring.total} min`
          : null;
  // The line's row is at least as tall as Hudhud stands above the card's edge on a day with work.
  const glanceRoom = screen - TOP - measured.card - GLANCE_GAPS;
  const rowNeed = (withLine: boolean) => Math.max(withLine && (line || undoable) ? measured.line : 0, mode.type === 'day' ? BIRD_MIN - PERCH : 0);
  // An Undo stays where the skip happened, whatever the room: the glance gives way to it instead.
  const lineFits = undoable || glanceRoom - rowNeed(true) - measured.text >= 0;
  // Room left once the line has its row: "Coming up" (tomorrow, from the forecast already read) takes its row when it fits,
  // and the ring grows with what is left, up to RING_SHARE of the width.
  const afterLine = glanceRoom - rowNeed(lineFits);
  const coming = mode.type === 'day' && hifz && ahead[1] && showsTomorrow(ahead[1], true) && ahead[1].tasks.length ? ahead[1] : null;
  const comingFits = !!coming && afterLine - Math.max(measured.text, RING) - measured.coming - space.s >= 0;
  const ringSize = Math.floor(Math.min(Math.max(RING, width * RING_SHARE), afterLine - (comingFits ? measured.coming + space.s : 0)));
  // Last, the glance itself: its minutes are in the card's header and the streak in the top row, so nothing is lost.
  const glanceFits = afterLine - measured.text >= 0;
  // The line's slot: the Undo of a skip a moment ago (where the skip happened, as the reference's inline actions do), else the one line.
  const lineSlot = undoable ? (
    <View style={styles.undo} onLayout={measure('line')}>
      <Txt variant="label" style={styles.itemTitle}>
        Skipped
      </Txt>
      <Button
        kind="outline"
        small
        label="Undo"
        onPress={() => {
          const t = lastSkip;
          setLastSkip(null);
          if (t) void undoSkip(t.id);
        }}
      />
    </View>
  ) : line ? (
    <OneLine line={line} art={mode.type === 'day' && spare < ART_MIN + space.s && next && next.state === 'pending' ? (next.type === 'task' ? lookOf(next.task).art : READING.art) : undefined} onPress={line.target ? () => lineGo(line.target!) : undefined} onLayout={measure('line')} />
  ) : null;

  return (
    <Info value={info}>
      <SafeAreaView style={styles.screen} edges={['top']}>
        <Wash from={color.canvas} to={hue[tone].wash} style={{ top: height * 0.42, bottom: 0 }} />
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} contentOffset={preview?.below ? { x: 0, y: screen } : undefined}>
          <View style={{ minHeight: screen }}>
            <View style={styles.top}>
              <IconButton symbol="gearshape" label="Settings" onPress={() => router.push('/settings')} />
              {pause && hifz ? (
                // Lighter days (lib/pause): said on the first screen, in place of the minutes nag (the reciter chose a small day).
                <LighterPill />
              ) : status.overloaded && hifz ? (
                // More to keep than the day's minutes allow: one compact line that opens the minutes.
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Needs about ${status.neededMinutes} minutes a day`}
                  accessibilityHint="Opens your daily minutes"
                  hitSlop={{ top: 8, bottom: 8 }}
                  onPress={() => {
                    feel.select();
                    setMinutesOpen(true);
                  }}
                  style={({ pressed }) => [styles.mark, styles.overloaded, pressed && { opacity: 0.6 }]}>
                  <Txt variant="caption" style={[styles.markText, { color: hue.coral.text }]}>
                    Needs {status.neededMinutes} min a day
                  </Txt>
                </Pressable>
              ) : null}
              <StreakPill days={streak} lit={recitedToday} freezes={freezes} onPress={() => router.push('/streak')} />
            </View>

            {/* On a day with work the spare room is shared above and below the glance, so a tall phone does not leave one gap. */}
            {mode.type === 'day' ? <View style={styles.spareTop} /> : null}
            {mode.type === 'startRead' ? (
              <Hero mode={mode} width={width} />
            ) : !glanceFits ? null : (
              // The glance: the day's ring (on a day with minutes), what the day is, and the week's dots.
              <View style={styles.glance}>
                {ring && ringSize >= RING_MIN ? <DayRing {...ring} size={ringSize} tone={ringTone} onPress={() => router.push('/week')} /> : null}
                <View style={styles.glanceText} onLayout={measure('text')}>
                  <Txt variant="title" accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={styles.headTitle}>
                    {glanceTitle}
                  </Txt>
                  {glanceLine ? (
                    <Txt variant="caption" tone="text" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.glanceLine}>
                      {glanceLine}
                    </Txt>
                  ) : null}
                  <WeekDots dots={dots} onPress={() => router.push('/streak')} />
                </View>
              </View>
            )}
            {glanceFits && comingFits && coming ? <ComingUp day={coming} onLayout={measure('coming')} /> : null}

            {mode.type === 'day' ? (
              // Spare room: the next task's own art (its kind's picture), beside Hudhud, who grows into it too.
              <View style={[styles.spare, { paddingRight: bird }]} onLayout={measureSpare}>
                {next && next.state === 'pending' ? (
                  <Stage max={width * NEXT_ART_SHARE}>{(size) => <Rise distance={10}>{<Art name={next.type === 'task' ? lookOf(next.task).art : READING.art} size={size} />}</Rise>}</Stage>
                ) : null}
              </View>
            ) : mode.type === 'startRead' ? null : (
              <Hero mode={mode} width={width} />
            )}

            <View style={styles.cardWrap}>
              <View style={[styles.lineRow, perched && mode.type === 'day' && { minHeight: BIRD_MIN - PERCH, paddingRight: bird }]}>
                {lineFits ? lineSlot : null}
                {/* Hudhud, small, on the card's edge at the line's end; drawn out of the flow so he never holds room open.
                    On the finished page he stands on the podium and on a rest or empty page in the art (one bird per screen). */}
                {mode.type === 'day' ? (
                  <View pointerEvents="box-none" style={[styles.perch, { width: bird, height: bird }]}>
                    <Bird mood={welcome ? 'wave' : mood} size={bird} arrive greet tappable label="Hudhud" />
                  </View>
                ) : null}
              </View>
              <View onLayout={measure('card')}>
                {mode.type === 'day' ? (
                  <DayCard items={items} next={next} onOpen={(task) => setOpened(task.id)} openMemorize={preview?.open === 'memorize'} />
                ) : mode.type === 'finished' ? (
                  <FinishedCard items={items} onOpen={(task) => setOpened(task.id)} />
                ) : mode.type === 'startRead' ? (
                  <StartKhatmCard />
                ) : (
                  <RestCard resting={mode.resting} />
                )}
              </View>
            </View>
          </View>

          <View style={styles.below}>
            {/* Only new work or only review, today (lib/agenda): one quiet line while both are pending. */}
            {hifz ? <TodayOnlyLine /> : null}
            {/* The one line, when the first screen has no room for it (a short phone, a long day, large text). */}
            {lineFits ? null : lineSlot}
            {/* Today's notes and suggestions: two at most in all, and one suggestion at a time. The by-heart card (below)
                counts as one of the two and, while it shows, the focus suggestion waits (it is the rarer, one-time question). */}
            {/* The one line above the card counts as one of the two, and a goal it names is not said again. */}
            <MotiveNotes
              onMinutes={() => setMinutesOpen(true)}
              onFocus={() => setFocusOpen(true)}
              onHeart={() => setHeartOpen(true)}
              room={MAX_NOTES - (hifz && heartSuggestion ? 1 : 0) - (line ? 1 : 0)}
              suggesting={hifz && !!heartSuggestion}
              saidGoal={line?.kind === 'goal'}
            />
            {hifz && heartSuggestion ? (
              // Offered once, quietly: a short surah settled for months. Either answer puts it away.
              <Card style={styles.review}>
                <Txt variant="title" style={styles.reviewLine}>
                  {heartSuggestion.title} has been solid for {heartSuggestion.months} months. Stop reviewing it?
                </Txt>
                <Txt variant="caption">By heart: one check a year.</Txt>
                <View style={styles.heartActions}>
                  <Button label="By heart" kind="go" tone="gold" small onPress={() => void answerHeartSuggestion(heartSuggestion.surah, true)} style={styles.grow} />
                  <Button label="Keep reviewing" kind="outline" small onPress={() => void answerHeartSuggestion(heartSuggestion.surah, false)} style={styles.wider} />
                </View>
              </Card>
            ) : null}
            {/* Tomorrow only when something is planned for it (or it is a rest day in a plan that has anything in it). */}
            {hifz && ahead[1] && showsTomorrow(ahead[1], known > 0 || plan.length > 0) ? <TomorrowCard tomorrow={ahead[1]} /> : null}
            {/* A week to look back on first: nothing for a reciter who joined today. */}
            {showsWeeklyReview(log, today) ? (
              <Rise>
                <Card style={styles.review}>
                  <Txt variant="title" style={styles.reviewLine}>
                    Weekly review
                  </Txt>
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
          onWhy={(task) => {
            // One sheet at a time: this one goes down, then the reasons come up.
            setOpened(null);
            setTimeout(() => setWhy(task), 280);
          }}
          onSkipped={setLastSkip}
        />
        <WhySheet task={why} onClose={() => setWhy(null)} />
        <FocusSheet visible={focusOpen} onClose={() => setFocusOpen(false)} />
        <HeartSheet visible={heartOpen} onClose={() => setHeartOpen(false)} />
        <Sheet visible={minutesOpen} title="Minutes a day" message={recitedToday ? 'Applies from tomorrow.' : status.targetMissed ? `About ${status.neededMinutes} meets your date.` : `About ${status.neededMinutes} keeps everything.`} onClose={() => setMinutesOpen(false)}>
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
        </Sheet>
      </SafeAreaView>
    </Info>
  );
}

/** "Coming up": tomorrow's tasks as their small art and the day's minutes; opens the week ahead. */
function ComingUp({ day, onLayout }: { day: { tasks: Task[]; minutes: number }; onLayout: (event: LayoutChangeEvent) => void }) {
  const minutes = Math.max(1, Math.round(day.minutes));
  return (
    <View onLayout={onLayout} style={styles.comingWrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Tomorrow: ${day.tasks.map((t) => lookOf(t).label).join(', ')}, about ${minutes} minutes`}
        accessibilityHint="Opens the week ahead"
        onPress={() => {
          feel.select();
          router.push('/week');
        }}
        style={({ pressed }) => [styles.coming, pressed && { opacity: 0.6 }]}>
        <Txt variant="caption" style={styles.itemTitle}>
          Tomorrow
        </Txt>
        <View style={styles.comingArt}>
          {day.tasks.slice(0, 5).map((t) => (
            <Art key={t.id} name={lookOf(t).art} size={COMING_ART} />
          ))}
        </View>
        <Txt variant="caption" style={styles.grow} numberOfLines={1}>
          {`${minutes} min`}
        </Txt>
        <SymbolView accessible={false} name="chevron.right" size={12} weight="semibold" tintColor={color.faint} />
      </Pressable>
    </View>
  );
}
const COMING_ART = 26;

/** The next task's art at the start of the one line: inside the line's own height, so it costs no room. */
const LINE_ART = 30;
/** The one line (lib/shown `focusLine`): a symbol, the words in its colour, and a chevron when it leads somewhere. */
const LINE_SYMBOL: Record<FocusLine['kind'], SFSymbol> = { away: 'hand.wave', late: 'exclamationmark.arrow.triangle.2.circlepath', goal: 'target', finish: 'diamond.fill', progress: 'square.stack.3d.up', tomorrow: 'sunrise' };
function OneLine({ line, art, onPress, onLayout }: { line: FocusLine; art?: ArtName; onPress?: () => void; onLayout: (event: LayoutChangeEvent) => void }) {
  const body = (
    <View style={styles.oneLine}>
      {/* On a day with work, the next task's own art (the kind's picture, small): the big art above the card is gone. */}
      {art ? <Art name={art} size={LINE_ART} /> : <SymbolView accessible={false} name={LINE_SYMBOL[line.kind]} size={16} weight="semibold" tintColor={hue[line.tone].text} />}
      <Txt variant="label" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.grow, styles.itemTitle, { color: hue[line.tone].text }]}>
        {line.text}
      </Txt>
      {onPress ? <SymbolView accessible={false} name="chevron.right" size={13} weight="semibold" tintColor={color.faint} /> : null}
    </View>
  );
  return (
    <View style={styles.grow} onLayout={onLayout}>
      {onPress ? (
        <PressCard label={line.text} onPress={onPress} faceStyle={styles.lineFace}>
          {body}
        </PressCard>
      ) : (
        <View accessible accessibilityRole="text" accessibilityLabel={line.text} style={styles.linePlain}>
          {body}
        </View>
      )}
    </View>
  );
}

/** "Yesterday was covered", in plain words, whichever day it was. */
function coveredTitle(notice: { day: string; count: number }, now: number) {
  if (notice.count > 1) return `${notice.count} days were covered`;
  const yesterday = shiftDay(dayKey(now), -1);
  if (notice.day === yesterday) return 'Yesterday was covered';
  return `${new Date(`${notice.day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long' })} was covered`;
}


/**
 * The room the words, the card and Hudhud leave: its child is told the largest square that fits
 * (never more than `max`), and is not drawn at all below ART_MIN. Measured, so the art follows
 * whatever the rest needed.
 */
function Stage({ max, children }: { max: number; children: (size: number) => ReactNode }) {
  const [room, setRoom] = useState<number | null>(null);
  const size = room === null ? 0 : Math.floor(Math.min(room, max));
  return (
    <View
      style={styles.stage}
      onLayout={(event) => {
        const next = Math.floor(event.nativeEvent.layout.height);
        if (next !== room) setRoom(next);
      }}>
      {/* Out of the flow: art sized from the room must not itself hold the room open, or a page could never give any back. */}
      <View style={styles.staged}>{size >= ART_MIN ? children(size) : null}</View>
    </View>
  );
}

/** The days with no list: finished (the podium), rest or nothing (Hudhud asleep or awake), no khatm yet. */
function Hero({ mode, width }: { mode: Exclude<Mode, { type: 'day' }>; width: number }) {
  const info = use(Info);
  if (mode.type === 'startRead') {
    return (
      <View style={styles.hero}>
        <View style={styles.words}>
          <Txt variant="display" center accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit>
            {READING.label}
          </Txt>
          <Txt variant="micro" tone={READING.tone} center numberOfLines={1} style={styles.level}>
            Start a khatm
          </Txt>
          <Txt variant="caption" center numberOfLines={1} style={styles.why}>
            Al-Fatiha to An-Nas
          </Txt>
        </View>
        <Stage max={Math.min(ART_MAX, width * ART_SHARE)}>{(size) => <Art name={READING.art} size={size} />}</Stage>
      </View>
    );
  }
  // The finished, rest and empty pages: the glance says what the day is and the line what comes next;
  // the room between holds the podium (he stands on it) or Hudhud asleep or awake.
  if (mode.type === 'finished') {
    return (
      <View style={styles.hero}>
        <Stage max={Math.min(FINISH_MAX, width * FINISH_SHARE)}>{(size) => <FinishArt size={size} tone="emerald" bird />}</Stage>
      </View>
    );
  }
  return (
    <View style={styles.hero}>
      <Stage max={width * SLEEP_SHARE}>{(size) => <Bird mood={info?.night ?? 'idle'} size={size} tappable label="Hudhud" />}</Stage>
    </View>
  );
}

/** "Al-Mulk to Al-Haaqqa", with the engine's first flag after it in its colour. */
function RowTitle({ task, dim }: { task: Task; dim: boolean }) {
  const marks = dim ? [] : marksOf(task);
  return (
    <Txt variant="caption" numberOfLines={1}>
      {task.extra && !task.logged ? 'Extra · ' : task.logged ? 'Logged · ' : ''}
      {mainTitle(task)}
      {marks.length ? <Txt variant="caption" style={{ color: hue[marks[0].tone].text }}>{` · ${marks[0].word}`}</Txt> : null}
    </Txt>
  );
}

/** One row of the summary: the kind's platform, what it is and covers, and its minutes or how it went. */
function ItemRow({ item, onPress }: { item: Item; onPress: () => void }) {
  const dim = item.state !== 'pending';
  const look = item.type === 'task' ? lookOf(item.task) : READING;
  const minutes = Math.max(1, Math.round(minutesOf(item)));
  const what = item.type === 'task' ? mainTitle(item.task) : item.reading.rest ? 'Rest day' : `About ${amountWord(item.reading.left ? linesOf(item.reading.left.start, item.reading.left.end) : item.reading.portion ? linesOf(item.reading.portion.start, item.reading.portion.end) : 0)}`;
  const status = item.state === 'skipped' ? 'Not today' : item.state === 'done' ? (item.type === 'task' ? RATING_WORD[item.task.rating ?? 'solid'] : 'Read') : `${minutes} min`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${look.label}, ${what}, ${item.state === 'pending' ? `${minutes} minutes` : status}`}
      accessibilityHint={item.type === 'task' ? 'Opens it' : 'Opens your reading'}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={({ pressed }) => [styles.itemRow, pressed && { opacity: 0.6 }]}>
      {/* The kind's own art, small: the same picture its sheet and the recitation show. */}
      <Art name={look.art} size={44} style={dim ? styles.faded : undefined} />
      <View style={styles.rowText}>
        <Txt variant="label" numberOfLines={1} style={[styles.itemTitle, dim && { color: color.muted }]}>
          {look.label}
        </Txt>
        {item.type === 'task' ? <RowTitle task={item.task} dim={dim} /> : <Txt variant="caption" numberOfLines={1}>{what}</Txt>}
      </View>
      {item.state === 'done' ? (
        <SymbolView accessible={false} name="checkmark.circle.fill" size={24} tintColor={hue[look.tone].mark} />
      ) : (
        <Txt variant="caption" tone={item.state === 'pending' ? 'text' : 'muted'} style={styles.itemStatus}>
          {status}
        </Txt>
      )}
    </Pressable>
  );
}

/** Where a reading row leads: the reading itself while some is left, else the khatm. */
const openReading = (reading: ReadingToday) => router.push(reading.left ? '/read' : '/khatm');

/**
 * The day's summary: one row per item (what is done and skipped folded into one row on a long day),
 * the day's minutes and what is left, Start for the next, then "Memorize now" and "Log a session".
 */
function DayCard({ items, next, onOpen, openMemorize }: { items: Item[]; next: Item | null; onOpen: (task: Task) => void; openMemorize?: boolean }) {
  const { extras } = useToday();
  const { settings } = useSettings();
  const hifz = settings.hifz !== false;
  const [unfolded, setUnfolded] = useState(false);
  const rows: SummaryRow[] = items.map((item) => ({ state: item.state, minutes: minutesOf(item) }));
  const folded = !unfolded && foldsDone(rows);
  const shown = folded ? items.filter((i) => i.state === 'pending') : items;
  const line = dayLine(rows);
  const go = next && next.state === 'pending' ? next : null;
  const tone = go ? (go.type === 'task' ? lookOf(go.task).tone : READING.tone) : 'emerald';
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Txt variant="title" accessibilityRole="header" style={styles.headTitle}>
          Today
        </Txt>
        {line ? (
          <Txt variant="caption" tone="text" style={styles.headLine}>
            {line}
          </Txt>
        ) : null}
      </View>
      <View>
        {shown.map((item) => (
          <ItemRow key={keyOf(item)} item={item} onPress={() => (item.type === 'task' ? onOpen(item.task) : openReading(item.reading))} />
        ))}
        {folded ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${foldedLine(rows)}. Show`}
            onPress={() => {
              feel.select();
              setUnfolded(true);
            }}
            style={({ pressed }) => [styles.folded, pressed && { opacity: 0.6 }]}>
            <SymbolView accessible={false} name="checkmark.circle" size={20} tintColor={color.muted} />
            <Txt variant="caption" style={styles.grow}>
              {foldedLine(rows)}
            </Txt>
            <SymbolView accessible={false} name="chevron.down" size={13} weight="semibold" tintColor={color.faint} />
          </Pressable>
        ) : null}
      </View>
      {go ? (
        <Button
          label={`Start ${go.type === 'task' ? lookOf(go.task).label.toLowerCase() : 'reading'}`}
          kind="go"
          tone={tone}
          feedback={feel.commit}
          onPress={() => (go.type === 'task' ? start(go.task) : router.push('/read'))}
        />
      ) : null}
      <QuietActions hifz={hifz} extras={extras} openMemorize={openMemorize} />
    </View>
  );
}

/** "Memorize now" and "Log a session", side by side under the card's main action, for anyone doing hifz. */
function QuietActions({ hifz, extras, openMemorize }: { hifz: boolean; extras: { new: unknown; pendingNew?: unknown }; openMemorize?: boolean }) {
  const memorize = showsMemorizeNow(hifz, extras);
  if (!memorize && !showsLogSession(hifz)) return null;
  return (
    <View style={styles.quiet}>
      {memorize ? <MemorizeNow startOpen={openMemorize} style={styles.grow} /> : null}
      {showsLogSession(hifz) ? <Button kind="text" label="Log a session" accessibilityHint="Records something recited away from the app" onPress={() => router.push('/log-session')} style={styles.grow} /> : null}
    </View>
  );
}

/** The finished day: what was done (folded on a long day), Do more, the week ahead, and the quiet actions. */
function FinishedCard({ items, onOpen }: { items: Item[]; onOpen: (task: Task) => void }) {
  const { extras } = useToday();
  const { settings } = useSettings();
  const info = use(Info);
  const [unfolded, setUnfolded] = useState(false);
  const hifz = settings.hifz !== false;
  const rows: SummaryRow[] = items.map((item) => ({ state: item.state, minutes: minutesOf(item) }));
  return (
    <View style={styles.card}>
      {unfolded ? (
        <View>
          {items.map((item) => (
            <ItemRow key={keyOf(item)} item={item} onPress={() => (item.type === 'task' ? onOpen(item.task) : openReading(item.reading))} />
          ))}
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${foldedLine(rows)}. Show`}
          onPress={() => {
            feel.select();
            setUnfolded(true);
          }}
          style={({ pressed }) => [styles.folded, pressed && { opacity: 0.6 }]}>
          <SymbolView accessible={false} name="checkmark.circle.fill" size={22} tintColor={hue.emerald.mark} />
          <Txt variant="label" style={[styles.grow, styles.itemTitle]}>
            {foldedLine(rows)}
          </Txt>
          <SymbolView accessible={false} name="chevron.down" size={13} weight="semibold" tintColor={color.faint} />
        </Pressable>
      )}
      {/* Once the day is done, one more for today (lib/extra); nothing when none can be added. */}
      <DoMore kind="primary" onAdded={(id) => router.push({ pathname: '/recite', params: { task: id } })} />
      {info?.weekAhead ? <Button label="Week ahead" kind={extras.new || extras.review ? 'outline' : 'primary'} onPress={() => router.push('/week')} /> : null}
      <QuietActions hifz={hifz} extras={{ new: null }} />
    </View>
  );
}

/**
 * A task of today's in a sheet, as a node on the reference's path opens its popover: its art, what it
 * covers, a few words of why (worked out only for the task opened), its flags, and Start, Not today and Why?.
 * Done, it offers History; skipped, Bring back.
 */
function TaskSheet({ task, skipped, newPaused, onClose, onWhy, onSkipped }: { task: Task | null; skipped: boolean; newPaused: boolean; onClose: () => void; onWhy: (task: Task) => void; onSkipped: (task: Task) => void }) {
  const { skipTask, undoSkip, skipMissesDay } = useStoreActions();
  const { settings } = useSettings();
  const [asking, setAsking] = useState<Task | null>(null);
  // Kept while the sheet slides away, so its words do not vanish under it.
  const [shown, setShown] = useState<Task | null>(task);
  if (task && task !== shown) setShown(task);
  const t = task ?? shown;
  const short = useShortWhy(task && !task.done && !skipped ? task : null);
  if (!t) return <Sheet visible={false} title="" onClose={onClose}>{null}</Sheet>;
  const look = lookOf(t);
  const label = labelOf(mainRanges(t), mushafOf(settings.mushaf));
  const then = thenLine(t);
  const marks = t.done || skipped ? [] : marksOf(t, { newPaused });
  const minutes = Math.max(1, Math.round(t.minutes ?? 0));
  const skip = () => {
    if (skipMissesDay(t.id)) setAsking(t);
    else {
      feel.select();
      onClose();
      void skipTask(t.id).then((ok) => ok && onSkipped(t));
    }
  };
  return (
    <Sheet visible={!!task} title={look.label} message={t.extra && !t.logged ? `Extra · ${mainTitle(t)}` : mainTitle(t)} onClose={onClose}>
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
        {marks.length ? <Marks marks={marks} onPress={() => onWhy(t)} /> : null}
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
          <Lipped accessibilityRole="button" accessibilityLabel={t.extra ? 'Remove this extra' : 'Not today'} accessibilityHint={t.extra ? undefined : 'Skips this for today'} onPress={skip} face={color.raised} edge={color.hairline} depth={3} faceStyle={styles.round}>
            <SymbolView accessible={false} name="forward.end.fill" size={17} tintColor={color.text} />
          </Lipped>
          <Lipped
            accessibilityRole="button"
            accessibilityLabel="Why this?"
            onPress={() => {
              feel.select();
              onWhy(t);
            }}
            face={color.raised}
            edge={color.hairline}
            depth={3}
            faceStyle={styles.round}>
            <SymbolView accessible={false} name="questionmark" size={19} weight="bold" tintColor={color.text} />
          </Lipped>
        </View>
      )}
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
      <Sheet visible={!!asking} title="Skip everything?" message="Nothing recited today counts as a missed day." onClose={() => setAsking(null)}>
        <Button label="Keep it" onPress={() => setAsking(null)} />
        <Button
          label="Skip anyway"
          kind="text"
          onPress={() => {
            const a = asking;
            setAsking(null);
            onClose();
            if (a) void skipTask(a.id).then((ok) => ok && onSkipped(a));
          }}
        />
      </Sheet>
    </Sheet>
  );
}

/** Where each way on from an empty day leads (lib/shown decides which fit). */
const WAYS: Record<Exclude<NothingAction, 'more' | 'read'>, { label: string; go: () => void }> = {
  // The memorized editor: mark what is already known.
  add: { label: 'Add what you know', go: () => router.push('/memorized') },
  plan: { label: 'Change your plan', go: () => router.push('/plan') },
  goal: { label: 'Set a goal', go: () => router.push('/goals') },
  // The You tab lists what is set aside, each with Bring back.
  asides: { label: 'See set aside', go: () => router.navigate('/you') },
};

/**
 * Under a rest day or an empty day: a rest day offers a session and the week ahead when it has
 * anything in it; an empty day offers the one or two ways on that fit why it is empty. Both end
 * with the quiet actions.
 */
function RestCard({ resting }: { resting: boolean }) {
  const info = use(Info);
  const { reading, extras } = useToday();
  const { settings } = useSettings();
  const hifz = settings.hifz !== false;
  if (resting || !info) {
    return (
      <View style={styles.card}>
        <Txt variant="label" center style={styles.itemTitle}>
          Rest today.
        </Txt>
        {/* A rest day is a day off, never a locked one: a session can still be started. */}
        <DoMore kind="primary" onAdded={(id) => router.push({ pathname: '/recite', params: { task: id } })} />
        {info?.weekAhead ? <Button kind={extras.new || extras.review ? 'outline' : 'primary'} label="Week ahead" onPress={() => router.push('/week')} /> : null}
        <QuietActions hifz={hifz} extras={extras} />
      </View>
    );
  }
  return (
    <View style={styles.card}>
      {info.nothing.actions.map((action, i) => {
        const kind = i === 0 ? 'primary' : 'outline';
        if (action === 'more') return <DoMore key={action} kind={kind} onAdded={(id) => router.push({ pathname: '/recite', params: { task: id } })} />;
        if (action === 'read') return <Button key={action} kind={kind} label={reading ? 'Read today' : 'Start a khatm'} onPress={() => router.push(reading ? '/read' : '/khatm')} />;
        return <Button key={action} kind={kind} label={WAYS[action].label} onPress={WAYS[action].go} />;
      })}
      <QuietActions hifz={hifz} extras={extras} />
    </View>
  );
}

/** A reader with no khatm going: start one. (Today's reading itself is a row of the day's card.) */
function StartKhatmCard() {
  return (
    <View style={styles.card}>
      <Button kind="go" tone={READING.tone} label="Start a khatm" onPress={() => router.push('/khatm')} />
    </View>
  );
}

/** The engine's flags as small pills; each opens the Why sheet, where the reasons are. */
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
          style={({ pressed }) => [styles.mark, { backgroundColor: hue[mark.tone].wash }, pressed && { opacity: 0.6 }]}>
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
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: margin.screen,
    paddingTop: space.s,
    height: TOP,
  },
  hero: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: space.xs,
    paddingTop: space.s,
  },
  stage: { flex: 1, alignSelf: 'stretch', marginTop: space.xs },
  staged: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  faded: { opacity: 0.5 },
  words: { alignSelf: 'stretch', alignItems: 'center' },
  level: { marginTop: space.m, fontSize: 15, lineHeight: 18 },
  why: { marginTop: space.xs },
  marks: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: space.s,
    marginTop: space.xs,
  },
  mark: {
    borderRadius: radius.full,
    paddingHorizontal: space.m,
    minHeight: 28,
    justifyContent: 'center',
  },
  markText: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 13 },
  minutes: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  cardWrap: { paddingHorizontal: margin.screen, marginTop: 'auto', gap: space.m },
  glance: { flexDirection: 'row', alignItems: 'center', gap: space.l, paddingHorizontal: margin.screen, paddingTop: space.xs },
  glanceText: { flex: 1, gap: space.xs },
  glanceLine: { fontFamily: 'HankenGrotesk_700Bold' },
  spare: { flex: 1 },
  // A third of the spare above the glance, the rest below it for the next task's art.
  spareTop: { flex: 0.5 },
  comingWrap: { paddingHorizontal: margin.screen, paddingTop: space.s },
  coming: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 36 },
  comingArt: { flexDirection: 'row', gap: 2 },
  // The line's row: the line, and Hudhud at its end with his feet over the card's edge.
  lineRow: { flexDirection: 'row', alignItems: 'flex-end', zIndex: 1 },
  perch: { position: 'absolute', right: 0, bottom: -PERCH - space.m, alignItems: 'center', justifyContent: 'flex-end' },
  oneLine: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  lineFace: { paddingVertical: space.s, paddingHorizontal: space.l, minHeight: LINE_ART + 2 * space.s, justifyContent: 'center' },
  linePlain: { paddingVertical: space.s, paddingHorizontal: space.l, minHeight: LINE_ART + 2 * space.s, justifyContent: 'center' },
  undo: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.s, paddingHorizontal: space.s },
  card: {
    backgroundColor: color.raised,
    borderRadius: 34,
    borderWidth: outline,
    borderColor: color.hairline,
    padding: space.l,
    paddingTop: space.xl,
    gap: space.m,
    shadowColor: color.shadowSoft,
    shadowOpacity: 0.08,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
  },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.s, paddingHorizontal: space.xs },
  headTitle: { fontSize: 22, lineHeight: 28 },
  headLine: { flexShrink: 1, textAlign: 'right', fontFamily: 'HankenGrotesk_700Bold' },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 52, paddingHorizontal: space.xs },
  rowText: { flex: 1, gap: 1 },
  itemTitle: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 16 },
  itemStatus: { fontFamily: 'HankenGrotesk_700Bold' },
  folded: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 44, paddingHorizontal: space.xs },
  quiet: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', marginTop: -space.xs },
  sheetTop: { alignItems: 'center', gap: space.s },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  grow: { flex: 1 },
  // The longer of two labels side by side gets the room to stay on one line on a narrow phone.
  wider: { flex: 1.5 },
  round: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: outline,
    borderColor: color.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noticeArt: { alignItems: 'center', gap: space.s },
  overloaded: { backgroundColor: hue.coral.wash, minHeight: 32 },
  below: {
    gap: space.l,
    paddingHorizontal: margin.screen,
    paddingTop: space.l,
  },
  review: { padding: space.xl, gap: space.l },
  reviewLine: { fontSize: 22, lineHeight: 28 },
  heartActions: { flexDirection: 'row', gap: space.m },
});
