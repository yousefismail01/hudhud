import { choosePlace, DEFAULT_PREFS, HOLD_HINT, holdHintDue, holdHintSeen, readerOpened, readPrefs, SIZE_MAX, SIZE_MIN, sizeAfter, takePlace, zoomDuring } from './mushaf-place';

jest.mock('expo-sqlite/kv-store', () => ({ __esModule: true, default: { getItemSync: () => null, setItemSync: () => undefined } }));

describe('reader preferences', () => {
  it('reads damage or nothing as the defaults', () => {
    expect(readPrefs(null)).toEqual(DEFAULT_PREFS);
    expect(readPrefs('nope')).toEqual(DEFAULT_PREFS);
    expect(readPrefs('{"mode":"sideways","translation":"x","reciter":"../etc","shade":"rainbow","rate":3}')).toEqual(DEFAULT_PREFS);
    expect(readPrefs('{"rate":1.25}').rate).toBe(1.25);
  });

  it('keeps what is valid', () => {
    expect(readPrefs('{"mode":"translation","translation":20,"reciter":"muaiqly","shade":"off"}')).toEqual({ mode: 'translation', translation: 20, reciter: 'muaiqly', shade: 'off', script: 'tajweed', pinned: [], rate: 1, size: 1 });
    // A reciter the app no longer has (any pre-QUL id) reads as the default.
    expect(readPrefs('{"reciter":"Husary_128kbps"}').reciter).toBe('afasy');
    // A translation the app no longer has (Abdel Haleem was downloaded from Quran.com) reads as Saheeh.
    expect(readPrefs('{"translation":85}').translation).toBe(20);
    // Pinned reciters: kept in order, each once, anything malformed dropped.
    expect(readPrefs('{"pinned":["dosari",3,"../x","afasy","dosari"]}').pinned).toEqual(['dosari', 'afasy']);
    // Ones the app no longer has dropped.
    expect(readPrefs('{"pinned":["Husary_128kbps","Alafasy_128kbps","afasy"]}').pinned).toEqual(['afasy']);
    expect(readPrefs('{"shade":"hifz"}').shade).toBe('themes');
  });
});

describe('a place chosen for the open reader', () => {
  it('is kept only while a reader is open, and taken once', () => {
    expect(choosePlace({ page: 5 })).toBe(false);
    expect(takePlace()).toBeNull();
    const close = readerOpened();
    expect(choosePlace({ page: 5, ayah: 30 })).toBe(true);
    expect(takePlace()).toEqual({ page: 5, ayah: 30 });
    expect(takePlace()).toBeNull();
    // A reader that closes with a place untaken leaves nothing for the next one.
    expect(choosePlace({ page: 9 })).toBe(true);
    close();
    close();
    expect(takePlace()).toBeNull();
    expect(choosePlace({ page: 9 })).toBe(false);
  });
});

describe('the translation view\'s text size', () => {
  it('follows a pinch, in range and to a tenth', () => {
    expect(sizeAfter(1, 1.26)).toBe(1.25);
    expect(sizeAfter(1, 1.28)).toBe(1.3);
    // What is drawn meanwhile follows the fingers and stops where the text would.
    expect(zoomDuring(1, 1.26)).toBeCloseTo(1.26);
    expect(zoomDuring(1.5, 2)).toBeCloseTo(SIZE_MAX / 1.5);
    expect(zoomDuring(1, 0.1)).toBeCloseTo(SIZE_MIN);
    expect(sizeAfter(1, 5)).toBe(SIZE_MAX);
    expect(sizeAfter(1, 0.1)).toBe(SIZE_MIN);
    expect(readPrefs('{"size":1.4}').size).toBe(1.4);
    expect(readPrefs('{"size":9}').size).toBe(1);
    expect(readPrefs('{"size":"big"}').size).toBe(1);
  });
});

describe('the reader’s hint about holding', () => {
  it('is owed once, and never after it is seen', () => {
    expect(holdHintDue()).toBe(true);
    expect(holdHintDue()).toBe(true);
    holdHintSeen();
    expect(holdHintDue()).toBe(false);
    holdHintSeen();
    expect(holdHintDue()).toBe(false);
  });

  it('is one short line in the app’s voice', () => {
    expect(HOLD_HINT.split(' ').length).toBeLessThanOrEqual(12);
    expect(HOLD_HINT).not.toMatch(/[!—]/);
  });
});
