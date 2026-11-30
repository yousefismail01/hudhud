/**
 * "What matters more right now?": one dial, `settings.focus`, with three
 * positions. Each is a set of named levers read inside the plan's one
 * allocation (`allocate` in plan.ts, through `planLevers`), together with the
 * motives' levers (lib/motives), so the day, the projection, the deadlines and
 * `minutesNeeded()` all cost it the same way.
 *
 * - `balanced` (the default, and what a saved plan without a focus reads as) is
 *   exactly the plain plan: review aims within half the day while there is new
 *   work, on a 7 to 30 day cycle.
 * - `new` ("New first"): new work may take up to NEW_FOCUS_NEW_SHARE of the
 *   day; ordinary older material comes round on a longer cycle (at least
 *   NEW_CYCLE_MIN days), and no standard passage waits more than
 *   NEW_WAIT_MAX_DAYS. Firm and settled keep their own longer rests, and
 *   material needing repair keeps the plain plan's interval (the floor, below).
 *   Young material (plan.ts YOUNG_DAYS) comes back every NEW_YOUNG_EVERY days (six), not three.
 * - `keep` ("Keep it strong"): review may take up to KEEP_REVIEW_SHARE of the
 *   day, on the shorter cycle that share allows, and older review a day is a
 *   notch longer than the cycle asks (KEEP_OLD_BOOST), so the walk comes round sooner.
 *
 * The dial only means something while there is new work to weigh review
 * against, and once there is enough memorized for review to compete with it:
 * below SLOW_FROM_PAGES (plan.ts, half a juz) or with nothing left to learn
 * every position is the plain plan (`offered` false), and the dial is not shown.
 *
 * Moving the dial to a shorter cycle is phased in (`cycleFrom` in the settings,
 * see `rampFloor` in plan.ts), so no passage becomes late the day it moves.
 *
 * Pure: no storage, no React.
 */
import { leversOf } from '@/lib/motives';

export type Focus = 'new' | 'balanced' | 'keep';

/** In the order shown, from most new work to most review. */
export const FOCUSES: readonly Focus[] = ['new', 'balanced', 'keep'];

export const FOCUS_LABEL: Record<Focus, string> = { new: 'New first', balanced: 'Balanced', keep: 'Keep it strong' };
/** The few words under each choice. */
export const FOCUS_HINT: Record<Focus, string> = { new: 'More new lines', balanced: 'Review, then new', keep: 'More review' };

/** The cycle (days for older material to come round) the plain plan chooses between. */
export const BALANCED_CYCLE_MIN = 7;
export const BALANCED_CYCLE_MAX = 30;
/** The plain plan: review aims within half the day while there is new work. */
export const BALANCED_REVIEW_SHARE = 0.5;

/** "New first": review aims within this share of the day, so new work may take the rest (65%). */
export const NEW_FOCUS_REVIEW_SHARE = 0.35;
export const NEW_FOCUS_NEW_SHARE = 1 - NEW_FOCUS_REVIEW_SHARE;
/** "New first": older material comes round every this many days at the least. */
export const NEW_CYCLE_MIN = 14;
/**
 * "New first": no standard passage waits more than this many days, its deadline
 * included (`deadlineDays`: its interval plus DEADLINE_SLACK_DAYS, 7). So its
 * interval, and the longest cycle, is 38 days. A passage recited solid (0.9)
 * drifts below the repair line (0.65) after about 43 days, so a longer wait
 * would turn ordinary material into repair the day it came round, and the floor
 * would then pay for it out of new work: the opposite of the dial.
 */
export const NEW_WAIT_MAX_DAYS = 45;
export const NEW_CYCLE_MAX = NEW_WAIT_MAX_DAYS - 7;

/** The plain plan: young material (plan.ts YOUNG_DAYS, 14 to 30 days old) comes back every this many days. */
export const BALANCED_YOUNG_EVERY = 3;
/**
 * "New first": young material every this many days, twice the plain plan's as its shortest cycle is
 * twice the plain plan's (NEW_CYCLE_MIN). Its cycle is usually at its longest already, so the young
 * step-down's cost would otherwise come out of new work alone where the plain plan pays it with a
 * longer cycle; at the plain three days (or four) New first gave no more new lines than Balanced
 * (focus.test.ts, the large reciter over 60 days), against the dial's whole point.
 */
export const NEW_YOUNG_EVERY = (BALANCED_YOUNG_EVERY * NEW_CYCLE_MIN) / BALANCED_CYCLE_MIN;

/** "Keep it strong": review may take up to this share of the day while there is new work. */
export const KEEP_REVIEW_SHARE = 0.65;
/**
 * "Keep it strong": older review a day is this many times what the cycle asks
 * (within KEEP_REVIEW_SHARE of the day), so the walk comes round sooner than
 * its intervals need. This was "Stop forgetting old parts", folded into the dial.
 */
export const KEEP_OLD_BOOST = 1.25;

