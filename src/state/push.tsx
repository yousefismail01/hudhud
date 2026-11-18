/**
 * Push notifications, the thin native side: registering this phone's push
 * token with the reciter's account, opening the right screen when a push is
 * tapped, and reading again what a push arriving in the foreground made stale.
 * The rules are in `lib/push` (pure, tested); who is told and what it says is
 * the server's.
 *
 * It never asks for the notification permission: the reminder primer and the
 * Reminders switch are the only ask. With permission already given and an
 * account signed in, the token is registered at launch, when either becomes
 * true later, and whenever the system hands out a new token. Signed out, in
 * Expo Go, on a simulator or without an EAS project id, it does nothing.
 */
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { usePathname } from 'expo-router';
import { router } from '@/lib/router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { APP } from '@/constants/app';
import { mayOpenOver, PUSH_DEFAULTS, PUSH_SWITCHES, type PushSettings, readPush, readPushSettings, refreshOf, routeOfPush, shouldRegister, tokenLooksRight } from '@/lib/push';
import { holdPushDevice } from '@/lib/push-device';
import { createRegistrar } from '@/lib/push-register';
import { supabase } from '@/lib/supabase';
import { useAccount } from '@/state/account';
import { useNotificationPermission } from '@/state/reminders';
import { useSocial } from '@/state/social';

const projectId = (): string | null => {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: unknown } } | undefined;
  const id = extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  return typeof id === 'string' && id ? id : null;
};

/** Registers the Expo push token for a device token with the account; resolves whether it was kept. Asks the system nothing. */
async function send(deviceToken: string): Promise<boolean> {
  const id = projectId();
  if (!supabase || !id) return false;
  const devicePushToken = { type: Platform.OS === 'android' ? 'android' : 'ios', data: deviceToken } as Notifications.DevicePushToken;
  const token = (await Notifications.getExpoPushTokenAsync({ projectId: id, devicePushToken })).data;
  if (!tokenLooksRight(token)) return false;
  const { data, error } = await supabase.rpc('register_push_device', { p_token: token, p_platform: Platform.OS, p_version: APP.version });
  if (error || data !== 'ok') return false;
  holdPushDevice(token);
  return true;
}

const deviceToken = async (): Promise<string> => {
  const token = await Notifications.getDevicePushTokenAsync();
  return typeof token.data === 'string' ? token.data : JSON.stringify(token.data);
};

/**
 * Mounted once, beside the screens (inside the account and social providers).
 * Registers the device, and handles pushes that arrive or are tapped.
 */
export function PushSync() {
  const { user } = useAccount();
  const { status } = useNotificationPermission();
  const social = useSocial();
  const userId = user?.id ?? null;

  const wanted = shouldRegister({
    permission: status,
    userId,
    projectId: projectId(),
    physical: Device.isDevice,
    expoGo: Constants.executionEnvironment === ExecutionEnvironment.StoreClient,
    platform: Platform.OS,
  });

  // At launch, on sign-in, and when permission is given later (the permission hook re-reads on every return to the app).
  // Never ask for the token from the listener: asking makes the system announce it again (lib/push-register).
  useEffect(() => {
    if (!wanted) return;
    const registrar = createRegistrar({ deviceToken, send });
    void registrar.register();
    // The system may replace the token while the app runs: register the one it gives.
    const subscription = Notifications.addPushTokenListener((given) => {
      if (typeof given.data === 'string') void registrar.tokenGiven(given.data);
    });
    return () => subscription.remove();
  }, [wanted, userId]);

  // In the foreground the banner shows (the handler in state/reminders); what it is about is read again.
  const fresh = useRef(social);
  useEffect(() => {
    fresh.current = social;
  }, [social]);
  useEffect(() => {
    const subscription = Notifications.addNotificationReceivedListener((notification) => {
      const push = readPush(notification.request.content.data);
      if (!push) return;
      const what = refreshOf(push);
      const s = fresh.current;
      if (!s.available) return;
      if (what.friends) void s.friendsView(undefined, true).catch(() => {});
      if (what.groups) void s.refreshGroups().catch(() => {});
      if (what.group) void s.groupView(what.group, true).catch(() => {});
    });
    return () => subscription.remove();
  }, []);

  return null;
}

/** Tapping a push opens the screen it is about, unless a recitation or reading is open. Also after a cold start. */
export function usePushTaps() {
  const pathname = usePathname();
  const where = useRef(pathname);
  useEffect(() => {
    where.current = pathname;
  }, [pathname]);
  useEffect(() => {
    const open = (response: Notifications.NotificationResponse | null) => {
      if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
      // Only the server's pushes: a local reminder is `useReminderTaps`'s.
      const push = readPush(response.notification.request.content.data);
      if (!push) return;
      // Handled once: a later launch must not replay it.
      Notifications.clearLastNotificationResponse();
      if (!mayOpenOver(where.current)) return;
      try {
        router.navigate(routeOfPush(push) as '/');
      } catch {
        // The navigator is not ready: the app opens where it would have.
      }
    };
    open(Notifications.getLastNotificationResponse());
    const subscription = Notifications.addNotificationResponseReceivedListener(open);
    return () => subscription.remove();
  }, []);
}

/**
 * The four switches of Settings → Reminders → "From your groups", kept on the
 * server. `settings` is null until read (or signed out); a change shows at
 * once and goes back if the server refuses it.
 */
export function usePushSettings(active: boolean): { settings: PushSettings | null; set: (key: keyof PushSettings, on: boolean) => void } {
  const { user } = useAccount();
  const userId = user?.id ?? null;
  // Kept with whose they are: another account (or none) never sees the last one's switches.
  const [read, setRead] = useState<{ user: string; settings: PushSettings | null } | null>(null);
  const settings = active && userId && read?.user === userId ? read.settings : null;
  const setSettings = useCallback(
    (next: (now: PushSettings | null) => PushSettings | null) =>
      setRead((now) => (userId ? { user: userId, settings: next(now?.user === userId ? now.settings : null) } : null)),
    [userId],
  );
  useEffect(() => {
    if (!active || !userId || !supabase) return;
    let live = true;
    supabase.rpc('my_push_settings').then(
      // A project without the push migration answers an error: the section is then not shown.
      ({ data, error }) => live && setSettings(() => (error ? null : readPushSettings(data))),
      () => live && setSettings(() => null),
    );
    return () => {
      live = false;
    };
  }, [active, userId, setSettings]);
  const set = useCallback((key: keyof PushSettings, on: boolean) => {
    const param = PUSH_SWITCHES.find((s) => s.key === key)?.param;
    if (!supabase || !param) return;
    setSettings((now) => ({ ...(now ?? PUSH_DEFAULTS), [key]: on }));
    supabase.rpc('set_push_settings', { [param]: on }).then(
      ({ data, error }) => setSettings((now) => (error || !data ? (now ? { ...now, [key]: !on } : now) : readPushSettings(data))),
      () => setSettings((now) => (now ? { ...now, [key]: !on } : now)),
    );
  }, [setSettings]);
  return { settings, set };
}
