import { type AyahRange, juzRange, pageRange, passageRange, quarterRange, surahRange } from '@/data/quran';
import type { ProgressRow } from '@/lib/db';
import { AyahState, type Confidence, CONFIDENCE_STRENGTH } from '@/lib/strength';

/**
 * Part of a juz or a surah, picked as hizb quarters (1–240) and/or passages
 * (ruku', 1–556). Only the ayahs that lie within the stretch count, so a
 * quarter that runs on past the end of a picked surah covers just that surah's part.
 */
export type SectionPick = { within: AyahRange; quarters?: number[]; passages?: number[] };

/**
 * Madinah pages picked from inside a juz or a surah: how setup recorded a part
 * before it spoke in quarters and passages. Still read, never offered.
 */
export type PagePick = { within: AyahRange; pages: number[] };

/** A part of the mushaf the reciter says they know, as told during setup. */
export type KnownPart = {
  /** Ayah ranges known outright. */
  ranges?: AyahRange[];
  /** Whole juz, by number. */
  juz?: number[];
  /** Whole surahs, by number. */
  surahs?: number[];
  /** Some quarters or passages of a juz or a surah. */
  sections?: SectionPick[];
  /** Legacy: some Madinah pages of a juz or a surah. */
  pages?: PagePick[];
  /** 'weak' means mostly forgotten: it is queued to be relearned, not counted as memorized. */
  confidence: Confidence;
  /** When they last reviewed it. */
  reviewedAt: number;
};

/** The parts of `ranges` that lie within `within`. */
function clip(within: AyahRange, ranges: AyahRange[]): AyahRange[] {
  const out: AyahRange[] = [];
  for (const { start, end } of ranges) {
    const lo = Math.max(start, within.start);
    const hi = Math.min(end, within.end);
    if (lo <= hi) out.push({ start: lo, end: hi });
  }
  return out;
}

/** The ayahs of a section pick, as one range per quarter and per passage. */
export function sectionRanges(pick: SectionPick): AyahRange[] {
  return clip(pick.within, [...(pick.quarters ?? []).map(quarterRange), ...(pick.passages ?? []).map(passageRange)]);
}

/** The ayahs of `pages` that lie within `within`, as one range per page. */
export function pageRangesWithin(within: AyahRange, pages: number[]): AyahRange[] {
  const out: AyahRange[] = [];
  for (const page of pages) {
    const { start, end } = pageRange(page);
    const lo = Math.max(start, within.start);
    const hi = Math.min(end, within.end);
    if (lo <= hi) out.push({ start: lo, end: hi });
  }
  return out;
}

/** Every ayah range a part covers, however it was picked. May overlap itself. */
export function partRanges(part: KnownPart): AyahRange[] {
  return [
    ...(part.ranges ?? []),
    ...(part.juz ?? []).map(juzRange),
    ...(part.surahs ?? []).map(surahRange),
    ...(part.sections ?? []).flatMap(sectionRanges),
    ...(part.pages ?? []).flatMap((pick) => pageRangesWithin(pick.within, pick.pages)),
  ];
}

/** The progress rows for a set of known parts. Later parts win where they overlap. */
export function rowsForParts(parts: KnownPart[], time: number): ProgressRow[] {
  const byAyah = new Map<number, ProgressRow>();
  for (const part of parts) {
    const forgotten = part.confidence === 'weak';
    for (const { start, end } of partRanges(part)) {
      for (let id = start; id <= end; id++) {
        byAyah.set(id, {
          ayah_id: id,
          state: forgotten ? AyahState.Memorizing : AyahState.Memorized,
          strength: forgotten ? 0 : CONFIDENCE_STRENGTH[part.confidence],
          last_reviewed_at: forgotten ? 0 : part.reviewedAt,
          // Known from before, so it counts as older material, not as freshly memorized.
          memorized_at: 0,
          updated_at: time,
        });
      }
    }
  }
  return [...byAyah.values()];
}
