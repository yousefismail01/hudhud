import { useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { SymbolView } from 'expo-symbols';
import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { PixelRatio, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Rise } from '@/components/motion';
import { type AyahRange, ayahRef, juzRange, passageOfAyah, surahOfAyah, surahRange, surahs } from '@/data/quran';
import { thePrint } from '@/data/mushafs';
import { type AsideTarget, rangeOfTarget } from '@/lib/agenda';
import { goalFor, shortDay } from '@/lib/goal-words';
import { GOAL_WORD } from '@/lib/goals';
import { heartPassages, type HeartTarget } from '@/lib/heart';
import { pageRefOf, spokenText } from '@/lib/labels';
import { countWord, juzCounts, juzOutline, type PassageEntry } from '@/lib/outline';
import { type AsidePurpose, passageOutlook, type Task } from '@/lib/plan';
import { qcfPageOf } from '@/lib/qcf';
import { byPassage, hereWord } from '@/lib/social/places';
import { useSocialScreen } from '@/state/social-screen';
import { AyahState, type AyahStateValue, type Confidence, dayKey } from '@/lib/strength';
import { useStore } from '@/state/store';
import { actionMenu } from '@/ui/action-menu';
import { Bird, BirdStage } from '@/ui/bird';
import { JuzBadge } from '@/ui/catalogue-art';
import { Button, feel, Lipped, NavBar } from '@/ui/core';
import { StreakPill } from '@/ui/data';
import { passageNode } from '@/ui/nodes';
import { outlookLine } from '@/ui/outlook';
import { PathNode, type PathNodeState } from '@/ui/path-node';
import { RatingTiles } from '@/ui/rating-tiles';
import { Choice, Sheet } from '@/ui/sheet';
import { Notice, useAnnounce } from '@/ui/states';
import { AvatarStack } from '@/ui/social';
import { useFriendPlaces } from '@/ui/social-hooks';
import { SurahHeader } from '@/ui/surah';
import { lookOf } from '@/ui/task-look';
import { color, control, hue, icon, margin, outline, radius, space, useLines, opacity } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

type Level = Confidence | 'none';

/** How a node reads in words: plain, never the engine's own terms. */
const STATE_WORD: Record<PathNodeState, string> = {
  locked: 'Not started',
  current: 'Next',
  memorizing: 'Learning',
  solid: 'Solid',
  shaky: 'Shaky',
  slipping: 'Slipping',
  settled: 'Solid',
  juzComplete: 'Complete',
};

/**
 * What you know of a section or surah, applied at once with an Undo (the store's `markRanges`, then
 * `undoEdit`): the editor's own answers (Solid, Shaky, Forgot: relearned first), or not memorized.
 */
const CHOICES: { key: Level; label: string; word: string; state: AyahStateValue; confidence?: Confidence }[] = [
  { key: 'solid', label: 'Memorized · Solid', word: 'Solid', state: AyahState.Memorized, confidence: 'solid' },
  { key: 'shaky', label: 'Memorized · Shaky', word: 'Shaky', state: AyahState.Memorized, confidence: 'shaky' },
  { key: 'weak', label: 'Forgot', word: 'Forgot', state: AyahState.Memorizing },
  { key: 'none', label: 'Not memorized', word: 'Not memorized', state: AyahState.NotStarted },
];
/** How long a line without Undo stays ("Undone", "Logged …"). A line with Undo stays until the next action or leaving. */
const NOTE_MS = 6000;
const ASIDE_DAYS: { days: number | null; label: string }[] = [
  { days: 7, label: '1 week' },
  { days: 14, label: '2 weeks' },
  { days: 30, label: '1 month' },
  { days: null, label: 'Until I bring it back' },
];

type Target = { title: string; message?: string; range: AyahRange; aside: AsideTarget; similar?: boolean };

/** "Ayahs 142–152", within the surah its heading names. */
function ayahsWord({ start, end }: AyahRange): string {
  const a = ayahRef(start).ayah;
  const b = ayahRef(end).ayah;
  return a === b ? `Ayah ${a}` : `Ayahs ${a}–${b}`;
}

/** The juz, clipped: a passage that began in the juz before shows only its part here. */
const clip = (range: AyahRange, within: AyahRange): AyahRange => ({ start: Math.max(range.start, within.start), end: Math.min(range.end, within.end) });

type Row =
  | { type: 'hizb'; hizb: number }
  | { type: 'quarter'; name: string; key: number }
  | { type: 'surah'; surah: number }
  | { type: 'node'; entry: PassageEntry; range: AyahRange };

/**
 * One juz as the reference's course path (#64, #68–#71): hizb banners, a
 * mushaf-style heading where each surah begins, and a platform node per
 * passage (ruku'), named by its ayahs. Hudhud stands on the next node due;
 * the dock below holds the selected passage, Start, and Set aside.
 */
export default function JuzScreen() {
  return (
    <BirdStage>
      <Juz />
    </BirdStage>
  );
}

function Juz() {
  const { width } = useWindowDimensions();
  const { juz: param, sheet } = useLocalSearchParams<{ juz: string; sheet?: string }>();
  const juz = Math.min(30, Math.max(1, Math.floor(Number(param)) || 1));
  const { snapshot, settings, now, markRanges, undoEdit, logSession, logRead, reciteNow, plan, streak, log, agenda, setAside, asides, bringBack, asideWarning, khatm, markByHeart, reviewAgain, goals, order, pinNext, pushLater, clearOrder } = useStore();
  const [target, setTarget] = useState<Target | null>(null);
  const [mode, setMode] = useState<'set' | 'aside' | 'heart' | 'log' | null>(null);
  // "Reviewed today" or "Memorized today": the rating, and it is logged (lib/log-session).
  const [logKind, setLogKind] = useState<'review' | 'new'>('review');
  // The line after a quick change, with Undo for an edit while it shows.
  const [note, setNote] = useState<{ text: string; undo?: number } | null>(null);
  useAnnounce(note ? (note.undo !== undefined ? `${note.text}. Undo is below.` : note.text) : null);
  // The dock's measured height: the path scrolls clear of it (a first guess until it lays out).
  const [dockHeight, setDockHeight] = useState(280);
  const lines = useLines();
  useEffect(() => {
    // Undo is never taken away on a timer (time to act, VoiceOver, Reduce Motion): the next note replaces it.
    if (!note || note.undo !== undefined) return;
    const timer = setTimeout(() => setNote(null), NOTE_MS);
    return () => clearTimeout(timer);
  }, [note]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const within = juzRange(juz);
  // Where the khatm going stands, when it is in this juz: a reading mark, never a memorized state.
  const readingAt = khatm.current && khatm.current.position >= within.start && khatm.current.position <= within.end ? khatm.current.position : null;
  const print = thePrint();
  // Friends who share their place, by the section they are on: small avatars beside its label.
  const places = useFriendPlaces(useSocialScreen().social);
  const friendsAt = useMemo(() => byPassage(places), [places]);

  const outline = useMemo(() => juzOutline(juz), [juz]);
  const counts = useMemo(() => juzCounts(snapshot, juz), [snapshot, juz]);
  const outlook = useMemo(() => new Map(passageOutlook(snapshot, settings, now, agenda).map((o) => [o.passage, o])), [snapshot, settings, now, agenda]);

  // The path's rows, in order: a banner per hizb, a quiet marker per quarter, a heading where a surah begins, a node per passage.
  const rows = useMemo(() => {
    const list: Row[] = [];
    let lastSurah = 0;
    for (const hizb of outline) {
      list.push({ type: 'hizb', hizb: hizb.hizb });
      hizb.quarters.forEach((quarter, qi) => {
        if (qi > 0 && quarter.passages.length) list.push({ type: 'quarter', name: ['', 'Quarter', 'Half', 'Three quarters'][qi], key: quarter.quarter });
        for (const entry of quarter.passages) {
          const range = clip(entry.range, within);
          const surah = surahOfAyah(range.start).n;
          if (surah !== lastSurah) {
            list.push({ type: 'surah', surah });
            lastSurah = surah;
          }
          list.push({ type: 'node', entry, range });
        }
      });
    }
    return list;
  }, [outline, within]);
  const nodes = rows.filter((r): r is Extract<Row, { type: 'node' }> => r.type === 'node');

  // The current node: the first passage here that today's plan still has to recite.
  const due = useMemo(() => {
    const map = new Map<number, Task>();
    for (const task of plan.filter((t) => !t.done)) {
      for (const { entry, range } of nodes) {
        if (!map.has(entry.passage) && task.ranges.some((r) => r.start <= range.end && r.end >= range.start)) map.set(entry.passage, task);
      }
    }
    return map;
  }, [plan, nodes]);
  const current = nodes.find((n) => due.has(n.entry.passage))?.entry.passage;
  const states = useMemo(() => new Map(nodes.map((n) => [n.entry.passage, passageNode(snapshot, n.entry.passage, now, outlook.get(n.entry.passage))])), [nodes, snapshot, now, outlook]);
  const [selected, setSelected] = useState<number>(() => current ?? nodes.find((n) => states.get(n.entry.passage) !== 'locked')?.entry.passage ?? nodes[0].entry.passage);
  const selectedNode = nodes.find((n) => n.entry.passage === selected) ?? nodes[0];
  const selectedState: PathNodeState = selected === current ? 'current' : (states.get(selected) ?? 'locked');
  const selectedTask = due.get(selected);
  const selectedOutlook = outlook.get(selected);
  // What is set aside, by range, so a node can say it is resting and offer to bring it back.
  const asideRanges = useMemo(() => asides.map((a) => ({ aside: a, range: rangeOfTarget(a) })).filter((a) => a.range), [asides]);
  const asideOf = (range: AyahRange) => asideRanges.find((a) => a.range && a.range.start <= range.end && a.range.end >= range.start)?.aside;
  const selectedAside = asideOf(selectedNode.range);
  // Known by heart (lib/heart): out of review, a check once a year; drawn with its own mark.
  const heart = useMemo(() => heartPassages(agenda.byHeart), [agenda.byHeart]);
  const passagesIn = (range: AyahRange) => {
    const out: number[] = [];
    for (let p = passageOfAyah(range.start); p <= passageOfAyah(range.end); p++) out.push(p);
    return out;
  };
  const heartIn = (range: AyahRange) => passagesIn(range).filter((p) => heart.has(p));
  const backWord = (day: string | null) =>
    day ? `Back ${new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : 'Set aside';
  // The dock's facts under the name: a middle dot between them on screen, commas when spoken.
  const dockFacts = [selectedAside ? backWord(selectedAside.returnsOn) : null, selectedOutlook && selectedState !== 'locked' ? outlookLine(selectedOutlook, now).split('.')[1]?.trim() || STATE_WORD[selectedState] : STATE_WORD[selectedState], pageRefOf([selectedNode.range], print)].filter(
    (fact): fact is string => !!fact,
  );

  const open = (next: Target, as: 'set' | 'aside' | 'heart' | 'log') => {
    setProblem(null);
    setTarget(next);
    setMode(as);
  };
  const close = () => !busy && setMode(null);
  const choose = async (choice: (typeof CHOICES)[number]) => {
    if (!target) return;
    setBusy(true);
    setProblem(null);
    try {
      const seq = await markRanges([target.range], choice.state, choice.confidence);
      feel.commit();
      setMode(null);
      setNote({ text: `${target.title}: ${choice.word}`, undo: seq || undefined });
    } catch {
      feel.error();
      setProblem('Not saved. Try again.');
    } finally {
      setBusy(false);
    }
  };
  const undo = async (seq: number) => {
    setNote(null);
    try {
      if (await undoEdit(seq)) {
        feel.commit();
        setNote({ text: 'Undone' });
      }
    } catch {
      feel.error();
      setNote({ text: 'Not undone. Try again.' });
    }
  };
  // Quick entry (lib/log-session): something recited or read away from the app today, in as few taps as there can be.
  const logIt = async (rating: Confidence) => {
    if (!target) return;
    setBusy(true);
    setProblem(null);
    try {
      const done = await logSession({ kind: logKind, ranges: [target.range], rating });
      if (!done.ok) {
        feel.error();
        setProblem(done.message);
        return;
      }
      feel.rated(rating);
      setMode(null);
      setNote({ text: `Logged ${done.title}, +${done.result.earned} Noor` });
    } catch {
      feel.error();
      setProblem('Not saved. Try again.');
    } finally {
      setBusy(false);
    }
  };
  const readIt = async () => {
    if (!target) return;
    setBusy(true);
    setProblem(null);
    try {
      const done = await logRead(target.range);
      if (!done) {
        setProblem('Not saved. Try again.');
        return;
      }
      feel.commit();
      setMode(null);
      setNote({ text: `Read · +${done.earned} Noor` });
    } catch {
      feel.error();
      setProblem('Not saved. Try again.');
    } finally {
      setBusy(false);
    }
  };
  const reciteIt = async () => {
    if (!target) return;
    setBusy(true);
    setProblem(null);
    try {
      // New lines of what is not memorized here, else review of it.
      const made = await reciteNow({ kind: allKnown(target.range) ? 'review' : 'new', ranges: [target.range] });
      if (!made.ok) {
        feel.error();
        setProblem(made.message);
        return;
      }
      setMode(null);
      router.push({ pathname: '/recite', params: { task: made.id } });
    } catch {
      feel.error();
      setProblem('Not saved. Try again.');
    } finally {
      setBusy(false);
    }
  };
  const editInFull = () => {
    setMode(null);
    router.push(target?.aside.unit === 'surah' ? { pathname: '/memorized', params: { surah: String(target.aside.n) } } : { pathname: '/memorized', params: { juz: String(juz) } });
  };

  const putAside = async (purpose: AsidePurpose, days: number | null) => {
    if (!target) return;
    setBusy(true);
    try {
      const ok = await setAside(target.aside, purpose, days);
      if (ok) {
        feel.commit();
        setMode(null);
      } else setProblem('Not saved. Try again.');
    } catch {
      setProblem('Not saved. Try again.');
    } finally {
      setBusy(false);
    }
  };
  // By heart is for a surah or a passage with something memorized; returning it is for one that has some by heart.
  const heartTarget = (t: Target | null): HeartTarget | null => (t && (t.aside.unit === 'surah' || t.aside.unit === 'passage') ? { unit: t.aside.unit, n: t.aside.n } : null);
  const knownIn = (range: AyahRange) => {
    for (let id = range.start; id <= range.end; id++) if (snapshot.state[id] === AyahState.Memorized) return true;
    return false;
  };
  const byHeartNow = !!target && heartIn(target.range).length > 0;
  // Dated goals (lib/goals) for memorizing: a juz or surah not yet all memorized offers one, or names the one set.
  const hifz = settings.hifz !== false;
  const allKnown = (range: AyahRange) => {
    for (let id = range.start; id <= range.end; id++) if (snapshot.state[id] !== AyahState.Memorized) return false;
    return true;
  };
  const juzGoal = goalFor(goals, 'juz', juz);
  const goalOf = (unit: 'surah' | 'juz', n: number, range: AyahRange) =>
    !hifz ? null : goalFor(goals, unit, n) ?? (allKnown(range) ? null : 'none');
  const toGoal = (unit: 'surah' | 'juz', n: number) => {
    const there = goalFor(goals, unit, n);
    setMode(null);
    router.push(there ? { pathname: '/goals', params: { id: there.goal.id } } : { pathname: '/goals', params: { add: '1', unit, n: String(n) } });
  };
  const surahGoal = target?.aside.unit === 'surah' ? goalOf('surah', target.aside.n, surahRange(target.aside.n)) : null;
  const juzGoalOffer = goalOf('juz', juz, within);
  // "Memorize next" / "Later" act on the surah the heading or section is in, while some of it is not memorized.
  const steerSurah = useMemo(() => {
    if (!target || settings.hifz === false || (target.aside.unit !== 'surah' && target.aside.unit !== 'passage')) return null;
    const n = surahOfAyah(target.range.start).n;
    const { start, end } = surahRange(n);
    for (let id = start; id <= end; id++) if (snapshot.state[id] !== AyahState.Memorized) return n;
    return null;
  }, [target, settings.hifz, snapshot]);
  // What the update sheet keeps behind More: logging, the order of new lines, a goal, by heart, set aside, the full editor.
  const more = async () => {
    if (!target) return;
    const steered = steerSurah ? order.next.includes(steerSurah) || order.later.includes(steerSurah) : false;
    const heartOffer = !!heartTarget(target) && (byHeartNow || knownIn(target.range));
    const picked = await actionMenu(
      [
        hifz && knownIn(target.range) && { key: 'reviewed', label: 'Reviewed today' },
        hifz && !allKnown(target.range) && { key: 'memorized', label: 'Memorized today' },
        { key: 'read', label: 'Read today' },
        !!steerSurah && steered && { key: 'inOrder', label: 'Back in order' },
        !!steerSurah && !steered && { key: 'next', label: 'Memorize next' },
        !!steerSurah && !steered && { key: 'later', label: 'Later' },
        !!surahGoal && { key: 'goal', label: surahGoal === 'none' ? 'Set a goal' : 'See its goal' },
        heartOffer && { key: 'heart', label: byHeartNow ? 'Review it again' : 'I know it by heart' },
        { key: 'aside', label: 'Set aside' },
        hifz && { key: 'edit', label: 'Edit in full' },
      ],
      { title: target.title },
    );
    if (picked === 'reviewed' || picked === 'memorized') {
      setLogKind(picked === 'reviewed' ? 'review' : 'new');
      setProblem(null);
      setMode('log');
    } else if (picked === 'read') void readIt();
    else if (picked === 'inOrder' && steerSurah) void steerTo(() => clearOrder(steerSurah));
    else if (picked === 'next' && steerSurah) void steerTo(() => pinNext(steerSurah));
    else if (picked === 'later' && steerSurah) void steerTo(() => pushLater(steerSurah));
    else if (picked === 'goal' && target.aside.unit === 'surah') toGoal('surah', target.aside.n);
    else if (picked === 'heart') setMode('heart');
    else if (picked === 'aside') setMode('aside');
    else if (picked === 'edit') editInFull();
  };
  const steerTo = async (change: () => Promise<boolean>) => {
    setBusy(true);
    setProblem(null);
    try {
      if (await change()) {
        feel.commit();
        setMode(null);
      } else setProblem('Not saved. Try again.');
    } catch {
      feel.error();
      setProblem('Not saved. Try again.');
    } finally {
      setBusy(false);
    }
  };
  const heartTo = async (next: HeartTarget | 'again') => {
    if (!target) return;
    setBusy(true);
    setProblem(null);
    try {
      const ok = next === 'again' ? await reviewAgain(heartIn(target.range)) : await markByHeart(next);
      if (ok) {
        feel.commit();
        setMode(null);
      } else setProblem('Not saved. Try again.');
    } catch {
      feel.error();
      setProblem('Not saved. Try again.');
    } finally {
      setBusy(false);
    }
  };
  // Set aside from review what is kept; from new memorizing what is not kept yet.
  const purposeOf = (t: Target | null): AsidePurpose => {
    if (!t) return 'review';
    for (let id = t.range.start; id <= t.range.end; id++) if (snapshot.state[id] === AyahState.Memorized) return 'review';
    return 'memorize';
  };
  const passageTarget = (n: (typeof nodes)[number], similar = false): Target => ({
    title: `${surahs[surahOfAyah(n.range.start).n - 1].en} ${ayahsWord(n.range).replace(/^Ayahs? /, '')}`,
    message: pageRefOf([n.range], print) ?? undefined,
    range: n.range,
    aside: { unit: 'passage', n: n.entry.passage },
    similar,
  });
  const surahTarget = (surah: number): Target => {
    const r = surahRange(surah);
    return { title: surahs[surah - 1].en, range: clip(r, within), aside: { unit: 'surah', n: surah } };
  };

  // Development only (/dev/entries): open a sheet by URL, to be seen without tapping.
  useEffect(() => {
    if (!__DEV__ || !sheet) return;
    const first = rows.find((r) => r.type === 'surah');
    const surahTargetOf = first && first.type === 'surah' ? surahTarget(first.surah) : null;
    const show = () => {
      if (sheet === 'note') setNote({ text: `${passageTarget(selectedNode).title}: Shaky`, undo: 1 });
      else if (sheet === 'log') open(surahTargetOf ?? passageTarget(selectedNode), 'log');
      else open(sheet === 'surah' && surahTargetOf ? surahTargetOf : passageTarget(selectedNode, true), 'set');
    };
    const timer = setTimeout(show, 400);
    return () => clearTimeout(timer);
    // Once, as the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Open the path where the reciter is: scroll the current node into view once it is laid out.
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrolled = useRef(false);
  // Once the head (badge, name, counts) is scrolled away, as it is when the path opens far down, the bar names the juz.
  const [headEnd, setHeadEnd] = useState(0);
  const [headGone, setHeadGone] = useState(false);
  const nodeSize = Math.round(Math.min(width, 480) * 0.27);
  const bird = Math.round(Math.min(width, 480) * 0.24);
  // Whole device pixels: a fractional offset resamples the bird and the platform.
  const zig = [-0.18, 0, 0.18, 0].map((f) => PixelRatio.roundToNearestPixel(f * Math.min(width, 480)));
  // The chosen node is drawn larger rather than scaled: a scale transform on his
  // parent made Hudhud's animated layers render soft (see CLAUDE.md, Hudhud).
  const grow = Math.round(nodeSize * 0.06 / 2) * 2;
  let step = 0;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <NavBar title={headGone ? `Juz ${juz}` : undefined} onBack={() => router.back()} right={<StreakPill days={streak} lit={log.some((r) => r.day === dayKey(now))} onPress={() => router.push('/streak')} />} />
      <ScrollView
        ref={scroller}
        contentContainerStyle={[styles.content, { paddingBottom: dockHeight + space.l }]}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={32}
        onScroll={(event) => {
          const gone = headEnd > 0 && event.nativeEvent.contentOffset.y > headEnd;
          if (gone !== headGone) setHeadGone(gone);
        }}>
        <View onLayout={(event) => setHeadEnd(Math.round(event.nativeEvent.layout.y + event.nativeEvent.layout.height / 2))}>
          <Rise style={styles.head}>
            <JuzBadge juz={juz} size={96} />
            <Txt variant="display" center accessibilityRole="header">
              Juz {juz}
            </Txt>
            <Txt variant="label" tone="muted" center>
              {countWord(counts.passages, 'sections')}
            </Txt>
            {readingAt ? (
              <Txt variant="caption" tone="violet" center style={styles.readingLine}>
                Reading from {ayahRef(readingAt).surah.en} {ayahRef(readingAt).ayah}
              </Txt>
            ) : null}
            <View style={styles.headActions}>
              {hifz ? <Button kind="outline" small symbol="pencil" label="What you’ve memorized" onPress={() => router.push({ pathname: '/memorized', params: { juz: String(juz) } })} /> : null}
              <Button kind="outline" small label="Set whole juz" onPress={() => open({ title: `Juz ${juz}`, range: within, aside: { unit: 'juz', n: juz } }, 'set')} />
              {juzGoalOffer ? <Button kind="outline" small symbol="target" label={juzGoal ? `Goal by ${shortDay(juzGoal.goal.by, dayKey(now))}` : 'Set a goal'} accessibilityHint={juzGoal ? `${GOAL_WORD[juzGoal.status]}. Opens the goal` : undefined} onPress={() => toGoal('juz', juz)} /> : null}
            </View>
          </Rise>
        </View>

        {rows.map((row) => {
          if (row.type === 'hizb') {
            return (
              // A label between rules, not a lipped face: it does nothing when pressed (Q-059).
              <View key={`h${row.hizb}`} style={styles.banner} accessible accessibilityRole="header" accessibilityLabel={`Hizb ${row.hizb}`}>
                <View style={[styles.bannerRule, { backgroundColor: lines.hairline }]} />
                <Txt variant="micro" tone="emerald">
                  Hizb {row.hizb}
                </Txt>
                <View style={[styles.bannerRule, { backgroundColor: lines.hairline }]} />
              </View>
            );
          }
          if (row.type === 'quarter') {
            return (
              <Txt key={`q${row.key}`} variant="micro" tone="muted" center style={styles.quarter}>
                {row.name}
              </Txt>
            );
          }
          if (row.type === 'surah') {
            return (
              <Pressable
                key={`s${row.surah}`}
                accessibilityRole="button"
                accessibilityLabel={`${surahs[row.surah - 1].en}. Update, log or recite`}
                onPress={() => {
                  feel.select();
                  open(surahTarget(row.surah), 'set');
                }}
                style={({ pressed }) => [styles.surah, pressed && { opacity: opacity.pressedFace }]}>
                <SurahHeader surah={row.surah} />
              </Pressable>
            );
          }
          const { entry, range } = row;
          const offset = zig[step++ % zig.length];
          const isCurrent = entry.passage === current;
          const state: PathNodeState = isCurrent ? 'current' : (states.get(entry.passage) ?? 'locked');
          const on = entry.passage === selected;
          const left = offset > 0;
          return (
            <View
              key={`p${entry.passage}`}
              style={[styles.nodeRow, { height: nodeSize * 0.92 + (isCurrent ? bird * 0.62 : 0), transform: [{ translateX: offset }] }]}
              onLayout={
                isCurrent
                  ? (event) => {
                      if (scrolled.current) return;
                      scrolled.current = true;
                      const y = event.nativeEvent.layout.y;
                      requestAnimationFrame(() => scroller.current?.scrollTo({ y: Math.max(0, y - 240), animated: true }));
                    }
                  : undefined
              }>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${ayahsWord(range)}, ${heart.has(entry.passage) ? 'known by heart' : STATE_WORD[state]}${entry.sajdas.length ? ', has a sajda' : ''}${isCurrent ? ', on today’s plan' : ''}${friendsAt.has(entry.passage) ? `. ${hereWord(friendsAt.get(entry.passage)!)}` : ''}`}
                accessibilityState={{ selected: on }}
                accessibilityHint={on ? 'Opens it in the mushaf' : undefined}
                onPress={() => {
                  feel.select();
                  // The first tap selects it; a tap on the one selected opens it in the mushaf.
                  if (on) openInMushaf(range);
                  else setSelected(entry.passage);
                }}
                style={[styles.node, { width: nodeSize }]}>
                {({ pressed }) => (
                  <>
                    {isCurrent ? (
                      // He stands on the platform's top face: his feet at the node's upper third.
                      // Never inside a scaled view: he would render soft.
                      <View style={{ marginBottom: -Math.round(nodeSize * 0.5), zIndex: 2 }} pointerEvents="none">
                        <Bird mood="guide" size={bird} ground={false} />
                      </View>
                    ) : null}
                    <PathNode
                      state={state}
                      size={on ? nodeSize + grow : nodeSize}
                      style={[on && { margin: -grow / 2 }, pressed && { transform: [{ scale: 0.94 }] }]}
                    />
                    {heart.has(entry.passage) ? <HeartBadge size={Math.round(nodeSize * 0.3)} node={on ? nodeSize + grow : nodeSize} /> : null}
                  </>
                )}
              </Pressable>
              <View style={[styles.nodeLabel, { marginLeft: nodeSize / 2 + 4 }, left && [styles.nodeLabelLeft, { marginRight: nodeSize / 2 + 4 }]]}>
                <Txt variant="label" style={[styles.nodeText, state === 'locked' && { color: color.muted }]}>
                  {ayahsWord(range)}
                </Txt>
                <Txt variant="caption">
                  {asideOf(range) ? backWord(asideOf(range)?.returnsOn ?? null) : heart.has(entry.passage) ? 'By heart' : STATE_WORD[state]}
                  {entry.sajdas.length ? ' · Sajda' : ''}
                </Txt>
                {readingAt && readingAt >= range.start && readingAt <= range.end ? (
                  <Txt variant="caption" tone="violet" style={styles.readingLine}>
                    Reading here
                  </Txt>
                ) : null}
                {friendsAt.has(entry.passage) ? (
                  <View style={styles.friendsHere}>
                    <AvatarStack people={friendsAt.get(entry.passage)!} size={22} />
                  </View>
                ) : null}
              </View>
            </View>
          );
        })}
      </ScrollView>

      <View style={styles.dock} onLayout={(e) => setDockHeight(Math.round(e.nativeEvent.layout.height))}>
        {/* The shared result line (ui/states Notice, Q-034); spoken by useAnnounce above. */}
        <Notice style={styles.note}
          quiet
          text={note?.text ?? null}
          tone={note?.text.startsWith('Not ') ? 'coral' : 'emerald'}
          action={note?.undo ? { label: 'Undo', onPress: () => void undo(note.undo!) } : undefined}
        />
        <View style={[styles.dockCard, { borderColor: lines.hairline }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={spokenText([passageTarget(selectedNode).title, ...dockFacts].join(', '))}
            accessibilityHint="Opens it in the mushaf"
            onPress={() => {
              feel.select();
              openInMushaf(selectedNode.range);
            }}
            style={({ pressed }) => pressed && { opacity: opacity.pressedFace }}>
            <Txt variant="title" center numberOfLines={1}>
              {passageTarget(selectedNode).title}
            </Txt>
            <View style={styles.dockLine}>
              <Txt variant="caption" center numberOfLines={1} style={styles.shrink}>
                {dockFacts.join(' · ')}
              </Txt>
              <SymbolView accessible={false} name="book" size={13} weight="semibold" tintColor={color.muted} />
            </View>
          </Pressable>
          <View style={styles.dockActions}>
            {selectedTask ? (
              <Button kind="go" tone={lookOf(selectedTask).tone} label="Start" onPress={() => router.push({ pathname: '/recite', params: { task: selectedTask.id } })} style={styles.flex} />
            ) : (
              <Button kind={selectedState === 'locked' ? 'outline' : 'go'} tone="emerald" symbol="slider.horizontal.3" label="Update" onPress={() => open(passageTarget(selectedNode, true), 'set')} style={styles.flex} />
            )}
            {selectedTask ? <RoundButton symbol="slider.horizontal.3" label="Update: what you know, log or recite" onPress={() => open(passageTarget(selectedNode, true), 'set')} /> : null}
            {heart.has(selected) || knownIn(selectedNode.range) ? (
              <RoundButton
                symbol={heart.has(selected) ? 'star.fill' : 'star'}
                label={heart.has(selected) ? 'Known by heart. Review this again' : 'I know this by heart'}
                onPress={() => open(passageTarget(selectedNode), 'heart')}
              />
            ) : null}
            {selectedAside ? (
              <Button kind="outline" label="Bring back" onPress={() => void bringBack(selectedAside.id)} />
            ) : (
              <RoundButton symbol="moon.zzz" label="Set aside" onPress={() => open(passageTarget(selectedNode), 'aside')} />
            )}
          </View>
        </View>
      </View>

      <Sheet visible={mode === 'set'} title={target?.title ?? ''} message={problem ?? target?.message} onClose={close}>
        {/* One question here, how well it is known; everything else is behind More (owner: the sheet was too busy). */}
        {hifz
          ? CHOICES.map((choice) => <Choice key={choice.key} label={choice.label} danger={choice.key === 'none'} disabled={busy} onPress={() => void choose(choice)} />)
          : null}
        {target ? (
          <View style={styles.quick}>
            {hifz ? <Button kind="outline" small label="Recite now" disabled={busy} onPress={() => void reciteIt()} style={styles.flex} /> : null}
            <Button kind="outline" small symbol="ellipsis" label="More" disabled={busy} onPress={() => void more()} style={styles.flex} />
          </View>
        ) : null}
      </Sheet>
      <Sheet visible={mode === 'log'} title={logKind === 'review' ? 'Reviewed today' : 'Memorized today'} message={problem ?? target?.title} onClose={close}>
        <Txt variant="micro" tone="muted" accessibilityRole="header">
          How did it go?
        </Txt>
        <RatingTiles value={null} onChange={(rating) => void logIt(rating)} size="compact" />
      </Sheet>
      <Sheet
        visible={mode === 'heart'}
        title={byHeartNow ? `Review ${target?.title ?? ''} again?` : `Know ${target?.title ?? ''} by heart?`}
        message={problem ?? (byHeartNow ? 'Back in your regular review.' : 'No review. One check a year.')}
        onClose={close}>
        {byHeartNow ? (
          <Choice label="Review this again" disabled={busy} onPress={() => void heartTo('again')} />
        ) : (
          <>
            {heartTarget(target) ? <Choice label="I know this by heart" disabled={busy} onPress={() => void heartTo(heartTarget(target)!)} /> : null}
            {target?.aside.unit === 'passage' && passagesIn(surahRange(surahOfAyah(target.range.start).n)).length > 1 ? (
              <Choice
                label={`All of ${surahs[surahOfAyah(target.range.start).n - 1].en}`}
                disabled={busy}
                onPress={() => void heartTo({ unit: 'surah', n: surahOfAyah(target.range.start).n })}
              />
            ) : null}
          </>
        )}
      </Sheet>
      <Sheet visible={mode === 'aside'} title={`Set aside ${target?.title ?? ''}`} message={problem ?? (target && asideWarning(target.aside, purposeOf(target)) ? 'This is already slipping.' : undefined)} onClose={close}>
        {ASIDE_DAYS.map((option) => (
          <Choice key={option.label} label={option.label} disabled={busy} onPress={() => void putAside(purposeOf(target), option.days)} />
        ))}
      </Sheet>
    </SafeAreaView>
  );
}

