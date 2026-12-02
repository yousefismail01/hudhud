// First: the flight recorder counts requests, so its fetch must be in place before the Supabase client takes fetch.
import '@/lib/flight-recorder';
import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useCallback, useEffect, useState } from 'react';

import { AppBoundary, RootError, ScreenError } from '@/components/app-error';
import { BackupPrompts } from '@/components/backup-sheets';
import { InviteCatcher, PendingInvite } from '@/components/invite';
import { Onboarding } from '@/components/onboarding';
import { StartupError } from '@/components/startup-error';
import { Colors } from '@/constants/theme';
import { applyAppearance, startAppearance } from '@/lib/appearance';
import { markInteractive, startCrashReporting, withCrashReporting } from '@/lib/crash-reporter';
import { DATABASE_NAME, migrate } from '@/lib/db';
import { installErrorHandler, noteRoute } from '@/lib/error-log';
import { AccountProvider } from '@/state/account';
import { BackupProvider } from '@/state/backup';
import { PooledProvider } from '@/state/pooled';
import { SocialProvider } from '@/state/social';
import { PushSync, usePushTaps } from '@/state/push';
import { ReminderSync, useReminderTaps } from '@/state/reminders';
import { StoreProvider, useSettings, useStoreActions } from '@/state/store';
import { setFeel } from '@/ui/core';
import { preloadSounds } from '@/ui/sound';
import { useScheme } from '@/ui/tokens';
import { FONTS, TypeProvider } from '@/ui/type';

// First, so the reporter is set up before anything can fail (release builds only; a no-op in development and Expo Go).
startCrashReporting();
SplashScreen.preventAutoHideAsync();
// The interface sounds load once, now, so the first tap plays without delay.
preloadSounds();
// The saved theme, read as the app opens, for native pieces (alerts, sheets, the keyboard) too.
// Android has only the light theme, and this keeps its native pieces light.
applyAppearance(startAppearance);
// Errors outside render (a tap's handler, a timer) are noted as the last error, then handled as before.
installErrorHandler();

/**
 * A render error shows a calm screen instead of closing the app, at three depths:
 * the router draws `ScreenError` in place of one screen that failed (the rest of
 * the app stays, Back works); `AppBoundary` below catches the providers, the gate
 * and onboarding; and the router draws this export in place of the whole layout
 * for anything that got past both, the layout itself included.
 */
export { RootError as ErrorBoundary };
// `anchor`: a screen opened cold by a link (/plan, /juz/30) has the tabs under it, so Back and the swipe go to Today.
export const unstable_settings = { screenErrorBoundary: ScreenError, anchor: '(tabs)' };

function RootLayout() {
  const scheme = useScheme();
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const colors = Colors[scheme];
  const theme = {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.accent,
      background: colors.background,
      card: colors.card,
      text: colors.text,
      border: colors.line,
    },
  };

  // The window behind the screens is the canvas of the app's own theme, so nothing of another colour shows at the
  // hand-over from the splash, under a swipe back, or behind a sheet (docs/IOS_NATIVE_STANDARDS.md, launch).
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(colors.background).catch(() => {});
  }, [colors.background]);

  // The splash stays up until the typefaces are in, so text never appears in a fallback face.
  // If they fail to load the app still opens, in the system faces.
  const [fontsReady, fontsFailed] = useFonts(FONTS);
  // A failure to open or migrate the database. The provider renders nothing after one,
  // so this layout shows the error, and a changed key remounts the provider to try again.
  const [dbError, setDbError] = useState<Error | null>(null);
  const [dbAttempt, setDbAttempt] = useState(0);
  // The provider calls this while rendering, so the state change is deferred.
  const onDbError = useCallback((error: Error) => {
    queueMicrotask(() => setDbError((previous) => previous ?? error));
  }, []);
  const retryDb = useCallback(() => {
    setDbError(null);
    setDbAttempt((n) => n + 1);
  }, []);
  if (!fontsReady && !fontsFailed) return null;

  return (
    <ThemeProvider value={theme}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <TypeProvider>
        <AppBoundary>
          {dbError ? (
            <StartupError error={dbError} onRetry={retryDb} />
          ) : (
            <SQLiteProvider key={dbAttempt} databaseName={DATABASE_NAME} onInit={migrate} onError={onDbError}>
              <StoreProvider>
                {/* Beside the store, not in it: the store is the only writer of what is on the phone. */}
                <AccountProvider>
                  {/* Signed in, the reciter's own data is backed up to their account, private to them (state/backup). */}
                  <BackupProvider>
                    {/* Reads the store, never writes it; shows nothing to anyone until sharing is turned on. */}
                    <SocialProvider>
                      {/* Opt-in anonymous ratings (state/pooled): told of each saved recitation, writes nothing of the store's. */}
                      <PooledProvider>
                        <Gate />
                      </PooledProvider>
                    </SocialProvider>
                    {/* The restore offer and the which-to-keep question, over whatever screen is up. */}
                    <BackupPrompts />
                  </BackupProvider>
                </AccountProvider>
              </StoreProvider>
            </SQLiteProvider>
          )}
        </AppBoundary>
      </TypeProvider>
    </ThemeProvider>
  );
}

