import { router } from '@/lib/router';
import { useState } from 'react';
import { Alert, Platform, StyleSheet, View } from 'react-native';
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
import { Button, NavBar } from '@/ui/core';
import { Footnote, Row, RowList, Rule, SwitchRow } from '@/ui/rows';
import { Choice, Sheet } from '@/ui/sheet';
import { color, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

type Open = 'reminders' | 'appearance' | 'pace' | 'report' | 'pooled' | null;

const PACE_LABEL: Record<PaceCategory, string> = { review: 'Review', fresh: 'New lines', relearn: 'Relearning', read: 'Reading' };

/**
 * Settings, as the reference's (#116): a plain list of line icons, chevrons and
 * switches; hairlines between groups; the quiet grey block at the foot. The plan's
 * own settings are one row deep, in `/plan`.
 */
export default function SettingsScreen() {
  const { settings, startOver, pace, resetPace, khatm, feedback, setFeedback, appearance, setAppearance } = useStore();
  const account = useAccount();
  const hifz = settings.hifz !== false;
  const [open, setOpen] = useState<Open>(null);
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const permission = useNotificationPermission();
  const pooled = usePooled();
  const close = () => setOpen(null);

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

  const logOut = async () => {
    setLeaving(true);
    setLeaveError(null);
    const result = await account.signOut();
    setLeaving(false);
    if (result.status === 'error') setLeaveError(result.message);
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
  const confirmResetPace = () =>
    Alert.alert('Reset pace?', 'Your timings are cleared.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Reset', style: 'destructive', onPress: () => void resetPace().then(close) },
    ]);

  const profile = account.user ? account.profile : null;
  const accountValue = profile ? profile.displayName || `@${profile.handle}` : account.configured && account.ready && !account.user ? 'Sign in' : undefined;

  return (
    <SafeAreaView style={styles.screen}>
      <NavBar close title="Settings" onBack={() => router.back()} />
      <RowList>
        <Row symbol="person" label="Account" value={accountValue} onPress={() => router.push('/account')} />
        {/* What friends, groups and classmates see. Only with accounts set up: there is nothing to share without one. */}
        {account.configured ? <Row symbol="person.2" label="Sharing" onPress={() => router.push('/sharing')} /> : null}
        <Row symbol="checklist" label="Your plan" value={hifz ? `${settings.minutes} min` : days === 7 ? 'Every day' : `${days} days`} onPress={() => router.push('/plan')} />
        <Row symbol="book" label="Reading" value={khatm.current ? paceWord(khatm.current.pace) : 'Off'} onPress={() => router.push('/khatm')} />
        <Row symbol="bell" label="Reminders" value={remindersValue} onPress={() => setOpen('reminders')} />
        {/* Only iOS has the dark theme. */}
        {Platform.OS === 'ios' ? (
          <Row symbol="circle.lefthalf.filled" label="Appearance" value={APPEARANCES.find((a) => a.value === appearance)?.label} onPress={() => setOpen('appearance')} />
        ) : null}
        <SwitchRow symbol="speaker.wave.2" label="Sounds" value={feedback.sounds} onChange={(sounds) => void setFeedback({ ...feedback, sounds })} />
        <SwitchRow symbol="iphone.radiowaves.left.and.right" label="Haptics" value={feedback.haptics} onChange={(haptics) => void setFeedback({ ...feedback, haptics })} />
        {paceKinds.length ? <Row symbol="timer" label="Your pace" value={paceSure ? 'Learned' : 'Learning'} onPress={() => setOpen('pace')} /> : null}
        {/* Opt-in anonymous ratings (state/pooled), signed in or out. Only with the project set up: there is nowhere to send without it. */}
        {pooled.configured ? <Row symbol="chart.bar" label="Help improve Hudhud" value={pooled.on ? 'On' : 'Off'} onPress={() => setOpen('pooled')} /> : null}

        <Rule />
        <Row symbol="info.circle" label="About" onPress={() => router.push('/about')} />
        <Row symbol="lifepreserver" label="Help" external onPress={() => void openPage(SUPPORT_URL)} />
        <Row symbol="flag" label="Report a problem" external onPress={() => void openReport().then((sent) => (sent ? null : setOpen('report')))} />

        <Rule />
        {account.user ? <Row tone="quiet" bare label="Log out" busy={leaving} onPress={() => void logOut()} /> : null}
        {leaveError ? <Footnote>{leaveError}</Footnote> : null}
        <Row tone="quiet" label="Legal" onPress={() => router.push('/legal')} />
        <Row tone="quiet" bare label="Start over" accessibilityHint="Clears all progress after asking" onPress={confirmStartOver} />
        <Footnote>{versionText(APP)}</Footnote>
      </RowList>

      <RemindersSheet visible={open === 'reminders'} permission={permission} onClose={close} />
      <PooledSheet visible={open === 'pooled'} onClose={close} />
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
  bold: { fontFamily: 'HankenGrotesk_700Bold' },
  paceRow: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 48, borderBottomWidth: 1, borderBottomColor: color.hairline },
  address: { fontSize: 18, paddingVertical: space.s },
});
