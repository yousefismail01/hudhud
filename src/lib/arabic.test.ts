import { surahs } from '@/data/quran';
import { SURAH_WORD, arabicDigits, stripTashkeel, surahTitle } from '@/lib/arabic';

describe('surah names', () => {
  it('has an Arabic name for all 114 surahs', () => {
    expect(surahs).toHaveLength(114);
    surahs.forEach((s, i) => {
      expect(s.n).toBe(i + 1);
      // Arabic letters and spaces only: no Latin, digits or stray punctuation.
      expect(s.ar).toMatch(/^[ء-يٱ ]+$/);
    });
  });

  it('keeps the names bare, so they match Tanzil exactly', () => {
    for (const s of surahs) expect(stripTashkeel(s.ar)).toBe(s.ar);
  });

  it('heads each title with the word surah and leaves the name unchanged', () => {
    for (const s of surahs) {
      const title = surahTitle(s);
      expect(title.startsWith(`${SURAH_WORD} `)).toBe(true);
      expect(title.slice(SURAH_WORD.length + 1)).toBe(s.ar);
    }
    expect(surahTitle(surahs[1])).toBe('سورة البقرة');
  });

  it('strips diacritics when comparing spellings', () => {
    expect(stripTashkeel('سُورَةُ البَقَرَةِ')).toBe('سورة البقرة');
  });
});

describe('arabicDigits', () => {
  it('writes numbers in Arabic-Indic digits', () => {
    expect(arabicDigits(0)).toBe('٠');
    expect(arabicDigits(7)).toBe('٧');
    expect(arabicDigits(286)).toBe('٢٨٦');
    expect(arabicDigits(6236)).toBe('٦٢٣٦');
  });
});
