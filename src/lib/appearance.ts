import { Appearance, Platform } from 'react-native';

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

/**
 * Applies the choice to the whole app, native pieces (alerts, sheets, the
 * keyboard) included. Only iOS has the dark theme (its colours are native
 * dynamic colours); Android stays light whatever is chosen.
 */
export function applyAppearance(choice: AppearanceChoice): void {
  if (Platform.OS === 'web') return;
  if (Platform.OS !== 'ios') {
    Appearance.setColorScheme('light');
    return;
  }
  Appearance.setColorScheme(choice === 'system' ? 'unspecified' : choice);
}
