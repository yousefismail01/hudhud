import { type Away, awayLine } from './away';

const away = (over: Partial<Away>): Away => ({ days: 8, missedDays: 6, reviewFirst: false, newHeld: false, ...over });

describe('awayLine', () => {
  it('says new work is held and when it returns', () => {
    expect(awayLine(away({ reviewFirst: true, newHeld: true }))).toBe('Welcome back. Review first, then new lines. New streak today.');
  });
  it('says late review comes first', () => {
    expect(awayLine(away({ reviewFirst: true }))).toBe('Welcome back. Late review first today. New streak today.');
  });
  it('says a usual day plainly', () => {
    expect(awayLine(away({}))).toBe('Welcome back. A usual day today. New streak today.');
  });
  it('leaves the streak out when only lighter days went by', () => {
    expect(awayLine(away({ missedDays: 0, pausedDays: 5 }))).toBe('Welcome back. A usual day today.');
  });
  it('never says "missed"', () => {
    for (const reviewFirst of [false, true]) for (const newHeld of [false, true]) expect(awayLine(away({ reviewFirst, newHeld }))).not.toMatch(/miss/i);
  });
});
