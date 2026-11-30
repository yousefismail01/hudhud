/**
 * The translation for the mushaf's translation view and the ayah sheet: Saheeh International with its footnotes,
 * from QUL, bundled (scripts/build-translation.py; lib/translation-files.ts). Owner's decision, 2026-11-30:
 * translations come from QUL, and only Saheeh for now; the Quran.com downloads are gone. A saved choice of
 * any other id reads as Saheeh.
 *
 * Pure: the catalogue, and the bundled text cleaned and its footnotes placed.
 */
export type TranslationInfo = { id: number; name: string; language: string; rtl?: boolean };

export const TRANSLATIONS: readonly TranslationInfo[] = [{ id: 20, name: 'Saheeh International', language: 'English' }];

export const DEFAULT_TRANSLATION = 20;

export const translationOf = (id: number) => TRANSLATIONS.find((t) => t.id === id) ?? TRANSLATIONS[0];

const ENTITIES: Record<string, string> = { '&amp;': '&', '&quot;': '"', '&#39;': "'", '&lt;': '<', '&gt;': '>', '&nbsp;': ' ' };

/** A text as plain words: footnote markers and tags out, entities decoded, spaces tidied. */
export function cleanTranslation(text: string): string {
  return text
    .replace(/<sup[^>]*>.*?<\/sup>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&(amp|quot|#39|lt|gt|nbsp);/g, (m) => ENTITIES[m] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
}

/** A footnote in a translation's text: after the character at `at` of the cleaned text, its number, its note. */
export type Footnote = { at: number; n: string; note: string };

const NOTE_MARK = /<sup foot_note="?(\d+)"?>(\d+)<\/sup>/gi;
/** A character no translation contains, standing in for a marker while the rest of the text is cleaned. */
const HOLD = '';

/**
 * A text with footnote markers as `cleanTranslation` gives it, and where each marker was: so the cleaned text
 * is the same one copied and shared, and the markers can be drawn into it. Markers whose note is unknown are
 * dropped.
 */
export function notedText(raw: string, notes: Readonly<Record<string, string>>): { text: string; footnotes: Footnote[] } {
  const found: { n: string; note: string }[] = [];
  const held = raw.replace(NOTE_MARK, (_, id: string, n: string) => {
    const note = notes[id];
    if (!note) return '';
    found.push({ n, note });
    return HOLD;
  });
  // The same cleaning as `cleanTranslation`, the held markers kept (a space before one is dropped, as the marker sat on the word).
  const cleaned = cleanTranslation(held).replace(new RegExp(`\\s+${HOLD}`, 'g'), HOLD);
  const footnotes: Footnote[] = [];
  let text = '';
  for (const ch of cleaned) {
    if (ch === HOLD) {
      const next = found[footnotes.length];
      if (next) footnotes.push({ at: text.length, ...next });
    } else text += ch;
  }
  return { text, footnotes };
}
