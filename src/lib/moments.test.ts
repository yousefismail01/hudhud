import { type MomentFacts, momentsOf, nextMoment, noorOnSheet } from './moments';

const plain: MomentFacts = { dayFinish: false, goalsMet: 0, levelUp: false, streakGrew: false, freezeEarned: false };

describe('moments after a recitation', () => {
  it('goes straight on from the sheet for a task in the middle of the day', () => {
    // Save, then the sheet's Continue: two taps from the rating to the next task.
    expect(nextMoment('rated', plain)).toBeNull();
    expect(momentsOf(plain)).toEqual([]);
    expect(noorOnSheet(plain)).toBe(true);
  });

  it('keeps the completion screen for the day’s last task, and says noor once', () => {
    const last = { ...plain, dayFinish: true };
    expect(momentsOf(last)).toEqual(['complete']);
    expect(noorOnSheet(last)).toBe(false);
  });

  it('shows only what happened, in order', () => {
    expect(momentsOf({ ...plain, goalsMet: 1, levelUp: true, streakGrew: true, freezeEarned: true })).toEqual(['goal', 'level', 'streak', 'freeze']);
    expect(momentsOf({ ...plain, streakGrew: true })).toEqual(['streak']);
    expect(momentsOf({ ...plain, dayFinish: true, levelUp: true })).toEqual(['complete', 'level']);
  });

  it('never shows a freeze without the streak it came with', () => {
    expect(momentsOf({ ...plain, freezeEarned: true })).toEqual([]);
  });

  it('never stacks a completion screen on the sheet before the day’s last task', () => {
    for (const goalsMet of [0, 1]) {
      for (const levelUp of [false, true]) {
        for (const streakGrew of [false, true]) {
          expect(momentsOf({ ...plain, goalsMet, levelUp, streakGrew })).not.toContain('complete');
        }
      }
    }
  });
});
