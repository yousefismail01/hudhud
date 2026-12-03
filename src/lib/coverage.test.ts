import { type AyahRange, TOTAL_AYAHS } from '@/data/quran';
import { contains, cover, coverOfIds, coverOfMask, covers, idsOf, intersect, isCover, minus, runsOf, sameCover, size, union } from '@/lib/coverage';

// The reference model: a bitset over 1..TOTAL_AYAHS. Every operation must agree with it exactly.
type Bits = Uint8Array;
const bitsOf = (ranges: readonly AyahRange[]): Bits => {
  const b = new Uint8Array(TOTAL_AYAHS + 2);
  for (const r of ranges) {
    if (!Number.isFinite(r.start) || !Number.isFinite(r.end)) continue;
    for (let id = Math.max(1, Math.ceil(r.start)); id <= Math.min(TOTAL_AYAHS, Math.floor(r.end)); id++) b[id] = 1;
  }
  return b;
};
const rangesOfBits = (b: Bits): AyahRange[] => {
  const out: AyahRange[] = [];
  for (let id = 1; id <= TOTAL_AYAHS; id++) {
    if (!b[id]) continue;
    const last = out[out.length - 1];
    if (last && last.end === id - 1) last.end = id;
    else out.push({ start: id, end: id });
  }
  return out;
};

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

// Random ranges, deliberately messy: unsorted, overlapping, adjacent, some reversed, out of bounds or non-finite.
function messy(r: () => number): AyahRange[] {
  const n = Math.floor(r() * 8);
  const out: AyahRange[] = [];
  for (let i = 0; i < n; i++) {
    const kind = r();
    const start = Math.floor(r() * (TOTAL_AYAHS + 20)) - 10;
    const len = Math.floor(r() * (r() < 0.2 ? 400 : 12));
    if (kind < 0.05) out.push({ start: NaN, end: 4 });
    else if (kind < 0.1) out.push({ start: start + len, end: start });
    else if (kind < 0.15 && out.length) out.push({ start: out[out.length - 1].end + 1, end: out[out.length - 1].end + 1 + len });
    else out.push({ start, end: start + len });
  }
  return out;
}

const SEEDS = process.env.LONG ? 3000 : 300;

describe('coverage against a bitset reference', () => {
  it('cover, size, idsOf and contains agree with the bitset', () => {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const r = rng(seed);
      const a = messy(r);
      const c = cover(a);
      expect(isCover(c)).toBe(true);
      expect(c).toEqual(rangesOfBits(bitsOf(a)));
      const bits = bitsOf(a);
      expect(size(a)).toBe(bits.reduce((n, x) => n + x, 0));
      expect(idsOf(a)).toEqual(Array.from({ length: TOTAL_AYAHS }, (_, i) => i + 1).filter((id) => bits[id]));
      for (let k = 0; k < 20; k++) {
        const id = 1 + Math.floor(r() * TOTAL_AYAHS);
        expect(contains(c, id)).toBe(bits[id] === 1);
      }
    }
  });

  it('union, minus, intersect, covers and sameCover agree with the bitset', () => {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const r = rng(seed * 7919);
      const a = messy(r);
      const b = messy(r);
      const x = bitsOf(a);
      const y = bitsOf(b);
      const op = (f: (p: number, q: number) => number) => rangesOfBits(x.map((p, i) => f(p, y[i])) as Bits);
      expect(union(a, b)).toEqual(op((p, q) => p | q));
      expect(minus(a, b)).toEqual(op((p, q) => p & (1 - q)));
      expect(intersect(a, b)).toEqual(op((p, q) => p & q));
      expect(covers(a, b)).toBe(op((p, q) => q & (1 - p)).length === 0);
      expect(sameCover(a, b)).toBe(op((p, q) => p ^ q).length === 0);
      for (const out of [union(a, b), minus(a, b), intersect(a, b)]) expect(isCover(out)).toBe(true);
    }
  });

  it('builds covers from ids and masks without joining across a gap', () => {
    expect(coverOfIds([5, 3, 4, 9, 9, 10])).toEqual([
      { start: 3, end: 5 },
      { start: 9, end: 10 },
    ]);
    const mask = new Uint8Array(TOTAL_AYAHS + 1);
    for (const id of [1, 2, 4, 6236]) mask[id] = 1;
    expect(coverOfMask(mask)).toEqual([
      { start: 1, end: 2 },
      { start: 4, end: 4 },
      { start: 6236, end: 6236 },
    ]);
    expect(coverOfMask(mask, [{ start: 2, end: 5 }])).toEqual([
      { start: 2, end: 2 },
      { start: 4, end: 4 },
    ]);
  });

  it('joins ids in the order given, and inside one surah when asked', () => {
    // Reading order kept: a wrapped run stays two stretches.
    expect(runsOf([6235, 6236, 1, 2])).toEqual([
      { start: 6235, end: 6236 },
      { start: 1, end: 2 },
    ]);
    // Al-Fatihah ends at 7; Al-Baqarah begins at 8.
    expect(runsOf([6, 7, 8, 9], true)).toEqual([
      { start: 6, end: 7 },
      { start: 8, end: 9 },
    ]);
    expect(runsOf([6, 7, 8, 9])).toEqual([{ start: 6, end: 9 }]);
  });

  it('never invents an ayah from invalid input', () => {
    expect(cover([{ start: 10, end: 5 }])).toEqual([]);
    expect(cover([{ start: NaN, end: 5 }, { start: 1, end: Infinity }])).toEqual([]);
    expect(cover([{ start: -3, end: 2 }, { start: 6230, end: 7000 }])).toEqual([
      { start: 1, end: 2 },
      { start: 6230, end: 6236 },
    ]);
    expect(cover([{ start: 1.5, end: 3.5 }])).toEqual([{ start: 2, end: 3 }]);
  });
});
