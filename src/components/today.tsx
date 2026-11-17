import { router } from '@/lib/router';
import { SymbolView } from 'expo-symbols';
import { createContext, type ReactNode, use, useMemo, useState } from 'react';
import { Animated, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Rise } from '@/components/motion';
import { MAX_MINUTES, MIN_MINUTES, STEP } from '@/components/plan-summary';
import { TabInset } from '@/constants/theme';
import { mushafOf } from '@/data/mushafs';
import { amountWord, linesOf, READ_LOG, readNoor, readTitle, type ReadingToday } from '@/lib/khatm';
import { labelOf } from '@/lib/labels';
import { restingMood } from '@/lib/bird-director';
import { forecast } from '@/lib/forecast';
import { overview } from '@/lib/overview';
import { type Nothing, type NothingAction, nextLine, nothingToday, restWord, showsTomorrow, showsWeekAhead, showsWeeklyReview, tomorrowLine } from '@/lib/shown';
import { isActiveDay, type Task } from '@/lib/plan';
import { dayKey, shiftDay } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Art, FinishArt } from '@/ui/art';
import { Bird, BirdStage, useBirdEvent } from '@/ui/bird';
import { MotiveNotes } from '@/ui/motive-notes';
import { DoMore } from '@/ui/do-more';
import { FocusSheet } from '@/ui/focus-picker';
import { HeartSheet } from '@/ui/heart-sheet';
import { LighterPill } from '@/ui/lighter-sheet';
import { TodayOnlyLine } from '@/ui/today-only';
import { Button, Card, feel, Lipped, IconButton, Wash } from '@/ui/core';
import { PagerDots, StreakPill } from '@/ui/data';
import { PathNode } from '@/ui/path-node';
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
 * The top row and the card take what they need. Of the room between them, less a plain
 * page's words (PLAIN_WORDS), Hudhud takes BIRD_ROOM (never more than BIRD_SHARE of the
 * width) and is the same size on every page; each page's words take what they need (marks,
 * a second line, larger text), and its art fills what is left, up to ART_SHARE of the width.
 * Nothing here depends on which phone it is: a short phone or large text leaves less room,
 * Hudhud and the art share the loss, and a page with more words takes it from its art.
 */
const PILL_CLEAR = 12;
/** The top row's height. */
const TOP = 60;
/** A plain page's title, line and why, with the dots under the art: what Hudhud and the art do not share. */
const PLAIN_WORDS = 120;
/** Hudhud's share of the room a plain page leaves, and the most of the width he takes. */
const BIRD_ROOM = 0.43;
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
/** The card's height before it is measured (a task's row and its actions at the default text size). */
const CARD_GUESS = 170;

/** For the /dev/today bench: the page to open on, a task to treat as skipped a moment ago (its Undo shows), and whether to open scrolled to what is below the first screen. */
export type TodayPreview = { page?: number; skipped?: string; below?: boolean };

/**
 * What the pages that are not a task say (lib/shown): why a day is empty and what fits it,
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

type Page =
  | { type: 'task'; task: Task }
  | { type: 'skipped'; task: Task }
  /** Today's reading for the khatm going (lib/khatm): beside the hifz tasks, never one of them. */
  | { type: 'read'; reading: ReadingToday }
  /** A reader with no khatm going: start one. */
  | { type: 'startRead' }
  | { type: 'finished'; noor: number }
  | { type: 'rest'; resting: boolean };

