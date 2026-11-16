import { juzPages } from '@/data/quran';
import { overview } from '@/lib/overview';
import { emptySnapshot } from '@/lib/snapshot';
import { juz, NOW, snapshotOf } from '@/lib/testing';

const part = (n: number, strength: number) => ({ ranges: [juz(n)], strength, reviewedDaysAgo: 1 });

describe('overview', () => {
  it('is all zero for a beginner', () => {
    expect(overview(emptySnapshot(), NOW)).toEqual({ ayahs: 0, juz: 0, pages: 0, solid: 0, shaky: 0, weak: 0 });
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
