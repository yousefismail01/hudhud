/**
 * The Quran tab: the mushaf's home. "Continue" opens the reader where it was left; under it the contents
 * (Surah, Juz) and the reciter's saved and marked ayahs. A surah row opens the mushaf at its first page
 * and carries a small ring for how much of it is memorized (sections kept, lib/outline `surahCounts`); a
 * juz row opens that juz's sections (app/juz/[juz].tsx), or the mushaf for a reading-only reciter.
 * Editing what is memorized and logging a session are in the ⋯ menu, for anyone doing hifz.
 */
import { useFocusEffect, useScrollToTop } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { type ReactNode, useCallback, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { SegmentedControl } from '@/ui/controls';
import { TabInset } from '@/constants/theme';
import { ayahRef, juzOfAyah, MEDINAN, surahs, TOTAL_JUZ } from '@/data/quran';
import { type HighlightColor } from '@/lib/marks';
import { lastPage } from '@/lib/mushaf-place';
import { weakSectionsByJuz } from '@/lib/forecast';
import { juzCounts, surahCounts } from '@/lib/outline';
import { qcfJuzPage, qcfPageOf, qcfPlaceOf, qcfSurahPage } from '@/lib/qcf';
import { router } from '@/lib/router';
import { goalFor, goalRowSpoken, goalRowWord } from '@/lib/goal-words';
import { showsQuranActions } from '@/lib/shown';
import { dayKey } from '@/lib/strength';
import { sharePercent } from '@/lib/khatm';
import { useProgress, useSettings, useStore, useToday } from '@/state/store';
import { actionMenu } from '@/ui/action-menu';
import { feel, IconButton, Lipped } from '@/ui/core';
import { color, hue, icon, margin, radius, readHue, space, stroke, useLines, usePalette, opacity } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

type Shown = 'surah' | 'juz' | 'saved' | 'marked';

type Row = { key: string; number: number | null; title: string; detail: string; /** The detail as VoiceOver says it, when it differs (a goal's day in full). */ spoken?: string; page: number; share: number | null; dot?: HighlightColor; onPress: () => void; hint?: string; /** Sections no longer solid (lib/forecast `weakSectionsByJuz`); shown only when some are. */ weak?: number };

const openPage = (page: number) => router.push({ pathname: '/mushaf', params: { page: String(page) } });

export default function QuranScreen() {
  const { snapshot, khatm, now } = useProgress();
  const { settings } = useSettings();
  const { marks } = useStore();
  // A dated goal on exactly this surah or juz is said in its row (lib/goal-words): its day, in the row's own line.
  const { goals } = useToday();
  const today = dayKey(now);
  const hifz = showsQuranActions(settings.hifz);
  const [shown, setShown] = useState<Shown>('surah');
  // Where the reader was left, read again each time the tab comes into view.
  const [left, setLeft] = useState<number | null>(() => lastPage());
  useFocusEffect(useCallback(() => setLeft(lastPage()), []));

  const surahRows = useMemo<Row[]>(
    () =>
      surahs.map((s) => {
        const { kept, total } = surahCounts(snapshot, s.n);
        const page = qcfSurahPage(s.n);
        const goal = hifz ? goalFor(goals, 'surah', s.n) : null;
        const detail = `${s.ayahs} ayahs · ${MEDINAN.has(s.n) ? 'Medinan' : 'Meccan'}`;
        return {
          key: `s${s.n}`,
          number: s.n,
          title: s.en,
          // With a goal its day takes the place of where it was revealed: one line, never cut short.
          detail: goal ? `${s.ayahs} ayahs · ${goalRowWord(goal, today)}` : detail,
          ...(goal ? { spoken: `${detail}. ${goalRowSpoken(goal, today)}` } : {}),
          page,
          share: hifz ? kept / total : null,
          onPress: () => openPage(page),
        };
      }),
    [snapshot, hifz, goals, today],
  );
  // Sections no longer solid, by juz (Q-057: weak material was reachable only from Week ahead and Weekly insights).
  const weakByJuz = useMemo(() => (hifz ? weakSectionsByJuz(snapshot, now) : null), [hifz, snapshot, now]);
  const juzRows = useMemo<Row[]>(
    () =>
      Array.from({ length: TOTAL_JUZ }, (_, i) => {
        const juz = i + 1;
        const page = qcfJuzPage(juz);
        const { kept, total } = juzCounts(snapshot, juz).passages;
        const reading = !!khatm.current && juzOfAyah(khatm.current.position) === juz;
        const goal = hifz ? goalFor(goals, 'juz', juz) : null;
        const detail = `${surahs[qcfPlaceOf(page).surah - 1].en}${hifz ? ` · ${kept}/${total} sections` : ''}${reading ? ' · reading' : ''}`;
        return {
          key: `j${juz}`,
          number: juz,
          title: `Juz ${juz}`,
          // With a goal its day takes the place of the surah it opens with (one line, never cut short), and the count is the goal's own, which is never all until it is met.
          detail: goal ? `${goal.count.kept}/${goal.count.total} sections · ${goalRowWord(goal, today)}${reading ? ' · reading' : ''}` : detail,
          ...(goal ? { spoken: `${detail}. ${goalRowSpoken(goal, today)}` } : {}),
          page,
          share: hifz ? kept / total : null,
          onPress: () => (hifz ? router.push({ pathname: '/juz/[juz]', params: { juz: String(juz) } }) : openPage(page)),
          hint: hifz ? 'Opens its sections' : undefined,
          weak: weakByJuz?.[i] ?? 0,
        };
      }),
    [snapshot, hifz, khatm, goals, today, weakByJuz],
  );
  const markRows = (list: readonly { ayah: number; color?: HighlightColor }[]): Row[] =>
    list.map((m) => {
      const { surah, ayah } = ayahRef(m.ayah);
      const page = qcfPageOf(m.ayah);
      return { key: `m${m.ayah}`, number: null, title: `${surah.en} ${ayah}`, detail: `Juz ${juzOfAyah(m.ayah)}`, page, share: null, dot: m.color, onPress: () => openPage(page) };
    });

  const rows = shown === 'surah' ? surahRows : shown === 'juz' ? juzRows : shown === 'saved' ? markRows(marks.bookmarks) : markRows(marks.highlights);

  const more = async () => {
    const picked = await actionMenu([
      { key: 'memorized', label: 'What you’ve memorized' },
      { key: 'log', label: 'Log a session' },
    ]);
    if (picked === 'memorized') router.push('/memorized');
    else if (picked === 'log') router.push('/log-session');
  };

  // The tab pressed again while in front: back to the top.
  const list = useRef<FlatList<(typeof rows)[number]>>(null);
  useScrollToTop(list);

  const head = (
    <View style={styles.head}>
      <View style={styles.titleRow}>
        <Txt variant="title" accessibilityRole="header" style={styles.flex}>
          Quran
        </Txt>
        {hifz ? <IconButton symbol="ellipsis" label="More" onPress={() => void more()} /> : null}
      </View>
      <Continue page={left} />
      <SegmentedControl
        accessibilityLabel="Show"
        value={shown}
        onChange={setShown}
        options={[
          { value: 'surah', label: 'Surah' },
          { value: 'juz', label: 'Juz' },
          { value: 'saved', label: 'Saved' },
          { value: 'marked', label: 'Marked' },
        ]}
      />
    </View>
  );

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <FlatList
        ref={list}
        data={rows}
        keyExtractor={(r) => r.key}
        ListHeaderComponent={head}
        ListEmptyComponent={<Empty>{shown === 'saved' ? 'Hold an ayah in the mushaf to save it.' : 'Hold an ayah in the mushaf to mark it.'}</Empty>}
        ItemSeparatorComponent={Rule}
        initialNumToRender={16}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        renderItem={({ item }) => <ContentsRow row={item} />}
      />
    </SafeAreaView>
  );
}

