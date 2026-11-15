import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { surahs } from '@/data/quran';
import { DRAWN_SURAHS, Emblem, symbolOf } from '@/emblems/emblem';
import { emblemState, TIERS } from '@/emblems/tiers';
import { useTheme } from '@/hooks/use-theme';
import { useStore } from '@/state/store';

/** Every surah emblem: earned ones in colour with their tier, the rest as silhouettes. */
export default function CollectionScreen() {
  const theme = useTheme();
  const { surah: param } = useLocalSearchParams<{ surah?: string }>();
  const { snapshot, holds, now, settings } = useStore();

  const emblems = useMemo(() => {
    const order = settings.direction === 'end' ? [...DRAWN_SURAHS].reverse() : DRAWN_SURAHS;
    return order.map((surah) => emblemState(snapshot, holds, surah, now));
  }, [snapshot, holds, now, settings.direction]);
  const earned = emblems.filter((e) => e.earned);
  const initial = Number(param) || earned[0]?.surah || emblems[0].surah;
  const [selected, setSelected] = useState(initial);
  const current = emblems.find((e) => e.surah === selected) ?? emblems[0];
  const name = surahs[current.surah - 1].en;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]} edges={['top']}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} style={styles.back}>
        <SymbolView name="chevron.left" size={18} tintColor={theme.accent} />
        <T color="accent" style={styles.backLabel}>
          Back
        </T>
      </Pressable>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <T type="largeTitle">Collection</T>
          <T type="caption">
            {earned.length === 0 ? 'Memorize a surah to earn its emblem.' : 'Every surah you memorize earns its emblem.'}
          </T>
        </View>

        <Card style={styles.detail}>
          <Emblem surah={current.surah} size={132} tier={current.tier} locked={!current.earned} dim={current.dim} />
          <T type="title" style={styles.centered}>
            {name}
          </T>
          <T type="caption" style={styles.centered}>
            {symbolOf(current.surah)}
          </T>
          {current.earned && (
            <View style={[styles.tierChip, { backgroundColor: theme.goldSoft }]}>
              <T type="caption" bold color="gold">
                {current.dim ? `${current.tierLabel}, fading` : current.tierLabel}
              </T>
            </View>
          )}
          {current.next && (
            <T type="caption" style={styles.centered}>
              {current.dim ? 'Review it to restore its colour.' : current.next}
            </T>
          )}
        </Card>

        <Card>
          <View style={styles.grid}>
            {emblems.map((emblem) => (
              <Pressable
                key={emblem.surah}
                accessibilityRole="button"
                accessibilityLabel={`${surahs[emblem.surah - 1].en}, ${emblem.earned ? emblem.tierLabel : 'not earned'}`}
                accessibilityState={{ selected: emblem.surah === selected }}
                onPress={() => setSelected(emblem.surah)}
                style={[styles.cell, emblem.surah === selected && { backgroundColor: theme.fill }]}>
                <Emblem surah={emblem.surah} size={68} tier={emblem.tier} locked={!emblem.earned} dim={emblem.dim} />
                <T type="caption" color={emblem.earned ? 'text' : 'textSecondary'} numberOfLines={1} style={styles.centered}>
                  {surahs[emblem.surah - 1].en}
                </T>
              </Pressable>
            ))}
          </View>
        </Card>

        <Card style={styles.tiers}>
          <T type="headline">Tiers</T>
          <T type="caption">An emblem rises a tier the longer you keep its surah solid.</T>
          <View style={styles.tierRow}>
            {TIERS.map(({ tier, label }) => (
              <View key={tier} style={styles.tierItem}>
                <Emblem surah={0} size={52} tier={tier} />
                <T type="caption" color="text">
                  {label}
                </T>
              </View>
            ))}
          </View>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 44, paddingHorizontal: Spacing.three },
  backLabel: { fontSize: 17 },
  content: { padding: Spacing.four, paddingBottom: Spacing.six, gap: Spacing.three },
  header: { paddingHorizontal: Spacing.one, gap: Spacing.one },
  centered: { textAlign: 'center' },
  detail: { alignItems: 'center', gap: Spacing.one, paddingVertical: Spacing.five },
  tierChip: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, marginVertical: Spacing.one },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '25%', alignItems: 'center', gap: 2, paddingVertical: Spacing.two, borderRadius: 14 },
  tiers: { gap: Spacing.two },
  tierRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: Spacing.two },
  tierItem: { alignItems: 'center', gap: 4 },
});
