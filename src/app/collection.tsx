import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { type ColorValue, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { surahs } from '@/data/quran';
import { DRAWN_SURAHS, Emblem, symbolOf } from '@/emblems/emblem';
import { emblemState, type Tier, TIERS } from '@/emblems/tiers';
import { useStore } from '@/state/store';
import { Shield } from '@/ui/catalogue-art';
import { feel, NavBar } from '@/ui/core';
import { SurahName } from '@/ui/surah';
import { color, hue, margin, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * The emblem collection, in the reference's catalogue form (#111, #63): the
 * chosen emblem large in a pale header with its tier's shield, the tiers as a
 * row of shields, then every emblem in a grid. The emblem artwork is unchanged.
 */
export default function CollectionScreen() {
  const { surah: param } = useLocalSearchParams<{ surah?: string }>();
  const { snapshot, holds, now, settings } = useStore();
  // Every surah: those with drawn artwork as their emblem, the rest as a plain medallion in the tier's colour.
  const emblems = useMemo(() => {
    const all = Array.from({ length: 114 }, (_, i) => i + 1);
    const order = settings.direction === 'end' ? all.reverse() : all;
    return order.map((surah) => emblemState(snapshot, holds, surah, now));
  }, [snapshot, holds, now, settings.direction]);
  const earned = emblems.filter((e) => e.earned);
  const [selected, setSelected] = useState(Number(param) || earned[0]?.surah || emblems[0].surah);
  const current = emblems.find((e) => e.surah === selected) ?? emblems[0];
  const surah = surahs[current.surah - 1];

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <NavBar title="Collection" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Medallion surah={current.surah} size={140} tier={current.tier} earned={current.earned} dim={current.dim} />
          <View style={styles.nameRow}>
            <Txt variant="title" accessibilityRole="header">
              {surah.en}
            </Txt>
            <SurahName surah={surah} size="title" tone="muted" />
          </View>
          {DRAWN.has(current.surah) ? <Txt variant="caption">{symbolOf(current.surah)}</Txt> : null}
          {current.earned ? (
            <View style={styles.tierChip}>
              <Shield tier={current.tier} size={28} />
              <Txt variant="label" style={styles.tierText}>
                {current.dim ? `${current.tierLabel}, fading` : current.tierLabel}
              </Txt>
            </View>
          ) : (
            <Txt variant="label" tone="muted">
              Not earned yet
            </Txt>
          )}
          {current.next ? <Txt variant="caption">{current.dim ? 'Review it to restore it.' : current.next}</Txt> : null}
        </View>

        <View style={styles.tiers} accessibilityLabel="Tiers: Seed, Bronze at 7 days, Silver at 30, Gold at 90, Radiant at 365">
          {TIERS.map(({ tier, label, days }) => (
            <View key={tier} style={styles.tier}>
              <Shield tier={tier} size={44} />
              <Txt variant="caption" style={styles.tierLabel}>
                {label}
              </Txt>
              <Txt variant="caption" style={styles.tierDays}>
                {days ? `${days}d` : 'Start'}
              </Txt>
            </View>
          ))}
        </View>

        <View style={styles.sectionHead}>
          <Txt variant="label" style={styles.sectionTitle}>
            Emblems
          </Txt>
          <Txt variant="caption">
            {earned.length} of {emblems.length}
          </Txt>
        </View>
        <View style={styles.grid}>
          {emblems.map((emblem) => {
            const on = emblem.surah === selected;
            return (
              <Pressable
                key={emblem.surah}
                accessibilityRole="button"
                accessibilityLabel={`${surahs[emblem.surah - 1].en}, ${emblem.earned ? emblem.tierLabel : 'not earned'}`}
                accessibilityState={{ selected: on }}
                onPress={() => {
                  feel.select();
                  setSelected(emblem.surah);
                }}
                style={({ pressed }) => [styles.cell, on && styles.cellOn, pressed && { opacity: 0.7 }]}>
                <Medallion surah={emblem.surah} size={64} tier={emblem.tier} earned={emblem.earned} dim={emblem.dim} />
                <Txt variant="caption" numberOfLines={1} center style={[styles.cellName, !emblem.earned && { color: color.muted }]}>
                  {surahs[emblem.surah - 1].en}
                </Txt>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const DRAWN = new Set(DRAWN_SURAHS);
/** The metals of a plain medallion: art colours, the same in both themes. */
const TIER_RING: Record<Tier, { ring: ColorValue; face: ColorValue; ink: ColorValue }> = {
  seed: { ring: '#17C79E', face: '#DFF7F0', ink: '#0A6E64' },
  bronze: { ring: '#C8823F', face: '#F7E6D6', ink: '#7A4A1C' },
  silver: { ring: '#9EA8BA', face: '#EEF1F6', ink: '#4A5466' },
  gold: { ring: '#E5B23A', face: '#FFF4D6', ink: '#7A5600' },
  radiant: { ring: '#0E9C82', face: '#FFF4D6', ink: '#0A6E64' },
};

/**
 * A surah's emblem: its drawn artwork where there is one; otherwise a plain
 * medallion in the tier's colour with the surah's name in Arabic and its
 * number, so a surah held never goes unseen. Not earned: a pale medallion.
 */
function Medallion({ surah, size, tier, earned, dim }: { surah: number; size: number; tier: Tier; earned: boolean; dim: boolean }) {
  if (DRAWN.has(surah)) return <Emblem surah={surah} size={size} tier={tier} locked={!earned} dim={dim} />;
  const c = earned ? TIER_RING[tier] : { ring: color.lockedRing, face: color.lockedFace, ink: color.lockedInk };
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: Math.max(3, size * 0.07),
        borderBottomWidth: Math.max(5, size * 0.1),
        borderColor: c.ring,
        backgroundColor: c.face,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: dim ? 0.6 : 1,
      }}>
      <Txt variant="label" style={{ color: c.ink, fontFamily: 'HankenGrotesk_700Bold', fontSize: size * 0.26, lineHeight: size * 0.32 }}>
        {surah}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxxl, gap: space.l },
  header: { alignItems: 'center', gap: space.xs, paddingVertical: space.xl, borderRadius: radius.card, backgroundColor: color.cool },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: space.s, marginTop: space.s },
  tierChip: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.m, paddingVertical: 4, borderRadius: radius.full, backgroundColor: hue.gold.wash, marginTop: space.xs },
  tierText: { fontFamily: 'HankenGrotesk_700Bold', color: hue.gold.text },
  tiers: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: space.xs },
  tier: { alignItems: 'center', gap: 2 },
  tierLabel: { color: color.text, fontFamily: 'HankenGrotesk_600SemiBold' },
  tierDays: { fontSize: 12, lineHeight: 15 },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  sectionTitle: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 18 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '25%', alignItems: 'center', gap: 2, paddingVertical: space.s, borderRadius: radius.tile, borderWidth: 2, borderColor: 'transparent' },
  cellOn: { borderColor: hue.emerald.base, backgroundColor: hue.emerald.wash },
  cellName: { color: color.text, paddingHorizontal: 2 },
});
