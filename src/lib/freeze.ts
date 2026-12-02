/**
 * Streak freezes: a small reserve that keeps a streak alive over a missed day.
 *
 * Freezes are settled one calendar day at a time, oldest first, and the saved
 * state remembers the last day it settled (`through`). Each day's outcome depends
 * only on the state before it and on the days up to it, so settling one midnight
 * at a time and settling a week in one pass give the same result, and settling
 * again for the same day changes nothing. A day is settled once it is over, or as
 * soon as it has a recitation (a recited day can never become unrecited). Today,
 * until it has a recitation, is never settled: it is not yet lost.
 *
 * Which days are rest days is the schedule as it was on each date (`active`, a lib/schedule `DaysSet`: the store
 * passes `daysAsSet`), never today's `settings.days` for a past day: a change of set days takes effect tomorrow and
 * so never moves a settled day, which keeps settling idempotent and path-independent across such a change. Days
 * from before the schedule was kept are judged by its earliest entry (see `daysAsSet`).
 */
import { parseJson } from '@/lib/json';
import { type DaysSet, restOn } from '@/lib/schedule';
import { shiftDay } from '@/lib/strength';

/** The `settings` key holding the saved `FreezeState` as JSON. */
export const FREEZES_KEY = 'freezes';
/** The `settings` key holding the newest frozen day the reciter has been told about. */
export const FREEZE_SEEN_KEY = 'freeze_seen';

/** Product decision: a freeze is earned each time the streak of recited days reaches a multiple of this. */
export const FREEZE_EVERY = 7;
/** Product decision: the most freezes held at once. A multiple reached at the cap earns nothing and is not banked. */
export const MAX_FREEZES = 2;

/** What settling has decided as of one day. */
export type Settled = {
  /** Freezes held now, 0 to MAX_FREEZES. */
  held: number;
  /** Missed active days a freeze covers, ascending. The streak passes over them uncounted. */
  frozen: string[];
  /** Recited days whose streak count reached a multiple of FREEZE_EVERY, already credited (or capped). */
  milestones: string[];
  /** The last day settled, or null before the first settlement. */
  through: string | null;
};

export type FreezeState = Settled & {
  /**
   * The state as it was settled through a day at least two days before the
   * last settlement: the point a late recitation (credited to yesterday) is
   * replayed from, so it ends exactly where reciting on time would have.
   */
  base: Settled | null;
};

export const NO_FREEZES: FreezeState = { held: 0, frozen: [], milestones: [], through: null, base: null };

export type FreezeChange = {
  state: FreezeState;
  /** Recited days that earned a freeze in this call. */
  earned: string[];
  /** Days a freeze was newly spent on (and still covers) after this call. */
  spent: string[];
  /** Days covered before this call whose freeze was given back because the streak ended anyway. */
  returned: string[];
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

function readSettled(value: unknown): Settled | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Partial<Settled>;
  // A count outside 0..MAX_FREEZES is not ours: read it as none rather than granting any.
  const held = typeof v.held === 'number' && Number.isInteger(v.held) && v.held >= 0 && v.held <= MAX_FREEZES ? v.held : 0;
  return { held, frozen: days(v.frozen), milestones: days(v.milestones), through: isDay(v.through) ? v.through : null };
}

/** Reads the saved state; anything missing or unreadable means no freezes and nothing frozen. */
export function readFreezes(text: string | null): FreezeState {
  const value = parseJson<unknown>(text, null);
  const settled = readSettled(value);
  if (!settled) return NO_FREEZES;
  const base = readSettled((value as { base?: unknown }).base);
  // A replay point is only usable if it is a settled day before the state's own.
  const usable = base && base.through !== null && settled.through !== null && base.through < settled.through;
  return { ...settled, base: usable ? base : null };
}

/**
 * Days passed over without being counted or missed: rest days, and lighter days
 * (lib/pause) with nothing recited. A pause begins the day it is set and its past
 * days never change, so for every settled day this answer is fixed: settling stays
 * idempotent and the same whether done nightly or in one pass.
 */
