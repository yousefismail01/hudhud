import { cleanTranslation, parseTranslation, readSaved, TRANSLATIONS, translationOf } from './translations';

describe('translations', () => {
  it('cleans footnotes, tags and entities', () => {
    expect(cleanTranslation('In the name of Allāh,<sup foot_note=195932>1</sup> the Entirely Merciful.<sup foot_note=1>2</sup>')).toBe('In the name of Allāh, the Entirely Merciful.');
    expect(cleanTranslation('<i>They</i> said &quot;yes&quot; &amp;  went')).toBe('They said "yes" & went');
  });

  it('accepts only a whole Quran', () => {
    const whole = { translations: Array.from({ length: 6236 }, (_, i) => ({ text: `a${i}<sup>1</sup>` })) };
    expect(parseTranslation(whole)?.[5]).toBe('a5');
    expect(parseTranslation({ translations: whole.translations.slice(1) })).toBeNull();
    expect(parseTranslation({ translations: [...whole.translations.slice(1), { text: 4 }] })).toBeNull();
    expect(parseTranslation(null)).toBeNull();
    expect(readSaved(JSON.stringify(Array(6236).fill('x')))).toHaveLength(6236);
    expect(readSaved('[1]')).toBeNull();
    expect(readSaved('nope')).toBeNull();
  });

  it('has a known default and unique ids', () => {
    expect(new Set(TRANSLATIONS.map((t) => t.id)).size).toBe(TRANSLATIONS.length);
    expect(translationOf(999).id).toBe(20);
  });
});
