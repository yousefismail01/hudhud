import { DEFAULT_MUSHAF, MADINAH, makeLayout, MUSHAFS, mushafOf, NO_PAGES } from '@/data/mushafs';
import {
  AYAH_LINES,
  hizbRange,
  juzRange,
  manzilRange,
  pageRange,
  passageRange,
  quarterOfAyah,
  quarterRange,
  SAJDA_AYAHS,
  startsQuarter,
  surahOfAyah,
  surahRange,
  TOTAL_AYAHS,
  TOTAL_HIZB,
  TOTAL_JUZ,
  TOTAL_MANZILS,
  TOTAL_PAGES,
  TOTAL_PASSAGES,
  TOTAL_QUARTERS,
} from '@/data/quran';
import markers from '@/data/quran-markers.json';
import meta from '@/data/quran-meta.json';
import { labelOf, pageRefOf, placeOf, quarterName, titleOf, titleOfRanges } from '@/lib/labels';
import { countWord, juzCounts, juzOutline, markersIn } from '@/lib/outline';
import { partRanges, rowsForParts } from '@/lib/parts';
import { juz, NOW, snapshotOf } from '@/lib/testing';

const id = (surah: number, ayah: number) => meta.surahs[surah - 1].start + ayah - 1;

/** Each marker set as a list of contiguous ranges, by its own lookup. */
const SETS: [string, number, (n: number) => { start: number; end: number }][] = [
  ['juz', TOTAL_JUZ, juzRange],
  ['hizb', TOTAL_HIZB, hizbRange],
  ['quarter', TOTAL_QUARTERS, quarterRange],
  ['passage', TOTAL_PASSAGES, passageRange],
  ['manzil', TOTAL_MANZILS, manzilRange],
  ['surah', 114, surahRange],
  ['page', TOTAL_PAGES, pageRange],
];

describe.each(SETS)('%s markers', (_name, count, rangeOf) => {
  test('strictly increasing, covering every ayah from 1 to 6236 exactly once', () => {
    let next = 1;
    for (let n = 1; n <= count; n++) {
      const { start, end } = rangeOf(n);
      expect(start).toBe(next);
      expect(end).toBeGreaterThanOrEqual(start);
      next = end + 1;
    }
    expect(next).toBe(TOTAL_AYAHS + 1);
  });
});

describe('marker counts and nesting', () => {
  test('the counts the sources give', () => {
    expect(markers.quarterStarts).toHaveLength(240);
    expect(markers.rukuStarts).toHaveLength(556);
    expect(markers.manzilStarts).toHaveLength(7);
    expect(SAJDA_AYAHS).toHaveLength(15);
    expect(meta.juzStarts).toHaveLength(30);
    expect(TOTAL_PAGES).toBe(604);
  });

  test('two hizb to a juz, four quarters to a hizb', () => {
    for (let j = 1; j <= 30; j++) {
      expect(hizbRange(2 * j - 1).start).toBe(juzRange(j).start);
      expect(hizbRange(2 * j).end).toBe(juzRange(j).end);
    }
    for (let h = 1; h <= 60; h++) {
      expect(quarterRange(4 * h - 3).start).toBe(hizbRange(h).start);
      expect(quarterRange(4 * h).end).toBe(hizbRange(h).end);
    }
  });

  test('every passage lies inside one surah, and every surah begins one', () => {
    for (let p = 1; p <= TOTAL_PASSAGES; p++) {
      const { start, end } = passageRange(p);
      expect(surahOfAyah(start).n).toBe(surahOfAyah(end).n);
    }
    const starts = new Set(markers.rukuStarts);
    for (const s of meta.surahs) expect(starts.has(s.start)).toBe(true);
  });

  test('manzils begin surahs, as the source gives them', () => {
    // Tanzil: the manzils begin at surahs 1, 5, 10, 17, 26, 37 and 50.
    expect(markers.manzilStarts).toEqual([1, 5, 10, 17, 26, 37, 50].map((s) => meta.surahs[s - 1].start));
  });

  test('a sample of boundaries where the sources put them', () => {
    // Tanzil, agreeing with quran.com: juz 2 at 2:142, juz 30 at 78:1; hizb 3 at 2:142.
    expect(juzRange(2).start).toBe(id(2, 142));
    expect(juzRange(30).start).toBe(id(78, 1));
    expect(hizbRange(3).start).toBe(id(2, 142));
    // Quarter 2 is 2:26, quarter 3 is 2:44 (Tanzil quran-data.xml).
    expect(quarterRange(2).start).toBe(id(2, 26));
    expect(quarterRange(3).start).toBe(id(2, 44));
    // The ruku' of Al-Baqarah 142–147 and the sajda ayahs at either end of the list.
    expect(passageRange(18)).toEqual({ start: id(2, 142), end: id(2, 147) });
    expect(SAJDA_AYAHS[0]).toBe(id(7, 206));
    expect(SAJDA_AYAHS[14]).toBe(id(96, 19));
    expect(SAJDA_AYAHS).toContain(id(22, 77));
  });

  test('ayah lines (the hidden measure) add up to 15 a Madinah page', () => {
    for (let page = 1; page <= TOTAL_PAGES; page++) {
      const { start, end } = pageRange(page);
      let lines = 0;
      for (let a = start; a <= end; a++) lines += AYAH_LINES[a];
      expect(lines).toBeCloseTo(15, 9);
    }
  });
});

