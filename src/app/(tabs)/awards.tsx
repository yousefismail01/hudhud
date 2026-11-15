import { router } from 'expo-router';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useMemo } from 'react';
import { Alert, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Pop, PressScale, Rise } from '@/components/motion';
import { PlanSummaryCard } from '@/components/plan-summary';
import { TabInset } from '@/constants/theme';
import { surahs } from '@/data/quran';
import { emblemState } from '@/emblems/tiers';
import { awardsFor, recordsFor } from '@/lib/game';
import { useStore } from '@/state/store';
import { Button, Card, feel, Panel, StatChip } from '@/ui/core';
import { Token } from '@/ui/shapes';
import { color, library, margin, radius, space } from '@/ui/tokens';
import { Txt, useType } from '@/ui/type';

const GRID = 12;

/** Milestones: what the reciter keeps and what they have earned. The playful half of the app. */
export default function AwardsScreen() {
  const { width } = useWindowDimensions();
  const { snapshot, log, now, level, streak, settings, holds, updateSettings, startOver } = useStore();
  const type = useType();

  // Every surah has a token. Kept ones come first, the longest held at the front.
  const tokens = useMemo(() => {
    const all = surahs.map((surah) => emblemState(snapshot, holds, surah.n, now));
    const since = (surah: number) => holds[surah] ?? Number.MAX_SAFE_INTEGER;
    const kept = all.filter((t) => t.earned).sort((a, b) => since(a.surah) - since(b.surah) || b.surah - a.surah);
    const ahead = all.filter((t) => !t.earned);
    return { kept, ahead: settings.direction === 'end' ? ahead.reverse() : ahead };
  }, [snapshot, holds, now, settings.direction]);
  const awards = useMemo(() => awardsFor(snapshot, log, now, settings.days), [snapshot, log, now, settings.days]);
  const records = useMemo(() => recordsFor(log, settings.days), [log, settings.days]);
  const earned = awards.filter((a) => a.earned).length;

  const confirmStartOver = () =>
    Alert.alert('Start over', 'This clears all your progress, noor and awards. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Start over', style: 'destructive', onPress: () => startOver() },
    ]);

  const front = tokens.kept.slice(0, 5);
  const rest = [...tokens.kept.slice(5), ...tokens.ahead].slice(0, GRID);
  const cell = Math.floor((width - margin.panel * 2 - space.xl * 2 - space.s * 5) / 6);
  const tile = (width - margin.panel * 2 - space.s) / 2;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Txt variant="display" accessibilityRole="header">
            Milestones
          </Txt>
        </View>

        <Rise style={styles.stats}>
          <StatChip
            value={String(streak)}
            label="day streak"
            tone={streak > 0 ? 'gold' : undefined}
            onPress={() => router.push('/streak')}
            accessibilityLabel={`${streak} day streak. Open streak`}
          />
          <StatChip value={String(level.level)} label="level" />
          <StatChip value={String(tokens.kept.length)} label="kept" tone={tokens.kept.length > 0 ? 'emerald' : undefined} />
        </Rise>

        <Rise delay={90}>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel={`Collection. ${tokens.kept.length} of 114 surahs kept. Open collection`}
            onPress={() => {
              feel.select();
              router.push('/collection');
            }}>
            <Panel style={styles.collection}>
              <View style={styles.rowBetween}>
                <Txt variant="title">Collection</Txt>
                <Txt variant="micro">{tokens.kept.length} of 114</Txt>
              </View>
              {front.length > 0 ? (
                <View style={styles.front}>
                  {front.map((token, index) => (
                    <Pop key={token.surah} delay={150 + index * 80} style={{ marginLeft: index === 0 ? 0 : -30, zIndex: 5 - index }}>
                      <Token surah={token.surah} size={104} tier={token.tier} dim={token.dim} />
                    </Pop>
                  ))}
                </View>
              ) : (
                <Txt variant="body" tone="muted">
                  Memorize a whole surah and its token is yours to keep.
                </Txt>
              )}
              <View style={styles.grid}>
                {rest.map((token) => (
                  <Token key={token.surah} surah={token.surah} size={cell} tier={token.tier} locked={!token.earned} dim={token.dim} />
                ))}
              </View>
              <Txt variant="caption">A token changes colour the longer you keep its surah solid.</Txt>
            </Panel>
          </PressScale>
        </Rise>

        <Rise delay={160} style={styles.section}>
          <View style={[styles.rowBetween, styles.inset]}>
            <Txt variant="title">Badges</Txt>
            <Txt variant="micro">
              {earned} of {awards.length}
            </Txt>
          </View>
          <View style={styles.tiles}>
            {awards.map((award, index) => (
              <View
                key={award.id}
                accessible
                accessibilityLabel={`${award.title}. ${award.detail}. ${award.earned ? 'Earned' : `Not yet earned${award.progress ? `, ${award.progress}` : ''}`}`}
                style={[
                  styles.tile,
                  { width: tile },
                  award.earned ? { backgroundColor: library[index % library.length] } : styles.tileLocked,
                ]}>
                <SymbolView name={award.symbol as SFSymbol} size={26} tintColor={award.earned ? color.text : color.faint} />
                <View style={styles.tileText}>
                  <Txt variant="title" tone={award.earned ? 'text' : 'muted'} style={styles.tileTitle}>
                    {award.title}
                  </Txt>
                  <Txt variant="micro" tone={award.earned ? 'text' : 'faint'} style={award.earned && styles.soft}>
                    {award.earned ? award.detail : (award.progress ?? award.detail)}
                  </Txt>
                </View>
              </View>
            ))}
          </View>
        </Rise>

        <Rise delay={230} style={styles.section}>
          <Txt variant="title" style={styles.inset}>
            Records
          </Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.records}>
            {records.map((record) => (
              <Card key={record.id} style={styles.record} accessible accessibilityLabel={`${record.title}, ${record.value}`}>
                <Txt variant="numeral" style={styles.recordValue}>
                  {record.value}
                </Txt>
                <Txt variant="micro">{record.title}</Txt>
              </Card>
            ))}
          </ScrollView>
        </Rise>

        <View style={[styles.section, styles.inset]}>
          <Txt variant="title">Your plan</Txt>
          <PlanSummaryCard snapshot={snapshot} settings={settings} now={now} onChange={updateSettings} />
          <Button kind="text" label="Start over" onPress={confirmStartOver} />
          {/* Prototype only: flips between the two typeface pairings under review. */}
          <Button kind="outline" label={`Typeface ${type.pair}: switch to ${type.pair === 'A' ? 'B' : 'A'}`} onPress={type.toggle} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingTop: space.s, paddingBottom: TabInset + space.xl, gap: space.xl },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: margin.screen },
  inset: { paddingHorizontal: margin.screen },
  stats: { flexDirection: 'row', justifyContent: 'center', gap: space.s, paddingHorizontal: margin.panel },
  collection: { marginHorizontal: margin.panel, gap: space.l },
  rowBetween: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  front: { flexDirection: 'row', justifyContent: 'center', paddingVertical: space.s },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  section: { gap: space.m },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s, paddingHorizontal: margin.panel },
  tile: { height: 148, borderRadius: radius.tile, borderCurve: 'continuous', padding: space.l, justifyContent: 'space-between' },
  tileLocked: { borderWidth: 1.5, borderColor: color.hairline, borderStyle: 'dashed' },
  tileText: { gap: 4 },
  tileTitle: { fontSize: 20, lineHeight: 23 },
  soft: { opacity: 0.75 },
  records: { gap: space.s, paddingHorizontal: margin.panel },
  record: { width: 156, gap: space.s },
  recordValue: { fontSize: 52, lineHeight: 54 },
});
