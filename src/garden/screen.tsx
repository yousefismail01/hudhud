// Parked: the Garden tab was taken out of the app on 2026-11-15 and is kept here to come back to.
// It is not a route while it lives outside src/app.
import { router } from '@/lib/router';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView } from 'expo-symbols';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Card, T } from '@/components/ui';
import { Spacing, TabInset, type Theme } from '@/constants/theme';
import { TOTAL_JUZ } from '@/data/quran';
import { Emblem } from '@/emblems/emblem';
import { emblemState } from '@/emblems/tiers';
import { buildGarden, type GardenPick, treeStatus } from '@/garden/model';
import { GardenScene } from '@/garden/scene';
import { useTheme } from '@/hooks/use-theme';
import { getSetting, setSetting } from '@/lib/db';
import { awardsFor } from '@/lib/game';
import { useStore } from '@/state/store';

function pipColor(level: number, theme: Theme): string {
  return level === 3 ? theme.accent : level === 2 ? theme.shaky : level === 1 ? theme.warn : theme.fill;
}

type Seen = { surahs: number[]; juz: Record<number, string> };

/** The garden's overall growth, in words. */
function stageName(trees: number, fullTrees: number): string {
  if (trees === 0) return 'Bare earth, ready for planting';
  if (fullTrees === 0) return 'First shoots';
  if (fullTrees < 5) return 'A young garden';
  if (fullTrees < 15) return 'A blooming garden';
  if (fullTrees < 30) return 'A flourishing garden';
  return 'A garden in full bloom';
}