describe('labels', () => {
  const madinah = mushafOf(DEFAULT_MUSHAF);
  const none = mushafOf(NO_PAGES);

  test('a whole juz, hizb, surah or quarter reads as that', () => {
    expect(titleOf(juzRange(30))).toBe('Juz 30');
    expect(titleOf(hizbRange(57))).toBe('Hizb 57');
    expect(titleOf(surahRange(67))).toBe('Al-Mulk');
    expect(titleOf(quarterRange(10))).toBe('Hizb 3, second quarter');
    expect(quarterName(1)).toBe('Hizb 1, first quarter');
  });

  test('a passage reads by surah and ayah, several in a row as one range', () => {
    expect(titleOf(passageRange(18))).toBe('Al-Baqarah 142–147');
    expect(titleOfRanges([passageRange(18), passageRange(19)])).toBe('Al-Baqarah 142–152');
    // Apart, in one surah: each stretch named, the surah once.
    expect(titleOfRanges([passageRange(18), passageRange(20)])).toBe('Al-Baqarah 142–147 and 153–163');
    expect(titleOf({ start: surahRange(113).start, end: surahRange(114).end })).toBe('Al-Falaq to An-Nas');
  });

  test('place is juz, hizb and quarter in plain words', () => {
    expect(placeOf(id(2, 142))).toBe('Juz 2, Hizb 3, first quarter');
    expect(placeOf(id(2, 160))).toBe('Juz 2, Hizb 3, second quarter');
  });

  test('the page number is only ever the separate reference, and only for a listed print', () => {
    const label = labelOf(passageRange(18), madinah);
    expect(label).toEqual({ title: 'Al-Baqarah 142–147', place: 'Juz 2, Hizb 3, first quarter', pageRef: 'pages\u00A022\u2060–\u206023' });
    // Two stretches apart: the pages each is on, never every page between them (Q-066).
    expect(labelOf([passageRange(18), passageRange(22)], madinah).pageRef).toBe(
      `pages\u00A022\u2060–\u206023 and ${MADINAH.pageOfAyah(passageRange(22).start)}\u2060–\u2060${MADINAH.pageOfAyah(passageRange(22).end)}`,
    );
    expect(labelOf(passageRange(18), none).pageRef).toBeNull();
    for (let p = 1; p <= TOTAL_PASSAGES; p++) {
      const { title, place, pageRef } = labelOf(passageRange(p), madinah);
      expect(title).not.toMatch(/page/i);
      expect(place).not.toMatch(/page/i);
      expect(pageRef).toMatch(/^pages?\u00A0\d+(\u2060–\u2060\d+)?$/);
    }
  });

  test('page references follow the chosen print, never the plan', () => {
    expect(MUSHAFS[0].id).toBe(DEFAULT_MUSHAF);
    expect(MUSHAFS[MUSHAFS.length - 1].id).toBe(NO_PAGES);
    // A print no longer listed shows no pages rather than another print's (mushafs.test.ts).
    expect(mushafOf('no-such-print').id).toBe(NO_PAGES);
    // A layout made from the same table reads the same.
    const copy = makeLayout('copy', 15, meta.pageStarts);
    for (let p = 1; p <= TOTAL_PAGES; p++) expect(copy.pageRange(p)).toEqual(MADINAH.pageRange(p));
    expect(pageRefOf([juz(30)], { ...madinah, layout: copy })).toBe('pages\u00A0582\u2060–\u2060604');
  });
});

