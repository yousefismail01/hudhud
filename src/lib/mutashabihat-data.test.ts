/**
 * Sanity checks on src/data/mutashabihat.json, the converted upstream dataset.
 * The pairs below are copied from the upstream txt files (txts/1.txt,
 * txts/5.txt, txts/10.txt at commit 7b259fc), not chosen from memory.
 */
import data from '@/data/mutashabihat.json';
import { ayahRef, surahRange, TOTAL_AYAHS } from '@/data/quran';

type Counterpart = number | number[];
const table = data as unknown as Record<string, [number, ...Counterpart[]][]>;

const id = (surah: number, ayah: number) => surahRange(surah).start + ayah - 1;
const ref = (n: number) => {
  const { surah, ayah } = ayahRef(n);
  return `${surah.n}:${ayah}`;
};

/** Every stated relation as "first-last>first-last", in global ids. */
function relations(): Set<string> {
  const out = new Set<string>();
  for (const [start, entries] of Object.entries(table)) {
    for (const [end, ...like] of entries) {
      for (const c of like) {
        const [a, b] = Array.isArray(c) ? c : [c, c];
        out.add(`${start}-${end}>${a}-${b}`);
      }
    }
  }
  return out;
}
/** The counterparts stated for one source passage, written as surah:ayah or surah:a-b. */
function statedFor(surah: number, from: number, to = from): string[] {
  const entries = table[String(id(surah, from))] ?? [];
  const entry = entries.find(([end]) => end === id(surah, to));
  if (!entry) return [];
  return entry.slice(1).map((c) => {
    const [a, b] = Array.isArray(c) ? c : [c, c];
    return a === b ? ref(a) : `${ref(a)}-${ayahRef(b).ayah}`;
  });
}

describe('mutashabihat data', () => {
  it('uses only real ayah ids and well-formed passages', () => {
    for (const [start, entries] of Object.entries(table)) {
      const first = Number(start);
      expect(Number.isInteger(first)).toBe(true);
      for (const [end, ...like] of entries) {
        expect(first).toBeGreaterThanOrEqual(1);
        expect(end).toBeGreaterThanOrEqual(first);
        expect(end).toBeLessThanOrEqual(TOTAL_AYAHS);
        expect(like.length).toBeGreaterThan(0);
        for (const c of like) {
          const [a, b] = Array.isArray(c) ? c : [c, c];
          expect(Array.isArray(c) ? c.length : 1).toBeLessThanOrEqual(2);
          expect(a).toBeGreaterThanOrEqual(1);
          expect(b).toBeGreaterThanOrEqual(a);
          expect(b).toBeLessThanOrEqual(TOTAL_AYAHS);
          // Never a passage paired with itself.
          expect(a === first && b === end).toBe(false);
        }
      }
    }
  });

  it('has the size the conversion reported', () => {
    expect(relations().size).toBe(2453);
  });

  it('keeps both directions where the source states both', () => {
    const all = relations();
    // 2:34 and 7:11 are each listed under the other upstream.
    expect(all.has(`${id(2, 34)}-${id(2, 34)}>${id(7, 11)}-${id(7, 11)}`)).toBe(true);
    expect(all.has(`${id(7, 11)}-${id(7, 11)}>${id(2, 34)}-${id(2, 34)}`)).toBe(true);
    // And so are the two-ayah passages 2:47-48 and 2:122-123.
    expect(all.has(`${id(2, 47)}-${id(2, 48)}>${id(2, 122)}-${id(2, 123)}`)).toBe(true);
    expect(all.has(`${id(2, 122)}-${id(2, 123)}>${id(2, 47)}-${id(2, 48)}`)).toBe(true);
  });

  it('round-trips pairs taken from the source files', () => {
    // txts/1.txt: "2:35|7:19", "2:58|7:161", "2:62|5:69,22:17"
    expect(statedFor(2, 35)).toEqual(['7:19']);
    expect(statedFor(2, 58)).toEqual(['7:161']);
    expect(statedFor(2, 62)).toEqual(['5:69', '22:17']);
    // txts/1.txt: "2:34|7:11,15:31,17:61,18:50,20:116,38:74"
    expect(statedFor(2, 34)).toEqual(['7:11', '15:31', '17:61', '18:50', '20:116', '38:74']);
    // txts/1.txt: "2:47,2:48|2:122,2:123/"
    expect(statedFor(2, 47, 48)).toEqual(['2:122-123']);
    // txts/1.txt has "2:114" on two lines; both lists are kept, merged.
    expect(statedFor(2, 114)).toEqual(['5:33', '5:41', '6:21', '6:93', '11:18', '29:68', '61:7']);
  });

  it('keeps the malformed upstream line as upstream parses it', () => {
    // txts/5.txt: "4:95|9:20|61:11" — upstream keeps 4:95|9:20 only.
    expect(statedFor(4, 95)).toEqual(['9:20']);
  });

  it('converts 1-based surah:ayah, unlike the 0-based upstream json', () => {
    // Upstream's first entry is { src: 9, muts: [1162, 3161, 3472] }, which is 2:3.
    expect(ref(id(2, 3))).toBe('2:3');
    expect(id(2, 3)).toBe(10);
    expect(table['10']).toEqual([[10, 1163, 3162, 3473]]);
    expect(statedFor(2, 3)).toEqual(['8:3', '27:3', '31:4']);
  });
});