/**
 * Today: one task a page, as the reference's home carousel (#65–#67), each page
 * the full width (nothing of the next shows until it is swiped to). Each page: the kind of work, what it
 * covers in its colour, a few words of why, its art; under it a card with
 * Start, Why? and Not today. Hudhud stands on the card's edge.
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
  const { asides, extras, plan, streak, settings, now, log, freezeNotice, markFreezeSeen, freezes, maxFreezes, agenda, snapshot, skippedToday, status, undoSkip, updateSettings, reading, heartSuggestion, answerHeartSuggestion, pause } = useStore();
  const resting = !isActiveDay(settings, now);
  const pending = plan.filter((task) => !task.done);
  const done = plan.filter((task) => task.done);
  const recitedToday = log.some((row) => row.day === dayKey(now));
  // A reader who does no hifz: Today is their reading, with no hifz nags.
  const hifz = settings.hifz !== false;
  const readLeft = !!reading?.left;
  // Read today: the portion, or (with no khatm going, as after finishing one) any reading logged today.
  const readDone = !!reading?.done || (!reading && log.some((row) => row.day === dayKey(now) && row.kind === READ_LOG));
  const [why, setWhy] = useState<Task | null>(null);
  const [lastSkip, setLastSkip] = useState<Task | null>(() => skippedToday.find((t) => t.id === preview?.skipped) ?? null);
  const [minutesOpen, setMinutesOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const [heartOpen, setHeartOpen] = useState(false);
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
        noor: log.filter((row) => row.day === dayKey(now)).reduce((sum, row) => sum + row.noor, 0),
      });
    return list;
  }, [pending, done, skippedToday, resting, reading, hifz, readLeft, readDone, log, now]);
  // Nothing is shown without data behind it (lib/shown). An empty day reads further ahead, to say what comes next.
  const today = dayKey(now);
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
  const [first] = useState(() => Math.max(0, Math.min(pages.length - 1, preview?.page ?? 0)));
  const [swiped, setIndex] = useState(first);
  const [scrollX] = useState(() => new Animated.Value(first * width));
  // The pages change under the carousel (a task recited, a skip undone): the page shown is always one that exists,
  // so the dots, the colour, the card and the podium's Hudhud never belong to a page that is gone.
  const index = Math.min(swiped, pages.length - 1);
  const page = pages[index];
  useBirdEvent(page.type === 'rest' && page.resting ? 'restDay' : null);
  // Back after days away: one warm line, never scolding; it says what today is when the absence changed it.
  const away = status.away;
  const welcome = away ? (away.reviewFirst ? 'Welcome back! Review first' : 'Welcome back!') : null;
  // New work held for repair has no task to carry the mark, so the first review task carries it.
  const newPaused = status.slowed === 'paused' && !plan.some((t) => t.kind === 'new');
  const mood = restingMood({
    now: new Date(now),
    dayDone: pending.length === 0 && !readLeft && (done.length > 0 || readDone),
    restDay: resting,
  });
  const tone: HueName = page.type === 'task' || page.type === 'skipped' ? lookOf(page.task).tone : page.type === 'read' || page.type === 'startRead' ? READING.tone : 'emerald';
  const pageWidth = width;

  // The first screen ends above the tab pill; see the constants for how it is shared.
  const screen = height - insets.top - tabPillTop(insets.bottom) - PILL_CLEAR;
  const [cardHeight, setCardHeight] = useState(CARD_GUESS);
  const bird = Math.round(Math.max(0, Math.min(width * BIRD_SHARE, (screen - TOP - cardHeight - PLAIN_WORDS + PERCH) * BIRD_ROOM)));
  const measureCard = (event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.height);
    if (Math.abs(next - cardHeight) > 1) setCardHeight(next);
  };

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

          <Animated.ScrollView
            horizontal
            scrollEventThrottle={16}
            onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], {
              useNativeDriver: true,
              // The dots, the card and the colour follow the finger: the page changes the moment the swipe passes halfway, not when it comes to rest.
              listener: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
                const next = Math.max(0, Math.min(pages.length - 1, Math.round(event.nativeEvent.contentOffset.x / pageWidth)));
                if (next !== index) {
                  feel.swipe();
                  setIndex(next);
                }
              },
            })}
            snapToInterval={pageWidth}
            decelerationRate="fast"
            disableIntervalMomentum
            showsHorizontalScrollIndicator={false}
            contentOffset={{ x: first * pageWidth, y: 0 }}>
            {pages.map((p, i) => (
              <View key={p.type === 'task' || p.type === 'skipped' ? `${p.type}-${p.task.id}` : p.type} style={{ width: pageWidth }}>
                <Hero
                  page={p}
                  first={i === 0}
                  current={i === index}
                  width={pageWidth}
                  onWhy={setWhy}
                  newPaused={newPaused && p.type === 'task' && p.task === pending[0]}
                  // A page's words fade as it leaves, a little ahead of its art.
                  words={scrollX.interpolate({
                    inputRange: [(i - 0.6) * pageWidth, i * pageWidth, (i + 0.6) * pageWidth],
                    outputRange: [0, 1, 0],
                    extrapolate: 'clamp',
                  })}
                  picture={scrollX.interpolate({
                    inputRange: [(i - 1) * pageWidth, i * pageWidth, (i + 1) * pageWidth],
                    outputRange: [0.5, 1, 0.5],
                    extrapolate: 'clamp',
                  })}
                />
              </View>
            ))}
          </Animated.ScrollView>

          <View style={styles.dots}>
            <PagerDots count={pages.length} index={index} tone={tone} />
          </View>

          <View style={styles.cardWrap}>
            {/* The finished page says it in its title and he stands on its podium (one bird per screen), and on a
                rest page he sleeps in the art: no line here, which would float beside an empty space. */}
            {page.type !== 'rest' && page.type !== 'finished' ? (
              <View style={styles.cheer}>
                <Bird mood={welcome ? 'wave' : mood} size={bird} arrive greet tappable label="Hudhud" />
                {/* One line beside him: a longer one ("Welcome back! Review first") shrinks a little rather than leave a word alone on a second. */}
                <Txt variant="voice" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={[styles.cheerText, { marginBottom: bird * 0.32 }]}>
                  {undoable
                    ? 'Skipped'
                    : welcome
                      ? welcome
                      : skippedToday.length && pending.length === 0
                        ? 'Skipped for today'
                        : page.type === 'startRead'
                          ? // Nothing is planned because nothing is started: not a day of rest.
                            'Ready when you are'
                          : cheer(done.length + (readDone ? 1 : 0), plan.length + (reading?.portion ? 1 : 0))}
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
                    style={{
                      marginBottom: bird * 0.26,
                      marginLeft: 'auto',
                      marginRight: space.s,
                    }}
                  />
                ) : null}
              </View>
            ) : null}
            <View onLayout={measureCard}>
              <TaskCard page={page} onWhy={setWhy} onSkipped={setLastSkip} />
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
          {hifz && showsTomorrow(ahead[1], known > 0 || plan.length > 0) ? <TomorrowCard snapshot={snapshot} settings={settings} now={now} plan={plan} agenda={agenda} /> : null}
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
      <WhySheet task={why} onClose={() => setWhy(null)} />
      <FocusSheet visible={focusOpen} onClose={() => setFocusOpen(false)} />
      <HeartSheet visible={heartOpen} onClose={() => setHeartOpen(false)} />
      <Sheet visible={minutesOpen} title="Minutes a day" message={recitedToday ? 'Applies from tomorrow.' : status.targetMissed ? `About ${status.neededMinutes} meets your date.` : `About ${status.neededMinutes} keeps everything.`} onClose={() => setMinutesOpen(false)}>
        <Card style={styles.minutes}>
          <Txt variant="title" style={styles.grow}>
            {settings.minutes} min
          </Txt>
          <IconButton
            symbol="minus"
            label={`Fewer minutes, now ${settings.minutes}`}
            onPress={() =>
              void updateSettings({
                ...settings,
                minutes: Math.max(MIN_MINUTES, settings.minutes - STEP),
              })
            }
          />
          <IconButton
            symbol="plus"
            label={`More minutes, now ${settings.minutes}`}
            onPress={() =>
              void updateSettings({
                ...settings,
                minutes: Math.min(MAX_MINUTES, settings.minutes + STEP),
              })
            }
          />
        </Card>
        {status.neededMinutes > settings.minutes ? (
          <Button
            label={`Use ${status.neededMinutes} min`}
            onPress={() => {
              void updateSettings({
                ...settings,
                minutes: Math.min(MAX_MINUTES, status.neededMinutes),
              });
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

/** The top of a page: title, what it covers in its colour, a few words of why, and the art. */
type Fade = Animated.AnimatedInterpolation<number>;
/** `current` is the page in view: only it may ask for Hudhud, or a page swiped away keeps him. */
function Hero({ page, first, current, width, onWhy, newPaused, words, picture }: { page: Page; first: boolean; current: boolean; width: number; onWhy: (task: Task) => void; newPaused: boolean; words: Fade; picture: Fade }) {
  const { settings } = useStore();
  const info = use(Info);
  const artMax = Math.min(ART_MAX, width * ART_SHARE);
  const task = page.type === 'task' || page.type === 'skipped' ? page.task : null;
  const short = useShortWhy(task && !task.done && page.type === 'task' ? task : null);
  if (task) {
    const look = lookOf(task);
    const label = labelOf(mainRanges(task), mushafOf(settings.mushaf));
    const title = mainTitle(task);
    const line = page.type === 'skipped' ? `Not today · ${title}` : task.done ? `Recited · ${title}` : task.extra ? `Extra · ${title}` : title;
    const then = thenLine(task);
    // The engine's flags, under the line of why; each opens the Why sheet. The art gives up their room.
    const marks = task.done || page.type === 'skipped' ? [] : marksOf(task, { newPaused });
    return (
      <View style={styles.hero}>
        <Animated.View style={[styles.words, { opacity: words }]}>
          <Txt variant="display" center accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit>
            {look.label}
          </Txt>
          {/* A long stretch ("…, then …") takes a second line rather than shrinking until it cannot be read. */}
          <Txt variant="micro" tone={look.tone} center numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.85} style={styles.level}>
            {line}
          </Txt>
          {then ? (
            <Txt variant="caption" tone="gold" center numberOfLines={1} adjustsFontSizeToFit style={styles.then}>
              {then}
            </Txt>
          ) : null}
          <Txt variant="caption" center numberOfLines={1} adjustsFontSizeToFit style={styles.why}>
            {[short, label.pageRef].filter(Boolean).join(' · ') || ' '}
          </Txt>
          {marks.length ? <Marks marks={marks} onPress={() => onWhy(task)} /> : null}
        </Animated.View>
        <Animated.View style={[styles.picture, { opacity: picture }]}>
          <Stage max={artMax} faded={task.done || page.type === 'skipped'}>
            {(size) =>
              first ? (
                <Rise distance={10}>
                  <Art name={look.art} size={size} />
                </Rise>
              ) : (
                <Art name={look.art} size={size} />
              )
            }
          </Stage>
        </Animated.View>
      </View>
    );
  }
  if (page.type === 'read' || page.type === 'startRead') {
    const r = page.type === 'read' ? page.reading : null;
    const shown = r?.left ?? r?.portion ?? null;
    const label = shown ? labelOf(shown, mushafOf(settings.mushaf)) : null;
    const line = !r ? 'Start a khatm' : r.rest ? 'Rest day' : r.done && r.portion ? `Read · ${readTitle(r.portion)}` : shown ? readTitle(shown) : ' ';
    const why = !r ? 'Al-Fatiha to An-Nas' : r.rest ? 'Read if you like' : [label?.place, label?.pageRef].filter(Boolean).join(' · ');
    return (
      <View style={styles.hero}>
        <Animated.View style={[styles.words, { opacity: words }]}>
          <Txt variant="display" center accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit>
            {READING.label}
          </Txt>
          <Txt variant="micro" tone={READING.tone} center numberOfLines={1} adjustsFontSizeToFit style={styles.level}>
            {line}
          </Txt>
          <Txt variant="caption" center numberOfLines={1} adjustsFontSizeToFit style={styles.why}>
            {why || ' '}
          </Txt>
        </Animated.View>
        <Animated.View style={[styles.picture, { opacity: picture }]}>
          <Stage max={artMax} faded={!!r && (r.done || r.rest)}>
            {(size) => <Art name={READING.art} size={size} />}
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
            Today is done
          </Txt>
          <Txt variant="micro" tone="emerald" center numberOfLines={1} style={styles.level}>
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
        <Txt variant="micro" tone="blue" center numberOfLines={1} style={styles.level}>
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

/** The card under the carousel: what the task covers, its minutes, and the ways on. */
function TaskCard({ page, onWhy, onSkipped }: { page: Page; onWhy: (task: Task) => void; onSkipped: (task: Task) => void }) {
  const { skipTask, undoSkip, skipMissesDay } = useStore();
  const [asking, setAsking] = useState<Task | null>(null);
  if (page.type === 'task' || page.type === 'skipped') {
    const { task } = page;
    const { tone } = lookOf(task);
    const minutes = Math.max(1, Math.round(task.minutes ?? 0));
    const skipped = page.type === 'skipped';
    const skip = () => {
      if (skipMissesDay(task.id)) setAsking(task);
      else {
        feel.select();
        void skipTask(task.id).then((ok) => ok && onSkipped(task));
      }
    };
    return (
      <View style={styles.card}>
        <View style={styles.row}>
          <PathNode state={task.done ? 'solid' : skipped ? 'locked' : 'current'} size={60} />
          <View style={styles.rowText}>
            <Txt variant="label" numberOfLines={1} style={[styles.rowTitle, (task.done || skipped) && { color: color.muted }]}>
              {task.subtitle || task.title}
            </Txt>
            <Txt variant="caption">{task.done ? `${RATING_WORD[task.rating ?? 'solid']} · +${task.earned ?? 0} noor` : `${minutes} min · ${task.noor} noor`}</Txt>
          </View>
        </View>
        {task.done ? (
          <Button
            label="See in History"
            kind="outline"
            onPress={() =>
              router.push({
                pathname: '/history',
                params: { day: dayKey(Date.now()) },
              })
            }
          />
        ) : skipped ? (
          <Button label="Bring back" kind="outline" onPress={() => void undoSkip(task.id)} />
        ) : (
          <>
            <View style={styles.actions}>
              <Button label="Start" kind="go" tone={tone} onPress={() => start(task)} feedback={feel.commit} style={styles.grow} />
              <Lipped accessibilityRole="button" accessibilityLabel={task.extra ? 'Remove this extra' : 'Not today'} accessibilityHint={task.extra ? undefined : 'Skips this for today'} onPress={skip} face={color.raised} edge={color.hairline} depth={3} faceStyle={styles.round}>
                <SymbolView accessible={false} name="forward.end.fill" size={17} tintColor={color.text} />
              </Lipped>
              <Lipped
                accessibilityRole="button"
                accessibilityLabel="Why this?"
                onPress={() => {
                  feel.select();
                  onWhy(task);
                }}
                face={color.raised}
                edge={color.hairline}
                depth={3}
                faceStyle={styles.round}>
                <SymbolView accessible={false} name="questionmark" size={19} weight="bold" tintColor={color.text} />
              </Lipped>
            </View>
          </>
        )}
        <Sheet visible={!!asking} title="Skip everything?" message="Nothing recited today counts as a missed day." onClose={() => setAsking(null)}>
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
  if (page.type === 'read' || page.type === 'startRead') {
    return <ReadCard reading={page.type === 'read' ? page.reading : null} />;
  }
  if (page.type === 'finished') {
    return (
      <View style={styles.card}>
        <Button label="Week ahead" onPress={() => router.push('/week')} />
        {/* Once the day is done, one more for today (lib/extra); nothing when none can be added. */}
        <DoMore onAdded={(id) => router.push({ pathname: '/recite', params: { task: id } })} />
      </View>
    );
  }
  return <RestCard resting={page.resting} />;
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
 * Under a rest day or an empty day: a rest day offers the week ahead when it has anything in it;
 * an empty day offers the one or two ways on that fit why it is empty.
 */
function RestCard({ resting }: { resting: boolean }) {
  const info = use(Info);
  const { reading, extras } = useStore();
  if (resting || !info) {
    return (
      <View style={styles.card}>
        <Txt variant="label" center style={styles.rowTitle}>
          Rest today.
        </Txt>
        {/* A rest day is a day off, never a locked one: a session can still be started. */}
        <DoMore kind="primary" onAdded={(id) => router.push({ pathname: '/recite', params: { task: id } })} />
        {info?.weekAhead ? <Button kind={extras.new || extras.review ? 'outline' : 'primary'} label="Week ahead" onPress={() => router.push('/week')} /> : null}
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
    </View>
  );
}

/**
 * Today's reading under the carousel: how much, its minutes and noor, then
 * Start (or Read more once it is read, or on a rest day). The book opens the
 * khatm: where it stands and its pace.
 */
function ReadCard({ reading }: { reading: ReadingToday | null }) {
  if (!reading) {
    return (
      <View style={styles.card}>
        <Button kind="go" tone={READING.tone} label="Start a khatm" onPress={() => router.push('/khatm')} />
      </View>
    );
  }
  const shown = reading.left ?? reading.portion;
  const lines = shown ? linesOf(shown.start, shown.end) : 0;
  const minutes = Math.max(1, Math.round(reading.minutes));
  const more = !reading.left;
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Art name={READING.art} size={60} style={more ? { opacity: 0.6 } : undefined} />
        <View style={styles.rowText}>
          <Txt variant="label" numberOfLines={1} style={[styles.rowTitle, more && { color: color.muted }]}>
            {reading.rest ? 'No reading today' : `About ${amountWord(lines)}`}
          </Txt>
          <Txt variant="caption">{reading.rest ? 'Rest day' : reading.done ? 'Read today' : `${minutes} min · ${shown ? readNoor(shown) : 0} noor`}</Txt>
        </View>
      </View>
      <View style={styles.actions}>
        {more ? (
          <Button label="Read more" kind="outline" onPress={() => router.push({ pathname: '/read', params: { more: '1' } })} style={styles.grow} />
        ) : (
          <Button
            label="Start"
            kind="go"
            tone={READING.tone}
            feedback={feel.commit}
            onPress={() => router.push('/read')}
            style={styles.grow}
          />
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
          faceStyle={styles.round}>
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
    height: 60,
  },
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
  level: { marginTop: space.m, fontSize: 15, lineHeight: 18 },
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
  markText: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 13 },
  minutes: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  dots: { marginTop: space.xs, marginBottom: space.s },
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
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingHorizontal: space.xs,
  },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 17 },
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
