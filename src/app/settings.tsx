import { router } from '@/lib/router';
import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { openPage, openReport } from '@/components/open-link';
import { PooledSheet } from '@/components/pooled-sheet';
import { RemindersSheet } from '@/components/reminders-sheet';
import { APP } from '@/constants/app';
import { SUPPORT_EMAIL, SUPPORT_URL } from '@/constants/links';
import { APPEARANCES } from '@/lib/appearance';
import { paceWord } from '@/lib/khatm';
import { type PaceCategory, perLineText } from '@/lib/pace';
import { clockText, readReminders, readTimeOfDay } from '@/lib/reminders';
import { versionText } from '@/lib/support';
import { useAccount } from '@/state/account';
import { usePooled } from '@/state/pooled';
import { useNotificationPermission } from '@/state/reminders';
import { useStore } from '@/state/store';
import { confirm } from '@/ui/confirm';
import { Button, NavBar } from '@/ui/core';
import { GroupedList, ListNote, ListRow, ListScroll, SwitchRow } from '@/ui/list';
import { Choice, Sheet } from '@/ui/sheet';
import { color, space, useLines } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

type Open = 'reminders' | 'appearance' | 'pace' | 'report' | 'pooled' | null;

const PACE_LABEL: Record<PaceCategory, string> = { review: 'Review', fresh: 'New lines', relearn: 'Relearning', read: 'Reading' };

/**
 * Settings: grouped lists of line icons, chevrons and switches (Q-050): who you are, practice, the app, support,
 * and Start over apart at the foot. The plan's own settings are one row deep, in `/plan`.
 */
