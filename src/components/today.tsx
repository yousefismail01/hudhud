import { router } from '@/lib/router';
import { SymbolView } from 'expo-symbols';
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
import { dayLine, foldedLine, foldsDone, type Nothing, type NothingAction, nextLine, nothingToday, restWord, showsLogSession, showsMemorizeNow, showsTomorrow, showsWeekAhead, showsWeeklyReview, type SummaryRow, tomorrowLine } from '@/lib/shown';
import { isActiveDay, type Task } from '@/lib/plan';
import { dayKey, shiftDay } from '@/lib/strength';
import { useProgress, useSettings, useStoreActions, useToday } from '@/state/store';
import { Art, FinishArt } from '@/ui/art';
import { Bird, BirdStage, useBirdEvent } from '@/ui/bird';
import { MotiveNotes } from '@/ui/motive-notes';
import { DoMore } from '@/ui/do-more';
import { FocusSheet } from '@/ui/focus-picker';
import { HeartSheet } from '@/ui/heart-sheet';
import { LighterPill } from '@/ui/lighter-sheet';
import { MemorizeNow } from '@/ui/memorize-now';
import { TodayOnlyLine } from '@/ui/today-only';
import { Button, Card, feel, Lipped, IconButton, Wash } from '@/ui/core';
import { StreakPill } from '@/ui/data';
import { Sheet } from '@/ui/sheet';
import { tabPillTop } from '@/ui/tab-bar';
import { lookOf, READING, mainRanges, mainTitle, type Mark, marksOf, thenLine } from '@/ui/task-look';
import { color, hue, type HueName, margin, outline, radius, space } from '@/ui/tokens';
import { TomorrowCard } from '@/ui/tomorrow';
import { Txt } from '@/ui/type';
import { useShortWhy, WhySheet } from '@/ui/why-sheet';

const RATING_WORD = { solid: 'Solid', shaky: 'Shaky', weak: 'Forgot' } as const;
/**
 * How the first screen is shared. It is exactly the height between the status bar and the
 * tab pill (less PILL_CLEAR), so the card and its Start are always wholly above the pill.
 * The top row and the card take what they need (the card is measured). On a day with work,
 * of the room between them Hudhud takes BIRD_ROOM (at least BIRD_MIN while the room has it,
 * never more than BIRD_SHARE of the width), standing on the card's edge, and the next item's
 * art fills what is left, up to ART_SHARE of the width, not drawn below ART_MIN. On the other
 * days (finished, rest, nothing, no khatm) a page's words take what they need first and the art,
 * the podium or Hudhud asleep fills the rest. Nothing here depends on which phone
 * it is: a short phone, a long day or large text leaves less room, and the art gives it up first.
 */