/** Opens the mushaf where it was left, or at the start. */
function Continue({ page }: { page: number | null }) {
  const place = qcfPlaceOf(page ?? 1);
  return (
    <Lipped
      accessibilityRole="button"
      accessibilityLabel={page ? `Continue reading, ${surahs[place.surah - 1].en}, page ${page}` : 'Open the mushaf'}
      onPress={() => {
        feel.press();
        router.push({ pathname: '/mushaf', params: page ? { page: String(page) } : {} });
      }}
      face={hue[readHue].wash}
      edge={hue[readHue].base}
      depth={3}
      round={radius.tile}
      faceStyle={styles.continue}>
      <SymbolView accessible={false} name="book.fill" size={icon.xl} tintColor={hue[readHue].text} />
      <View style={styles.flex}>
        <Txt variant="micro" tone={readHue}>
          {page ? 'Continue' : 'Open the mushaf'}
        </Txt>
        <Txt variant="label" style={styles.bold} numberOfLines={1}>
          {surahs[place.surah - 1].en}
        </Txt>
        <Txt variant="caption">
          Page {page ?? 1} · Juz {place.juz}
        </Txt>
      </View>
      <SymbolView accessible={false} name="chevron.right" size={icon.s} tintColor={hue[readHue].text} />
    </Lipped>
  );
}

