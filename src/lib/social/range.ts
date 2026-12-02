/**
 * Choosing a stretch of the Quran for an assignment or a check: a surah by
 * name or number, all of it or some ayahs. Pure.
 */
import { type AyahRange, passageRange, type Surah, surahRange, surahs } from '@/data/quran';
import { mergeRanges } from '@/lib/labels';
import { surahSpellings } from '@/lib/mushaf-search';

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const ARTICLE = /^(al|an|ar|as|ash|at|az|ad|adh)(?=.)/;

/** Surahs matching what was typed: a number, or part of the name ("mulk", "al mulk", "67"). The best matches first. */
export function findSurahs(query: string, limit = 6): Surah[] {
  const q = query.trim();
  if (!q) return [];
  if (/^\d+$/.test(q)) {
    const n = Number(q);
    return surahs
      .filter((s) => s.n === n || String(s.n).startsWith(q))
      .sort((a, b) => Number(b.n === n) - Number(a.n === n) || a.n - b.n)
      .slice(0, limit);
  }
  const want = plain(q);
  if (!want) return [];
  const bare = want.replace(ARTICLE, '');
  const scored: { surah: Surah; score: number }[] = [];
  for (const surah of surahs) {
    // Its name or the one it had before ("Yaseen", "An-Naas"), whichever matches better.
    let score = -1;
    for (const spelling of surahSpellings(surah)) {
      const name = plain(spelling);
      const tail = name.replace(ARTICLE, '');
      const at = name === want || tail === want ? 0 : name.startsWith(want) || tail.startsWith(want) || tail.startsWith(bare) ? 1 : name.includes(want) ? 2 : -1;
      if (at >= 0 && (score < 0 || at < score)) score = at;
    }
    if (score >= 0) scored.push({ surah, score });
  }
  return scored
    .sort((a, b) => a.score - b.score || a.surah.n - b.surah.n)
    .slice(0, limit)
    .map((s) => s.surah);
}

/**
 * The chosen stretch as global ayah ids: the whole surah when no ayahs are
 * given, else from one ayah to another. Null while it is not a stretch yet
 * (no surah, an ayah outside the surah, the end before the start).
 */
export function rangeOfPick(surah: number | null, from: string = '', to: string = ''): AyahRange | null {
  if (!surah || surah < 1 || surah > surahs.length) return null;
  const whole = surahRange(surah);
  const count = surahs[surah - 1].ayahs;
  const a = from.trim();
  const b = to.trim();
  if (!a && !b) return whole;
  if ((a && !/^\d+$/.test(a)) || (b && !/^\d+$/.test(b))) return null;
  const first = a ? Number(a) : 1;
  const last = b ? Number(b) : count;
  if (first < 1 || last > count || first > last) return null;
  return { start: whole.start + first - 1, end: whole.start + last - 1 };
}

/** Passages that run on from each other, as stretches: a teacher's list of weak sections names each stretch once. */
export function runsOf(passages: number[]): AyahRange[] {
  return mergeRanges(passages.map((p) => passageRange(p)));
}
