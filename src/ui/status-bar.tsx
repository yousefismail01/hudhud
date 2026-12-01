/**
 * Hides the status bar (the clock, battery) while `hidden`: the mushaf with its controls away, Lock in.
 *
 * The app's own build has view-controller-based status bar appearance (ios/…/Info.plist), so the native stack
 * owns the status bar and only the screen's `statusBarHidden` option moves it: expo-status-bar's `hidden` is
 * ignored there. Expo Go has it off, and there the screen option is refused (react-native-screens raises an
 * error) while expo-status-bar works. So each where it works.
 */
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { IN_EXPO_GO } from '@/constants/app';

export function HideStatusBar({ hidden }: { hidden: boolean }) {
  if (IN_EXPO_GO) return <StatusBar hidden={hidden} animated />;
  return <Stack.Screen options={{ statusBarHidden: hidden, statusBarAnimation: 'fade' }} />;
}
