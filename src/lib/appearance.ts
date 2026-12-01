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
 * made and applied at launch (app/_layout.tsx), so the first frame is already in
 * the chosen theme. Until 2026-12-01 a fixed theme was baked into the tokens and a
 * change reopened the app, for fear some native colours (borders, shadows) would
 * follow the phone rather than the override; now the override is the one way.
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
 * A changed choice takes effect at once (owner, 2026-12-01): the override changes the app's appearance, the
 * native dynamic colours follow it, and `useScheme` (React Native's colour scheme, which reports the override)
 * redraws whatever reads colours in JavaScript.
 */
export function switchAppearance(choice: AppearanceChoice): void {
  applyAppearance(choice);
}
