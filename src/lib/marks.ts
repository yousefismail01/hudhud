/**
 * Bookmarks and highlights in the mushaf (app/mushaf.tsx): the reciter's own marks on ayahs, kept in the
 * `mushaf_marks` setting (so they travel with the backup and the export), written only by the store.
 *
 * Pure. A bookmark is an ayah (its page is worked out when shown); a highlight is one ayah in one colour.
 * `readMarks` is tolerant: malformed entries are dropped, never a failure. Newest first, capped.
 */
import { TOTAL_AYAHS } from '@/data/quran';

export const MARKS_KEY = 'mushaf_marks';

/** The colours an ayah can be highlighted in (their meaning is the reciter's). */
export const HIGHLIGHT_COLORS = ['gold', 'emerald', 'blue', 'coral', 'violet'] as const;
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];

export type Bookmark = { ayah: number; day: string };
export type Highlight = { ayah: number; color: HighlightColor; day: string };
export type Marks = { bookmarks: Bookmark[]; highlights: Highlight[] };

export const NO_MARKS: Marks = { bookmarks: [], highlights: [] };

/** At most this many of each: a list that long is no longer a set of marks. */
export const MAX_MARKS = 1000;

const isAyah = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= TOTAL_AYAHS;
const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isColor = (c: unknown): c is HighlightColor => (HIGHLIGHT_COLORS as readonly unknown[]).includes(c);

export function readMarks(text: string | null | undefined): Marks {
  if (!text) return NO_MARKS;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return NO_MARKS;
  }
  if (!raw || typeof raw !== 'object') return NO_MARKS;
  const { bookmarks, highlights } = raw as { bookmarks?: unknown; highlights?: unknown };
  const seen = new Set<number>();
  const marks: Marks = {
    bookmarks: (Array.isArray(bookmarks) ? bookmarks : [])
      .filter((b): b is Bookmark => !!b && isAyah(b.ayah) && isDay(b.day))
      .filter((b) => !seen.has(b.ayah) && !!seen.add(b.ayah))
      .slice(0, MAX_MARKS)
      .map((b) => ({ ayah: b.ayah, day: b.day })),
    highlights: [],
  };
  seen.clear();
  marks.highlights = (Array.isArray(highlights) ? highlights : [])
    .filter((h): h is Highlight => !!h && isAyah(h.ayah) && isColor(h.color) && isDay(h.day))
    .filter((h) => !seen.has(h.ayah) && !!seen.add(h.ayah))
    .slice(0, MAX_MARKS)
    .map((h) => ({ ayah: h.ayah, color: h.color, day: h.day }));
  return marks;
}

export const isBookmarked = (marks: Marks, ayah: number) => marks.bookmarks.some((b) => b.ayah === ayah);

/** Adds a bookmark on an ayah, or takes it off if there is one. */
export function withBookmark(marks: Marks, ayah: number, day: string): Marks {
  if (isBookmarked(marks, ayah)) return { ...marks, bookmarks: marks.bookmarks.filter((b) => b.ayah !== ayah) };
  return { ...marks, bookmarks: [{ ayah, day }, ...marks.bookmarks].slice(0, MAX_MARKS) };
}

/** Highlights an ayah in a colour (replacing its colour), or clears it with null. */
export function withHighlight(marks: Marks, ayah: number, color: HighlightColor | null, day: string): Marks {
  const rest = marks.highlights.filter((h) => h.ayah !== ayah);
  return { ...marks, highlights: color ? [{ ayah, color, day }, ...rest].slice(0, MAX_MARKS) : rest };
}

/** Each highlighted ayah's colour, for drawing a page. */
export function highlightMap(marks: Marks): ReadonlyMap<number, HighlightColor> {
  return new Map(marks.highlights.map((h) => [h.ayah, h.color]));
}
