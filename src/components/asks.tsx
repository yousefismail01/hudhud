import { useCallback, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AccountOffer } from '@/components/account-offer';
import { Rise } from '@/components/motion';
import { StreakGoal } from '@/components/streak-celebration';
import { TimeSteppers } from '@/components/time-steppers';
import { type Ask, type Asks, firstRecitedDay, nextAsk, sameTime } from '@/lib/asks';
import { wantsReminders } from '@/lib/motives';
import { readTimeOfDay, type TimeOfDay } from '@/lib/reminders';
import { dayKey } from '@/lib/strength';
import { useAccount } from '@/state/account';
import { useNotificationPermission } from '@/state/reminders';
import { useStore } from '@/state/store';
import { Button } from '@/ui/core';
import { announce } from '@/ui/states';
import { OnboardingArt, remindersArt } from '@/ui/onboarding-art';
import { color, margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * "Not now" on the streak goal: not asked again until the app is next opened.
 * Kept in memory only; the goal itself is a setting, and Settings can set it any time.
 */
let goalDeclined = false;

/**
 * Which question, if any, follows a recitation's moments (lib/asks has the
 * rule). `afterStreak` is whether a streak moment was just shown: the streak
 * goal is only asked then. Pass `asks` to ask about a state newer than the render's.
 */
export function useNextAsk(): (afterStreak: boolean, asks?: Asks) => Ask | null {
  const { asks: saved, settings, log } = useStore();
  const account = useAccount();
  const { status } = useNotificationPermission();
  const configured = account.configured;
  const signedIn = !!account.session;
  const set = settings.timeOfDay != null || settings.reminders != null;
  const hasGoal = !!settings.streakGoal;
  return useCallback(
    (afterStreak, asks = saved) => {
      const today = dayKey(Date.now());
      return nextAsk({
        asks,
        today,
        // The first recited day asks nothing (lib/asks): the log already holds today's recitation.
        firstDay: firstRecitedDay(
          log.map((row) => row.day),
          today,
        ),
        goal: afterStreak && !hasGoal && !goalDeclined,
        reminders: { set, permission: status },
        account: { configured, signedIn },
      });
    },
    [saved, log, hasGoal, set, status, configured, signedIn],
  );
}

/**
 * The questions after a recitation, one screen at a time, starting at `first`
 * (from `useNextAsk`): each answer is recorded, then the next question the rule
 * allows is shown, or `onDone` is called. Nothing here advances by itself.
 */
export function AskFlow({ first, onDone }: { first: Ask; onDone: () => void }) {
  const { settings, updateSettings, markAsked } = useStore();
  const next = useNextAsk();
  const [ask, setAsk] = useState<Ask>(first);
  // The streak goal is only ever the first question, so what follows never asks it.
  const answered = async (kind: Ask) => {
    const then = next(false, await markAsked(kind));
    if (then) setAsk(then);
    else onDone();
  };

  if (ask === 'goal') {
    return (
      <StreakGoal
        onDone={async (days) => {
          // A goal that did not save throws: StreakGoal says so and the question stays, to try again.
          await updateSettings({ ...settings, streakGoal: days });
          await answered('goal');
        }}
        onSkip={() => {
          goalDeclined = true;
          void answered('goal');
        }}
      />
    );
  }
  if (ask === 'reminders') {
    return (
      <ReminderAsk
        recommended={wantsReminders(settings)}
        onDone={async (choice) => {
          // "Not now" saves nothing: it is only recorded as asked.
          if (choice) await updateSettings({ ...settings, timeOfDay: choice.time, reminders: { on: choice.on, streak: true } }).catch(() => {});
          await answered('reminders');
        }}
      />
    );
  }
  return <AccountOffer onDone={() => void answered('account')} />;
}

/**
 * "Same time tomorrow?" (the reference's reminder primer, #20, asked once the
 * first recitation is done): the time just recited at, which can be changed,
 * and the choice. "Remind me" shows the system prompt, and only then, and only
 * while it was never answered; "Not now" goes on without asking.
 */
function ReminderAsk({ recommended, onDone }: { recommended: boolean; onDone: (choice: { time: TimeOfDay; on: boolean } | null) => Promise<void> }) {
  const { width, height } = useWindowDimensions();
  const { settings } = useStore();
  const permission = useNotificationPermission();
  const [time, setTime] = useState<TimeOfDay>(() => readTimeOfDay(settings.timeOfDay) ?? sameTime(new Date()));
  const [busy, setBusy] = useState(false);
  // The owner's picture already has Hudhud in it, holding the bell: the page's one bird.
  const art = Math.round(Math.min(Math.min(width, 480) * 0.5, height * 0.24));
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.primer}>
        <Rise style={styles.art}>
          <OnboardingArt name={remindersArt} size={art} />
        </Rise>
        <Rise delay={120} style={styles.words}>
          {recommended ? (
            <Txt variant="micro" tone="emerald" center>
              Suggested for a daily habit
            </Txt>
          ) : null}
          <Txt variant="display" center accessibilityRole="header" lineBreakStrategyIOS="push-out">
            Same time tomorrow?
          </Txt>
          <Txt variant="body" tone="muted" center>
            A reminder on your days.
          </Txt>
        </Rise>
        <Rise delay={200} style={styles.time}>
          <TimeSteppers compact minutes={time.minutes} onChange={(minutes) => setTime((current) => ({ ...current, minutes }))} />
        </Rise>
      </View>
      <View style={styles.footer}>
        <Button
          label="Remind me"
          busy={busy}
          onPress={async () => {
            setBusy(true);
            const granted = permission.status === 'granted' || (permission.status !== 'denied' && (await permission.ask()) === 'granted');
            // A denied permission is said, not swallowed: the time is still kept, reminders stay off.
            if (!granted) announce('Notifications are off. You can turn them on in Settings.');
            await onDone({ time, on: granted });
            setBusy(false);
          }}
        />
        <Button kind="outline" label="Not now" disabled={busy} onPress={() => void onDone(null)} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas, paddingHorizontal: margin.screen },
  primer: { flex: 1, justifyContent: 'center', gap: space.xl },
  art: { alignItems: 'center' },
  words: { gap: space.s, paddingHorizontal: space.s },
  time: { gap: space.m, paddingHorizontal: space.l },
  footer: { gap: space.s, paddingTop: space.s, paddingBottom: space.s },
});
