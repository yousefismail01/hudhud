import { pageGlyph } from '@/lib/page-glyph';
import { hizbMarkIn } from '@/lib/labels';
import { qcfPageRange } from '@/lib/qcf';

describe('the page strip’s picture of a page', () => {
  test('a line lit for each surah that begins, at most three', () => {
    expect(pageGlyph(604).starts).toBe(3); // Al-Ikhlas, Al-Falaq, An-Naas
    expect(pageGlyph(1).starts).toBe(1);
    expect(pageGlyph(3).starts).toBe(0);
    expect(pageGlyph(602).starts).toBe(3);
  });

  test('a pie where a quarter begins, filled to it: whole where a hizb begins', () => {
    for (let p = 1; p <= 604; p++) expect(!!pageGlyph(p).quarter).toBe(!!hizbMarkIn(qcfPageRange(p)));
    // Page 587: half way through Hizb 59 begins on its third line of 15 (after Al-Infitar's title and bismillah): the first third's end.
    expect(pageGlyph(587).quarter).toEqual({ line: 0, end: true, fill: 2 });
    expect(pageGlyph(1).quarter?.fill).toBe(4);
    expect(pageGlyph(588).quarter).toBeNull();
  });
});
