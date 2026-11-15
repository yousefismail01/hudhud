import { useFonts } from 'expo-font';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Appearance } from 'react-native';

import { Onboarding } from '@/components/onboarding';
import { Colors } from '@/constants/theme';
import { DATABASE_NAME, migrate } from '@/lib/db';
import { StoreProvider, useStore } from '@/state/store';
import { FONTS, TypeProvider } from '@/ui/type';

SplashScreen.preventAutoHideAsync();
// The app is dark only; this also darkens native pieces such as the tab bar and alerts.
Appearance.setColorScheme('dark');

export default function RootLayout() {
  const base = DarkTheme;
  const colors = Colors.dark;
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

  // The splash stays up until the typefaces are in, so text never appears in a fallback face.
  // If they fail to load the app still opens, in the system faces.
  const [fontsReady, fontsFailed] = useFonts(FONTS);
  if (!fontsReady && !fontsFailed) return null;

  return (
    <ThemeProvider value={theme}>
      <StatusBar style="light" />
      <TypeProvider>
        <SQLiteProvider databaseName={DATABASE_NAME} onInit={migrate}>
          <StoreProvider>
            <Gate />
          </StoreProvider>
        </SQLiteProvider>
      </TypeProvider>
    </ThemeProvider>
  );
}

/** Shows onboarding until the reciter has told the app what they know. */
function Gate() {
  const { ready, onboarded } = useStore();

  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;
  if (!onboarded) return <Onboarding />;
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="juz/[juz]" />
      <Stack.Screen name="collection" />
      <Stack.Screen name="streak" options={{ animation: 'slide_from_bottom' }} />
      <Stack.Screen name="begin" options={{ animation: 'fade', gestureEnabled: false }} />
      <Stack.Screen name="field" options={{ animation: 'fade', gestureEnabled: false }} />
      <Stack.Screen name="review" options={{ animation: 'slide_from_bottom' }} />
      <Stack.Screen name="settings" options={{ animation: 'slide_from_bottom' }} />
      <Stack.Screen name="recite" options={{ animation: 'fade', gestureEnabled: false }} />
    </Stack>
  );
}
