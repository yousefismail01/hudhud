import { router } from 'expo-router';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Cell } from '@/components/onboarding-parts';
import { PlanPreview } from '@/components/plan-preview';
import { RemindersSheet } from '@/components/reminders-sheet';
import { MUSHAFS, mushafOf } from '@/data/mushafs';
import { APPEARANCES } from '@/lib/appearance';
import { surahs, TOTAL_JUZ } from '@/data/quran';
import { paceWord } from '@/lib/khatm';
import { FOCUS_LABEL, focusOf } from '@/lib/focus';
import { hasMotive, knownMotives, MOTIVE_LABEL, MOTIVES, toggleMotive } from '@/lib/motives';
import { type PaceCategory, perLineText } from '@/lib/pace';
import type { Goal, PlanSettings } from '@/lib/plan';
import { DAY_MS, dayKey } from '@/lib/strength';
import { clockText, readReminders, readTimeOfDay } from '@/lib/reminders';
import { useNotificationPermission } from '@/state/reminders';
import { useStore } from '@/state/store';
import { Button, feel, NavBar } from '@/ui/core';
import { FocusSheet } from '@/ui/focus-picker';
import { Choice, Sheet } from '@/ui/sheet';
import { color, hue, margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const GOALS: { value: Goal; label: string }[] = [
  { value: 'all', label: 'The whole Quran' },
  { value: 'parts', label: 'Certain juz' },
  { value: 'keep', label: 'Keep what I know' },
];
const TARGETS = [0, 1, 2, 3, 5, 10];
const STREAK_GOALS = [7, 14, 30, 50];

type Open = 'days' | 'goal' | 'order' | 'target' | 'streak' | 'mushaf' | 'pace' | 'hifz' | 'motives' | 'reminders' | 'appearance' | null;

const PACE_LABEL: Record<PaceCategory, string> = { review: 'Review', fresh: 'New lines', relearn: 'Relearning', read: 'Reading' };

function Row({ symbol, label, detail, danger, onPress }: { symbol: SFSymbol; label: string; detail?: string; danger?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: color.surface }]}>
      <SymbolView accessible={false} name={symbol} size={19} weight="medium" tintColor={danger ? hue.coral.text : color.text} />
      <Txt variant="body" tone={danger ? 'coral' : 'text'} style={styles.rowLabel}>
        {label}
      </Txt>
      {detail ? (
        <Txt variant="caption" numberOfLines={1} style={styles.rowDetail}>
          {detail}
        </Txt>
      ) : null}
      <SymbolView accessible={false} name="chevron.right" size={13} weight="semibold" tintColor={color.faint} />
    </Pressable>
  );
}

