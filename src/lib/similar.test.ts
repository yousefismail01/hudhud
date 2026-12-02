import { type AyahRange, pageOfAyah, pageRange, surahRange, TOTAL_AYAHS } from '@/data/quran';
import { countSimilarAyahs, similarIn, verseName } from '@/lib/similar';

// Pairs below are as stated in the upstream source files (see mutashabihat-data.test.ts).
const id = (surah: number, ayah: number) => surahRange(surah).start + ayah - 1;
const one = (surah: number, ayah: number): AyahRange => ({ start: id(surah, ayah), end: id(surah, ayah) });
const names = (ranges: AyahRange[]) => ranges.map(verseName);

describe('similarIn', () => {
  it('finds a verse and what it resembles', () => {
    const found = similarIn([one(2, 35)]);
    expect(found).toHaveLength(1);
    expect(verseName(found[0].verse)).toBe('Al-Baqarah 2:35');
    expect(names(found[0].like)).toEqual(['Al-A\'raf 7:19']);
  });

  it('reads a pair from either side, even where the source lists it one way only', () => {
    // Upstream lists 2:3 → 8:3, 27:3, 31:4 but gives 8:3 no line of its own.
    const back = similarIn([one(8, 3)]);
    expect(back).toHaveLength(1);
    expect(names(back[0].like)).toContain('Al-Baqarah 2:3');
  });

  it('is symmetric throughout', () => {
    const all = similarIn([{ start: 1, end: TOTAL_AYAHS }]);
    const links = new Set(all.flatMap(({ verse, like }) => like.map((l) => `${verse.start}-${verse.end}>${l.start}-${l.end}`)));
    for (const link of links) {
      const [from, to] = link.split('>');
      expect(links.has(`${to}>${from}`)).toBe(true);
    }
  });

  it('keeps passages whole and finds them from any ayah in them', () => {
    const found = similarIn([one(2, 48)]);
    const passage = found.find((s) => s.verse.start !== s.verse.end);
    expect(passage && verseName(passage.verse)).toBe('Al-Baqarah 2:47–48');
    expect(passage && names(passage.like)).toEqual(['Al-Baqarah 2:122–123']);
  });

  it('returns verses in mushaf order, each once, and nothing for a range without any', () => {
    const page = pageRange(pageOfAyah(id(2, 35)));
    const found = similarIn([page, page]);
    const starts = found.map((s) => s.verse.start);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
    expect(new Set(found.map((s) => `${s.verse.start}-${s.verse.end}`)).size).toBe(found.length);
    for (const s of found) expect(s.verse.end >= page.start && s.verse.start <= page.end).toBe(true);
    // Al-Fatihah: the source lists nothing for it.
    expect(similarIn([surahRange(1)])).toEqual([]);
  });

  it('counts the ayahs that have a resemblance', () => {
    expect(countSimilarAyahs([one(2, 35)])).toBe(1);
    expect(countSimilarAyahs([surahRange(1)])).toBe(0);
    expect(countSimilarAyahs([{ start: 1, end: TOTAL_AYAHS }])).toBe(1555);
  });
});

describe('verseName', () => {
  it('names verses and passages by surah and ayah', () => {
    expect(verseName(one(2, 35))).toBe('Al-Baqarah 2:35');
    expect(verseName({ start: id(2, 47), end: id(2, 48) })).toBe('Al-Baqarah 2:47–48');
  });
});
