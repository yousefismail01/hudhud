import { surahRange } from '@/data/quran';

import { allAyahText, ayahCitation, ayahText, shareText } from './quran-text';

describe('the Uthmani text', () => {
  it('has every ayah, starting each surah where quran.ts does', () => {
    expect(allAyahText()).toHaveLength(6236);
    expect(ayahText(1)).toContain('بِسْمِ');
    expect(ayahText(surahRange(112).start)).toContain('قُلْ');
    expect(ayahText(6237)).toBe('');
  });

  it('names and shares an ayah', () => {
    expect(ayahCitation(surahRange(67).start)).toBe('Al-Mulk 67:1');
    expect(shareText(1, 'In the name of Allah')).toBe(`${ayahText(1)}\n\nIn the name of Allah\n\n— Al-Faatiha 1:1`);
    expect(shareText(1, null)).toBe(`${ayahText(1)}\n\n— Al-Faatiha 1:1`);
  });
});
