import { cleanTranslation, notedText, TRANSLATIONS, translationOf } from './translations';

describe('translations', () => {
  it('cleans footnotes, tags and entities', () => {
    expect(cleanTranslation('In the name of Allāh,<sup foot_note=195932>1</sup> the Entirely Merciful.<sup foot_note=1>2</sup>')).toBe('In the name of Allāh, the Entirely Merciful.');
    expect(cleanTranslation('<i>They</i> said &quot;yes&quot; &amp;  went')).toBe('They said "yes" & went');
  });

  it('is Saheeh International alone, and any other id reads as it', () => {
    expect(TRANSLATIONS.map((t) => t.id)).toEqual([20]);
    expect(translationOf(85).id).toBe(20);
    expect(translationOf(999).id).toBe(20);
  });
});

describe('footnotes (notedText)', () => {
  test('the text is exactly the cleaned one, each marker placed after the word it was on', () => {
    const { text, footnotes } = notedText('In the name of Allāh,<sup foot_note=1>1</sup> the Entirely Merciful.<sup foot_note="2">2</sup>', { '1': 'A name.', '2': 'Mercy.' });
    expect(text).toBe('In the name of Allāh, the Entirely Merciful.');
    expect(footnotes).toEqual([
      { at: 'In the name of Allāh,'.length, n: '1', note: 'A name.' },
      { at: text.length, n: '2', note: 'Mercy.' },
    ]);
    // A marker whose note is unknown is dropped.
    expect(notedText('Word<sup foot_note=9>1</sup> more', {})).toEqual({ text: 'Word more', footnotes: [] });
  });

  test('the bundled Saheeh: every ayah cleans to the same text with or without its notes, and every note is placed', () => {
    const bundled = require('@/data/translation-20.json') as { texts: string[]; notes: Record<string, string> };
    let placed = 0;
    let marked = 0;
    bundled.texts.forEach((raw) => {
      const { text, footnotes } = notedText(raw, bundled.notes);
      expect(text).toBe(cleanTranslation(raw));
      for (const f of footnotes) expect(f.at).toBeLessThanOrEqual(text.length);
      placed += footnotes.length;
      marked += (raw.match(/<sup foot_note/g) ?? []).length;
    });
    expect(placed).toBe(marked);
    expect(placed).toBe(Object.keys(bundled.notes).length);
  });
});
