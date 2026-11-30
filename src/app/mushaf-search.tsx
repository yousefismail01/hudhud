/**
 * Search in the mushaf (lib/mushaf-search.ts): a reference, a surah's name, Arabic words, or words of the
 * chosen translation. A result opens the reader at its page (replacing this screen).
 */
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ayahRef } from '@/data/quran';
import { searchMushaf } from '@/lib/mushaf-search';
import { readerPrefs } from '@/lib/mushaf-place';
import { qcfPageOf } from '@/lib/qcf';
import { allAyahText } from '@/lib/quran-text';
import { router } from '@/lib/router';
import { useTranslation } from '@/lib/translation-files';
import { feel, NavBar } from '@/ui/core';
import { color, margin, radius, space } from '@/ui/tokens';
import { ARABIC, Txt } from '@/ui/type';

export default function MushafSearchScreen() {
  const [query, setQuery] = useState('');
  const [translationId] = useState(() => readerPrefs().translation);
  const translation = useTranslation(translationId, true);
  const texts = translation.state === 'ready' ? translation.texts : null;
  const hits = useMemo(() => searchMushaf(query, allAyahText(), texts), [query, texts]);
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <NavBar title="Search" close onBack={() => router.back()} />
      <View style={styles.field}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="2:255, Al-Mulk, a word…"
          placeholderTextColor={color.faint}
          autoFocus
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
          accessibilityLabel="Search the Quran"
          style={styles.input}
        />
      </View>
      <FlatList
        data={hits}
        keyExtractor={(h) => `${h.kind}${h.ayah}`}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.list}
        ListEmptyComponent={query.trim() ? <Txt variant="caption" center style={styles.empty}>Nothing found.</Txt> : undefined}
        renderItem={({ item }) => {
          const { surah, ayah } = ayahRef(item.ayah);
          const page = qcfPageOf(item.ayah);
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${surah.en} ${ayah}, page ${page}`}
              onPress={() => {
                feel.select();
                router.replace({ pathname: '/mushaf', params: { page: String(page) } });
              }}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
              <Txt variant="label" style={styles.bold}>
                {surah.en} {surah.n}:{ayah} <Txt variant="caption">· page {page}</Txt>
              </Txt>
              <Txt variant={item.kind === 'arabic' || item.kind === 'reference' ? 'body' : 'caption'} numberOfLines={2} style={item.kind === 'arabic' || item.kind === 'reference' ? styles.arabic : undefined}>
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
  input: { minHeight: 48, borderRadius: radius.tile, paddingHorizontal: space.l, backgroundColor: color.raised, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: color.hairline, color: color.text, fontSize: 17 },
  list: { paddingHorizontal: margin.screen, paddingBottom: space.xl * 2 },
  row: { paddingVertical: space.m, gap: space.xs, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.hairline },
  pressed: { opacity: 0.6 },
  bold: { fontFamily: 'HankenGrotesk_700Bold' },
  arabic: { fontFamily: ARABIC, fontSize: 20, lineHeight: 36, textAlign: 'right', writingDirection: 'rtl' },
  empty: { paddingVertical: space.xl },
});
