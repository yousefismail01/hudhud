/**
 * The mushaf's index: the 114 surahs or the 30 juz, each with the page it begins on. Choosing one goes
 * back to the reader at that page (replacing this screen, so Back leaves the mushaf).
 */
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Segmented } from '@/components/onboarding-parts';
import { surahs, TOTAL_JUZ } from '@/data/quran';
import { qcfJuzPage, qcfPlaceOf, qcfSurahPage, readPage } from '@/lib/qcf';
import { router } from '@/lib/router';
import { feel, NavBar } from '@/ui/core';
import { hasSurahNameArt, SurahNameArt } from '@/ui/surah-name-art';
import { color, hue, margin, space, useScheme } from '@/ui/tokens';
import { Txt } from '@/ui/type';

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
  const open = (page: number) => {
    feel.select();
    router.replace({ pathname: '/mushaf', params: { page: String(page) } });
  };
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <NavBar title="Index" close onBack={() => router.back()} />
      <View style={styles.pick}>
        <Segmented
          label="List by"
          value={by}
          onPick={setBy}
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
        initialNumToRender={20}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={() => <View style={styles.rule} />}
        renderItem={({ item }) => {
          const on = item.number === current;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${item.name}, page ${item.page}`}
              onPress={() => open(item.page)}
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
              {by === 'surah' && hasSurahNameArt(surahs[item.number - 1]) ? (
                <SurahNameArt surah={item.number} size={NAME_ART} color={on ? hue.emerald.text : color.text} />
              ) : item.arabic ? (
                <Txt variant="arabic" tone="muted" numberOfLines={1}>
                  {item.arabic}
                </Txt>
              ) : null}
            </Pressable>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  pick: { paddingHorizontal: margin.screen, paddingBottom: space.s },
  list: { paddingHorizontal: margin.screen, paddingBottom: space.xl },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m },
  pressed: { opacity: 0.6 },
  number: { width: 32, textAlign: 'center', fontVariant: ['tabular-nums'] },
  words: { flex: 1, gap: 2 },
  bold: { fontFamily: 'HankenGrotesk_700Bold' },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: color.hairline, marginLeft: 32 + space.m },
});
