/**
 * Reminders, the thin native side: the notification permission, keeping the
 * device's scheduled reminders equal to `planReminders` (lib/reminders), and
 * opening Today when one is tapped. Local notifications only, which Expo Go
 * supports; nothing here is remote push.
 */
import * as Notifications from 'expo-notifications';
import { IosAuthorizationStatus } from 'expo-notifications';
import { usePathname } from 'expo-router';
import { router } from '@/lib/router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { useCameBack } from '@/components/came-back';

import { diffReminders, planReminders, readReminders, readTimeOfDay, type Reminder, REMINDER_PREFIX, signatureOf, todayLine } from '@/lib/reminders';
import { dayKey } from '@/lib/strength';
import { useProgress, useSettings, useToday } from '@/state/store';

// A reminder that arrives while the app is open still shows, quietly.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

export type Permission = 'granted' | 'denied' | 'undetermined';

function permissionOf(status: Notifications.NotificationPermissionsStatus): Permission {
  if (Platform.OS === 'ios' && status.ios) {
    const s = status.ios.status;
    if (s === IosAuthorizationStatus.AUTHORIZED || s === IosAuthorizationStatus.PROVISIONAL || s === IosAuthorizationStatus.EPHEMERAL) return 'granted';
    return s === IosAuthorizationStatus.DENIED ? 'denied' : 'undetermined';
  }
  if (status.granted) return 'granted';
  return status.canAskAgain ? 'undetermined' : 'denied';
}

/**
 * The permission as it stands (null until read), re-read whenever the app
 * comes back (the reciter may have changed it in Settings), and `ask`, which
 * shows the system prompt. Call `ask` only from a primer or a switch the
 * reciter pressed: never on its own.
 */
export function useNotificationPermission(): { status: Permission | null; ask: () => Promise<Permission> } {
  const [status, setStatus] = useState<Permission | null>(null);
  const reread = useRef<() => unknown>(() => {});
  useEffect(() => {
    let live = true;
    const read = () =>
      Notifications.getPermissionsAsync()
        .then((s) => live && setStatus(permissionOf(s)))
        .catch(() => live && setStatus('undetermined'));
    reread.current = read;
    void read();
    return () => {
      live = false;
    };
  }, []);
  // Changed in Settings while away: only a real return reads it again (not every alert or system sheet closing).
  useCameBack(() => void reread.current());
  const ask = useCallback(async () => {
    try {
      const next = permissionOf(await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } }));
      setStatus(next);
      return next;
    } catch {
      return 'undetermined' as Permission;
    }
  }, []);
  return { status, ask };
}

const content = (r: Pick<Reminder, 'title' | 'body'>, signature?: string): Notifications.NotificationContentInput => ({
  title: r.title,
  body: r.body,
  sound: 'default',
  // Tapping opens Today (see useReminderTaps); the signature lets a later sync see what this one says.
  data: { url: '/', ...(signature ? { signature } : {}) },
});

/** Makes the device's reminders exactly `wanted`: no duplicates, no orphans, others' notifications untouched. */
async function syncTo(wanted: Reminder[]): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const { cancel, schedule } = diffReminders(
    scheduled.map((n) => ({ id: n.identifier, signature: typeof n.content.data?.signature === 'string' ? n.content.data.signature : null })),
    wanted,
  );
  for (const id of cancel) await Notifications.cancelScheduledNotificationAsync(id);
  for (const r of schedule) {
    await Notifications.scheduleNotificationAsync({
      identifier: r.id,
      content: content(r, signatureOf(r)),
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.at },
    });
  }
}

// One sync at a time; a newer request replaces one still waiting.
let running: Promise<void> = Promise.resolve();

/**
 * Keeps reminders in step with the plan. Mounted once, beside the screens: it
 * re-plans whenever today's plan, the log, the streak, the settings or the
 * clock change (the store refreshes the clock on foreground and at midnight),
 * so finishing the last task cancels today's reminder. Before onboarding, with
 * reminders off or without permission, it clears every reminder of ours.
 */
export function ReminderSync() {
  const { ready, onboarded, plan, reading, lighterMinutes } = useToday();
  const { log, streak, now, khatm, pausedDays } = useProgress();
  const { settings } = useSettings();
  const { status } = useNotificationPermission();
  useEffect(() => {
    if (!ready || status === null) return;
    const switches = readReminders(settings.reminders);
    const time = readTimeOfDay(settings.timeOfDay);
    const allowed = onboarded && status === 'granted' && switches.on && time !== null;
    const wanted = allowed
      ? planReminders({
          now: Date.now(),
          days: settings.days,
          time,
          reminders: switches,
          today: plan,
          recitedToday: log.some((r) => r.day === dayKey(now)),
          streak,
          minutes: settings.minutes,
          // Lighter days (lib/pause): worded for the smaller day, and no streak reminder on one.
          paused: (day: string) => pausedDays.has(day),
          lighterMinutes,
          reading: reading?.left ? { minutes: reading.minutes } : null,
          readingOnly: settings.hifz === false && !!khatm.current,
        })
      : [];
    const timer = setTimeout(() => {
      running = running.then(() => syncTo(wanted)).catch(() => {});
    }, 300);
    return () => clearTimeout(timer);
  }, [ready, onboarded, status, settings, plan, log, streak, now, reading, khatm, pausedDays, lighterMinutes]);
  return null;
}

/** Tapping a reminder opens Today, unless a recitation is open (it is not interrupted). Also after a cold start. */
export function useReminderTaps() {
  const pathname = usePathname();
  const where = useRef(pathname);
  useEffect(() => {
    where.current = pathname;
  }, [pathname]);
  useEffect(() => {
    const open = (response: Notifications.NotificationResponse | null) => {
      // Only a tap on the reminder itself (not a dismissal), and only on one of ours.
      if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
      const { identifier, content: shown } = response.notification.request;
      const url = shown.data?.url;
      if (typeof url !== 'string' || !(identifier.startsWith(REMINDER_PREFIX) || identifier.startsWith('test:'))) return;
      // Handled once: a later launch must not replay it.
      Notifications.clearLastNotificationResponse();
      if (where.current.startsWith('/recite') || where.current.startsWith('/focus')) return;
      try {
        router.navigate(url as '/');
      } catch {
        // The navigator is not ready: the app opens on Today anyway at launch.
      }
    };
    // A cold start from a tap: the response that launched the app (expo-notifications SDK 58: getLastNotificationResponse).
    open(Notifications.getLastNotificationResponse());
    const subscription = Notifications.addNotificationResponseReceivedListener(open);
    return () => subscription.remove();
  }, []);
}

/** Development only: a reminder with today's wording, `seconds` from now, outside the managed set. */
export async function scheduleTestReminder(plan: Parameters<typeof todayLine>[0], seconds = 60): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    identifier: 'test:reminder',
    content: content({ title: 'Time to recite', body: todayLine(plan) ?? 'All done for today' }),
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds },
  });
}
