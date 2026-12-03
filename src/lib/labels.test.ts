import { thePrint } from '@/data/mushafs';
import { juzRange, surahRange } from '@/data/quran';
import { counted, joinSpoken, pageRefOf, placeParts, spokenText, unbroken } from '@/lib/labels';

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
