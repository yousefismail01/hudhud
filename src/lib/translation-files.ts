/**
 * The translation on the phone (lib/translations.ts): Saheeh International, bundled with its footnotes from QUL,
 * so it reads offline from the first launch. Nothing is downloaded (owner's decision, 2026-11-30); translations
 * an earlier build downloaded from Quran.com are deleted once, as nothing reads them. Kept in memory once read.
 */
import { Directory, Paths } from 'expo-file-system';
import { useEffect, useState } from 'react';

import { cleanTranslation, type Footnote, notedText } from './translations';

/** The translation that ships in the app (scripts/build-translation.py). */
export const BUNDLED_TRANSLATION = 20;

type Bundled = { texts: string[]; notes: Record<string, string> };
const bundled = (): Bundled => require('@/data/translation-20.json') as Bundled;

let cleaned: string[] | null = null;
let swept = false;

/** Earlier builds' downloads (documents/translations), no longer read: removed once. */
function sweepDownloads(): void {
  if (swept) return;
  swept = true;
  try {
    const old = new Directory(Paths.document, 'translations');
    if (old.exists) old.delete();
  } catch {
    // Only space: tried again next launch.
  }
}

/** Every ayah's text, cleaned. Any id reads as the bundled translation (the only one). */
export function loadTranslation(_id: number): Promise<string[]> {
  sweepDownloads();
  try {
    cleaned ??= bundled().texts.map(cleanTranslation);
    return Promise.resolve(cleaned);
  } catch (error) {
    return Promise.reject(error);
  }
}

export type TranslationState = { state: 'ready'; texts: string[] } | { state: 'loading' } | { state: 'failed'; retry: () => void };

/**
 * A translation for a screen, loaded while `wanted`. The texts are kept in the hook's own state once loaded:
 * read only from the module's `memory`, the React Compiler memoises that read by `id` and the screen stays on
 * "Loading…" after the load (seen on the ayah sheet).
 */
export function useTranslation(id: number, wanted: boolean): TranslationState {
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<{ id: number; attempt: number; texts: string[] | null } | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    loadTranslation(id).then(
      (texts) => live && setOutcome({ id, attempt, texts }),
      () => live && setOutcome({ id, attempt, texts: null }),
    );
    return () => {
      live = false;
    };
  }, [id, wanted, attempt]);
  if (outcome && outcome.id === id && outcome.texts) return { state: 'ready', texts: outcome.texts };
  if (outcome && outcome.id === id && outcome.attempt === attempt && !outcome.texts) return { state: 'failed', retry: () => setAttempt((n) => n + 1) };
  return { state: 'loading' };
}

/** Each ayah's footnotes in the bundled translation, worked out the first time an ayah asks (lib/translations `notedText`). */
const notesByAyah = new Map<number, Footnote[]>();

/** An ayah's footnotes (Saheeh International's, from the bundle). */
export function footnotesOf(_id: number, ayah: number): Footnote[] {
  if (ayah < 1 || ayah > 6236) return [];
  const known = notesByAyah.get(ayah);
  if (known) return known;
  const { texts, notes } = bundled();
  const { footnotes } = notedText(texts[ayah - 1], notes);
  notesByAyah.set(ayah, footnotes);
  return footnotes;
}
