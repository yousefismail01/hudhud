import { DEFAULT_FEEDBACK, readFeedback } from './feedback';

describe('readFeedback', () => {
  it('is all on when nothing is saved', () => {
    expect(readFeedback(null)).toEqual(DEFAULT_FEEDBACK);
    expect(readFeedback('')).toEqual(DEFAULT_FEEDBACK);
  });

  it('reads what was turned off', () => {
    expect(readFeedback(JSON.stringify({ sounds: false, haptics: true }))).toEqual({ sounds: false, haptics: true, timer: true });
    expect(readFeedback(JSON.stringify({ sounds: true, haptics: false }))).toEqual({ sounds: true, haptics: false, timer: true });
    expect(readFeedback(JSON.stringify({ sounds: true, haptics: true, timer: false }))).toEqual({ sounds: true, haptics: true, timer: false });
  });

  it('treats damaged or partial values as on', () => {
    expect(readFeedback('{not json')).toEqual(DEFAULT_FEEDBACK);
    expect(readFeedback('null')).toEqual(DEFAULT_FEEDBACK);
    expect(readFeedback('7')).toEqual(DEFAULT_FEEDBACK);
    expect(readFeedback(JSON.stringify({ sounds: 'no' }))).toEqual(DEFAULT_FEEDBACK);
    expect(readFeedback(JSON.stringify({ haptics: false }))).toEqual({ sounds: true, haptics: false, timer: true });
  });
});