const NO_DAYS: ReadonlySet<string> = new Set();
let passed: ReadonlySet<string> = NO_DAYS;
const isRest = (key: string, active?: DaysSet) => restOn(active, key) || passed.has(key);

/**
 * The streak count at the end of `key`: recited days in the run ending there.
 * Rest days and frozen days are passed over uncounted; any other unrecited day ends the run.
 */
export function streakAt(
  key: string,
  recited: ReadonlySet<string>,
  active: DaysSet | undefined,
  frozen: ReadonlySet<string>,
  paused: ReadonlySet<string> = passed,
): number {
  const before = passed;
  passed = paused;
  try {
    return countBack(key, recited, active, frozen);
  } finally {
    passed = before;
  }
}

function countBack(key: string, recited: ReadonlySet<string>, active: DaysSet | undefined, frozen: ReadonlySet<string>): number {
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

const strip = (state: Settled): Settled => ({
  held: state.held,
  frozen: state.frozen,
  milestones: state.milestones,
  through: state.through,
});

/**
 * Settles every day after `state.through` up to `today`, oldest first:
 * - a recited day whose streak count reaches a multiple of FREEZE_EVERY earns a
 *   freeze (below the cap);
 * - a missed active day with a streak going is covered by a freeze if one is held;
 * - otherwise the streak ends there, and the freezes spent on the covered days
 *   just before it (rest days aside) are given back: a freeze is only used up
 *   if the streak survives the gap. Nothing is spent once the streak has ended.
 * Rest days pass. Today is settled only once it has a recitation.
 *
 * On the very first settlement (`through` null) nothing in the past is
 * reconsidered: settling starts from today, so no freeze is granted or spent
 * for history from before freezes existed.
 */
export function settleFreezes(
  state: FreezeState,
  recited: ReadonlySet<string>,
  active: DaysSet | undefined,
  today: string,
  /** Lighter days (lib/pause): passed over like rest days when nothing was recited. */
  paused: ReadonlySet<string> = NO_DAYS,
): FreezeChange {
  const before = passed;
  passed = paused;
  try {
    return settle(state, recited, active, today);
  } finally {
    passed = before;
  }
}

function settle(state: FreezeState, recited: ReadonlySet<string>, active: DaysSet | undefined, today: string, whole = false): FreezeChange {
  const unchanged: FreezeChange = { state, earned: [], spent: [], returned: [], changed: false };
  if (state.through !== null && state.through >= today) return unchanged;
  // `whole`: a replay of the whole history (`resettleFreezes`), however long ago it began.
  const floor = whole ? '' : shiftDay(today, -MAX_ABSENCE);
  const start = state.through === null ? shiftDay(today, -1) : state.through < floor ? floor : state.through;
  // The newest settled point a late recitation could still replay from: two days back.
  const cutoff = shiftDay(today, -2);
  let base: Settled | null = state.through !== null && state.through <= cutoff ? strip(state) : state.base;
  let held = state.held;
  const frozen = new Set(state.frozen);
  const milestones = new Set(state.milestones);
  const earned: string[] = [];
  let through = start;
  let key = shiftDay(start, 1);
  const steps = whole ? MAX_WALK * 10 : MAX_ABSENCE;
  for (let step = 0; key <= today && step <= steps; step++) {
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
      const before = shiftDay(key, -1);
      if (streakAt(before, recited, active, frozen) > 0) {
        if (held > 0) {
          held--;
          frozen.add(key);
        } else {
          // The streak ends here, so the freezes holding it over the gap were spent for nothing.
          let back = before;
          for (let walk = 0; walk < MAX_WALK && !recited.has(back); walk++) {
            if (frozen.has(back)) {
              frozen.delete(back);
              held++;
            } else if (!isRest(back, active)) break;
            const previous = shiftDay(back, -1);
            if (previous >= back) break;
            back = previous;
          }
          held = Math.min(MAX_FREEZES, held);
        }
      }
    }
    through = key;
    if (key <= cutoff) base = { held, frozen: [...frozen].sort(), milestones: [...milestones].sort(), through };
    const next = shiftDay(key, 1);
    if (next <= key) break;
    key = next;
  }
  const next: FreezeState = {
    held,
    frozen: [...frozen].sort(),
    milestones: [...milestones].sort(),
    through,
    base,
  };
  if (JSON.stringify(next) === JSON.stringify(state)) return unchanged;
  const was = new Set(state.frozen);
  return {
    state: next,
    earned,
    spent: next.frozen.filter((day) => !was.has(day)),
    returned: state.frozen.filter((day) => !frozen.has(day)),
    changed: true,
  };
}

