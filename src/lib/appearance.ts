import { reloadAppAsync } from 'expo';
import { openDatabaseSync } from 'expo-sqlite';
import { Appearance, Platform } from 'react-native';

import { DATABASE_NAME } from '@/lib/db';

/** The reciter's theme: follow the phone, or always light, or always dark. */
export type AppearanceChoice = 'system' | 'light' | 'dark';

/** The `settings` key that holds the choice. */
export const APPEARANCE_KEY = 'appearance';

export const APPEARANCES: { value: AppearanceChoice; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

/** A saved choice; anything unreadable follows the phone. */
export function readAppearance(saved: string | null): AppearanceChoice {
  return saved === 'light' || saved === 'dark' ? saved : 'system';
}

/** Only iOS has the dark theme (its colours are native dynamic colours); Android and web stay light. */
export const THEMED = Platform.OS === 'ios';

/**
 * The choice as the app opened with it, read synchronously before any style is
 * made, so the first frame is already in the chosen theme. A fixed Light or Dark
 * is baked into the tokens as plain colours: iOS resolves some native colours
 * (borders, shadows) against the phone's own appearance rather than an app's
 * override, so an override alone would leave them in the wrong theme.
 */
export const startAppearance: AppearanceChoice = (() => {
  if (!THEMED) return 'light';
  try {
    const db = openDatabaseSync(DATABASE_NAME);
    try {
      const row = db.getFirstSync<{ value: string }>('SELECT value FROM settings WHERE key = ?', APPEARANCE_KEY);
      return readAppearance(row?.value ?? null);
    } finally {
      db.closeSync();
    }
  } catch {
    // First launch (no settings table yet) or an unreadable store: follow the phone.
    return 'system';
  }
})();

/** Sets native pieces (alerts, sheets, the keyboard, the status bar) to the choice. */
export function applyAppearance(choice: AppearanceChoice): void {
  if (Platform.OS === 'web') return;
  if (!THEMED) {
    Appearance.setColorScheme('light');
    return;
  }
  Appearance.setColorScheme(choice === 'system' ? 'unspecified' : choice);
}

/**
 * A changed choice takes effect by reopening the app (in about a second), since
 * the tokens are fixed when it opens. Following the phone needs no reload while
 * the app already follows it.
 */
export function switchAppearance(choice: AppearanceChoice): void {
  if (choice === startAppearance) {
    applyAppearance(choice);
    return;
  }
  applyAppearance(choice);
  void reloadAppAsync('Appearance changed').catch(() => {});
}
