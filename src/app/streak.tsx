import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Pop, Rise } from '@/components/motion';
import { Flame } from '@/components/streak-art';
import { Card, T } from '@/components/ui';
import { Serif, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { longestStreak } from '@/lib/game';
import { dayKey } from '@/lib/strength';
import { useStore } from '@/state/store';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

type Cell = { day: number; key: string; recited: boolean; today: boolean; future: boolean; rest: boolean } | null;

/** The streak in full: the count, and a month where recited days join into bars. */
export default function StreakScreen() {
  const theme = useTheme();
  const { streak, log, now, settings } = useStore();
  const [offset, setOffset] = useState(0);
  const recited = useMemo(() => new Set(log.map((row) => row.day)), [log]);
  const best = useMemo(() => longestStreak(recited, settings.days), [recited, settings.days]);

  const month = useMemo(() => {
    const today = new Date(now);
    const first = new Date(today.getFullYear(), today.getMonth() + offset, 1);
    const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const cells: Cell[] = Array.from({ length: first.getDay() }, () => null);
    let done = 0;
    let due = 0;
    for (let day = 1; day <= days; day++) {
      const date = new Date(first.getFullYear(), first.getMonth(), day, 12);
      const key = dayKey(date.getTime());
      const future = key > dayKey(now);
      const rest = settings.days[date.getDay()] === false;
      const isRecited = recited.has(key);
      if (isRecited) done++;
      if (!future && !rest) due++;
      cells.push({ day, key, recited: isRecited, today: key === dayKey(now), future, rest });
    }
    while (cells.length % 7) cells.push(null);
    const rows: Cell[][] = [];
    for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
    return {
      title: first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
      rows,
      done,
      perfect: due > 0 && done >= due,
    };
  }, [now, offset, recited, settings.days]);

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
      <View style={styles.nav}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={() => router.back()}
          style={[styles.round, { backgroundColor: theme.card }]}>
          <SymbolView name="xmark" size={15} tintColor={theme.text} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <Rise style={styles.flex}>
            <T style={[styles.count, { color: streak > 0 ? theme.flame : theme.textSecondary }]}>{streak}</T>
            <T style={[styles.unit, { color: streak > 0 ? theme.flame : theme.textSecondary }]}>
              {streak === 1 ? 'day streak' : 'day streak'}
            </T>
          </Rise>
          <Pop delay={150}>
            <Flame size={132} lit={streak > 0} />
          </Pop>
        </View>

        <Rise delay={200}>
          <Card style={styles.note}>
            <SymbolView name="flame.fill" size={20} tintColor={theme.flame} />
            <T style={styles.flex} color="textSecondary">
              {streak > 0
                ? 'Recite on each of your days to keep it alive. Rest days never break it.'
                : 'Recite today to light your streak.'}
            </T>
          </Card>
        </Rise>

        {settings.streakGoal > 0 && (
          <Rise delay={250}>
            <Card style={styles.goal}>
              <View style={styles.goalRow}>
                <T bold>Your goal: {settings.streakGoal} days</T>
                <T type="caption">
                  {streak >= settings.streakGoal ? 'Reached' : `${settings.streakGoal - streak} to go`}
                </T>
              </View>
              <View style={[styles.track, { backgroundColor: theme.fill }]}>
                <View style={[styles.fill, { backgroundColor: theme.flame, width: `${Math.min(1, streak / settings.streakGoal) * 100}%` }]} />
              </View>
            </Card>
          </Rise>
        )}

        <Rise delay={300} style={styles.monthHead}>
          <T type="title">{month.title}</T>
          <View style={styles.arrows}>
            <Pressable accessibilityRole="button" accessibilityLabel="Previous month" hitSlop={10} onPress={() => setOffset((o) => o - 1)}>
              <SymbolView name="chevron.left" size={17} tintColor={theme.textSecondary} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Next month"
              hitSlop={10}
              disabled={offset >= 0}
              onPress={() => setOffset((o) => Math.min(0, o + 1))}>
              <SymbolView name="chevron.right" size={17} tintColor={offset >= 0 ? theme.line : theme.textSecondary} />
            </Pressable>
          </View>
        </Rise>

        <Rise delay={380} style={styles.stats}>
          <Card style={styles.stat}>
            <T type="title">{month.done}</T>
            <T type="caption">{month.done === 1 ? 'Day recited' : 'Days recited'}</T>
            {month.perfect && (
              <View style={[styles.perfect, { backgroundColor: theme.flame }]}>
                <T type="caption" bold style={styles.perfectText}>
                  Perfect
                </T>
              </View>
            )}
          </Card>
          <Card style={styles.stat}>
            <T type="title">{best}</T>
            <T type="caption">Longest streak</T>
          </Card>
        </Rise>

        <Rise delay={460}>
          <Card style={styles.calendar}>
            <View style={styles.row}>
              {WEEKDAYS.map((name) => (
                <T key={name} type="caption" bold style={styles.cellText}>
                  {name}
                </T>
              ))}
            </View>
            {month.rows.map((row, index) => (
              <View key={index} style={styles.row}>
                {row.map((cell, column) => {
                  if (!cell) return <View key={column} style={styles.cell} />;
                  // A recited day joins its recited neighbours in the same row into one bar.
                  const before = column > 0 && row[column - 1]?.recited;
                  const after = column < 6 && row[column + 1]?.recited;
                  return (
                    <View key={column} style={styles.cell}>
                      {cell.recited && (
                        <View
                          style={[
                            styles.bar,
                            { backgroundColor: theme.flame },
                            !before && styles.barStart,
                            !after && styles.barEnd,
                          ]}
                        />
                      )}
                      <View style={[styles.number, cell.today && !cell.recited && { borderWidth: 1.5, borderColor: theme.text }]}>
                        <T
                          bold={cell.recited || cell.today}
                          style={{
                            color: cell.recited ? '#2B1B00' : cell.future || cell.rest ? theme.line : theme.textSecondary,
                          }}>
                          {cell.day}
                        </T>
                      </View>
                    </View>
                  );
                })}
              </View>
            ))}
          </Card>
        </Rise>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  nav: { paddingHorizontal: Spacing.four, height: 48, justifyContent: 'center' },
  round: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  content: { padding: Spacing.four, gap: Spacing.four, paddingBottom: Spacing.six },
  hero: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Spacing.two },
  count: { fontFamily: Serif, fontSize: 88, lineHeight: 92, fontWeight: '600', letterSpacing: -2 },
  unit: { fontFamily: Serif, fontSize: 24, lineHeight: 28, fontWeight: '500', fontStyle: 'italic' },
  note: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  goal: { gap: Spacing.two },
  goalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  monthHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.one, marginTop: Spacing.two },
  arrows: { flexDirection: 'row', gap: Spacing.five },
  stats: { flexDirection: 'row', gap: Spacing.three },
  stat: { flex: 1, gap: 2 },
  perfect: { position: 'absolute', right: 14, top: -10, paddingHorizontal: 10, height: 22, borderRadius: 11, justifyContent: 'center' },
  perfectText: { color: '#2B1B00' },
  calendar: { gap: Spacing.two },
  row: { flexDirection: 'row' },
  cell: { flex: 1, height: 40, alignItems: 'center', justifyContent: 'center' },
  cellText: { flex: 1, textAlign: 'center' },
  bar: { position: 'absolute', left: 0, right: 0, height: 32 },
  barStart: { left: 4, borderTopLeftRadius: 16, borderBottomLeftRadius: 16 },
  barEnd: { right: 4, borderTopRightRadius: 16, borderBottomRightRadius: 16 },
  number: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
