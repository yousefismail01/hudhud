import { finishLine, finishOnSheet, type MomentFacts, momentsOf, nextMoment } from './moments';

const plain: MomentFacts = { dayFinish: false, goalsMet: 0, levelUp: false, streakGrew: false, freezeEarned: false };

describe('moments after a recitation', () => {
  it('goes straight on from the sheet for a task in the middle of the day', () => {
    // Save, then the sheet's Continue: two taps from the rating to the next task.
    expect(nextMoment('rated', plain)).toBeNull();
    expect(momentsOf(plain)).toEqual([]);
    expect(finishOnSheet(plain)).toBe(false);
  });

  it('folds the day’s finish into the sheet: no completion screen, "complete" said once', () => {
    const last = { ...plain, dayFinish: true };
    expect(momentsOf(last)).toEqual([]);
    expect(finishOnSheet(last)).toBe(true);
    expect(finishLine('Holding well.')).toBe('Plan complete. Holding well.');
    expect(finishLine('Holding well.').match(/complete/gi)).toHaveLength(1);
  });

  it('shows only what happened, in order', () => {
    expect(momentsOf({ ...plain, goalsMet: 1, levelUp: true, streakGrew: true, freezeEarned: true })).toEqual(['goal', 'level', 'streak', 'freeze']);
    expect(momentsOf({ ...plain, streakGrew: true })).toEqual(['streak']);
    expect(momentsOf({ ...plain, dayFinish: true, levelUp: true })).toEqual(['level']);
  });

  it('never shows a freeze without the streak it came with', () => {
    expect(momentsOf({ ...plain, freezeEarned: true })).toEqual([]);
  });

  it('never adds a screen of its own for the day’s finish', () => {
    for (const dayFinish of [false, true]) {
      for (const goalsMet of [0, 1]) {
        for (const levelUp of [false, true]) {
          for (const streakGrew of [false, true]) {
            const facts = { ...plain, dayFinish, goalsMet, levelUp, streakGrew };
            expect(momentsOf(facts)).toEqual(momentsOf({ ...facts, dayFinish: false }));
          }
        }
      }
    }
  });
});
