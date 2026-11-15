import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useMemo } from 'react';
import { ActionSheetIOS, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card, T } from '@/components/ui';
import { Spacing, type Theme } from '@/constants/theme';
import { type AyahRange, juzPages, juzRange, pageRange, surahsOnPage } from '@/data/quran';
import { useTheme } from '@/hooks/use-theme';
import { type RangeSummary, summarize } from '@/lib/snapshot';
import { AyahState, type AyahStateValue, type Confidence, confidenceOf } from '@/lib/strength';
import { useStore } from '@/state/store';

const COLUMNS = 5;
const GAP = 8;

const CHOICES: { label: string; state: AyahStateValue; confidence?: Confidence }[] = [
  { label: 'Memorized, solid', state: AyahState.Memorized, confidence: 'solid' },
  { label: 'Memorized, shaky', state: AyahState.Memorized, confidence: 'shaky' },
  { label: 'Memorized, weak', state: AyahState.Memorized, confidence: 'weak' },
  { label: 'Not memorized', state: AyahState.NotStarted },
];

function fillFor(summary: RangeSummary, theme: Theme): string {
  if (summary.memorized === 0) return theme.fill;
  const level = confidenceOf(summary.strength);
  return level === 'solid' ? theme.accent : level === 'shaky' ? theme.shaky : theme.warn;
}

/** One juz, page by page. The only place page numbers are shown. */
export default function JuzScreen() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const { juz: param } = useLocalSearchParams<{ juz: string }>();
  const juz = Math.min(30, Math.max(1, Number(param) || 1));
  const { snapshot, now, markRanges } = useStore();

  const numbers = juzPages[juz - 1];
  const pages = useMemo(() => numbers.map((page) => summarize(snapshot, pageRange(page), now)), [numbers, snapshot, now]);
  const cell = Math.floor((width - Spacing.four * 4 - GAP * (COLUMNS - 1)) / COLUMNS);

  const choose = (title: string, message: string, range: AyahRange) =>
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title,
        message,
        options: [...CHOICES.map((c) => c.label), 'Cancel'],
        cancelButtonIndex: CHOICES.length,
        destructiveButtonIndex: CHOICES.length - 1,
      },
      (index) => {
        const choice = CHOICES[index];
        if (choice) markRanges([range], choice.state, choice.confidence);
      },
    );

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back to Journey" onPress={() => router.back()} style={styles.back}>
        <SymbolView name="chevron.left" size={18} tintColor={theme.accent} />
        <T color="accent" style={styles.backLabel}>
          Journey
        </T>
      </Pressable>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <T type="largeTitle">Juz {juz}</T>
          <T type="caption">Tap a page to set how well you know it.</T>
        </View>
        <Card>
          <View style={styles.grid}>
            {numbers.map((page, index) => {
              const summary = pages[index];
              const filled = summary.memorized > 0;
              return (
                <Pressable
                  key={page}
                  accessibilityRole="button"
                  accessibilityLabel={`Page ${page}`}
                  onPress={() => choose(`Page ${page}`, surahsOnPage(page).map((s) => s.en).join(', '), pageRange(page))}
                  style={[styles.cell, { width: cell, height: cell, backgroundColor: fillFor(summary, theme) }]}>
                  <T bold style={{ color: filled ? '#FFFFFF' : theme.textSecondary }}>
                    {page}
                  </T>
                </Pressable>
              );
            })}
          </View>
        </Card>
        <Card style={styles.legend}>
          {(
            [
              ['Solid', theme.accent],
              ['Shaky', theme.shaky],
              ['Weak', theme.warn],
            ] as const
          ).map(([label, color]) => (
            <View key={label} style={styles.legendItem}>
              <View style={[styles.key, { backgroundColor: color }]} />
              <T type="caption" color="text">
                {label}
              </T>
            </View>
          ))}
        </Card>
        <Button label="Set the whole juz" variant="tinted" onPress={() => choose(`Juz ${juz}`, 'Applies to every page in this juz', juzRange(juz))} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 44, paddingHorizontal: Spacing.three },
  backLabel: { fontSize: 17 },
  content: { padding: Spacing.four, gap: Spacing.three },
  header: { paddingHorizontal: Spacing.one, gap: Spacing.one },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  cell: { borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  legend: { flexDirection: 'row', justifyContent: 'space-around', paddingVertical: Spacing.three },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  key: { width: 12, height: 12, borderRadius: 3 },
});
