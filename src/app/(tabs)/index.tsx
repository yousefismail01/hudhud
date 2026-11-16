import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { Animated, type NativeScrollEvent, type NativeSyntheticEvent, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Rise } from '@/components/motion';
import { MAX_MINUTES, MIN_MINUTES, STEP } from '@/components/plan-summary';
import { TabInset } from '@/constants/theme';
import { mushafOf } from '@/data/mushafs';
import { amountWord, linesOf, READ_LOG, readNoor, readTitle, type ReadingToday } from '@/lib/khatm';
import { labelOf } from '@/lib/labels';
import { restingMood } from '@/lib/bird-director';
import { isActiveDay, type Task } from '@/lib/plan';
import { dayKey, shiftDay } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Art, FinishArt } from '@/ui/art';
import { Bird, BirdStage, useBirdEvent } from '@/ui/bird';
import { MotiveNotes } from '@/ui/motive-notes';
import { DoMore } from '@/ui/do-more';
import { FocusSheet } from '@/ui/focus-picker';
import { HeartSheet } from '@/ui/heart-sheet';
import { TodayOnlyLine } from '@/ui/today-only';
import { Button, Card, feel, Lipped, IconButton, Wash } from '@/ui/core';
import { PagerDots, StreakPill } from '@/ui/data';
import { PathNode } from '@/ui/path-node';
import { Sheet } from '@/ui/sheet';
import { lookOf, READING, mainRanges, mainTitle, type Mark, marksOf, thenLine } from '@/ui/task-look';
import { color, hue, type HueName, margin, outline, radius, space } from '@/ui/tokens';
import { TomorrowCard } from '@/ui/tomorrow';
import { Txt } from '@/ui/type';
import { useShortWhy, WhySheet } from '@/ui/why-sheet';

const RATING_WORD = { solid: 'Solid', shaky: 'Shaky', weak: 'Forgot' } as const;
/** Each page fills the width: nothing of a neighbouring page shows until the reciter swipes (the owner did not want its art at the edges). */
const PAGE_SHARE = 1;
/** Hudhud's share of the width on Today. */
const BIRD_SHARE = 0.4;
/** Below this height (iPhone SE) the art and Hudhud are smaller, so Start stays above the tab pill. */
const SHORT_SCREEN = 700;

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
 * Today: one task a page, as the reference's home carousel (#65–#67), with the
 * next page peeking at the right edge. Each page: the kind of work, what it
 * covers in its colour, a few words of why, its art; under it a card with
 * Start, Why? and Not today. Hudhud stands on the card's edge.
 */
export default function TodayScreen() {
  return (
    <BirdStage>
      <Today />
    </BirdStage>
  );
}