describe('juz outline for the path', () => {
  test('hizb, then quarters, then the passages that begin in each; nothing missing', () => {
    for (let j = 1; j <= 30; j++) {
      const outline = juzOutline(j);
      expect(outline.map((h) => h.hizb)).toEqual([2 * j - 1, 2 * j]);
      expect(outline.every((h) => h.quarters.length === 4)).toBe(true);
      const passages = outline.flatMap((h) => h.quarters.flatMap((q) => q.passages));
      // Every ayah of the juz is in a listed passage, each passage listed once.
      expect(new Set(passages.map((p) => p.passage)).size).toBe(passages.length);
      const { start, end } = juzRange(j);
      expect(passages[0].range.start).toBeLessThanOrEqual(start);
      expect(passages[passages.length - 1].range.end).toBeGreaterThanOrEqual(end);
      for (let i = 1; i < passages.length; i++) expect(passages[i].passage).toBe(passages[i - 1].passage + 1);
      for (const p of passages) expect(p.title).not.toMatch(/page/i);
    }
  });

  test('counts read "3 of 8 quarters memorized"', () => {
    const counts = juzCounts(snapshotOf([{ ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 1 }]), 30);
    expect(counts.quarters).toEqual({ kept: 8, total: 8 });
    expect(counts.hizb).toEqual({ kept: 2, total: 2 });
    expect(countWord({ kept: 3, total: 8 }, 'quarters')).toBe('3 of 8 quarters memorized');
    const half = juzCounts(snapshotOf([{ ranges: [hizbRange(59)], strength: 0.9, reviewedDaysAgo: 1 }]), 30);
    expect(half.quarters.kept).toBe(4);
  });

  test('sajda and manzil markers are found where they fall', () => {
    expect(markersIn(juzRange(30)).sajdas).toEqual([id(84, 21), id(96, 19)]);
    expect(markersIn(surahRange(50)).manzils).toEqual([7]);
  });
});

describe('setup picks of quarters and passages', () => {
  const base = { confidence: 'solid' as const, reviewedAt: NOW };
  test('a quarter or a passage picked inside a juz covers just that', () => {
    const within = juzRange(2);
    expect(partRanges({ ...base, sections: [{ within, quarters: [9] }] })).toEqual([quarterRange(9)]);
    expect(partRanges({ ...base, sections: [{ within, passages: [18, 19] }] })).toEqual([passageRange(18), passageRange(19)]);
  });

  test('a pick is clipped to the stretch it was made in', () => {
    // Picked from inside a surah, a quarter covers only its ayahs in that surah.
    // The first surah that begins part way through a quarter.
    const n = meta.surahs.find((x) => !startsQuarter(x.start))!.n;
    const surah = surahRange(n);
    const q = quarterOfAyah(surah.start);
    expect(quarterRange(q).start).toBeLessThan(surah.start);
    const rows = rowsForParts([{ ...base, sections: [{ within: surah, quarters: [q] }] }], NOW);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThan(quarterRange(q).end - quarterRange(q).start + 1);
    for (const r of rows) expect(surahOfAyah(r.ayah_id).n).toBe(n);
  });

  test('selections saved as Madinah pages still read', () => {
    const rows = rowsForParts([{ ...base, pages: [{ within: juzRange(30), pages: [582] }] }], NOW);
    expect(rows.map((r) => r.ayah_id)).toEqual(Array.from({ length: pageRange(582).end - pageRange(582).start + 1 }, (_, i) => pageRange(582).start + i));
  });
});