export default function SettingsScreen() {
  const lines = useLines();
  const { settings, startOver, pace, resetPace, khatm, feedback, setFeedback, appearance, setAppearance } = useStore();
  const account = useAccount();
  const hifz = settings.hifz !== false;
  const [open, setOpen] = useState<Open>(null);
  const permission = useNotificationPermission();
  const pooled = usePooled();
  const close = () => setOpen(null);

  const confirmStartOver = async () => {
    if (!(await confirm({ title: 'Start over', message: 'This clears all your progress, Noor and awards. It cannot be undone.', confirm: 'Start over', destructive: true }))) return;
    router.back();
    startOver();
  };

  const reminders = readReminders(settings.reminders);
  const timeOfDay = readTimeOfDay(settings.timeOfDay);
  const remindersValue = !reminders.on ? 'Off' : permission.status === 'denied' ? 'Blocked' : timeOfDay ? clockText(timeOfDay.minutes) : 'On';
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
  const confirmResetPace = async () => {
    if (await confirm({ title: 'Reset pace?', message: 'Your timings are cleared.', confirm: 'Reset', destructive: true })) void resetPace().then(close);
  };

  const profile = account.user ? account.profile : null;
  const accountValue = profile ? profile.displayName || `@${profile.handle}` : account.configured && account.ready && !account.user ? 'Sign in' : undefined;

  return (
    <SafeAreaView style={styles.screen}>
      <NavBar title="Settings" onBack={() => router.back()} />
      <ListScroll>
        <GroupedList>
          <ListRow symbol="person" title="Account" detail={accountValue} onPress={() => router.push('/account')} />
          {/* What friends, groups and classmates see. Only with accounts set up: there is nothing to share without one. */}
          {account.configured ? <ListRow symbol="person.2" title="Sharing" onPress={() => router.push('/sharing')} /> : null}
        </GroupedList>

        <GroupedList title="Practice">
          <ListRow symbol="checklist" title="Your plan" detail={hifz ? `${settings.minutes} min` : days === 7 ? 'Every day' : `${days} days`} onPress={() => router.push('/plan')} />
          <ListRow symbol="book" title="Reading" detail={khatm.current ? paceWord(khatm.current.pace) : 'Off'} onPress={() => router.push('/khatm')} />
          {/* Every preference is reachable from here: the reader's own settings too (UX_JOURNEY_AUDIT 13). */}
          <ListRow symbol="text.book.closed" title="Mushaf" onPress={() => router.push('/mushaf-settings')} />
          <ListRow symbol="bell" title="Reminders" detail={remindersValue} onPress={() => setOpen('reminders')} />
          {/* Off: Begin on the recite screen goes straight to the rating; the pace learns only from timed recitations. */}
          {hifz ? <SwitchRow symbol="stopwatch" label="Time my recitations" value={feedback.timer} onChange={(timer) => void setFeedback({ ...feedback, timer })} /> : null}
          {paceKinds.length ? <ListRow symbol="timer" title="Your pace" detail={paceSure ? 'Learned' : 'Learning'} onPress={() => setOpen('pace')} /> : null}
        </GroupedList>

        <GroupedList title="App">
          {/* Only iOS has the dark theme. */}
          {Platform.OS === 'ios' ? (
            <ListRow symbol="circle.lefthalf.filled" title="Appearance" detail={APPEARANCES.find((a) => a.value === appearance)?.label} onPress={() => setOpen('appearance')} />
          ) : null}
          <SwitchRow symbol="speaker.wave.2" label="Sounds" value={feedback.sounds} onChange={(sounds) => void setFeedback({ ...feedback, sounds })} />
          <SwitchRow symbol="iphone.radiowaves.left.and.right" label="Haptics" value={feedback.haptics} onChange={(haptics) => void setFeedback({ ...feedback, haptics })} />
          {/* Opt-in anonymous ratings (state/pooled), signed in or out. Only with the project set up: there is nowhere to send without it. */}
          {pooled.configured ? <ListRow symbol="chart.bar" title="Help improve Hudhud" detail={pooled.on ? 'On' : 'Off'} onPress={() => setOpen('pooled')} /> : null}
        </GroupedList>

        <GroupedList title="Support">
          <ListRow symbol="info.circle" title="About" onPress={() => router.push('/about')} />
          <ListRow symbol="lifepreserver" title="Help" external onPress={() => void openPage(SUPPORT_URL)} />
          <ListRow symbol="flag" title="Report a problem" external onPress={() => void openReport().then((sent) => (sent ? null : setOpen('report')))} />
        </GroupedList>

        <View style={styles.foot}>
          {/* Log out lives in Account only, asked first there. */}
          <GroupedList>
            <ListRow destructive title="Start over" accessibilityHint="Clears all progress after asking" onPress={() => void confirmStartOver()} />
          </GroupedList>
          <ListNote>{versionText(APP)}</ListNote>
        </View>
      </ListScroll>

      <RemindersSheet visible={open === 'reminders'} permission={permission} onClose={close} />
      <PooledSheet visible={open === 'pooled'} onClose={close} />
      <Sheet visible={open === 'appearance'} title="Appearance" onClose={close}>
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
            <View key={k} style={[styles.paceRow, { borderBottomColor: lines.hairline }]} accessible accessibilityLabel={`${PACE_LABEL[k]}, ${pace[k].sure ? '' : 'about '}${perLineText(pace[k].secondsPerLine)} a line`}>
              <Txt variant="body" style={styles.fill}>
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
      {/* No mail app took the report: say where to write, and offer the help page. */}
      <Sheet visible={open === 'report'} title="Write to us" message="No mail app is set up on this phone." onClose={close}>
        <Txt variant="label" selectable center style={styles.address}>
          {SUPPORT_EMAIL}
        </Txt>
        <Button
          kind="outline"
          label="Open help page"
          onPress={() => {
            close();
            void openPage(SUPPORT_URL);
          }}
        />
      </Sheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  fill: { flex: 1 },
  bold: { fontFamily: face.bold },
  paceRow: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 48, borderBottomWidth: 1 },
  address: { fontSize: 18, paddingVertical: space.s },
  foot: { gap: space.s },
});
