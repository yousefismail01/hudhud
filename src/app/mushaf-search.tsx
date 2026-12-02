/**
 * Search in the mushaf (lib/mushaf-search.ts): a reference, a surah's name, Arabic words, or words of the
 * chosen translation. Before anything is typed it says what can be searched. A result opens the reader at its
 * page (replacing this screen) with the ayah found marked there a moment (`active`, app/mushaf.tsx).
 */
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ayahRef } from '@/data/quran';
import { searchMushaf } from '@/lib/mushaf-search';
import { choosePlace, readerPrefs } from '@/lib/mushaf-place';
import { qcfPageOf } from '@/lib/qcf';
import { allAyahText } from '@/lib/quran-text';
import { router } from '@/lib/router';
import { useTranslation } from '@/lib/translation-files';
import { feel, NavBar } from '@/ui/core';
import { SearchField } from '@/ui/fields';
import { color, margin, opacity, space, useLines } from '@/ui/tokens';
import { ARABIC, face, Txt } from '@/ui/type';

/** What a query can be, as lib/mushaf-search reads it: an example and what it finds. */
const KINDS = [
  { example: '2:255', finds: 'An ayah by surah and number', arabic: false },
  { example: 'Al-Mulk', finds: 'A surah by name', arabic: false },
  { example: 'رحمة', finds: 'Arabic words in the text', arabic: true },
] as const;

export default function MushafSearchScreen() {
  const [query, setQuery] = useState('');
  const [translationId] = useState(() => readerPrefs().translation);
  const translation = useTranslation(translationId, true);
  const texts = translation.state === 'ready' ? translation.texts : null;
  const hits = useMemo(() => searchMushaf(query, allAyahText(), texts), [query, texts]);
  const lines = useLines();
  const typed = query.trim().length > 0;
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <NavBar title="Search" close onBack={() => router.back()} />
      <View style={styles.field}>
        <SearchField value={query} onChange={setQuery} placeholder="2:255, Al-Mulk, a word…" label="Search the Quran" autoFocus />
      </View>
      <FlatList
        data={hits}
        keyExtractor={(h) => `${h.kind}${h.ayah}`}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          typed ? (
            <Txt variant="caption" center style={styles.empty}>
              Nothing found.
            </Txt>
          ) : (
            <View style={styles.hint}>
              <Txt variant="caption">You can search for</Txt>
              {KINDS.map((k) => (
                <View key={k.example} style={styles.hintRow}>
                  <Txt variant="label" style={[styles.example, k.arabic && styles.exampleArabic]}>
                    {k.example}
                  </Txt>
                  <Txt variant="caption" style={styles.grow}>
                    {k.finds}
                  </Txt>
                </View>
              ))}
              {texts ? (
                <View style={styles.hintRow}>
                  <Txt variant="label" style={styles.example}>
                    mercy
                  </Txt>
                  <Txt variant="caption" style={styles.grow}>
                    English words in the translation
                  </Txt>
                </View>
              ) : translationId ? (
                <Txt variant="caption">
                  {translation.state === 'loading' ? 'The translation is still loading: Arabic only for now.' : 'Arabic only for now.'}
                </Txt>
              ) : null}
            </View>
          )
        }
        renderItem={({ item }) => {
          const { surah, ayah } = ayahRef(item.ayah);
          const page = qcfPageOf(item.ayah);
          const arabic = item.kind === 'arabic' || item.kind === 'reference';
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${surah.en} ${ayah}, page ${page}`}
              onPress={() => {
                feel.select();
                if (choosePlace({ page, ayah: item.ayah })) router.back();
                else router.replace({ pathname: '/mushaf', params: { page: String(page), active: String(item.ayah) } });
              }}
              style={({ pressed }) => [styles.row, { borderBottomColor: lines.hairline }, pressed && styles.pressed]}>
              <Txt variant="label" style={styles.bold}>
                {surah.en} {surah.n}:{ayah} <Txt variant="caption">· page {page}</Txt>
              </Txt>
              <Txt variant={arabic ? 'arabic' : 'caption'} numberOfLines={arabic ? undefined : 2} accessibilityLanguage={arabic ? 'ar' : undefined} style={arabic ? styles.arabic : undefined}>
                {item.snippet}
              </Txt>
            </Pressable>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  field: { paddingHorizontal: margin.screen, paddingBottom: space.s },
  list: { paddingHorizontal: margin.screen, paddingBottom: space.xxxl },
  row: { minHeight: 48, paddingVertical: space.m, gap: space.xs, borderBottomWidth: StyleSheet.hairlineWidth },
  pressed: { opacity: opacity.pressedFace },
  bold: { fontFamily: face.bold },
  arabic: { textAlign: 'right' },
  empty: { paddingVertical: space.xl },
  hint: { paddingTop: space.l, gap: space.m },
  hintRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.m },
  example: { width: 96, fontFamily: face.semibold },
  exampleArabic: { fontFamily: ARABIC },
  grow: { flex: 1 },
});
