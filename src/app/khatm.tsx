import { SymbolView, type SFSymbol } from 'expo-symbols';
import { type ReactNode, useMemo, useState } from 'react';
import { type ColorValue, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Rise } from '@/components/motion';
import { ayahRef } from '@/data/quran';
import { finishIn, type KhatmPace, khatmOutlook, khatmPercent, khatmTally, KHATM_PAGES, MAX_DAY_JUZ, paceWord, READ_LOG, shortDate } from '@/lib/khatm';
import { placeOf } from '@/lib/labels';
import { qcfPageOf } from '@/lib/qcf';
import { router } from '@/lib/router';
import { thisWeek } from '@/lib/shown';
import { dayKey } from '@/lib/strength';
import { useStore } from '@/state/store';
import { actionMenu } from '@/ui/action-menu';
import { confirm } from '@/ui/confirm';
import { Button, feel, HeaderButton } from '@/ui/core';
import { Progress } from '@/ui/data';
import { PacePicker } from '@/ui/khatm-pace';
import { Sheet } from '@/ui/sheet';
import { color, control, hue, icon, margin, opacity, radius, readHue, space, useLines } from '@/ui/tokens';
import { StatTile, WeekStrip } from '@/ui/stats';
import { face, Txt } from '@/ui/type';
import { YouArt } from '@/ui/you-art';

const ref = (id: number) => {
  const a = ayahRef(id);
  return `${a.surah.en} ${a.ayah}`;
};
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * Reading (owner's design, 2026-12-01). Before a khatm: the night scene, what a khatm is and what it does, Start (the
 * pace chosen in a sheet), and the last khatm finished. During one: Active Khatm, how far (percent, pages, the bar),
 * juz read, days read and days left, Continue reading; the reading plan (its pace), where you are (opens the mushaf
 * there) and the reading days (Your plan); this week's reading days. Stopping is under ⋯. Reached from Today, You
 * and Settings.
 */