/**
 * Settles after a recitation credited to `day` (today, or yesterday for one
 * begun before midnight: see `resolveRecitationDay`). When `day` was already
 * settled as missed, the days from the saved replay point are settled again with
 * `day` recited, so the result is exactly what reciting on time would have given:
 * a freeze spent on it is back, and what it earns is earned once.
 */
export function settleRecitation(
  state: FreezeState,
  recited: ReadonlySet<string>,
  active: DaysSet | undefined,
  today: string,
  day: string,
  paused: ReadonlySet<string> = NO_DAYS,
): FreezeChange {
  const base = state.base;
  if (state.through === null || day > state.through || !base || base.through === null || base.through >= day) {
    // Not settled yet, or too far back to replay (older history only counts in the streak).
    return settleFreezes(state, recited, active, today, paused);
  }
  const replay = settleFreezes({ ...base, base: null }, recited, active, today, paused);
  const wasFrozen = new Set(state.frozen);
  const nowFrozen = new Set(replay.state.frozen);
  const wasMilestone = new Set(state.milestones);
  return {
    state: replay.state,
    earned: replay.state.milestones.filter((key) => !wasMilestone.has(key) && replay.earned.includes(key)),
    spent: replay.state.frozen.filter((key) => !wasFrozen.has(key)),
    returned: state.frozen.filter((key) => !nowFrozen.has(key)),
    changed: JSON.stringify(replay.state) !== JSON.stringify(state),
  };
}

/** Recited days still needed before the streak reaches the next multiple of FREEZE_EVERY. */
export function daysToNextFreeze(streak: number): number {
  return FREEZE_EVERY - (Math.max(0, Math.floor(streak)) % FREEZE_EVERY);
}

/**
 * The newest day a freeze covers that the reciter has not been told about, and
 * how many such days there are. A freeze given back no longer covers its day, so
 * it is never named here.
 */
export function unseenFreeze(state: FreezeState, seen: string | null): { day: string; count: number } | null {
  const unseen = state.frozen.filter((key) => seen === null || key > seen);
  return unseen.length ? { day: unseen[unseen.length - 1], count: unseen.length } : null;
}

/**
 * Settles again from the first recited day, for a history that changed in the past (a deleted
 * entry, lib/rewind): the state is exactly what settling night by night from the first recitation
 * gives for this history, since each day depends only on the days before it. Freezes are earned and
 * spent as they would have been without the day that changed; what is held now follows. The days on
 * (`active`) are each date's own (lib/schedule `daysAsSet`); lighter days are the agenda's.
 */
export function resettleFreezes(
  state: FreezeState,
  recited: ReadonlySet<string>,
  active: DaysSet | undefined,
  today: string,
  paused: ReadonlySet<string> = NO_DAYS,
): FreezeChange {
  const first = [...recited].filter((day) => DAY.test(day)).sort()[0] ?? today;
  const from: FreezeState = { held: 0, frozen: [], milestones: [], through: shiftDay(first < today ? first : today, -1), base: null };
  const before = passed;
  passed = paused;
  let replay: FreezeState;
  try {
    replay = settle(from, recited, active, today, true).state;
  } finally {
    passed = before;
  }
  const was = new Set(state.frozen);
  const now = new Set(replay.frozen);
  const wasMilestone = new Set(state.milestones);
  return {
    state: replay,
    earned: replay.milestones.filter((day) => !wasMilestone.has(day)),
    spent: replay.frozen.filter((day) => !was.has(day)),
    returned: state.frozen.filter((day) => !now.has(day)),
    changed: JSON.stringify(replay) !== JSON.stringify(state),
  };
}