const PILL_CLEAR = 12;
/** The top row's height. */
const TOP = 60;
/** Hudhud's share of the room, the least he keeps while there is room for it, and the most of the width he takes. */
const BIRD_ROOM = 0.43;
const BIRD_MIN = 84;
const BIRD_SHARE = 0.4;
/** How far Hudhud's feet overlap the card's top edge. */
const PERCH = 26;
/** The art's largest size, as a share of the width; and the podium's and the sleeping Hudhud's. */
const ART_SHARE = 0.75;
const ART_MAX = 320;
const FINISH_SHARE = 0.92;
const FINISH_MAX = 400;
const SLEEP_SHARE = 0.6;
/** Art with less room than this is not drawn: a smudge says nothing. */
const ART_MIN = 64;
/** The card's height before it is measured. */
const CARD_GUESS = 300;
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
  const [cardHeight, setCardHeight] = useState(CARD_GUESS);
  const room = Math.max(0, screen - TOP - cardHeight + PERCH);
  const bird = Math.round(Math.min(width * BIRD_SHARE, Math.max(room * BIRD_ROOM, Math.min(room, BIRD_MIN))));
  const measureCard = (event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.height);
    if (Math.abs(next - cardHeight) > 1) setCardHeight(next);
  };
  const perched = mode.type === 'day' || mode.type === 'startRead';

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

            {mode.type === 'day' ? (
              // The next item's art, in what Hudhud leaves.
              <Stage max={Math.min(ART_MAX, width * ART_SHARE)}>
                {(size) => <Rise distance={10}>{next?.type === 'read' ? <Art name={READING.art} size={size} /> : next ? <Art name={lookOf(next.task).art} size={size} style={next.state !== 'pending' ? styles.faded : undefined} /> : null}</Rise>}
              </Stage>
            ) : (
              <Hero mode={mode} width={width} />
            )}

            <View style={styles.cardWrap}>
              {/* The finished page says it in its title and he stands on its podium (one bird per screen), and on a
                  rest page he sleeps in the art: no line here, which would float beside an empty space. */}
              {perched ? (
                <View style={styles.cheer}>
                  <Bird mood={welcome ? 'wave' : mood} size={bird} arrive greet tappable label="Hudhud" />
                  {/* One line beside him: a longer one ("Welcome back! Review first") shrinks a little rather than leave a word alone on a second. */}
                  <Txt variant="voice" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={[styles.cheerText, { marginBottom: bird * 0.32 }]}>
                    {undoable
                      ? 'Skipped'
                      : welcome
                        ? welcome
                        : skippedToday.length && pending.length === 0 && !readLeft
                          ? 'Skipped for today'
                          : mode.type === 'startRead'
                            ? // Nothing is planned because nothing is started: not a day of rest.
                              'Ready when you are'
                            : cheer(items.filter((i) => i.state === 'done').length, items.filter((i) => i.state !== 'skipped').length)}
                  </Txt>
                  {undoable ? (
                    // The undo sits where the skip happened, as the reference's inline actions do.
                    <Button
                      kind="outline"
                      small
                      label="Undo"
                      onPress={() => {
                        const t = lastSkip;
                        setLastSkip(null);
                        if (t) void undoSkip(t.id);
                      }}
                      style={{ marginBottom: bird * 0.26, marginLeft: 'auto', marginRight: space.s }}
                    />
                  ) : null}
                </View>
              ) : null}
              <View onLayout={measureCard}>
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
            {/* Today's notes and suggestions: two at most in all, and one suggestion at a time. The by-heart card (below)
                counts as one of the two and, while it shows, the focus suggestion waits (it is the rarer, one-time question). */}
            <MotiveNotes onMinutes={() => setMinutesOpen(true)} onFocus={() => setFocusOpen(true)} onHeart={() => setHeartOpen(true)} room={hifz && heartSuggestion ? 1 : 2} suggesting={hifz && !!heartSuggestion} />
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
  if (done === total) return 'All done today!';
  return 'Keep it going!';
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
  if (mode.type === 'finished') {
    return (
      <View style={styles.hero}>
        <View style={styles.words}>
          <Txt variant="display" center accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit>
            Today is done
          </Txt>
          <Txt variant="micro" tone="emerald" center numberOfLines={1} style={styles.level}>
            +{mode.noor} noor{info && info.streak > 0 ? ` · ${info.streak}-day streak` : ''}
          </Txt>
          {/* What comes tomorrow, when the forecast knows. */}
          <Txt variant="caption" center numberOfLines={1} adjustsFontSizeToFit style={styles.why}>
            {info?.tomorrow ?? ' '}
          </Txt>
        </View>
        <Stage max={Math.min(FINISH_MAX, width * FINISH_SHARE)}>{(size) => <FinishArt size={size} tone="emerald" bird />}</Stage>
      </View>
    );
  }
  const resting = mode.resting;
  return (
    <View style={styles.hero}>
      <View style={styles.words}>
        <Txt variant="display" center accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit>
          {resting ? 'Rest day' : 'Nothing today'}
        </Txt>
        <Txt variant="micro" tone="blue" center numberOfLines={1} style={styles.level}>
          {resting ? restWord(info?.streak ?? 0) : (info?.nothing.line ?? 'Nothing is due today')}
        </Txt>
        {/* What comes next and when, from the forecast: never an empty promise. */}
        <Txt variant="caption" center numberOfLines={1} adjustsFontSizeToFit style={styles.why}>
          {(resting ? (info?.tomorrow ?? info?.next) : info?.next) ?? ' '}
        </Txt>
      </View>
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
  cardWrap: { paddingHorizontal: margin.screen, marginTop: 'auto' },
  cheer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.xs,
    marginBottom: -PERCH,
    marginLeft: space.xs,
    zIndex: 1,
  },
  cheerText: {
    flexShrink: 1,
    fontFamily: 'HankenGrotesk_700Bold',
    color: color.cheer,
  },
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
