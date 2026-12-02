import { juzRange, surahRange } from '@/data/quran';
import { placeParts, unbroken } from '@/lib/labels';

describe('what a task covers, in a name and a line (placeParts)', () => {
  const tur = surahRange(52);
  it('splits one stretch inside a surah into its name and its ayahs', () => {
    expect(placeParts([{ start: tur.start, end: tur.start + 7 }])).toEqual({ name: 'At-Tur', under: 'Ayahs 1\u2060–\u20608', whole: true });
    expect(placeParts([{ start: tur.start + 4, end: tur.start + 4 }])).toEqual({ name: 'At-Tur', under: 'Ayah 5', whole: true });
  });
  it('keeps one title for a whole surah, a juz or a run of surahs', () => {
    expect(placeParts([tur])).toEqual({ name: 'At-Tur', under: null, whole: true });
    expect(placeParts([juzRange(30)])).toEqual({ name: 'Juz 30', under: null, whole: true });
    expect(placeParts([{ start: surahRange(67).start, end: surahRange(69).end }]).under).toBeNull();
  });
  it('never lets the first stretch read as the whole of several', () => {
    // Two stretches that do not touch (touching ones are one stretch).
    const two = placeParts([surahRange(55), { start: surahRange(57).start, end: surahRange(57).start + 9 }]);
    expect(two.whole).toBe(false);
    expect(two.name).toBe('Ar-Rahman');
    expect(two.under).toMatch(/^and Al-Hadid 1/);
    expect(placeParts([surahRange(55), surahRange(58), surahRange(60), surahRange(62)]).under).toBe('and 3 more stretches');
  });
  it('keeps a hyphenated name whole', () => {
    expect(unbroken('Al-Waqi\'ah to Al-Hadid')).toBe('Al\u2060-\u2060Waqi\'ah to Al\u2060-\u2060Hadid');
  });
});
