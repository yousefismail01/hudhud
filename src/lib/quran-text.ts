/**
 * The Quran's Uthmani text (Tanzil, CC BY 3.0; scripts/build-quran-text.py), one string per ayah, for
 * copying, sharing and searching in the mushaf. The pages themselves are drawn from the QCF fonts, never
 * from this text. Read on first use, not at launch (1.3 MB).
 */
import { ayahRef } from '@/data/quran';

let ayahs: readonly string[] | null = null;

function all(): readonly string[] {
  if (!ayahs) {
    // Deferred: required the first time the text is wanted, not when this module loads.
    ayahs = (require('@/data/quran-text.json') as { ayahs: string[] }).ayahs;
  }
  return ayahs;
}

/** An ayah's text by global id (1..6236). */
export const ayahText = (id: number): string => all()[id - 1] ?? '';

/** Every ayah's text, in order (search). */
export const allAyahText = (): readonly string[] => all();

/** "Al-Mulk 67:1": how a shared or copied ayah is named. */
export function ayahCitation(id: number): string {
  const { surah, ayah } = ayahRef(id);
  return `${surah.en} ${surah.n}:${ayah}`;
}

/** What Copy and Share give: the Arabic, the translation when there is one, and where it is from. */
export function shareText(id: number, translation: string | null): string {
  return [ayahText(id), translation, `— ${ayahCitation(id)}`].filter(Boolean).join('\n\n');
}
