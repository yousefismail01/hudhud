/**
 * History's search and filters (owner's redesign, 2026-12-02). Pure.
 *
 * An entry is found by what it says and what it is: its title (the stretch recited, as it was named that day:
 * an old spelling of a surah stays in the log, so every spelling a surah has had finds it, lib/mushaf-search
 * `surahSpellings`), a surah's number, Arabic name or meaning, a juz ("juz 30": an entry naming a surah that
 * begins in it), its kind ("rescue", "reading") and its rating ("shaky"). Typing is forgiving: case, hyphens,
 * apostrophes and the article do not matter. The log keeps titles, not ranges, so a page number finds an entry
 * only when its title names the page.
 */
import { hizbRange, juzOfAyah, juzRange, quarterRange, surahs } from '@/data/quran';
import type { LogRow } from '@/lib/db';
import { READ_LOG } from '@/lib/khatm';
import { surahMatches, surahSpellings } from '@/lib/mushaf-search';
import { kindOfLog, type TaskKind } from '@/lib/plan';

export type EntryKind = TaskKind | 'read';
export type EntryRating = 'solid' | 'shaky' | 'weak' | 'unrated';
export type Sort = 'newest' | 'oldest';
export type HistoryFilter = { kinds: readonly EntryKind[]; ratings: readonly EntryRating[]; sort: Sort };
export const NO_FILTER: HistoryFilter = { kinds: [], ratings: [], sort: 'newest' };

export const KIND_WORD: Record<EntryKind, string> = { old: 'Old review', recent: 'Recent review', new: 'New ayahs', rescue: 'Rescue', read: 'Reading' };
export const RATING_WORD: Record<EntryRating, string> = { solid: 'Solid', shaky: 'Shaky', weak: 'Forgot', unrated: 'Not rated' };