function ContentsRow({ row }: { row: Row }) {
  const lines = useLines();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${row.title}, ${row.spoken ?? row.detail}, page ${row.page}${row.share !== null ? `, ${sharePercent(row.share, row.share >= 1)}% memorized` : ''}${row.weak ? `, ${weakWord(row.weak)}` : ''}`}
      accessibilityHint={row.hint}
      onPress={() => {
        feel.select();
        row.onPress();
      }}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      {row.number !== null ? (
        <View style={[styles.badge, { borderColor: lines.hairline }]}>
          <Txt variant="caption" tone="text" style={styles.badgeText}>
            {row.number}
          </Txt>
        </View>
      ) : (
        <View style={[styles.badge, { borderColor: lines.hairline }, row.dot && { backgroundColor: hue[row.dot].wash, borderColor: lines.hue[row.dot].base }]}>
          <SymbolView accessible={false} name={row.dot ? 'highlighter' : 'bookmark.fill'} size={icon.s} tintColor={row.dot ? hue[row.dot].text : color.text} />
        </View>
      )}
      <View style={styles.flex}>
        <Txt variant="label" style={styles.bold} numberOfLines={1}>
          {row.title}
        </Txt>
        <Txt variant="caption" numberOfLines={1}>
          {row.detail}
        </Txt>
      </View>
      {row.weak ? (
        <View style={[styles.weak, { backgroundColor: hue.sand.wash }]} accessible={false}>
          <SymbolView accessible={false} name="exclamationmark" size={icon.xs} weight="bold" tintColor={hue.sand.text} />
          <Txt variant="small" tone="sand" style={styles.weakCount}>
            {row.weak}
          </Txt>
        </View>
      ) : null}
      {row.share !== null ? <Ring share={row.share} /> : null}
      <Txt variant="caption" style={styles.page}>
        {row.page}
      </Txt>
    </Pressable>
  );
}

/** "2 sections need attention", for VoiceOver: what the sand mark beside a juz says. */
const weakWord = (n: number) => `${n} ${n === 1 ? 'section needs' : 'sections need'} attention`;

/** How much is memorized: an empty ring, a part, or full. */
function Ring({ share }: { share: number }) {
  const p = usePalette();
  const r = 8;
  const c = 2 * Math.PI * r;
  return (
    <Svg width={22} height={22} accessible={false}>
      <Circle cx={11} cy={11} r={r} stroke={p.color.hairline} strokeWidth={3} fill="none" />
      {share > 0 ? (
        <Circle cx={11} cy={11} r={r} stroke={p.hue.emerald.base} strokeWidth={3} fill="none" strokeDasharray={`${c * share} ${c}`} strokeLinecap="round" transform="rotate(-90 11 11)" />
      ) : null}
    </Svg>
  );
}

function Rule() {
  return <View style={styles.rule} />;
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <Txt variant="caption" center style={styles.empty}>
      {children}
    </Txt>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: TabInset + space.xl },
  head: { gap: space.m, paddingTop: space.s, paddingBottom: space.s },
  titleRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  flex: { flex: 1 },
  bold: { fontFamily: face.bold },
  continue: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.l, paddingVertical: space.m },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m },
  pressed: { opacity: opacity.pressedFace },
  badge: { width: 34, height: 34, borderRadius: radius.full, borderWidth: stroke.chosen, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontFamily: face.bold, fontVariant: ['tabular-nums'] },
  weak: { flexDirection: 'row', alignItems: 'center', gap: space.xxs, paddingHorizontal: space.s, paddingVertical: space.xxs, borderRadius: radius.full },
  weakCount: { fontFamily: face.bold, fontVariant: ['tabular-nums'] },
  page: { minWidth: 30, textAlign: 'right', fontVariant: ['tabular-nums'] },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: color.hairline, marginLeft: 34 + space.m },
  empty: { paddingVertical: space.xl },
});
