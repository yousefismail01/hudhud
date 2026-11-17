/**
 * Review gallery for the app's Arabic: not linked from the app.
 * Open in development at hudhud:///dev/arabic, or in Expo Go at
 * exp://127.0.0.1:<port>/--/dev/arabic. `?show=headers|rows|fonts|parts|marks` (and `&from=<n>` to start
 * the headers or the fonts further down)
 * shows one section only.
 */
import { useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { FlatList, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { surahs, type Surah } from '@/data/quran';
import { surahTitle } from '@/lib/arabic';
import { NavBar } from '@/ui/core';
import { AyahMark, SurahHeader, SurahName } from '@/ui/surah';
import { color, hue, margin } from '@/ui/tokens';
import { ARABIC, ARABIC_TITLE, Txt } from '@/ui/type';

/**
 * The faces in use beside the system fallback. The full comparison of
 * candidates (Amiri Quran, Scheherazade New, Noto Naskh Arabic, Katibeh,
 * Layla Thuluth, Aref Ruqaa) is docs/reference-build/arabic-fonts.jpg; those
 * files are not bundled. See assets/fonts/ARABIC_FONTS.md.
 */
const CANDIDATES: { family: string; label: string }[] = [
  { family: ARABIC_TITLE, label: 'Titles: Amiri Bold' },
  { family: ARABIC, label: 'Running: Amiri' },
  { family: 'Geeza Pro', label: 'iOS system (Geeza Pro)' },
];
const SAMPLE = [63, 65, 84, 50];

type Show = 'all' | 'headers' | 'rows' | 'fonts' | 'parts' | 'marks';

export default function ArabicGallery() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ show?: Show; from?: string; compact?: string }>();
  const show: Show = params.show ?? 'all';
  const from = Math.max(1, Math.min(114, Number(params.from ?? 1) || 1));

  const top = (
    <View style={{ paddingTop: insets.top }}>
      <NavBar title="Arabic" onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
    </View>
  );

  if (show === 'headers') {
    return (
      <FlatList
        style={styles.page}
        data={surahs.slice(from - 1)}
        keyExtractor={(s) => String(s.n)}
        ListHeaderComponent={top}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}
        renderItem={({ item }) => (
          <SurahHeader surah={item} details={!params.compact} style={params.compact ? styles.compactGap : styles.headerGap} />
        )}
      />
    );
  }

  return (
    <ScrollView style={styles.page} contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}>
      {top}
      {show === 'all' || show === 'parts' ? <Parts /> : null}
      {show === 'all' || show === 'marks' ? <Marks /> : null}
      {show === 'all' || show === 'rows' ? <Rows sizes={from === 1} /> : null}
      {show === 'all' || show === 'fonts' ? <Fonts from={from} /> : null}
      {show === 'all' ? (
        <>
          <Txt variant="micro" tone="muted" style={styles.section}>
            All 114 headers
          </Txt>
          {surahs.map((s) => (
            <SurahHeader key={s.n} surah={s} style={styles.headerGap} />
          ))}
        </>
      ) : null}
    </ScrollView>
  );
}

function Parts() {
  return (
    <View>
      <Txt variant="micro" tone="muted" style={styles.section}>
        SurahHeader at three widths
      </Txt>
      <SurahHeader surah={2} />
      <View style={[styles.rowWrap, { marginTop: 20 }]}>
        <View style={{ width: 230 }}>
          <SurahHeader surah={63} details={false} />
        </View>
        <View style={{ width: 100 }}>
          <SurahHeader surah={50} details={false} prefix={false} tone="gold" />
        </View>
      </View>
      <View style={{ width: 180, marginTop: 20 }}>
        <SurahHeader surah={112} tone="coral" />
      </View>
    </View>
  );
}

