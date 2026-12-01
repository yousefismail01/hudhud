/**
 * What follows a rated recitation, one screen at a time (UX_JOURNEY_AUDIT recommendation 1).
 *
 * The result sheet is the task's one confirmation: it says how it went and the noor earned. The full
 * completion screen is kept for the day's last task only ("Done for today!"), so a task in the middle
 * of the day is two taps from its rating to the next task (the rating's Save, the sheet's Continue).
 * Then only what really happened has a moment, in this order: a dated goal met, a new level, the
 * streak grown by the day's first recitation, and a freeze earned with it. Noor is said once: on the
 * sheet, or on the completion screen when that follows (`noorOnSheet`).
 */

export type Moment = 'complete' | 'goal' | 'level' | 'streak' | 'freeze';

export type MomentFacts = {
  /** The day's last task (not an extra): the completion screen follows the sheet. */
  dayFinish: boolean;
  goalsMet: number;
  levelUp: boolean;
  streakGrew: boolean;
  freezeEarned: boolean;
};

const ORDER: readonly Moment[] = ['complete', 'goal', 'level', 'streak', 'freeze'];

const shows = (moment: Moment, facts: MomentFacts): boolean => {
  switch (moment) {
    case 'complete':
      return facts.dayFinish;
    case 'goal':
      return facts.goalsMet > 0;
    case 'level':
      return facts.levelUp;
    case 'streak':
      return facts.streakGrew;
    case 'freeze':
      // A freeze is earned with the streak, so its moment only ever follows the streak's.
      return facts.streakGrew && facts.freezeEarned;
  }
};

/** The moment after `from` (`'rated'`: the result sheet), or null when the moments are over. */
export function nextMoment(from: 'rated' | Moment, facts: MomentFacts): Moment | null {
  const start = from === 'rated' ? 0 : ORDER.indexOf(from) + 1;
  for (let i = start; i < ORDER.length; i++) if (shows(ORDER[i], facts)) return ORDER[i];
  return null;
}

/** Every moment shown after the sheet, in order. */
export function momentsOf(facts: MomentFacts): Moment[] {
  const out: Moment[] = [];
  for (let at = nextMoment('rated', facts); at; at = nextMoment(at, facts)) out.push(at);
  return out;
}

/** The sheet says the noor unless the completion screen, which says it too, follows. */
export const noorOnSheet = (facts: MomentFacts): boolean => !facts.dayFinish;
