import { thePrint } from '@/data/mushafs';
import { hizbRange, juzRange, surahRange } from '@/data/quran';
import { ayahName, counted, everyStretch, factLine, joinSpoken, labelOf, noorText, pageLine, pageRefOf, placeOf, placeParts, spokenText, titleOfRanges, unbroken } from '@/lib/labels';

// Line-break steering (word joiner, no-break space) is for the eye only: VoiceOver reads it aloud (Q-011).
const STEERING = /[⁠ ]/;

describe('spokenText', () => {
  it('removes what unbroken() and pageRefOf() add for line breaks', () => {
    expect(unbroken("Al-Waqi'ah")).toMatch(STEERING);
    expect(spokenText(unbroken("Al-Waqi'ah"))).toBe("Al-Waqi'ah");
    const one = pageRefOf([surahRange(56)], thePrint());
    const many = pageRefOf([juzRange(30)], thePrint());
    for (const ref of [one, many]) {
      expect(ref).toMatch(STEERING);
      expect(spokenText(ref!)).not.toMatch(STEERING);
    }
  });

  it('leaves a place name without steering characters', () => {
    const parts = placeParts([{ start: surahRange(56).start, end: surahRange(56).start + 9 }]);
    expect(spokenText(`${parts.name}, ${parts.under}`)).not.toMatch(STEERING);
  });
});

describe('counted', () => {
  it('says one in the singular', () => {
    expect(counted(1, 'minute')).toBe('1 minute');
    expect(counted(0, 'minute')).toBe('0 minutes');
    expect(counted(12, 'day')).toBe('12 days');
    expect(counted(2, 'juz', 'juz')).toBe('2 juz');
  });
});

describe('joinSpoken', () => {
  it('keeps one closing mark per part', () => {
    expect(joinSpoken(['Why this?', 'Reviewed every 3 days'])).toBe('Why this? Reviewed every 3 days');
    expect(joinSpoken(['Solid', 'Plus 5 Noor', null, '', 'Back tomorrow.'])).toBe('Solid. Plus 5 Noor. Back tomorrow.');
    expect(joinSpoken([])).toBe('');
  });
});

describe('pageRefOf (Q-066)', () => {
  const print = thePrint();
  const page = (id: number) => print.layout!.pageOfAyah(id);
  it('names the pages a stretch apart is on, never every page between', () => {
    // 13 ayahs in two surahs far apart: Al-Inshiqaq 1–6 and An-Nas, never "pages 589–604".
    const ranges = [{ start: surahRange(84).start, end: surahRange(84).start + 5 }, surahRange(114)];
    expect(spokenText(pageRefOf(ranges, print)!)).toBe(`pages ${page(surahRange(84).start)} and ${page(surahRange(114).start)}`);
    // Given out of order, the same.
    expect(pageRefOf([...ranges].reverse(), print)).toBe(pageRefOf(ranges, print));
  });

  it('keeps one run for stretches on touching pages, and says many runs are in parts', () => {
    expect(spokenText(pageRefOf([juzRange(30)], print)!)).toBe('pages 582–604');
    expect(spokenText(pageRefOf([surahRange(113), surahRange(114)], print)!)).toBe('page 604');
    const apart = [1, 50, 100, 150].map((p) => print.layout!.pageRange(p));
    expect(spokenText(pageRefOf(apart.slice(0, 3), print)!)).toBe('pages 1, 50 and 100');
    expect(spokenText(pageRefOf(apart, print)!)).toBe('pages 1–150, in parts');
  });
});

describe('labelOf place (Q-066)', () => {
  it('places a whole juz as the juz and a whole hizb by its hizb, never by a quarter', () => {
    expect(labelOf(juzRange(30), thePrint())).toMatchObject({ title: 'Juz 30', place: 'Juz 30' });
    expect(labelOf([juzRange(3)], thePrint())).toMatchObject({ title: 'Juz 3', place: 'Juz 3' });
    expect(titleOfRanges([juzRange(30)])).toBe('Juz 30');
    expect(labelOf(hizbRange(6), thePrint())).toMatchObject({ title: 'Hizb 6', place: 'Juz 3, Hizb 6' });
    // Anything else is placed where it begins, by its quarter, as before.
    const part = { start: juzRange(3).start, end: juzRange(3).start + 9 };
    expect(labelOf(part, thePrint()).place).toBe(placeOf(part.start));
    expect(placeOf(hizbRange(6).start)).toBe('Juz 3, Hizb 6, first quarter');
  });
});

describe('one formatter each (Q-044)', () => {
  it('names an ayah, joins facts, says a place with its page, and writes Noor', () => {
    expect(ayahName(surahRange(2).start + 4)).toBe('Al-Baqarah 5');
    expect(factLine('Juz 2', null, '', undefined, false, 'page 22')).toBe('Juz 2 · page 22');
    expect(pageLine({ place: 'Juz 1, Hizb 1, first quarter', pageRef: null })).toBe('Juz 1, Hizb 1, first quarter');
    expect(pageLine({ place: 'Juz 1, Hizb 1, first quarter', pageRef: 'page 2' })).toBe('Juz 1, Hizb 1, first quarter · page 2');
    expect(noorText(12)).toBe('12 Noor');
    expect(noorText(12, true)).toBe('+12 Noor');
  });
});

describe('everyStretch (D-I: the sheet names every stretch)', () => {
  const s = (n: number, a: number, b: number) => ({ start: surahRange(n).start + a - 1, end: surahRange(n).start + b - 1 });

  it('names every stretch after the first, never "and N more"', () => {
    const ranges = [s(18, 1, 10), s(19, 1, 7), s(19, 20, 30), s(20, 5, 9), s(36, 1, 3)];
    expect(titleOfRanges(ranges)).toContain('more');
    const parts = everyStretch(ranges);
    expect(parts.name).toBe(titleOfRanges([s(18, 1, 10)]));
    expect(parts.under).not.toContain('more');
    expect(parts.under).toBe(`and ${titleOfRanges([s(19, 1, 7)])}, 20–30, ${titleOfRanges([s(20, 5, 9)])} and ${titleOfRanges([s(36, 1, 3)])}`);
    expect(parts.whole).toBe(false);
  });

  it('keeps the reading order of a review that wraps round', () => {
    const parts = everyStretch([s(67, 1, 10), s(114, 1, 6), s(1, 1, 7)]);
    expect(parts.name).toBe(titleOfRanges([s(67, 1, 10)]));
    expect(parts.under).toBe(`and ${titleOfRanges([s(114, 1, 6)])}, then ${titleOfRanges([s(1, 1, 7)])}`);
  });

  it('is placeParts for one stretch', () => {
    expect(everyStretch([s(52, 1, 8)])).toEqual(placeParts([s(52, 1, 8)]));
  });
});