// Wrapped as the crash reporter asks (it marks the first render); unchanged where it is not loaded.
export default withCrashReporting(RootLayout);

/** Shows onboarding until the reciter has told the app what they know. */
function Gate() {
  const { ready, failure, onboarded, feedback } = useSettings();
  const { retry } = useStoreActions();
  // The Sounds and Haptics switches reach `feel` here, for every screen.
  useEffect(() => setFeel(feedback), [feedback]);
  // Review galleries under /dev open in development even before onboarding.
  const pathname = usePathname();
  // Kept for the last-error note, set while rendering so it is already known when a screen below fails to draw.
  noteRoute(pathname);
  const dev = __DEV__ && pathname.startsWith('/dev');

  useEffect(() => {
    if (ready || failure) SplashScreen.hideAsync().catch(() => {});
    // Time to interactive for EAS Observe: the saved progress is read and the first real screen is up.
    if (ready) markInteractive();
  }, [ready, failure]);

  if (failure) return <StartupError error={failure} onRetry={retry} />;
  if (!ready) return null;
  if (!onboarded && !dev)
    return (
      <>
        <ReminderSync />
        {/* An invite link opened before setup is kept, and shown once the screens are up. */}
        <InviteCatcher />
        <Onboarding />
      </>
    );
  return (
    <>
      <ReminderSync />
      {/* Pushes from the server (an announcement, a friend request…): this phone's token, and what a push refreshes. */}
      <PushSync />
      <Screens />
      {/* After the screens, so the navigator is mounted before a cold-start tap navigates. */}
      <ReminderTaps />
      {/* Not on a /dev bench before setup: opening it there would leave the bench for onboarding. */}
      {onboarded ? <PendingInvite /> : null}
    </>
  );
}

/** Tapping a reminder opens Today. */
function ReminderTaps() {
  useReminderTaps();
  // A push opens the screen it is about (never over a recitation).
  usePushTaps();
  return null;
}

function Screens() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="juz/[juz]" />
      <Stack.Screen name="collection" />
      {/* Screens opened from a tab push in from the side, with Back (owner's choice, 2026-11-30: no drawers from the bottom). */}
      <Stack.Screen name="streak" />
      <Stack.Screen name="review" />
      <Stack.Screen name="settings" />
      <Stack.Screen name="by-heart" />
      <Stack.Screen name="goals" />
      <Stack.Screen name="week" />
      {/* The edge swipe leaves these until there is something to lose: the timer guard asks then, and once the work is saved the screen's own moments lead out (each sets `gestureEnabled`). */}
      <Stack.Screen name="recite" options={{ animation: 'fade' }} />
      <Stack.Screen name="read" options={{ animation: 'fade' }} />
      <Stack.Screen name="khatm" />
      <Stack.Screen name="log-session" />
      {/* Swiping right turns the page (right to left, as printed), so the edge swipe back is off: Back is in the header. */}
      <Stack.Screen name="mushaf" options={{ gestureEnabled: false, animation: 'fade' }} />
      {/* Quicker than the default slide (350 ms): the index is a glance away (owner, 2026-12-01). */}
      <Stack.Screen name="mushaf-index" options={{ animation: 'slide_from_bottom', animationDuration: 220 }} />
      {/* Choose reciter: a sheet over the reader, as the owner's design (its own Close). */}
      <Stack.Screen name="reciters" options={{ presentation: 'modal' }} />
      <Stack.Screen name="surah-info" options={{ presentation: 'modal' }} />
      <Stack.Screen name="tafsir" options={{ presentation: 'modal' }} />
      <Stack.Screen name="mushaf-search" options={{ animation: 'slide_from_bottom' }} />
      <Stack.Screen name="join/[code]" options={{ animation: 'slide_from_bottom' }} />
      <Stack.Screen name="add/[code]" options={{ animation: 'slide_from_bottom' }} />
    </Stack>
  );
}
