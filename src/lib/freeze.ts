/**
 * Streak freezes: a small reserve that keeps a streak alive over a missed day.
 *
 * Freezes are settled one calendar day at a time, oldest first, and the saved
 * state remembers the last day it settled (`through`). Settling again for the
 * same day changes nothing, so it can run on every launch, foreground and
 * midnight without counting anything twice. A day is settled once it is over,
 * or as soon as it has a recitation (a recited day can never become unrecited).
 * Today, until it has a recitation, is never settled: it is not yet lost.
 */
import { parseJson } from '@/lib/json';
import { shiftDay, weekdayOf } from '@/lib/strength';

/** The `settings` key holding the saved `FreezeState` as JSON. */
export const FREEZES_KEY = 'freezes';
/** The `settings` key holding the newest frozen day the reciter has been told about. */
export const FREEZE_SEEN_KEY = 'freeze_seen';

/** Product decision: a freeze is earned each time the streak of recited days reaches a multiple of this. */
export const FREEZE_EVERY = 7;
/** Product decision: the most freezes held at once. A multiple reached at the cap earns nothing and is not banked. */
export const MAX_FREEZES = 2;

export type FreezeState = {
  /** Freezes held now, 0 to MAX_FREEZES. */
  held: number;
  /** Missed active days a freeze was spent on, ascending. The streak passes over them uncounted. */
  frozen: string[];
  /** Recited days whose streak count reached a multiple of FREEZE_EVERY, already credited (or capped). */
  milestones: string[];
  /** The last day settled, or null before the first settlement. */
  through: string | null;
};

export const NO_FREEZES: FreezeState = { held: 0, frozen: [], milestones: [], through: null };

export type FreezeChange = {
  state: FreezeState;
  /** Recited days that earned a freeze in this call. */
  earned: string[];
  /** Days a freeze was spent on in this call. */
  spent: string[];
  /** False when `state` is the input unchanged, so there is nothing to save. */
  changed: boolean;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The longest walk back when counting a streak, as in `streakFor`. */
const MAX_WALK = 4000;
/**
 * After a longer absence than this, settling starts here: two freezes cannot
 * cover a year of missed days, so whatever came before is already settled as a break.
 */
const MAX_ABSENCE = 366;

const isDay = (value: unknown): value is string => typeof value === 'string' && DAY.test(value);
const days = (value: unknown): string[] => (Array.isArray(value) ? [...new Set(value.filter(isDay))].sort() : []);

/** Reads the saved state; anything missing or unreadable means no freezes and nothing frozen. */
export function readFreezes(text: string | null): FreezeState {
  const value = parseJson<Partial<FreezeState> | null>(text, null);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return NO_FREEZES;
  // A count outside 0..MAX_FREEZES is not ours: read it as none rather than granting any.
  const held =
    typeof value.held === 'number' && Number.isInteger(value.held) && value.held >= 0 && value.held <= MAX_FREEZES
      ? value.held
      : 0;
  return {
    held,
    frozen: days(value.frozen),
    milestones: days(value.milestones),
    through: isDay(value.through) ? value.through : null,
  };
}

const isRest = (key: string, active?: boolean[]) => active?.[weekdayOf(key)] === false;

/**
 * The streak count at the end of `key`: recited days in the run ending there.
 * Rest days and frozen days are passed over uncounted; any other unrecited day ends the run.
 */
export function streakAt(
  key: string,
  recited: ReadonlySet<string>,
  active: boolean[] | undefined,
  frozen: ReadonlySet<string>,
): number {
  let count = 0;
  for (let step = 0; step < MAX_WALK; step++) {
    if (recited.has(key)) count++;
    else if (!isRest(key, active) && !frozen.has(key)) break;
    const before = shiftDay(key, -1);
    if (before >= key) break;
    key = before;
  }
  return count;
}

/**
 * Settles every day after `state.through` up to `today`: a recited day whose
 * streak count reaches a multiple of FREEZE_EVERY earns a freeze (below the cap);
 * a missed active day with a streak going spends one if any is held, and
 * otherwise ends the streak, after which nothing more is spent. Rest days pass.
 * Today is settled only once it has a recitation.
 *
 * On the very first settlement (`through` null) nothing in the past is
 * reconsidered: settling starts from today, so no freeze is granted or spent
 * for history from before freezes existed.
 */
export function settleFreezes(
  state: FreezeState,
  recited: ReadonlySet<string>,
  active: boolean[] | undefined,
  today: string,
): FreezeChange {
  if (state.through !== null && state.through >= today) return { state, earned: [], spent: [], changed: false };
  const floor = shiftDay(today, -MAX_ABSENCE);
  const start = state.through === null ? shiftDay(today, -1) : state.through < floor ? floor : state.through;
  let held = state.held;
  const frozen = new Set(state.frozen);
  const milestones = new Set(state.milestones);
  const earned: string[] = [];
  const spent: string[] = [];
  let through = start;
  let key = shiftDay(start, 1);
  for (let step = 0; key <= today && step <= MAX_ABSENCE; step++) {
    if (recited.has(key)) {
      const count = streakAt(key, recited, active, frozen);
      if (count > 0 && count % FREEZE_EVERY === 0 && !milestones.has(key)) {
        milestones.add(key);
        if (held < MAX_FREEZES) {
          held++;
          earned.push(key);
        }
      }
    } else if (key === today) {
      break; // Not yet lost.
    } else if (!isRest(key, active)) {
      const going = streakAt(shiftDay(key, -1), recited, active, frozen) > 0;
      if (going && held > 0) {
        held--;
        frozen.add(key);
        spent.push(key);
      }
    }
    through = key;
    const next = shiftDay(key, 1);
    if (next <= key) break;
    key = next;
  }
  const next: FreezeState = {
    held,
    frozen: [...frozen].sort(),
    milestones: [...milestones].sort(),
    through,
  };
  const changed =
    next.held !== state.held ||
    next.through !== state.through ||
    next.frozen.length !== state.frozen.length ||
    next.milestones.length !== state.milestones.length;
  return changed ? { state: next, earned, spent, changed } : { state, earned, spent, changed: false };
}

/**
 * Settles after a recitation credited to `day`. Usually `day` is today and this
 * is `settleFreezes`. When it is a day already settled (a recitation begun
 * before midnight and finished after), that day is reopened: a freeze spent on
 * it is given back, and it is settled again as the recited day it now is.
 */
export function settleRecitation(
  state: FreezeState,
  recited: ReadonlySet<string>,
  active: boolean[] | undefined,
  today: string,
  day: string,
): FreezeChange {
  if (state.through === null || day > state.through) return settleFreezes(state, recited, active, today);
  const refunded = state.frozen.filter((key) => key >= day).length;
  const reopened: FreezeState = {
    held: Math.min(MAX_FREEZES, state.held + refunded),
    frozen: state.frozen.filter((key) => key < day),
    milestones: state.milestones,
    through: shiftDay(day, -1),
  };
  const result = settleFreezes(reopened, recited, active, today);
  return { ...result, changed: true };
}

/** Recited days still needed before the streak reaches the next multiple of FREEZE_EVERY. */
export function daysToNextFreeze(streak: number): number {
  return FREEZE_EVERY - (Math.max(0, Math.floor(streak)) % FREEZE_EVERY);
}

/** The newest day a freeze was spent on that the reciter has not been told about, and how many such days there are. */
export function unseenFreeze(state: FreezeState, seen: string | null): { day: string; count: number } | null {
  const unseen = state.frozen.filter((key) => seen === null || key > seen);
  return unseen.length ? { day: unseen[unseen.length - 1], count: unseen.length } : null;
}
