import { useLocalSearchParams } from "expo-router";
import { router } from "@/lib/router";
import { useMemo, useRef, useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useReducedMotion } from "@/components/motion";
import { surahs } from "@/data/quran";
import { Emblem } from "@/emblems/emblem";
import { emblemState, TIERS } from "@/emblems/tiers";
import { orderKeyOf, surahOrder } from "@/lib/order";
import { shareLine, shareMessage } from "@/lib/share-card";
import { useStore } from "@/state/store";
import { Shield } from "@/ui/catalogue-art";
import { feel, NavBar } from "@/ui/core";
import { ShareCardButton } from "@/ui/share-card";
import { SurahName } from "@/ui/surah";
import { color, hue, margin, radius, space, useLines } from "@/ui/tokens";
import { face, Txt } from "@/ui/type";

/**
 * The emblem collection, in the reference's catalogue form (#111, #63): the
 * chosen emblem large in a pale header with its tier's shield, the tiers as a
 * row of shields, then every emblem in a grid. The surah's number and name are text.
 */
export default function CollectionScreen() {
  const lines = useLines();
  const { surah: param } = useLocalSearchParams<{ surah?: string }>();
  const { snapshot, holds, now, settings } = useStore();
  const emblems = useMemo(() => {
    // In the order new lines take them (lib/order).
    return surahOrder(orderKeyOf(settings)).map((surah) =>
      emblemState(snapshot, holds, surah, now),
    );
  }, [snapshot, holds, now, settings]);
  const earned = emblems.filter((e) => e.earned);
  const [selected, setSelected] = useState(
    Number(param) || earned[0]?.surah || emblems[0].surah,
  );
  const list = useRef<FlatList<(typeof emblems)[number]>>(null);
  const reduced = useReducedMotion();
  const current = emblems.find((e) => e.surah === selected) ?? emblems[0];
  const surah = surahs[current.surah - 1];

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <NavBar title="Collection" onBack={() => router.back()} />
      {/* The grid is a list of rows, so only the emblems near the screen are drawn (each is an image, two when locked). */}
      <FlatList
        ref={list}
        data={emblems}
        keyExtractor={(emblem) => String(emblem.surah)}
        numColumns={4}
        extraData={selected}
        initialNumToRender={16}
        maxToRenderPerBatch={16}
        windowSize={5}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View style={styles.top}>
            <View style={styles.header}>
              <Emblem
                surah={current.surah}
                size={120}
                tier={current.tier}
                locked={!current.earned}
                dim={current.dim}
              />
              <View style={styles.nameRow}>
                <Txt variant="title" accessibilityRole="header">
                  {surah.en}
                </Txt>
                <SurahName surah={surah} size="title" tone="muted" />
              </View>
              <Txt variant="caption">Surah {current.surah}</Txt>
              {current.earned ? (
                <View style={styles.tierChip}>
                  <Shield tier={current.tier} size={28} />
                  <Txt variant="label" style={styles.tierText}>
                    {current.dim
                      ? `${current.tierLabel}, fading`
                      : current.tierLabel}
                  </Txt>
                </View>
              ) : (
                <Txt variant="label" tone="muted">
                  Not earned yet
                </Txt>
              )}
              {current.next ? (
                <Txt variant="caption">
                  {current.dim ? "Review it to restore it." : current.next}
                </Txt>
              ) : null}
              {current.earned ? (
                <ShareCardButton
                  key={current.surah}
                  kind="text"
                  art={(size) => (
                    <Emblem surah={current.surah} size={size} bare />
                  )}
                  line={shareLine({ kind: "emblem", surah: surah.en })}
                  message={shareMessage({ kind: "emblem", surah: surah.en })}
                />
              ) : null}
            </View>

            {/* One element for VoiceOver: a label alone on a plain view is never read. */}
            <View
              style={styles.tiers}
              accessible
              accessibilityLabel="Tiers: Seed, Bronze at 7 days, Silver at 30, Gold at 90, Radiant at 365"
            >
              {TIERS.map(({ tier, label, days }) => (
                <View key={tier} style={styles.tier}>
                  <Shield tier={tier} size={44} />
                  <Txt variant="caption" style={styles.tierLabel}>
                    {label}
                  </Txt>
                  <Txt variant="caption" style={styles.tierDays}>
                    {days ? `${days}d` : "Start"}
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
          </View>
        }
        renderItem={({ item: emblem }) => {
          const on = emblem.surah === selected;
          return (
            <Pressable
              key={emblem.surah}
              accessibilityRole="button"
              accessibilityLabel={`${surahs[emblem.surah - 1].en}, ${emblem.earned ? emblem.tierLabel : "not earned"}`}
              accessibilityState={{ selected: on }}
              onPress={() => {
                feel.select();
                setSelected(emblem.surah);
                // The emblem shows in the header: bring it into view, wherever in the grid this one was.
                list.current?.scrollToOffset({ offset: 0, animated: !reduced });
              }}
              style={({ pressed }) => [
                styles.cell,
                on && [styles.cellOn, { borderColor: lines.hue.emerald.base }],
                pressed && { opacity: 0.7 },
              ]}
            >
              <Emblem
                surah={emblem.surah}
                size={64}
                tier={emblem.tier}
                locked={!emblem.earned}
                dim={emblem.dim}
              />
              <Txt
                variant="caption"
                numberOfLines={1}
                center
                style={[
                  styles.cellName,
                  !emblem.earned && { color: color.muted },
                ]}
              >
                {surahs[emblem.surah - 1].en}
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
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxxl },
  top: { gap: space.l, marginBottom: space.l },
  header: {
    alignItems: "center",
    gap: space.xs,
    paddingVertical: space.xl,
    borderRadius: radius.card,
    backgroundColor: color.cool,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.s,
    marginTop: space.s,
  },
  tierChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    paddingHorizontal: space.m,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: hue.gold.wash,
    marginTop: space.xs,
  },
  tierText: { fontFamily: face.bold, color: hue.gold.text },
  tiers: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: space.xs,
  },
  tier: { alignItems: "center", gap: 2 },
  tierLabel: { color: color.text, fontFamily: face.semibold },
  tierDays: { fontSize: 12, lineHeight: 15 },
  sectionHead: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
  },
  sectionTitle: { fontFamily: face.bold, fontSize: 18 },
  cell: {
    width: "25%",
    alignItems: "center",
    gap: 2,
    paddingVertical: space.s,
    borderRadius: radius.tile,
    borderWidth: 2,
    borderColor: "transparent",
  },
  cellOn: { backgroundColor: hue.emerald.wash },
  cellName: { color: color.text, paddingHorizontal: 2 },
});
