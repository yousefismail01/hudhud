import { router } from '@/lib/router';
import { SymbolView } from 'expo-symbols';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Rise } from '@/components/motion';
import { juzOfAyah, surahRange } from '@/data/quran';
import { periodOf, rowsIn } from '@/lib/history';
import { kindOfLog, passageOutlook, type TaskKind } from '@/lib/plan';
import { lastMonth, lastMonthLine } from '@/lib/selfcheck';
import { HEALTH_WORD, type Health, retentionHealth, weekReflection } from '@/lib/health';
import { beforeBeginning, beganOn, weekGlance } from '@/lib/shown';
import { dayKey, shiftDay } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Art, workArt } from '@/ui/art';
import { Bird, BirdStage } from '@/ui/bird';
import { Button, feel, NavBar } from '@/ui/core';
import { Progress } from '@/ui/data';
import { color, hue, type HueName, kindHue, margin, radius, ratingHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const KINDS: TaskKind[] = ['old', 'recent', 'new', 'rescue'];
/** Retention groups' colours: solid emerald, developing sand, needs attention coral (colour carries meaning). */
const HEALTH_TONE: Record<Health, HueName> = { strong: 'emerald', developing: 'sand', attention: 'coral' };
/** Surahs named in a group before "+N more". */
const HEALTH_SHOWN = 12;
const KIND_LABEL: Record<TaskKind, string> = { old: 'Old review', recent: 'Recent review', new: 'New ayahs', rescue: 'Rescue' };
const LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/**
 * Weekly insights (owner's design, 2026-11-30): the week in four figures (sessions, ayahs learned, streak,
 * days recited), consistency (the week as a row of marks, how recitations were rated, each kind of work),
 * retention health (each memorized surah Strong, Developing or Needs attention, from recorded recitations:
 * lib/health), and Hudhud's one reflection at the foot, said only from the reciter's own figures. Every day
 * and kind opens History; a surah opens its juz.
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
  const { log, now, settings, frozenDays, pausedDays, level, estimates, snapshot, agenda, streak } = useStore();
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
  const glance = useMemo(() => weekGlance(log, snapshot, today, settings.days), [log, snapshot, today, settings.days]);
  const hifz = settings.hifz !== false;
  const health = useMemo(() => (hifz ? retentionHealth(passageOutlook(snapshot, settings, now, agenda)) : []), [hifz, snapshot, settings, now, agenda]);
  const reflection = weekReflection(glance, health);

  return (
    <SafeAreaView style={styles.screen}>
      <NavBar title="Weekly insights" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Rise style={styles.hero}>
          <Txt variant="display" center accessibilityRole="header">
            {empty ? 'A quiet week' : recited.size >= 5 ? 'A strong week!' : 'Good going!'}
          </Txt>
          <Txt variant="body" tone="muted" center>
            {week.label}
          </Txt>
        </Rise>

        <Txt variant="title" style={styles.sectionHead} accessibilityRole="header">
          Your week
        </Txt>
        <View style={styles.grid}>
          <Tile value={`${rows.length}`} label="Sessions" tone="blue" />
          <Tile value={`${glance.ayahs}`} label="Ayahs learned" tone="gold" />
          <Tile value={`${streak}`} sub={streak === 1 ? ' day' : ' days'} label="Streak" tone="coral" />
          <Tile value={`${glance.days}`} sub={`/${glance.planned}`} label="Days recited" tone="emerald" />
        </View>
        {noor > 0 ? (
          <Txt variant="caption" center>
            +{noor} noor this week
          </Txt>
        ) : null}

        <Txt variant="title" style={styles.sectionHead} accessibilityRole="header">
          Consistency
        </Txt>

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

        {health.length ? (
          <>
            <Txt variant="title" style={styles.sectionHead} accessibilityRole="header">
              Retention health
            </Txt>
            <Txt variant="caption">From how your recitations went, not how long ago you learned.</Txt>
            {(['attention', 'developing', 'strong'] as const).map((h) => {
              const list = health.filter((x) => x.health === h);
              if (!list.length) return null;
              return (
                <View key={h} style={styles.card}>
                  <View style={styles.healthHead}>
                    <View style={[styles.healthDot, { backgroundColor: hue[HEALTH_TONE[h]].base }]} />
                    <Txt variant="label" style={styles.grow}>
                      {HEALTH_WORD[h]}
                    </Txt>
                    <Txt variant="caption">{list.length === 1 ? '1 surah' : `${list.length} surahs`}</Txt>
                  </View>
                  <View style={styles.chips}>
                    {list.slice(0, HEALTH_SHOWN).map((x) => (
                      <Pressable
                        key={x.surah}
                        accessibilityRole="button"
                        accessibilityLabel={`${x.name}, ${HEALTH_WORD[h]}. Open its juz`}
                        onPress={() => {
                          feel.select();
                          router.push({ pathname: '/juz/[juz]', params: { juz: String(juzOfAyah(surahRange(x.surah).start)) } });
                        }}
                        style={({ pressed }) => [styles.chip, { backgroundColor: hue[HEALTH_TONE[h]].wash }, pressed && { opacity: 0.6 }]}>
                        <Txt variant="caption" style={{ color: hue[HEALTH_TONE[h]].text }}>
                          {x.name}
                        </Txt>
                      </Pressable>
                    ))}
                    {list.length > HEALTH_SHOWN ? <Txt variant="caption">+{list.length - HEALTH_SHOWN} more</Txt> : null}
                  </View>
                </View>
              );
            })}
          </>
        ) : null}

        {reflection ? (
          // Hudhud's one observation on the week, from its own figures (lib/health weekReflection).
          <View style={[styles.card, styles.reflection]}>
            <Bird mood={health.some((h) => h.health === 'attention') ? 'encourage' : 'proud'} size={Math.round(width * 0.22)} />
            <Txt variant="voice" style={styles.grow}>
              {reflection}
            </Txt>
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
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  tile: { flexBasis: '48%', flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 96, borderRadius: radius.tile, borderWidth: 2, borderBottomWidth: 4 },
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
  sectionHead: { marginTop: space.s },
  healthHead: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  healthDot: { width: 10, height: 10, borderRadius: 5 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, alignItems: 'center' },
  chip: { borderRadius: radius.full, paddingHorizontal: space.m, paddingVertical: 4 },
  reflection: { flexDirection: 'row', alignItems: 'center' },
  levelHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