/**
 * The by-heart mark on a node: a gold star on a white disc at the platform's
 * shoulder, drawn in code until the owner supplies a by-heart platform.
 */
function HeartBadge({ size, node }: { size: number; node: number }) {
  const edges = useLines();
  // Measured from the platform's foot, so Hudhud standing on it never covers the mark.
  return (
    <View pointerEvents="none" style={[[styles.badge, { borderColor: edges.hue.gold.deep }], { width: size, height: size, borderRadius: size / 2, bottom: node * 0.5, right: 0 }]}>
      <SymbolView accessible={false} name="star.fill" size={Math.round(size * 0.6)} tintColor={hue.gold.base} />
    </View>
  );
}

/** A passage opens in the mushaf on the page its first ayah begins on (as Today's "Open in mushaf"). */
function openInMushaf(range: AyahRange) {
  router.push({ pathname: '/mushaf', params: { page: String(qcfPageOf(range.start)), active: String(range.start) } });
}

function RoundButton({ symbol, label, onPress }: { symbol: 'slider.horizontal.3' | 'moon.zzz' | 'star' | 'star.fill'; label: string; onPress: () => void }) {
  const lines = useLines();
  return (
    <Lipped
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        feel.select();
        onPress();
      }}
      face={color.raised}
      edge={color.hairline}
      depth={3}
      faceStyle={[styles.round, { borderColor: lines.hairline }]}>
      <SymbolView accessible={false} name={symbol} size={icon.m} weight="semibold" tintColor={color.text} />
    </Lipped>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  flex: { flex: 1 },
  content: { paddingHorizontal: margin.screen, gap: space.s },
  head: { alignItems: 'center', gap: space.s, paddingHorizontal: space.l, marginBottom: space.l },
  headActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.s },
  banner: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.s, marginTop: space.l, marginBottom: space.s },
  bannerRule: { flex: 1, height: StyleSheet.hairlineWidth },
  quarter: { marginVertical: space.s },
  surah: { marginVertical: space.s },
  nodeRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center' },
  node: { alignItems: 'center', justifyContent: 'flex-end' },
  nodeLabel: { position: 'absolute', left: '50%', bottom: space.l, width: 150 },
  nodeLabelLeft: { left: undefined, right: '50%', marginLeft: 0, alignItems: 'flex-end' },
  nodeText: { fontFamily: face.bold },
  readingLine: { fontFamily: face.bold },
  friendsHere: { marginTop: 2 },
  dock: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: margin.screen, paddingBottom: space.xxl },
  dockCard: {
    backgroundColor: color.raised,
    borderRadius: radius.panel,
    borderWidth: outline,
    padding: space.l,
    paddingTop: space.xl,
    gap: space.xs,
    shadowColor: color.shadowSoft,
    shadowOpacity: 0.12,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 6 },
  },
  dockLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs },
  shrink: { flexShrink: 1 },
  dockActions: { flexDirection: 'row', alignItems: 'center', gap: space.m, marginTop: space.m },
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  note: { marginBottom: space.s },
  badge: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.raised,
    borderWidth: outline,
  },
  round: { width: control.field, height: control.field, borderRadius: radius.full, borderWidth: outline, alignItems: 'center', justifyContent: 'center' },
});