export const entryKind = (logged: string): EntryKind | null => (logged === READ_LOG ? 'read' : kindOfLog(logged));
/** Reading is never rated; anything else the log keeps outside the three ratings is unrated. */
export const entryRating = (row: Pick<LogRow, 'kind' | 'rating'>): EntryRating =>
  row.kind !== READ_LOG && (row.rating === 'solid' || row.rating === 'shaky' || row.rating === 'weak') ? row.rating : 'unrated';

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’`\-–]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Every spelling of every surah, folded, longest first (so "An-Nas" never claims "An-Naba"'s title). */
const SPELLINGS: { n: number; folded: string }[] = surahs
  .flatMap((s) => surahSpellings(s).map((spelling) => ({ n: s.n, folded: fold(spelling) })))
  .sort((a, b) => b.folded.length - a.folded.length);

const mentioned = new Map<string, Set<number>>();
/** The surahs a title names, by any spelling they have had. Kept per title. */
export function surahsIn(title: string): ReadonlySet<number> {
  const known = mentioned.get(title);
  if (known) return known;
  let rest = ` ${fold(title)} `;
  const out = new Set<number>();
  for (const s of SPELLINGS) {
    // At a word's start, and not the beginning of a longer word ("an nas" is not in "an nasr 1 3").
    let at = rest.indexOf(` ${s.folded}`);
    while (at >= 0 && /[a-z]/.test(rest[at + 1 + s.folded.length] ?? '')) at = rest.indexOf(` ${s.folded}`, at + 1);
    if (at < 0) continue;
    out.add(s.n);
    // Taken: a shorter spelling inside it is not read again.
    rest = rest.slice(0, at + 1) + ' '.repeat(s.folded.length) + rest.slice(at + 1 + s.folded.length);
  }
  mentioned.set(title, out);
  return out;
}

const JUZ = /^juz\s*(\d{1,2})$/;

/** A title folded, kept per title (History asks for the same titles on every keystroke). */
const foldedTitles = new Map<string, string>();
function foldTitle(title: string): string {
  let out = foldedTitles.get(title);
  if (out === undefined) {
    out = fold(title);
    foldedTitles.set(title, out);
  }
  return out;
}

type Matcher = (row: Pick<LogRow, 'title' | 'kind' | 'rating'>) => boolean;

/**
 * What was typed, worked out once for every entry: its folding, the juz or number it names, the kinds and ratings
 * it begins, and the surahs it answers (`surahMatches` over the 114, not over each entry's surahs again). The test
 * of an entry is then lookups (History search was 44 ms on Hermes over a long log, against a 16 ms budget).
 */
function matcherOf(query: string): Matcher {
  const q = fold(query);
  if (!q) return () => true;
  // A juz, or a number alone (a surah's): exact, before any text match ("juz 3" is not "Juz 30", "18" not "An-Naba 1–18").
  const juz = JUZ.exec(q);
  if (juz) {
    const n = Number(juz[1]);
    return (row) => foldTitle(row.title) === `juz ${n}` || [...surahsIn(row.title)].some((s) => juzOfAyah(surahs[s - 1].start) === n);
  }
  if (/^\d+$/.test(q)) return (row) => surahsIn(row.title).has(Number(q));
  // Whole words of the title ("an nas" is not inside "an nasr"); a part of a surah's name is found below, by name.
  const words = new RegExp(`(^| )${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($| )`);
  const kinds = new Set((Object.keys(KIND_WORD) as EntryKind[]).filter((k) => fold(KIND_WORD[k]).startsWith(q)));
  const ratings = new Set((Object.keys(RATING_WORD) as EntryRating[]).filter((r) => r !== 'unrated' && fold(RATING_WORD[r]).startsWith(q)));
  // A surah's full name typed: that surah only ("An-Nas" is not An-Nasr); anything shorter, the forgiving match.
  const exact = SPELLINGS.filter((sp) => sp.folded === q).map((sp) => sp.n);
  const answers = new Set(exact.length ? exact : surahs.filter((surah) => surahMatches(query, surah)).map((surah) => surah.n));
  return (row) => {
    if (words.test(foldTitle(row.title))) return true;
    const kind = entryKind(row.kind);
    if (kind && kinds.has(kind)) return true;
    if (ratings.has(entryRating(row))) return true;
    for (const n of surahsIn(row.title)) if (answers.has(n)) return true;
    return false;
  };
}

/** The last query worked out: asked again for every entry, and as the filters change. */
let lastMatcher: { query: string; matches: Matcher } | null = null;
function matcherFor(query: string): Matcher {
  if (lastMatcher?.query !== query) lastMatcher = { query, matches: matcherOf(query) };
  return lastMatcher.matches;
}

/** Whether an entry answers what was typed (empty: every entry). */
export function entryMatches(query: string, row: Pick<LogRow, 'title' | 'kind' | 'rating'>): boolean {
  return matcherFor(query)(row);
}

/** The entries shown: those matching the search and filters, in the order asked. */
export function filterEntries<T extends Pick<LogRow, 'title' | 'kind' | 'rating' | 'at'>>(rows: readonly T[], query: string, filter: HistoryFilter, day?: string): T[] {
  const entryMatches = matcherFor(query);
  const out = rows.filter((r) => {
    if (day && (r as unknown as { day: string }).day !== day) return false;
    const kind = entryKind(r.kind);
    if (filter.kinds.length && (!kind || !filter.kinds.includes(kind))) return false;
    if (filter.ratings.length && !filter.ratings.includes(entryRating(r))) return false;
    return entryMatches(r);
  });
  return out.sort((a, b) => (filter.sort === 'newest' ? b.at - a.at : a.at - b.at));
}

/** How many filters are set (the filter button's badge). The sort is not a filter. */
export const filterCount = (f: HistoryFilter) => f.kinds.length + f.ratings.length;

/**
 * Where an entry's title points in the mushaf, for "Open in mushaf" and its juz: a surah named first (by any
 * spelling it has had) and its first ayah number ("Al-Waqi'ah 1–9", "Al-Baqarah 142 to Ali 'Imran 10"), a whole juz,
 * hizb or quarter ("Juz 2", "Hizb 5", "Hizb 3, second quarter"), or an older title's first page ("Pages 582–585").
 */
export function placeOfTitle(title: string): { ayah: number } | { page: number } | null {
  const pages = /^pages? (\d+)/i.exec(title) ?? /pages? from (\d+)/i.exec(title);
  if (pages) {
    const page = Number(pages[1]);
    return page >= 1 && page <= 604 ? { page } : null;
  }
  const quarter = /^hizb (\d+), (first|second|third|fourth) quarter/i.exec(title);
  if (quarter) return { ayah: quarterRange((Number(quarter[1]) - 1) * 4 + ['first', 'second', 'third', 'fourth'].indexOf(quarter[2].toLowerCase()) + 1).start };
  const hizb = /^hizb (\d+)/i.exec(title);
  if (hizb && Number(hizb[1]) >= 1 && Number(hizb[1]) <= 60) return { ayah: hizbRange(Number(hizb[1])).start };
  const juzOf = /^juz (\d+)/i.exec(title);
  if (juzOf && Number(juzOf[1]) >= 1 && Number(juzOf[1]) <= 30) return { ayah: juzRange(Number(juzOf[1])).start };
  const folded = fold(title);
  const first = SPELLINGS.find((s) => folded.startsWith(s.folded) && !/[a-z]/.test(folded[s.folded.length] ?? ''));
  if (!first) return null;
  const surah = surahs[first.n - 1];
  const n = /^\s*(\d+)/.exec(folded.slice(first.folded.length));
  const ayah = Math.min(surah.ayahs, Math.max(1, Number(n?.[1] ?? 1)));
  return { ayah: surah.start + ayah - 1 };
}
