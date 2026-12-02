/**
 * Where the reader (app/mushaf.tsx) was left: the last page open, kept on this phone only (the key-value
 * store, like the flight recorder), never in the progress database, the backup or the export. A damaged
 * or missing value reads as no place.
 */
import Storage from 'expo-sqlite/kv-store';

import { DEFAULT_RECITER, knownReciter } from './audio-reciters';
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

const HOLD_HINT_KEY = 'hudhud.mushaf.holdHint';
/** What the reader says once about its one hidden gesture: an ayah's actions and a surah's introduction open on a hold. */
export const HOLD_HINT = 'Hold an ayah for its actions, or a title for its surah.';
let holdHintDone: boolean | null = null;

/** The reader's hint is still owed: until an ayah or a title has been held, or the reader that showed it has closed. Storage that fails reads as already said. */
export function holdHintDue(): boolean {
  if (holdHintDone === null) {
    try {
      holdHintDone = Storage.getItemSync(HOLD_HINT_KEY) !== null;
    } catch {
      holdHintDone = true;
    }
  }
  return !holdHintDone;
}

/** The hint has been said (or the gesture found): never again on this phone. */
export function holdHintSeen(): void {
  if (holdHintDone) return;
  holdHintDone = true;
  try {
    Storage.setItemSync(HOLD_HINT_KEY, '1');
  } catch {
    // A convenience only: it may be said once more.
  }
}

/**
 * A place chosen in the index or search for the reader under it. The reader says it is open (`readerOpened`), the
 * index hands the place over (`choosePlace`) and goes back, and the reader takes it as it comes back into focus
 * (`takePlace`): choosing a surah or a result moves the reader there instead of stacking a second one. With no
 * reader open nothing is kept (`choosePlace` answers false and the caller opens one). In memory only.
 */
export type ChosenPlace = { page: number; ayah?: number };
let readers = 0;
let chosen: ChosenPlace | null = null;

/** A reader mounted; call what it returns as it unmounts. */
export function readerOpened(): () => void {
  readers += 1;
  let open = true;
  return () => {
    if (!open) return;
    open = false;
    readers -= 1;
    if (readers === 0) chosen = null;
  };
}

/** Hands a place to the open reader. False when there is none: nothing is kept. */
export function choosePlace(place: ChosenPlace): boolean {
  if (readers === 0) return false;
  chosen = place;
  return true;
}

/** The place handed over, once. */
export function takePlace(): ChosenPlace | null {
  const place = chosen;
  chosen = null;
  return place;
}

/** How the reader shows the Quran and with what: a preference of this phone's. */
/** `script`: the pages in tajweed colour (light or dark with the app's theme) or plain. */
/** `pinned`: reciters pinned to the top of the reciter list (app/reciters.tsx), in the order the reciter arranged them. */
/** `rate`: the recitation's speed (lib/ayah-player), one of `SPEEDS`. */
/** `size`: the translation view's text size as a share of the standard (a pinch changes it), `SIZE_MIN` to `SIZE_MAX`. */
export type ReaderPrefs = { mode: 'page' | 'translation'; translation: number; reciter: string; shade: ShadeBy; script: 'tajweed' | 'plain'; pinned: string[]; rate: number; size: number };
export const DEFAULT_PREFS: ReaderPrefs = { mode: 'page', translation: 20, reciter: DEFAULT_RECITER, shade: 'themes', script: 'tajweed', pinned: [], rate: 1, size: 1 };
export const SIZE_MIN = 0.8;
export const SIZE_MAX = 1.8;
/**
 * A pinch's scale applied to a size, kept in range and to a twentieth. The reader follows the fingers by scaling
 * what is drawn and sets the text once, when the pinch ends (`zoomDuring` is the scale drawn meanwhile), so the
 * step only has to be fine enough that the text set lands where the fingers left it.
 */
export const sizeAfter = (size: number, pinch: number): number => Math.round(Math.max(SIZE_MIN, Math.min(SIZE_MAX, size * pinch)) * 20) / 20;
/** What is drawn during a pinch: the fingers' scale, held to the sizes the text can take (it stops where the text would). */
export const zoomDuring = (size: number, pinch: number): number => Math.max(SIZE_MIN, Math.min(SIZE_MAX, size * pinch)) / size;
/** The recitation speeds offered, slowest first (Mushaf settings; the player card steps through them). */
export const SPEEDS = [0.75, 1, 1.25, 1.5] as const;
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
      // A reciter the app has (QUL, 2026-12-01); any other (a pre-QUL id) reads as the default.
      reciter: typeof raw.reciter === 'string' && RECITER_ID.test(raw.reciter) ? (knownReciter(raw.reciter) ?? DEFAULT_PREFS.reciter) : DEFAULT_PREFS.reciter,
      // 'hifz' (shading by hifz state, dropped) reads as the default.
      shade: raw.shade === 'off' ? 'off' : DEFAULT_PREFS.shade,
      script: raw.script === 'plain' ? 'plain' : DEFAULT_PREFS.script,
      // Each id once, in order; anything else dropped.
      pinned: Array.isArray(raw.pinned) ? [...new Set(raw.pinned.filter((id): id is string => typeof id === 'string' && RECITER_ID.test(id)).map(knownReciter).filter((id): id is string => id !== null))] : [],
      rate: SPEEDS.some((s) => s === raw.rate) ? (raw.rate as number) : DEFAULT_PREFS.rate,
      size: typeof raw.size === 'number' && raw.size >= SIZE_MIN && raw.size <= SIZE_MAX ? sizeAfter(raw.size, 1) : DEFAULT_PREFS.size,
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
