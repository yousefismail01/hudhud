import { type AyahRange, pageOfAyah, pageRange, surahRange, TOTAL_AYAHS } from '@/data/quran';
import { countSimilarAyahs, similarIn, verseName, watchFor } from '@/lib/similar';
import { emptySnapshot } from '@/lib/snapshot';
import { snapshotOf } from '@/lib/testing';

// Pairs below are as stated in the upstream source files (see mutashabihat-data.test.ts).
const id = (surah: number, ayah: number) => surahRange(surah).start + ayah - 1;
const one = (surah: number, ayah: number): AyahRange => ({ start: id(surah, ayah), end: id(surah, ayah) });
const names = (ranges: AyahRange[]) => ranges.map(verseName);

describe('similarIn', () => {
  it('finds a verse and what it resembles', () => {
    const found = similarIn([one(2, 35)]);
    expect(found).toHaveLength(1);
    expect(verseName(found[0].verse)).toBe('Al-Baqara 2:35');
    expect(names(found[0].like)).toEqual(['Al-A\'raaf 7:19']);
  });

  it('reads a pair from either side, even where the source lists it one way only', () => {
    // Upstream lists 2:3 → 8:3, 27:3, 31:4 but gives 8:3 no line of its own.
    const back = similarIn([one(8, 3)]);
    expect(back).toHaveLength(1);
    expect(names(back[0].like)).toContain('Al-Baqara 2:3');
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
    expect(passage && verseName(passage.verse)).toBe('Al-Baqara 2:47–48');
    expect(passage && names(passage.like)).toEqual(['Al-Baqara 2:122–123']);
  });

  it('returns verses in mushaf order, each once, and nothing for a range without any', () => {
    const page = pageRange(pageOfAyah(id(2, 35)));
    const found = similarIn([page, page]);
    const starts = found.map((s) => s.verse.start);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
    expect(new Set(found.map((s) => `${s.verse.start}-${s.verse.end}`)).size).toBe(found.length);
    for (const s of found) expect(s.verse.end >= page.start && s.verse.start <= page.end).toBe(true);
    // Al-Fatiha: the source lists nothing for it.
    expect(similarIn([surahRange(1)])).toEqual([]);
  });

  it('counts the ayahs that have a resemblance', () => {
    expect(countSimilarAyahs([one(2, 35)])).toBe(1);
    expect(countSimilarAyahs([surahRange(1)])).toBe(0);
    expect(countSimilarAyahs([{ start: 1, end: TOTAL_AYAHS }])).toBe(1555);
  });
});

describe('watchFor', () => {
  it('splits counterparts by whether they are memorized', () => {
    // 2:34 resembles 7:11, 15:31, 17:61, 18:50, 20:116 and 38:74.
    const snapshot = snapshotOf([{ ranges: [surahRange(7), one(18, 50)], strength: 0.9, reviewedDaysAgo: 3 }]);
    const watch = watchFor([one(2, 34)], snapshot);
    expect(names(watch.known.map((r) => r.like))).toEqual(["Al-A'raaf 7:11", 'Al-Kahf 18:50']);
    expect(names(watch.unknown.map((r) => r.like))).toEqual(['Al-Hijr 15:31', 'Al-Israa 17:61', 'Taa-Haa 20:116', 'Saad 38:74']);
    expect(watch.known.every((r) => r.known)).toBe(true);
    expect(watch.unknown.some((r) => r.known)).toBe(false);
    expect(watch.hidden).toBe(0);
  });

  it('only counts a passage as known when all of it is memorized', () => {
    const half = snapshotOf([{ ranges: [one(2, 122)], strength: 0.9, reviewedDaysAgo: 1 }]);
    const passage = { start: id(2, 47), end: id(2, 48) };
    const watch = watchFor([passage], half);
    const row = [...watch.known, ...watch.unknown].find((r) => verseName(r.like) === 'Al-Baqara 2:122–123');
    expect(row?.known).toBe(false);
  });

  it('caps a long passage, keeping known ones first', () => {
    const snapshot = snapshotOf([{ ranges: [surahRange(7)], strength: 0.9, reviewedDaysAgo: 3 }]);
    const watch = watchFor([surahRange(2)], snapshot, 5);
    expect(watch.known.length + watch.unknown.length).toBe(5);
    expect(watch.hidden).toBeGreaterThan(0);
    const full = watchFor([surahRange(2)], snapshot, 100000);
    expect(watch.known).toEqual(full.known.slice(0, watch.known.length));
    expect(watch.known.length + watch.unknown.length + watch.hidden).toBe(full.known.length + full.unknown.length);
    // Known ones are in mushaf order of the verse being recited.
    const starts = full.known.map((r) => r.verse.start);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
  });

  it('is empty where there is nothing to watch', () => {
    expect(watchFor([surahRange(1)], emptySnapshot())).toEqual({ known: [], unknown: [], hidden: 0 });
  });

  it('is cheap enough to run when a screen opens', () => {
    const snapshot = snapshotOf([{ ranges: [{ start: 1, end: TOTAL_AYAHS }], strength: 0.9, reviewedDaysAgo: 3 }]);
    watchFor([surahRange(2)], snapshot); // builds the index
    const started = Date.now();
    for (let i = 0; i < 20; i++) watchFor([{ start: 1, end: 1200 }], snapshot);
    expect((Date.now() - started) / 20).toBeLessThan(25);
  });
});

describe('verseName', () => {
  it('names verses and passages by surah and ayah', () => {
    expect(verseName(one(2, 35))).toBe('Al-Baqara 2:35');
    expect(verseName({ start: id(2, 47), end: id(2, 48) })).toBe('Al-Baqara 2:47–48');
  });
});
