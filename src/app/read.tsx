import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useLocalSearchParams, useNavigation } from 'expo-router';
import { router } from '@/lib/router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useActiveClock } from '@/components/active-clock';
import { useAnnounce } from '@/ui/states';
import { stop as stopAudio } from '@/lib/ayah-player';
import { useTimerGuard } from '@/components/timer-guard';
import { Rise } from '@/components/motion';
import { type AyahRange, ayahRef, quarterOfAyah, quarterRange, TOTAL_AYAHS } from '@/data/quran';
import { thePrint } from '@/data/mushafs';
import { clockText, spokenClock } from '@/lib/clock';
import { isStop, linesOf, nextPace, readMinutes, readTitle, stopsBetween } from '@/lib/khatm';
import { labelOf, pageRefOf, quarterName } from '@/lib/labels';
import { qcfPageOf } from '@/lib/qcf';
import { dayKey } from '@/lib/strength';
import { type ReadResult, useStore } from '@/state/store';
import { Art, Bolt } from '@/ui/art';
import { Bird, BirdStage, useBird, useBirdQuiet } from '@/ui/bird';
import { Button, feel, IconButton, Lipped, Tile } from '@/ui/core';
import { Progress } from '@/ui/data';
import { AskFlow, useNextAsk } from '@/components/asks';
import type { Ask } from '@/lib/asks';
import { KhatmMoment } from '@/ui/khatm-moment';
import { FreezeMoment, LevelUpMoment, StreakMoment } from '@/ui/moments';
import { StopPicker } from '@/ui/stop-picker';
import { READING } from '@/ui/task-look';
import { color, control, hue, icon, margin, radius, readHue, space, stroke, useLines, opacity } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

const KEEP_AWAKE_TAG = 'hifz-read-timer';

const ref = (id: number) => {
  const a = ayahRef(id);
  return `${a.surah.en} ${a.ayah}`;
};

/** "End of Hizb 3, first quarter" or "End of a section": what the stop at `id` is. */
function stopWord(id: number): string {
  if (id === TOTAL_AYAHS) return 'The end of the Quran';
  if (quarterRange(quarterOfAyah(id)).end === id) return `End of ${quarterName(quarterOfAyah(id))}`;
  return isStop(id) ? 'End of a section' : 'Mid-section';
}

/**
 * Reading today's portion of the khatm (or reading more): where to open the
 * mushaf and where to stop, the same timer as a recitation, then where they
 * stopped. Reading is never rated. `more=1` reads on past today's portion.
 */
export default function ReadScreen() {
  return (
    <BirdStage>
      <Read />
    </BirdStage>
  );
}

