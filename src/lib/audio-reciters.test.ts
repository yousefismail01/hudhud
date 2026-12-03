import { surahRange } from '@/data/quran';

import { ayahIndexAt, basmalaIn, DEFAULT_RECITER, knownReciter, movePin, opensWithBasmala, RECITERS, inQueue, playsOn, previousAyah, queueOf, reciterOf, reciterSections, stepQueue, togglePin } from './audio-reciters';

describe('reciters', () => {
  it('has each reciter once, the default among them; an id it does not have reads as the default', () => {
    expect(new Set(RECITERS.map((r) => r.id)).size).toBe(RECITERS.length);
    expect(RECITERS.some((r) => r.id === DEFAULT_RECITER)).toBe(true);
    expect(reciterOf('muaiqly').id).toBe('muaiqly');
    expect(reciterOf('Alafasy_128kbps').id).toBe(DEFAULT_RECITER);
    expect(knownReciter('husary')).toBe('husary');
    expect(knownReciter('Alafasy_128kbps')).toBeNull();
  });

  it('steps a queue through repeats and ayahs, then ends', () => {
    let q = stepQueue({ ayah: 10, end: 11, times: 2, round: 0 });
    expect(q).toEqual({ ayah: 10, end: 11, times: 2, round: 1 });
    q = stepQueue(q!);
    expect(q).toEqual({ ayah: 11, end: 11, times: 2, round: 0 });
    q = stepQueue(q!);
    expect(q).toEqual({ ayah: 11, end: 11, times: 2, round: 1 });
    expect(stepQueue(q!)).toBeNull();
  });
});

describe('the reciter list (reciterSections, togglePin, movePin)', () => {
  test('pinned first in their order, the rest after, search on both, unknown ids dropped', () => {
    const { pinned, rest } = reciterSections(['dosari', 'gone_reciter', 'afasy']);
    expect(pinned.map((r) => r.id)).toEqual(['dosari', 'afasy']);
    expect(rest).toHaveLength(RECITERS.length - 2);
    expect(rest.some((r) => r.id === 'dosari')).toBe(false);
    const found = reciterSections(['dosari'], 'ma');
    expect(found.pinned).toEqual([]);
    expect(found.rest.length).toBeGreaterThan(0);
    expect(found.rest.every((r) => r.name.toLowerCase().includes('ma'))).toBe(true);
    expect(reciterSections([], 'basit').rest.length).toBe(1);
  });
  test('pinning adds to the end, unpinning removes; moving keeps everything once', () => {
    expect(togglePin(['a'], 'b')).toEqual(['a', 'b']);
    expect(togglePin(['a', 'b'], 'a')).toEqual(['b']);
    expect(movePin(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(movePin(['a', 'b', 'c'], 0, 9)).toEqual(['b', 'c', 'a']);
    expect(movePin(['a'], 3, 0)).toEqual(['a']);
  });
});

describe('the basmala before a surah', () => {
  const first = (n: number) => surahRange(n).start;

  it('opens every surah but Al-Fatihah and At-Tawbah, on its first ayah only', () => {
    expect(opensWithBasmala(first(67))).toBe(true);
    expect(opensWithBasmala(first(2))).toBe(true);
    expect(opensWithBasmala(first(67) + 1)).toBe(false);
    expect(opensWithBasmala(first(1))).toBe(false);
    expect(opensWithBasmala(first(9))).toBe(false);
  });

  it('is in the file when the first ayah begins well into it, else is the voice\'s Al-Fatihah 1:1', () => {
    expect(basmalaIn([[2734, 5119]])).toBe('file');
    expect(basmalaIn([[0, 2579]])).toBe('fatihah');
    expect(basmalaIn([[361, 4000]])).toBe('fatihah');
  });
});

describe('the ayah at a time in a surah file', () => {
  const ayahs = [
    [0, 2579],
    [2779, 5015],
    [5215, 8071],
  ] as const;
  it('is the last ayah to have begun, the first before any, a gap belonging to the ayah before it', () => {
    expect(ayahIndexAt(ayahs, 0)).toBe(0);
    expect(ayahIndexAt(ayahs, 2600)).toBe(0);
    expect(ayahIndexAt(ayahs, 2779)).toBe(1);
    expect(ayahIndexAt(ayahs, 99999)).toBe(2);
    expect(ayahIndexAt([[500, 900]], 0)).toBe(0);
  });
});

describe('a queue of stretches apart (E2)', () => {
  const walk = (q: ReturnType<typeof queueOf>) => {
    const out: number[] = [];
    for (let at = q; at; at = stepQueue(at)) out.push(at.ayah);
    return out;
  };
  it('recites exactly the stretches, in their order, never the ayahs between', () => {
    // Three stretches far apart (17 ayahs): never the thousands of ayahs between them.
    const stretches = [
      { start: 1, end: 3 },
      { start: 5263, end: 5265 },
      { start: 6111, end: 6121 },
    ];
    const once = walk(queueOf(stretches));
    expect(once).toEqual([1, 2, 3, 5263, 5264, 5265, ...Array.from({ length: 11 }, (_, i) => 6111 + i)]);
    expect(walk(queueOf(stretches, 3))).toHaveLength(17 * 3);
  });

  it('keeps the order shown, starts inside a stretch, and recites a context ayah alone', () => {
    const stretches = [
      { start: 6230, end: 6231 },
      { start: 10, end: 11 },
    ];
    expect(walk(queueOf(stretches))).toEqual([6230, 6231, 10, 11]);
    expect(walk(queueOf(stretches, 1, 6231))).toEqual([6231, 10, 11]);
    expect(walk(queueOf(stretches, 1, 500))).toEqual([500]);
    expect(queueOf([])).toBeNull();
  });

  it('goes back across a stretch to the last ayah of the one before', () => {
    const q = queueOf([
      { start: 10, end: 11 },
      { start: 20, end: 21 },
    ])!;
    expect(previousAyah({ ...q, ayah: 20 })).toBe(11);
    expect(previousAyah({ ...q, ayah: 21 })).toBe(20);
    expect(previousAyah(q)).toBeNull();
    expect(playsOn({ ...q, ayah: 11 })).toBe(false);
    expect(playsOn({ ...q, ayah: 10 })).toBe(true);
  });
});

describe('a queue given overlapping stretches', () => {
  it('recites each ayah once and ends', () => {
    const q = queueOf([
      { start: 1, end: 5 },
      { start: 3, end: 8 },
      { start: 1, end: 5 },
    ]);
    const out: number[] = [];
    for (let at = q; at && out.length < 50; at = stepQueue(at)) out.push(at.ayah);
    expect(out).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(inQueue(q!, 9)).toBe(false);
  });
});
