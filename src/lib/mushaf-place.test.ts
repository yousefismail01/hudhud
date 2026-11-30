import { DEFAULT_PREFS, readPrefs } from './mushaf-place';

jest.mock('expo-sqlite/kv-store', () => ({ __esModule: true, default: { getItemSync: () => null, setItemSync: () => undefined } }));

describe('reader preferences', () => {
  it('reads damage or nothing as the defaults', () => {
    expect(readPrefs(null)).toEqual(DEFAULT_PREFS);
    expect(readPrefs('nope')).toEqual(DEFAULT_PREFS);
    expect(readPrefs('{"mode":"sideways","translation":"x","reciter":"../etc","shade":"rainbow"}')).toEqual(DEFAULT_PREFS);
  });

  it('keeps what is valid', () => {
    expect(readPrefs('{"mode":"translation","translation":20,"reciter":"Husary_128kbps","shade":"off"}')).toEqual({ mode: 'translation', translation: 20, reciter: 'Husary_128kbps', shade: 'off', script: 'tajweed', pinned: [] });
    // A translation the app no longer has (Abdel Haleem was downloaded from Quran.com) reads as Saheeh.
    expect(readPrefs('{"translation":85}').translation).toBe(20);
    // Pinned reciters: kept in order, each once, anything malformed dropped.
    expect(readPrefs('{"pinned":["Husary_128kbps",3,"../x","Alafasy_128kbps","Husary_128kbps"]}').pinned).toEqual(['Husary_128kbps', 'Alafasy_128kbps']);
    expect(readPrefs('{"shade":"hifz"}').shade).toBe('themes');
  });
});
