import { surahRange } from '@/data/quran';

import { ayahAudioUrl, RECITERS, reciterOf, stepQueue } from './audio-reciters';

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
