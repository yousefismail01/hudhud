import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Rise } from '@/components/motion';
import { TabInset } from '@/constants/theme';
import { isActiveDay, type Task, type TaskKind } from '@/lib/plan';
import { dayKey, shiftDay } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Art, FinishArt, KindArt } from '@/ui/art';
import { PathNode } from '@/ui/path-node';
import { Bird, BirdStage } from '@/ui/bird';
import { Button, Card, feel, IconButton, Lipped, Wash } from '@/ui/core';
import { PagerDots, StreakPill } from '@/ui/data';
import { color, hue, type HueName, kindHue, margin, outline, space } from '@/ui/tokens';
import { Sheet } from '@/ui/sheet';
import { TomorrowCard } from '@/ui/tomorrow';
import { Txt } from '@/ui/type';

const KIND_LABEL: Record<TaskKind, string> = { new: 'New lines', recent: 'Recent review', old: 'Old review', rescue: 'Rescue' };
const RATING_WORD = { solid: 'solid', shaky: 'shaky', weak: 'forgotten' } as const;

/** Where a task leads: the field when it has several pieces to look over, otherwise straight to reciting. */
function start(task: Task) {
  feel.commit();
  router.push(task.ranges.length > 1 ? { pathname: '/field', params: { task: task.id } } : { pathname: '/recite', params: { task: task.id } });
}

type Page =
  | { type: 'task'; task: Task }
  | { type: 'finished'; noor: number }
  | { type: 'rest'; resting: boolean };

/**
 * Today: one task at a time as a carousel, the reference's home. Each page has
 * the kind of work, what it covers in the kind's colour, its illustration, and a
 * card with the minutes and a Start button in that colour. Below the fold: the
 * week ahead and the weekly review.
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
  const { plan, streak, settings, now, snapshot, log, freezeNotice, markFreezeSeen, freezes, maxFreezes } = useStore();
  const resting = !isActiveDay(settings, now);
  const pending = plan.filter((task) => !task.done);
  const done = plan.filter((task) => task.done);
  const recitedToday = log.some((row) => row.day === dayKey(now));

  const pages: Page[] = useMemo(() => {
    if (plan.length === 0) return [{ type: 'rest', resting }];
    const list: Page[] = [...pending, ...done].map((task) => ({ type: 'task' as const, task }));
    if (pending.length === 0) list.unshift({ type: 'finished', noor: done.reduce((sum, t) => sum + (t.earned ?? 0), 0) });
    return list;
  }, [plan, pending, done, resting]);
  const [index, setIndex] = useState(0);
  const page = pages[Math.min(index, pages.length - 1)];
  const tone: HueName = page.type === 'task' ? kindHue[page.task.kind] : 'emerald';

  // The carousel fills the first screen; the tab pill floats over its foot.
  const fold = height - insets.top;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <Wash from={color.canvas} to={hue[tone].wash} style={{ top: height * 0.42, bottom: 0 }} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={{ minHeight: fold }}>
          <View style={styles.top}>
            <IconButton symbol="gearshape" label="Settings" onPress={() => router.push('/settings')} />
            <StreakPill days={streak} lit={recitedToday} freezes={freezes} onPress={() => router.push('/streak')} />
          </View>

          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={(event) => {
              const next = Math.round(event.nativeEvent.contentOffset.x / width);
              if (next !== index) feel.select();
              setIndex(next);
            }}>
            {pages.map((p, i) => (
              <View key={p.type === 'task' ? p.task.id : p.type} style={{ width }}>
                <Hero page={p} first={i === 0} />
              </View>
            ))}
          </ScrollView>

          <View style={styles.dots}>
            <PagerDots count={pages.length} index={index} tone={tone} />
          </View>

          <View style={styles.cardWrap}>
            <View style={styles.cheer} accessible accessibilityLabel={cheer(done.length, plan.length)}>
              {page.type === 'task' ? <Bird mood="idle" size={92} arrive /> : null}
              <Txt variant="label" style={styles.cheerText}>
                {cheer(done.length, plan.length)}
              </Txt>
            </View>
            <TaskCard page={page} />
          </View>
        </View>

        {freezeNotice ? (
          <Sheet visible title={coveredTitle(freezeNotice, now)} message="Your streak is safe. A covered day keeps the streak going without adding to it." onClose={() => void markFreezeSeen()}>
            <View style={styles.noticeArt}>
              <Art name="streakFreeze" size={120} />
              <Txt variant="caption" center>
                {freezes} of {maxFreezes} freezes left
              </Txt>
            </View>
            <Button label="Continue" onPress={() => void markFreezeSeen()} />
          </Sheet>
        ) : null}

        <View style={styles.below}>
          <TomorrowCard snapshot={snapshot} settings={settings} now={now} plan={plan} />
          <Rise>
            <Card style={styles.review}>
              <Txt variant="micro" tone="muted">
                Weekly review
              </Txt>
              <Txt variant="title" style={styles.reviewLine}>
                Look back on what held and what slipped this week
              </Txt>
              <Button label="See insights" kind="outline" onPress={() => router.push('/review')} />
            </Card>
          </Rise>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/** "Yesterday was covered." in plain words, whichever day it was. */
