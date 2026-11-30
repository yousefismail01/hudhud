import { surahRange } from '@/data/quran';

import { ayahAudioUrl, movePin, RECITERS, reciterOf, reciterSections, stepQueue, togglePin } from './audio-reciters';

describe('reciters', () => {
  it('points each ayah at its file', () => {
    expect(ayahAudioUrl('Alafasy_128kbps', surahRange(67).start)).toBe('https://everyayah.com/data/Alafasy_128kbps/067001.mp3');
    expect(ayahAudioUrl('unknown', 6236)).toBe('https://everyayah.com/data/Alafasy_128kbps/114006.mp3');
    expect(new Set(RECITERS.map((r) => r.id)).size).toBe(RECITERS.length);
    expect(reciterOf('Husary_128kbps').name).toContain('Husary');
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
    const { pinned, rest } = reciterSections(['Husary_128kbps', 'gone_reciter', 'Alafasy_128kbps']);
    expect(pinned.map((r) => r.id)).toEqual(['Husary_128kbps', 'Alafasy_128kbps']);
    expect(rest).toHaveLength(RECITERS.length - 2);
    expect(rest.some((r) => r.id === 'Husary_128kbps')).toBe(false);
    const found = reciterSections(['Husary_128kbps'], 'minsh');
    expect(found.pinned).toEqual([]);
    expect(found.rest.length).toBeGreaterThan(0);
    expect(found.rest.every((r) => r.name.toLowerCase().includes('minsh'))).toBe(true);
    expect(reciterSections([], 'teaching').rest.length).toBeGreaterThan(0);
  });
  test('pinning adds to the end, unpinning removes; moving keeps everything once', () => {
    expect(togglePin(['a'], 'b')).toEqual(['a', 'b']);
    expect(togglePin(['a', 'b'], 'a')).toEqual(['b']);
    expect(movePin(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(movePin(['a', 'b', 'c'], 0, 9)).toEqual(['b', 'c', 'a']);
    expect(movePin(['a'], 3, 0)).toEqual(['a']);
  });
});
