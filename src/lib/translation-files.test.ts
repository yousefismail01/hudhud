import { BUNDLED_TRANSLATION, loadTranslation } from './translation-files';

jest.mock('expo-file-system', () => ({ Directory: jest.fn(), File: jest.fn(), Paths: {} }));

describe('the bundled translation', () => {
  it('loads Saheeh International with no file and no network, cleaned', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch');
    const texts = await loadTranslation(BUNDLED_TRANSLATION);
    expect(texts).toHaveLength(6236);
    expect(texts[0]).toBe('In the name of Allāh, the Entirely Merciful, the Especially Merciful.');
    expect(texts.some((t) => /<|foot_note/.test(t))).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
