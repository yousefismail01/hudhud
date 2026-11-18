import { passageOfAyah, passageRange, surahRange } from '@/data/quran';
import type { Task } from '@/lib/plan';
import { offersParts, partsOf, ratingsFor } from '@/lib/rate-parts';

const task = (ranges: Task['ranges'], extra: Partial<Task> = {}): Task => ({ id: 'old', kind: 'old', title: '', subtitle: '', ranges, noor: 40, done: false, ...extra });

const MULK = surahRange(67);
const QALAM = surahRange(68);

describe('partsOf', () => {
  it('lists the task passage by passage, in mushaf order, each named by labels', () => {
    const parts = partsOf(task([QALAM, MULK]));
    const passages = new Set<number>();
    for (let id = MULK.start; id <= QALAM.end; id++) passages.add(passageOfAyah(id));
    expect(parts.map((p) => p.key)).toEqual([...passages]);
    // Every ayah once, nothing outside the task.
    const ids = parts.flatMap((p) => p.ranges.flatMap((r) => Array.from({ length: r.end - r.start + 1 }, (_, i) => r.start + i)));
    expect(ids).toEqual(Array.from({ length: QALAM.end - MULK.start + 1 }, (_, i) => MULK.start + i));
    expect(parts[0].title.startsWith('Al-Mulk')).toBe(true);
    expect(parts.every((p) => p.title.length > 0)).toBe(true);
  });

  it('keeps a passage to the task\'s own ayahs', () => {
    const p = passageRange(passageOfAyah(MULK.start));
    const parts = partsOf(task([{ start: p.start + 2, end: p.end }]));
    expect(parts).toEqual([{ key: passageOfAyah(MULK.start), ranges: [{ start: p.start + 2, end: p.end }], title: expect.any(String) }]);
  });

  it('names a whole short surah by its name', () => {
    const nas = surahRange(114);
    expect(partsOf(task([nas]))[0].title).toBe('An-Naas');
  });
});

describe('offersParts', () => {
  it('only after Shaky or Forgot, on more than one passage, never a long ayah’s day', () => {
    const two = task([MULK]);
    expect(partsOf(two).length).toBeGreaterThan(1);
    expect(offersParts(two, 'shaky')).toBe(true);
    expect(offersParts(two, 'weak')).toBe(true);
    expect(offersParts(two, 'solid')).toBe(false);
    expect(offersParts(two, null)).toBe(false);
    expect(offersParts(task([surahRange(114)]), 'shaky')).toBe(false);
    expect(offersParts(task([MULK], { kind: 'new', part: { ayah: MULK.start, index: 1, of: 2 } }), 'shaky')).toBe(false);
  });
});

describe('ratingsFor', () => {
  const parts = partsOf(task([MULK, QALAM]));
  it('rates the chosen parts, the rest Solid', () => {
    const out = ratingsFor(parts, new Set([parts[1].key]), 'shaky');
    expect(out).toEqual({ rating: 'solid', parts: [{ rating: 'shaky', ranges: parts[1].ranges }] });
  });
  it('is the whole task at the rating when all or none are chosen ("All of it")', () => {
    expect(ratingsFor(parts, new Set(parts.map((p) => p.key)), 'weak')).toEqual({ rating: 'weak', parts: null });
    expect(ratingsFor(parts, new Set(), 'weak')).toEqual({ rating: 'weak', parts: null });
  });
});
