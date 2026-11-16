import { router } from 'expo-router';

import { NavBar } from '@/ui/core';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useMemo } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Pop, PressScale, Rise } from '@/components/motion';
import { PlanSummaryCard } from '@/components/plan-summary';
import { Badge, Flame } from '@/components/streak-art';
import { Button, Card, T } from '@/components/ui';
import { Serif, Spacing, TabInset } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { DRAWN_SURAHS, Emblem } from '@/emblems/emblem';
import { emblemState } from '@/emblems/tiers';
import { awardsFor, longestStreak, recordsFor } from '@/lib/game';
import { useStore } from '@/state/store';

/** Milestones: the streak and badges up top, then records, the badge wall, and the plan. */
export default function AwardsScreen() {
  const theme = useTheme();
  const { snapshot, log, now, level, streak, settings, holds, updateSettings, startOver } = useStore();
  const emblems = useMemo(
    () => DRAWN_SURAHS.map((surah) => emblemState(snapshot, holds, surah, now)).filter((e) => e.earned),
    [snapshot, holds, now],
  );
  const awards = useMemo(() => awardsFor(snapshot, log, now, settings.days), [snapshot, log, now, settings.days]);
  const records = useMemo(() => recordsFor(log, settings.days), [log, settings.days]);
  const earned = awards.filter((a) => a.earned).length;
  const best = useMemo(() => longestStreak(new Set(log.map((row) => row.day)), settings.days), [log, settings.days]);

  const confirmStartOver = () =>
    Alert.alert('Start over', 'This clears all your progress, noor and awards. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Start over', style: 'destructive', onPress: () => startOver() },
    ]);

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]} edges={['top']}>
      <NavBar onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <T type="largeTitle" style={styles.title}>
          Milestones
        </T>

        <View style={styles.heroes}>
          <PressScale accessibilityRole="button" accessibilityLabel={`${streak} day streak. Open streak`} onPress={() => router.push('/streak')} style={styles.hero}>
            <Pop>
              <View style={styles.heroArt}>
                <Flame size={112} lit={streak > 0} />
                <T style={[styles.heroCount, styles.onFlame]}>{streak}</T>
              </View>
            </Pop>
            <T type="headline">Day streak</T>
          </PressScale>
          <View style={styles.hero}>
            <Pop delay={120}>
              <View style={styles.heroArt}>
                <Badge symbol="rosette" earned={earned > 0} size={104} />
                <View style={[styles.heroTag, { backgroundColor: theme.background, borderColor: theme.line }]}>
                  <T style={styles.heroCount}>{earned}</T>
                </View>
              </View>
            </Pop>
            <T type="headline">Badges earned</T>
          </View>
        </View>

        <Rise delay={150} style={styles.pair}>
          <Card style={styles.pairCard}>
            <T bold>{best === 1 ? '1 day' : `${best} days`}</T>
            <T type="caption">Longest streak</T>
          </Card>
          <Card style={styles.pairCard}>
            <T bold>
              {earned} of {awards.length} badges
            </T>
            <View style={[styles.track, { backgroundColor: theme.fill }]}>
              <View style={[styles.fill, { backgroundColor: theme.text, width: `${(earned / awards.length) * 100}%` }]} />
            </View>
          </Card>
        </Rise>

        <Rise delay={250}>
          <T type="title" style={styles.section}>
            Personal records
          </T>
        </Rise>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.records} style={styles.bleed}>
          {records.map((record, index) => (
            <Rise key={record.id} delay={300 + index * 80}>
              <Card style={styles.record}>
                <SymbolView name={record.symbol as SFSymbol} size={22} tintColor={theme.flame} />
                <T style={styles.recordValue}>{record.value}</T>
                <T type="caption">{record.title}</T>
              </Card>
            </Rise>
          ))}
          <Rise delay={300 + records.length * 80}>
            <Card style={styles.record}>
              <SymbolView name="star.fill" size={22} tintColor={theme.flame} />
              <T style={styles.recordValue}>{level.level}</T>
              <T type="caption">Level, {level.needed - level.into} noor to next</T>
            </Card>
          </Rise>
        </ScrollView>

        <T type="title" style={styles.section}>
          Badges
        </T>
        <View style={styles.badges}>
          {awards.map((award) => (
            <View key={award.id} style={styles.badge} accessible accessibilityLabel={`${award.title}, ${award.earned ? 'earned' : 'not yet earned'}`}>
              <Badge symbol={award.symbol} earned={award.earned} />
              <T bold color={award.earned ? 'text' : 'textSecondary'} style={styles.centered}>
                {award.title}
              </T>
              <T type="caption" style={styles.centered}>
                {award.earned ? award.detail : (award.progress ?? award.detail)}
              </T>
            </View>
          ))}
        </View>

        <Pressable accessibilityRole="button" accessibilityLabel="Open your emblem collection" onPress={() => router.push('/collection')}>
          <Card style={styles.collection}>
            <View style={styles.flex}>
              <T type="headline">Collection</T>
              <T type="caption">{emblems.length === 0 ? 'Memorize a surah to earn its emblem' : 'Your surah emblems'}</T>
            </View>
            <View style={styles.stack}>
              {emblems.slice(-3).map((emblem, index) => (
                <View key={emblem.surah} style={index > 0 && styles.overlap}>
                  <Emblem surah={emblem.surah} size={48} tier={emblem.tier} dim={emblem.dim} />
                </View>
              ))}
            </View>
            <SymbolView name="chevron.right" size={13} tintColor={theme.textSecondary} />
          </Card>
        </Pressable>

        <T type="title" style={styles.section}>
          Your plan
        </T>
        <PlanSummaryCard snapshot={snapshot} settings={settings} now={now} onChange={updateSettings} />

        <Button label="Start over" variant="plain" onPress={confirmStartOver} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1, gap: 6 },
  content: { padding: Spacing.four, paddingBottom: TabInset + Spacing.four, gap: Spacing.three },
  title: { paddingHorizontal: Spacing.one },
  section: { paddingHorizontal: Spacing.one, marginTop: Spacing.four },
  centered: { textAlign: 'center' },
  heroes: { flexDirection: 'row', marginTop: Spacing.two },
  hero: { flex: 1, alignItems: 'center', gap: Spacing.two },
  heroArt: { width: 120, height: 120, alignItems: 'center', justifyContent: 'center' },
  heroCount: { fontFamily: Serif, fontSize: 26, lineHeight: 30, fontWeight: '600' },
  onFlame: { position: 'absolute', bottom: 18, color: '#3B2600' },
  heroTag: {
    position: 'absolute',
    bottom: 0,
    minWidth: 40,
    height: 34,
    paddingHorizontal: 8,
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pair: { flexDirection: 'row', gap: Spacing.three },
  pairCard: { flex: 1, gap: 6, justifyContent: 'center' },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  bleed: { marginHorizontal: -Spacing.four },
  records: { paddingHorizontal: Spacing.four, gap: Spacing.three },
  record: { width: 156, height: 148, gap: 4 },
  recordValue: { fontFamily: Serif, fontSize: 34, lineHeight: 40, fontWeight: '600' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', rowGap: Spacing.five },
  badge: { width: '33.33%', alignItems: 'center', gap: 2, paddingHorizontal: 4 },
  collection: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, marginTop: Spacing.four },
  stack: { flexDirection: 'row' },
  overlap: { marginLeft: -14 },
});