/** Settings, as the reference's (#116): icon rows with chevrons, each opening a short sheet; then the plan. */
export default function SettingsScreen() {
  const { width } = useWindowDimensions();
  const { snapshot, settings, now, updateSettings, startOver, log, pace, resetPace, khatm, feedback, setFeedback, agenda, byHeart, appearance, setAppearance, focusOffered } = useStore();
  // A reader who does no hifz sees no hifz settings, and can add memorization here.
  const hifz = settings.hifz !== false;
  const [open, setOpen] = useState<Open>(null);
  const permission = useNotificationPermission();
  const [focusOpen, setFocusOpen] = useState(false);
  const recitedToday = log.some((r) => r.day === dayKey(now));
  // Today's plan is only rebuilt while nothing has been recited: say so where a change is made.
  const when = recitedToday ? 'Applies from tomorrow.' : undefined;
  const save = (next: PlanSettings) => void updateSettings(next);
  const close = () => setOpen(null);
  const pick = (next: PlanSettings) => {
    save(next);
    close();
  };

  const confirmStartOver = () =>
    Alert.alert('Start over', 'This clears all your progress, noor and awards. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Start over',
        style: 'destructive',
        onPress: () => {
          router.back();
          startOver();
        },
      },
    ]);

  const reminders = readReminders(settings.reminders);
  const timeOfDay = readTimeOfDay(settings.timeOfDay);
  const remindersDetail = !reminders.on ? 'Off' : permission.status === 'denied' ? 'Blocked' : timeOfDay ? clockText(timeOfDay.minutes) : 'On';
  const days = settings.days.filter(Boolean).length;
  // Relearning is shown once it has been timed; until then it follows new lines. New lines are not shown to a reciter only keeping.
  // Reading is shown while a khatm is going or once it has been timed.
  const paceKinds: PaceCategory[] = [
    ...(hifz ? (['review'] as const) : []),
    ...(hifz && (settings.goal !== 'keep' || pace.fresh.samples) ? (['fresh'] as const) : []),
    ...(pace.relearn.samples ? (['relearn'] as const) : []),
    ...(khatm.current || pace.read.samples ? (['read'] as const) : []),
  ];
  const paceSure = paceKinds.every((k) => pace[k].sure);
  const confirmResetPace = () =>
    Alert.alert('Reset pace?', 'Your timings are cleared.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Reset', style: 'destructive', onPress: () => void resetPace().then(close) },
    ]);
  const years = settings.targetAt ? Math.max(1, Math.round((settings.targetAt - now) / (365 * DAY_MS))) : 0;
  const cell = Math.floor((Math.min(width, 480) - margin.screen * 2 - space.s * 6) / 7);
  const juzCell = Math.floor((Math.min(width, 480) - margin.screen * 2 - space.s * 5) / 6);

  return (
    <SafeAreaView style={styles.screen}>
      <NavBar close title="Settings" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View>
          <Row symbol="calendar" label="Days" detail={days === 7 ? 'Every day' : `${days} a week`} onPress={() => setOpen('days')} />
          {hifz ? (
            <Row symbol="scope" label="Goal" detail={GOALS.find((g) => g.value === settings.goal)?.label} onPress={() => setOpen('goal')} />
          ) : (
            <Row symbol="scope" label="Memorization" detail="Off" onPress={() => setOpen('hifz')} />
          )}
          <Row symbol="book" label="Reading" detail={khatm.current ? paceWord(khatm.current.pace) : 'Off'} onPress={() => router.push('/khatm')} />
          {hifz && settings.goal !== 'keep' ? (
            <Row symbol="arrow.up.arrow.down" label="Order" detail={settings.direction === 'end' ? 'From the end' : 'From the beginning'} onPress={() => setOpen('order')} />
          ) : null}
          {hifz && settings.goal !== 'keep' ? (
            <Row symbol="flag" label="Finish date" detail={years ? `In ${years} ${years === 1 ? 'year' : 'years'}` : 'None'} onPress={() => setOpen('target')} />
          ) : null}
          <Row symbol="bell" label="Reminders" detail={remindersDetail} onPress={() => setOpen('reminders')} />
          <Row symbol="bolt" label="Streak goal" detail={settings.streakGoal ? `${settings.streakGoal} days` : 'None'} onPress={() => setOpen('streak')} />
          {/* The focus dial (lib/focus), once it means something: hidden below half a juz, where it would change nothing. */}
          {hifz && focusOffered ? <Row symbol="dial.medium" label="Focus" detail={FOCUS_LABEL[focusOf(settings)]} onPress={() => setFocusOpen(true)} /> : null}
          {/* What matters to them (lib/motives); each toggle replans as other settings do. */}
          <Row symbol="heart" label="What matters" detail={knownMotives(settings.motives).length ? `${knownMotives(settings.motives).length} chosen` : 'None'} onPress={() => setOpen('motives')} />
          <Row symbol="book.closed" label="Mushaf" detail={mushafOf(settings.mushaf).name} onPress={() => setOpen('mushaf')} />
          <Row symbol="speaker.wave.2" label="Sounds" detail={feedback.sounds ? 'On' : 'Off'} onPress={() => void setFeedback({ ...feedback, sounds: !feedback.sounds })} />
          <Row symbol="iphone.radiowaves.left.and.right" label="Haptics" detail={feedback.haptics ? 'On' : 'Off'} onPress={() => void setFeedback({ ...feedback, haptics: !feedback.haptics })} />
          {paceKinds.length ? <Row symbol="timer" label="Your pace" detail={paceSure ? 'Learned' : 'Still learning'} onPress={() => setOpen('pace')} /> : null}
          {hifz && byHeart.length ? <Row symbol="star" label="By heart" detail={String(byHeart.length)} onPress={() => router.push('/by-heart')} /> : null}
          {/* Only iOS has the dark theme. */}
          {Platform.OS === 'ios' ? (
            <Row symbol="circle.lefthalf.filled" label="Appearance" detail={APPEARANCES.find((a) => a.value === appearance)?.label} onPress={() => setOpen('appearance')} />
          ) : null}
        </View>
        {hifz ? (
          <>
            <Txt variant="micro" tone="muted" style={styles.heading}>
              Your plan
            </Txt>
            <PlanPreview snapshot={snapshot} settings={settings} now={now} onChange={updateSettings} agenda={agenda} />
          </>
        ) : null}
        {/* The reference keeps its one irreversible row apart, plain and grey, after a divider (#116). */}
        <View style={styles.divider} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Start over"
          accessibilityHint="Clears all progress after asking"
          onPress={() => {
            feel.select();
            confirmStartOver();
          }}
          style={({ pressed }) => [styles.quiet, pressed && { backgroundColor: color.surface }]}>
          <Txt variant="body" tone="muted">
            Start over
          </Txt>
        </Pressable>
      </ScrollView>

      <Sheet visible={open === 'days'} title="Days" message={when} onClose={close}>
        <View style={styles.cells}>
          {WEEKDAYS.map((name, i) => {
            const on = settings.days[i];
            return (
              <Cell
                key={name}
                size={cell}
                height={Math.round(cell * 1.5)}
                label={name.slice(0, 2)}
                selected={on}
                disabled={on && days === 1}
                accessibilityLabel={name}
                onPress={() => save({ ...settings, days: settings.days.map((d, j) => (j === i ? !d : d)) })}
              />
            );
          })}
        </View>
        <Button label="Done" onPress={close} />
      </Sheet>

      <Sheet visible={open === 'goal'} title="Goal" message={when} onClose={close}>
        {GOALS.map((g) => (
          <Choice key={g.value} label={g.label} selected={settings.goal === g.value} onPress={() => (g.value === 'parts' ? save({ ...settings, goal: g.value }) : pick({ ...settings, goal: g.value }))} />
        ))}
        {settings.goal === 'parts' ? (
          <>
            <View style={styles.cells}>
              {Array.from({ length: TOTAL_JUZ }, (_, i) => i + 1).map((juz) => {
                const on = settings.goalJuz.includes(juz);
                return (
                  <Cell
                    key={juz}
                    size={juzCell}
                    label={String(juz)}
                    selected={on}
                    accessibilityLabel={`Juz ${juz}`}
                    onPress={() => save({ ...settings, goalJuz: on ? settings.goalJuz.filter((j) => j !== juz) : [...settings.goalJuz, juz].sort((a, b) => a - b) })}
                  />
                );
              })}
            </View>
            <Button label="Done" disabled={settings.goalJuz.length === 0} onPress={close} />
          </>
        ) : null}
      </Sheet>

      <Sheet visible={open === 'hifz'} title="Add memorization" message="Mark what you know on the Quran tab." onClose={close}>
        {GOALS.map((g) => (
          <Choice key={g.value} label={g.label} onPress={() => pick({ ...settings, hifz: true, goal: g.value })} />
        ))}
      </Sheet>

      <Sheet visible={open === 'order'} title="Order" message={when} onClose={close}>
        <Choice label={`From the end (${surahs[surahs.length - 1].en})`} selected={settings.direction === 'end'} onPress={() => pick({ ...settings, direction: 'end' })} />
        <Choice label={`From the beginning (${surahs[0].en})`} selected={settings.direction === 'start'} onPress={() => pick({ ...settings, direction: 'start' })} />
      </Sheet>

      <Sheet visible={open === 'target'} title="Finish date" message={when} onClose={close}>
        {TARGETS.map((y) => (
          <Choice
            key={y}
            label={y ? `In ${y} ${y === 1 ? 'year' : 'years'}` : 'No target date'}
            selected={years === y}
            onPress={() => pick({ ...settings, targetAt: y ? now + y * 365 * DAY_MS : 0 })}
          />
        ))}
      </Sheet>

      <Sheet visible={open === 'streak'} title="Streak goal" onClose={close}>
        {STREAK_GOALS.map((d) => (
          <Choice key={d} label={`${d}-day streak`} selected={settings.streakGoal === d} onPress={() => pick({ ...settings, streakGoal: d })} />
        ))}
        <Choice label="No goal" selected={!settings.streakGoal} onPress={() => pick({ ...settings, streakGoal: 0 })} />
      </Sheet>

      <Sheet visible={open === 'motives'} title="What matters" message={when} onClose={close}>
        {MOTIVES.map((m) => (
          <Choice key={m} label={MOTIVE_LABEL[m]} selected={hasMotive(settings.motives, m)} onPress={() => save({ ...settings, motives: toggleMotive(settings.motives, m) })} />
        ))}
        <Button label="Done" onPress={close} />
      </Sheet>

      <FocusSheet visible={focusOpen} onClose={() => setFocusOpen(false)} />

      <Sheet visible={open === 'mushaf'} title="Mushaf" message="Only for page numbers." onClose={close}>
        {MUSHAFS.map((m) => (
          <Choice key={m.id} label={m.name} hint={m.layout ? `${m.layout.lines} lines` : 'No page numbers'} selected={settings.mushaf === m.id} onPress={() => pick({ ...settings, mushaf: m.id })} />
        ))}
      </Sheet>
      <RemindersSheet visible={open === 'reminders'} permission={permission} onClose={close} />
      <Sheet visible={open === 'appearance'} title="Appearance" message="The app reopens to change it." onClose={close}>
        {APPEARANCES.map((a) => (
          <Choice
            key={a.value}
            label={a.label}
            selected={appearance === a.value}
            onPress={() => {
              void setAppearance(a.value);
              close();
            }}
          />
        ))}
      </Sheet>
      <Sheet visible={open === 'pace'} title="Your pace" message={paceSure ? 'From your timer.' : 'Still learning. Time a few more.'} onClose={close}>
        <View>
          {paceKinds.map((k) => (
            <View key={k} style={styles.paceRow} accessible accessibilityLabel={`${PACE_LABEL[k]}, ${pace[k].sure ? '' : 'about '}${perLineText(pace[k].secondsPerLine)} a line`}>
              <Txt variant="body" style={styles.rowLabel}>
                {PACE_LABEL[k]}
              </Txt>
              <Txt variant="label" style={styles.bold}>
                {pace[k].sure ? '' : 'About '}
                {perLineText(pace[k].secondsPerLine)} a line
              </Txt>
            </View>
          ))}
        </View>
        <Button label="Done" onPress={close} />
        {pace.atDefaults ? null : <Button kind="text" label="Reset to defaults" onPress={confirmResetPace} />}
      </Sheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxl, gap: space.l },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 52, paddingHorizontal: space.xs, borderRadius: 12 },
  rowLabel: { flex: 1 },
  rowDetail: { maxWidth: '50%' },
  bold: { fontFamily: 'HankenGrotesk_700Bold' },
  paceRow: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 48, borderBottomWidth: 1, borderBottomColor: color.hairline },
  heading: { marginTop: space.l },
  divider: { height: 1, backgroundColor: color.hairline, marginTop: space.s },
  quiet: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space.xs, borderRadius: 12 },
  cells: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
});