function Marks() {
  return (
    <View>
      <Txt variant="micro" tone="muted" style={styles.section}>
        On the Lock in canvas
      </Txt>
      <View style={styles.night}>
        <SurahHeader surah={36} night />
        <View style={[styles.rowWrap, { marginTop: 16 }]}>
          <AyahMark n={7} night />
          <AyahMark n={83} night />
          <AyahMark n={286} night size={36} />
          <SurahName surah={36} size="label" tone="nightText" />
        </View>
      </View>
      <Txt variant="micro" tone="muted" style={styles.section}>
        AyahMark
      </Txt>
      <View style={styles.rowWrap}>
        <AyahMark n={1} size={24} />
        <AyahMark n={5} />
        <AyahMark n={42} />
        <AyahMark n={255} size={36} />
        <AyahMark n={286} size={44} tone="emerald" />
        <AyahMark n={7} digits="western" />
        <AyahMark n={255} digits="western" size={36} tone="blue" />
      </View>
      <View style={[styles.rowWrap, { marginTop: 12 }]}>
        <Txt variant="label">Al-Baqara 2:255</Txt>
        <AyahMark n={255} digits="western" size={32} />
        <Txt variant="label">Ayat al-Kursi</Txt>
      </View>
    </View>
  );
}

const ROW_SURAHS = [1, 2, 3, 20, 50, 47, 63, 65, 84, 112, 114];

function Rows({ sizes }: { sizes: boolean }) {
  return (
    <View>
      <Txt variant="micro" tone="muted" style={styles.section}>
        SurahName beside Latin
      </Txt>
      {(sizes ? (['title', 'voice', 'label', 'caption'] as const) : []).map((size) => (
        <View key={size} style={styles.sizeRow}>
          <Txt variant={size} style={styles.grow}>
            Al-Ikhlaas ({size})
          </Txt>
          <SurahName surah={112} size={size} />
        </View>
      ))}
      <View style={styles.card}>
        {ROW_SURAHS.map((n, i) => (
          <Row key={n} surah={surahs[n - 1]} first={i === 0} />
        ))}
      </View>
      <View style={[styles.sizeRow, { marginTop: 12 }]}>
        <Txt variant="label" style={styles.grow}>
          As a title in a row
        </Txt>
        <SurahName surah={84} prefix size="label" tone="emerald" />
      </View>
      <View style={styles.sizeRow}>
        <Txt variant="body" style={styles.grow}>
          {'Txt variant="arabic", unchanged call sites'}
        </Txt>
        <Txt variant="arabic">الأنعام</Txt>
      </View>
    </View>
  );
}

function Row({ surah, first }: { surah: Surah; first: boolean }) {
  return (
    <View style={[styles.row, !first && styles.rowLine]}>
      <Txt variant="caption" style={styles.num}>
        {surah.n}
      </Txt>
      <View style={styles.grow}>
        <Txt variant="label">{surah.en}</Txt>
        <Txt variant="caption">
          {surah.meaning} · {surah.ayahs} ayahs
        </Txt>
      </View>
      <SurahName surah={surah} />
    </View>
  );
}

function Fonts({ from }: { from: number }) {
  return (
    <View>
      <Txt variant="micro" tone="muted" style={styles.section}>
        Faces
      </Txt>
      {CANDIDATES.slice(from - 1).map((c) => (
        <View key={c.family} style={styles.fontBlock}>
          <Txt variant="caption" tone="muted">
            {c.label}
          </Txt>
          <Text style={[styles.fontSample, { fontFamily: c.family }]}>
            {surahTitle(surahs[111])}
            {'   '}
            {surahs[2].ar}
          </Text>
          <Text style={[styles.fontSample, { fontFamily: c.family }]}>{SAMPLE.map((n) => surahs[n - 1].ar).join('   ')}</Text>
        </View>
      ))}
      <Txt variant="caption" tone="muted" style={{ marginTop: 8 }}>
        In use: titles {ARABIC_TITLE}, running {ARABIC}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.canvas },
  list: { paddingHorizontal: margin.screen },
  section: { marginTop: 28, marginBottom: 12 },
  headerGap: { marginBottom: 22 },
  compactGap: { marginBottom: 12 },
  rowWrap: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  night: { backgroundColor: color.night, borderRadius: 24, padding: 16 },
  sizeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 2 },
  grow: { flex: 1 },
  card: { marginTop: 12, borderWidth: 2, borderColor: color.hairline, borderRadius: 18, paddingHorizontal: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  rowLine: { borderTopWidth: 1, borderTopColor: color.hairline },
  num: { width: 24, color: hue.emerald.text },
  fontBlock: { borderTopWidth: 1, borderTopColor: color.hairline, paddingTop: 4 },
  fontSample: { fontSize: 20, lineHeight: 36, color: color.text, writingDirection: 'rtl', textAlign: 'right' },
});
