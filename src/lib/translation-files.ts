/**
 * A translation on the phone (lib/translations.ts). Saheeh International ships in the app; any other is read
 * from the documents directory if downloaded
 * before, otherwise fetched once from Quran.com's API, cleaned, and saved there (about 1 MB each). Kept in
 * memory once read. The request carries nothing about the reciter: a plain GET of a public resource.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { useEffect, useState } from 'react';

import { cleanTranslation, parseTranslation, readSaved, translationUrl } from './translations';

/** The translation that ships in the app (scripts/build-translation.py). */
export const BUNDLED_TRANSLATION = 20;

const memory = new Map<number, string[]>();
const loading = new Map<number, Promise<string[]>>();

function fileOf(id: number): File {
  const dir = new Directory(Paths.document, 'translations');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return new File(dir, `${id}.json`);
}

export function loadTranslation(id: number): Promise<string[]> {
  const known = memory.get(id);
  if (known) return Promise.resolve(known);
  const pending = loading.get(id);
  if (pending) return pending;
  const job = (async () => {
    // Saheeh International is in the app: offline from the first launch.
    if (id === BUNDLED_TRANSLATION) {
      const bundled = (require('@/data/translation-20.json') as { texts: string[] }).texts;
      return bundled.map(cleanTranslation);
    }
    const file = fileOf(id);
    if (file.exists) {
      const saved = readSaved(await file.text());
      if (saved) return saved;
    }
    const res = await fetch(translationUrl(id));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const texts = parseTranslation(await res.json());
    if (!texts) throw new Error('Incomplete translation');
    file.write(JSON.stringify(texts));
    return texts;
  })().then((texts) => {
    memory.set(id, texts);
    return texts;
  });
  loading.set(id, job);
  job.catch(() => undefined).finally(() => loading.delete(id));
  return job;
}

export type TranslationState = { state: 'ready'; texts: string[] } | { state: 'loading' } | { state: 'failed'; retry: () => void };

/** A translation for a screen, loaded while `wanted`. */
export function useTranslation(id: number, wanted: boolean): TranslationState {
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<{ id: number; attempt: number; failed: boolean } | null>(null);
  useEffect(() => {
    if (!wanted || memory.has(id)) return;
    let live = true;
    loadTranslation(id).then(
      () => live && setOutcome({ id, attempt, failed: false }),
      () => live && setOutcome({ id, attempt, failed: true }),
    );
    return () => {
      live = false;
    };
  }, [id, wanted, attempt]);
  const texts = memory.get(id);
  if (texts) return { state: 'ready', texts };
  if (outcome && outcome.id === id && outcome.attempt === attempt && outcome.failed) return { state: 'failed', retry: () => setAttempt((n) => n + 1) };
  return { state: 'loading' };
}
