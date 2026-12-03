import { juzPages, juzRange, TOTAL_PASSAGES } from '@/data/quran';
import { countWord, juzComplete, juzCounts } from '@/lib/outline';
import { overview } from '@/lib/overview';
import { emptySnapshot } from '@/lib/snapshot';
import { juz, NOW, snapshotOf } from '@/lib/testing';

const part = (n: number, strength: number) => ({ ranges: [juz(n)], strength, reviewedDaysAgo: 1 });

describe('overview', () => {
  it('is all zero for a beginner', () => {
    expect(overview(emptySnapshot(), NOW)).toEqual({ ayahs: 0, juz: 0, pages: 0, sections: 0, solid: 0, shaky: 0, weak: 0 });
  });

  it('counts a solid juz as its pages, all solid', () => {
    const found = overview(snapshotOf([part(30, 0.9)]), NOW);
    expect(found.pages).toBeCloseTo(juzPages[29].length, 5);
    expect(found.solid).toBeCloseTo(found.pages, 5);
    expect(found.shaky + found.weak).toBe(0);
    expect(found.ayahs).toBe(juz(30).end - juz(30).start + 1);
    // Juz 30 is short (23 of the Madinah print's 604 pages), so less than one juz by length.
    expect(found.juz).toBeGreaterThan(0.75);
    expect(found.juz).toBeLessThan(1.25);
  });

  it('splits by how firmly each passage is held, and the parts add up', () => {
    const found = overview(
      snapshotOf([part(30, 0.9), part(29, 0.6), part(28, 0.3)]),
      NOW,
    );
    expect(found.solid).toBeGreaterThan(0);
    expect(found.shaky).toBeGreaterThan(0);
    expect(found.weak).toBeGreaterThan(0);
    expect(found.solid + found.shaky + found.weak).toBeCloseTo(found.pages, 5);
  });
});

/**
 * The tester saw "481 pages kept" and then "433 sections kept" for the same
 * hafiz, and "39/39 pages" for Juz 30 on one screen against 23 pages on
 * another. Juz 30 has 23 Madinah pages and 39 sections: both true, in two
 * units. The real fault was in the sections: a passage that runs across a juz
 * boundary was counted in both juz, so adding up the juz over-counted (573
 * sections in a Quran of 556). Every count is now in sections, each once.
 */
describe('kept counts agree, in one unit', () => {
  const hafiz = snapshotOf([{ ranges: Array.from({ length: 25 }, (_, i) => juzRange(i + 1)), strength: 0.9, reviewedDaysAgo: 3 }]);
  const partial = snapshotOf([
    { ranges: [juzRange(30)], strength: 0.9, reviewedDaysAgo: 3 },
    { ranges: [{ start: juzRange(29).start, end: juzRange(29).start + 100 }], strength: 0.6, reviewedDaysAgo: 20 },
    { ranges: [{ start: juzRange(2).end - 20, end: juzRange(3).start + 20 }], strength: 0.9, reviewedDaysAgo: 1 },
  ]);

  it('the 30 juz hold the 556 sections once each', () => {
    let total = 0;
    for (let j = 1; j <= 30; j++) total += juzCounts(hafiz, j).passages.total;
    expect(total).toBe(TOTAL_PASSAGES);
  });

  for (const [name, snapshot] of [['a hafiz of 25 juz', hafiz], ['part of three juz', partial], ['a beginner', emptySnapshot()]] as const) {
    it(`for ${name}, the juz cards add up to the overview's sections`, () => {
      let kept = 0;
      for (let j = 1; j <= 30; j++) {
        const c = juzCounts(snapshot, j);
        expect(c.passages.kept).toBeLessThanOrEqual(c.passages.total);
        expect(countWord(c.passages, 'sections')).toBe(`${c.passages.kept} of ${c.passages.total} sections memorized`);
        kept += c.passages.kept;
      }
      expect(kept).toBe(overview(snapshot, NOW).sections);
    });
  }

  it('Juz 30 is 39 of 39 sections when kept in full, and 23 pages by length', () => {
    const solid30 = snapshotOf([part(30, 0.9)]);
    expect(juzCounts(solid30, 30).passages).toEqual({ kept: 39, total: 39 });
    expect(overview(solid30, NOW).sections).toBe(39);
    expect(Math.round(overview(solid30, NOW).pages)).toBeGreaterThanOrEqual(22);
  });

  it('a juz kept in full is complete however weak it is: the Quran tab header agrees with its rows', () => {
    const forgot30 = snapshotOf([part(30, 0.05)]);
    expect(juzCounts(forgot30, 30).passages).toEqual({ kept: 39, total: 39 });
    expect(juzComplete(forgot30, 30)).toBe(true);
    expect(juzComplete(snapshotOf([part(30, 0.9)]), 30)).toBe(true);
    expect(juzComplete(emptySnapshot(), 30)).toBe(false);
    expect(juzComplete(forgot30, 29)).toBe(false);
  });
});
