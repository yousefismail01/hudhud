/**
 * Mutashabihat: verses that closely resemble verses elsewhere, where a reciter
 * most easily slips from one passage into another. The pairs come from
 * src/data/mutashabihat.json (see src/data/MUTASHABIHAT.md); nothing here
 * adds a pair the source does not state.
 *
 * A "verse" here is the passage the source names: usually one ayah, sometimes
 * a run of two to six that resemble another run as a whole.
 */
import data from '@/data/mutashabihat.json';
import { type AyahRange, ayahRef, TOTAL_AYAHS } from '@/data/quran';
import type { Snapshot } from '@/lib/snapshot';
import { AyahState } from '@/lib/strength';

/** A verse (or passage) and the verses it resembles, both in mushaf order. */
export type Similar = { verse: AyahRange; like: AyahRange[] };
/** One verse in the passage and one verse it resembles. */
export type Resemblance = { verse: AyahRange; like: AyahRange; known: boolean };
export type Watch = {
  /** Resemblances whose other verse the reciter has memorized: the real risk. */
  known: Resemblance[];
  /** Resemblances whose other verse is not memorized yet: worth knowing. */
  unknown: Resemblance[];
  /** How many more there were beyond the cap. */
  hidden: number;
};

/** Rows shown before the rest are counted rather than listed. */
export const WATCH_LIMIT = 12;

type Link = { verse: AyahRange; like: AyahRange[] };

const key = (r: AyahRange) => `${r.start}-${r.end}`;
const byPosition = (a: AyahRange, b: AyahRange) => a.start - b.start || a.end - b.end;

let built: { links: Link[]; at: Int32Array[] } | null = null;

/**
 * Built once, on first use: every stated pair read both ways (resemblance is
 * mutual, and the source fills in the reverse direction only partly), grouped
 * by verse, plus for each ayah id the links whose verse covers it.
 */
function index() {
  if (built) return built;
  const table = data as unknown as Record<string, (number | number[])[][]>;
  const groups = new Map<string, { verse: AyahRange; like: Map<string, AyahRange> }>();
  const add = (verse: AyahRange, like: AyahRange) => {
    let group = groups.get(key(verse));
    if (!group) groups.set(key(verse), (group = { verse, like: new Map() }));
    group.like.set(key(like), like);
  };
  for (const [first, entries] of Object.entries(table)) {
    for (const [end, ...counterparts] of entries) {
      const verse = { start: Number(first), end: end as number };
      for (const c of counterparts) {
        const like = Array.isArray(c) ? { start: c[0], end: c[1] } : { start: c, end: c };
        add(verse, like);
        add(like, verse);
      }
    }
  }
  const links: Link[] = [...groups.values()]
    .map((g) => ({ verse: g.verse, like: [...g.like.values()].sort(byPosition) }))
    .sort((a, b) => byPosition(a.verse, b.verse));
  const lists: number[][] = Array.from({ length: TOTAL_AYAHS + 1 }, () => []);
  links.forEach((link, i) => {
    for (let id = link.verse.start; id <= link.verse.end; id++) lists[id].push(i);
  });
  built = { links, at: lists.map((l) => Int32Array.from(l)) };
  return built;
}

/** The verses within `ranges` that resemble verses elsewhere, in mushaf order. */
export function similarIn(ranges: AyahRange[]): Similar[] {
  const { links, at } = index();
  const found = new Set<number>();
  for (const { start, end } of ranges) {
    for (let id = Math.max(1, start); id <= Math.min(TOTAL_AYAHS, end); id++) {
      for (const i of at[id]) found.add(i);
    }
  }
  // Links are already in mushaf order, so sorting their indices keeps it.
  return [...found].sort((a, b) => a - b).map((i) => ({ verse: links[i].verse, like: links[i].like }));
}

/** How many ayahs within `ranges` resemble verses elsewhere. */
export function countSimilarAyahs(ranges: AyahRange[]): number {
  const { at } = index();
  const seen = new Set<number>();
  for (const { start, end } of ranges) {
    for (let id = Math.max(1, start); id <= Math.min(TOTAL_AYAHS, end); id++) if (at[id].length) seen.add(id);
  }
  return seen.size;
}

function memorized(snapshot: Snapshot, range: AyahRange): boolean {
  for (let id = range.start; id <= range.end; id++) if (snapshot.state[id] !== AyahState.Memorized) return false;
  return true;
}

/**
 * What to watch for in a passage about to be recited: each resemblance between
 * a verse in it and a verse elsewhere, split by whether the reciter has already
 * memorized that other verse. Known ones come first and take the cap first; a
 * long review would otherwise produce a wall.
 */
export function watchFor(ranges: AyahRange[], snapshot: Snapshot, limit: number = WATCH_LIMIT): Watch {
  const known: Resemblance[] = [];
  const unknown: Resemblance[] = [];
  for (const { verse, like } of similarIn(ranges)) {
    for (const other of like) {
      const isKnown = memorized(snapshot, other);
      (isKnown ? known : unknown).push({ verse, like: other, known: isKnown });
    }
  }
  const keepKnown = Math.min(known.length, limit);
  const keepUnknown = Math.min(unknown.length, limit - keepKnown);
  return {
    known: known.slice(0, keepKnown),
    unknown: unknown.slice(0, keepUnknown),
    hidden: known.length - keepKnown + unknown.length - keepUnknown,
  };
}

/** "Al-Baqara 2:35", or "Al-Baqara 2:47–48" for a passage. */
export function verseName(range: AyahRange): string {
  const a = ayahRef(range.start);
  if (range.end === range.start) return `${a.surah.en} ${a.surah.n}:${a.ayah}`;
  const b = ayahRef(range.end);
  if (b.surah.n !== a.surah.n) return `${a.surah.en} ${a.surah.n}:${a.ayah} to ${b.surah.en} ${b.surah.n}:${b.ayah}`;
  return `${a.surah.en} ${a.surah.n}:${a.ayah}–${b.ayah}`;
}
