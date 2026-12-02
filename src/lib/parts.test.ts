import { juzPages, juzRange, pageRange, surahRange } from '@/data/quran';
import { type KnownPart, pageRangesWithin, partRanges, rowsForParts } from '@/lib/parts';
import { measureRanges } from '@/lib/ranges';
import { NOW } from '@/lib/testing';

const base = { confidence: 'solid' as const, reviewedAt: NOW };
const ids = (parts: KnownPart[]) => rowsForParts(parts, NOW).map((row) => row.ayah_id).sort((a, b) => a - b);

describe('rowsForParts', () => {
  it('gives nothing for an empty selection', () => {
    expect(rowsForParts([], NOW)).toEqual([]);
    expect(rowsForParts([{ ...base }], NOW)).toEqual([]);
    expect(rowsForParts([{ ...base, juz: [], surahs: [], pages: [{ within: juzRange(2), pages: [] }] }], NOW)).toEqual([]);
  });

  it('covers a whole juz and a whole surah', () => {
    const { start, end } = juzRange(30);
    expect(ids([{ ...base, juz: [30] }])).toHaveLength(end - start + 1);
    expect(ids([{ ...base, surahs: [1] }])).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('covers a partial juz: exactly the picked pages, inside the juz', () => {
    const within = juzRange(2);
    const pages = juzPages[1].slice(0, 8);
    const part: KnownPart = { ...base, pages: [{ within, pages }] };
    const expected = pages.flatMap((page) => {
      const r = pageRangesWithin(within, [page])[0];
      return Array.from({ length: r.end - r.start + 1 }, (_, i) => r.start + i);
    });
    expect(ids([part])).toEqual(expected);
    expect(measureRanges(partRanges(part)).pages).toBeCloseTo(8, 0);
  });

  it('covers a partial surah: the first pages of Al-Baqarah', () => {
    const within = surahRange(2);
    const rows = ids([{ ...base, pages: [{ within, pages: [2, 3] }] }]);
    expect(rows[0]).toBe(within.start);
    expect(rows[rows.length - 1]).toBe(pageRange(3).end);
  });

  it('never duplicates an ayah covered by juz, surah and page picks together', () => {
    const rows = ids([
      { ...base, juz: [30], surahs: [78], pages: [{ within: surahRange(78), pages: [582, 582] }] },
      { ...base, juz: [30] },
    ]);
    expect(new Set(rows).size).toBe(rows.length);
    const { start, end } = juzRange(30);
    expect(rows).toHaveLength(end - start + 1);
  });

  it('covers only the picked surah on a page that two surahs share', () => {
    // Page 106 holds the last ayah of An-Nisa (669) and the first two of Al-Ma'idah (670, 671).
    expect(ids([{ ...base, pages: [{ within: surahRange(4), pages: [106] }] }])).toEqual([669]);
    expect(ids([{ ...base, pages: [{ within: surahRange(5), pages: [106] }] }])).toEqual([670, 671]);
  });

  it('applies strength and review time to partial selections like whole ones', () => {
    const pages = [{ within: juzRange(2), pages: [juzPages[1][0]] }];
    const shaky = rowsForParts([{ ...base, confidence: 'shaky', reviewedAt: NOW - 5, pages }], NOW);
    expect(shaky.length).toBeGreaterThan(0);
    expect(shaky.every((r) => r.last_reviewed_at === NOW - 5 && r.strength > 0 && r.memorized_at === 0)).toBe(true);
    const forgotten = rowsForParts([{ ...base, confidence: 'weak', pages }], NOW);
    expect(forgotten.every((r) => r.strength === 0 && r.last_reviewed_at === 0)).toBe(true);
  });
});