export type FocusLevers = {
  focus: Focus;
  /** Share of the day the cycle is chosen to fit review into, while there is new work. */
  cycleShare: number;
  cycleMin: number;
  cycleMax: number;
  /**
   * The longest interval of a standard passage, in days: NEW_CYCLE_MAX for every
   * focus. The plain plan's cycle never comes near it (30 days at most, 34 with the
   * spread); it holds "New first", and a long cycle being phased down after the dial moved.
   */
  standardMax: number;
  /** The longest interval of a firm passage: its 40-day cap, or New first's 38 so it keeps some slack before its deadline. */
  firmMax: number;
  /** Older review a day as a multiple of what the cycle asks, while learning; 1 is as asked. */
  oldBoost: number;
  /** Days between reviews of young material (plan.ts YOUNG_DAYS), in the recent task. */
  youngEvery: number;
};

const BALANCED: FocusLevers = {
  focus: 'balanced',
  cycleShare: BALANCED_REVIEW_SHARE,
  cycleMin: BALANCED_CYCLE_MIN,
  cycleMax: BALANCED_CYCLE_MAX,
  standardMax: NEW_CYCLE_MAX,
  firmMax: 40,
  oldBoost: 1,
  youngEvery: BALANCED_YOUNG_EVERY,
};
const NEW: FocusLevers = {
  focus: 'new',
  cycleShare: NEW_FOCUS_REVIEW_SHARE,
  cycleMin: NEW_CYCLE_MIN,
  cycleMax: NEW_CYCLE_MAX,
  standardMax: NEW_CYCLE_MAX,
  firmMax: NEW_CYCLE_MAX,
  oldBoost: 1,
  youngEvery: NEW_YOUNG_EVERY,
};
const KEEP: FocusLevers = {
  focus: 'keep',
  cycleShare: KEEP_REVIEW_SHARE,
  cycleMin: BALANCED_CYCLE_MIN,
  cycleMax: BALANCED_CYCLE_MAX,
  standardMax: NEW_CYCLE_MAX,
  firmMax: 40,
  oldBoost: KEEP_OLD_BOOST,
  youngEvery: BALANCED_YOUNG_EVERY,
};

/** The saved focus, read tolerantly: anything else is balanced. */
export function focusOf(settings: { focus?: unknown }): Focus {
  const f = settings.focus;
  return f === 'new' || f === 'keep' || f === 'balanced' ? f : 'balanced';
}

/** The dial's levers; the plain plan's when the dial is not `offered` (a small base, or nothing left to learn). */
export function focusLevers(focus: Focus, offered: boolean): FocusLevers {
  if (!offered) return BALANCED;
  return focus === 'new' ? NEW : focus === 'keep' ? KEEP : BALANCED;
}

/**
 * Everything the plan adjusts for what the reciter asked: the dial's levers and
 * the motives' (lib/motives), in one place. Cheap: the projection calls it
 * every simulated week.
 */
export type PlanLevers = FocusLevers & {
  /** Share of the day review may take on a day with a backlog due (the flex in `compose`), while learning. */
  flexShare: number;
  /** Share of its interval after which material needing repair is pulled forward; null is once due. */
  repairFrom: number | null;
  /** Share of new work's minutes the new portion is sized from; 1 is all of it. */
  newShare: number;
};

export function planLevers(settings: { focus?: unknown; motives?: readonly string[] | null }, offered: boolean): PlanLevers {
  const dial = focusLevers(focusOf(settings), offered);
  const motives = leversOf(settings.motives);
  return {
    ...dial,
    // The dial sets how far review may flex on a backlog day; "Fix my weak spots" may let it go further.
    flexShare: Math.max(dial.cycleShare, motives.reviewShare ?? 0),
    repairFrom: motives.repairFrom,
    newShare: motives.newShare,
  };
}

/** One step along the dial: towards review (`keep`) or towards new work (`new`). Null at the end. */
export function stepFocus(focus: Focus, towards: 'new' | 'keep'): Focus | null {
  const i = FOCUSES.indexOf(focus) + (towards === 'new' ? -1 : 1);
  return i >= 0 && i < FOCUSES.length ? FOCUSES[i] : null;
}

/**
 * Settings saved before the dial: "Stop forgetting old parts" (`forgetting`) was
 * the dial's `keep`, so it becomes `focus: 'keep'` (unless a focus is already
 * saved) and leaves the motives. Anything else is left as it was. Tolerant of
 * any value; returns the same object when nothing changes.
 */
export function migrateFocus<S extends { focus?: unknown; motives?: unknown }>(settings: S): S {
  const motives = Array.isArray(settings.motives) ? (settings.motives as unknown[]) : null;
  const focus = settings.focus;
  const valid = focus === 'new' || focus === 'keep' || focus === 'balanced';
  if (!motives?.includes('forgetting')) {
    if (focus === undefined || valid) return settings;
    const { focus: _drop, ...rest } = settings;
    return rest as S;
  }
  return { ...settings, motives: motives.filter((m) => m !== 'forgetting'), focus: valid ? focus : 'keep' };
}
