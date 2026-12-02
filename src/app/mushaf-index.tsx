/**
 * The mushaf's index: the 114 surahs or the 30 juz, each with the page it begins on. Choosing one goes
 * back to the reader at that page (replacing this screen, so Back leaves the mushaf).
 *
 * Quick to open (owner, 2026-12-01): a short slide in (app/_layout), a first screenful of rows only, the rest drawn
 * after, each row drawn once (`Row`, memoised).
 */
import { useLocalSearchParams } from 'expo-router';

import { choosePlace } from '@/lib/mushaf-place';
import { memo, useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SegmentedControl } from '@/ui/controls';
import { surahs, TOTAL_JUZ } from '@/data/quran';
import { qcfJuzPage, qcfPlaceOf, qcfSurahPage, readPage } from '@/lib/qcf';
import { router } from '@/lib/router';
import { feel, NavBar } from '@/ui/core';
import { hasSurahNameArt, SurahNameArt } from '@/ui/surah-name-art';
import { color, hue, margin, opacity, space, useLines, useScheme } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/** The calligraphic names' height in a row. */
const NAME_ART = 30;

type Entry = { key: string; number: number; name: string; detail: string; arabic?: string; page: number };

const SURAHS: Entry[] = surahs.map((s) => ({ key: `s${s.n}`, number: s.n, name: s.en, detail: `${s.ayahs} ayahs`, arabic: s.ar, page: qcfSurahPage(s.n) }));
const JUZ: Entry[] = Array.from({ length: TOTAL_JUZ }, (_, i) => {
  const page = qcfJuzPage(i + 1);
  return { key: `j${i + 1}`, number: i + 1, name: `Juz ${i + 1}`, detail: surahs[qcfPlaceOf(page).surah - 1].en, page };
});

export default function MushafIndexScreen() {
  const params = useLocalSearchParams<{ page?: string }>();
  const here = readPage(params.page);
  const [by, setBy] = useState<'surah' | 'juz'>('surah');
  const scheme = useScheme();
  const list = by === 'surah' ? SURAHS : JUZ;
  // The surah or juz in view in the reader, marked.
  const current = here ? (by === 'surah' ? qcfPlaceOf(here).surah : qcfPlaceOf(here).juz) : null;
  const open = useCallback((page: number) => {
    feel.select();
    // The reader under this index goes to the page; only an index opened by itself opens a reader.
    if (choosePlace({ page })) router.back();
    else router.replace({ pathname: '/mushaf', params: { page: String(page) } });
  }, []);
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <NavBar title="Index" close onBack={() => router.back()} />
      <View style={styles.pick}>
        <SegmentedControl
          accessibilityLabel="List by"
          value={by}
          onChange={setBy}
          options={[
            { value: 'surah', label: 'Surah' },
            { value: 'juz', label: 'Juz' },
          ]}
        />
      </View>
      {/* The scroll bar shows (owner's request); on iOS it can be held and dragged to move through the list fast. */}
      <FlatList
        showsVerticalScrollIndicator
        indicatorStyle={scheme === 'dark' ? 'white' : 'black'}
        data={list}
        keyExtractor={(e) => e.key}
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={9}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={Rule}
        renderItem={({ item }) => <Row item={item} on={item.number === current} art={by === 'surah'} onOpen={open} />}
      />
    </SafeAreaView>
  );
}

/**
 * The hairline between rows, inset past the number column. Not rows.tsx `Rule` (full width with space above and
 * below, between groups of settings) nor a GroupedList (a raised card): this list sits on the page.
 */
const Rule = () => <View style={[styles.rule, { backgroundColor: useLines().hairline }]} />;

/** One surah or juz; drawn again only when it is marked or unmarked. */
const Row = memo(function Row({ item, on, art, onOpen }: { item: Entry; on: boolean; art: boolean; onOpen: (page: number) => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={`${item.name}, page ${item.page}`}
      onPress={() => onOpen(item.page)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <Txt variant="label" tone={on ? 'emerald' : 'muted'} style={styles.number}>
        {item.number}
      </Txt>
      <View style={styles.words}>
        <Txt variant="label" tone={on ? 'emerald' : 'text'} style={styles.bold} numberOfLines={1}>
          {item.name}
        </Txt>
        <Txt variant="caption" numberOfLines={1}>
          {item.detail} · page {item.page}
        </Txt>
      </View>
      {/* The surah's calligraphic name (QUL's surah-name font) where the font has it, else the name in type. */}
      {art && hasSurahNameArt(surahs[item.number - 1]) ? (
        <SurahNameArt surah={item.number} size={NAME_ART} color={on ? hue.emerald.text : color.text} />
      ) : item.arabic ? (
        <Txt variant="arabic" tone="muted" numberOfLines={1}>
          {item.arabic}
        </Txt>
      ) : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  pick: { paddingHorizontal: margin.screen, paddingBottom: space.s },
  list: { paddingHorizontal: margin.screen, paddingBottom: space.xl },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m, minHeight: 48 },
  pressed: { opacity: opacity.pressedFace },
  number: { width: 32, textAlign: 'center', fontVariant: ['tabular-nums'] },
  words: { flex: 1, gap: space.xxs },
  bold: { fontFamily: face.bold },
  rule: { height: StyleSheet.hairlineWidth, marginLeft: 32 + space.m },
});
