/**
 * Translations for the mushaf's translation view (app/mushaf.tsx): a short list a reciter would look for,
 * each downloaded once from Quran.com's API (`/quran/translations/<id>`: all 6,236 ayahs in order) and
 * kept on the phone (lib/translation-files.ts). Owner's decision, 2026-11-30: offered on demand; the
 * licence of each is its publisher's (credited by name in the picker and on Credits).
 *
 * Pure: the catalogue, cleaning the API's text, and checking a file is whole.
 */
import { TOTAL_AYAHS } from '@/data/quran';

export type TranslationInfo = { id: number; name: string; language: string; rtl?: boolean };

/** Quran.com resource ids (checked against `/resources/translations` on 2026-11-30). */
export const TRANSLATIONS: readonly TranslationInfo[] = [
  { id: 20, name: 'Saheeh International', language: 'English' },
  { id: 85, name: 'Abdel Haleem', language: 'English' },
  { id: 84, name: 'Taqi Usmani', language: 'English' },
  { id: 203, name: 'Hilali & Khan', language: 'English' },
  { id: 19, name: 'Pickthall', language: 'English' },
  { id: 22, name: 'Yusuf Ali', language: 'English' },
  { id: 57, name: 'Transliteration', language: 'English' },
  { id: 54, name: 'Junagarhi', language: 'Urdu', rtl: true },
  { id: 234, name: 'Jalandhari', language: 'Urdu', rtl: true },
  { id: 33, name: 'Ministry of Religious Affairs', language: 'Indonesian' },
  { id: 39, name: 'Basmeih', language: 'Malay' },
  { id: 77, name: 'Diyanet', language: 'Turkish' },
  { id: 161, name: 'Taisirul Quran', language: 'Bengali' },
  { id: 31, name: 'Hamidullah', language: 'French' },
  { id: 27, name: 'Bubenheim & Elyas', language: 'German' },
  { id: 83, name: 'Isa Garcia', language: 'Spanish' },
  { id: 45, name: 'Kuliev', language: 'Russian' },
];

export const DEFAULT_TRANSLATION = 20;

export const translationOf = (id: number) => TRANSLATIONS.find((t) => t.id === id) ?? TRANSLATIONS[0];

export const translationUrl = (id: number) => `https://api.quran.com/api/v4/quran/translations/${id}`;

const ENTITIES: Record<string, string> = { '&amp;': '&', '&quot;': '"', '&#39;': "'", '&lt;': '<', '&gt;': '>', '&nbsp;': ' ' };

/** The API's text as plain words: footnote markers and tags out, entities decoded, spaces tidied. */
export function cleanTranslation(text: string): string {
  return text
    .replace(/<sup[^>]*>.*?<\/sup>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&(amp|quot|#39|lt|gt|nbsp);/g, (m) => ENTITIES[m] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
}

/** The API's response as one cleaned text per ayah, or null when it is not all 6,236 strings. */
export function parseTranslation(body: unknown): string[] | null {
  const list = (body as { translations?: unknown })?.translations;
  if (!Array.isArray(list) || list.length !== TOTAL_AYAHS) return null;
  const out: string[] = [];
  for (const item of list) {
    const text = (item as { text?: unknown })?.text;
    if (typeof text !== 'string') return null;
    out.push(cleanTranslation(text));
  }
  return out;
}

/** A saved file (one string per ayah) read back, or null when damaged. */
export function readSaved(text: string): string[] | null {
  try {
    const list = JSON.parse(text) as unknown;
    return Array.isArray(list) && list.length === TOTAL_AYAHS && list.every((t) => typeof t === 'string') ? (list as string[]) : null;
  } catch {
    return null;
  }
}