function Read() {
  const lines = useLines();
  const { more } = useLocalSearchParams<{ more?: string }>();
  const { khatm, reading, readSpeed, logReading, startReading, log, now, freezes, maxFreezes } = useStore();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  // Captured once: a day rolling over while the screen is open does not move what is being read.
  const [plan] = useState(() => {
    const k = khatm.current;
    if (!k) return null;
    const from = k.position;
    // Today's portion, what is left of it; reading more (or on a rest day) offers the rest of the quarter.
    const end = more !== '1' && reading?.left ? reading.left.end : quarterRange(quarterOfAyah(from)).end;
    return { from, end, pace: k.pace, started: k.started, share: linesOf(1, from - 1) / linesOf(1, TOTAL_AYAHS) };
  });
  const [step, setStep] = useState<'read' | 'stop'>('read');
  const [stop, setStop] = useState<number | null>(plan?.end ?? null);
  const [picking, setPicking] = useState<'earlier' | 'further' | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useAnnounce(failed ? 'That did not save. Try again.' : null);
  const [done, setDone] = useState<ReadResult | null>(null);
  const [after, setAfter] = useState<'sheet' | 'khatm' | 'level' | 'streak' | 'freeze' | 'ask' | null>(null);
  useAnnounce(done && after === 'sheet' ? `Read. Plus ${done.earned} noor.` : null);
  // What setup left for later (lib/asks): reminders and a profile, once each, after the session's moments.
  const nextAsk = useNextAsk();
  const [ask, setAsk] = useState<Ask | null>(null);
  const finish = () => {
    // A streak goal is asked after hifz recitations only, as before.
    const first = nextAsk(false);
    if (!first) return router.back();
    setAsk(first);
    setAfter('ask');
  };
  const timer = useActiveClock();
  const timing = timer.state !== 'idle';
  // Close (or any exit) with time on the timer asks first; once the reading is logged nothing asks.
  const release = useTimerGuard(timer.clock, !done, 'Nothing is logged until you say where you stopped.');
  // Swiping back leaves like Close does (the guard asks once the timer holds time); after logging, the moments lead out.
  const navigation = useNavigation();
  useEffect(() => navigation.setOptions({ gestureEnabled: !done }), [navigation, done]);
  // A recitation left playing in the reader stops as the timed reading opens: there is no player here to stop it.
  useEffect(() => stopAudio(), []);
  const lock = useRef(false);
  const bird = useBird();
  useBirdQuiet(step === 'read' && !done);
  const keepAwake = timer.state === 'running';
  useEffect(() => {
    if (!keepAwake) return;
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
  }, [keepAwake]);
  const [openedAt] = useState(() => Date.now());

  if (!plan) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.centre}>
          <Bird mood="thinking" size={140} />
          <Txt variant="title" center>
            No khatm going
          </Txt>
          <Button label="Back" onPress={() => router.back()} style={styles.wide} />
        </View>
      </SafeAreaView>
    );
  }

  const tone = hue[readHue];
  const portion: AyahRange = { start: plan.from, end: plan.end };
  const label = labelOf(portion, thePrint());
  const minutes = Math.max(1, Math.round(readMinutes(portion, readSpeed)));
  const openAt = pageRefOf([{ start: plan.from, end: plan.from }], thePrint());
  const recitedToday = log.some((row) => row.day === dayKey(now));

  const save = async () => {
    if (stop === null || lock.current) return;
    lock.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const seconds = timer.clock.started ? timer.read() / 1000 : null;
      const result = await logReading(stop, timer.clock.started || openedAt, seconds);
      if (result) {
        feel.task();
        bird.react('solid');
        setDone(result);
        setAfter('sheet');
      } else {
        release();
        router.back();
      }
    } catch {
      feel.error();
      setFailed(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  if (done && after && after !== 'sheet') {
    if (after === 'ask') return ask ? <AskFlow first={ask} onDone={() => router.back()} /> : null;
    const toStreak = () => (done.streakGrew ? setAfter('streak') : finish());
    const toLevel = () => (done.levelAfter.level > done.levelBefore.level ? setAfter('level') : toStreak());
    if (after === 'khatm') {
      return (
        <KhatmMoment
          count={done.completed}
          earned={done.earned}
          onNext={() => {
            void startReading(nextPace(plan.pace, plan.started, dayKey(Date.now())));
            toLevel();
          }}
          onDone={toLevel}
        />
      );
    }
    if (after === 'level') return <LevelUpMoment level={done.levelAfter.level} needed={done.levelAfter.needed - done.levelAfter.into} onDone={toStreak} />;
    if (after === 'streak') return <StreakMoment streak={done.streak} onDone={() => (done.freezeEarned ? setAfter('freeze') : finish())} />;
    return <FreezeMoment held={freezes} max={maxFreezes} onDone={finish} />;
  }

  const shown = stop ?? plan.end;
  // The app's mushaf at where this reading begins, whenever it is wanted.
  const openMushaf = () => {
    feel.select();
    router.push({ pathname: '/mushaf', params: { page: String(qcfPageOf(plan.from)) } });
  };
  const choice: 'end' | 'earlier' | 'further' = shown === plan.end ? 'end' : shown < plan.end ? 'earlier' : 'further';

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.nav}>
        <IconButton
          symbol={step === 'stop' && !done ? 'chevron.left' : 'xmark'}
          label={step === 'stop' && !done ? 'Back to reading' : 'Close'}
          onPress={() => (step === 'stop' && !done ? setStep('read') : router.back())}
        />
        <View style={styles.flex}>
          <Progress value={plan.share} tone={readHue} />
        </View>
        <IconButton symbol="book" label="Open the mushaf" onPress={openMushaf} />
        <View style={styles.bolt} accessible accessibilityLabel={recitedToday ? 'Streak kept today' : 'Streak not yet kept today'}>
          <Bolt size={24} lit={recitedToday || !!done} />
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {step === 'read' ? (
          <>
            <Rise style={styles.hero}>
              <Art name={READING.art} size={170} />
            </Rise>
            <Rise delay={100} style={styles.headBlock}>
              <Txt variant="micro" tone={readHue}>
                {more === '1' ? 'Reading more' : 'Reading'}
              </Txt>
              <Txt variant="display" accessibilityRole="header">
                {readTitle(portion)}
              </Txt>
              <Txt variant="caption">{[label.place, label.pageRef].filter(Boolean).join(' · ')}</Txt>
              <Txt variant="caption">About {minutes} min</Txt>
            </Rise>
            {/* Where to read from, opening the app's own mushaf there (owner: the mushaf a tap away at any point). */}
            <Rise delay={150}>
              <Pressable
                accessibilityRole="button"
                accessibilityHint="Opens the mushaf there"
                onPress={openMushaf}
                style={({ pressed }) => [styles.mushaf, pressed && styles.pressedMushaf]}>
                <SymbolView accessible={false} name="book" size={icon.m} weight="semibold" tintColor={tone.text} />
                <Txt variant="label" style={styles.mushafText}>
                  Open the mushaf at {ref(plan.from)}
                  {openAt ? `, ${openAt}` : ''}
                </Txt>
                <SymbolView accessible={false} name="chevron.right" size={13} weight="semibold" tintColor={tone.text} />
              </Pressable>
            </Rise>
            <Rise delay={180} style={[styles.card, { borderColor: lines.hairline }]}>
              <View style={styles.cardRow}>
                <Txt variant="micro" tone="muted" style={styles.cardKey}>
                  From
                </Txt>
                <View style={styles.flex}>
                  <Txt variant="label" style={styles.bold}>
                    {ref(plan.from)}
                  </Txt>
                  <Txt variant="caption">{label.place}</Txt>
                </View>
              </View>
              <View style={styles.line} />
              <View style={styles.cardRow}>
                <Txt variant="micro" tone="muted" style={styles.cardKey}>
                  Stop
                </Txt>
                <View style={styles.flex}>
                  <Txt variant="label" style={styles.bold}>
                    {ref(plan.end)}
                  </Txt>
                  <Txt variant="caption">{stopWord(plan.end)}</Txt>
                </View>
              </View>
            </Rise>
          </>
        ) : (
          <View style={styles.question}>
            <Rise style={styles.askRow}>
              {done ? <View style={{ height: Math.round(width * 0.32) }} /> : <Bird mood="listening" size={Math.round(width * 0.32)} arrive />}
              <Txt variant="title" center accessibilityRole="header">
                Where did you stop?
              </Txt>
            </Rise>
            <View style={styles.tiles}>
              <Tile label={`At ${ref(plan.end)}`} hint={more === '1' ? stopWord(plan.end) : 'The end of today’s reading'} selected={choice === 'end'} tone={readHue} onPress={() => !done && setStop(plan.end)} style={styles.tile}>
                <TileBody title={`At ${ref(plan.end)}`} detail={more === '1' ? stopWord(plan.end) : 'Today’s reading'} on={choice === 'end'} />
              </Tile>
              {plan.end > plan.from ? (
                <Tile label="I stopped earlier" hint="Choose where" selected={choice === 'earlier'} tone={readHue} onPress={() => !done && setPicking('earlier')} style={styles.tile}>
                  <TileBody title="I stopped earlier" detail={choice === 'earlier' ? ref(shown) : 'Choose where'} on={choice === 'earlier'} />
                </Tile>
              ) : null}
              {plan.end < TOTAL_AYAHS ? (
                <Tile label="I read further" hint="Choose where" selected={choice === 'further'} tone={readHue} onPress={() => !done && setPicking('further')} style={styles.tile}>
                  <TileBody title="I read further" detail={choice === 'further' ? ref(shown) : 'Choose where'} on={choice === 'further'} />
                </Tile>
              ) : null}
            </View>
          </View>
        )}
      </ScrollView>

      {done && after === 'sheet' ? (
        <Rise distance={60} style={[styles.sheet, { backgroundColor: tone.wash, paddingBottom: insets.bottom + space.s }]}>
          <View style={styles.sheetHead} accessible accessibilityRole="alert" accessibilityLabel={`Read. Plus ${done.earned} noor.`}>
            <Bird mood="celebrate" size={Math.round(width * 0.3)} priority={1} arrive from="above" style={[styles.sheetBird, { marginTop: -width * 0.16 }]} />
            <View style={styles.flex}>
              <View style={styles.sheetTitleRow}>
                <Txt variant="title" style={{ color: tone.text }}>
                  {done.finished ? 'Khatm complete.' : 'Read.'}
                </Txt>
                <Txt variant="label" style={[styles.bold, { color: hue.gold.text }]}>
                  +{done.earned} noor
                </Txt>
              </View>
              <Txt variant="caption" tone="text">
                {done.finished ? 'To An-Nas 6.' : `Next time from ${ref(done.range.end + 1)}.`}
              </Txt>
            </View>
          </View>
          <Button
            kind="go"
            tone={readHue}
            label="Continue"
            onPress={() => (done.finished ? setAfter('khatm') : done.levelAfter.level > done.levelBefore.level ? setAfter('level') : done.streakGrew ? setAfter('streak') : finish())}
          />
        </Rise>
      ) : (
        <View style={[styles.footer, { paddingBottom: insets.bottom + space.xs }]}>
          {failed ? (
            <Txt variant="caption" tone="coral" center accessibilityRole="alert">
              That did not save. Try again.
            </Txt>
          ) : null}
          {step === 'read' && timing ? (
            <View style={styles.actions}>
              <Lipped
                accessibilityRole="button"
                accessibilityLabel={timer.state === 'paused' ? 'Resume timer' : 'Pause timer'}
                onPress={() => {
                  if (timer.state === 'paused') {
                    feel.start();
                    timer.start();
                  } else {
                    feel.pause();
                    timer.pause();
                  }
                }}
                face={color.raised}
                edge={color.hairline}
                depth={3}
                faceStyle={[styles.control, { borderColor: lines.hairline }]}>
                <SymbolView accessible={false} name={timer.state === 'paused' ? 'play.fill' : 'pause.fill'} size={icon.m} weight="semibold" tintColor={color.text} />
              </Lipped>
              <View style={styles.clockBox} accessible accessibilityLabel={`${spokenClock(timer.elapsed)}${timer.state === 'paused' ? ', paused' : ''}`}>
                <Txt variant="numeral" style={styles.clock}>
                  {clockText(timer.elapsed)}
                </Txt>
                <Txt variant="micro" tone={timer.state === 'paused' ? readHue : 'muted'}>
                  {timer.state === 'paused' ? 'Paused' : `of ${minutes} min`}
                </Txt>
              </View>
              <Button
                label="Done"
                onPress={() => {
                  timer.pause();
                  setStep('stop');
                }}
                feedback={feel.done}
                style={styles.flex}
              />
            </View>
          ) : step === 'read' ? (
            <>
              <View style={styles.actions}>
                <Bird mood="reading" size={Math.round(width * 0.24)} style={styles.footBird} />
                <Button label="Begin" symbol="play.fill" accessibilityHint="Starts the timer" onPress={timer.start} feedback={feel.start} style={styles.flex} />
              </View>
              <Button kind="text" small label="Skip timer" accessibilityHint="Say where you stopped without timing" onPress={() => setStep('stop')} style={styles.skipTimer} />
            </>
          ) : (
            <Button label="Save" busy={busy} disabled={!!done} onPress={save} feedback={feel.hush} />
          )}
        </View>
      )}
      <StopPicker
        visible={picking !== null}
        title={picking === 'earlier' ? 'Where did you stop?' : 'How far did you read?'}
        min={picking === 'further' ? Math.min(TOTAL_AYAHS, plan.end + 1) : plan.from}
        max={picking === 'earlier' ? Math.max(plan.from, plan.end - 1) : TOTAL_AYAHS}
        initial={
          picking === 'earlier'
            ? shown < plan.end
              ? shown
              : (stopsBetween(plan.from, plan.end - 1).at(-1)?.ayah ?? Math.max(plan.from, plan.end - 1))
            : shown > plan.end
              ? shown
              : (stopsBetween(plan.end + 1, TOTAL_AYAHS)[0]?.ayah ?? Math.min(TOTAL_AYAHS, plan.end + 1))
        }
        onPick={(ayah) => setStop(ayah)}
        onClose={() => setPicking(null)}
      />
    </SafeAreaView>
  );
}

