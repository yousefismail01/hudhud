import { thePrint } from '@/data/mushafs';
import { AYAH_LINES, TOTAL_AYAHS } from '@/data/quran';
import { coverOf, khatmPagesRead, linesIn, pageEquivalents, pagesCompleted, pagesCompletedList, pagesTouched, pagesTouchedList, PRINT_PAGES, sessionPageEquivalents, tenth } from '@/lib/pages';

const print = thePrint().layout!;
const page = (n: number) => print.pageRange(n);

describe('lib/pages', () => {
  test('the print is the reader\'s, 604 pages, and the whole Quran is 604 page equivalents', () => {
    expect(PRINT_PAGES).toBe(604);
    expect(pageEquivalents([{ start: 1, end: TOTAL_AYAHS }])).toBeCloseTo(604, 6);
    expect(pagesCompleted([{ start: 1, end: TOTAL_AYAHS }])).toBe(604);
    expect(pagesTouched([{ start: 1, end: TOTAL_AYAHS }])).toBe(604);
  });

  test('volume counts repeats and overlaps again; coverage never does', () => {
    const p = page(50);
    const once = [p];
    const twice = [p, p];
    expect(pageEquivalents(twice)).toBeCloseTo(2 * pageEquivalents(once), 9);
    expect(pagesTouched(twice)).toBe(pagesTouched(once));
    expect(pagesCompleted(twice)).toBe(pagesCompleted(once));
    // Overlap: one session's own ranges merged first.
    const overlap = [{ start: p.start, end: p.end }, { start: p.start + 1, end: p.end }];
    expect(sessionPageEquivalents(overlap)).toBeCloseTo(pageEquivalents(once), 9);
    expect(linesIn(overlap)).toBeGreaterThan(linesIn(once));
  });

  test('a partial page is touched but never completed', () => {
    const p = page(200);
    const part = [{ start: p.start, end: p.end - 1 }];
    expect(pagesTouchedList(part)).toEqual([200]);
    expect(pagesCompleted(part)).toBe(0);
    // Two halves read apart complete it together.
    expect(pagesCompletedList([{ start: p.start, end: p.start }, { start: p.start + 1, end: p.end }])).toEqual([200]);
    // A range that starts mid-page and runs over the next page completes only the next one.
    const q = page(201);
    expect(pagesCompletedList([{ start: p.start + 1, end: q.end }])).toEqual([201]);
    expect(pagesTouchedList([{ start: p.start + 1, end: q.end }])).toEqual([200, 201]);
  });

  test('noncontiguous ranges count their pages each once, in order', () => {
    const ranges = [page(300), page(10), page(300), { start: page(11).start, end: page(11).start }];
    expect(pagesTouchedList(ranges)).toEqual([10, 11, 300]);
    expect(pagesCompletedList(ranges)).toEqual([10, 300]);
  });

  test('coverOf clamps, sorts, joins adjacent and drops empty ranges', () => {
    expect(coverOf([{ start: 10, end: 12 }, { start: 0, end: 3 }, { start: 13, end: 14 }, { start: 9, end: 2 }, { start: 6230, end: 9999 }])).toEqual([
      { start: 1, end: 3 },
      { start: 10, end: 14 },
      { start: 6230, end: TOTAL_AYAHS },
    ]);
    expect(pageEquivalents([])).toBe(0);
    expect(pagesTouched([])).toBe(0);
  });

  test('page equivalents are lines over 15; tenths for display', () => {
    expect(pageEquivalents([{ start: 1, end: 1 }])).toBeCloseTo(AYAH_LINES[1] / 15, 12);
    expect(tenth(2.449)).toBe(2.4);
    expect(tenth(2.45)).toBe(2.5);
  });

  test('khatm coverage: pages completed by what is read, in any order', () => {
    const upTo = (end: number) => (end < 1 ? [] : [{ start: 1, end }]);
    expect(khatmPagesRead([])).toBe(0);
    expect(khatmPagesRead(upTo(page(3).start - 1))).toBe(2);
    expect(khatmPagesRead(upTo(page(3).start))).toBe(2);
    expect(khatmPagesRead(upTo(TOTAL_AYAHS - 1))).toBe(603);
    // Out of order: the last page alone, then a page in the middle and part of the next.
    expect(khatmPagesRead([page(604)])).toBe(1);
    expect(khatmPagesRead([page(300), { start: page(301).start, end: page(301).start }, page(604)])).toBe(2);
  });
});
