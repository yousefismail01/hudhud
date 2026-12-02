import { mushafOf } from '@/data/mushafs';
import { surahRange, TOTAL_AYAHS } from '@/data/quran';

import { BISMILLAH_GLYPHS, inRanges, QCF_PAGES, QCF_WIDEST, qcfJuzPage, qcfPage, qcfPageOf, qcfPageRange, qcfPagesOf, qcfPills, qcfPlaceOf, qcfSurahPage, qcfTitle, readPage } from './qcf';

const all = Array.from({ length: QCF_PAGES }, (_, i) => qcfPage(i + 1));

describe('the QPC V4 layout', () => {
  it('has 604 pages, 15 lines from page 3 on', () => {
    expect(all).toHaveLength(604);
    all.slice(2).forEach((lines) => expect(lines).toHaveLength(15));
    expect(qcfPage(0)).toEqual([]);
    expect(qcfPage(605)).toEqual([]);
  });

  it('holds every ayah once, in order', () => {
    let expect_ = 1;
    for (const lines of all)
      for (const line of lines)
        if (line.kind === 'ayahs')
          for (const w of line.words) {
            if (w.ayah === expect_) expect_++;
            else expect(w.ayah).toBe(expect_ - 1);
            expect(w.glyphs).toMatch(/^\S+$/);
          }
    expect(expect_).toBe(TOTAL_AYAHS + 1);
  });

  it('puts every ayah on the page the 1421 table does', () => {
    const table = mushafOf('madinah-1421').layout!;
    for (let id = 1; id <= TOTAL_AYAHS; id++) expect(qcfPageOf(id)).toBe(table.pageOfAyah(id));
  });

  it('titles every surah once, each followed by a bismillah but Al-Fatihah and At-Tawbah', () => {
    const flat = all.flat();
    const titles = flat.flatMap((l, i) => (l.kind === 'title' ? [{ surah: l.surah, next: flat[i + 1] }] : []));
    expect(titles.map((t) => t.surah)).toEqual(Array.from({ length: 114 }, (_, i) => i + 1));
    for (const t of titles) {
      if (t.surah === 1 || t.surah === 9) expect(t.next.kind).toBe('ayahs');
      else expect(t.next.kind).toBe('bismillah');
    }
  });

  it('centres the first two pages (a narrow printed block) and justifies a full page', () => {
    for (const page of [1, 2]) for (const l of qcfPage(page)) if (l.kind === 'ayahs') expect(l.centred).toBe(true);
    for (const l of qcfPage(300)) if (l.kind === 'ayahs') expect(l.centred).toBe(false);
    expect(QCF_WIDEST).toBeGreaterThan(15);
    expect(QCF_WIDEST).toBeLessThan(17);
  });

  it('draws the bismillah from Al-Fatihah 1 without its end mark', () => {
    expect(BISMILLAH_GLYPHS).toHaveLength(4);
  });
});

describe('the pages a task needs', () => {
  it('finds a surah on its pages', () => {
    expect(qcfPagesOf([surahRange(1)])).toEqual([1]);
    expect(qcfPagesOf([surahRange(78)])).toEqual([582, 583]);
    expect(qcfPagesOf([surahRange(114)])).toEqual([604]);
  });

  it('includes every page between stretches, in order', () => {
    expect(qcfPagesOf([surahRange(112), surahRange(108)])).toEqual([602, 603, 604]);
    expect(qcfPagesOf([])).toEqual([]);
  });

  it('knows what a page shows and whether an ayah is the task’s', () => {
    expect(qcfPageRange(1)).toEqual({ start: 1, end: 7 });
    expect(qcfPageRange(604).end).toBe(TOTAL_AYAHS);
    expect(inRanges(5, [{ start: 1, end: 7 }])).toBe(true);
    expect(inRanges(8, [{ start: 1, end: 7 }])).toBe(false);
    expect(qcfTitle(2)).toBe('سورة البقرة');
  });
});

describe('the reader helpers', () => {
  it('reads a page number only when it is a real page', () => {
    expect(readPage('562')).toBe(562);
    expect(readPage(1)).toBe(1);
    expect(readPage('0')).toBeNull();
    expect(readPage('605')).toBeNull();
    expect(readPage('2.5')).toBeNull();
    expect(readPage(undefined)).toBeNull();
  });

  it('names a page by the surah and juz it opens in, and finds a surah or juz by its first page', () => {
    expect(qcfPlaceOf(562)).toEqual({ surah: 67, juz: 29 });
    expect(qcfSurahPage(67)).toBe(562);
    expect(qcfSurahPage(2)).toBe(2);
    expect(qcfJuzPage(30)).toBe(582);
  });

  it('places each ayah of a line from right to left, filling the drawn text exactly', () => {
    for (const page of [3, 300, 562, 604]) {
      for (const line of qcfPage(page)) {
        if (line.kind !== 'ayahs') continue;
        const width = 360;
        const size = 22;
        const spread = 1.5;
        const pills = qcfPills(line, width, size, spread);
        expect(pills.map((p) => p.ayah)).toEqual(line.segments.map((s) => s.ayah));
        const total = line.width * size + (line.words.length - 1) * spread;
        // The first ayah ends at the text's right edge, the last starts at its left (widths are stored to 1/1000 em: within a tenth of a point), none overlap.
        expect(Math.abs(pills[0].left + pills[0].width - (width + total) / 2)).toBeLessThan(0.1);
        expect(Math.abs(pills[pills.length - 1].left - (width - total) / 2)).toBeLessThan(0.1);
        for (let i = 1; i < pills.length; i++) expect(pills[i].left + pills[i].width).toBeLessThanOrEqual(pills[i - 1].left + 1e-6);
      }
    }
  });
});
