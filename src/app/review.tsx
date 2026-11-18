import { router } from '@/lib/router';
import { SymbolView } from 'expo-symbols';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Rise } from '@/components/motion';
import { periodOf, rowsIn } from '@/lib/history';
import { kindOfLog, type TaskKind } from '@/lib/plan';
import { lastMonth, lastMonthLine } from '@/lib/selfcheck';
import { beforeBeginning, beganOn } from '@/lib/shown';
import { dayKey, shiftDay } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Art, workArt } from '@/ui/art';
import { Bird, BirdStage } from '@/ui/bird';
import { Button, feel, NavBar } from '@/ui/core';
import { Progress } from '@/ui/data';
import { color, hue, type HueName, kindHue, margin, radius, ratingHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const KINDS: TaskKind[] = ['old', 'recent', 'new', 'rescue'];
const KIND_LABEL: Record<TaskKind, string> = { old: 'Old review', recent: 'Recent review', new: 'New ayahs', rescue: 'Rescue' };
const LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/**
 * The weekly review, as the reference's recap (#39, #108): Hudhud over three
 * stat tiles, the week as a row of streak marks, how it went, each kind of
 * work as a list card, and the level bar. Every day and card opens History.
 */
export default function ReviewScreen() {
  return (
    <BirdStage>
      <Review />
    </BirdStage>
  );
}

function Review() {
  const { width } = useWindowDimensions();
  const { log, now, settings, frozenDays, pausedDays, level, estimates } = useStore();
  // How last month's finish estimate did (lib/selfcheck): one line, once four weeks have been checked.
  const checked = useMemo(() => {
    const month = lastMonth(estimates);
    return month ? lastMonthLine(month) : null;
  }, [estimates]);
  const today = dayKey(now);
  const week = useMemo(() => periodOf('week', today), [today]);
  const rows = useMemo(() => rowsIn(log, week), [log, week]);
  const days = Array.from({ length: 7 }, (_, i) => shiftDay(week.start, i));
  const recited = new Set(rows.map((r) => r.day));
  const noor = rows.reduce((sum, r) => sum + r.noor, 0);
  const ratings = (['solid', 'shaky', 'weak'] as const).map((rating) => ({ rating, count: rows.filter((r) => r.rating === rating).length }));
  const kinds = KINDS.map((kind) => ({ kind, count: rows.filter((r) => kindOfLog(r.kind) === kind).length })).filter((k) => k.count > 0);
  const cell = Math.floor((Math.min(width, 520) - margin.screen * 2 - space.l * 2 - 4) / 7);
  const empty = rows.length === 0;
  // Days before the first recitation are not counted: blank, never missed (lib/shown).
  const began = useMemo(() => beganOn(log), [log]);

  return (
    <SafeAreaView style={styles.screen}>
      <NavBar title="Weekly review" onBack={() => router.back()} close />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Rise style={styles.hero}>
          <Bird mood={empty ? 'comfort' : recited.size >= 5 ? 'proud' : 'encourage'} size={Math.round(width * 0.34)} arrive />
          <Txt variant="display" center accessibilityRole="header">
            {empty ? 'A quiet week' : recited.size >= 5 ? 'A strong week!' : 'Good going!'}
          </Txt>
          <Txt variant="body" tone="muted" center>
            {week.label}
          </Txt>
        </Rise>

        <View style={styles.tiles}>
          <Tile value={`${recited.size}`} sub="/7" label="Days" tone="emerald" />
          <Tile value={`${rows.length}`} label="Recited" tone="blue" />
          <Tile value={`${noor}`} label="Noor" tone="gold" />
        </View>

        <View style={styles.card}>
          <View style={styles.week}>
            {days.map((key, i) => {
              const lit = recited.has(key);
              // A lighter day (lib/pause) with nothing recited is a day off: not a spent freeze, and not missed.
              const lighter = pausedDays.has(key);
              const frozen = frozenDays.has(key) && !lighter;
              const ahead = key > today;
              const rest = !settings.days[i] || lighter;
              const before = !lit && beforeBeginning(key, began);
              return (
                <Pressable
                  key={key}
                  disabled={ahead}
                  accessibilityRole="button"
                  accessibilityLabel={`${key}, ${lit ? 'recited' : frozen ? 'covered by a freeze' : lighter ? 'lighter day' : ahead ? 'ahead' : before ? 'before you began' : rest ? 'rest day' : 'missed'}`}
                  onPress={() => {
                    feel.select();
                    router.push({ pathname: '/history', params: { day: key } });
                  }}
                  style={({ pressed }) => [styles.day, { width: cell }, pressed && { opacity: 0.6 }]}>
                  <View style={[styles.mark, { width: cell - 4, height: cell - 4 }, lit && styles.markLit, key === today && styles.markToday]}>
                    {lit ? (
                      <Art name="streakLit" size={cell - 14} />
                    ) : frozen ? (
                      <Art name="streakFreeze" size={cell - 12} />
                    ) : before ? null : rest ? (
                      <View style={styles.dash} />
                    ) : ahead || key === today ? null : (
                      <Art name="streakUnlit" size={cell - 16} style={styles.unlit} />
                    )}
                  </View>
                  <Txt variant="label" style={[styles.letter, (ahead || !lit) && { color: color.faint }]}>
                    {LETTERS[i]}
                  </Txt>
                </Pressable>
              );
            })}
          </View>
          {!empty ? (
            <>
              <View style={styles.stack} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                {ratings
                  .filter((r) => r.count)
                  .map((r) => (
                    <View key={r.rating} style={{ flex: r.count, backgroundColor: hue[ratingHue[r.rating]].base }} />
                  ))}
              </View>
              <Txt variant="caption" center accessibilityLabel={`${ratings[0].count} solid, ${ratings[1].count} shaky, ${ratings[2].count} forgot`}>
                {ratings[0].count} solid · {ratings[1].count} shaky · {ratings[2].count} forgot
              </Txt>
            </>
          ) : null}
        </View>

        {kinds.length ? (
          <View style={styles.list}>
            {kinds.map(({ kind, count }) => (
              <Pressable
                key={kind}
                accessibilityRole="button"
                accessibilityLabel={`${KIND_LABEL[kind]}, ${count} times. Open in History`}
                onPress={() => {
                  feel.select();
                  router.push({ pathname: '/history', params: { week: week.start } });
                }}
                style={({ pressed }) => [styles.row, pressed && { backgroundColor: color.surface }]}>
                <Art name={workArt[kind]} size={52} />
                <Txt variant="label" style={[styles.rowTitle, { color: hue[kindHue[kind]].text }]}>
                  {KIND_LABEL[kind]}
                </Txt>
                <Txt variant="title" style={styles.rowCount}>
                  {count}
                </Txt>
                <SymbolView accessible={false} name="chevron.right" size={13} weight="semibold" tintColor={color.faint} />
              </Pressable>
            ))}
          </View>
        ) : null}

        {checked ? (
          <View style={[styles.card, styles.checkCard]} accessible accessibilityLabel={checked}>
            <SymbolView accessible={false} name="flag" size={17} weight="semibold" tintColor={hue.emerald.text} />
            <Txt variant="label" style={styles.grow}>
              {checked}
            </Txt>
          </View>
        ) : null}

        <View style={[styles.card, styles.levelCard]}>
          <View style={styles.levelHead}>
            <Txt variant="micro" tone="gold">
              Level {level.level}
            </Txt>
            <Txt variant="caption">
              {level.into}/{level.needed} noor
            </Txt>
          </View>
          <Progress value={level.needed ? level.into / level.needed : 0} tone="gold" />
        </View>

        <Button label={empty ? 'Go to Today' : 'See it in History'} onPress={() => (empty ? router.navigate('/') : router.push({ pathname: '/history', params: { week: week.start } }))} />
      </ScrollView>
    </SafeAreaView>
  );
}

function Tile({ value, sub, label, tone }: { value: string; sub?: string; label: string; tone: HueName }) {
  return (
    <View style={[styles.tile, { borderColor: hue[tone].bright, backgroundColor: hue[tone].wash }]} accessible accessibilityLabel={`${value}${sub ?? ''} ${label}`}>
      <View style={styles.tileRow}>
        <Txt variant="title" style={styles.tileValue}>
          {value}
        </Txt>
        {sub ? (
          <Txt variant="label" style={{ color: hue[tone].text }}>
            {sub}
          </Txt>
        ) : null}
      </View>
      <Txt variant="micro" tone="muted">
        {label}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxxl, gap: space.l },
  hero: { alignItems: 'center', gap: space.xs },
  tiles: { flexDirection: 'row', gap: space.s },
  tile: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 96, borderRadius: radius.tile, borderWidth: 2, borderBottomWidth: 4 },
  tileRow: { flexDirection: 'row', alignItems: 'baseline', gap: 2 },
  tileValue: { fontSize: 30, lineHeight: 36 },
  card: { borderRadius: radius.card, borderWidth: 2, borderBottomWidth: 4, borderColor: color.hairline, padding: space.l, gap: space.m },
  week: { flexDirection: 'row' },
  day: { alignItems: 'center', gap: 4, minHeight: 44 },
  mark: { borderRadius: 999, borderWidth: 2, borderColor: color.hairline, alignItems: 'center', justifyContent: 'center' },
  markLit: { borderWidth: 0, backgroundColor: hue.gold.wash },
  markToday: { borderWidth: 2, borderColor: color.text },
  unlit: { opacity: 0.5 },
  dash: { width: 12, height: 3, borderRadius: 2, backgroundColor: color.faint },
  letter: { fontSize: 13, fontFamily: 'HankenGrotesk_700Bold' },
  stack: { height: 14, borderRadius: 7, overflow: 'hidden', flexDirection: 'row', gap: 3 },
  list: { gap: space.s },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 68, padding: space.s, paddingRight: space.l, borderRadius: radius.tile, borderWidth: 2, borderBottomWidth: 4, borderColor: color.hairline },
  rowTitle: { flex: 1, fontFamily: 'HankenGrotesk_700Bold', fontSize: 17 },
  rowCount: { fontSize: 22 },
  levelCard: { gap: space.s },
  checkCard: { flexDirection: 'row', alignItems: 'center' },
  grow: { flex: 1 },
  levelHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