function coveredTitle(notice: { day: string; count: number }, now: number) {
  if (notice.count > 1) return `${notice.count} days were covered`;
  const yesterday = shiftDay(dayKey(now), -1);
  if (notice.day === yesterday) return 'Yesterday was covered';
  return `${new Date(`${notice.day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long' })} was covered`;
}

function cheer(done: number, total: number) {
  if (total === 0) return 'Rest well';
  if (done === 0) return 'Ready when you are';
  if (done === total) return 'All done for today';
  return 'Keep it going!';
}

/** The top of a page: title, the coloured line beneath it, and the illustration. */
function Hero({ page, first }: { page: Page; first: boolean }) {
  const art = 268;
  if (page.type === 'task') {
    const { task } = page;
    const tone = kindHue[task.kind];
    return (
      <View style={styles.hero}>
        <Txt variant="display" center accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit>
          {KIND_LABEL[task.kind]}
        </Txt>
        <Txt variant="micro" tone={tone} center numberOfLines={1} style={styles.level}>
          {task.done ? `Recited · ${task.title}` : task.title}
        </Txt>
        <View style={[styles.art, task.done && { opacity: 0.55 }]}>
          {first ? (
            <Rise distance={10}>
              <KindArt kind={task.kind} size={art} />
            </Rise>
          ) : (
            <KindArt kind={task.kind} size={art} />
          )}
        </View>
      </View>
    );
  }
  if (page.type === 'finished') {
    return (
      <View style={styles.hero}>
        <Txt variant="display" center accessibilityRole="header">
          Today is done
        </Txt>
        <Txt variant="micro" tone="emerald" center style={styles.level}>
          +{page.noor} noor today
        </Txt>
        <View style={styles.art}>
          <FinishArt size={art} tone="emerald" />
        </View>
      </View>
    );
  }
  return (
    <View style={styles.hero}>
      <Txt variant="display" center accessibilityRole="header">
        {page.resting ? 'A rest day' : 'Nothing today'}
      </Txt>
      <Txt variant="micro" tone="blue" center style={styles.level}>
        {page.resting ? 'Your streak is safe' : 'Nothing is due'}
      </Txt>
      <View style={styles.art}>
        <Bird mood="sleep" size={art * 0.8} />
      </View>
    </View>
  );
}

/** The card under the carousel: what the page's task covers, its minutes, and the way in. */
function TaskCard({ page }: { page: Page }) {
  if (page.type === 'task') {
    const { task } = page;
    const tone = kindHue[task.kind];
    const minutes = Math.max(1, Math.round(task.minutes ?? 0));
    return (
      <View style={styles.card}>
        <View style={styles.row}>
          <PathNode state={task.done ? 'solid' : 'current'} size={64} />
          <View style={styles.rowText}>
            <Txt variant="body" numberOfLines={1} style={task.done && { color: color.muted }}>
              {task.subtitle || task.title}
            </Txt>
            <Txt variant="caption">
              {task.done ? `${RATING_WORD[task.rating ?? 'solid']} · +${task.earned ?? 0} noor` : `About ${minutes} min · up to ${task.noor} noor`}
            </Txt>
          </View>
        </View>
        {task.done ? (
          <Button label="See it in History" kind="outline" onPress={() => router.push({ pathname: '/history', params: { day: dayKey(Date.now()) } })} />
        ) : (
          <View style={styles.actions}>
            <Button label="Start" kind="go" tone={tone} onPress={() => start(task)} style={styles.grow} />
            <Lipped
              accessibilityRole="button"
              accessibilityLabel="See everything for today"
              onPress={() => {
                feel.select();
                router.push('/begin');
              }}
              face={color.raised}
              edge={color.hairline}
              depth={3}
              faceStyle={styles.round}>
              <SymbolView name="square.grid.2x2" size={19} weight="semibold" tintColor={color.text} />
            </Lipped>
          </View>
        )}
      </View>
    );
  }
  if (page.type === 'finished') {
    return (
      <View style={styles.card}>
        <Txt variant="body" center>
          Everything planned for today is recited. Tomorrow is ready when you are.
        </Txt>
        <Button label="See the week ahead" onPress={() => router.push('/week')} />
      </View>
    );
  }
  return (
    <View style={styles.card}>
      <Txt variant="body" center>
        {page.resting ? 'Rest days keep your streak. Your next recitation is on the week ahead.' : 'There is nothing to recite today.'}
      </Txt>
      <Button label="See the week ahead" onPress={() => router.push('/week')} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingBottom: TabInset + space.xl },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: margin.screen, paddingTop: space.s, height: 60 },
  hero: { alignItems: 'center', paddingHorizontal: margin.screen, paddingTop: space.xl },
  level: { marginTop: space.m, fontSize: 15, lineHeight: 18 },
  art: { height: 272, justifyContent: 'center', marginTop: space.m },
  dots: { marginTop: space.s, marginBottom: space.l },
  cardWrap: { paddingHorizontal: margin.screen, marginTop: 'auto', marginBottom: TabInset + 14 },
  cheer: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, marginBottom: -22, marginLeft: space.s, zIndex: 1 },
  cheerText: { fontFamily: 'HankenGrotesk_700Bold', color: '#4A4650', marginBottom: 30 },
  card: {
    backgroundColor: color.raised,
    borderRadius: 34,
    borderWidth: outline,
    borderColor: color.hairline,
    padding: space.l,
    paddingTop: space.xl,
    gap: space.l,
    shadowColor: '#6B5A8E',
    shadowOpacity: 0.08,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.xs },
  rowText: { flex: 1, gap: 2 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  grow: { flex: 1 },
  round: { width: 48, height: 48, borderRadius: 24, borderWidth: outline, borderColor: color.hairline, alignItems: 'center', justifyContent: 'center' },
  noticeArt: { alignItems: 'center', gap: space.s },
  below: { gap: space.l, paddingHorizontal: margin.screen, paddingTop: space.xl },
  review: { padding: space.xl, gap: space.l },
  reviewLine: { fontSize: 22, lineHeight: 28 },
});