export default function GardenScreen() {
  const db = useSQLiteContext();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { snapshot, now, settings, log, streak, plan, holds } = useStore();
  const [showAll, setShowAll] = useState(false);
  const [picked, setPicked] = useState<GardenPick | null>(null);

  const open = (pick: GardenPick) => {
    setPicked(null);
    if (pick.kind === 'tree') router.push({ pathname: '/juz/[juz]', params: { juz: String(pick.juz) } });
    else if (pick.kind === 'flower') router.push({ pathname: '/collection', params: { surah: String(pick.surah) } });
    else if (pick.kind === 'bird') router.navigate('/awards');
    else router.navigate('/');
  };

  const garden = useMemo(() => buildGarden(snapshot, settings.direction, now), [snapshot, settings.direction, now]);
  const birds = useMemo(() => awardsFor(snapshot, log, now).filter((a) => a.earned).length, [snapshot, log, now]);
  const rescue = plan.find((task) => task.kind === 'rescue' && !task.done);
  const wilting = garden.wiltingFlowers;
  const planted = new Set(garden.trees.map((t) => t.juz));
  const core = plan.filter((task) => task.kind !== 'rescue');
  const nextTask = core.find((task) => !task.done);
  const watered = core.length > 0 && !nextTask;
  const fullTrees = garden.trees.filter((t) => t.stage === 'full').length;

  // What grew since the garden was last opened sprouts with a flourish, once.
  const [fresh, setFresh] = useState<{ surahs: number[]; juz: number[] }>({ surahs: [], juz: [] });
  const signature = `${garden.flowers.map((f) => f.surah).join(',')}|${garden.trees.map((t) => `${t.juz}${t.stage}`).join(',')}`;
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const saved = await getSetting(db, 'garden_seen');
      const now: Seen = {
        surahs: garden.flowers.map((f) => f.surah),
        juz: Object.fromEntries(garden.trees.map((t) => [t.juz, t.stage])),
      };
      if (saved && !cancelled) {
        const seen = JSON.parse(saved) as Seen;
        const known = new Set(seen.surahs);
        setFresh({
          surahs: now.surahs.filter((surah) => !known.has(surah)),
          juz: garden.trees.filter((t) => seen.juz[t.juz] !== t.stage).map((t) => t.juz),
        });
      }
      await setSetting(db, 'garden_seen', JSON.stringify(now));
    })();
    return () => {
      cancelled = true;
    };
    // The signature changes exactly when something in the garden grows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, signature]);
  const unplanted = Array.from({ length: TOTAL_JUZ }, (_, i) => i + 1).filter((juz) => !planted.has(juz));

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={{ paddingBottom: TabInset }} showsVerticalScrollIndicator={false} bounces={false}>
        <View>
          <GardenScene width={width} garden={garden} birds={birds} streak={streak}
            watered={watered}
            fresh={fresh}
            picked={picked}
            emblemFor={(surah) => emblemState(snapshot, holds, surah, now)}
            onPick={setPicked}
            onOpen={open}
          />
          <View pointerEvents="none" style={[styles.header, { top: insets.top + Spacing.three }]}>
            <View>
              <T type="largeTitle">Garden</T>
              <T type="caption" bold color="text">
                {stageName(garden.trees.length, fullTrees)}
              </T>
            </View>
            <View style={[styles.chip, { backgroundColor: theme.card }]}>
              <SymbolView name={streak > 0 ? 'sun.max.fill' : 'cloud.fill'} size={16} tintColor={streak > 0 ? theme.flame : theme.textSecondary} />
              <T type="caption" bold color="text">
                {streak > 0 ? 'Clear skies' : 'Cloudy'}
              </T>
            </View>
          </View>
        </View>

        <View style={styles.body}>
          {fresh.surahs.length > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="See your new emblem"
              onPress={() => router.push({ pathname: '/collection', params: { surah: String(fresh.surahs[0]) } })}>
              <Card style={styles.row}>
                <Emblem surah={fresh.surahs[0]} size={52} tier="seed" />
                <View style={styles.flex}>
                  <T type="caption" bold color="gold">
                    {fresh.surahs.length === 1 ? 'A new flower bloomed' : 'New flowers bloomed'}
                  </T>
                  <T type="headline">{garden.flowers.find((f) => f.surah === fresh.surahs[0])?.name}</T>
                </View>
                <SymbolView name="chevron.right" size={13} tintColor={theme.textSecondary} />
              </Card>
            </Pressable>
          )}

          {garden.trees.length > 0 && (
            <Card style={styles.row}>
              <SymbolView name={watered ? 'sun.max.fill' : 'drop.fill'} size={24} tintColor={watered ? theme.flame : theme.accent} />
              <View style={styles.flex}>
                <T type="headline">{watered ? 'Watered today' : 'Your garden is thirsty'}</T>
                <T type="caption">
                  {watered ? 'Sunlight is pouring over the hills. Come back tomorrow.' : 'Recite to water it and light up the hills.'}
                </T>
              </View>
              {nextTask && (
                <Button small label="Water" onPress={() => router.push({ pathname: '/recite', params: { task: nextTask.id } })} />
              )}
            </Card>
          )}

          {garden.trees.length === 0 ? (
            <Card style={styles.gap}>
              <T type="headline">Your garden is ready for planting</T>
              <T type="caption">
                Every juz you memorize grows a tree and every surah a flower. Finish a recitation to plant the first.
              </T>
            </Card>
          ) : wilting.length > 0 ? (
            <Card style={styles.row}>
              <View style={styles.flex}>
                <T type="headline">{wilting.length === 1 ? 'A flower is wilting' : 'Some flowers are wilting'}</T>
                <T type="caption">{wilting[0].name} needs reviewing</T>
              </View>
              {rescue && (
                <Button small variant="tinted" label="Revive" onPress={() => router.push({ pathname: '/recite', params: { task: rescue.id } })} />
              )}
            </Card>
          ) : null}

          <Card style={styles.key}>
            {(
              [
                ['tree.fill', 'Trees are juz'],
                ['camera.macro', 'Flowers are surahs'],
                ['bird.fill', 'Birds are awards'],
              ] as const
            ).map(([symbol, label]) => (
              <View key={label} style={styles.keyItem}>
                <SymbolView name={symbol} size={20} tintColor={theme.accent} />
                <T type="caption" color="text" style={styles.centered}>
                  {label}
                </T>
              </View>
            ))}
          </Card>

          {garden.trees.length > 0 && (
            <Card style={styles.list}>
              {garden.trees.map((tree, index) => {
                const status = treeStatus(tree);
                return (
                  <Pressable
                    key={tree.juz}
                    accessibilityRole="button"
                    accessibilityLabel={`Juz ${tree.juz}, ${status.text}`}
                    onPress={() => router.push({ pathname: '/juz/[juz]', params: { juz: String(tree.juz) } })}
                    style={[styles.juzRow, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.line }]}>
                    <View style={styles.flex}>
                      <View style={styles.between}>
                        <T bold>Juz {tree.juz}</T>
                        <T type="caption" color={status.warn ? 'warn' : 'textSecondary'}>
                          {status.text}
                        </T>
                      </View>
                      <View style={styles.pips}>
                        {tree.pages.map((level, i) => (
                          <View key={i} style={[styles.pip, { backgroundColor: pipColor(level, theme) }]} />
                        ))}
                      </View>
                    </View>
                    <SymbolView name="chevron.right" size={13} tintColor={theme.textSecondary} />
                  </Pressable>
                );
              })}
            </Card>
          )}

          {showAll ? (
            <Card style={styles.gap}>
              <T type="headline">Plant a juz you already know</T>
              <View style={styles.chips}>
                {unplanted.map((juz) => (
                  <Pressable
                    key={juz}
                    accessibilityRole="button"
                    accessibilityLabel={`Juz ${juz}`}
                    onPress={() => router.push({ pathname: '/juz/[juz]', params: { juz: String(juz) } })}
                    style={[styles.juzChip, { backgroundColor: theme.fill }]}>
                    <T bold>{juz}</T>
                  </Pressable>
                ))}
              </View>
            </Card>
          ) : (
            <Button label="Add something you already know" variant="plain" onPress={() => setShowAll(true)} />
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  gap: { gap: Spacing.two },
  centered: { textAlign: 'center' },
  header: { position: 'absolute', left: Spacing.five, right: Spacing.four, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12, borderRadius: 17 },
  body: { padding: Spacing.four, gap: Spacing.three, marginTop: -Spacing.six },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  key: { flexDirection: 'row', paddingHorizontal: Spacing.two },
  keyItem: { flex: 1, alignItems: 'center', gap: 6 },
  list: { paddingVertical: 0 },
  juzRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, paddingVertical: Spacing.three },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  pips: { flexDirection: 'row', gap: 3, marginTop: Spacing.two },
  pip: { flex: 1, height: 8, borderRadius: 3 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  juzChip: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
});
