/**
 * Every place the app names a stretch of the Quran goes through here.
 *
 * A stretch is named by surah and ayah ("Al-Baqara 142–152"), or as the whole
 * unit it is ("Juz 30", "Hizb 57", "Al-Mulk", "Hizb 3, second quarter"). Where
 * it sits is named by the Quran's own markers ("Juz 2, Hizb 3, second quarter").
 * A page number is only ever a separate, optional reference (`pageRef`), from
 * the print the reciter chose, never part of a title or a place.
 */
import type { Mushaf } from '@/data/mushafs';
import {
  type AyahRange,
  ayahRef,
  hizbOfAyah,
  hizbRange,
  juzOfAyah,
  juzRange,
  quarterOfAyah,
  quarterRange,
  surahOfAyah,
  surahRange,
} from '@/data/quran';

export type Label = {
  /** What it is: "Al-Baqara 142–152", "Juz 30", "Al-Mulk to Al-Haaqqa". */
  title: string;
  /** Where it begins: "Juz 2, Hizb 3, second quarter". */
  place: string;
  /** "page 22" or "pages 22–24" in the reciter's print; null when they chose none. */
  pageRef: string | null;
};

const QUARTER_WORD = ['first', 'second', 'third', 'fourth'] as const;

const same = (a: AyahRange, b: AyahRange) => a.start === b.start && a.end === b.end;

/** "Al-Mulk 1–5", or "An-Nas to Al-Falaq" when a range crosses surahs. Plain surah and ayah, no larger units. */
export function describeRange(range: AyahRange): string {
  const a = ayahRef(range.start);
  const b = ayahRef(range.end);
  if (a.surah.n !== b.surah.n) {
    const whole = a.ayah === 1 && b.ayah === b.surah.ayahs;
    return whole ? `${a.surah.en} to ${b.surah.en}` : `${a.surah.en} ${a.ayah} to ${b.surah.en} ${b.ayah}`;
  }
  if (a.ayah === 1 && b.ayah === a.surah.ayahs) return a.surah.en;
  if (a.ayah === b.ayah) return `${a.surah.en} ${a.ayah}`;
  return `${a.surah.en} ${a.ayah}–${b.ayah}`;
}

/** "Hizb 3, second quarter" for quarter `n` (1–240). */
export function quarterName(n: number): string {
  return `Hizb ${Math.ceil(n / 4)}, ${QUARTER_WORD[(n - 1) % 4]} quarter`;
}

/** A range named as the whole juz, hizb, surah or quarter it is, else by surah and ayah. */
export function titleOf(range: AyahRange): string {
  const juz = juzOfAyah(range.start);
  if (same(range, juzRange(juz))) return `Juz ${juz}`;
  const hizb = hizbOfAyah(range.start);
  if (same(range, hizbRange(hizb))) return `Hizb ${hizb}`;
  const surah = surahOfAyah(range.start).n;
  if (same(range, surahRange(surah))) return surahOfAyah(range.start).en;
  const quarter = quarterOfAyah(range.start);
  if (same(range, quarterRange(quarter))) return quarterName(quarter);
  return describeRange(range);
}

/** Ranges merged where they touch, in order. */
export function mergeRanges(ranges: AyahRange[]): AyahRange[] {
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const out: AyahRange[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end + 1) last.end = Math.max(last.end, r.end);
    else out.push({ ...r });
  }
  return out;
}

/** Several ranges: one title when they run on; else the first "and 2 more". */
export function titleOfRanges(ranges: AyahRange[]): string {
  const runs = mergeRanges(ranges);
  if (runs.length === 0) return '';
  if (runs.length === 1) return titleOf(runs[0]);
  const more = runs.length - 1;
  return `${titleOf(runs[0])} and ${more} more`;
}

/** "Juz 2, Hizb 3, second quarter": where ayah `id` sits. */
export function placeOf(id: number): string {
  const quarter = quarterOfAyah(id);
  return `Juz ${juzOfAyah(id)}, ${quarterName(quarter)}`;
}

/** "page 22" or "pages 22–24" of the ranges in the chosen print, or null for none. */
export function pageRefOf(ranges: AyahRange[], mushaf: Mushaf): string | null {
  const { layout } = mushaf;
  if (!layout || ranges.length === 0) return null;
  const first = layout.pageOfAyah(Math.min(...ranges.map((r) => r.start)));
  const last = layout.pageOfAyah(Math.max(...ranges.map((r) => r.end)));
  return first === last ? `page ${first}` : `pages ${first}–${last}`;
}

/** Title, place and optional page reference for a stretch (one range or several). */
export function labelOf(ranges: AyahRange | AyahRange[], mushaf: Mushaf): Label {
  const list = Array.isArray(ranges) ? ranges : [ranges];
  const start = list.length ? Math.min(...list.map((r) => r.start)) : 1;
  return { title: titleOfRanges(list), place: placeOf(start), pageRef: pageRefOf(list, mushaf) };
}

/** "1 section" / "3 sections": a count of passages (ruku'). */
export function sectionsCount(n: number): string {
  return n === 1 ? '1 section' : `${n} sections`;
}

/** "1 ayah" / "12 ayahs" in the ranges. */
export function ayahsCount(ranges: AyahRange[]): string {
  const n = ranges.reduce((sum, r) => sum + r.end - r.start + 1, 0);
  return n === 1 ? '1 ayah' : `${n} ayahs`;
}
