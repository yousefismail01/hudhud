/**
 * The Quran's own structure, laid out for the screens: a juz as its hizb, each
 * hizb as its quarters, each quarter as the passages (ruku') that begin in it,
 * with the markers a reciter looks for (sajda, manzil) and counts of what is kept.
 * Pure data; the path's node states are in ui/nodes.ts.
 */
import {
  type AyahRange,
  hizbRange,
  juzRange,
  manzilOfAyah,
  manzilRange,
  passageOfAyah,
  passageRange,
  quarterOfAyah,
  quarterRange,
  SAJDA_AYAHS,
  surahRange,
  TOTAL_MANZILS,
} from '@/data/quran';
import { quarterName, titleOf } from '@/lib/labels';
import { type Snapshot } from '@/lib/snapshot';
import { AyahState } from '@/lib/strength';

export type PassageEntry = {
  passage: number;
  range: AyahRange;
  /** "Al-Baqarah 142–152" */
  title: string;
  /** Sajda ayahs inside the passage. */
  sajdas: number[];
  /** The manzil that begins with this passage, if one does. */
  manzil: number | null;
  /**
   * In a juz's outline: the passage began in the juz before and runs into this
   * one. It is listed so nothing in the juz is missing, but counted with the
   * juz it begins in (`juzCounts`), so no passage is counted twice.
   */
  carried?: boolean;
};

export type QuarterEntry = {
  quarter: number;
  range: AyahRange;
  /** "Hizb 3, second quarter" */
  name: string;
  /** Passages that begin in this quarter. A long passage may run on into the next quarter, which then lists none of its own. */
  passages: PassageEntry[];
};

export type HizbEntry = { hizb: number; range: AyahRange; quarters: QuarterEntry[] };

const manzilStartingAt = new Map(Array.from({ length: TOTAL_MANZILS }, (_, i) => [manzilRange(i + 1).start, i + 1]));

export function passageEntry(passage: number): PassageEntry {
  const range = passageRange(passage);
  return {
    passage,
    range,
    title: titleOf(range),
    sajdas: SAJDA_AYAHS.filter((id) => id >= range.start && id <= range.end),
    manzil: manzilStartingAt.get(range.start) ?? null,
  };
}

/**
 * A juz as hizb → quarters → passages. Each passage is listed once, under the
 * quarter it begins in; the juz's first quarter also takes a passage that began
 * in the juz before and runs into it, so nothing in the juz is missing.
 */
export function juzOutline(juz: number): HizbEntry[] {
  const range = juzRange(juz);
  const firstQuarter = quarterOfAyah(range.start);
  const out: HizbEntry[] = [];
  for (let h = 0; h < 2; h++) {
    const hizb = (juz - 1) * 2 + h + 1;
    const quarters: QuarterEntry[] = [];
    for (let q = 0; q < 4; q++) {
      const quarter = firstQuarter + h * 4 + q;
      const qr = quarterRange(quarter);
      const passages: PassageEntry[] = [];
      for (let p = passageOfAyah(qr.start); p <= passageOfAyah(qr.end); p++) {
        const begins = passageRange(p).start >= qr.start;
        if (begins) passages.push(passageEntry(p));
        else if (quarter === firstQuarter) passages.push({ ...passageEntry(p), carried: passageRange(p).start < range.start });
      }
      quarters.push({ quarter, range: qr, name: quarterName(quarter), passages });
    }
    out.push({ hizb, range: hizbRange(hizb), quarters });
  }
  return out;
}

const kept = (snapshot: Snapshot, { start, end }: AyahRange) => {
  for (let id = start; id <= end; id++) if (snapshot.state[id] !== AyahState.Memorized) return false;
  return true;
};

export type Count = { kept: number; total: number };

/**
 * How much of a juz is kept, whole units only: "3 of 8 quarters kept". Passages
 * (sections) are counted in the juz they begin in, so the counts of all 30 juz
 * add up to the Quran's 556, and their kept counts to `overview().sections`.
 */
export function juzCounts(snapshot: Snapshot, juz: number): { hizb: Count; quarters: Count; passages: Count } {
  const outline = juzOutline(juz);
  const quarters = outline.flatMap((h) => h.quarters);
  const passages = quarters.flatMap((q) => q.passages).filter((p) => !p.carried);
  return {
    hizb: { kept: outline.filter((h) => kept(snapshot, h.range)).length, total: outline.length },
    quarters: { kept: quarters.filter((q) => kept(snapshot, q.range)).length, total: quarters.length },
    passages: { kept: passages.filter((p) => kept(snapshot, p.range)).length, total: passages.length },
  };
}

/**
 * How much of a surah is kept, in sections (passages: each lies inside one surah), by the same rule as
 * `juzCounts`. For the Quran tab's surah rows; never counted again on a screen.
 */
export function surahCounts(snapshot: Snapshot, surah: number): Count {
  const range = surahRange(surah);
  const first = passageOfAyah(range.start);
  const last = passageOfAyah(range.end);
  let keptCount = 0;
  for (let p = first; p <= last; p++) if (kept(snapshot, passageRange(p))) keptCount++;
  return { kept: keptCount, total: last - first + 1 };
}

/**
 * A juz is complete when every section it counts is kept: the same count as its row's "39/39 sections".
 * How firmly it is held (a Forgot, a slipping passage) is its colour, never whether it is complete:
 * a rating does not take ayahs out of what is memorized.
 */
export function juzComplete(snapshot: Snapshot, juz: number): boolean {
  const { kept, total } = juzCounts(snapshot, juz).passages;
  return kept === total;
}

/** "3 of 8 quarters memorized" */
export function countWord(count: Count, unit: 'hizb' | 'quarters' | 'sections'): string {
  return `${count.kept} of ${count.total} ${unit} memorized`;
}

/** Markers inside a range: sajda ayahs, and manzils that begin there. */
export function markersIn(range: AyahRange): { sajdas: number[]; manzils: number[] } {
  return {
    sajdas: SAJDA_AYAHS.filter((id) => id >= range.start && id <= range.end),
    manzils: [...manzilStartingAt.entries()].filter(([start]) => start >= range.start && start <= range.end).map(([, n]) => n),
  };
}

export { manzilOfAyah };
