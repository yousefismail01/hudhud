import { juzRange, surahRange } from '@/data/quran';
import { placeParts, taskParts, taskPlace, unbroken } from '@/lib/labels';

describe('one task, the same words on the card and in every row (taskParts, taskPlace)', () => {
  // An old review whose round wraps: Al-Fajr (89) first, then the round from An-Naba (78) on, as the walk reads it.
  const fajr = surahRange(89);
  const naba = { start: surahRange(78).start, end: surahRange(79).end };
  const mutaffifin = surahRange(83);
  const said = "Al-Fajr, then An-Naba to An-Nazi'at and Al-Mutaffifin";
  it('a wrapped review is named in its reading order, card and row alike', () => {
    expect(taskParts(said, [fajr, naba, mutaffifin])).toEqual({ name: 'Al-Fajr', under: "then An-Naba to An-Nazi'at and Al-Mutaffifin", whole: false });
    expect(taskPlace(said, [fajr, naba, mutaffifin])).toBe(said);
  });
  it('a row is the card’s name and its line, never "+N more"', () => {
    const ranges = [surahRange(55), surahRange(58), surahRange(60), surahRange(62)];
    const card = taskParts('x', ranges);
    expect(taskPlace('x', ranges)).toBe(`${card.name} ${card.under}`);
    expect(taskPlace('x', ranges)).toBe('Ar-Rahman and 3 more stretches');
    expect(taskPlace('x', ranges)).not.toMatch(/\+\d/);
  });
  it('one stretch is its own title', () => {
    const tur = surahRange(52);
    expect(taskPlace('x', [{ start: tur.start, end: tur.start + 7 }])).toBe('At-Tur 1–8');
    expect(taskPlace('x', [tur])).toBe('At-Tur');
    expect(taskPlace('x', [juzRange(30)])).toBe('Juz 30');
  });
});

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
