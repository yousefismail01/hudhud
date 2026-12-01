/**
 * A surah's introduction, from holding its title in the mushaf (ui/mushaf-page.tsx): the owner's frame with its
 * name, its English name and meaning, where it was revealed and its ayahs, then the introduction (its name,
 * period of revelation, theme and topics) from QUL's surah info (Tafhim al-Qur'an, Sayyid Abul A'la Maududi;
 * scripts/build-surah-info.py), drawn from blocks: nothing is parsed here. A sheet over the reader with its own
 * Close. `surah`: 1–114.
 */
import { useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MEDINAN, surahs } from '@/data/quran';
import { router } from '@/lib/router';
import { ModalHeader } from '@/ui/header';
import { SurahFrame } from '@/ui/surah-frame';
import { color, margin, space } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

type Run = [string, 0 | 1 | 2 | 3];
type Block = ['h', string] | ['p' | 'li', Run[]];
type Info = Record<string, { short: string; blocks: Block[] }>;

/** Read when first asked: the whole set is about 900 KB. */
let info: Info | null = null;
const infoOf = (n: number) => (info ??= require('@/data/surah-info.json') as Info)[String(n)] ?? null;

const STYLE = [undefined, { fontFamily: face.bold }, { fontStyle: 'italic' as const }, { fontFamily: face.bold, fontStyle: 'italic' as const }];

export default function SurahInfoScreen() {
  const params = useLocalSearchParams<{ surah?: string }>();
  const asked = Number(params.surah);
  const n = Number.isInteger(asked) && asked >= 1 && asked <= 114 ? asked : 1;
  const s = surahs[n - 1];
  const { width } = useWindowDimensions();
  const intro = useMemo(() => infoOf(n), [n]);
  let item = 0;
  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ModalHeader title="About this surah" onClose={() => router.back()} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <SurahFrame surah={n} width={width - margin.screen * 2} height={Math.round((width - margin.screen * 2) / 7)} />
        <View style={styles.names}>
          <Txt variant="title" center>
            {s.en}
          </Txt>
          <Txt variant="caption" center>
            {[s.meaning && s.meaning !== s.en ? s.meaning : null, MEDINAN.has(n) ? 'Medinan' : 'Meccan', `${s.ayahs} ${s.ayahs === 1 ? 'ayah' : 'ayahs'}`].filter(Boolean).join(' · ')}
          </Txt>
        </View>
        {intro ? (
          intro.blocks.map((block, i) => {
            if (block[0] === 'h') {
              item = 0;
              return (
                <Txt key={i} variant="voice" accessibilityRole="header" style={styles.heading}>
                  {block[1]}
                </Txt>
              );
            }
            const runs = block[1].map(([text, style], j) => (
              <Text key={j} style={STYLE[style]}>
                {text}
              </Text>
            ));
            if (block[0] === 'li') {
              item += 1;
              return (
                <View key={i} style={styles.item}>
                  <Txt variant="body" tone="muted" style={styles.itemNumber}>
                    {item}.
                  </Txt>
                  <Txt variant="body" style={styles.flex}>
                    {runs}
                  </Txt>
                </View>
              );
            }
            item = 0;
            return (
              <Txt key={i} variant="body">
                {runs}
              </Txt>
            );
          })
        ) : (
          <Txt variant="body" tone="muted" center>
            No introduction for this surah.
          </Txt>
        )}
        <Txt variant="caption" center style={styles.source}>
          From Tafhim al-Qur&apos;an (Sayyid Abul A&apos;la Maududi).
        </Txt>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxxl, gap: space.m },
  names: { gap: space.xxs, marginBottom: space.s },
  heading: { fontFamily: face.bold, marginTop: space.m },
  item: { flexDirection: 'row', gap: space.s },
  itemNumber: { minWidth: 22 },
  flex: { flex: 1 },
  source: { marginTop: space.xl },
});