function Today() {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { plan, streak, settings, now, log, freezeNotice, markFreezeSeen, freezes, maxFreezes, agenda, snapshot, skippedToday, status, undoSkip, updateSettings, reading, heartSuggestion, answerHeartSuggestion } = useStore();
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
  const [lastSkip, setLastSkip] = useState<Task | null>(null);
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
  const [index, setIndex] = useState(0);
  const [scrollX] = useState(() => new Animated.Value(0));
  const page = pages[Math.min(index, pages.length - 1)];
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
  const pageWidth = pages.length > 1 ? Math.round(width * PAGE_SHARE) : width;
  const side = (width - pageWidth) / 2;

  // The carousel fills the first screen; the tab pill floats over its foot.
  const fold = height - insets.top;
  const bird = Math.round(width * (height < SHORT_SCREEN ? 0.3 : BIRD_SHARE));

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <Wash from={color.canvas} to={hue[tone].wash} style={{ top: height * 0.42, bottom: 0 }} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={{ minHeight: fold - (TabInset + 14) }}>
          <View style={styles.top}>
            <IconButton symbol="gearshape" label="Settings" onPress={() => router.push('/settings')} />
            {status.overloaded && hifz ? (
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
            contentContainerStyle={{ paddingHorizontal: side }}>
            {pages.map((p, i) => (
              <View key={p.type === 'task' || p.type === 'skipped' ? `${p.type}-${p.task.id}` : p.type} style={{ width: pageWidth }}>
                <Hero
                  page={p}
                  first={i === 0}
                  current={i === index}
                  width={pageWidth}
                  onWhy={setWhy}
                  newPaused={newPaused && p.type === 'task' && p.task === pending[0]}
                  // Only the art of a neighbouring page shows at the edge; its words would be cut off there.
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
            {/* The finished page says it in its title and he stands on its podium (one bird per screen): no line here,
                which would float beside an empty space. Only an Undo for a skip just made still shows. */}
            {page.type !== 'rest' && (page.type !== 'finished' || undoable) ? (
              <View style={styles.cheer}>
                {page.type === 'finished' ? <View style={{ width: space.s, height: bird * 0.5 }} /> : <Bird mood={welcome ? 'wave' : mood} size={bird} arrive greet tappable label="Hudhud" />}
                <Txt variant="voice" style={[styles.cheerText, { marginBottom: bird * 0.32 }]}>
                  {undoable ? 'Skipped' : welcome ? welcome : skippedToday.length && pending.length === 0 ? 'Skipped for today' : cheer(done.length + (readDone ? 1 : 0), plan.length + (reading?.portion ? 1 : 0))}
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
            <TaskCard page={page} onWhy={setWhy} onSkipped={setLastSkip} />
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
                <Button label="Keep reviewing" kind="outline" small onPress={() => void answerHeartSuggestion(heartSuggestion.surah, false)} style={styles.grow} />
              </View>
            </Card>
          ) : null}
          {hifz ? <TomorrowCard snapshot={snapshot} settings={settings} now={now} plan={plan} agenda={agenda} /> : null}
          <Rise>
            <Card style={styles.review}>
              <Txt variant="title" style={styles.reviewLine}>
                Weekly review
              </Txt>
              <Button label="See insights" kind="outline" onPress={() => router.push('/review')} />
            </Card>
          </Rise>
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

/** The top of a page: title, what it covers in its colour, a few words of why, and the art. */
type Fade = Animated.AnimatedInterpolation<number>;
/** `current` is the page in view: only it may ask for Hudhud, or a page swiped away keeps him. */
function Hero({ page, first, current, width, onWhy, newPaused, words, picture }: { page: Page; first: boolean; current: boolean; width: number; onWhy: (task: Task) => void; newPaused: boolean; words: Fade; picture: Fade }) {
  const { settings } = useStore();
  const { fontScale, height } = useWindowDimensions();
  // On a short phone the art gives up room to Hudhud, so the card stays clear of the tab pill.
  const art = Math.round(Math.min(268, width * 0.92, height * (height < SHORT_SCREEN ? 0.22 : 0.265)));
  const box = Math.min(250, art);
  // Larger text takes room from the art, so the card and its Start stay clear of the tab pill.
  const textRoom = Math.round(Math.max(0, Math.min(fontScale, 1.6) - 1) * 170);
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
    // Each extra line gives up at least its own height, so no page is taller than a plain one and the card never meets the tab pill.
    const cut = (then ? 24 : 0) + (marks.length ? 48 : 0) + textRoom;
    const size = art - cut;
    return (
      <View style={styles.hero}>
        <Animated.View style={[styles.words, { opacity: words }]}>
          <Txt variant="display" center accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit>
            {look.label}
          </Txt>
          <Txt variant="micro" tone={look.tone} center numberOfLines={1} adjustsFontSizeToFit style={styles.level}>
            {line}
          </Txt>
          {then ? (
            <Txt variant="caption" tone="gold" center numberOfLines={1} style={styles.then}>
              {then}
            </Txt>
          ) : null}
          <Txt variant="caption" center numberOfLines={1} style={styles.why}>
            {[short, label.pageRef].filter(Boolean).join(' · ') || ' '}
          </Txt>
          {marks.length ? <Marks marks={marks} onPress={() => onWhy(task)} /> : null}
        </Animated.View>
        <Animated.View style={{ opacity: picture }}>
          <View style={[styles.art, { height: box - cut }, (task.done || page.type === 'skipped') && { opacity: 0.5 }]}>
            {first ? (
              <Rise distance={10}>
                <Art name={look.art} size={size} />
              </Rise>
            ) : (
              <Art name={look.art} size={size} />
            )}
          </View>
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
          <Txt variant="caption" center numberOfLines={1} style={styles.why}>
            {why || ' '}
          </Txt>
        </Animated.View>
        <Animated.View style={{ opacity: picture }}>
          <View style={[styles.art, { height: box - textRoom }, r && (r.done || r.rest) && { opacity: 0.5 }]}>
            <Art name={READING.art} size={art - textRoom} />
          </View>
        </Animated.View>
      </View>
    );
  }
  if (page.type === 'finished') {
    return (
      <View style={styles.hero}>
        <Animated.View style={[styles.words, { opacity: words }]}>
          <Txt variant="display" center accessibilityRole="header">
            Today is done
          </Txt>
          <Txt variant="micro" tone="emerald" center style={styles.level}>
            +{page.noor} noor
          </Txt>
          <Txt variant="caption" center style={styles.why}>
            {' '}
          </Txt>
        </Animated.View>
        <Animated.View style={[styles.art, { opacity: picture }]}>
          <FinishArt size={art} tone="emerald" bird={current} />
        </Animated.View>
      </View>
    );
  }
  return (
    <View style={styles.hero}>
      <Animated.View style={[styles.words, { opacity: words }]}>
        <Txt variant="display" center accessibilityRole="header">
          {page.type === 'rest' && page.resting ? 'Rest day' : 'Nothing today'}
        </Txt>
        <Txt variant="micro" tone="blue" center style={styles.level}>
          {page.type === 'rest' && page.resting ? 'Streak safe' : 'Nothing is due'}
        </Txt>
      </Animated.View>
      <Animated.View style={[styles.art, { opacity: picture }]}>
        <Bird mood="sleep" size={art * 0.85} />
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
  return (
    <View style={styles.card}>
      <Txt variant="label" center style={styles.rowTitle}>
        {page.resting ? 'Rest today.' : 'Nothing to recite.'}
      </Txt>
      <Button label="Week ahead" onPress={() => router.push('/week')} />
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
    alignItems: 'center',
    paddingHorizontal: space.xs,
    paddingTop: space.s,
  },
  words: { alignSelf: 'stretch', alignItems: 'center' },
  level: { marginTop: space.m, fontSize: 15, lineHeight: 18 },
  why: { marginTop: space.xs },
  then: { marginTop: 2 },
  art: { height: 250, justifyContent: 'center', marginTop: space.xs },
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
    marginBottom: -26,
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