export default function KhatmScreen() {
  const { khatm, reading, settings, now, readSpeed, log, startReading, setReadingPace, stopReading } = useStore();
  // Borders in the app's own theme (tokens `useLines`).
  const edge = { borderColor: useLines().hairline };
  const today = dayKey(now);
  const k = khatm.current;
  const outlook = useMemo(() => khatmOutlook(khatm, today, settings.days, readSpeed), [khatm, today, settings.days, readSpeed]);
  const [choosing, setChoosing] = useState<KhatmPace | null>(null);
  // The pace sheet: to start a khatm, or to change the one going.
  const [pacing, setPacing] = useState(false);
  const done = khatm.completed;
  const week = useMemo(() => thisWeek(log.filter((r) => r.kind === READ_LOG), today), [log, today]);

  const menu = async () => {
    if (!k) return;
    const picked = await actionMenu([{ key: 'pace', label: 'Change pace' }, { key: 'stop', label: 'Stop this khatm', destructive: true }], { title: 'Khatm' });
    if (picked === 'pace') setPacing(true);
    else if (picked === 'stop' && (await confirm({ title: 'Stop this khatm?', message: 'Where you are is forgotten. Khatms done stay.', confirm: 'Stop', destructive: true })))
      void stopReading();
  };

  const head = (
    <View style={styles.head}>
      <View style={styles.headLeft}>
        <HeaderButton symbol="chevron.left" label="Back" onPress={() => router.back()} />
      </View>
      <Txt variant="title" center accessibilityRole="header" style={styles.headTitle}>
        Khatm
      </Txt>
      {/* The mushaf a tap away at any point (owner): at where the khatm stands, or its beginning. */}
      <View style={styles.headRight}>
        <HeaderButton symbol="book" label="Open the mushaf" onPress={() => router.push({ pathname: '/mushaf', params: { page: String(qcfPageOf(k?.position ?? 1)) } })} />
        {k ? <HeaderButton symbol="ellipsis" label="More" onPress={() => void menu()} /> : null}
      </View>
    </View>
  );

  const pace = choosing ?? (k ? k.pace : { by: 'date' as const, finish: finishIn(today, 30) });
  const sheet = (
    <Sheet visible={pacing} title={k ? 'Pace' : 'How fast?'} message={k ? 'Today is planned again.' : 'You can change it any time.'} onClose={() => setPacing(false)}>
      <ScrollView style={styles.sheetList} showsVerticalScrollIndicator={false}>
        <PacePicker value={pace} onChange={setChoosing} today={today} />
      </ScrollView>
      <Button
        kind={k ? 'primary' : 'go'}
        tone={readHue}
        label={k ? 'Done' : 'Start a khatm'}
        onPress={() => {
          if (k) {
            if (choosing) void setReadingPace(choosing);
          } else void startReading(pace);
          setChoosing(null);
          setPacing(false);
        }}
      />
    </Sheet>
  );

  if (!k || !outlook) {
    return (
      <SafeAreaView style={styles.screen}>
        {head}
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <Rise style={styles.hero}>
            <YouArt name="khatm" size={300} />
            <Txt variant="display" center accessibilityRole="header" style={styles.heroTitle}>
              Read the whole Quran
            </Txt>
            <Txt variant="body" tone="muted" center>
              Cover to cover, at your own pace.
            </Txt>
          </Rise>
          <View style={[styles.panel, edge]}>
            <Offer symbol="book" tint={hue.violet.base} title="A portion each day" line="Sized to your pace or your finish date" />
            <Offer symbol="calendar" tint={hue.violet.base} title="Your place is kept" line="Continue from where you stopped" />
            <Offer symbol="chart.bar.xaxis.ascending" tint={hue.emerald.base} title="Beside your memorization" line="Reading never changes your review plan" />
            <Button
              kind="reading"
              style={styles.lavender}
              label="Start a khatm"
              onPress={() => {
                setChoosing(null);
                setPacing(true);
              }}
            />
          </View>
          {done && khatm.lastFinished ? (
            <View style={styles.section}>
              <Txt variant="card" accessibilityRole="header">
                Past Khatms
              </Txt>
              <View style={[styles.panel, edge, styles.past]} accessible accessibilityLabel={`Khatm ${done}, completed ${shortDate(khatm.lastFinished, today)}`}>
                <View style={styles.check}>
                  <SymbolView accessible={false} name="checkmark" size={15} weight="bold" tintColor={color.white} />
                </View>
                <View style={styles.flex}>
                  <Txt variant="label" style={styles.bold}>
                    Khatm {done}
                  </Txt>
                  <Txt variant="caption">
                    Completed {longDate(khatm.lastFinished)}
                    {done > 1 ? ` · ${done - 1} before` : ''}
                  </Txt>
                </View>
              </View>
            </View>
          ) : null}
        </ScrollView>
        {sheet}
      </SafeAreaView>
    );
  }

  const tally = khatmTally(k, outlook, log, today);
  const late = outlook.late && k.pace.by === 'date';
  const readDays = settings.days.filter(Boolean).length;

  return (
    <SafeAreaView style={styles.screen}>
      {head}
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Rise style={styles.top}>
          <View style={[styles.flex, styles.topWords]}>
            <View style={styles.badge}>
              <View style={styles.badgeDot} />
              <Txt variant="caption" tone="emerald" style={styles.semibold}>
                Active Khatm
              </Txt>
            </View>
            <Txt variant="heading" accessibilityRole="header">
              Your Khatm
            </Txt>
            <Txt variant="caption">
              {done ? `Khatm ${done + 1}, a complete reading` : 'A complete reading of the Quran'}
            </Txt>
          </View>
          <YouArt name="khatm" size={150} style={styles.topArt} />
        </Rise>

        <View style={[styles.panel, edge]}>
          <View style={styles.between}>
            <Txt variant="voice" style={styles.semibold}>
              {khatmPercent(khatm)}% complete
            </Txt>
            <Txt variant="caption">
              {tally.pages} of {KHATM_PAGES} pages
            </Txt>
          </View>
          <Progress value={outlook.share} tone={readHue} />
          <View style={styles.stats}>
            <StatTile layout="stack" icon={<SymbolView accessible={false} name="book" size={icon.l} tintColor={hue.gold.base} />} value={tally.juzRead} label="Juz’ read" />
            <View style={styles.statRule} />
            <StatTile layout="stack" icon={<SymbolView accessible={false} name="calendar" size={icon.l} tintColor={hue.violet.base} />} value={tally.daysActive} label="Days active" />
            <View style={styles.statRule} />
            <StatTile layout="stack" icon={<SymbolView accessible={false} name="flag.fill" size={icon.l} tintColor={hue.emerald.base} />} value={tally.daysLeft ?? '–'} label="Days left" />
          </View>
          {late ? (
            <View style={styles.late}>
              <Txt variant="caption" tone="coral" style={styles.flex}>
                Late for {k.pace.by === 'date' ? shortDate(k.pace.finish, today) : ''}: more than {MAX_DAY_JUZ} juz a day.
              </Txt>
              {outlook.suggest ? <Button small kind="outline" label={`Move to ${shortDate(outlook.suggest, today)}`} onPress={() => void setReadingPace({ by: 'date', finish: outlook.suggest! })} /> : null}
            </View>
          ) : null}
          <Button kind="reading" style={styles.lavender} symbol="play.fill" label={reading?.left ? 'Continue reading' : 'Read more'} onPress={() => router.push({ pathname: '/read', params: reading?.left ? {} : { more: '1' } })} />
        </View>

        <View style={[styles.panel, edge, styles.rows]}>
          <Row icon={<YouArt name="goal" size={26} />} title="Reading plan" line={outlook.finish && k.pace.by === 'amount' ? `${paceWord(k.pace)} · done ${shortDate(outlook.finish, today)}` : paceWord(k.pace)} onPress={() => setPacing(true)} />
          <View style={styles.rowRule} />
          <Row
            icon={<SymbolView accessible={false} name="list.bullet.indent" size={icon.l} tintColor={hue.emerald.base} />}
            title="Next to read"
            line={`${ref(k.position)} · ${placeOf(k.position)}`}
            onPress={() => router.push({ pathname: '/mushaf', params: { page: String(qcfPageOf(k.position)) } })}
          />
          <View style={styles.rowRule} />
          <Row
            icon={<SymbolView accessible={false} name="plus" size={icon.l} tintColor={hue.violet.base} />}
            title="Log reading"
            line="A surah or juz, in any order"
            onPress={() => router.push({ pathname: '/log-session', params: { kind: 'read' } })}
          />
          <View style={styles.rowRule} />
          <Row icon={<SymbolView accessible={false} name="calendar" size={icon.l} tintColor={hue.violet.base} />} title="Schedule" line={readDays === 7 ? 'Reading every day' : `Reading ${readDays} days a week`} onPress={() => router.push('/plan')} />
        </View>

        <View style={[styles.panel, edge]}>
          <View style={styles.between}>
            <Txt variant="card">
              This week
            </Txt>
            <Txt variant="caption">{week.active} of 7 days</Txt>
          </View>
          <WeekStrip
            size={34}
            names="below"
            label={`Read on ${week.active} of 7 days this week`}
            days={week.days.map((d, i) => ({ day: d.day, recited: d.recited, label: DAY_NAMES[i] }))}
          />
        </View>
      </ScrollView>
      {sheet}
    </SafeAreaView>
  );
}

