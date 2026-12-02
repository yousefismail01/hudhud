import table from '@/data/surah-name-glyphs.json';
import { hasSurahNameArt, SURAH_NAME_GLYPHS, surahNameArtWidth } from '@/ui/surah-name-art';

describe('the surah-name artwork table', () => {
  it('has one distinct glyph for each of the 114 surahs, Al-Fatihah included', () => {
    expect(table.codes).toHaveLength(114);
    expect(new Set(table.codes).size).toBe(114);
    expect(hasSurahNameArt(1)).toBe(true);
    expect(hasSurahNameArt(114)).toBe(true);
    expect(hasSurahNameArt(0)).toBe(false);
    expect(hasSurahNameArt(115)).toBe(false);
    expect(SURAH_NAME_GLYPHS[1]).toBe(table.codes[0]);
  });

  it('gives each name a width in proportion to its height, as the banners expect', () => {
    for (let n = 1; n <= 114; n++) {
      const w = surahNameArtWidth(n, 10);
      expect(w).toBeGreaterThan(15);
      expect(w).toBeLessThan(30);
    }
    expect(surahNameArtWidth(0, 10)).toBe(0);
  });
});
