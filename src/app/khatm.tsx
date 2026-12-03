import { SymbolView, type SFSymbol } from 'expo-symbols';
import { juzOfAyah, juzRange } from '@/data/quran';
import { type ReactNode, useMemo, useState } from 'react';
import { type ColorValue, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Rise } from '@/components/motion';
import { finishIn, type KhatmPace, khatmOutlook, khatmPercent, khatmTally, KHATM_PAGES, MAX_DAY_JUZ, paceWord, READ_LOG, shortDate } from '@/lib/khatm';
import { ayahName, factLine, placeOf } from '@/lib/labels';
import { qcfPageOf } from '@/lib/qcf';
import { router } from '@/lib/router';
import { thisWeek } from '@/lib/shown';
import { dayKey } from '@/lib/strength';
import { useStore } from '@/state/store';
import { actionMenu } from '@/ui/action-menu';
import { confirm } from '@/ui/confirm';
import { Button, IconButton, NavBar } from '@/ui/core';
import { PacePicker } from '@/ui/khatm-pace';
import { GroupedList, LEADING, ListRow } from '@/ui/list';
import { Sheet } from '@/ui/sheet';
import { color, control, hue, icon, margin, radius, readHue, space, useLines } from '@/ui/tokens';
import { ProgressBar, StatTile, WeekStrip } from '@/ui/stats';
import { face, Txt } from '@/ui/type';
import { YouArt } from '@/ui/you-art';

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * Reading (owner's design, 2026-12-01). Before a khatm: the night scene, what a khatm is and what it does, Start (the
 * pace chosen in a sheet), and the last khatm finished. During one: Your khatm, how far (percent, pages, the bar),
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
    else if (picked === 'stop' && (await confirm({ title: 'Stop this khatm?', message: 'Your place is cleared. Finished khatms stay.', confirm: 'Stop', destructive: true })))
      void stopReading();
  };

  // The shared bar of a pushed screen (Q-044); the mushaf a tap away at any point (owner): at where the khatm stands, or its beginning.
  const head = (
    <NavBar
      title="Khatm"
      onBack={() => router.back()}
      wide
      right={
        <>
          <IconButton symbol="book" label="Open the mushaf" onPress={() => router.push({ pathname: '/mushaf', params: { page: String(qcfPageOf(k?.position ?? 1)) } })} />
          {k ? <IconButton symbol="ellipsis" label="More" onPress={() => void menu()} /> : null}
        </>
      }
    />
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
            <Txt variant="heading" accessibilityRole="header">
              Your khatm
            </Txt>
            {done ? <Txt variant="caption">{`Khatm ${done + 1}`}</Txt> : null}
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
          <ProgressBar spoken value={outlook.share} tone={readHue} percent={khatmPercent(khatm)} />
          <View style={styles.stats}>
            <StatTile layout="stack" icon={<SymbolView accessible={false} name="book" size={icon.l} tintColor={hue.gold.base} />} value={tally.juzRead} label="Juz read" />
            <View style={styles.statRule} />
            <StatTile layout="stack" icon={<SymbolView accessible={false} name="calendar" size={icon.l} tintColor={hue.violet.base} />} value={tally.daysActive} label={tally.daysActive === 1 ? 'Day active' : 'Days active'} />
            <View style={styles.statRule} />
            <StatTile layout="stack" icon={<SymbolView accessible={false} name="flag.fill" size={icon.l} tintColor={hue.emerald.base} />} value={tally.daysLeft ?? '–'} label={tally.daysLeft === 1 ? 'Day left' : 'Days left'} />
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

        <GroupedList led>
          <ListRow strong leading={<RowIcon>{<YouArt name="goal" size={26} />}</RowIcon>} title="Reading plan" subtitle={outlook.finish && k.pace.by === 'amount' ? factLine(paceWord(k.pace), `done ${shortDate(outlook.finish, today)}`) : paceWord(k.pace)} onPress={() => setPacing(true)} />
          <ListRow
            strong
            leading={<RowIcon>{<SymbolView accessible={false} name="list.bullet.indent" size={icon.l} tintColor={hue.emerald.base} />}</RowIcon>}
            title="Next to read"
            subtitle={factLine(ayahName(k.position), juzRange(juzOfAyah(k.position)).start === k.position ? `Juz ${juzOfAyah(k.position)}` : placeOf(k.position))}
            onPress={() => router.push({ pathname: '/mushaf', params: { page: String(qcfPageOf(k.position)) } })}
          />
          <ListRow
            strong
            leading={<RowIcon>{<SymbolView accessible={false} name="plus" size={icon.l} tintColor={hue.violet.base} />}</RowIcon>}
            title="Log a session"
            subtitle="A surah or juz, in any order"
            onPress={() => router.push({ pathname: '/log-session', params: { kind: 'read' } })}
          />
          <ListRow strong leading={<RowIcon>{<SymbolView accessible={false} name="calendar" size={icon.l} tintColor={hue.violet.base} />}</RowIcon>} title="Reading days" subtitle={readDays === 7 ? 'Reading every day' : `Reading ${readDays} days a week`} onPress={() => router.push('/plan')} />
        </GroupedList>

        <View style={[styles.panel, edge]}>
          <View style={styles.between}>
            <Txt variant="card" accessibilityRole="header">
              Read this week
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

/** A row's leading piece here: its glyph on the round pale tile the page's offers use, `LEADING` wide. */
function RowIcon({ children }: { children: ReactNode }) {
  return <View style={styles.rowIcon}>{children}</View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxl, gap: space.m },
  flex: { flex: 1 },
  bold: { fontFamily: face.bold },
  semibold: { fontFamily: face.semibold },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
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
  topArt: { marginRight: -space.l },
  stats: { flexDirection: 'row', alignItems: 'center', marginTop: space.xs },
  statRule: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: color.hairline },
  late: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  rowIcon: { width: LEADING, height: LEADING, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: color.pillOn },
  sheetList: { maxHeight: 420 },
});