function TileBody({ title, detail, on }: { title: string; detail: string; on: boolean }) {
  return (
    <View style={styles.tileBody}>
      <View style={styles.flex}>
        <Txt variant="voice" style={styles.tileTitle}>
          {title}
        </Txt>
        <Txt variant="caption">{detail}</Txt>
      </View>
      {on ? <SymbolView accessible={false} name="checkmark.circle.fill" size={26} tintColor={hue[readHue].mark} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  nav: { height: 52, paddingHorizontal: margin.screen - 6, flexDirection: 'row', alignItems: 'center', gap: space.s },
  bolt: { width: 36, alignItems: 'center' },
  flex: { flex: 1 },
  bold: { fontFamily: face.bold },
  wide: { alignSelf: 'stretch' },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl, gap: space.l },
  body: { paddingHorizontal: margin.screen, paddingBottom: space.xl, gap: space.l },
  hero: { alignItems: 'flex-start', marginTop: space.s },
  headBlock: { gap: space.s },
  mushaf: { flexDirection: 'row', alignItems: 'center', gap: space.s, padding: space.m, borderRadius: radius.tile, backgroundColor: color.well },
  mushafText: { flex: 1, fontFamily: face.bold },
  pressedMushaf: { opacity: opacity.pressedFace },
  card: { borderRadius: radius.tile, borderWidth: stroke.strong, padding: space.l, gap: space.m },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  cardKey: { width: 48 },
  line: { height: 1, backgroundColor: color.hairline },
  question: { flex: 1, gap: space.xl, paddingTop: space.s },
  askRow: { alignItems: 'center', gap: space.s, paddingHorizontal: space.l },
  tiles: { gap: space.m },
  tile: { minHeight: 80 },
  tileBody: { flexDirection: 'row', alignItems: 'center', gap: space.l, alignSelf: 'stretch' },
  tileTitle: { fontFamily: face.bold },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  footBird: { marginVertical: -10 },
  skipTimer: { alignSelf: 'center' },
  control: { width: control.primary, height: control.primary, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', borderWidth: stroke.strong },
  clockBox: { minWidth: 92, alignItems: 'center' },
  clock: { fontSize: 34, lineHeight: 38, letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
  footer: { paddingHorizontal: margin.screen, paddingBottom: space.m, paddingTop: space.s, gap: space.s },
  sheet: { borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingHorizontal: margin.screen, paddingTop: space.l, paddingBottom: space.xl, gap: space.l },
  sheetHead: { flexDirection: 'row', alignItems: 'flex-end', gap: space.m },
  sheetBird: { marginBottom: -8 },
  sheetTitleRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.s },
});