/** "Mar 12, 2026". */
function longDate(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function Offer({ symbol, tint, title, line }: { symbol: SFSymbol; tint: ColorValue; title: string; line: string }) {
  return (
    <View style={styles.promise} accessible accessibilityLabel={`${title}. ${line}`}>
      <View style={styles.promiseIcon}>
        <SymbolView accessible={false} name={symbol} size={icon.xl} tintColor={tint} />
      </View>
      <View style={styles.flex}>
        <Txt variant="label" style={styles.bold}>
          {title}
        </Txt>
        <Txt variant="caption">{line}</Txt>
      </View>
    </View>
  );
}

function Row({ icon: glyph, title, line, onPress }: { icon: ReactNode; title: string; line: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${line}`}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <View style={styles.rowIcon}>{glyph}</View>
      <View style={styles.flex}>
        <Txt variant="label" style={styles.bold}>
          {title}
        </Txt>
        <Txt variant="caption" numberOfLines={1}>
          {line}
        </Txt>
      </View>
      <SymbolView accessible={false} name="chevron.right" size={icon.xs} weight="semibold" tintColor={color.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxl, gap: space.m },
  flex: { flex: 1 },
  bold: { fontFamily: face.bold },
  semibold: { fontFamily: face.semibold },
  pressed: { opacity: opacity.pressedFace },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: margin.screen, paddingVertical: space.s },
  headTitle: { flex: 1 },
  headLeft: { width: 88 },
  headRight: { width: 88, flexDirection: 'row', justifyContent: 'flex-end', gap: space.s },
  panel: { padding: space.l, gap: space.m, borderRadius: radius.round, borderWidth: StyleSheet.hairlineWidth, backgroundColor: color.raised },
  hero: { alignItems: 'center', gap: space.xs, paddingBottom: space.s },
  heroTitle: { marginTop: space.s },
  promise: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  promiseIcon: { width: control.minTouch, height: control.minTouch, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: color.pillOn },
  lavender: { marginTop: space.xs },
  section: { gap: space.s, marginTop: space.s },
  past: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  check: { width: 32, height: 32, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: hue.emerald.solid },
  top: { flexDirection: 'row', alignItems: 'center', minHeight: 130 },
  topWords: { gap: space.xs },
  badge: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, paddingHorizontal: space.m, paddingVertical: 4, borderRadius: radius.full, backgroundColor: hue.emerald.wash },
  badgeDot: { width: 7, height: 7, borderRadius: radius.full, backgroundColor: hue.emerald.base },
  topArt: { marginRight: -space.l },
  stats: { flexDirection: 'row', alignItems: 'center', marginTop: space.xs },
  statRule: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: color.hairline },
  late: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  rows: { paddingVertical: space.xs, gap: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 64 },
  rowIcon: { width: 40, height: 40, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: color.pillOn },
  rowRule: { height: StyleSheet.hairlineWidth, backgroundColor: color.hairline, marginLeft: 52 },
  sheetList: { maxHeight: 420 },
});
