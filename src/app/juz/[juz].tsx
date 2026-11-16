import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { type ComponentRef, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Rise } from '@/components/motion';
import { type AyahRange, juzPages, juzRange, pageOfAyah, pageRange, surahOfAyah, surahs, surahsOnPage } from '@/data/quran';
import { passageOutlook, type Task } from '@/lib/plan';
import { summarize } from '@/lib/snapshot';
import { AyahState, type AyahStateValue, type Confidence, confidenceOf, dayKey } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Bird, BirdStage } from '@/ui/bird';
import { Button, feel, Lipped, NavBar } from '@/ui/core';
import { StreakPill } from '@/ui/data';
import { juzNode, NODE_WORD, pageNode } from '@/ui/nodes';
import { outlookByPage, outlookLine } from '@/ui/outlook';
import { PathNode, type PathNodeState } from '@/ui/path-node';
import { Choice, Sheet } from '@/ui/sheet';
import { SimilarOnPage } from '@/ui/similar';
import { color, hue, kindHue, margin, outline, radius, ratingHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

type Level = Confidence | 'none';
const WORD: Record<Level, string> = {
  solid: 'Solid',
  shaky: 'Shaky',
  weak: 'Slipping',
  none: 'Not yet',
};

const CHOICES: {
  key: Level;
  label: string;
  state: AyahStateValue;
  confidence?: Confidence;
}[] = [
  {
    key: 'solid',
    label: 'Memorized, solid',
    state: AyahState.Memorized,
    confidence: 'solid',
  },
  {
    key: 'shaky',
    label: 'Memorized, shaky',
    state: AyahState.Memorized,
    confidence: 'shaky',
  },
  {
    key: 'weak',
    label: 'Memorized, slipping',
    state: AyahState.Memorized,
    confidence: 'weak',
  },
  { key: 'none', label: 'Not memorized', state: AyahState.NotStarted },
];

type Target = {
  title: string;
  message: string;
  range: AyahRange;
  current?: Level;
  /** A single page: the sheet also says which of its verses resemble verses elsewhere. */
  page?: boolean;
};

/** One juz, page by page: a disc per page coloured by how firmly it is kept. Tap a page to change it. */
export default function JuzScreen() {
  return (
    <BirdStage>
      <Juz />
    </BirdStage>
  );
}

function Juz() {
  const { juz: param } = useLocalSearchParams<{ juz: string }>();
  const juz = Math.min(30, Math.max(1, Number(param) || 1));
  const { snapshot, settings, now, markRanges, plan, streak, log } = useStore();
  const [target, setTarget] = useState<Target | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const numbers = juzPages[juz - 1];
  const pages = useMemo(
    () =>
      numbers.map((page) => {
        const found = summarize(snapshot, pageRange(page), now);
        const level: Level = found.memorized === 0 ? 'none' : confidenceOf(found.strength);
        return { page, level, share: found.memorized / found.total };
      }),
    [numbers, snapshot, now],
  );
  // How the plan treats each memorized page, and when it comes back.
  const outlook = useMemo(() => outlookByPage(passageOutlook(snapshot, settings, now)), [snapshot, settings, now]);
  const counts = useMemo(() => {
    const c: Record<Level, number> = { solid: 0, shaky: 0, weak: 0, none: 0 };
    for (const p of pages) c[p.level]++;
    return c;
  }, [pages]);
  const inJuz = useMemo(() => {
    const range = juzRange(juz);
    return surahs
      .filter((s) => s.start <= range.end && s.start + s.ayahs - 1 >= range.start)
      .map((s) => {
        const start = Math.max(s.start, range.start);
        const end = Math.min(s.start + s.ayahs - 1, range.end);
        const found = summarize(snapshot, { start, end }, now);
        const level: Level = found.memorized === 0 ? 'none' : confidenceOf(found.strength);
        return {
          surah: s,
          range: { start, end },
          from: start - s.start + 1,
          to: end - s.start + 1,
          level,
          kept: found.memorized / found.total,
        };
      });
  }, [juz, snapshot, now]);

  const ask = (next: Target) => {
    setProblem(null);
    setTarget(next);
    setOpen(true);
  };
  const choose = async (choice: (typeof CHOICES)[number]) => {
    if (!target) return;
    setBusy(true);
    setProblem(null);
    try {
      await markRanges([target.range], choice.state, choice.confidence);
      feel.commit();
      setOpen(false);
    } catch {
      feel.error();
      setProblem('That could not be saved. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const kept = pages.filter((p) => p.level !== 'none').length;
  const first = inJuz[0]?.surah.en ?? '';
  const last = inJuz[inJuz.length - 1]?.surah.en ?? '';

  // Pages grouped under the surah each one opens with: the path's LEVEL banners.
  const groups = useMemo(() => {
    const list: { surah: (typeof surahs)[number]; through: number; pages: number[] }[] = [];
    for (const page of numbers) {
      const opens = surahOfAyah(pageRange(page).start);
      const ends = surahOfAyah(pageRange(page).end);
      const tail = list[list.length - 1];
      if (tail && tail.surah.n === opens.n) {
        tail.pages.push(page);
        tail.through = ends.n;
      } else list.push({ surah: opens, through: ends.n, pages: [page] });
    }
    return list;
  }, [numbers]);
  const states = useMemo(() => new Map(numbers.map((page) => [page, pageNode(snapshot, page, now, outlook.get(page))])), [numbers, snapshot, now, outlook]);
  // The current node: the first page in this juz that today's plan still has to recite.
  const due = useMemo(() => {
    const map = new Map<number, Task>();
    for (const task of plan.filter((t) => !t.done)) {
      for (const range of task.ranges) {
        for (let p = pageOfAyah(range.start); p <= pageOfAyah(range.end); p++) if (!map.has(p)) map.set(p, task);
      }
    }
    return map;
  }, [plan]);
  const current = numbers.find((page) => due.has(page));
  const [selected, setSelected] = useState<number>(() => current ?? numbers.find((p) => states.get(p) !== 'locked') ?? numbers[0]);
  const selectedState: PathNodeState = selected === current ? 'current' : (states.get(selected) ?? 'locked');
  const selectedTask = due.get(selected);
  const juzState = juzNode(snapshot, juz, now).state;

  const openPage = (page: number) => {
    const level = pages.find((p) => p.page === page);
    ask({
      title: `Page ${page}`,
      message: [surahsOnPage(page).map((s) => s.en).join(', '), ...(outlook.has(page) ? [outlookLine(outlook.get(page)!, now)] : [])].join('\n'),
      range: pageRange(page),
      current: level && (level.share === 1 || level.level === 'none') ? level.level : undefined,
      page: true,
    });
  };

  let step = 0;
  // Open the path where the reciter is: scroll the current node into view once it is laid out.
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const where = useRef({ group: -1, row: -1, done: false });
  const settle = () => {
    const w = where.current;
    if (w.done || w.group < 0 || w.row < 0) return;
    w.done = true;
    scroller.current?.scrollTo({ y: Math.max(0, w.group + w.row - 220), animated: true });
  };
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <NavBar onBack={() => router.back()} right={<StreakPill days={streak} lit={log.some((r) => r.day === dayKey(now))} onPress={() => router.push('/streak')} />} />
      <ScrollView ref={scroller} contentContainerStyle={[styles.content, { paddingBottom: 260 }]} showsVerticalScrollIndicator={false}>
        <Rise style={styles.head}>
          <PathNode state={juzState} size={110} />
          <Txt variant="display" center accessibilityRole="header">
            Juz {juz}
          </Txt>
          <Txt variant="body" tone="muted" center>
            {first === last ? first : `${first} to ${last}`}
          </Txt>
          <View style={styles.counts}>
            <Txt variant="label">{kept}/{numbers.length} pages kept</Txt>
            <Txt variant="label" tone="muted">·</Txt>
            <Txt variant="label">{inJuz.length} {inJuz.length === 1 ? 'surah' : 'surahs'}</Txt>
          </View>
          <Button
            kind="outline"
            small
            label="Set the whole juz"
            onPress={() =>
              ask({
                title: `Juz ${juz}`,
                message: `Applies to all ${numbers.length} pages.`,
                range: juzRange(juz),
                current: counts.solid === numbers.length ? 'solid' : counts.none === numbers.length ? 'none' : undefined,
              })
            }
          />
        </Rise>

        {groups.map((group) => (
          <View
            key={group.surah.n}
            style={styles.group}
            onLayout={
              current !== undefined && group.pages.includes(current)
                ? (event) => {
                    where.current.group = event.nativeEvent.layout.y;
                    settle();
                  }
                : undefined
            }>
            <Lipped
              accessibilityRole="button"
              accessibilityLabel={`${group.surah.en}${group.through !== group.surah.n ? ` and on to surah ${group.through}` : ''}, pages ${group.pages[0]} to ${group.pages[group.pages.length - 1]}. Set these pages`}
              onPress={() => {
                feel.select();
                ask({
                  title: group.surah.en,
                  message: `Pages ${group.pages[0]}–${group.pages[group.pages.length - 1]} in juz ${juz}`,
                  range: { start: pageRange(group.pages[0]).start, end: pageRange(group.pages[group.pages.length - 1]).end },
                });
              }}
              face={color.raised}
              edge={hue.emerald.base}
              depth={4}
              round={radius.card}
              style={styles.banner}
              faceStyle={styles.bannerFace}>
              <Txt variant="micro" tone="emerald">
                {group.through !== group.surah.n ? `Surahs ${group.surah.n}–${group.through}` : `Surah ${group.surah.n}`}
              </Txt>
              <Txt variant="label" style={styles.bannerTitle}>
                {group.surah.en}
              </Txt>
            </Lipped>
            {group.pages.map((page) => {
              const offset = ZIG[step++ % ZIG.length];
              const isCurrent = page === current;
              const state: PathNodeState = isCurrent ? 'current' : (states.get(page) ?? 'locked');
              const on = page === selected;
              return (
                <View
                  key={page}
                  style={[styles.nodeRow, { transform: [{ translateX: offset }] }]}
                  onLayout={
                    isCurrent
                      ? (event) => {
                          where.current.row = event.nativeEvent.layout.y;
                          settle();
                        }
                      : undefined
                  }>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Page ${page}, ${NODE_WORD[state]}${isCurrent ? ', on today’s plan' : ''}`}
                    accessibilityState={{ selected: on }}
                    onPress={() => {
                      feel.select();
                      setSelected(page);
                    }}
                    style={({ pressed }) => [styles.node, { transform: [{ scale: pressed ? 0.94 : on ? 1.06 : 1 }] }]}>
                    {isCurrent ? (
                      <View style={styles.birdOnNode} pointerEvents="none">
                        <Bird mood="guide" size={86} arrive />
                      </View>
                    ) : null}
                    <PathNode state={state} size={NODE} />
                  </Pressable>
                  <View style={[styles.nodeLabel, offset > 40 && styles.nodeLabelLeft]}>
                    <Txt variant="label" style={[styles.nodeText, state === 'locked' && { color: color.faint }]}>
                      Page {page}
                    </Txt>
                    <Txt variant="caption" style={state === 'locked' ? { color: color.faint } : undefined}>
                      {NODE_WORD[state]}
                    </Txt>
                  </View>
                </View>
              );
            })}
          </View>
        ))}

        <View style={styles.list}>
          <Txt variant="micro" tone="muted" style={styles.listHead}>
            Surahs in this juz ({inJuz.length})
          </Txt>
          <View style={styles.listCard}>
            {inJuz.map((item, i) => (
              <Pressable
                key={item.surah.n}
                accessibilityRole="button"
                accessibilityLabel={`${item.surah.en}, ayahs ${item.from} to ${item.to}, ${item.level === 'none' ? 'not memorized' : WORD[item.level].toLowerCase()}. Change`}
                onPress={() => {
                  feel.select();
                  ask({
                    title: item.surah.en,
                    message: `Ayahs ${item.from}–${item.to} in juz ${juz}`,
                    range: item.range,
                    current: item.kept === 1 || item.level === 'none' ? item.level : undefined,
                  });
                }}
                style={({ pressed }) => [styles.row, i > 0 && styles.rowLine, pressed && { backgroundColor: color.surface }]}>
                <View style={[styles.dot, item.level === 'none' ? styles.hollow : { backgroundColor: hue[ratingHue[item.level]].base }]} />
                <View style={styles.rowText}>
                  <Txt variant="label">
                    {item.surah.n}. {item.surah.en}
                  </Txt>
                  <Txt variant="caption">
                    Ayahs {item.from}–{item.to} · {WORD[item.level]}
                  </Txt>
                </View>
                <Txt variant="arabic" style={styles.arabic}>
                  {item.surah.ar}
                </Txt>
                <SymbolView name="chevron.right" size={13} weight="semibold" tintColor={color.faint} />
              </Pressable>
            ))}
          </View>
        </View>
      </ScrollView>

      <View style={styles.dock}>
        <View style={styles.dockCard}>
          <Txt variant="title" center>
            Page {selected}
          </Txt>
          <Txt variant="caption" center>
            {[surahsOnPage(selected).map((s) => s.en).join(', '), NODE_WORD[selectedState]].join(' · ')}
          </Txt>
          <View style={styles.dockActions}>
            {selectedTask ? (
              <Button
                kind="go"
                tone={kindHue[selectedTask.kind]}
                label="Start"
                accessibilityHint={selectedTask.title}
                onPress={() =>
                  router.push(
                    selectedTask.ranges.length > 1
                      ? { pathname: '/field', params: { task: selectedTask.id } }
                      : { pathname: '/recite', params: { task: selectedTask.id } },
                  )
                }
                style={styles.flex}
              />
            ) : (
              <Button kind={selectedState === 'locked' ? 'outline' : 'go'} tone="emerald" label={selectedState === 'locked' ? 'Mark as memorized' : 'Set how well I know it'} onPress={() => openPage(selected)} style={styles.flex} />
            )}
            {selectedTask ? (
              <Lipped
                accessibilityRole="button"
                accessibilityLabel="Set how well I know this page"
                onPress={() => {
                  feel.select();
                  openPage(selected);
                }}
                face={color.raised}
                edge={color.hairline}
                depth={3}
                faceStyle={styles.round}>
                <SymbolView name="slider.horizontal.3" size={18} weight="semibold" tintColor={color.text} />
              </Lipped>
            ) : null}
          </View>
        </View>
      </View>

      <Sheet visible={open} title={target?.title ?? ''} message={problem ?? target?.message} onClose={() => !busy && setOpen(false)}>
        {target?.page ? <SimilarOnPage key={target.title} range={target.range} snapshot={snapshot} onLeave={() => setOpen(false)} /> : null}
        {CHOICES.map((choice) => (
          <Choice
            key={choice.key}
            label={choice.label}
            danger={choice.key === 'none'}
            selected={target?.current === choice.key}
            disabled={busy}
            hint={target?.current === choice.key ? 'Current' : undefined}
            onPress={() => void choose(choice)}
          />
        ))}
      </Sheet>
    </SafeAreaView>
  );
}

const NODE = 112;
/** How far each node sits from the centre line, so the path winds like the reference's. */
const ZIG = [-70, 0, 70, 0];

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  flex: { flex: 1 },
  content: { paddingHorizontal: margin.screen, gap: space.s },
  head: { alignItems: 'center', gap: space.s, paddingHorizontal: space.l, marginBottom: space.xl },
  counts: { flexDirection: 'row', gap: space.s, marginBottom: space.s },
  group: { gap: space.xs, marginBottom: space.l },
  banner: { marginBottom: space.l },
  bannerFace: { alignItems: 'center', paddingVertical: space.m, gap: 2, borderWidth: outline, borderColor: hue.emerald.base },
  bannerTitle: { fontSize: 18, fontFamily: 'HankenGrotesk_700Bold' },
  nodeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: NODE * 0.8 },
  node: { width: NODE, height: NODE, alignItems: 'center', justifyContent: 'center' },
  birdOnNode: { position: 'absolute', top: -NODE * 0.27, zIndex: 2 },
  nodeLabel: { position: 'absolute', left: '50%', marginLeft: NODE / 2 + 2, width: 130 },
  nodeLabelLeft: { left: undefined, right: '50%', marginLeft: 0, marginRight: NODE / 2 + 2, alignItems: 'flex-end' },
  nodeText: { fontFamily: 'HankenGrotesk_600SemiBold' },
  list: { gap: space.s, marginTop: space.xl },
  listHead: { marginLeft: space.xs },
  listCard: { borderRadius: radius.card, borderWidth: outline, borderColor: color.hairline, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 60, paddingHorizontal: space.l },
  rowLine: { borderTopWidth: 1, borderTopColor: '#F0EFF2' },
  rowText: { flex: 1, gap: 2 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  hollow: { borderWidth: 1.5, borderColor: color.faint },
  arabic: { fontSize: 18, lineHeight: 28 },
  dock: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: margin.screen, paddingBottom: space.xxl },
  dockCard: {
    backgroundColor: color.raised,
    borderRadius: 34,
    borderWidth: outline,
    borderColor: color.hairline,
    padding: space.l,
    paddingTop: space.xl,
    gap: space.xs,
    shadowColor: '#6B5A8E',
    shadowOpacity: 0.12,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 6 },
  },
  dockActions: { flexDirection: 'row', alignItems: 'center', gap: space.m, marginTop: space.m },
  round: { width: 48, height: 48, borderRadius: 24, borderWidth: outline, borderColor: color.hairline, alignItems: 'center', justifyContent: 'center' },
});
