/**
 * What follows a rated recitation, one screen at a time (UX_JOURNEY_AUDIT recommendation 1, Q-046).
 *
 * The result sheet is the task's one confirmation: it says how it went and the noor earned, and on the
 * day's last task it also says the plan is complete (`finishOnSheet`), once. There is no separate
 * completion screen: a first day used to be five screens (result, Done for today, streak, two asks) and
 * said "complete" four times. Then only what really happened has a moment, in this order: a dated goal
 * met, a new level, the streak grown by the day's first recitation, and a freeze earned with it.
 */

export type Moment = 'goal' | 'level' | 'streak' | 'freeze';

export type MomentFacts = {
  /** The day's last task (not an extra): the sheet says the plan is complete. */
  dayFinish: boolean;
  goalsMet: number;
  levelUp: boolean;
  streakGrew: boolean;
  freezeEarned: boolean;
};

const ORDER: readonly Moment[] = ['goal', 'level', 'streak', 'freeze'];

const shows = (moment: Moment, facts: MomentFacts): boolean => {
  switch (moment) {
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

/** The sheet says the plan is complete on the day's last task, and nothing after it says so again. */
export const finishOnSheet = (facts: MomentFacts): boolean => facts.dayFinish;

/** The line under the result on the day's last task: "Plan complete" once, then what the rating said. */
export const finishLine = (line: string): string => `Plan complete. ${line}`;
