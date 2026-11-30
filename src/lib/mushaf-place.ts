/**
 * Where the reader (app/mushaf.tsx) was left: the last page open, kept on this phone only (the key-value
 * store, like the flight recorder), never in the progress database, the backup or the export. A damaged
 * or missing value reads as no place.
 */
import Storage from 'expo-sqlite/kv-store';

import { type ShadeBy } from './mushaf-shade';
import { TRANSLATIONS } from './translations';
import { type QcfStyle, readPage } from './qcf';

const KEY = 'hudhud.mushaf.page';

export function lastPage(): number | null {
  try {
    return readPage(Storage.getItemSync(KEY));
  } catch {
    return null;
  }
}

export function keepPage(page: number): void {
  try {
    Storage.setItemSync(KEY, String(page));
  } catch {
    // Only a convenience: the reader opens at the start next time.
  }
}

/** How the reader shows the Quran and with what: a preference of this phone's. */
/** `script`: the pages in tajweed colour (light or dark with the app's theme) or plain. */
/** `pinned`: reciters pinned to the top of the reciter list (app/reciters.tsx), in the order the reciter arranged them. */
export type ReaderPrefs = { mode: 'page' | 'translation'; translation: number; reciter: string; shade: ShadeBy; script: 'tajweed' | 'plain'; pinned: string[] };
export const DEFAULT_PREFS: ReaderPrefs = { mode: 'page', translation: 20, reciter: 'Alafasy_128kbps', shade: 'themes', script: 'tajweed', pinned: [] };
const RECITER_ID = /^[\w.-]+$/;
const PREFS_KEY = 'hudhud.mushaf.prefs';

/** The page fonts' style for these preferences and the theme being drawn. */
export const styleOf = (prefs: ReaderPrefs, scheme: 'light' | 'dark'): QcfStyle => (prefs.script === 'plain' ? 'plain' : scheme === 'dark' ? 'tajweed-dark' : 'tajweed-light');

/** Saved preferences, any damaged or missing field read as its default. */
export function readPrefs(text: string | null): ReaderPrefs {
  try {
    const raw = text ? (JSON.parse(text) as Partial<ReaderPrefs>) : {};
    return {
      mode: raw.mode === 'translation' ? 'translation' : 'page',
      // Only a translation the app has (Saheeh alone since 2026-11-30): an earlier choice reads as the default.
      translation: TRANSLATIONS.some((t) => t.id === raw.translation) ? (raw.translation as number) : DEFAULT_PREFS.translation,
      reciter: typeof raw.reciter === 'string' && RECITER_ID.test(raw.reciter) ? raw.reciter : DEFAULT_PREFS.reciter,
      // 'hifz' (shading by hifz state, dropped) reads as the default.
      shade: raw.shade === 'off' ? 'off' : DEFAULT_PREFS.shade,
      script: raw.script === 'plain' ? 'plain' : DEFAULT_PREFS.script,
      // Each id once, in order; anything else dropped.
      pinned: Array.isArray(raw.pinned) ? [...new Set(raw.pinned.filter((id): id is string => typeof id === 'string' && RECITER_ID.test(id)))] : [],
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function readerPrefs(): ReaderPrefs {
  try {
    return readPrefs(Storage.getItemSync(PREFS_KEY));
  } catch {
    return DEFAULT_PREFS;
  }
}

export function keepPrefs(prefs: ReaderPrefs): void {
  try {
    Storage.setItemSync(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // A convenience only.
  }
}
