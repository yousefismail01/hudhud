/**
 * Builds the day's plan from what the reciter knows and the time they have.
 *
 * The unit of work is the **passage**: a ruku' section, the natural stopping
 * point every tradition marks (556 of them, each inside one surah). Every
 * memorized passage has a strength, a review tier and a due day; review is
 * named by surah and ayah, never by page.
 *
 * Everything is costed in minutes. Review is paid for first: the recent block
 * every day (what was learned in the last two weeks, and on its days what was
 * learned in the two weeks before that, "young": see YOUNG_DAYS), plus a slice
 * of older material. Older material is reviewed on a
 * cycle of 7 to 30 days, and each passage comes round at its own interval: the
 * cycle shortened for passages needing repair, lengthened for passages recited
 * solidly after days away (see TIER_FACTOR). Whatever time is left goes to new
 * memorization. New work slows or pauses while too much of what is already
 * memorized needs repair.
 *
 * Older review is a **walk** through the mushaf: each day continues where the
 * last review stopped and takes what follows, surah after surah, stepping over
 * what is resting, until the day's minutes are used (see `walk`). Material the
 * walk would reach too late is pulled forward as its own piece.
 *
 * Length is measured in lines of the Madinah print (`AYAH_LINES`), the unit the
 * speeds below were set in: a hidden measure only, so the same ayahs cost what
 * they did when the engine worked in pages.
 *
 * The speeds and thresholds here are starting assumptions. They should be
 * reviewed by a hifz teacher, and the speeds adjust to the reciter's own pace.
 */
import { DEFAULT_MUSHAF } from '@/data/mushafs';
import {
  AYAH_LINES,
  type AyahRange,
  ayahRef,
  juzOfAyah,
  LINES_PER_PAGE,
  passageOfAyah,
  passageRange,
  surahOfAyah,
  surahRange,
  surahs,
  TOTAL_AYAHS,
  TOTAL_PASSAGES,
} from '@/data/quran';
import type { LogRow, ProgressRow } from '@/lib/db';
import {
  activeGoals,
  type DatedGoal,
  daysUntil,
  goalCount,
  goalMask,
  type GoalNeed,
  goalNeeds,
  type GoalOutlook,
  goalTitle,
  learningOrder,
  learningPlaces,
  type Steer,
} from '@/lib/goals';
import { ASSIGNED_GOAL_PREFIX, type Assigned, assignedIn, assignedReviews, orderGoals, PIN_GOAL_PREFIX, reviewWaits, sinceOf } from '@/lib/assigned';
import { type ByHeart, checkDayOf, checkIds, checkIntervalOf, type HeartItem, SHORT_SURAHS } from '@/lib/heart';
import { ayahsCount, describeRange, mergeRanges, sectionsCount, spanTitle, titleOf, titleOfRanges } from '@/lib/labels';
import { coverOfIds, runsOf } from '@/lib/coverage';
import { BALANCED_CYCLE_MAX, BALANCED_CYCLE_MIN, BALANCED_YOUNG_EVERY, type Focus, focusOf, NEW_CYCLE_MIN, planLevers, type PlanLevers } from '@/lib/focus';

import { type Pause, pausedOn, pauseMinutes } from '@/lib/pause';
import { type AmmaFrom, begunSurahs, DEFAULT_DIRECTION, type Direction, type LearnOrder, orderKeyOf } from '@/lib/order';
import type { ReminderSettings, TimeOfDay } from '@/lib/reminders';
import { type Snapshot, withRows } from '@/lib/snapshot';
import {
  AyahState,
  type AyahStateValue,
  calendarDaysBetween,
  type Confidence,
  DAY_MS,
  dayKey,
  effectiveStrength,
  FIRM_GAP_DAYS,
  halfLifeDays,
  SETTLED_GAP_DAYS,
  type SettleRun,
  shiftDay,
  SOFTENED_STRENGTH,
  weekdayOf,
} from '@/lib/strength';

export type TaskKind = 'new' | 'recent' | 'old' | 'rescue';

/** Why set-aside material came back. */
export type ReturnReason = 'time' | 'weak' | 'overdue' | 'goal' | 'brought-back';

/**
 * One piece of a review task. Old review is one `run` (the walk, in mushaf
 * order) and may carry pieces pulled forward from elsewhere: `overdue` (strong
 * material the walk would reach too late) or `returned` (set-aside material
 * that came back early).
 *
 * Pieces that run on from each other (one ends at the ayah before the next
 * begins) are one piece, read as one stretch and named once ("Al-'Asr to
 * Al-Fil", not "Al-'Asr" and "Al-Humazah to Al-Fil"), and so is a rescue that
 * runs on from one. The piece takes the walk's role if the run is in it; what
 * was pulled forward for another reason stays listed in `joined`, so nothing
 * late or slipping goes unexplained.
 */
export type TaskPiece = {
  /** 'check': material known by heart, at its yearly check (lib/heart). 'assigned': review a class's teacher set (lib/assigned). */
  role: 'run' | 'overdue' | 'returned' | 'check' | 'assigned';
  title: string;
  ranges: AyahRange[];
  minutes: number;
  /** Ends part-way through a section: the rest follows next time, from the next ayah. */
  continues?: boolean;
  /** For `returned`: why it came back early. */
  reason?: ReturnReason;
  /** Parts read in this piece that were chosen for another reason than its role: late, back early, or slipping (rescue). */
  joined?: PieceJoin[];
};

/** Part of a piece chosen for another reason than the piece's role (see `TaskPiece.joined`). */
export type PieceJoin = { role: 'overdue' | 'returned' | 'rescue' | 'check' | 'assigned'; ranges: AyahRange[]; reason?: ReturnReason };

/**
 * A part of a task rated apart from the rest ("Which parts?" on the recite screen): its ayahs
 * move by this rating, the rest of the task by the task's `rating` (lib/recitation).
 */
export type PartRating = { ranges: AyahRange[]; rating: Confidence };

export type Task = {
  id: string;
  kind: TaskKind;
  title: string;
  /** A count and a unit: "4 sections", "10 ayahs". */
  subtitle: string;
  ranges: AyahRange[];
  /** Full noor for a solid recitation. */
  noor: number;
  /** How long the plan expects this to take. */
  minutes?: number;
  done: boolean;
  /** Done: how it went overall, the worst of its parts when they were rated apart. */
  rating?: Confidence;
  earned?: number;
  /** Done: the fingerprint of the task as Recite showed it (lib/completion), so a second submission of it is refused. */
  fp?: string;
  /** Done and rated part by part: the parts not rated as the rest was (the rest took `restRating`). */
  parts?: PartRating[];
  /** Done and rated part by part: what the ayahs outside `parts` were rated. */
  restRating?: Confidence;
  /** 'passage' for tasks built by the passage engine; absent on tasks saved by the older page engine. */
  unit?: 'passage';
  /** Old review: the run and any pieces pulled forward, in that order. */
  pieces?: TaskPiece[];
  /** Old review: the ayah the walk continues from once this is recited. */
  resume?: number;
  /** Old review carries material pulled forward because the walk would reach it too late. */
  overdue?: boolean;
  /** Set-aside material in this task that came back early, and why. */
  returnedEarly?: { title: string; reason: ReturnReason }[];
  /** Consecutive active days before today this kind of task was skipped (flag from SKIP_FLAG_AFTER). */
  skippedTimes?: number;
  /** The task runs past what the day had room for by one ayah too long to divide. */
  longAyah?: boolean;
  /**
   * New work only: one day's part of an ayah longer than a day's new work, spread
   * over `of` days ("Al-Baqarah 282, day 2 of 4"). It is marked memorized only
   * when part `of` is recited; the days between are kept in the agenda (`longAyah`).
   */
  part?: { ayah: number; index: number; of: number };
  /**
   * New work only: this relearns material the reciter once knew and marked
   * forgotten (state Memorizing, in setup or by hand), costed at the relearning
   * pace. Show it as relearning, not as new lines.
   */
  relearn?: boolean;
  /**
   * New work only, not relearning: lines tried before and rated "Forgot". They
   * were never learned, so they are new lines, at the new-lines pace; they come
   * first because they are still the next lines to learn. Show it as trying
   * again, never as relearning. (`applyRecitation` keeps the try in
   * `last_reviewed_at` of the not-memorized ayah.)
   */
  retry?: boolean;
  /**
   * Relearning only: new lines that follow in the same task once everything
   * forgotten is relearned. `ranges` of the task hold both, relearning first;
   * these are the new part, at the new-lines pace. `minutes` of the task include them.
   */
  then?: { title: string; ranges: AyahRange[]; minutes: number };
  /** New work only: halved today because much of what is memorized needs repair (see `PlanStatus.slowed`). */
  slowed?: 'halved';
  /** Old review carries material past its deadline: review is paid first today, and new work gets only what is left. */
  catchUp?: boolean;
  /** Old review carries material known by heart at its yearly check (pieces or joins with role 'check'). */
  heartCheck?: boolean;
  /**
   * A class's assignment is in this task (lib/assigned): new work whose lines are assigned
   * memorization, or old review carrying an assigned piece (pieces or joins with role 'assigned').
   */
  assigned?: boolean;
  /**
   * Old review only: late material did not all fit today, so new work is held
   * (none today, though the reciter has something to learn) until review is
   * within its deadlines again. Typically the first days back after an absence.
   * Late material is paid first, up to the whole day, so a day that holds new
   * work is full but for a few minutes too short for the next late piece.
   */
  holdsNew?: boolean;
  /**
   * With `holdsNew`: what waits is relearning forgotten material, not new lines
   * (relearning is first in new work's time, so it is what late review holds).
   */
  holdsRelearn?: boolean;
  /**
   * An extra task asked for with "Do more" once the day's plan was done (lib/extra):
   * beyond the day's budget, with an id of its own (`extra-1`, `extra-2`), built
   * from what the next day would ask for first. Recited, rated and credited as any
   * task of its kind; a rebuild keeps it as it is.
   */
  extra?: boolean;
  /**
   * With `extra`: a session the reciter recited outside the app and logged afterwards
   * (lib/log-session), saved already done. Unlike a "Do more" extra it does not close its
   * kind for the day (today's own task of that kind is still built, from what is left),
   * and it is not counted against MAX_EXTRAS.
   */
  logged?: boolean;
  /**
   * With `extra`: a stretch the reciter chose to recite now ("Recite now" on the path, the store's
   * `reciteNow`), pending until recited in the recitation's own flow. Like a logged session it closes
   * no kind for the day and is not counted against MAX_EXTRAS.
   */
  chosen?: boolean;
  /**
   * Recent review only: the floor kept it on a day that drops review ("Only new
   * today"): only the lines memorized in the last FLOOR_RECENT_DAYS days are in it.
   */
  floor?: boolean;
  /**
   * Old review only: material needing repair that is due is paid first today, out
   * of new work's time, because the focus leans to new work (see REPAIR_FLOOR).
   */
  repairFirst?: boolean;
};

export type Goal = 'all' | 'parts' | 'keep';

export type PlanSettings = {
  /**
   * The order of whole surahs for new lines (lib/order): 'juz' (the default) is Juz 30
   * from An-Nas back, then each juz from its first surah, Juz 29 down to Juz 1; 'end'
   * every surah from An-Nas back; 'start' from Al-Fatihah forward.
   */
  direction: Direction;
  /**
   * The reciter picked the order on Your plan → Direction. Until then a saved 'end' was the
   * old default and reads as 'juz' (`migrateDirection`). Never set except by that choice.
   */
  orderChosen?: boolean;
  /** Under the 'juz' order, where each juz begins (lib/order `AmmaFrom`; absent = 'start', every juz from its first surah). Set only on Your plan → Direction. */
  ammaFrom?: AmmaFrom;
  /** The whole Quran, chosen juz only, or just keeping what is memorized. */
  goal: Goal;
  /** The juz to memorize when the goal is 'parts'. */
  goalJuz: number[];
  /** Days the reciter recites, Sunday first. */
  days: boolean[];
  /** Minutes available on each of those days. */
  minutes: number;
  /** When they hope to finish, or 0 for no target. */
  targetAt: number;
  /**
   * What matters to them, as chosen in setup or Settings (lib/motives). Two
   * of them adjust the allocation a notch (`leversOf`); none means the plain plan.
   */
  motives: string[];
  /**
   * "What matters more right now?" (lib/focus): new work first, balanced, or
   * keeping what is memorized strong. Absent reads as balanced, the plain plan;
   * absent also means the reciter has not chosen yet (Today announces the dial once).
   */
  focus?: Focus;
  /**
   * Set when the focus moved to a shorter cycle: the cycle in effect on `day`.
   * The cycle may then shorten by at most CYCLE_EASE_PER_DAY a day from it
   * (`rampFloor`), so nothing becomes late the day the dial moves. Written by
   * `withFocus`; never set by hand.
   */
  cycleFrom?: { cycle: number; day: string };
  /** The streak length they committed to, or 0 if they have not chosen one. */
  streakGoal: number;
  /**
   * Their pace against the assumed speeds; 1 means as assumed, 2 twice as long.
   * Derived from the pace model (`speedOf` in lib/pace) by the store: never set by hand.
   * `relearn` is relearning forgotten lines; absent, it follows `fresh`.
   */
  speed: { review: number; fresh: number; relearn?: number };
  /** A print id, kept and read tolerantly but choosing nothing for now: every page reference is `THE_PRINT`'s (owner, 2026-12-01). The plan never reads it. */
  mushaf: string;
  /**
   * False for a reader who only reads (a khatm, lib/khatm) and does no hifz: the store then
   * keeps today's hifz plan empty. Absent means true. The engine never reads it.
   */
  hifz?: boolean;
  /**
   * When the reciter means to recite (lib/reminders): a part of the day and a clock time.
   * Absent until chosen. Reminders read it; `buildPlan` does not (yet). Read it with `readTimeOfDay`.
   */
  timeOfDay?: TimeOfDay;
  /** Reminders on or off, with the evening streak reminder. Absent means off. Read it with `readReminders`. */
  reminders?: ReminderSettings;
};

export const DEFAULT_SETTINGS: PlanSettings = {
  direction: DEFAULT_DIRECTION,
  goal: 'all',
  goalJuz: [],
  days: [true, true, true, true, true, true, true],
  minutes: 30,
  targetAt: 0,
  motives: [],
  streakGoal: 0,
  speed: { review: 1, fresh: 1 },
  mushaf: DEFAULT_MUSHAF,
};

/** What the reciter can set aside: a whole unit of the mushaf, by number. */
export type AsideUnit = 'surah' | 'quarter' | 'hizb' | 'juz' | 'passage';
export type AsidePurpose = 'review' | 'memorize';

/** Something set aside "not for now", for review or for new memorization. */
export type Aside = {
  id: string;
  unit: AsideUnit;
  n: number;
  range: AyahRange;
  purpose: AsidePurpose;
  /** The day it was set aside (YYYY-MM-DD). */
  from: string;
  /** The day it comes back (YYYY-MM-DD), or null for "until I bring it back". */
  until: string | null;
  /** Memorize only: something else in the goal was still to learn when it was set aside (see `settleAgenda`). */
  othersLeft: boolean;
};

/** Set-aside material that has come back, kept a while so the screens can say when and why. */
export type Returned = Omit<Aside, 'until' | 'othersLeft'> & { day: string; reason: ReturnReason };

/**
 * Plan state beyond progress, saved in `settings` (see lib/agenda): where the
 * review walk continues, today's skips, and what is set aside.
 */
export type Agenda = {
  /** The ayah old review continues from; null before the first old review is recited. */
  walk: number | null;
  /** Tasks skipped today, as they were when skipped. Ignored once `day` is past. */
  skipped: { day: string; tasks: Task[] };
  /** Days each kind of task was skipped, newest last, for flagging repeated skips. */
  skipDays: Partial<Record<TaskKind, string[]>>;
  asides: Aside[];
  returned: Returned[];
  /** An ayah longer than a day's new work, being learned over `parts` days; `done` of them recited. */
  longAyah: { ayah: number; parts: number; done: number } | null;
  /**
   * "Today only" (lib/agenda, `setTodayOnly`): on `day`, only new work (`keep:
   * 'new'`) or only review (`'review'`). The kinds it dropped are in today's
   * `skipped` (`kinds`), so they count as skipped; the floor still applies.
   * Ignored once `day` is past. Absent is none.
   */
  only?: TodayOnly | null;
  /**
   * Material known by heart (lib/heart): never in ordinary review, once a year a
   * check. Absent means none. Saved in its own setting, `by_heart`.
   */
  byHeart?: ByHeart;
  /**
   * Dated goals (lib/goals): material to have memorized by a day. Unmet ones put
   * their material first in new work and count it as in the plan's goal. Absent
   * means none. Saved in its own setting, `goals`.
   */
  goals?: DatedGoal[];
  /**
   * A class's open assignments (lib/assigned): memorization is ordered as a dated goal is,
   * review is read as a piece of old review. Absent means none. Saved in its own setting,
   * `assigned`, which stays on the phone (it is the server's, not the reciter's).
   */
  assigned?: Assigned[];
  /**
   * Lighter days (lib/pause): while a period holds, the day is a third of the usual
   * minutes, with no new lines or relearning; its recent review is the floor's, with
   * young material at its own deadline (E50); older review is as on any day.
   * Only `compose` reads it: intervals, due days, the status and the projection do not.
   */
  pause?: Pause;
  /**
   * What the reciter asked of the order of new lines (lib/order, Up next): surahs
   * pinned "Memorize next" (goals with no day, `orderGoals`) and pushed "Later".
   * Review never reads it. Absent means none. Saved in its own setting, `learn_order`.
   */
  order?: LearnOrder;
  /**
   * The share of active days the reciter has lately recited (lib/attendance `attendanceOf`'s
   * `share`, audit M2), set by the store as the day is planned and never saved (not in
   * `agendaRows`, the backup or the export). `scheduleOf` reads it (`attendedOf`) for the day's plan
   * and everything that says what it does (`passageOutlook`, `explainPlan`, `cycleOn`): the cycle
   * is found for the days really recited. The status, the needed minutes and the projection do not
   * (the projection has its own `Pace.attendance`). Absent (or 1) is every active day: exactly the
   * plain plan.
   */
  attendance?: number;
};

/** The share is never taken below this (as lib/attendance's ATTENDANCE_MIN): lower is an absence, met by the catch-up on return (lib/away). */
const ATTENDED_MIN = 0.2;

/** The agenda's attendance for planning: absent, malformed or above 1 is every day (1). */
export function attendedOf(agenda: Agenda): number {
  const a = agenda.attendance;
  return typeof a === 'number' && Number.isFinite(a) && a < 1 ? Math.max(ATTENDED_MIN, a) : 1;
}

export type TodayOnly = { day: string; keep: 'new' | 'review'; kinds: TaskKind[] };

export const NO_AGENDA: Agenda = { walk: null, skipped: { day: '', tasks: [] }, skipDays: {}, asides: [], returned: [], longAyah: null };

/**
 * Assumed minutes to recite 15 lines that are known well, and 15 that are not.
 * Starting assumptions only: each reciter's own pace (lib/pace) scales them
 * through `settings.speed`.
 */
const STRONG_PAGE_MINUTES = 1.5;
const SHAKY_PAGE_MINUTES = 3;
/** Assumed minutes to memorize a new line, and to relearn a forgotten one. */
const NEW_LINE_MINUTES = 4;
const RELEARN_LINE_MINUTES = 2;
/** Review is costed as strong at or above this passage strength, else as shaky. */
const STRONG_FROM = 0.75;

/** Material memorized within this many calendar days is in the recent block, recited daily. */
export const RECENT_DAYS = 14;
/**
 * The step down from the recent block (owner's decision, 2026-11-30, after the hifz research):
 * material memorized RECENT_DAYS to YOUNG_DAYS ago is "young". It comes back every YOUNG_EVERY
 * days in the recent task, as a teacher's sabqi keeps the last weeks close, rather than falling
 * from daily straight to the cycle (New first: every six, its `youngEvery`, lib/focus). The walk,
 * rescue and pulled pieces step over it; it joins old review on day YOUNG_DAYS. Its daily cost is
 * in the recent minutes (`loadOf`, `projectFinish`), so the split pays it first. A day takes at most
 * its average share, stalest first, and less on a day too short for the recent block, the cycle's
 * older review and late material, never past a young passage's own deadline (see `compose`).
 */
export const YOUNG_DAYS = 30;
export const YOUNG_EVERY = BALANCED_YOUNG_EVERY;
/**
 * The plain plan's cycle runs from 7 to 30 days and is chosen so review aims
 * within half the day while there is still new material to learn. The focus
 * dial moves the share and the range (lib/focus, `planLevers`); "Fix my weak
 * spots" lets review flex further on a backlog day (see `reviewCap`).
 * CYCLE_MAX is the plain plan's longest, which repair intervals never pass.
 */
const CYCLE_MAX = BALANCED_CYCLE_MAX;

/**
 * The floor: what no setting removes, whatever the focus, the motives or a
 * "Today only" day.
 *
 * (a) FLOOR_RECENT_DAYS: lines memorized today or in the last this many
 * calendar days are always reviewed. They go first in the recent block when it
 * does not all fit, and they are the recent review kept on an "Only new today"
 * day (`Task.floor`). (The rest of the 14-day block is the plan's, and may be
 * set aside or skipped like any other review.)
 *
 * (b) Forgotten material (state Memorizing, or new lines rated Forgot) is
 * relearned, or tried again, before any further new lines: `nextPortion` takes
 * it first whatever the focus.
 *
 * (c) REPAIR_FLOOR: material needing repair that is due is never left waiting
 * for new work's sake. Under the plain plan and "Keep it strong" it comes
 * forward within the day's older review as it always has; under "New first",
 * whose older review is smaller, what the day did not reach is paid first, on
 * top of the older review and out of new work's time, as late material is
 * (`Task.repairFirst`).
 */
export const FLOOR_RECENT_DAYS = 3;
export const REPAIR_FLOOR = true;
/**
 * A cycle shortened by the focus dial (`withFocus`) comes down by at most this
 * many days a day from the cycle in effect when the dial moved (`cycleFrom`),
 * so intervals and deadlines shrink no faster than the walk, sped up with them,
 * catches up. A quarter of a day a day: from 30 days to 20 takes 40 days. Worked
 * from the walk reaching the oldest material first: a cycle falling from A at s
 * a day leaves material at most s·A/2 days past its old pace, within the 7 days'
 * slack for s up to 14/A (0.37 at 38 days); a quarter leaves room for the ±15% spread.
 */
export const CYCLE_EASE_PER_DAY = 0.25;
/**
 * A firm or settled passage rests until it is due, and the lap rule takes it as
 * the walk passes when it comes due before the walk is back. That holds while
 * the walk's pace is the one the lap was estimated at. Under "New first" the
 * lap is long (38 days against firm's 40-day cap), and for a lap after the dial
 * moves (SWITCH_LAP_DAYS) the walk's pace is not the one that set where it
 * stands: so then a resting passage the walk would reach only after its
 * deadline is pulled forward like any other. The plain plan is unchanged.
 */
export const PULL_RESTING = true;
const SWITCH_LAP_DAYS = 60;

/** Whole days after its last review that material recorded at `strength` falls below the repair line (Infinity if it starts there). */
function repairDayOf(strength: number, scale = 1): number {
  if (strength <= REPAIR_BELOW) return Infinity;
  return Math.floor((scale === 1 ? halfLifeDays(strength) : halfLifeDays(strength) * scale) * Math.log2(strength / REPAIR_BELOW));
}

/** The focus moved in the last SWITCH_LAP_DAYS (`cycleFrom` is written on every move). */
function switchedLately(settings: Pick<PlanSettings, 'cycleFrom'>, now: number): boolean {
  const from = settings.cycleFrom;
  if (!PULL_RESTING || !from || typeof from.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(from.day)) return false;
  return dayKey(now) < shiftDay(from.day, SWITCH_LAP_DAYS);
}
/** A passage below this strength counts as needing repair. */
export const REPAIR_BELOW = 0.65;
const HALVE_NEW_ABOVE = 0.3;
const PAUSE_NEW_ABOVE = 0.5;
/**
 * New work is halved or paused for repair only once this much is memorized
 * (in 15-line units: 10 is half a juz). Below it the repair share is a few
 * lines, and one forgotten lesson would be most of it: a beginner who rated
 * their first lines "Forgot" would otherwise get days of a few minutes'
 * review. With so little memorized, review of the weak lines is cheap and
 * fits beside new work.
 */
export const SLOW_FROM_PAGES = 10;
const MAX_NEW_LINES = 45;
/** A session of new lines asked for at any time (`sessionNew`) is at least this share of the day's minutes. */
export const SESSION_SHARE = 0.5;
export const RESCUE_BELOW = 0.45;

/**
 * Where a new portion may end. Its size comes from the reciter's minutes and
 * measured pace; its end then moves to the end of a ruku' when one falls
 * between 70% and 110% of that size (the nearest to it), so a day's lesson
 * closes on a natural stopping point. Short of one, it ends at the ayah that
 * reaches the size, or finishes a surah's last one or two ayahs. It may fall
 * short more than run over, because review time is fixed and new work is what gives.
 */
const NEW_END_UNDER = 0.3;
const NEW_END_OVER = 0.1;
/**
 * However it ends, a portion never runs past 125% of its size, nor past what
 * the day has left plus the day's allowance (see `dayAllowance`). The one
 * exception is a single ayah that is by itself longer than that: it is taken
 * alone, whole.
 */
export const NEW_OVER_MAX = 0.25;
/**
 * A short surah (lib/heart, SHORT_SURAHS: one passage, at most a page: Al-Fatihah
 * and most of the last juz) is learned whole. When a portion's end would fall
 * inside one, the day takes all of it if that stays within SHORT_OVER_MAX (150%)
 * of the portion's size and within what the day has left plus its allowance
 * (the budget guarantee, which nothing passes); else it stops at the end of the
 * surah before, when that leaves at least SHORT_FLOOR (half) of its size and
 * the surah would fit a day like this one whole (else it will be divided anyway,
 * and stopping early only wastes the day). Only when neither can be (the surah
 * alone is more than the day holds, or too little comes before it) is it
 * divided, at the ayah the ordinary rules choose, and it goes on the next day.
 * 150%: these surahs' last ayahs are a line or so, so the day's own limit is
 * nearly always the tighter one; the bound only keeps a day whose new work was
 * sized small on purpose (halved for repair, "a pace I can keep") from doubling.
 * Half: below it, stopping early would leave a day mostly unused (a third was
 * tried and gave a 30-minute beginner a 15-minute day, which ux-findings.test
 * forbids), and dividing the surah wastes less of the reciter's time.
 */
export const SHORT_OVER_MAX = 0.5;
export const SHORT_FLOOR = 0.5;
const SHORT = new Set(SHORT_SURAHS);
/** True when passage `p` is a whole short surah (one passage): in review it is read whole or another day (E9, D-B). */
const isShortPassage = (p: number) => {
  const r = passageRange(p);
  const s = surahOfAyah(r.start);
  return SHORT.has(s.n) && surahRange(s.n).start === r.start && surahRange(s.n).end === r.end;
};
/**
 * A day's planned minutes may exceed the reciter's budget by at most the larger
 * of these, apart from a day whose excess is one ayah too long to divide
 * (`Task.longAyah`).
 */
export const DAY_OVER_MINUTES = 3;
export const DAY_OVER_SHARE = 0.1;

export function dayAllowance(budget: number): number {
  return Math.max(DAY_OVER_MINUTES, DAY_OVER_SHARE * budget);
}

/**
 * Dividing a passage. When the next passage in the walk does not fit what is
 * left of the day's review minutes, the walk takes as many whole ayahs from its
 * start as fit and the rest is first in line next time. It does so only when
 * that takes at least this share of the passage, or the passage is longer than
 * a whole day's review: otherwise the day ends at the ruku' end before it.
 */
const SPLIT_FROM = 0.5;
/**
 * The tail rule (E11; owner, 2026-12-08: kept, subject to its gates). A passage the walk would divide with only one or two
 * ayahs left over (`TAIL_AYAHS`) is finished today instead, when that fits the room the walk has for it, and only then:
 * - a run by whole surahs (walkWhole), its first passage longer than the day: within the run's allowance (`over`, what
 *   new work gives up, as an owed surah is finished: DAY_OVER_*), never past the budget for review, once (the run ends);
 * - a piece pulled forward (`walk`'s `tailOver`): the piece spends its room, and what the tail takes past it is the run's
 *   to pay (`tailsPaid`; the run is sized after the pieces), within a tenth of the budget and never past what the run can
 *   give up (the pieces' room and the tails already paid counted once, so the pieces never pass `afterRescue`); only while
 *   no other passage owed first waits anywhere in older review (past or at its deadline, or repair due: `owedFirst`, in the
 *   walk's reach too, since the run the tail shortens may then stop before it), never on an overloaded day (H1: the pieces
 *   keep their quarter) or while late material is paid from new work's time.
 * The ordinary run pays for it; overdue review, repair, recent review and rescue keep their minutes. `FINISH_TAILS` false
 * is the engine without it (the mutation its tests are checked by: CLOSURE E11).
 */
export const FINISH_TAILS = true;
const TAIL_AYAHS = 2;
/** Set only while `withoutTailRule` runs. */
let tailRuleWithheld = false;
/**
 * Runs `make` with the tail rule withheld, as if `FINISH_TAILS` were false, so a test can set a day's plan beside the same
 * day without the rule (CLOSURE E11's S3 pin: what new work would have had). `buildPlan` reflects it; memoised readers
 * (`explainPlan`, the projections) return what they cached. Tests only: the app never calls it.
 */
export function withoutTailRule<T>(make: () => T): T {
  const was = tailRuleWithheld;
  tailRuleWithheld = true;
  try {
    return make();
  } finally {
    tailRuleWithheld = was;
  }
}
/**
 * Whole surahs on a day with late material (E12; owner D-B, PLAN §7.4: whole-surah walking except on overloaded days).
 * One late passage anywhere used to switch the day's run to passage by passage (`walk`), so the run cut surahs at their
 * passages and left tails wherever it stopped. With this, a day not overloaded builds the run both ways after today's
 * pieces and keeps the run by whole surahs (walkWhole) when the late passages read in full today (by the run and by the
 * minutes it leaves, compose's second pull pass) are at least those passage by passage would read: late material is paid
 * first either way. `false` is the engine without it (the mutation its tests are checked by).
 */
export const WHOLE_WITH_LATE = true;
/** True when the passage `ids`, of which `fit` ayahs fit, is finished whole at `cost` within `room` rather than leave a tail. */
function finishesTail(ids: readonly number[], fit: number, cost: number, room: number): boolean {
  return FINISH_TAILS && !tailRuleWithheld && fit > 0 && ids.length - fit <= TAIL_AYAHS && cost <= room + EPS;
}
/**
 * Rescue, and pieces pulled forward (overdue or back early from being set
 * aside), may each take at most this share of the day's older review (rescue at
 * least one ayah), so after an absence or a bad week the walk still moves on.
 */
const PULL_SHARE = 0.5;
/**
 * When the day is overloaded (`allocate`'s `overloaded`: older review needs more than the budget),
 * rescue, by-heart checks, assigned review and pieces pulled forward (due repair, late material)
 * take at most this share of the day's older review between them, and rescue alone at most
 * OVERLOADED_RESCUE_SHARE (still at least one ayah), so the walk keeps the rest and comes round to
 * everything (audit H1, owner's decision 2026-12-01). With half (each) the walk was left a quarter
 * of the day and the oldest material went twice a plain rotation unreviewed. The floor's due repair
 * still never waits for new work; it may wait for the walk.
 */
export const OVERLOADED_PULL_SHARE = 0.25;
export const OVERLOADED_RESCUE_SHARE = 0.125;
/**
 * A due passage is pulled forward once the walk, at today's pace, would reach
 * it only after its deadline; and only within this many days of that deadline,
 * so a far-off estimate does not pull material out of the walk too soon.
 */
const LOOKAHEAD_DAYS = 14;
/**
 * Days a standard or repair passage may run past its own interval before it is
 * late: a week, for rest days and the walk's day-to-day unevenness. Firm and
 * settled passages are late past their caps, 40 and 60 days.
 */
export const DEADLINE_SLACK_DAYS = 7;
/**
 * The lap: calendar days the walk takes to come round to where it is now,
 * estimated as the minutes of older material it will take in that time (every
 * passage not resting, and the resting ones that come due within a cycle) over
 * the day's older-review minutes, at the reciter's active days. A resting
 * passage the walk passes that comes due before the walk is back is taken now
 * rather than left a whole lap. The estimate is stretched by LAP_MARGIN so a
 * slow week does not leave it short, and held between 1 and LAP_MAX_DAYS (when
 * overloaded, sized to the minutes there are and up to LAP_MAX_OVERLOADED).
 */
const LAP_MARGIN = 1.25;
/**
 * An ayah recited within this share of its passage's interval, counted in whole
 * days (rounded down: at a 3-day interval, one day), is not asked for again: so a
 * passage begun by rescue or a pulled piece is continued from its next ayah, and
 * the walk does not repeat what it was just given. Rounding down is deliberate
 * (audit E16, 2026-12-03): holding out the half day as well kept repair passages
 * apart for longer and broke the on-time and within-budget runs (three juz at 30
 * minutes for 75 days; a third by heart for 180 days).
 */
export const FRESH_SHARE = 0.5;
/**
 * At most this many pieces pulled forward ahead of their deadline in a day, so the day still
 * reads as a few stretches. Material already past its deadline is not limited: it is paid first.
 */
const MAX_OVERDUE_PIECES = 3;
/**
 * A trifle: older review that would be the walk alone reaching one stretch under this many minutes,
 * with nothing late, pulled, rescued or checked beside it. No task is made of it that day (see `trifle`
 * in compose). 0.1 minutes (6 seconds) is less than one printed line at the strong review pace
 * (STRONG_PAGE_MINUTES / LINES_PER_PAGE = 0.1 a line): one short ayah, or two of the shortest, a third
 * of all ayahs alone. A card, its Start and its rating cost more than reading it.
 *
 * Nothing is lost by waiting: only an old review recited moves the walk (`agenda.walk`, the task's
 * `resume`), and a trifle is only ever at or after where the walk stands (never one reached by starting
 * the round again), so the next day's walk begins at the same ayah and reaches the stretch before
 * anything after it. (Should its passage rest out of the lap meanwhile, the walk passes it as it passes
 * any resting passage, and the deadline rules that pull such a passage forward hold for it as for any.)
 * The wait is bounded by the stretch's own clock (the oldest last review of its ayahs):
 * it waits while that is under its passage's interval plus TRIFLE_WAIT_DAYS, and only while waiting one
 * more day still keeps it within its deadline. From then on it is a task whatever its size.
 */
const OLD_TRIFLE_MINUTES = 0.1;
/**
 * Days from its due day on that a trifle may still wait (see OLD_TRIFLE_MINUTES): it is a task by its
 * due day plus this at the latest. Under half of DEADLINE_SLACK_DAYS, which is kept for rest days and
 * the walk's unevenness. Before its due day a stretch is not owed (the schedule would not ask for it
 * yet), so those days are not counted; firm and settled passages, whose deadline is their cap, are
 * held by the deadline test instead.
 */
export const TRIFLE_WAIT_DAYS = 3;
const LAP_MAX_DAYS = 60;
/**
 * When the day is overloaded the lap is sized to the minutes there are, not the cycle's (which the
 * budget cannot pay), and may run past LAP_MAX_DAYS up to this: a rotation the reciter can finish
 * reaches everything, where a 60-day lap would leave most of it waiting on pieces (audit H1).
 */
export const LAP_MAX_OVERLOADED = 400;

/**
 * How often an older passage comes round, as a multiple of the cycle. A passage
 * that needs repair comes twice as often. One that has held solid after days
 * away is firm and can wait twice as long; one that has also held after its
 * firm interval away is settled and waits four times as long. This is what lets a juz
 * known for years (often the short surahs) rest while newer material gets the
 * attention. The walk honours this two ways: the cycle sets the day's minutes,
 * and firm and settled passages are stepped over until they are due.
 */
const TIER_FACTOR: Record<OldTier, number> = { repair: 0.5, standard: 1, firm: 2, settled: 4 };
/**
 * Recorded strength (at the last review, not decayed) that marks a passage firm
 * or settled. Solid recitations close together climb no higher than 0.9; a
 * solid one after at least 5 days away lifts it to 0.95 (firm), and another
 * after at least its firm interval (`settleGapsFor`, 14 days at most) lifts it to 1
 * (settled). See `strengthAfter`.
 */
const FIRM_FROM = 0.93;
const SETTLED_FROM = 0.99;
/** No passage waits longer than this, however long the cycle. */
const MAX_INTERVAL_DAYS = 60;
/**
 * A firm passage waits at most this long. At the firm threshold (0.93, half-life
 * about 136 days) 40 days still leaves it solid, 0.76; 60 days would let it
 * drift to shaky, 0.69, before it came round.
 */
const FIRM_MAX_DAYS = 40;
/**
 * Each passage's interval is nudged by up to this share, by a fixed amount from
 * its number, so passages learned or reviewed together do not all come due on
 * the same day. Deterministic, so a passage's day does not move between runs.
 */
const INTERVAL_SPREAD = 0.15;
export const BASE_NOOR: Record<TaskKind, number> = { new: 60, recent: 40, old: 80, rescue: 60 };
/** A kind of task skipped this many active days running is flagged when it next appears. */
export const SKIP_FLAG_AFTER = 3;
const EPS = 1e-9;

const activeMemo = new WeakMap<boolean[], number>();

export function activeDays(settings: PlanSettings): number {
  // Asked for every week of a projection; the days array is replaced, never edited, when the reciter changes them.
  const known = Array.isArray(settings.days) ? activeMemo.get(settings.days) : undefined;
  if (known !== undefined) return known;
  const count = Math.max(1, settings.days.filter(Boolean).length);
  activeMemo.set(settings.days, count);
  return count;
}

export function isActiveDay(settings: PlanSettings, time: number): boolean {
  return settings.days[new Date(time).getDay()] !== false;
}

export { describeRange };

/** How a memorized passage is reviewed: daily while recent, then at an interval set by how well it is held. */
export type ReviewTier = 'recent' | 'repair' | 'standard' | 'firm' | 'settled';
type OldTier = Exclude<ReviewTier, 'recent'>;
const OLD_TIERS: OldTier[] = ['repair', 'standard', 'firm', 'settled'];
const TIER_INDEX: Record<OldTier, number> = { repair: 0, standard: 1, firm: 2, settled: 3 };

type PassageInfo = {
  passage: number;
  /** Effective strength now: decayed since the last review. */
  strength: number;
  /** Strength as recorded at the last review, not decayed. */
  recorded: number;
  tier: ReviewTier;
  /** The oldest review among its memorized ayahs: a passage recited in part is as due as its oldest ayah. */
  reviewedAt: number;
  recent: boolean;
  /** Memorized RECENT_DAYS to YOUNG_DAYS ago: back every YOUNG_EVERY days in the recent task, never in the walk. */
  young: boolean;
  /** Some ayah was rated Shaky while firm and not recited since (lib/strength `isSoftened`): back soon (`scheduleOf`). */
  softened: boolean;
  /** Minutes to recite the memorized part of this passage. */
  minutes: number;
  /** Minutes a line of it takes at the reciter's pace. */
  perLine: number;
  /** How much of the passage is memorized, 0 to 1. */
  share: number;
  /** The memorized part in lines over 15 (Madinah-page equivalents): the measure of length. */
  size: number;
  /**
   * Set on one stretch of a passage that mixes weak and held material (E8, U4; PLAN §7.9): the ayahs this record
   * stands for, first to last memorized. Absent: the record is the whole passage, as before.
   */
  span?: AyahRange;
};

type Survey = {
  passages: PassageInfo[];
  /** Lines still to memorize inside the goal, and forgotten lines to relearn. */
  freshLines: number;
  relearnLines: number;
};

/** Ayahs set aside today: for review (memorized ayahs the review steps over) and for memorizing. */
type Masks = {
  review: Uint8Array | null;
  memorize: Uint8Array | null;
  /** Ayahs of unmet dated goals: in the plan's goal whatever the overall goal says (lib/goals). */
  goal: Uint8Array | null;
  /** The dated goals, and a class's assigned memorization among them (`orderGoals`), for the order of new work. */
  goals?: DatedGoal[];
  /** Surahs pushed "Later" (lib/order): last in the order of new work. */
  later?: readonly number[];
};
const NO_MASKS: Masks = { review: null, memorize: null, goal: null };

/** True while an aside holds on the day of `now`: from the day it was set until the day it comes back. */
export function asideHolds(aside: Aside, now: number): boolean {
  const today = dayKey(now);
  return aside.until === null || today < aside.until;
}

/**
 * Answers kept by input identity. The engine's inputs are immutable: a snapshot is
 * copied by `withRows`, never changed in place, and settings and agendas are replaced,
 * never edited, so the same objects with the same `now` always give the same answer.
 * One store change asks the same question many times (the status, the focus, "Do more",
 * each card's Why), so each is answered once and the same object handed back. Callers
 * never change what they are handed (tested in perf-identity.test.ts, which compares
 * every answer with the one recorded before these memos).
 */
const MEMO_KEEP = 4;
type Memo<K extends object, R> = WeakMap<K, { rest: readonly unknown[]; value: R }[]>;

function remembered<K extends object, R>(memo: Memo<K, R>, key: K, rest: readonly unknown[], make: () => R): R {
  let list = memo.get(key);
  if (list) {
    for (const entry of list) if (entry.rest.length === rest.length && entry.rest.every((v, i) => Object.is(v, rest[i]))) return entry.value;
  } else memo.set(key, (list = []));
  const value = make();
  list.unshift({ rest, value });
  if (list.length > MEMO_KEEP) list.pop();
  return value;
}

const masksMemo: Memo<Agenda, Masks> = new WeakMap();

/** What the agenda holds out of review and new work on the day of `now`, and the goals' order: one object per agenda and day. */
function masksOf(agenda: Agenda, now: number): Masks {
  return remembered(masksMemo, agenda, [dayKey(now)], () => buildMasks(agenda, now));
}

function buildMasks(agenda: Agenda, now: number): Masks {
  const heart = agenda.byHeart?.items ?? [];
  // Assigned memorization is ordered with the dated goals; with none assigned this is `agenda.goals` itself.
  const ordered = orderGoals(agenda);
  const goal = goalMask(ordered);
  const goals = activeGoals(ordered).length ? ordered : undefined;
  const later = agenda.order?.later.length ? agenda.order.later : undefined;
  if (agenda.asides.length === 0 && heart.length === 0) return goals || later ? { review: null, memorize: null, goal, ...(goals ? { goals } : {}), ...(later ? { later } : {}) } : NO_MASKS;
  let review: Uint8Array | null = null;
  let memorize: Uint8Array | null = null;
  // By heart is out of ordinary review, as review set aside is; its yearly check is a piece of its own (`compose`).
  for (const item of heart) {
    review ??= new Uint8Array(TOTAL_AYAHS + 2);
    for (const r of item.ranges) review.fill(1, Math.max(1, r.start), Math.min(TOTAL_AYAHS, r.end) + 1);
  }
  for (const aside of agenda.asides) {
    if (!asideHolds(aside, now)) continue;
    const mask = aside.purpose === 'review' ? (review ??= new Uint8Array(TOTAL_AYAHS + 2)) : (memorize ??= new Uint8Array(TOTAL_AYAHS + 2));
    mask.fill(1, Math.max(1, aside.range.start), Math.min(TOTAL_AYAHS, aside.range.end) + 1);
  }
  return { review, memorize, goal, goals, ...(later ? { later } : {}) };
}

function inGoal(settings: PlanSettings, juz: ReadonlySet<number>, id: number): boolean {
  if (settings.goal === 'all') return true;
  if (settings.goal === 'keep') return false;
  return juz.has(juzOfAyah(id));
}

/** True when the newest memorization was within the last RECENT_DAYS calendar days. */
function isRecent(newest: number, now: number): boolean {
  return newest > 0 && calendarDaysBetween(newest, now) < RECENT_DAYS;
}

/** True when the newest memorization was RECENT_DAYS to YOUNG_DAYS calendar days ago (see YOUNG_DAYS). */
function isYoung(newest: number, now: number): boolean {
  if (newest <= 0) return false;
  const days = calendarDaysBetween(newest, now);
  return days >= RECENT_DAYS && days < YOUNG_DAYS;
}

/** The float32 window around SOFTENED_STRENGTH (lib/strength `isSoftened`), read once per ayah in `surveyOf`. */
const SOFT_LOW = SOFTENED_STRENGTH - 1e-4;
const SOFT_HIGH = SOFTENED_STRENGTH + 1e-4;

const perLineOf = (strength: number, settings: PlanSettings) =>
  ((strength >= STRONG_FROM ? STRONG_PAGE_MINUTES : SHAKY_PAGE_MINUTES) * settings.speed.review) / LINES_PER_PAGE;

/**
 * Weak stretches surveyed on their own (E8, U4; owner's contract, PLAN §7.9). `false` is the engine without them: every
 * passage one record judged by its mean, as before (the mutation the weak-stretch tests are checked by).
 */
export const WEAK_STRETCHES = true;
/** Set only while `withoutWeakStretches` runs. */
let weakStretchesWithheld = false;
/**
 * Runs `make` as if `WEAK_STRETCHES` were false: every passage one record, exactly the engine without E8. A test sets a
 * state's plan or outlook beside the same state without stretches with it (the fixed yardstick: lateness judged against
 * the deadlines the engine without E8 sets for the same state, CLOSURE). The engine's own memos (the survey, the
 * schedule, the explained plan) are keyed by it, so what is made inside is never served to an ordinary read of the same
 * snapshot, nor the reverse; readers memoised outside the engine (lib/health `attentionOf`, lib/forecast `forecast`)
 * are not, so a test passes them a fresh snapshot (`withRows(snapshot, [])`). Tests only: the app never calls it.
 */
export function withoutWeakStretches<T>(make: () => T): T {
  const was = weakStretchesWithheld;
  weakStretchesWithheld = true;
  try {
    return make();
  } finally {
    weakStretchesWithheld = was;
  }
}

/**
 * How an ayah is held, by the strength its own last rating recorded (E8, U4; owner's contract, PLAN §7.9): 2 below the
 * repair line (rated Forgot, or Shaky below firm), 1 softened (a Shaky on firm material, `isSoftened`), 0 held. A
 * passage whose memorized ayahs are not all of one class is surveyed as one record per contiguous run of a class
 * (`stretchesOf`), so a weak stretch is never hidden by the mean of its strong neighbours, nor do the neighbours take
 * the stretch's tier and timing. Held material of several tier bands (standard, firm, settled, as its ratings recorded
 * them: `bandOf`) is a record per band, each timed by its own reviews at its own tier (sixth review of E8): one record
 * would time all of it by the oldest review at the mean's tier, so a stronger part read longest ago came due, then
 * late, at a deadline it never had (the rest of a passage once a weak stretch in it is repaired, or a softened one firm
 * again), and a newer, stronger part came due with a weaker part's older review. (Dividing only when the oldest review
 * is the stronger part's was measured: it still made newer strong material due early, and left guarded runs no better.)
 * Read together on the passage's latest review day (every band last reviewed that day, nothing of the passage read
 * since), the bands are one record, judged by their mean from that day, as a passage read together always was; anything
 * else of the passage read later divides them again, each band from that day at its own tier (a band the mean lifted
 * then comes due as its own ratings say). So bands are joined on the day they are read, never at rest, and a merge
 * never shortens a resting ayah's deadline. (Joined whenever last reviewed on one day, bands read together long ago
 * were joined again once a neighbour rated Shaky became a stretch of its own: a settled band took the firm mean's
 * deadline from its old review and was late at 42 days of its 60, delta review of E8.) Only what ratings wrote divides
 * a passage: ayahs of one band that have only decayed apart (part of a passage read later than the rest) stay one
 * record, judged by their mean as before.
 */
const WEAK = 2;
const SOFT = 1;
const HELD = 0;
const classOf = (recorded: number) => (recorded < REPAIR_BELOW ? WEAK : recorded > SOFT_LOW && recorded < SOFT_HIGH ? SOFT : HELD);
/** The tier band a held ayah's recorded strength gives (`tierOf`'s thresholds): 0 standard, 1 firm, 2 settled. */
const bandOf = (recorded: number) => (recorded >= SETTLED_FROM ? 2 : recorded >= FIRM_FROM ? 1 : 0);

/** Each memorized ayah's decayed strength, as `surveyOf` worked it out for the passage it is surveying (read back by `stretchesOf`). */
const EFFECTIVE = new Float64Array(TOTAL_AYAHS + 2);

/** A contiguous run of one class (and, held, one band) of a passage's memorized ayahs, summed as `stretchesOf` reads them. */
type ClassRun = { cls: number; band: number; first: number; last: number; count: number; lines: number; strength: number; recorded: number; oldest: number; newest: number; softened: boolean };

/**
 * The records of a passage that mixes classes, or held tier bands last reviewed on different days: each contiguous run
 * of one class (over its memorized ayahs, gaps of ayahs not memorized or set aside ignored) with its own strengths,
 * oldest review, minutes and tier; a run of held ayahs of more than one band is one record when all of it was last
 * reviewed on the passage's latest review day, else a record per band. No strength is invented: each record is the
 * mean of what its own ayahs' ratings wrote, decayed as `surveyOf` decays them.
 */
function stretchesOf(snapshot: Snapshot, settings: PlanSettings, passage: number, review: Uint8Array | null, now: number): PassageInfo[] {
  const { start, end } = passageRange(passage);
  const { state: states, strength: strengths, reviewedAt: reviews } = snapshot;
  const segments: ClassRun[] = [];
  let seg: ClassRun | null = null;
  for (let id = start; id <= end; id++) {
    if (states[id] !== AyahState.Memorized || review?.[id]) continue;
    const recorded = strengths[id];
    const reviewed = reviews[id];
    const cls = classOf(recorded);
    const band = cls === HELD ? bandOf(recorded) : 0;
    if (!seg || seg.cls !== cls || seg.band !== band) {
      seg = { cls, band, first: id, last: id, count: 0, lines: 0, strength: 0, recorded: 0, oldest: 0, newest: 0, softened: false };
      segments.push(seg);
    }
    seg.last = id;
    seg.count++;
    seg.lines += AYAH_LINES[id];
    seg.strength += EFFECTIVE[id];
    seg.recorded += recorded;
    if (cls === SOFT) seg.softened = true;
    if (reviewed) {
      if (!seg.oldest || reviewed < seg.oldest) seg.oldest = reviewed;
      if (reviewed > seg.newest) seg.newest = reviewed;
    }
  }
  const size = end - start + 1;
  const record = (s: ClassRun): PassageInfo => {
    const strength = s.strength / s.count;
    const recorded = s.recorded / s.count;
    const perLine = perLineOf(strength, settings);
    return {
      passage,
      strength,
      recorded,
      tier: tierOf(false, strength, recorded),
      reviewedAt: s.oldest,
      recent: false,
      young: false,
      softened: s.softened,
      share: s.count / size,
      size: s.lines / LINES_PER_PAGE,
      perLine,
      minutes: perLine * s.lines,
      span: { start: s.first, end: s.last },
    };
  };
  const out: PassageInfo[] = [];
  // The passage's latest review, of any class: held bands are one record only when read together on that day.
  let latest = 0;
  for (const s of segments) if (s.newest > latest) latest = s.newest;
  for (let i = 0; i < segments.length; ) {
    // A weak or softened run alone; a held run with every band of it beside each other.
    let j = i + 1;
    if (segments[i].cls === HELD) while (j < segments.length && segments[j].cls === HELD) j++;
    let oldest = 0;
    let newest = 0;
    let count = 0;
    let recorded = 0;
    for (let k = i; k < j; k++) {
      if (segments[k].oldest && (!oldest || segments[k].oldest < oldest)) oldest = segments[k].oldest;
      if (segments[k].newest > newest) newest = segments[k].newest;
      count += segments[k].count;
      recorded += segments[k].recorded;
    }
    // Held bands are one record when read together on the passage's latest review day (all of them last reviewed then),
    // else a record per band (see `classOf`).
    // (Reckoned only for bands side by side: a weak or softened run, or a single band, is a record of its own.)
    let joined = j - i > 1 && !oldest;
    if (j - i > 1 && oldest) {
      const day = calendarDaysBetween(newest, now);
      joined = calendarDaysBetween(oldest, now) === day && calendarDaysBetween(latest, now) === day;
    }
    if (joined) {
      const all: ClassRun = { ...segments[i], last: segments[j - 1].last, count, lines: 0, strength: 0, recorded, oldest, newest, softened: false };
      for (let k = i; k < j; k++) {
        all.lines += segments[k].lines;
        all.strength += segments[k].strength;
      }
      out.push(record(all));
    } else for (let k = i; k < j; k++) out.push(record(segments[k]));
    i = j;
  }
  return out;
}

/** One pass over the Quran, passage by passage: what is memorized, how strong, and what is left. Set-aside ayahs are left out. */
const surveyMemo: Memo<Snapshot, Survey> = new WeakMap();

function survey(snapshot: Snapshot, settings: PlanSettings, now: number, masks: Masks = NO_MASKS): Survey {
  return remembered(surveyMemo, snapshot, [settings, now, masks, weakStretchesWithheld], () => surveyOf(snapshot, settings, now, masks));
}

function surveyOf(snapshot: Snapshot, settings: PlanSettings, now: number, masks: Masks): Survey {
  const goalJuz = new Set(settings.goalJuz);
  const passages: PassageInfo[] = [];
  let freshLines = 0;
  let relearnLines = 0;
  // Neighbouring ayahs are mostly saved together (same strength, same review), so the last decay worked out is reused for them.
  let lastStrength = NaN;
  let lastReviewed = NaN;
  let lastEffective = 0;
  // The arrays and the goal read once, not per ayah: this loop visits all 6236 ayahs, on a phone without a JIT.
  const { state: states, strength: strengths, reviewedAt: reviews, memorizedAt: learned } = snapshot;
  const review = masks.review;
  const memorize = masks.memorize;
  // The reciter's learned forgetting (lib/memory-model), one multiplier per passage; null: today's formula.
  const recall = snapshot.recall ?? null;
  const goalMask = masks.goal;
  const goalAll = settings.goal === 'all';
  const goalKeep = settings.goal === 'keep';
  for (let passage = 1; passage <= TOTAL_PASSAGES; passage++) {
    const { start, end } = passageRange(passage);
    let memorized = 0;
    let lines = 0;
    let strengthSum = 0;
    let recordedSum = 0;
    let oldest = 0;
    let newest = 0;
    let softened = false;
    // The classes (`classOf`) seen among its memorized ayahs, as bits: more than one, and it is surveyed by stretches.
    let classes = 0;
    // The tier bands (`bandOf`) of its held ayahs, as bits, and its latest review: held bands last reviewed on
    // different days are surveyed by stretches too.
    let bands = 0;
    let latest = 0;
    // One multiplier for the whole passage (`recallOf`); a change of it starts a new decay.
    const scale = recall ? recall[start] : 1;
    if (recall) lastStrength = NaN;
    for (let id = start; id <= end; id++) {
      const state = states[id];
      if (state === AyahState.Memorized) {
        if (review?.[id]) continue;
        memorized++;
        lines += AYAH_LINES[id];
        const reviewed = reviews[id];
        const recorded = strengths[id];
        if (recorded !== lastStrength || reviewed !== lastReviewed) {
          lastStrength = recorded;
          lastReviewed = reviewed;
          lastEffective = effectiveStrength(recorded, reviewed, now, scale);
        }
        strengthSum += lastEffective;
        EFFECTIVE[id] = lastEffective;
        recordedSum += recorded;
        const cls = classOf(recorded);
        classes |= 1 << cls;
        if (cls === SOFT) softened = true;
        else if (cls === HELD) bands |= 1 << bandOf(recorded);
        if (reviewed && (!oldest || reviewed < oldest)) oldest = reviewed;
        if (reviewed > latest) latest = reviewed;
        if (learned[id] > newest) newest = learned[id];
      } else if (memorize?.[id]) {
        continue;
      } else if (state === AyahState.Memorizing) {
        relearnLines += AYAH_LINES[id];
        // As `inGoal`: the whole Quran, nothing new, or the chosen juz; then the dated goals' material.
      } else if (goalAll || (!goalKeep && goalJuz.has(juzOfAyah(id))) || goalMask?.[id]) {
        freshLines += AYAH_LINES[id];
      }
    }
    if (memorized === 0) continue;
    const strength = strengthSum / memorized;
    const recorded = recordedSum / memorized;
    const size = lines / LINES_PER_PAGE;
    const recent = isRecent(newest, now);
    const young = !recent && isYoung(newest, now);
    // Weak and held material in one passage (E8, U4), or held tier bands last reviewed on different days: a record per
    // stretch (`stretchesOf`). Recent and young passages come back within days whatever their strengths (the recent
    // task), so they stay whole.
    if (
      WEAK_STRETCHES &&
      !weakStretchesWithheld &&
      !recent &&
      !young &&
      ((classes & (classes - 1)) !== 0 ||
        ((bands & (bands - 1)) !== 0 && oldest > 0 && calendarDaysBetween(oldest, now) !== calendarDaysBetween(latest, now)))
    ) {
      for (const record of stretchesOf(snapshot, settings, passage, review, now)) passages.push(record);
      lastStrength = NaN;
      continue;
    }
    const perLine = perLineOf(strength, settings);
    passages.push({
      passage,
      strength,
      recorded,
      tier: tierOf(recent, strength, recorded),
      reviewedAt: oldest,
      recent,
      young,
      softened,
      share: memorized / (end - start + 1),
      size,
      perLine,
      minutes: perLine * lines,
    });
  }
  return { passages, freshLines, relearnLines };
}

/** Repair goes by how the passage holds now; firm and settled by how it was last recited. */
function tierOf(recent: boolean, strength: number, recorded: number): ReviewTier {
  if (recent) return 'recent';
  if (strength < REPAIR_BELOW) return 'repair';
  if (recorded >= SETTLED_FROM) return 'settled';
  if (recorded >= FIRM_FROM) return 'firm';
  return 'standard';
}

/**
 * The longest interval of a tier. A standard passage waits at most 38 days
 * (lib/focus, NEW_WAIT_MAX_DAYS less the slack): only "New first", and a long
 * cycle still being phased down after the dial moved, ever reach it; the plain
 * plan's cycle is 30 at most (34 with the spread). Under "New first" firm
 * passages are held to the same 38 days, so one keeps a few days' slack before
 * its 40-day deadline even on the long cycle (at 40 it would have none).
 */
const capOf = (tier: OldTier, lv?: Pick<PlanLevers, 'standardMax' | 'firmMax'>) =>
  tier === 'firm' ? Math.min(FIRM_MAX_DAYS, lv?.firmMax ?? FIRM_MAX_DAYS) : tier === 'standard' && lv ? Math.min(MAX_INTERVAL_DAYS, lv.standardMax) : MAX_INTERVAL_DAYS;

/**
 * The most calendar days a passage may go unreviewed before it is late: its cap
 * for firm (40) and settled (60), its own interval plus DEADLINE_SLACK_DAYS for
 * standard and repair (60 plus the slack when the interval is not known), a day
 * for recent. The walk is built to meet these (it takes resting passages that
 * would come due before it is back, see LAP_MARGIN); what it would still reach
 * late is pulled forward, and while anything is late, review is paid first.
 */
export function deadlineDays(tier: ReviewTier, interval?: number): number {
  if (tier === 'recent') return 1;
  if (tier === 'firm' || tier === 'settled') return capOf(tier);
  return (interval ?? MAX_INTERVAL_DAYS) + DEADLINE_SLACK_DAYS;
}

/**
 * Days a passage last reviewed at `reviewedAt` (its oldest memorized ayah's review) is past its deadline at `now`
 * (`deadlineDays`): late when above 0. Counted from the review, never from the due day, so a due day moved (a nudge,
 * a coordinated phase) never moves the deadline. `planStatus().behind` and the scheduling audit's lateness read it.
 */
export function daysPastDeadline(tier: ReviewTier, interval: number | undefined, reviewedAt: number, now: number): number {
  return calendarDaysBetween(reviewedAt, now) - deadlineDays(tier, interval);
}

/**
 * Typical days between reviews in this tier, at this cycle, for costing the load. Recent passages come every day.
 * Material needing repair keeps the plain plan's interval however long the cycle (the floor, REPAIR_FLOOR):
 * half of at most the plain plan's longest cycle.
 */
function intervalDays(tier: ReviewTier, cycle: number, lv?: Pick<PlanLevers, 'standardMax' | 'firmMax'>): number {
  if (tier === 'recent') return 1;
  const base = tier === 'repair' ? Math.min(cycle, CYCLE_MAX) : cycle;
  return Math.min(base * TIER_FACTOR[tier], capOf(tier, lv));
}

/** A fixed number in [-1, 1] for each passage, well scattered between neighbours. */
function passageJitter(passage: number): number {
  return (((passage * 7919) % 101) / 100) * 2 - 1;
}

/**
 * Whole calendar days between reviews of this passage: its tier's interval
 * nudged by `passageJitter`, never above the tier's cap (a nudge past it is
 * mirrored below) and never under a day.
 */
function passageInterval(tier: ReviewTier, cycle: number, passage: number, lv?: Pick<PlanLevers, 'standardMax' | 'firmMax' | 'youngEvery'>, young = false): number {
  if (tier === 'recent') return 1;
  if (young) return Math.min(lv?.youngEvery ?? YOUNG_EVERY, passageInterval(tier, cycle, passage, lv));
  return spreadInterval(intervalDays(tier, cycle, lv), capOf(tier, lv), passageJitter(passage));
}

/** `base` nudged by `jitter` (−1 to 1) as `passageInterval` nudges a passage's: never above `cap` (mirrored below), never under a day. */
function spreadInterval(base: number, cap: number, jitter: number): number {
  const nudge = INTERVAL_SPREAD * jitter;
  const days = base * (1 + nudge) > cap ? base * (1 - Math.abs(nudge)) : base * (1 + nudge);
  return Math.max(1, Math.round(days));
}

/** `intervalsAt`'s tables, by cycle and levers; a handful are ever in use, so a full set is simply dropped. */
const intervalTables = new Map<string, Float64Array>();
const INTERVAL_TABLES_KEPT = 64;

/**
 * `passageInterval` (and `softenedInterval`) at one cycle and set of levers, each tier's interval and cap worked out
 * once: `scheduleOf` asks it for every record, and with passages surveyed by stretches (E8) there are more of them.
 */
function intervalsAt(cycle: number, lv: Pick<PlanLevers, 'standardMax' | 'firmMax' | 'youngEvery'>): (tier: ReviewTier, passage: number, young: boolean, soft: boolean) => number {
  // Each passage's interval in each old tier, kept per cycle and levers (a pure function of them): the plan, its
  // trace, the outlook and the forecast's days ask it of the same few cycles.
  const key = `${cycle}|${lv.standardMax}|${lv.firmMax}`;
  let table = intervalTables.get(key);
  if (!table) {
    if (intervalTables.size >= INTERVAL_TABLES_KEPT) intervalTables.clear();
    intervalTables.set(key, (table = new Float64Array(OLD_TIERS.length * (TOTAL_PASSAGES + 1))));
  }
  const known = table;
  const of = (tier: ReviewTier, passage: number): number => {
    const at = TIER_INDEX[tier as OldTier] * (TOTAL_PASSAGES + 1) + passage;
    let days = known[at];
    if (days === 0) known[at] = days = spreadInterval(intervalDays(tier, cycle, lv), capOf(tier as OldTier, lv), passageJitter(passage));
    return days;
  };
  return (tier, passage, young, soft) => {
    if (soft) return softenedInterval(of('standard', passage));
    if (tier === 'recent') return 1;
    return young ? Math.min(lv.youngEvery ?? YOUNG_EVERY, of(tier, passage)) : of(tier, passage);
  };
}

/** The shortest cycle any focus allocates (`allocate` starts its search at the focus's `cycleMin`, never below). */
const SHORTEST_CYCLE = Math.min(BALANCED_CYCLE_MIN, NEW_CYCLE_MIN);

/**
 * The shortest firm interval any passage is given (12: twice the shortest cycle, nudged down), and so the shortest
 * gap that ever settles (`settleGapsFor`): what can be said of every settled passage, as the Why sheet does.
 */
export const SHORTEST_SETTLE_GAP = Math.min(SETTLED_GAP_DAYS, Math.round(2 * SHORTEST_CYCLE * (1 - INTERVAL_SPREAD)));

/**
 * A softened passage's interval as a share of its standard one (`softenedInterval`),
 * and the inverse of the weight its minutes carry in the standard tier's load
 * (`loadOf`: minutes / share at the standard interval is exactly its cost at the
 * shorter one). Tuned 2026-12-01 over the long suites: at a half (repair's
 * interval) the 22-day deadlines it gives on the 30-day cycle crowd PULL_SHARE
 * and lateness rises (15 juz at 30 min back from three weeks away in 46 days,
 * ten juz at 30 four days late with "steady"); 0.7, 0.75 and 0.85 each leave one
 * to five long comparisons a day over (goals, focus "New first", motives at 10
 * minutes); at 0.8 every long test holds and the passage still comes back about
 * a week before the walk's lap. A narrow optimum: re-run `npm run test:long` on any change.
 */
const SOFTENED_SHARE = 0.8;

/**
 * A passage softened by a Shaky on firm material (lib/strength `isSoftened`,
 * owner's decision 2026-12-01, audit M4) stays in the standard tier but comes
 * back sooner: at SOFTENED_SHARE of its standard interval (about 24 days on
 * the 30-day cycle), never under FIRM_GAP_DAYS so a Solid then lifts it straight
 * back to firm, never over its standard interval. Its deadline follows
 * (`deadlineDays`); once due `compose` pulls it forward within PULL_SHARE as
 * it does due repair, and `loadOf` costs it at this interval: not repair, no
 * rescue, no repair share, and no wait for the walk's whole lap.
 */
/* Worked out from the passage's standard interval (`intervalsAt`). */
function softenedInterval(standard: number): number {
  return Math.min(standard, Math.max(FIRM_GAP_DAYS, Math.round(standard * SOFTENED_SHARE)));
}

/** The calendar day a passage reviewed at `reviewedAt` comes due, or '' (due already) when never reviewed. */
function dueDayOf(reviewedAt: number, interval: number): string {
  return reviewedAt ? shiftDay(dayKey(reviewedAt), interval) : '';
}

/** A passage is due on its due day, whatever the hour, and every day after. */
export function isDueOn(dueDay: string, now: number): boolean {
  return dayKey(now) >= dueDay;
}

/** The start of a YYYY-MM-DD day, or 0 for ''. */
function startOf(key: string): number {
  if (!key) return 0;
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day).getTime();
}

type Load = {
  /** Minutes to recite the whole recent block, which is done every day. */
  recentMinutes: number;
  /** Minutes to recite the older material once, by tier. */
  old: Record<OldTier, number>;
  /** Share of what is memorized that needs repair. */
  weakShare: number;
  /** How much is memorized, in 15-line units. */
  size: number;
  /** There is still something to memorize or relearn. */
  learning: boolean;
  relearning: boolean;
};

export type Slowed = 'none' | 'halved' | 'paused';

type Allocation = {
  /** Days for all older material to come round once. */
  cycle: number;
  /** Minutes of older review on an active day. */
  oldMinutes: number;
  reviewMinutes: number;
  newMinutes: number;
  slowed: Slowed;
  /** Review alone does not fit in the day, even at the longest cycle. */
  overloaded: boolean;
  /** What the focus and the motives adjust, as this allocation read them. */
  levers: PlanLevers;
  /** The cycle is held above the focus's own by a shorter one being phased in (`rampFloor`). */
  ramped: boolean;
  /**
   * Minutes of the walk's room a day that no cycle up to the longest pays within the day (NEEDED_ROOM): 0 where one
   * pays all of it, where it fits beside older review at the shortest cycle, where there is no firm or settled material,
   * and beside new work (older review has a share of the day). Reckoned, never spent: the day is the same with it or
   * without it. The needed figure reads it (`roomFigure`).
   */
  unpaid: number;
};

/** The focus dial is offered (and read) once there is new work to weigh and at least SLOW_FROM_PAGES memorized. */
function dialOffered(load: Pick<Load, 'learning' | 'size'>): boolean {
  return load.learning && load.size >= SLOW_FROM_PAGES;
}

/** The focus's and the motives' levers for this load (lib/focus). */
// The levers depend only on the settings and whether the dial is offered; the projection asks for them
// several times a week for years ahead with the same settings object, so they are kept per object.
const leversMemo = new WeakMap<PlanSettings, [PlanLevers | null, PlanLevers | null]>();
// The last settings asked about and their pair: a week of the projection asks four times, so the map is passed by.
let leversLastSettings: PlanSettings | null = null;
let leversLastPair: [PlanLevers | null, PlanLevers | null] = [null, null];

function leversFor(load: Pick<Load, 'learning' | 'size'>, settings: PlanSettings): PlanLevers {
  const offered = dialOffered(load);
  if (settings !== leversLastSettings) {
    let pair = leversMemo.get(settings);
    if (!pair) leversMemo.set(settings, (pair = [null, null]));
    leversLastSettings = settings;
    leversLastPair = pair;
  }
  const i = offered ? 1 : 0;
  return (leversLastPair[i] ??= planLevers(settings, offered));
}

/**
 * The most a day's review may take: the focus's share of the day while there is
 * still something to learn (half for the plain plan), else all of it. While new
 * work is paused for repair, all of it too: the time new work would have had
 * goes to review, not to nothing. With `plain` this is the share the cycle is
 * chosen against; without, the share review may flex to on a backlog day, which
 * "Fix my weak spots" may raise (`flexShare`, lib/focus) without moving the cycle.
 */
function reviewCap(load: Load, settings: PlanSettings, plain = false): number {
  const lv = leversFor(load, settings);
  const share = plain ? lv.cycleShare : lv.flexShare;
  return load.learning && slowedOf(load) !== 'paused' ? settings.minutes * share : settings.minutes;
}

/**
 * The shortest cycle allowed on the day of `now` while a shorter cycle chosen
 * with the dial is phased in (`cycleFrom`, CYCLE_EASE_PER_DAY); 0 when none is.
 */
export function rampFloor(settings: Pick<PlanSettings, 'cycleFrom'>, now: number): number {
  const from = settings.cycleFrom;
  if (!from || typeof from !== 'object' || !Number.isFinite(from.cycle) || typeof from.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(from.day)) return 0;
  const days = Math.max(0, calendarDaysBetween(startOf(from.day) + DAY_MS / 2, now));
  return Math.max(0, Math.ceil(from.cycle - CYCLE_EASE_PER_DAY * days - 1e-9));
}

function slowedOf(load: Load): Slowed {
  // Relearning forgotten material is itself repair, so it is never held back.
  if (load.relearning) return 'none';
  // A small base: a share of it is a handful of lines (see SLOW_FROM_PAGES).
  if (load.size < SLOW_FROM_PAGES) return 'none';
  if (load.weakShare > PAUSE_NEW_ABOVE) return 'paused';
  if (load.weakShare > HALVE_NEW_ABOVE) return 'halved';
  return 'none';
}

/**
 * Minutes for new work once review has taken `reviewMinutes`, slowed while too
 * much needs repair, and a notch smaller for "Go at a pace I can keep"
 * (`newShare`, lib/motives). The daily build and the projection both size new
 * work here.
 */
function newMinutesAfter(load: Load, settings: PlanSettings, reviewMinutes: number): number {
  if (!load.learning) return 0;
  const left = Math.max(0, settings.minutes - reviewMinutes) * leversFor(load, settings).newShare;
  const slowed = slowedOf(load);
  return slowed === 'paused' ? 0 : slowed === 'halved' ? left / 2 : left;
}

/**
 * Splits the day's minutes: review first, then whatever is left for new work.
 * The cycle is the shortest in the focus's range (7 to 30 days for the plain
 * plan) that keeps review within its share, and never shorter than `floorCycle`
 * (a shorter cycle being phased in, `rampFloor`).
 */
/** Cycles the ratio table covers; a longer one (never in practice) is worked out directly. */
const RATIO_CYCLES = 128;
const ratioTables = new Map<string, Float64Array[]>();

/**
 * For each older tier, its interval at each cycle from 0 to RATIO_CYCLES − 1 under these levers:
 * exactly what `intervalDays` gives, kept per lever setting (only the caps vary), so `allocate` sums
 * the same numbers in the same order as before.
 */
const ratiosByLevers = new WeakMap<object, Float64Array[]>();

/**
 * A cycle's active days at `days` a week, `Math.max(1, Math.round((cycle * days) / 7))`, for each cycle below
 * RATIO_CYCLES: `allocate` divides by it at every cycle it tries, and the projection allocates each week for years.
 * Kept per `days` (a few values: the set days, times an attendance), exactly the expression's values.
 */
const daysTables = new Map<number, Float64Array>();
let daysLast = NaN;
let daysLastTable: Float64Array = new Float64Array(0);

function activeDaysTable(days: number): Float64Array {
  if (days === daysLast) return daysLastTable;
  let table = daysTables.get(days);
  if (!table) {
    table = new Float64Array(RATIO_CYCLES);
    for (let cycle = 0; cycle < RATIO_CYCLES; cycle++) table[cycle] = Math.max(1, Math.round((cycle * days) / 7));
    daysTables.set(days, table);
  }
  daysLast = days;
  daysLastTable = table;
  return table;
}

/**
 * The share of each older tier that comes round in a week, `Math.min(1, 7 / interval)`, at each cycle below
 * RATIO_CYCLES under these levers (`cycleRatios`' intervals): the projection reads four a week. Kept with the ratios.
 */
const seenTables = new WeakMap<Float64Array[], Float64Array[]>();

function weekShares(levers: Pick<PlanLevers, 'standardMax' | 'firmMax'>): Float64Array[] {
  const ratios = cycleRatios(levers);
  let table = seenTables.get(ratios);
  if (!table) {
    table = ratios.map((row) => {
      const out = new Float64Array(RATIO_CYCLES);
      for (let cycle = 0; cycle < RATIO_CYCLES; cycle++) out[cycle] = Math.min(1, 7 / row[cycle]);
      return out;
    });
    seenTables.set(ratios, table);
  }
  return table;
}

let ratiosLastLevers: object | null = null;
let ratiosLastTable: Float64Array[] = [];

function cycleRatios(levers: Pick<PlanLevers, 'standardMax' | 'firmMax'>): Float64Array[] {
  // The levers objects are kept per settings (`leversFor`), so most asks are found by the object itself (the last one
  // asked about first: the projection asks twice a week with the same levers).
  if (levers === ratiosLastLevers) return ratiosLastTable;
  const known = ratiosByLevers.get(levers);
  if (known) {
    ratiosLastLevers = levers;
    ratiosLastTable = known;
    return known;
  }
  const key = `${levers.standardMax}|${levers.firmMax}`;
  let table = ratioTables.get(key);
  if (!table) {
    table = OLD_TIERS.map((tier) => {
      const row = new Float64Array(RATIO_CYCLES);
      for (let cycle = 0; cycle < RATIO_CYCLES; cycle++) row[cycle] = intervalDays(tier, cycle, levers);
      return row;
    });
    ratioTables.set(key, table);
  }
  ratiosByLevers.set(levers, table);
  ratiosLastLevers = levers;
  ratiosLastTable = table;
  return table;
}

/**
 * True when the search for a cycle would find none under the cap: review is over it at every cycle
 * below `cycleMax`, so the search ends there. Proved without walking it: an interval is never more
 * than the cycle times its tier's factor (`intervalDays` only caps it lower), and a cycle's active
 * days are at most cycle × days / 7 + ½, so a day's older review at any cycle below the longest is
 * at least the sum of each tier's minutes over its factor, spread over the longest cycle's days.
 * That bound is taken a billionth lower, far beyond any rounding in either sum, so whenever this
 * says yes every step of the walk would have said "over". The projection allocates once a week for
 * sixty years; for a learner whose review fills the day, this is most of those weeks.
 */
function overAtEveryCycle(load: Load, cap: number, cycleMax: number, days: number): boolean {
  const { repair, standard, firm, settled } = load.old;
  const atLeast = repair / TIER_FACTOR.repair + standard / TIER_FACTOR.standard + firm / TIER_FACTOR.firm + settled / TIER_FACTOR.settled;
  const perDayAtLeast = (atLeast / ((cycleMax * days) / 7 + 0.5)) * (1 - 1e-9);
  return Number.isFinite(perDayAtLeast) && load.recentMinutes + perDayAtLeast > cap;
}

/**
 * The needed figure counts the walk's room (E42a; owner, 2026-12-09: "Correct the figure only"). `allocate` costs older
 * review as each tier's minutes over its interval, as though every passage were read on its due day. The walk reads
 * firm and settled passages sooner: it takes a resting passage that comes due before it is back (LAP_MARGIN), so on a
 * lap of about a cycle one is read about (LAP_MARGIN − ½) of a cycle early, at most once a lap; and a capped tier's
 * spread is mirrored below its cap (`passageInterval`), so those passages come round more often than the cap. Where the
 * budget sets the cycle, those minutes (the walk's room, `roomRatios`) come out of the walk's pace: it falls behind its
 * lap, standard and repair passages are pulled as pieces, and a passage stepped over at a wrap goes past its deadline
 * (seed 505; U3 at seeds 40 and 47; "steady", ten juz at 30). So where older review may have the whole day (keeping
 * only, or new work paused), the needed figure is the fewest whole minutes at which `allocate`, costing older review
 * with its room, pays the room in full at a cycle no longer than the longest with review within the minutes
 * (`roomFigure`), never below the plain figure (`keepFigure`). It moves what is said only: "minutes needed"
 * (`minutesNeeded`: `planStatus().neededMinutes`, the summary's needed and minimum), the overloaded rule's figure
 * (`overloadedOf`) and whether keeping is what the minutes fall short of (`keepingShort`, the summary's `slipping`).
 * The day is never changed for it: `allocate` reckons the room (`unpaid`) but never spends it, so the plan at any
 * minutes, the cycle, new work's hold (`keepShort`), the overloaded rotation, the projection and the deadlines are the
 * engine's without it, and the day planned at the figure may spend the minutes on a shorter cycle rather than on the
 * room (the figure is advice). Beside new work (older review has a share of the day) the figure is the plain one. False
 * (or `withoutNeededRoom`) is the engine's figures without the room, exactly.
 */
export const NEEDED_ROOM = true;
/** Set only while `withoutNeededRoom` runs. */
let neededRoomWithheld = false;
/**
 * Runs `make` as if `NEEDED_ROOM` were false. Memoised readers (`planStatus`, `summarizePlan`) return what they cached
 * for the same snapshot, so a test passes each a fresh one. Tests only: the app never calls it.
 */
export function withoutNeededRoom<T>(make: () => T): T {
  const was = neededRoomWithheld;
  neededRoomWithheld = true;
  try {
    return make();
  } finally {
    neededRoomWithheld = was;
  }
}

/** The nudges `passageJitter` gives, each once (7919 and 101 are coprime, so passages take them evenly). */
const JITTERS = Array.from({ length: 101 }, (_, k) => (k / 100) * 2 - 1);

/**
 * The walk's room a cycle per minute of a resting tier at `cycle` (NEEDED_ROOM): over the spread of its passages'
 * intervals (`spreadInterval`), the readings a cycle the walk makes, each (LAP_MARGIN − ½) × cycle before the interval
 * and at most one a lap, less the one an interval `allocate` costs. And no more than the walk can take: it takes a
 * resting passage early only when it falls due within the window it looks ahead (LAP_MARGIN laps), so a lap reads at
 * most what falls due within that window, and a tier is read at most LAP_MARGIN times as often as its interval asks.
 * On mostly settled material, whose intervals are long beside the lap, that is the bound (unbounded, the room asked
 * a hafiz for minutes the walk could not spend: 28 a day where 22 to 24 kept everything on time).
 */
function roomRate(tier: 'firm' | 'settled', cycle: number, lv: Pick<PlanLevers, 'standardMax' | 'firmMax'>): number {
  if (cycle < 1) return 0;
  const base = intervalDays(tier, cycle, lv);
  const cap = capOf(tier, lv);
  const early = (LAP_MARGIN - 0.5) * cycle;
  let reads = 0;
  for (const jitter of JITTERS) {
    const interval = spreadInterval(base, cap, jitter);
    reads += 1 / Math.max(cycle, interval - early, interval / LAP_MARGIN);
  }
  return Math.max(0, cycle * (reads / JITTERS.length - 1 / base));
}

const roomTables = new Map<string, Float64Array[]>();
const roomByLevers = new WeakMap<object, Float64Array[]>();

/** `roomRate` for firm and settled at each cycle below RATIO_CYCLES, kept per lever setting as `cycleRatios` is. */
function roomRatios(levers: Pick<PlanLevers, 'standardMax' | 'firmMax'>): Float64Array[] {
  const known = roomByLevers.get(levers);
  if (known) return known;
  const key = `${levers.standardMax}|${levers.firmMax}`;
  let table = roomTables.get(key);
  if (!table) {
    table = (['firm', 'settled'] as const).map((tier) => {
      const row = new Float64Array(RATIO_CYCLES);
      for (let cycle = 0; cycle < RATIO_CYCLES; cycle++) row[cycle] = roomRate(tier, cycle, levers);
      return row;
    });
    roomTables.set(key, table);
  }
  roomByLevers.set(levers, table);
  return table;
}

/** The walk's room a cycle for this much firm and settled material at `cycle`. */
function roomPerCycle(firm: number, settled: number, cycle: number, levers: Pick<PlanLevers, 'standardMax' | 'firmMax'>): number {
  if (cycle >= RATIO_CYCLES) return firm * roomRate('firm', cycle, levers) + settled * roomRate('settled', cycle, levers);
  const [rFirm, rSettled] = roomRatios(levers);
  return firm * rFirm[cycle] + settled * rSettled[cycle];
}

function allocate(load: Load, settings: PlanSettings, floorCycle = 0, recitedDays?: number): Allocation {
  // `recitedDays`: days a week actually recited (active days × attendance, lib/attendance): the projection's
  // `Pace.attendance`, or the day's plan's `Agenda.attendance` (audit M2, `scheduleOf`).
  const days = recitedDays ?? activeDays(settings);
  const budget = settings.minutes;
  const levers = leversFor(load, settings);
  const cap = reviewCap(load, settings, true);
  // Each passage's share of a cycle is its minutes over its interval in cycles, so
  // settled material costs a quarter of what it would on the plain cycle. The ratios are read
  // from a table (`cycleRatios`): the projection allocates once a week for years ahead, and
  // working the intervals out each time was most of what a plan's status cost.
  const intervals = cycleRatios(levers);
  // The tiers in order, as numbers: a tier with no minutes adds exactly nothing, so it is left out of the sum.
  const { repair, standard, firm, settled } = load.old;
  const iRepair = intervals[0];
  const iStandard = intervals[1];
  const iFirm = intervals[2];
  const iSettled = intervals[3];
  const perCycle = (cycle: number) => {
    if (cycle >= RATIO_CYCLES) return OLD_TIERS.reduce((sum, tier) => sum + (load.old[tier] * cycle) / intervalDays(tier, cycle, levers), 0);
    let sum = 0;
    if (repair !== 0) sum += (repair * cycle) / iRepair[cycle];
    if (standard !== 0) sum += (standard * cycle) / iStandard[cycle];
    if (firm !== 0) sum += (firm * cycle) / iFirm[cycle];
    if (settled !== 0) sum += (settled * cycle) / iSettled[cycle];
    return sum;
  };
  // A cycle's active days (`Math.max(1, Math.round((cycle * days) / 7))`), from a table kept per `days`.
  const spread = activeDaysTable(days);
  const daysIn = (cycle: number) => (cycle < RATIO_CYCLES ? spread[cycle] : Math.max(1, Math.round((cycle * days) / 7)));
  const perDay = (cycle: number) => perCycle(cycle) / daysIn(cycle);
  let cycle = levers.cycleMin;
  // Older review never adds negative minutes: when the recent block alone is over the cap, no cycle
  // brings the day under it, and the search would only walk to the longest.
  if (load.recentMinutes > cap) cycle = Math.max(cycle, levers.cycleMax);
  else if (overAtEveryCycle(load, cap, levers.cycleMax, days)) cycle = Math.max(cycle, levers.cycleMax);
  else while (cycle < levers.cycleMax && load.recentMinutes + perDay(cycle) > cap) cycle++;
  const floorRounded = Math.round(floorCycle);
  const ramped = floorRounded > cycle;
  // The walk's room (NEEDED_ROOM), reckoned for the needed figure and never spent: of the cycles from here on at which
  // older review fits the cap, what the one that pays most of the room leaves unpaid (the shortest of equals; 0 where
  // one pays all of it, or where the room fits beside older review at the shortest cycle), and all of it where older
  // review is over the cap at every cycle. Only where older review may have the whole day: keeping only, or new work
  // paused (`reviewCap` gives it the day). Asked of the load, not of the cap against the budget: at 0 minutes the two
  // are equal for every reciter, and a learner was asked there for a minute that `keepFigure`, 0, does not ask (the
  // review of the advice-only figure, finding 4).
  let unpaid = 0;
  if (NEEDED_ROOM && !neededRoomWithheld && (!load.learning || slowedOf(load) === 'paused') && (firm !== 0 || settled !== 0)) {
    const roomDay = (at: number) => roomPerCycle(firm, settled, at, levers) / daysIn(at);
    if (load.recentMinutes + perDay(cycle) > cap) unpaid = roomDay(cycle);
    else if (load.recentMinutes + perDay(levers.cycleMin) + roomDay(levers.cycleMin) > cap) {
      unpaid = Infinity;
      for (let at = cycle; at <= levers.cycleMax && unpaid > 0; at++) {
        const old = load.recentMinutes + perDay(at);
        if (old > cap) continue;
        const short = Math.max(0, old + roomDay(at) - cap);
        if (short < unpaid - EPS) unpaid = short;
      }
    }
  }
  cycle = Math.max(cycle, floorRounded);
  // "Keep it strong": while there is new work, older review a notch longer each day (`oldBoost`), up
  // to the focus's share of the day. The walk simply comes round sooner than its intervals need. The
  // projection allocates here too, so the finish date moves with it.
  const plainOld = perDay(cycle);
  const oldMinutes =
    load.learning && levers.oldBoost > 1 ? Math.max(plainOld, Math.min(plainOld * levers.oldBoost, reviewCap(load, settings) - load.recentMinutes)) : plainOld;
  const reviewMinutes = load.recentMinutes + oldMinutes;
  const newMinutes = newMinutesAfter(load, settings, reviewMinutes);
  return { cycle, oldMinutes, reviewMinutes, newMinutes, slowed: slowedOf(load), overloaded: reviewMinutes > budget + OVERLOAD_SLACK, levers, ramped, unpaid };
}

function loadOf(found: Survey, settings: PlanSettings): Load {
  let recentMinutes = 0;
  let youngMinutes = 0;
  const old: Record<OldTier, number> = { repair: 0, standard: 0, firm: 0, settled: 0 };
  let total = 0;
  let weak = 0;
  for (const passage of found.passages) {
    if (passage.tier === 'recent') recentMinutes += passage.minutes;
    else if (passage.young) youngMinutes += passage.minutes;
    // A softened passage comes back at SOFTENED_SHARE of its standard interval (`softenedInterval`): costed so.
    else if (passage.softened && passage.tier === 'standard') old.standard += passage.minutes / SOFTENED_SHARE;
    else old[passage.tier] += passage.minutes;
    total += passage.size;
    if (passage.strength < REPAIR_BELOW) weak += passage.size;
  }
  const learning = found.freshLines + found.relearnLines > 0.01;
  // Young material is recited every `youngEvery` days: its daily share is in the recent minutes.
  if (youngMinutes) recentMinutes += youngMinutes / leversFor({ learning, size: total }, settings).youngEvery;
  return {
    recentMinutes,
    old,
    weakShare: total ? weak / total : 0,
    size: total,
    learning,
    relearning: found.relearnLines > 0.01,
  };
}

function lineMinutes(settings: PlanSettings, relearning: boolean): number {
  return relearning ? RELEARN_LINE_MINUTES * (settings.speed.relearn ?? settings.speed.fresh) : NEW_LINE_MINUTES * settings.speed.fresh;
}

/** What a recitation is measured against, by kind of work: review, new lines, relearning. */
export type PaceKind = 'review' | 'fresh' | 'relearn';

/**
 * What a task asks for at the assumed speeds (speed 1): its lines and minutes
 * of review, new lines and relearning, costed as the plan costs them (review
 * by each passage's strength now, a long ayah's part as its share of the ayah).
 * The pace model compares a timed recitation with this, so a measured pace is
 * always against the same assumptions the plan multiplies.
 */
export function assumedCost(task: Task, snapshot: Snapshot, now: number): Record<PaceKind, { lines: number; minutes: number }> {
  const out: Record<PaceKind, { lines: number; minutes: number }> = {
    review: { lines: 0, minutes: 0 },
    fresh: { lines: 0, minutes: 0 },
    relearn: { lines: 0, minutes: 0 },
  };
  if (task.kind === 'new') {
    const share = task.part ? 1 / Math.max(1, task.part.of) : 1;
    const thenIds = new Set<number>();
    for (const r of task.then?.ranges ?? []) for (let id = r.start; id <= r.end; id++) thenIds.add(id);
    for (const r of mergeRanges(task.ranges)) {
      for (let id = r.start; id <= r.end; id++) {
        const relearn = !!task.relearn && !thenIds.has(id);
        out[relearn ? 'relearn' : 'fresh'].lines += AYAH_LINES[id] * share;
      }
    }
    out.fresh.minutes = out.fresh.lines * NEW_LINE_MINUTES;
    out.relearn.minutes = out.relearn.lines * RELEARN_LINE_MINUTES;
    return out;
  }
  // Review: each passage costed by its strength as the survey reckons it (memorized ayahs, decayed to now).
  const strengthOf = new Map<number, number>();
  for (const r of mergeRanges(task.ranges)) {
    for (let id = r.start; id <= r.end; id++) {
      if (snapshot.state[id] !== AyahState.Memorized) continue;
      const passage = passageOfAyah(id);
      let strength = strengthOf.get(passage);
      if (strength === undefined) {
        const { start, end } = passageRange(passage);
        let sum = 0;
        let count = 0;
        for (let a = start; a <= end; a++) {
          if (snapshot.state[a] !== AyahState.Memorized) continue;
          sum += effectiveStrength(snapshot.strength[a], snapshot.reviewedAt[a], now, snapshot.recall?.[a] ?? 1);
          count++;
        }
        strength = count ? sum / count : 0;
        strengthOf.set(passage, strength);
      }
      out.review.lines += AYAH_LINES[id];
      out.review.minutes += (AYAH_LINES[id] * (strength >= STRONG_FROM ? STRONG_PAGE_MINUTES : SHAKY_PAGE_MINUTES)) / LINES_PER_PAGE;
    }
  }
  return out;
}

/** True when `id` is the last ayah of a ruku' (and so also when it ends a surah). */
function endsPassage(id: number): boolean {
  return passageRange(passageOfAyah(id)).end === id;
}

/**
 * How a new portion ended: at a ruku' end within reach ('section'), at the ayah
 * that reached its size or the last that fits before its ceiling ('reach'),
 * finishing a surah's last one or two ayahs ('surah'), or with everything left
 * to learn ('rest').
 */
export type PortionEnd = 'section' | 'reach' | 'surah' | 'rest';

/** What `nextPortion` chose. `cutShort`: it ends inside a short surah, which could be neither finished nor left for tomorrow (see SHORT_OVER_MAX). */
type Portion = { ranges: AyahRange[]; end: PortionEnd; long: boolean; cutShort: boolean };

/**
 * True when ayah `id` is one the reciter still has to memorize (or relearn), and is not set aside.
 * `dated`: ayahs of unmet dated goals, which are to be learned whatever the overall goal says.
 */
function wantedFor(snapshot: Snapshot, settings: PlanSettings, relearning: boolean, mask: Uint8Array | null, dated: Uint8Array | null = null) {
  const goalJuz = new Set(settings.goalJuz);
  return (id: number) =>
    !mask?.[id] &&
    (relearning
      ? snapshot.state[id] === AyahState.Memorizing
      : snapshot.state[id] === AyahState.NotStarted && (inGoal(settings, goalJuz, id) || !!dated?.[id]));
}

/** What the reciter's progress and choices add to the order of new lines (lib/order): begun surahs, and "Later". */
function steerOf(snapshot: Snapshot, settings: PlanSettings, fresh: (id: number) => boolean, later: readonly number[] | undefined): Steer {
  return { begun: begunSurahs(snapshot, fresh, orderKeyOf(settings)), ...(later?.length ? { later } : {}) };
}

/**
 * The next ayahs to learn, about `lines` long (see NEW_END_UNDER) and never
 * past `ceiling` lines (see NEW_OVER_MAX). Forgotten material is relearned
 * before anything new, and in mushaf order whatever the reciter's direction:
 * it is material they once held, coming back in the order their review reads
 * it, so a forgotten Juz 3 starts at Al-Baqarah 253, not at Ali 'Imran 1
 * (the direction orders whole surahs, and a juz may begin inside one). New lines
 * follow `learningOrder` (lib/goals): the material of dated goals first, the
 * nearest day first, then the surahs in the reciter's direction. The end moves to a ruku' end when one is within reach;
 * otherwise a short surah is finished rather than left with a tail of one or
 * two ayahs, and a short surah is taken whole or not begun (SHORT_OVER_MAX; `room`
 * is the most lines the day can hold). Always whole ayahs: a first ayah longer than the ceiling is taken alone.
 */
function nextPortion(
  snapshot: Snapshot,
  settings: PlanSettings,
  lines: number,
  ceiling: number,
  relearning: boolean,
  mask: Uint8Array | null,
  room: number = ceiling,
  goals?: DatedGoal[],
  later?: readonly number[],
): Portion {
  const wanted = wantedFor(snapshot, settings, relearning, mask, goalMask(goals));
  const order = relearning ? learningOrder('start', undefined) : learningOrder(orderKeyOf(settings), goals, steerOf(snapshot, settings, wanted, later));
  // With dated goals an ayah can be in the order twice (its goal, then its surah): the first time counts.
  const once = order.length > surahs.length ? new Set<number>() : null;
  // Wanted ayahs in learning order, with the running size after each, as far as the latest end allowed.
  const taken: { id: number; amount: number }[] = [];
  let amount = 0;
  let plainEnd = -1;
  let tailTaken = false;
  scan: for (const { start, end } of order) {
    for (let id = start; id <= end; id++) {
      if (!wanted(id) || once?.has(id)) continue;
      if (amount >= lines && plainEnd < 0) {
        // Where the size alone would stop, finishing a tail of one or two ayahs that closes the surah.
        plainEnd = taken.length - 1;
        let tail = 0;
        let tailLines = 0;
        for (let rest = id; rest <= end && wanted(rest); rest++) {
          tail++;
          tailLines += AYAH_LINES[rest];
        }
        const closes = id + tail > end;
        const touching = id > start && taken[plainEnd].id === id - 1;
        if (touching && closes && tail <= 2 && amount + tailLines <= ceiling + EPS) {
          for (let rest = id; rest <= end; rest++) {
            amount += AYAH_LINES[rest];
            taken.push({ id: rest, amount });
            once?.add(rest);
          }
          plainEnd = taken.length - 1;
          tailTaken = true;
          break scan;
        }
      }
      if (amount >= lines * (1 + NEW_END_OVER)) break scan;
      // Never past the ceiling, unless this is the first ayah: then it is taken whole, alone.
      if (taken.length > 0 && amount + AYAH_LINES[id] > ceiling + EPS) {
        if (plainEnd < 0) plainEnd = taken.length - 1;
        break scan;
      }
      amount += AYAH_LINES[id];
      taken.push({ id, amount });
      once?.add(id);
    }
  }
  if (taken.length === 0) return { ranges: [], end: 'rest', long: false, cutShort: false };
  const reached = plainEnd >= 0;
  if (plainEnd < 0) plainEnd = taken.length - 1;

  // A ruku' end within reach, nearest the size, wins over the plain end.
  let best = -1;
  for (let i = 0; i < taken.length; i++) {
    const { id, amount: at } = taken[i];
    if (at < lines * (1 - NEW_END_UNDER) || at > lines * (1 + NEW_END_OVER) || at > ceiling + EPS) continue;
    if (!endsPassage(id)) continue;
    if (best < 0 || Math.abs(at - lines) < Math.abs(taken[best].amount - lines)) best = i;
  }
  let cut = best >= 0 ? best : plainEnd;
  let how: PortionEnd = best >= 0 ? 'section' : !reached ? 'rest' : tailTaken && cut === taken.length - 1 ? 'surah' : 'reach';
  let chosen = taken.slice(0, cut + 1);
  let limit = ceiling;
  let cutShort = false;

  // A short surah is learned whole: finish it if the day can hold it, else stop before it, else (only then) divide it.
  const lastSurah = surahOfAyah(taken[cut].id).n;
  if (SHORT.has(lastSurah)) {
    const { start, end } = surahRange(lastSurah);
    const rest: { id: number; amount: number }[] = [];
    let total = taken[cut].amount;
    for (let id = taken[cut].id + 1; id <= end; id++) {
      if (!wanted(id)) continue;
      total += AYAH_LINES[id];
      rest.push({ id, amount: total });
    }
    if (rest.length > 0) {
      const most = Math.min(lines * (1 + SHORT_OVER_MAX), Math.max(room, ceiling));
      let before = cut;
      while (before >= 0 && taken[before].id >= start && taken[before].id <= end) before--;
      if (total <= most + EPS) {
        chosen = [...chosen, ...rest];
        limit = Math.max(limit, most);
        how = 'surah';
      } else if (before >= 0 && taken[before].amount >= lines * SHORT_FLOOR - EPS && total - taken[before].amount <= most + EPS) {
        cut = before;
        chosen = taken.slice(0, cut + 1);
        how = 'surah';
      } else {
        cutShort = true;
      }
    }
  }

  // In the order learned, never joined across a surah's end (lib/coverage).
  const ranges = runsOf(chosen.map((c) => c.id), true);
  return { ranges, end: how, long: chosen[chosen.length - 1].amount > limit + EPS, cutShort };
}

/** Size of the ranges in lines. */
function linesIn(ranges: AyahRange[]): number {
  let lines = 0;
  for (const { start, end } of ranges) {
    for (let id = start; id <= end; id++) lines += AYAH_LINES[id];
  }
  return lines;
}

/**
 * A new portion's title, in the order it is learned: "Al-Mulk 1–14", or across
 * surahs "An-Nas to Al-Falaq" (backward when learning from the end). A surah
 * only begun or only finished keeps its ayah ("Al-Falaq 3 to Al-Ikhlas 2"):
 * a bare surah name always means all of it.
 */
export function portionTitle(ranges: AyahRange[]): string {
  if (ranges.length === 1) return titleOf(ranges[0]);
  const first = ayahRef(ranges[0].start);
  const last = ayahRef(ranges[ranges.length - 1].end);
  if (first.surah.n === last.surah.n) return titleOfRanges(ranges);
  // Stretches apart in the mushaf (lines tried again in one surah, then the order's next surah elsewhere): each
  // is named. "X to Y" is only for surahs that run on from each other, forward or back.
  const merged = mergeRanges(ranges);
  if (merged.length > 1 && merged.some((r, i) => i > 0 && surahOfAyah(r.start).n - surahOfAyah(merged[i - 1].end).n > 1)) {
    // In the order learned: each run of ranges that touch (forward or back) is one name.
    const groups: AyahRange[][] = [];
    for (const r of ranges) {
      const group = groups[groups.length - 1];
      const near = group?.some((g) => Math.abs(surahOfAyah(g.start).n - surahOfAyah(r.start).n) <= 1);
      if (near) group.push(r);
      else groups.push([r]);
    }
    return groups.map((g) => titleOfRanges(g)).join(', then ');
  }
  // All of surah `n` is in the portion.
  const whole = (n: number) => {
    const { start, end } = surahRange(n);
    let count = 0;
    for (const r of ranges) count += Math.max(0, Math.min(end, r.end) - Math.max(start, r.start) + 1);
    return count === end - start + 1;
  };
  const from = whole(first.surah.n) ? first.surah.en : `${first.surah.en} ${first.ayah}`;
  const to = whole(last.surah.n) ? last.surah.en : `${last.surah.en} ${last.ayah}`;
  return `${from} to ${to}`;
}

/**
 * The new lines after a relearning, as the task's title ends: "15–18" when
 * they go on in the surah the relearning ended in ("Al-Mursalat 1–14, then
 * 15–18"), so one surah is named once; else their own title.
 */
export function thenTail(portion: AyahRange[], then: { title: string; ranges: AyahRange[] }): string {
  const surah = surahOfAyah(portion[portion.length - 1].end);
  const next = then.ranges[0];
  const inside = surahOfAyah(next.start).n === surah.n && surahOfAyah(then.ranges[then.ranges.length - 1].end).n === surah.n;
  return inside && then.title.startsWith(`${surah.en} `) && /^\d/.test(then.title.slice(surah.en.length + 1)) ? then.title.slice(surah.en.length + 1) : then.title;
}

/**
 * Why a passage is in the day's old review: next in the walk ('walk'), pulled
 * forward because the walk would reach it too late ('overdue'), or back early
 * from being set aside ('returned'), or slipping and read with the piece it
 * runs on from rather than as its own rescue ('rescue'). The older values are
 * kept for reasons read from plans saved before the walk.
 */
export type Chosen = 'walk' | 'overdue' | 'returned' | 'rescue' | 'check' | 'assigned' | 'due' | 'neighbour' | 'early';

/** What `compose` decided and why, for `explainPlan`. Filled only when asked for. */
export type PlanTrace = {
  /** Older review was a trifle (OLD_TRIFLE_MINUTES) that waits: the stretch the walk reads first next time. Absent otherwise. */
  trifle?: { passage: number; ranges: AyahRange[] };
  old?: {
    /** Each chosen passage and why. */
    chosen: Map<number, Chosen>;
    /** The day's minutes for older review, at the reciter's pace. */
    limit: number;
    minutes: number;
    /** Where today's walk began, and whether that continues a review already recited (a saved walk position). */
    begin: number;
    resumed: boolean;
    /** Passages inside the run's stretch that it stepped over: resting, or set aside. */
    stepped: number[];
    /** The run ends part-way through a passage; the rest comes next time. */
    continues: boolean;
    /** The saved walk position the day began from (null before any old review was recited). */
    from: number | null;
    /** Nothing was left to take after the saved position, so the walk began a new round from the start. */
    restarted: boolean;
    /** The run went past the last memorized passage and on from the first. */
    wrapped: boolean;
    /** Minutes of the task pulled forward (overdue or back early) rather than walked. */
    pulledMinutes: number;
    /** Of those, what the second pull pass took: of minutes the run left unused, beyond the pieces' share (E42b), and of the day's minutes left unused, late material in the first pass's reach (E46). */
    leftoverMinutes: number;
    /** The passages the second pull pass took (E42b, E46): each past its deadline. */
    leftoverPassages: number[];
    /** The run's own minutes (older review less its pieces, rescue and checks; more when late material it reaches is paid first). */
    runLimit: number;
    /** Minutes past `runLimit` a surah owed today may take to be finished (walkWhole's `over`; 0 when the run is not by whole surahs). */
    runAllowance: number;
    /** Minutes one- or two-ayah tails took past their piece's room today (E11, `finishesTail`): the run paid them. */
    tailMinutes: number;
    /** Minutes late pieces took from new work's time (`spare`): beyond older review's own minutes, by design. */
    spareMinutes: number;
    /** The day is overloaded (allocate's `overloaded`, H1): the rotation sized to the minutes there are, pieces held to their quarter. */
    overloaded: boolean;
    /** Something memorized was past its deadline today, so review was paid first. */
    late: boolean;
    /** The walk's estimated lap, in calendar days (see LAP_MARGIN). */
    lap: number;
    /** The run read whole surahs (walkWhole): nothing late and not overloaded. */
    whole: boolean;
  };
  new?: {
    /** Lines the day leaves for new work, and minutes a line at the reciter's pace. */
    lines: number;
    perLine: number;
    end: PortionEnd;
    /** The most lines the day could hold: what it has left plus its allowance. */
    room: number;
    /** The portion (or the new lines after a relearning) ends inside a short surah it could neither finish nor leave (SHORT_OVER_MAX). */
    cutShort: boolean;
    relearning: boolean;
    /** The lines were tried before and not learned (see `Task.retry`). */
    retry: boolean;
  };
  slowed: Slowed;
  /** Share (0 to 1) of what is memorized that needs repair. */
  weakShare: number;
  /** New work had time today but was held: late review did not all fit. */
  newHeld?: boolean;
};

type Scheduled = PassageInfo & {
  /** Calendar days between reviews. */
  interval: number;
  /** The calendar day the passage next comes due, '' when it has never been reviewed. */
  dueDay: string;
};

/** A passage known by heart: when its yearly check comes, and what it costs. */
type HeartScheduled = { item: HeartItem; passage: number; dueDay: string; interval: number; recorded: number; perLine: number };

type Schedule = { found: Survey; load: Load; split: Allocation; passages: Scheduled[]; checks: HeartScheduled[] };

/** The first active day after the day of `time`, or '' when it is 0. */
function nextActiveDayAfter(settings: PlanSettings, time: number): string {
  if (!time) return '';
  let key = shiftDay(dayKey(time), 1);
  for (let i = 0; i < 7 && settings.days[weekdayOf(key)] === false; i++) key = shiftDay(key, 1);
  return key;
}

/**
 * Survey, split the day, and give every memorized passage its interval and due
 * time; and each passage known by heart its yearly check (it is out of the
 * survey, so it costs nothing in the cycle, the lap or any minutes figure).
 */
const scheduleMemo: Memo<Snapshot, Schedule> = new WeakMap();
const NO_HEART_ITEMS: HeartItem[] = [];

/**
 * `scheduleOfFresh`, once per snapshot and inputs: a day's plan, its trace (`explained`), its outlook and its status
 * all ask it of the same snapshot, and with a passage surveyed by stretches (E8) a record each, it is worth keeping.
 * Its result is shared: never mutated (CLAUDE.md, engine results).
 */
function scheduleOf(snapshot: Snapshot, settings: PlanSettings, now: number, masks: Masks = NO_MASKS, heart: HeartItem[] = NO_HEART_ITEMS, attended = 1): Schedule {
  return remembered(scheduleMemo, snapshot, [settings, now, masks, heart, attended, weakStretchesWithheld], () => scheduleOfFresh(snapshot, settings, now, masks, heart, attended));
}

/**
 * The survey's record with its interval and due day: `{ ...p, interval, dueDay }` written out (the same fields in the
 * same order, `span` only where the survey set it). Every day's plan makes one for each record (over nine hundred at
 * thirty juz surveyed by stretches), and a literal is one allocation where the spread copies field by field.
 */
function scheduled(p: PassageInfo, interval: number, dueDay: string): Scheduled {
  const { passage, strength, recorded, tier, reviewedAt, recent, young, softened, share, size, perLine, minutes, span } = p;
  return span
    ? { passage, strength, recorded, tier, reviewedAt, recent, young, softened, share, size, perLine, minutes, span, interval, dueDay }
    : { passage, strength, recorded, tier, reviewedAt, recent, young, softened, share, size, perLine, minutes, interval, dueDay };
}

function scheduleOfFresh(snapshot: Snapshot, settings: PlanSettings, now: number, masks: Masks, heart: HeartItem[], attended: number): Schedule {
  const found = survey(snapshot, settings, now, masks);
  const load = loadOf(found, settings);
  // Missed days (audit M2, `Agenda.attendance`): the cycle is found for the days really recited, so
  // with fewer of them it lengthens (and the intervals and the day's older review with it) and new work
  // gets less. Whether the day is overloaded (the H1 rotation) is still asked of the set days: missed
  // days alone never switch to it, where rescue's smaller share left the weakest material later.
  let split = allocate(load, settings, rampFloor(settings, now), attended < 1 ? activeDays(settings) * attended : undefined);
  if (attended < 1) split = { ...split, overloaded: allocate(load, settings, rampFloor(settings, now)).overloaded };
  // Records of one passage (E8 stretches) often share a tier, and many share a review day: worked out once each.
  let last: { passage: number; tier: ReviewTier; soft: boolean; interval: number } | null = null;
  const dueDays = new Map<number, string>();
  const intervalOf = intervalsAt(split.cycle, split.levers);
  const passages = found.passages.map((p): Scheduled => {
    const soft = p.softened && p.tier === 'standard';
    const interval =
      last && last.passage === p.passage && last.tier === p.tier && last.soft === soft && !p.young ? last.interval : intervalOf(p.tier, p.passage, p.young, soft);
    last = { passage: p.passage, tier: p.tier, soft, interval };
    let dueDay: string;
    if (p.tier === 'recent') dueDay = nextActiveDayAfter(settings, p.reviewedAt);
    else {
      const key = p.reviewedAt * 1000 + interval;
      const known = dueDays.get(key);
      dueDay = known ?? dueDayOf(p.reviewedAt, interval);
      if (known === undefined) dueDays.set(key, dueDay);
    }
    // A review stamped after the planning day (`planningView`): its age is unknown, so it is due today, not late, until a
    // review with a true time replaces the stamp (E3, C5).
    if (snapshot.unknownAge && dueDay > dayKey(now)) {
      const { start, end } = p.span ?? passageRange(p.passage);
      for (let id = start; id <= end; id++) {
        if (snapshot.unknownAge[id]) {
          dueDay = dayKey(now);
          break;
        }
      }
    }
    return scheduled(p, interval, dueDay);
  });
  // Young passages of one surah share one due phase (E14, D-A): each comes due on the surah's earliest young due
  // day, never later than its own, so the recent task reads the surah without holes when every rating is Solid.
  const youngDue = new Map<number, string>();
  for (const p of passages) {
    if (!p.young || !p.dueDay) continue;
    const n = surahOfAyah(passageRange(p.passage).start).n;
    const d = youngDue.get(n);
    if (d === undefined || p.dueDay < d) youngDue.set(n, p.dueDay);
  }
  if (youngDue.size) {
    for (let i = 0; i < passages.length; i++) {
      const p = passages[i];
      if (!p.young || !p.dueDay) continue;
      const d = youngDue.get(surahOfAyah(passageRange(p.passage).start).n)!;
      if (d < p.dueDay) passages[i] = { ...p, dueDay: d };
    }
  }
  const checks = heart.map((item): HeartScheduled => {
    let sum = 0;
    let count = 0;
    for (const r of item.ranges) {
      for (let id = r.start; id <= r.end; id++) {
        if (snapshot.state[id] !== AyahState.Memorized) continue;
        sum += snapshot.strength[id];
        count++;
      }
    }
    // Held as known: costed at the pace of material known well.
    return { item, passage: item.passage, dueDay: checkDayOf(item, snapshot), interval: checkIntervalOf(item.passage), recorded: count ? sum / count : 0, perLine: perLineOf(1, settings) };
  });
  return { found, load, split, passages, checks };
}

/** Firm and settled passages rest until they are due; the walk steps over them. */
function resting(p: Scheduled, now: number): boolean {
  return (p.tier === 'firm' || p.tier === 'settled') && !isDueOn(p.dueDay, now);
}

/** How far through its interval a passage is, in calendar days: 1 is due today, above 1 overdue. */
function dueness(p: Scheduled, now: number): number {
  return p.reviewedAt ? calendarDaysBetween(p.reviewedAt, now) / p.interval : Infinity;
}

export type PassageOutlook = {
  passage: number;
  range: AyahRange;
  /** Effective strength now. */
  strength: number;
  tier: ReviewTier;
  /** Calendar days between reviews; 1 for recent passages. */
  intervalDays: number;
  /** The calendar day the passage next comes due ('' if never reviewed); due from that day on, whatever the hour. */
  dueDay: string;
  /** The start of `dueDay`, for showing as a date. 0 when never reviewed. */
  dueAt: number;
  /**
   * Known by heart (lib/heart): out of ordinary review; `dueDay` is its yearly
   * check, `intervalDays` about a year (BY_HEART_CHECK_DAYS), `strength` its recorded
   * strength (never decayed), `tier` 'settled'.
   */
  byHeart?: true;
  /** Memorized RECENT_DAYS to YOUNG_DAYS ago: back every YOUNG_EVERY days in the recent task, not the walk. */
  young?: true;
};

/** A by-heart passage as the outlook gives it (see `PassageOutlook.byHeart`). */
const heartOutlook = (c: HeartScheduled): PassageOutlook => ({
  passage: c.passage,
  range: passageRange(c.passage),
  strength: Math.max(c.recorded, 0.9),
  tier: 'settled',
  intervalDays: c.interval,
  dueDay: c.dueDay,
  dueAt: startOf(c.dueDay),
  byHeart: true,
});

/**
 * Every memorized passage with how it is being reviewed and when it comes back,
 * as the plan sees it, in passage order. Set-aside ayahs are left out; a passage
 * known by heart is listed with its yearly check (`byHeart`).
 */
export function passageOutlook(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda = NO_AGENDA): PassageOutlook[] {
  [snapshot, now] = planningView(snapshot, now);
  const { passages, checks } = scheduleOf(snapshot, settings, now, masksOf(agenda, now), agenda.byHeart?.items, attendedOf(agenda));
  // One row per record: a passage mixing weak and held material is a row per stretch (E8, U4), in mushaf order.
  const dueAtOf = dueAtsOf();
  const out: PassageOutlook[] = passages.map((p) => ({
    passage: p.passage,
    range: p.span ?? passageRange(p.passage),
    strength: p.strength,
    tier: p.tier,
    intervalDays: p.interval,
    dueDay: p.dueDay,
    dueAt: dueAtOf(p.dueDay),
    ...(p.young ? { young: true as const } : {}),
  }));
  if (!checks.length) return out;
  // A passage partly by heart keeps its ordinary entry for the rest.
  const listed = new Set(out.map((o) => o.passage));
  return [...out, ...checks.filter((c) => !listed.has(c.passage)).map(heartOutlook)].sort((a, b) => a.range.start - b.range.start);
}

/**
 * The outlook's rows by passage, one each: a passage surveyed by stretches (`PassageOutlook.range` narrower than the
 * passage) is represented by the stretch that needs attention if one does (`rowFirst`: needing repair, then past its
 * deadline), else the one that comes back first, so an answer read from one row never reads a weak or late stretch as
 * held. What a screen says of a passage reads all its rows (lib/health `standingsOf`: its weakest row's health, its
 * row due first's date); for an ayah's own row, `outlookAt`.
 */
export function outlookByPassage(rows: readonly PassageOutlook[], now: number): Map<number, PassageOutlook> {
  const out = new Map<number, PassageOutlook>();
  for (const o of rows) {
    const was = out.get(o.passage);
    if (!was || rowFirst(o, was, now)) out.set(o.passage, o);
  }
  return out;
}

/** `startOf` of each due day, worked out once per call (outlook rows by the hundred share a few dozen due days). */
function dueAtsOf(): (day: string) => number {
  const known = new Map<string, number>();
  return (day) => {
    let at = known.get(day);
    if (at === undefined) known.set(day, (at = startOf(day)));
    return at;
  };
}

/**
 * Whether an outlook row has waited past its deadline (`deadlineDays`; recent, young and by heart material never is):
 * the late half of the one attention rule (lib/health `attentionIn`, D-F), kept here so the plan's own readers rank by it.
 */
export function rowLate(p: Pick<PassageOutlook, 'byHeart' | 'dueAt' | 'tier' | 'young' | 'intervalDays'>, now: number): boolean {
  if (p.byHeart || !p.dueAt || p.tier === 'recent' || p.young) return false;
  return calendarDaysBetween(p.dueAt, now) > deadlineDays(p.tier, p.intervalDays) - p.intervalDays;
}

type RankedRow = Pick<PassageOutlook, 'byHeart' | 'dueAt' | 'dueDay' | 'tier' | 'young' | 'intervalDays'>;
const tierRank = (t: ReviewTier) => (t === 'recent' ? -1 : TIER_INDEX[t]);
/** Needing repair 0, past its deadline 1, else 2: the one attention rule's order (lib/health `attentionIn`). */
const attentionRank = (o: RankedRow, now: number) => (o.byHeart ? 2 : o.tier === 'repair' ? 0 : rowLate(o, now) ? 1 : 2);
/**
 * Whether row `a` speaks for its passage before row `b` (of a passage surveyed by stretches, E8): a stretch needing
 * attention first (the one attention rule, lib/health `attentionIn`: a passage with a slipping or late stretch needs
 * attention however its other stretches stand), slipping before late; then the one due first; on the same day the
 * weaker tier. A stretch due first is not always the late one (a settled stretch waits longer past its due day than a
 * standard one may: sixth review of E8).
 */
export function rowFirst(a: RankedRow, b: RankedRow, now: number): boolean {
  const ra = attentionRank(a, now);
  const rb = attentionRank(b, now);
  if (ra !== rb) return ra < rb;
  return rowDueFirst(a, b);
}

/**
 * Whether row `a` comes back before row `b`: the earlier due day, on the same day the weaker tier (`rowFirst` once
 * attention is set apart). When a passage surveyed by stretches is said to come back, it is its row due first's day.
 */
export function rowDueFirst(a: Pick<PassageOutlook, 'dueDay' | 'tier'>, b: Pick<PassageOutlook, 'dueDay' | 'tier'>): boolean {
  return a.dueDay < b.dueDay || (a.dueDay === b.dueDay && tierRank(a.tier) < tierRank(b.tier));
}

/** The outlook row holding ayah `id` (its stretch's, when its passage is surveyed by stretches), or undefined. */
export function outlookAt<T extends Pick<PassageOutlook, 'range'>>(rows: readonly T[], id: number): T | undefined {
  let lo = 0;
  let hi = rows.length - 1;
  let found: T | undefined;
  // Rows are in mushaf order (`passageOutlook`): the last one starting at or before `id`, if it reaches it.
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].range.start <= id) {
      found = rows[mid];
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found && found.range.end >= id ? found : undefined;
}

/**
 * The settling gap in force for the ayahs of `ranges` (E21, PLAN §7.9, owner-approved 2026-12-03), as runs
 * [first, last, days] for lib/strength `strengthAfter`: a firm passage's interval as the plan gives it now, before
 * the review, where that is under SETTLED_GAP_DAYS; nothing for the rest (SETTLED_GAP_DAYS applies). The caller
 * keeps the runs in the review's undo record (lib/rewind `Recited.s`), so a replay after a deletion reads the gap
 * that was in force, never one worked out again, and an entry without them settles at SETTLED_GAP_DAYS as before.
 * Only passages in the firm tier get one: an ayah recorded firm inside a passage of another tier keeps 14 days.
 */
export function settleGapsFor(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda, ranges: readonly AyahRange[]): SettleRun[] {
  const wanted = new Set<number>();
  for (const r of ranges) for (let p = passageOfAyah(r.start); p <= passageOfAyah(r.end); p++) wanted.add(p);
  const runs: SettleRun[] = [];
  for (const o of passageOutlook(snapshot, settings, now, agenda)) {
    // Young material's interval is its young cadence (`youngEvery`), not a firm-stage interval: it keeps the 14 days.
    if (!wanted.has(o.passage) || o.tier !== 'firm' || o.byHeart || o.young || o.intervalDays >= SETTLED_GAP_DAYS) continue;
    for (const r of ranges) {
      const start = Math.max(r.start, o.range.start);
      const end = Math.min(r.end, o.range.end);
      if (start <= end) runs.push([start, end, o.intervalDays]);
    }
  }
  return runs.sort((a, b) => a[0] - b[0]);
}

/**
 * How set-aside material is holding, for deciding whether it comes back early:
 * mean effective strength of its memorized ayahs (null if none), and whether
 * any of its passages has gone more than twice its interval unreviewed.
 */
export function rangeHealth(
  snapshot: Snapshot,
  settings: PlanSettings,
  now: number,
  range: AyahRange,
): { strength: number | null; overdue: boolean } {
  [snapshot, now] = planningView(snapshot, now);
  const { split } = scheduleOf(snapshot, settings, now);
  let sum = 0;
  let count = 0;
  let overdue = false;
  for (let p = passageOfAyah(range.start); p <= passageOfAyah(range.end); p++) {
    const r = passageRange(p);
    let n = 0;
    let s = 0;
    let rec = 0;
    let oldest = 0;
    let newest = 0;
    for (let id = Math.max(r.start, range.start); id <= Math.min(r.end, range.end); id++) {
      if (snapshot.state[id] !== AyahState.Memorized) continue;
      n++;
      const at = snapshot.reviewedAt[id];
      s += effectiveStrength(snapshot.strength[id], at, now, snapshot.recall?.[id] ?? 1);
      rec += snapshot.strength[id];
      if (at && (!oldest || at < oldest)) oldest = at;
      newest = Math.max(newest, snapshot.memorizedAt[id]);
    }
    if (!n) continue;
    sum += s;
    count += n;
    const recentNow = isRecent(newest, now);
    const tier = tierOf(recentNow, s / n, rec / n);
    if (oldest && calendarDaysBetween(oldest, now) > 2 * passageInterval(tier, split.cycle, p, split.levers, !recentNow && isYoung(newest, now))) overdue = true;
  }
  return { strength: count ? sum / count : null, overdue };
}

/** True when there is anything left to memorize or relearn in the goal outside `mask`. */
export function anythingToLearn(snapshot: Snapshot, settings: PlanSettings, mask: Uint8Array | null, goals?: DatedGoal[]): boolean {
  const fresh = wantedFor(snapshot, settings, false, mask, goalMask(goals));
  const relearn = wantedFor(snapshot, settings, true, mask);
  for (let id = 1; id <= TOTAL_AYAHS; id++) if (fresh(id) || relearn(id)) return true;
  return false;
}

export function buildPlan(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda = NO_AGENDA): Task[] {
  [snapshot, now] = planningView(snapshot, now);
  return compose(snapshot, settings, now, [], agenda);
}

/**
 * The one view of the data every engine reader works from (docs/quality/engine-audit/PLAN.md §7.5; E3, E19):
 * - **the planning instant**: noon of the day `now` falls on, so the same day's plan is the same at any hour (S1),
 *   as the forecast already planned its days;
 * - **times recorded after that day** (written while the phone's clock was ahead, then corrected) read as that day,
 *   at the strength recorded (every other reader clamps a negative age the same way, so screens and plan agree); and
 *   a review so stamped is marked `unknownAge`: its passage is due today, not late (`scheduleOf`), so the material is
 *   never hidden for the months the stamp lies ahead (E3), until a review with a true time replaces the stamp. New
 *   lines so stamped keep their reinforcement (C5). Stored times are never changed: this is a copy for reading, and the
 *   snapshot itself is returned whenever nothing lies ahead, so memoised answers keep their identity.
 */
const VIEWS = new WeakMap<Snapshot, { day: string; view: Snapshot }>();
export function planningView(snapshot: Snapshot, now: number): [Snapshot, number] {
  const day = dayKey(now);
  const noon = startOf(day) + 12 * 3_600_000;
  const end = startOf(shiftDay(day, 1));
  const kept = VIEWS.get(snapshot);
  if (kept && kept.day === day) return [kept.view, noon];
  const rows: ProgressRow[] = [];
  for (let id = 1; id <= TOTAL_AYAHS; id++) {
    const reviewed = snapshot.reviewedAt[id];
    const memorized = snapshot.memorizedAt[id];
    if (reviewed < end && memorized < end) continue;
    rows.push({ ayah_id: id, state: snapshot.state[id] as AyahStateValue, strength: snapshot.strength[id], last_reviewed_at: reviewed >= end ? noon : reviewed, memorized_at: memorized >= end ? noon : memorized, updated_at: 0 });
  }
  let view = snapshot;
  if (rows.length) {
    const unknownAge = new Uint8Array(TOTAL_AYAHS + 1);
    for (const r of rows) if (snapshot.reviewedAt[r.ayah_id] >= end) unknownAge[r.ayah_id] = 1;
    view = { ...withRows(snapshot, rows), unknownAge };
  }
  VIEWS.set(snapshot, { day, view });
  return [view, noon];
}

/** Ayahs taken from one passage. */
type Take = { passage: number; ids: number[]; minutes: number; partial: boolean };

/** Ayahs as contiguous ranges, in order. */
function rangesOf(ids: number[]): AyahRange[] {
  return coverOfIds(ids);
}

const idsIn = (takes: Take[]) => takes.flatMap((t) => t.ids);
const minutesIn = (takes: Take[]) => takes.reduce((sum, t) => sum + t.minutes, 0);

/** Whole ayahs from the start of `ids` that fit in `room` minutes; at least one when `atLeastOne`. */
function prefix(ids: number[], perLine: number, room: number, atLeastOne: boolean): { ids: number[]; minutes: number } {
  return prefixBy(ids, (id) => AYAH_LINES[id] * perLine, room, atLeastOne);
}

/** `prefix` with each ayah's own cost (a passage surveyed by stretches, E8: each ayah at its own stretch's pace). */
function prefixBy(ids: number[], costOf: (id: number) => number, room: number, atLeastOne: boolean): { ids: number[]; minutes: number } {
  const out: number[] = [];
  let minutes = 0;
  for (const id of ids) {
    const cost = costOf(id);
    if (minutes + cost > room + EPS && !(atLeastOne && out.length === 0)) break;
    out.push(id);
    minutes += cost;
  }
  return { ids: out, minutes };
}

type Walk = {
  takes: Take[];
  minutes: number;
  resume: number;
  stepped: number[];
  long: boolean;
  /** The walk went past the last memorized passage and on from the first. */
  wrapped: boolean;
  /** Minutes of the ayahs `finishesTail` added past what fitted (E11): the run's to pay when the walk is a piece. */
  tail?: number;
};

/**
 * The walk: from ayah `start`, through the passages that follow in mushaf
 * order, into the next surah when one ends, until `limit` minutes are used.
 * Past the last memorized passage it carries on from the first, the same day,
 * and stops before the passage it began in: no passage is taken twice in a
 * day. Passages `eligible` refuses are stepped over and the run goes on after
 * them. A passage that does not fit is divided (see SPLIT_FROM); the first ayah
 * is always taken. `resume` is where the next walk begins.
 */
function walk(
  byNumber: ReadonlyMap<number, Scheduled>,
  ayahsOf: (p: number, from: number) => number[],
  eligible: (p: Scheduled) => boolean,
  start: number,
  limit: number,
  /** Stop at the first passage refused, rather than stepping over it: for a piece that must read as one stretch. */
  contiguous = false,
  /** Passages taken ahead of their due day (see LAP_MARGIN): only ever whole, and never as the one ayah a day must have. */
  early: (p: Scheduled) => boolean = () => false,
  /** A late passage the walk reaches is finished whole, using up to this many minutes beyond `limit`. */
  lateRoom = 0,
  late: (p: Scheduled) => boolean = () => false,
  /** Passages read today in a piece of their own: the walk ends before one rather than reading on past it. */
  taken: (p: number) => boolean = () => false,
  /** A whole short surah costing more than this (the day's room for older review) may be divided; within it, never (E9). */
  shortRoom = limit,
  /** Minutes beyond `limit` a whole short surah may use to be read whole rather than wait (E9). */
  shortOver = 0,
  /** Minutes beyond `limit` a passage left with one or two ayahs may use to be finished (E11, `finishesTail`). */
  tailOver = 0,
): Walk {
  const none: Walk = { takes: [], minutes: 0, resume: start, stepped: [], long: false, wrapped: false };
  if (limit <= EPS) return none;
  // Where the walk picks up: the first eligible ayah at or after `start`, else from the beginning.
  const findFrom = (from: number): { passage: number; from: number } | null => {
    for (let p = passageOfAyah(from); p <= TOTAL_PASSAGES; p++) {
      const info = byNumber.get(p);
      if (info && eligible(info) && ayahsOf(p, p === passageOfAyah(from) ? from : 0).length) return { passage: p, from: p === passageOfAyah(from) ? from : 0 };
    }
    return null;
  };
  const first = findFrom(Math.min(Math.max(1, start), TOTAL_AYAHS)) ?? findFrom(1);
  if (!first) return none;
  const takes: Take[] = [];
  const stepped: number[] = [];
  let minutes = 0;
  let resume = first.from || passageRange(first.passage).start;
  let long = false;
  let wrapped = false;
  let tail = 0;
  for (let step = 0; step < TOTAL_PASSAGES; step++) {
    const p = ((first.passage - 1 + step) % TOTAL_PASSAGES) + 1;
    if (step > 0 && p === 1) wrapped = true;
    if (takes.length && taken(p)) break;
    const info = byNumber.get(p);
    if (!info) continue;
    if (!eligible(info)) {
      if (contiguous && takes.length) break;
      stepped.push(p);
      continue;
    }
    const ids = ayahsOf(p, p === first.passage ? first.from : 0);
    if (!ids.length) continue;
    const cost = ids.reduce((sum, id) => sum + AYAH_LINES[id] * info.perLine, 0);
    if (minutes + cost <= limit + EPS) {
      takes.push({ passage: p, ids, minutes: cost, partial: false });
      minutes += cost;
      resume = ids[ids.length - 1] + 1;
      continue;
    }
    if (late(info) && minutes + cost <= limit + lateRoom + EPS) {
      // Past its deadline: finished today rather than left with a tail.
      takes.push({ passage: p, ids, minutes: cost, partial: false });
      minutes += cost;
      resume = ids[ids.length - 1] + 1;
      break;
    }
    if (early(info)) {
      // Not due yet: it waits for a day with room for all of it, which comes before it is due.
      resume = ids[0];
      break;
    }
    const fit = prefix(ids, info.perLine, limit - minutes, takes.length === 0);
    if (finishesTail(ids, fit.ids.length, minutes + cost, limit + tailOver)) {
      // One or two ayahs left: finished within `tailOver` rather than left as a tail (E11).
      takes.push({ passage: p, ids, minutes: cost, partial: false });
      minutes += cost;
      resume = ids[ids.length - 1] + 1;
      tail = cost - fit.minutes;
      break;
    }
    if (fit.ids.length < ids.length && !late(info) && cost <= shortRoom + EPS && ids[0] === passageRange(p).start && isShortPassage(p)) {
      // A whole short surah is not divided for want of the minutes left (E9, D-B): read whole when `shortOver` pays
      // for it, else it waits for a day with room for it.
      if (minutes + cost <= limit + shortOver + EPS) {
        takes.push({ passage: p, ids, minutes: cost, partial: false });
        minutes += cost;
        resume = ids[ids.length - 1] + 1;
      } else resume = ids[0];
      break;
    }
    const worth = takes.length === 0 || fit.minutes >= SPLIT_FROM * cost - EPS || cost > limit;
    if (fit.ids.length && worth) {
      takes.push({ passage: p, ids: fit.ids, minutes: fit.minutes, partial: fit.ids.length < ids.length });
      minutes += fit.minutes;
      if (minutes > limit + EPS) long = true;
      resume = fit.ids[fit.ids.length - 1] + 1;
    } else resume = ids[0];
    break;
  }
  // Steps over after the run's last passage are not part of it.
  const lastPassage = takes.length ? takes[takes.length - 1].passage : 0;
  const order = (p: number) => (p - first.passage + TOTAL_PASSAGES) % TOTAL_PASSAGES;
  return {
    takes,
    minutes,
    resume: resume > TOTAL_AYAHS ? 1 : resume,
    stepped: stepped.filter((p) => takes.length > 0 && order(p) < order(lastPassage)),
    long,
    wrapped: wrapped && takes.some((t) => t.passage < first.passage),
    ...(tail > 0 ? { tail } : {}),
  };
}

/**
 * The day's run by whole surahs (owner, 2026-12-02: "we shouldn't be picking and choosing sections of surahs
 * to review"; "why would we not just do all of Al-Mulk in the review?"). `walk` goes passage by passage, so a
 * surah whose passages were last read on different days (one half resting at firm, the other due; one half
 * recited lately by a rescue or a pulled piece) was read in halves, and the halves stayed apart: each half's
 * own due day sent the walk to it alone. Here the surah is the unit:
 *
 * - A surah is entered when any of its passages from where the walk stands is due for the walk (`eligible`,
 *   with ayahs not recited lately). Entered, it is read through: its passages resting at firm or settled and
 *   its ayahs recited lately (FRESH_SHARE) are read with it, so there is no gap inside it. A surah nothing of
 *   which is due is passed, as `walk` passes a passage. Entry needs a passage due, and what is read becomes
 *   fresh, so the same surah is not entered again the next day (the bug of an earlier attempt that read every
 *   ayah however lately recited: a lone standard passage came back day after day). A passage owed today but read
 *   in a piece of its own (an overdue piece, rescue: `taken`; owed as any passage is, `owes`) leaves its surah owed too: entered by a passage due
 *   within the lap, it is read through beside the piece, not passed with those passages left behind the walk (E40, S4).
 * - It is read whole when it fits what is left of the day's minutes, or, when something of it is owed today (not
 *   only resting passages taken ahead of their due day), within `over` more: the day's allowance (DAY_OVER_*),
 *   never past the budget for review; new work keeps its minutes and gives up only its own allowance (compose's
 *   `surahOver`), so the day stays within budget plus allowance. The run then ends at that surah's end.
 * - Else, when the run already has SURAH_STOP_FROM of its minutes, or the surah is owed only for a piece read beside
 *   it (its own passages resting) and a day could hold it, it ends at the surah's end before this one, which is first
 *   in line next time (the minutes left go to new work, as any day's unused review does): never read in half.
 * - Else, a surah of resting passages only, that a day can hold, is passed today (never read in half) and read
 *   whole once due; the deadline rules pull it forward if the walk is not back in time.
 * - Else (a surah longer than the day, or a day mostly unused) it is divided at its passages, from the first one
 *   due, and the next walk continues from where it stopped. A passage is divided between ayahs only when it is the
 *   day's first and longer than the whole day (`walk`'s rule), so a few ayahs of a passage are left only on a day whose
 *   older review is shorter than one passage. A resting one is never divided: as the day's first it is read whole
 *   within the allowance rather than waiting for a day with room for it (the walk stood still meanwhile); only one
 *   longer than the day and its allowance is stepped over when a later passage of its surah is owed today (the run goes
 *   on to that one, E43), and otherwise waits.
 *
 * `walk` keeps everything else: late passages finished with `lateRoom`, a passage taken today in a piece of its
 * own ends the run, and the run wraps past An-Nas and stops before where it began. Exported for its tests.
 */
const SURAH_STOP_FROM = 0.5;
export function walkWhole(
  byNumber: ReadonlyMap<number, Scheduled>,
  ayahsOf: (p: number, from: number) => number[],
  /** Memorized ayahs of a passage in old review, recited lately or not (less what is set aside, by heart or taken today). */
  allOf: (p: number, from: number) => number[],
  eligible: (p: Scheduled) => boolean,
  /** Old review's own passages (not recent, not young, not excluded today): what a surah is read through. */
  inOld: (p: Scheduled) => boolean,
  start: number,
  limit: number,
  /** Minutes past `limit` a surah owed today may take to be finished: at most the day's allowance. */
  over: number,
  early: (p: Scheduled) => boolean,
  lateRoom: number,
  late: (p: Scheduled) => boolean,
  taken: (p: number) => boolean,
  /** A passage some ayah of which waits for review (not recited lately), whatever today's pieces took. */
  owes: (p: number) => boolean,
): Walk {
  const none: Walk = { takes: [], minutes: 0, resume: start, stepped: [], long: false, wrapped: false };
  if (limit <= EPS) return none;
  const findFrom = (from: number): { passage: number; from: number } | null => {
    for (let p = passageOfAyah(from); p <= TOTAL_PASSAGES; p++) {
      const info = byNumber.get(p);
      if (info && eligible(info) && ayahsOf(p, p === passageOfAyah(from) ? from : 0).length) return { passage: p, from: p === passageOfAyah(from) ? from : 0 };
    }
    return null;
  };
  const at = Math.min(Math.max(1, start), TOTAL_AYAHS);
  const ahead = findFrom(at);
  if (!ahead && !findFrom(1)) return none;
  // Where the run begins: where the walk stands (inside a surah, as yesterday's run stopped: continued from there,
  // never from the surah's first passage), or from the start of the mushaf when nothing after it is due.
  const first = ahead ? { passage: passageOfAyah(at), from: at } : { passage: 1, from: 0 };
  const takes: Take[] = [];
  const stepped: number[] = [];
  let minutes = 0;
  let resume = first.from || passageRange(first.passage).start;
  let long = false;
  let wrapped = false;
  let p = first.passage;
  let seen = 0;
  type Part = { p: number; info: Scheduled; ids: number[]; cost: number; due: boolean };
  const costOf = (ids: number[], info: Scheduled) => ids.reduce((sum, id) => sum + AYAH_LINES[id] * info.perLine, 0);
  const take = (b: Part, ids = b.ids, cost = b.cost) => {
    takes.push({ passage: b.p, ids, minutes: cost, partial: ids.length < b.ids.length });
    minutes += cost;
    resume = ids[ids.length - 1] + 1;
  };
  walking: while (seen < TOTAL_PASSAGES) {
    if (p > TOTAL_PASSAGES) {
      p = 1;
      wrapped = true;
    }
    // This surah's passages from `p`; after a wrap, only those before where the run began.
    const sEnd = passageOfAyah(surahRange(surahOfAyah(passageRange(p).start).n).end);
    const last = wrapped && p <= first.passage && first.passage <= sEnd ? first.passage - 1 : sEnd;
    if (last < p) break;
    const parts: Part[] = [];
    let cut = false;
    // A passage of this surah owed today but read in a piece of its own (an overdue piece, rescue): the surah is owed
    // all the same, so the resting passages due within the lap that enter it are read through, never passed (E40, S4).
    let pieceOwed = false;
    for (let q = p; q <= last; q++) {
      const info = byNumber.get(q);
      // Owed as the walk owes any passage (S4): not resting, with ayahs not recited lately. A piece on material recited
      // lately (assigned review asks for it all the same) owes the walk nothing, so spends no allowance on its surah.
      if (taken(q) && info && inOld(info) && eligible(info) && !early(info) && owes(q)) pieceOwed = true;
      if ((takes.length || parts.length) && taken(q)) {
        cut = true;
        break;
      }
      if (!info || !inOld(info)) continue;
      const from = q === first.passage && !wrapped && seen === 0 ? first.from : 0;
      const ids = allOf(q, from);
      if (!ids.length) continue;
      parts.push({ p: q, info, ids, cost: costOf(ids, info), due: eligible(info) && ayahsOf(q, from).length > 0 });
    }
    seen += last - p + 1;
    const next = last + 1;
    if (!parts.some((b) => b.due)) {
      // Nothing of it due: passed, as `walk` passes a passage.
      for (const b of parts) stepped.push(b.p);
      if (cut) break;
      p = next;
      continue;
    }
    const total = parts.reduce((sum, b) => sum + b.cost, 0);
    if (minutes + total <= limit + EPS) {
      for (const b of parts) take(b);
      if (cut) break;
      p = next;
      continue;
    }
    // The allowance is only for a surah something of which is owed today: resting passages taken ahead of their
    // due day (`early`) alone are read when the day has room for them, never past it.
    const owed = pieceOwed || parts.some((b) => b.due && !early(b.info));
    if (owed && minutes + total <= limit + over + EPS) {
      // Finished within the day's allowance: the run ends at this surah's end.
      for (const b of parts) take(b);
      break;
    }
    // Owed only for a piece read beside it: what the run would read of it rests, so it is never read in half for that.
    const pieceOnly = pieceOwed && !parts.some((b) => b.due && !early(b.info));
    if (takes.length && (minutes >= SURAH_STOP_FROM * limit - EPS || (pieceOnly && total <= limit + over + EPS))) {
      // The run ends at the surah's end before this one, which is first in line next time.
      resume = parts[0].ids[0];
      break;
    }
    if (!owed && total <= limit + over + EPS) {
      // Only resting passages taken ahead of their due day, in a surah a day can hold: never read in half. Passed
      // today, as a resting passage outside the lap is; it is read whole once due (the allowance then finishes it),
      // and the deadline rules pull it forward should the walk not be back in time.
      for (const b of parts) stepped.push(b.p);
      if (cut) break;
      p = next;
      continue;
    }
    // Divided at its passages, from the first one due (what rests before it is passed, as the walk passes it).
    const from = parts.findIndex((b) => b.due);
    for (const b of parts.slice(0, from)) stepped.push(b.p);
    // After stepping over a resting passage longer than the day (E43, below), what is read begins at the next passage due
    // for the walk (as `from` does): resting ones not due within the lap are passed.
    let skipping = false;
    for (const [k, b] of parts.slice(from).entries()) {
      if (skipping && !b.due) {
        stepped.push(b.p);
        continue;
      }
      skipping = false;
      if (minutes + b.cost <= limit + EPS) {
        take(b);
        continue;
      }
      if (late(b.info) && minutes + b.cost <= limit + lateRoom + EPS) {
        take(b);
        break walking;
      }
      if (!takes.length) {
        if (early(b.info)) {
          // A resting one is never divided (dividing it cut passages and left tails day after day). Waiting for a day with
          // room for all of it left the run empty, the walk standing still, day after day until it fell due (a stall):
          // it is read whole within the day's allowance when that holds it; only one longer than that waits.
          if (b.cost <= limit + over + EPS) take(b);
          else if (parts.slice(from + k + 1).some((x) => x.due && !early(x.info))) {
            // Longer than the day and its allowance, in a surah owed today: stepped over to what is owed (E43: waiting
            // left the run empty, the walk standing still and the owed passage unread, S4). Never divided.
            stepped.push(b.p);
            skipping = true;
            continue;
          } else resume = b.ids[0];
          break walking;
        }
        // The day's first passage, longer than the whole day: divided by ayahs, at least one, as `walk` does. (Taking
        // it whole with the allowance was tried: on ten minutes the walk then fell behind its deadlines.)
        const fit = prefix(b.ids, b.info.perLine, limit, true);
        // One or two ayahs left: finished within the allowance rather than left as a tail (E11).
        if (finishesTail(b.ids, fit.ids.length, b.cost, limit + over)) take(b);
        else {
          take(b, fit.ids, fit.minutes);
          // Past the limit only when its first ayah alone is longer than the day: one indivisible long ayah. (A tail finished
          // within the allowance is not one: marking it so let the hard limit's trim keep a day over it, review fix.)
          if (minutes > limit + EPS) long = true;
        }
        break walking;
      }
      resume = b.ids[0];
      break walking;
    }
    if (cut) break;
    p = next;
  }
  const lastPassage = takes.length ? takes[takes.length - 1].passage : 0;
  const order = (n: number) => (n - first.passage + TOTAL_PASSAGES) % TOTAL_PASSAGES;
  return {
    takes,
    minutes,
    resume: resume > TOTAL_AYAHS ? 1 : resume,
    stepped: stepped.filter((n) => takes.length > 0 && order(n) < order(lastPassage)),
    long,
    wrapped: wrapped && takes.some((t) => t.passage < first.passage),
  };
}

/** Ayahs as contiguous ranges, in the order taken (a walk that wraps lists the end of the mushaf first). */
function rangesInOrder(takes: Take[]): AyahRange[] {
  const out: AyahRange[] = [];
  for (const t of takes) {
    for (const id of t.ids) {
      const last = out[out.length - 1];
      if (last && last.end === id - 1) last.end = id;
      else out.push({ start: id, end: id });
    }
  }
  return out;
}

/**
 * "Al-Mujadila 1 to Al-Hashr 10": a run named from its first ayah to its last.
 * A run that wraps past the end of what is memorized is named in two parts:
 * "Al-Mulk 1 to An-Nas 6, then Al-Fatihah". A wrapped run whose parts meet
 * (Al-Humazah to Al-Fil, then Al-'Asr just before it) is one stretch, named once
 * ("Al-'Asr to Al-Fil").
 */
export function runTitle(ranges: AyahRange[]): string {
  if (!ranges.length) return '';
  const merged = mergeRanges(ranges);
  if (merged.length === 1) return spanTitle(merged);
  // In reading order: a new part wherever the reading goes back in the mushaf (a wrapped run, then pieces before it).
  const groups: AyahRange[][] = [];
  for (const [i, r] of ranges.entries()) {
    if (i > 0 && r.start < ranges[i - 1].end) groups.push([r]);
    else if (groups.length) groups[groups.length - 1].push(r);
    else groups.push([r]);
  }
  return groups.map(spanTitle).join(', then ');
}

/**
 * An old review's title: everything it reads, in the order it is read (E17, owner D-I). The walk's run and the
 * pieces pulled beside it are all named; a piece is never left out of the title the log and History keep.
 */
export function oldTitle(pieces: readonly Pick<TaskPiece, 'ranges'>[]): string {
  return runTitle(pieces.flatMap((p) => p.ranges));
}

/** A piece of old review as it is built: its takes in reading order, each with why it was chosen. */
type Segment = { take: Take; role: TaskPiece['role'] | 'rescue'; reason?: ReturnReason }[];

const firstIdOf = (s: Segment) => s[0].take.ids[0];
const lastIdOf = (s: Segment) => {
  const { ids } = s[s.length - 1].take;
  return ids[ids.length - 1];
};

/**
 * Pieces that run on from each other made one, in reading order: one that ends
 * at the ayah before another begins takes it on, until none do. The run stays
 * first; a lone rescue is left as it is (the caller keeps it its own task).
 *
 * One that ends inside a passage the other goes on with, later in that passage, runs on from it too, though ayahs
 * between them are read by neither (recited lately: FRESH_SHARE): a piece cut short inside a passage (an overdue
 * piece at its minutes) and the run reading the rest of it are one stretch, never the passage in two pieces (E41, S2).
 */
function runsOn(a: Segment, b: Segment, others: Segment[], rests: (id: number) => boolean): boolean {
  const last = lastIdOf(a);
  const first = firstIdOf(b);
  if (last + 1 === first) return true;
  if (last >= first || passageOfAyah(last) !== passageOfAyah(first)) return false;
  if (others.some((s) => s.some((x) => x.take.ids.some((id) => id > last && id < first)))) return false;
  // Only over ayahs nobody owes today (not memorized, set aside, by heart or recited lately): a gap of ayahs still waiting
  // would be hidden inside one stretch that claims to read them.
  for (let id = last + 1; id < first; id++) if (!rests(id)) return false;
  return true;
}

/** The day's pieces joined where one runs on from another (`runsOn`). Exported for its tests. */
export function joinSegments(segments: Segment[], rests: (id: number) => boolean): Segment[] {
  const out = segments.map((s) => [...s]);
  for (let joined = true; joined; ) {
    joined = false;
    search: for (let i = 0; i < out.length; i++) {
      for (let j = 0; j < out.length; j++) {
        if (i === j || !runsOn(out[i], out[j], out.filter((_, k) => k !== i && k !== j), rests)) continue;
        // A rescue is read with the walk's run when it runs on from it (or into it); beside pulled
        // pieces it stays its own task, so slipping material keeps its own place in the day.
        const rescueOnly = (s: Segment) => s.every((x) => x.role === 'rescue');
        const hasRun = (s: Segment) => s.some((x) => x.role === 'run');
        if ((rescueOnly(out[i]) && !hasRun(out[j])) || (rescueOnly(out[j]) && !hasRun(out[i]))) continue;
        const into = Math.min(i, j);
        const merged = [...out[i], ...out[j]];
        out.splice(Math.max(i, j), 1);
        out[into] = merged;
        joined = true;
        break search;
      }
    }
  }
  return out;
}

/**
 * The day's pieces with one surah's pieces in mushaf order (E10): a piece is placed before the first one already
 * placed that shares a surah with it and begins later, so no surah is read from a later ayah back to an earlier
 * one. Pieces of different surahs keep the order they were built in (late material and the run first).
 */
function inSurahOrder(segments: Segment[]): Segment[] {
  const span = (s: Segment): [number, number] => [surahOfAyah(firstIdOf(s)).n, surahOfAyah(lastIdOf(s)).n];
  const out: Segment[] = [];
  for (const s of segments) {
    const [a, b] = span(s);
    const k = out.findIndex((o) => {
      const [c, d] = span(o);
      return firstIdOf(o) > firstIdOf(s) && c <= b && a <= d;
    });
    if (k < 0) out.push(s);
    else out.splice(k, 0, s);
  }
  return out;
}

/**
 * The run's segment with the stretches `others` (another piece's takes of the passage of the run's take `t`, E8) read
 * inside it: `t` and theirs cut where the owner changes, in mushaf order, each part costed by its share of its take's
 * lines. `t` itself stays the run's last part of it (resized), so where the walk resumes is still known by identity.
 */
function interleave(segment: Segment, t: Take, others: Segment): Segment {
  type Entry = Segment[number];
  const owner = new Map<number, Entry | null>();
  for (const id of t.ids) owner.set(id, null);
  for (const o of others) for (const id of o.take.ids) owner.set(id, o);
  const lines = (ids: number[]) => ids.reduce((m, id) => m + AYAH_LINES[id], 0);
  const groups: { who: Entry | null; ids: number[] }[] = [];
  for (const id of [...owner.keys()].sort((a, b) => a - b)) {
    const who = owner.get(id)!;
    const last = groups[groups.length - 1];
    if (last && last.who === who) last.ids.push(id);
    else groups.push({ who, ids: [id] });
  }
  const runLines = lines(t.ids);
  const runMinutes = t.minutes;
  const lastRun = groups.reduce((k, g, i) => (g.who === null ? i : k), -1);
  const lastOf = new Map<Entry, number>();
  groups.forEach((g, i) => g.who && lastOf.set(g.who, i));
  const parts: Segment = groups.map((g, i) => {
    if (g.who === null) {
      const minutes = runLines > 0 ? (runMinutes * lines(g.ids)) / runLines : 0;
      if (i !== lastRun) return { take: { passage: t.passage, ids: g.ids, minutes, partial: false }, role: 'run' as const };
      t.ids = g.ids;
      t.minutes = minutes;
      return { take: t, role: 'run' as const };
    }
    const whole = lines(g.who.take.ids);
    const take: Take = { passage: g.who.take.passage, ids: g.ids, minutes: whole > 0 ? (g.who.take.minutes * lines(g.ids)) / whole : 0, partial: lastOf.get(g.who) === i && g.who.take.partial };
    return { ...g.who, take };
  });
  const k = segment.findIndex((x) => x.take === t);
  return [...segment.slice(0, k), ...parts, ...segment.slice(k + 1)];
}

/** A built piece: the walk's role if the run is in it, else its first part's; other reasons kept in `joined`. */
function pieceOf(s: Segment): TaskPiece {
  const first = s.find((x) => x.role !== 'rescue') ?? s[0];
  const role: TaskPiece['role'] = s.some((x) => x.role === 'run') ? 'run' : first.role === 'rescue' ? 'overdue' : first.role;
  const reason = role === 'returned' ? first.reason : undefined;
  const ranges = rangesInOrder(s.map((x) => x.take));
  const joined: PieceJoin[] = [];
  for (const x of s) {
    if (x.role === role && x.reason === reason) continue;
    const last = joined[joined.length - 1];
    if (last && last.role === x.role && last.reason === x.reason) {
      for (const r of rangesInOrder([x.take])) {
        const prev = last.ranges[last.ranges.length - 1];
        if (prev.end + 1 === r.start) prev.end = r.end;
        else last.ranges.push(r);
      }
    } else joined.push({ role: x.role as PieceJoin['role'], ranges: rangesInOrder([x.take]), ...(x.reason ? { reason: x.reason } : {}) });
  }
  return {
    role,
    title: role === 'returned' || role === 'check' || role === 'assigned' ? titleOfRanges(ranges) : runTitle(ranges),
    ranges,
    minutes: minutesIn(s.map((x) => x.take)),
    ...(s[s.length - 1].take.partial ? { continues: true } : {}),
    ...(reason ? { reason } : {}),
    ...(joined.length ? { joined } : {}),
  };
}

/** Consecutive active days before today on which `kind` was skipped; rest days are passed over. */
export function skippedRun(agenda: Agenda, kind: TaskKind, settings: PlanSettings, now: number): number {
  const days = new Set(agenda.skipDays[kind] ?? []);
  if (!days.size) return 0;
  let key = shiftDay(dayKey(now), -1);
  let count = 0;
  for (let step = 0; step < 60; step++) {
    if (days.has(key)) count++;
    else if (settings.days[weekdayOf(key)] !== false) break;
    key = shiftDay(key, -1);
  }
  return count;
}

/** True for a range of real ayah ids, start before end: anything read back from storage is checked with this. */
export function isAyahRange(r: unknown): r is AyahRange {
  if (!r || typeof r !== 'object') return false;
  const { start, end } = r as AyahRange;
  return Number.isInteger(start) && Number.isInteger(end) && start >= 1 && end <= TOTAL_AYAHS && start <= end;
}

/** The passages a set of tasks touches. Ranges that are not real ranges (a damaged saved plan) touch nothing. */
function passagesTouched(tasks: Task[]): Set<number> {
  const out = new Set<number>();
  for (const { ranges } of tasks) {
    if (!Array.isArray(ranges)) continue;
    for (const r of ranges) {
      if (!isAyahRange(r)) continue;
      for (let passage = passageOfAyah(r.start); passage <= passageOfAyah(r.end); passage++) out.add(passage);
    }
  }
  return out;
}

const minutesOfTask = (t: Task) => (typeof t.minutes === 'number' && Number.isFinite(t.minutes) && t.minutes > 0 ? t.minutes : 0);
const sum = (tasks: Task[], pick: (t: Task) => boolean) => tasks.filter(pick).reduce((s, t) => s + minutesOfTask(t), 0);

const KINDS: readonly TaskKind[] = ['old', 'recent', 'new', 'rescue'];
const ROLES: readonly TaskPiece['role'][] = ['run', 'overdue', 'returned', 'check', 'assigned'];
const JOIN_ROLES: readonly PieceJoin['role'][] = ['overdue', 'returned', 'rescue', 'check', 'assigned'];
const CONFIDENCES: readonly Confidence[] = ['solid', 'shaky', 'weak'];

/**
 * A task read back from storage (a saved plan, today's skips), checked field by
 * field and rebuilt from what is valid; null when it cannot be a task. Never throws.
 */
export function readTask(value: unknown): Task | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Partial<Task>;
  if (!KINDS.includes(v.kind as TaskKind) || !Array.isArray(v.ranges) || !v.ranges.every(isAyahRange)) return null;
  const kind = v.kind as TaskKind;
  const task: Task = {
    id: typeof v.id === 'string' ? v.id : kind,
    kind,
    title: typeof v.title === 'string' ? v.title : '',
    subtitle: typeof v.subtitle === 'string' ? v.subtitle : '',
    ranges: v.ranges.map(({ start, end }) => ({ start, end })),
    noor: typeof v.noor === 'number' && Number.isFinite(v.noor) ? v.noor : BASE_NOOR[kind],
    done: v.done === true,
  };
  if (typeof v.minutes === 'number' && Number.isFinite(v.minutes) && v.minutes >= 0) task.minutes = v.minutes;
  if (CONFIDENCES.includes(v.rating as Confidence)) task.rating = v.rating;
  if (typeof v.earned === 'number' && Number.isFinite(v.earned)) task.earned = v.earned;
  if (typeof v.fp === 'string' && v.fp.length <= 20000) task.fp = v.fp;
  if (Array.isArray(v.parts) && CONFIDENCES.includes(v.restRating as Confidence)) {
    const parts = v.parts.filter(
      (p): p is PartRating => !!p && typeof p === 'object' && CONFIDENCES.includes(p.rating) && Array.isArray(p.ranges) && p.ranges.length > 0 && p.ranges.every(isAyahRange),
    );
    if (parts.length) {
      task.parts = parts.map((p) => ({ rating: p.rating, ranges: p.ranges.map(({ start, end }) => ({ start, end })) }));
      task.restRating = v.restRating;
    }
  }
  if (v.unit === 'passage') task.unit = 'passage';
  if (Array.isArray(v.pieces)) {
    const pieces = v.pieces.filter(
      (p): p is TaskPiece =>
        !!p && typeof p === 'object' && ROLES.includes(p.role) && typeof p.title === 'string' && Array.isArray(p.ranges) && p.ranges.every(isAyahRange) && typeof p.minutes === 'number',
    );
    if (pieces.length === v.pieces.length) {
      task.pieces = pieces.map((p) => {
        const { joined, ...rest } = p;
        const kept = Array.isArray(joined)
          ? joined.filter((j) => !!j && JOIN_ROLES.includes(j.role) && Array.isArray(j.ranges) && j.ranges.length > 0 && j.ranges.every(isAyahRange))
          : [];
        return kept.length ? { ...rest, joined: kept } : rest;
      });
    }
  }
  if (Number.isInteger(v.resume) && v.resume! >= 1 && v.resume! <= TOTAL_AYAHS) task.resume = v.resume;
  if (v.overdue === true) task.overdue = true;
  if (typeof v.skippedTimes === 'number' && Number.isInteger(v.skippedTimes) && v.skippedTimes > 0) task.skippedTimes = v.skippedTimes;
  if (v.longAyah === true) task.longAyah = true;
  if (v.relearn === true) task.relearn = true;
  if (v.retry === true) task.retry = true;
  if (v.slowed === 'halved') task.slowed = 'halved';
  if (v.catchUp === true) task.catchUp = true;
  if (v.heartCheck === true) task.heartCheck = true;
  if (v.assigned === true) task.assigned = true;
  if (v.holdsNew === true) task.holdsNew = true;
  if (v.holdsRelearn === true) task.holdsRelearn = true;
  const then = v.then;
  if (then && typeof then === 'object' && typeof then.title === 'string' && Array.isArray(then.ranges) && then.ranges.every(isAyahRange) && typeof then.minutes === 'number' && Number.isFinite(then.minutes)) {
    task.then = { title: then.title, ranges: then.ranges.map(({ start, end }) => ({ start, end })), minutes: then.minutes };
  }
  if (v.extra === true) task.extra = true;
  if (v.logged === true) task.logged = true;
  if (v.chosen === true) task.chosen = true;
  if (v.floor === true) task.floor = true;
  if (v.repairFirst === true) task.repairFirst = true;
  if (Array.isArray(v.returnedEarly)) {
    const back = v.returnedEarly.filter((r) => r && typeof r.title === 'string' && typeof r.reason === 'string');
    if (back.length) task.returnedEarly = back.map((r) => ({ title: r.title, reason: r.reason }));
  }
  const part = v.part;
  if (part && Number.isInteger(part.ayah) && Number.isInteger(part.index) && Number.isInteger(part.of) && part.index >= 1 && part.index <= part.of && part.ayah >= 1 && part.ayah <= TOTAL_AYAHS) {
    task.part = { ayah: part.ayah, index: part.index, of: part.of };
  }
  return task;
}

/** A saved day's plan, read tolerantly: unreadable tasks are dropped; null when it is not a plan at all. */
export function readPlan(text: string | null): Task[] | null {
  if (!text) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(value)) return null;
  return value.map(readTask).filter((t): t is Task => t !== null);
}

/**
 * Calendar days the walk takes to come round (see LAP_MARGIN): the minutes it
 * will take in a lap over the day's older-review minutes.
 */
function lapDays(passages: Scheduled[], perDay: number, settings: PlanSettings, cycle: number, now: number, overloaded = false): number {
  const most = overloaded ? LAP_MAX_OVERLOADED : LAP_MAX_DAYS;
  if (perDay <= EPS) return most;
  const horizon = shiftDay(dayKey(now), cycle);
  let minutes = 0;
  for (const p of passages) {
    if (p.recent || p.young) continue;
    if (!resting(p, now) || p.dueDay <= horizon) minutes += p.minutes;
  }
  const days = ((minutes / perDay) * 7 * LAP_MARGIN) / activeDays(settings);
  return Math.max(1, Math.min(most, Math.ceil(days)));
}

/**
 * A passage as the walk sees it (`compose`'s `byNumber`). A passage surveyed by stretches (E8, U4) is one entry
 * holding its records (`parts`): the walk still goes passage by passage and reads at most one piece of a passage a day,
 * but whether a stretch is due, resting, late or pulled forward is asked of the stretch itself (`compose`'s `some`,
 * `ayahsOf`'s `want`), never of the merged entry's own figures, which are only its costs (minutes, pace) and the
 * soonest of its records' (due day, oldest review, weakest tier) for what reads one figure per passage.
 */
type Merged = Scheduled & { parts?: Scheduled[] };

function mergeOf(parts: Scheduled[]): Merged {
  const a = parts[0];
  const { passage, recent, young } = a;
  let minutes = 0;
  let size = 0;
  let share = 0;
  let strength = Infinity;
  let recorded = Infinity;
  let softened = false;
  let reviewedAt = 0;
  let dueDay = a.dueDay;
  let interval = Infinity;
  let tier = a.tier;
  for (const b of parts) {
    minutes += b.minutes;
    size += b.size;
    share += b.share;
    if (b.strength < strength) strength = b.strength;
    if (b.recorded < recorded) recorded = b.recorded;
    softened ||= b.softened;
    if (b.reviewedAt && (!reviewedAt || b.reviewedAt < reviewedAt)) reviewedAt = b.reviewedAt;
    if (b.dueDay < dueDay) dueDay = b.dueDay;
    if (b.interval < interval) interval = b.interval;
    if (TIER_INDEX[b.tier as OldTier] < TIER_INDEX[tier as OldTier]) tier = b.tier;
  }
  const perLine = size > 0 ? minutes / (size * LINES_PER_PAGE) : a.perLine;
  // `{ ...a, span: undefined, parts, ... }` written out, as `scheduled` is: a stretch's fields in its order, then `parts`.
  return { passage, strength, recorded, tier, reviewedAt, recent, young, softened, share, size, perLine, minutes, span: undefined, interval, dueDay, parts };
}

/** `compose`'s passages by number, merged (`Merged`) where surveyed by stretches: one map per schedule, kept with it. */
const byNumberMemo = new WeakMap<Scheduled[], Map<number, Merged>>();
function byNumberOf(passages: Scheduled[]): Map<number, Merged> {
  const known = byNumberMemo.get(passages);
  if (known) return known;
  const out = new Map<number, Merged>();
  for (let i = 0; i < passages.length; ) {
    const p = passages[i];
    let k = i + 1;
    while (k < passages.length && passages[k].passage === p.passage) k++;
    out.set(p.passage, k - i > 1 ? mergeOf(passages.slice(i, k)) : p);
    i = k;
  }
  byNumberMemo.set(passages, out);
  return out;
}

/** The record of `info` holding ayah `id`: `info` itself unless it is surveyed by stretches; undefined between them. */
function recordAt(info: Merged | undefined, id: number): Scheduled | undefined {
  if (!info?.parts) return info;
  for (const r of info.parts) if (r.span!.start <= id && id <= r.span!.end) return r;
  return undefined;
}

/**
 * Builds the tasks for a day. `closed` are the tasks already done today (frozen)
 * and `agenda` says what was skipped today and what is set aside: kinds done or
 * skipped are not built again, their passages are left out of the rest, and
 * their minutes count as spent. Time is still split from the full load.
 */
/** Masks with the lines of today's new tasks still pending held out of new work: a session never offers them twice. */
function withHeld(masks: Masks, today: Task[]): Masks {
  const pending = today.filter((t) => t.kind === 'new' && !t.done);
  if (!pending.length) return masks;
  const memorize = masks.memorize ? masks.memorize.slice() : new Uint8Array(TOTAL_AYAHS + 2);
  for (const t of pending) for (const { start, end } of t.ranges) for (let id = start; id <= end; id++) memorize[id] = 1;
  return { ...masks, memorize };
}

/**
 * The memorize mask with what was recited today (done tasks and done extras) held out of new work: a passage recited
 * today is never offered again today as new lines, even when a log or an edit since left it not memorized (owner's
 * report, 2026-12-02: a logged session in Completed and the same ayahs in Up next after editing What you've
 * memorized; and new lines logged as Forgot). It comes back tomorrow through the normal plan. The same mask, by
 * identity, when every ayah recited today is memorized (always, in the usual day).
 */
function withRecitedToday(memorize: Uint8Array | null, snapshot: Snapshot, done: readonly Task[]): Uint8Array | null {
  let out: Uint8Array | null = null;
  for (const t of done) {
    if (!Array.isArray(t.ranges)) continue;
    for (const r of t.ranges) {
      if (!r || !Number.isInteger(r.start) || !Number.isInteger(r.end)) continue;
      for (let id = Math.max(1, r.start); id <= Math.min(TOTAL_AYAHS, r.end); id++) {
        if (snapshot.state[id] === AyahState.Memorized) continue;
        out ??= memorize ? memorize.slice() : new Uint8Array(TOTAL_AYAHS + 2);
        out[id] = 1;
      }
    }
  }
  return out ?? memorize;
}

function compose(snapshot: Snapshot, settings: PlanSettings, now: number, frozen: Task[], agenda: Agenda, trace?: PlanTrace, extras: Task[] = [], session = false): Task[] {
  // A session asked for (`sessionNew`) is new lines only, on any day: none of the day's own rules hold it back.
  if (!session && !isActiveDay(settings, now)) return [];
  const today = dayKey(now);
  const masks = session ? withHeld(masksOf(agenda, now), extras) : masksOf(agenda, now);
  const { load, split, passages, checks } = scheduleOf(snapshot, settings, now, masks, agenda.byHeart?.items, attendedOf(agenda));
  if (trace) {
    trace.slowed = split.slowed;
    trace.weakShare = load.weakShare;
  }
  const skipped = !session && agenda.skipped.day === today ? agenda.skipped.tasks : [];
  const closed = [...frozen, ...skipped];
  // A lighter day (lib/pause): a third of the minutes, review only. The schedule above is the usual
  // one (nothing is due later for it); the smaller budget alone makes the day small, late material first.
  const lighter = !session && pausedOn(agenda.pause, today);
  // "Today only" keeps the other kinds out, as a skip does; the floor's recent review stays (below).
  const only = !session && agenda.only && agenda.only.day === today ? agenda.only.keep : null;
  const skip = new Set<TaskKind>(session ? (['old', 'recent', 'rescue'] as const) : [
    ...closed.map((t) => t.kind),
    // A kind recited as an extra is not built again today either (extras come only once the day is done).
    // A logged session (recited outside the app) closes nothing: today's own task of its kind is still built.
    // Nor does a stretch chosen to recite now ("Recite now").
    ...extras.filter((t) => t.done && !t.logged && !t.chosen).map((t) => t.kind),
    ...(only === 'new' ? (['old', 'rescue'] as const) : only === 'review' ? (['new'] as const) : []),
    // A lighter day (lib/pause): no new lines and no relearning.
    ...(lighter ? (['new'] as const) : []),
  ]);
  // Extras are beyond the day: their passages are left out, but their minutes are not the day's.
  const exclude = passagesTouched([...closed, ...extras]);
  const budget = lighter ? pauseMinutes(settings.minutes) : settings.minutes;
  const spentReview = sum(closed, (t) => t.kind !== 'new');
  const spentRecent = sum(closed, (t) => t.kind === 'recent');
  const spentOld = sum(closed, (t) => t.kind === 'old' || t.kind === 'rescue');
  const flags = (kind: TaskKind): Partial<Task> => {
    const times = skippedRun(agenda, kind, settings, now);
    return times > 0 ? { skippedTimes: times } : {};
  };
  // One entry per passage (`Merged`): a passage surveyed by stretches (E8) is one entry holding its records.
  const byNumber = byNumberOf(passages);
  // A question of a passage asked of its records: true when it holds for any of them (a whole passage is its own record).
  const some = (f: (r: Scheduled) => boolean) => (p: Scheduled) => ((p as Merged).parts ? (p as Merged).parts!.some(f) : f(p));
  // Memorized ayahs of passage `p` from ayah `from`, less what is set aside, what is already taken
  // today, and what was recited lately (see FRESH_SHARE): a passage recited in part is continued
  // from the ayahs still waiting, never begun again from its first.
  const blocked = new Uint8Array(TOTAL_AYAHS + 2);
  // Whole days only (FRESH_SHARE's doc, E16): each record's own interval (a stretch's, E8), so ayah by ayah.
  const freshOfRec = (r: Scheduled | undefined) => Math.floor((r?.interval ?? 1) * FRESH_SHARE);
  const freshAt = (id: number) => freshOfRec(recordAt(byNumber.get(passageOfAyah(id)), id));
  // Whether ayah `id` waits for old review, whatever today's pieces took: memorized, not set aside or by heart, and not
  // recited lately (`fresh`: its record's threshold). A review of unknown age (stamped after the planning day,
  // `planningView`) is never "recited lately".
  // Calendar days since a review time, reckoned once a plan for each time (ayahs saved together share one).
  const sinceByTime = new Map<number, number>();
  const daysSince = (time: number) => {
    let days = sinceByTime.get(time);
    if (days === undefined) sinceByTime.set(time, (days = calendarDaysBetween(time, now)));
    return days;
  };
  const waits = (id: number, fresh: number) =>
    snapshot.state[id] === AyahState.Memorized &&
    !masks.review?.[id] &&
    !(fresh > 0 && snapshot.reviewedAt[id] && !snapshot.unknownAge?.[id] && daysSince(snapshot.reviewedAt[id]) < fresh);
  // The records of passage `p` with their ayah bounds and freshness thresholds (`freshOfRec`): a whole passage is one
  // (`split` false: taken whatever a caller's `want` says), a passage surveyed by stretches its stretches. Listed once a
  // day for each passage, as they are asked for hundreds of times.
  const spans: ({ r: Scheduled | undefined; lo: number; hi: number; split: boolean; fresh: number }[] | undefined)[] = [];
  const recordsOf = (p: number) => {
    let list = spans[p];
    if (!list) {
      const info = byNumber.get(p);
      if (info?.parts) list = info.parts.map((r) => ({ r, lo: r.span!.start, hi: r.span!.end, split: true, fresh: freshOfRec(r) }));
      else {
        const { start, end } = passageRange(p);
        list = [{ r: info, lo: start, hi: end, split: false, fresh: freshOfRec(info) }];
      }
      spans[p] = list;
    }
    return list;
  };
  // The second pull pass (E42b) inlines this filter, with an early exit for speed: change the two together.
  // `one`: stop at the first ayah found (whether there is any, without the list). Of a passage surveyed by stretches,
  // only the stretches `want` accepts, each judged recited lately by its own interval.
  const ayahsOf = (p: number, from: number, want?: (r: Scheduled) => boolean, one = false) => {
    const out: number[] = [];
    for (const { r, lo, hi, split, fresh } of recordsOf(p)) {
      if (split && want && !want(r!)) continue;
      for (let id = from > lo ? from : lo; id <= hi; id++) {
        if (blocked[id] || !waits(id, fresh)) continue;
        out.push(id);
        if (one) return out;
      }
    }
    return out;
  };
  // A passage that would be owed to the walk were it not read in a piece of its own today: some ayah of it waits, of a
  // record the walk owes now (eligible, not resting: asked by the caller of a whole passage, here of each stretch, E8).
  const owes = (p: number) => {
    for (const { r, lo, hi, split, fresh } of recordsOf(p)) {
      if (split && !(eligibleRec(r!) && !resting(r!, now))) continue;
      for (let id = lo; id <= hi; id++) if (waits(id, fresh)) return true;
    }
    return false;
  };
  // The same, recited lately or not: what a surah the run has entered is read through (walkWhole). Of a passage part of
  // which is already taken today (rescue, a pulled piece, a check), what is left of it, so the two read as one stretch
  // (joinSegments) and nothing in it is read twice: before the piece as `walk` reads it (not recited lately), after it
  // everything (leaving its ayahs recited lately out there left a hole inside the run beside the piece: the surah read
  // in part, E40 review).
  const allOf = (p: number, from: number) => {
    const { start, end } = passageRange(p);
    let after = 0;
    for (let id = end; id >= start && !after; id--) if (blocked[id]) after = id + 1;
    if (!after) after = start;
    const info = byNumber.get(p);
    const out: number[] = [];
    for (let id = Math.max(start, from); id <= end; id++) {
      if (snapshot.state[id] !== AyahState.Memorized || masks.review?.[id] || blocked[id]) continue;
      if (id < after && !waits(id, freshOfRec(recordAt(info, id)))) continue;
      out.push(id);
    }
    return out;
  };
  // The ayahs of one record (a whole passage, or one stretch of it), and of a passage's records `want` accepts.
  const ayahsOfRec = (r: Scheduled) => (r.span ? ayahsOf(r.passage, r.span.start, (x) => x === r) : ayahsOf(r.passage, 0));
  const ayahsBy = (want: (r: Scheduled) => boolean) => (p: number, from: number) => ayahsOf(p, from, want);
  const block = (takes: Take[]) => {
    for (const t of takes) for (const id of t.ids) blocked[id] = 1;
  };
  const tasks: Task[] = [];

  // The floor (REPAIR_FLOOR): under "New first", whose older review is smaller, due repair the walk
  // does not reach is paid first (below), so it never waits for new work's sake. So too while a long
  // cycle is being phased down after the dial moved: the walk is still as slow as it was.
  const repairFloor = REPAIR_FLOOR && (split.levers.focus === 'new' || split.ramped);

  // The recent block, every day, stalest first when the day cannot hold it all; listed in mushaf order.
  // When it cannot all fit, the floor's lines (memorized in the last FLOOR_RECENT_DAYS days) go first.
  const recentTakes: Take[] = [];
  let recentLong = false;
  // On an "Only new today" day the recent review is the floor's lines only; the rest counts as skipped.
  let recentDropped = 0;
  const inFloor = (id: number) => snapshot.memorizedAt[id] > 0 && daysSince(snapshot.memorizedAt[id]) <= FLOOR_RECENT_DAYS;
  if (!skip.has('recent')) {
    const stalest = (a: Scheduled, b: Scheduled) =>
      dayKey(a.reviewedAt) < dayKey(b.reviewedAt) ? -1 : dayKey(a.reviewedAt) > dayKey(b.reviewedAt) ? 1 : a.passage - b.passage;
    // Young material (see YOUNG_DAYS) joins on its due days, after the recent when the day cannot hold both.
    const recent = passages.filter((p) => (p.recent || (p.young && isDueOn(p.dueDay, now))) && !exclude.has(p.passage));
    const room = Math.max(0, budget - spentReview);
    const all = recent.reduce((s, p) => s + ayahsOf(p.passage, 0).reduce((m, id) => m + AYAH_LINES[id] * p.perLine, 0), 0);
    const floorFirst = (p: Scheduled) => (ayahsOf(p.passage, 0).some(inFloor) ? 0 : 1);
    const youngLast = (p: Scheduled) => (p.young ? 1 : 0);
    const order = [...recent].sort((a, b) => (all > room + EPS ? floorFirst(a) - floorFirst(b) || youngLast(a) - youngLast(b) : 0) || stalest(a, b));
    let used = 0;
    // Young material takes its average day (its minutes over `youngEvery`, as `loadOf` costs it), stalest
    // first, never a lump: passages reviewed together come due together, and older review is sized on the average.
    const youngDay = passages.reduce((m, p) => (p.young && !exclude.has(p.passage) ? m + p.minutes / split.levers.youngEvery : m), 0);
    // It is closeness beyond what keeps the material, so it yields on a day too short for what is paid
    // before new work: the recent block, the cycle's older review, what is past its deadline and the
    // floor's due repair (below). A young passage at its own deadline waits no longer, so the step-down
    // never leaves it later than the walk would have.
    let ahead = Math.max(0, split.oldMinutes - spentOld);
    for (const p of passages) {
      if (exclude.has(p.passage)) continue;
      if (p.recent) ahead += p.minutes;
      else if (p.young || !p.reviewedAt) continue;
      else if (daysSince(p.reviewedAt) > deadlineDays(p.tier, p.interval)) ahead += p.minutes;
      else if (repairFloor && p.tier === 'repair' && isDueOn(p.dueDay, now)) ahead += p.minutes;
    }
    const youngRoom = Math.min(youngDay, Math.max(0, room - ahead));
    const squeezed = youngRoom < youngDay - EPS;
    const youngLate = (p: Scheduled) => !!p.reviewedAt && daysSince(p.reviewedAt) >= deadlineDays(p.tier, p.interval);
    let youngUsed = 0;
    for (const p of order) {
      if (p.young && !youngLate(p) && (squeezed || youngUsed > 0) && youngUsed + p.minutes > youngRoom + EPS) continue;
      const every = ayahsOf(p.passage, 0);
      // A lighter day keeps the floor's lines, and young material at its own deadline, which waits no longer on any day
      // (before the young block, such material was older review, read first when late on a lighter day).
      const ids = only === 'new' || (lighter && !(p.young && youngLate(p))) ? every.filter(inFloor) : every;
      if (only === 'new') for (const id of every) if (!inFloor(id)) recentDropped += AYAH_LINES[id] * p.perLine;
      if (!ids.length) continue;
      const fit = prefix(ids, p.perLine, room - used, recentTakes.length === 0);
      if (!fit.ids.length) break;
      recentTakes.push({ passage: p.passage, ids: fit.ids, minutes: fit.minutes, partial: fit.ids.length < ids.length });
      used += fit.minutes;
      if (p.young) youngUsed += fit.minutes;
      if (used > room + EPS) recentLong = true;
      if (fit.ids.length < ids.length) break;
    }
  }
  // What the floor kept off an "Only new" day counts as spent, as a skip's minutes do: new work does not grow by it.
  const recentTaken = minutesIn(recentTakes) + Math.min(recentDropped, Math.max(0, budget - spentReview - minutesIn(recentTakes)));

  // Older review: the day's minutes, from the cycle, or more while a backlog is due (up to the review cap).
  const old = passages.filter((p) => !p.recent && !p.young && !exclude.has(p.passage));
  const deadlineOf = (p: Scheduled) => deadlineDays(p.tier, p.interval);
  // A record's age in days, reckoned once a plan: the loops over older review ask it again and again (the second pull
  // pass alone looks at every late passage each day). Kept by passage with the review time it was reckoned for, and by
  // review time: the records of a passage surveyed by stretches (E8), each with its own review time, take turns.
  const ageAt = new Float64Array(TOTAL_PASSAGES + 1);
  const ageDays = new Float64Array(TOTAL_PASSAGES + 1);
  const ageOf = (p: Scheduled) => {
    if (!p.reviewedAt) return 0;
    if (ageAt[p.passage] !== p.reviewedAt) {
      ageAt[p.passage] = p.reviewedAt;
      ageDays[p.passage] = daysSince(p.reviewedAt);
    }
    return ageDays[p.passage];
  };
  let backlog = 0;
  for (const p of old) if (!resting(p, now) && isDueOn(p.dueDay, now)) backlog += p.minutes;
  const room = Math.max(0, reviewCap(load, settings) - recentTaken - spentRecent);
  // While new work is paused for repair, review may take the whole day: the walk goes on further.
  const oldDay = split.slowed === 'paused' ? Math.max(split.oldMinutes, room) : Math.max(split.oldMinutes, Math.min(backlog, room));
  const free = Math.max(0, budget - spentReview - recentTaken);
  const baseLeft = Math.max(0, Math.min(oldDay - spentOld, free));

  // How far round the walk comes each day, and so which resting passages it must take as it passes.
  // Overloaded (audit H1): sized to the minutes there are, which may run past LAP_MAX_DAYS, and
  // rescue and pulled pieces take a smaller share (OVERLOADED_PULL_SHARE) so the walk comes round.
  const tight = split.overloaded;
  // Keeping falls short (owner, 2026-12-04, G6, E42c): the minutes cannot keep what is memorized at the longest cycle
  // (`keepingShort`'s rule without the late count). New lines stay at what `allocate` gives, nothing, whatever the day's
  // review leaves; its unused minutes go to late review (the second pull pass) or stay unused. Relearning (the
  // floor) is sized as before. A session asked for is the reciter's own.
  const keepShort = !session && keepMinutes(load, settings) > settings.minutes + OVERLOAD_SLACK;
  const pullShare = tight ? OVERLOADED_PULL_SHARE : PULL_SHARE;
  const lap = tight ? lapDays(old, baseLeft, settings, split.cycle, now, true) : lapDays(old, Math.max(split.oldMinutes, baseLeft), settings, split.cycle, now);
  const lapEnd = shiftDay(today, lap);
  const eligibleRec = (p: Scheduled) => !p.recent && !p.young && !exclude.has(p.passage) && (!resting(p, now) || p.dueDay <= lapEnd);
  const eligible = some(eligibleRec);
  // Taken ahead of its due day: every stretch the walk would read of it is resting.
  const early = (p: Scheduled) => ((p as Merged).parts ? (p as Merged).parts!.every((r) => !eligibleRec(r) || resting(r, now)) : resting(p, now));
  // Whether a record is past its deadline, reckoned once a plan for each record (its age, tier and interval are fixed in it).
  const lateKnown = new Map<Scheduled, boolean>();
  const isLateRec = (p: Scheduled) => {
    let late = lateKnown.get(p);
    if (late === undefined) lateKnown.set(p, (late = p.reviewedAt > 0 && ageOf(p) > deadlineOf(p)));
    return late;
  };
  const isLate = some(isLateRec);

  // Where the walk begins: where the last recited old review left off, or (before there is one) the material reviewed longest ago.
  let begin = agenda.walk ?? 0;
  if (!begin) {
    let best: Scheduled | null = null;
    for (const p of old) {
      if (!eligibleRec(p)) continue;
      if (!best || dayKey(p.reviewedAt) < dayKey(best.reviewedAt)) best = p;
    }
    if (best) {
      const ids = ayahsOfRec(best);
      const oldestDay = ids.reduce((m, id) => (dayKey(snapshot.reviewedAt[id]) < m ? dayKey(snapshot.reviewedAt[id]) : m), '9999');
      begin = ids.find((id) => dayKey(snapshot.reviewedAt[id]) === oldestDay) ?? passageRange(best.passage).start;
    } else begin = 1;
  }

  // First pass: where the walk alone would go today. What it reaches needs no separate piece.
  // Whole surahs (walkWhole) while review is within its deadlines and the day can pay for it: overloaded, or with
  // anything late, every minute of older review goes where it is most needed, passage by passage (`walk`). With late
  // material on a day not overloaded, the run (below, not this pass) still reads whole surahs once the late material is
  // paid first (E12, `WHOLE_WITH_LATE`).
  const anyLate = old.some((p) => p.reviewedAt > 0 && ageOf(p) > deadlineOf(p));
  let keepWhole = !tight && !anyLate;
  // A stretch taken in a piece of its own (rescue, a pulled piece) brings with it the other stretches of its passage the
  // walk would take now (eligible, not resting: `sibling`), so the passage is read once rather than stretch by stretch on
  // different days; a resting stretch stays out (E8 with E13's coordination, PLAN §7.9).
  const sibling = (x: Scheduled) => eligibleRec(x) && !resting(x, now);
  const withSiblings = (r: Scheduled, one = false) => (r.span ? ayahsOf(r.passage, 0, (x) => x === r || sibling(x), one) : ayahsOf(r.passage, 0, undefined, one));
  const inOld = (p: Scheduled) => !p.recent && !p.young && !exclude.has(p.passage);
  // Today's rescue, chosen below (Rescue): declared before the walks that read it, the first pass among them, which runs
  // before it is chosen and so sees none.
  let rescue: { take: Take; info: Scheduled } | null = null;
  // By whole surahs the rescued passage ends the run too: reading on through it would read it in two pieces. Passage by
  // passage the run reads on through it, past the rescue's ayahs, and the rescue is read in the run's piece where it
  // falls (below: E51), except a stretch rescued from a passage surveyed by stretches (E8), which ends it too: the rescue
  // reads with it the stretches the walk would take now (`withSiblings`), and the rest of that passage need not follow it.
  const runWalk = (whole: boolean, start: number, limit: number, over: number, lateRoom = 0, late: (p: Scheduled) => boolean = () => false, taken: (p: number) => boolean = () => false) =>
    whole
      ? walkWhole(byNumber, ayahsBy(eligibleRec), allOf, eligible, inOld, start, limit, Math.min(dayAllowance(budget), over), early, lateRoom, late, (n) => taken(n) || rescue?.take.passage === n, owes)
      : walk(byNumber, ayahsBy(eligibleRec), eligible, start, limit, false, early, lateRoom, late, (n) => taken(n) || (rescue?.take.passage === n && !!byNumber.get(n)?.parts));
  const reach = !skip.has('old') ? runWalk(keepWhole, begin, baseLeft, Math.max(0, free - baseLeft)) : null;
  const inReach = new Set(reach?.takes.map((t) => t.passage) ?? []);
  // Late material (past its deadline) the walk does not reach today is paid first, up to the whole
  // day: on top of the day's usual older review, out of new work's time, and only for those pieces.
  let pastDue = 0;
  const wholeInReach = new Set(reach?.takes.filter((t) => !t.partial).map((t) => t.passage) ?? []);
  // The passage the walk begins in, entered mid-way (it stopped inside it), may hold ayahs before where it begins that
  // are due by their own last review: the walk has passed them, and reading on would leave them a whole lap. The run
  // begins at the first of them today and reads on in order (E43: as a piece of their own they were marked overdue though
  // not late, could not be cut by the hard limit, and on a short day were read in part beside the run: one passage in two
  // pieces, and review over the budget). Late material is paid first: the passage is not counted as in reach.
  const startPassage = passageOfAyah(Math.min(Math.max(1, begin), TOTAL_AYAHS));
  const behind: number[] = [];
  {
    const p = byNumber.get(startPassage);
    if (!skip.has('old') && p && inOld(p) && !resting(p, now) && inReach.has(startPassage) && begin > passageRange(startPassage).start) {
      // Of a passage surveyed by stretches (E8), the stretches owed now (not resting), each by its own interval.
      for (const id of ayahsOf(startPassage, 0, (r) => eligibleRec(r) && !resting(r, now))) {
        if (id >= begin) break;
        const at = snapshot.reviewedAt[id];
        if (!at || snapshot.unknownAge?.[id] || daysSince(at) >= (recordAt(p, id) ?? p).interval) behind.push(id);
      }
    }
    if (behind.length) wholeInReach.delete(startPassage);
  }
  for (const p of old) if (!wholeInReach.has(p.passage) && p.reviewedAt && ageOf(p) > deadlineOf(p)) pastDue += p.minutes;
  // What a tail must never delay (E11; owner, 2026-12-08: overdue review and repair keep their minutes): material past or
  // at its deadline, and repair, or a passage softened by a Shaky on firm material, due today (as the pieces pull it).
  const owedFirst = (p: Scheduled) =>
    p.reviewedAt > 0 && (ageOf(p) >= deadlineOf(p) || ((p.tier === 'repair' || (p.softened && p.tier === 'standard')) && isDueOn(p.dueDay, now)));
  // The floor's due repair (`repairFloor`, above) the walk does not reach is paid first in the same way.
  const floorDue = (p: Scheduled) => repairFloor && p.tier === 'repair' && p.reviewedAt > 0 && isDueOn(p.dueDay, now) && ageOf(p) <= deadlineOf(p);
  let repairOwed = 0;
  for (const p of old) if (!wholeInReach.has(p.passage) && floorDue(p)) repairOwed += p.minutes;
  const extra = !skip.has('old') ? Math.max(0, Math.min(pastDue + repairOwed, free - baseLeft)) : 0;
  const oldLeft = baseLeft + extra;

  // Rescue: the weakest slipping passage the walk does not reach, paid from the day's older review (`rescue`, above).
  if (!skip.has('rescue')) {
    const slipping = old
      .filter((p) => !inReach.has(p.passage) && p.strength < RESCUE_BELOW)
      .sort((a, b) => a.strength - b.strength || a.passage - b.passage)[0];
    // What rescue is for: the slipping record's own ayahs that wait (of a passage surveyed by stretches, E8, the weak
    // stretch's). None (all recited lately): no rescue from it, as for a passage with nothing to read; its siblings are
    // never rescued on their own.
    const own = slipping && oldLeft > EPS ? ayahsOfRec(slipping) : [];
    if (slipping && own.length) {
      let ids = withSiblings(slipping);
      // Each ayah at its own record's pace (a sibling at its stretch's, not the weak stretch's).
      const info = byNumber.get(slipping.passage);
      const costOf = (id: number) => AYAH_LINES[id] * (recordAt(info, id) ?? slipping).perLine;
      // A slipping stretch of a short surah (E8) is read with the surah when the whole surah fits the rescue share, else
      // alone (D-B; a justified break: the rest is held at another tier).
      if (slipping.span && !tight && isShortPassage(slipping.passage) && ids.length) {
        const whole = ayahsOf(slipping.passage, 0);
        if (whole.reduce((m, id) => m + costOf(id), 0) <= oldLeft * PULL_SHARE + EPS) ids = whole;
      }
      // At most PULL_SHARE of the day (overloaded: OVERLOADED_RESCUE_SHARE), so the walk keeps moving; the rest of a long passage comes next time.
      const share = oldLeft * (tight ? OVERLOADED_RESCUE_SHARE : PULL_SHARE);
      let fit = prefixBy(ids, costOf, share, true);
      // The slipping stretch is what rescue is for (E8): siblings before it in the passage come only when the rescue still
      // holds all of it, else it begins at the stretch (siblings after it may still follow), as a late stretch's piece does.
      if (slipping.span && own[0] > ids[0] && !own.every((id) => fit.ids.includes(id))) {
        ids = ids.filter((id) => id >= own[0]);
        fit = prefixBy(ids, costOf, share, true);
      }
      // A whole short surah is rescued whole when a tenth of the budget (DAY_OVER_SHARE) beyond the share pays for it, out of the run's
      // minutes (rescue is paid from older review); never overloaded (H1). Otherwise divided as before (E9, D-B).
      const cost = ids.reduce((m, id) => m + costOf(id), 0);
      if (!tight && fit.ids.length < ids.length && isShortPassage(slipping.passage) && ids[0] === passageRange(slipping.passage).start && cost <= Math.min(oldLeft, oldLeft * PULL_SHARE + DAY_OVER_SHARE * budget) + EPS)
        fit = { ids, minutes: cost };
      if (fit.ids.length) {
        rescue = { take: { passage: slipping.passage, ids: fit.ids, minutes: fit.minutes, partial: fit.ids.length < ids.length }, info: slipping };
        block([rescue.take]);
      }
    }
  }
  const afterRescueAll = Math.max(0, oldLeft - (rescue?.take.minutes ?? 0));
  // Overloaded: rescue, checks, assigned review and pulled pieces share one OVERLOADED_PULL_SHARE of
  // the day's older review between them (beyond the minutes found for late material), never more.
  const piecesLeft = (spent: number) => (tight ? Math.max(0, oldLeft * OVERLOADED_PULL_SHARE - (rescue?.take.minutes ?? 0) - spent) : Infinity);

  // By heart at its yearly check: read as part of old review, from the day's older review (never
  // from the minutes kept for late material), at most PULL_SHARE of it, soonest due first. A check
  // that does not fit today, or fits only in part, is first in line tomorrow (it stays due).
  const checkTakes: Take[] = [];
  if (!skip.has('old')) {
    const room = Math.min(Math.max(0, afterRescueAll - extra) * pullShare, piecesLeft(0));
    let used = 0;
    const due = checks
      .filter((c) => isDueOn(c.dueDay, now) && !exclude.has(c.passage))
      .sort((a, b) => (a.dueDay < b.dueDay ? -1 : a.dueDay > b.dueDay ? 1 : a.passage - b.passage));
    for (const c of due) {
      const ids = checkIds(c.item, snapshot, c.dueDay).filter((id) => !blocked[id]);
      if (!ids.length) continue;
      const first = AYAH_LINES[ids[0]] * c.perLine;
      const fit = prefix(ids, c.perLine, room - used, checkTakes.length === 0 && afterRescueAll - extra >= first - EPS);
      if (!fit.ids.length) break;
      const take = { passage: c.passage, ids: fit.ids, minutes: fit.minutes, partial: fit.ids.length < ids.length };
      checkTakes.push(take);
      used += fit.minutes;
      block([take]);
      if (take.partial) break;
    }
  }
  // A class's assigned review (lib/assigned): the memorized ayahs of each range not recited since it was
  // set, soonest due first, read as pieces of old review from the same share of the day's older review
  // the checks have (never from the minutes kept for late material). What the walk reads today anyway,
  // the recent block, and what is set aside or by heart are not asked for; what does not fit stays for
  // tomorrow. Asked for even when recited lately (FRESH_SHARE): the teacher asked after that.
  // Late review comes first: on a day whose late material (or the floor's due repair) does not all
  // fit in the minutes found for it, nothing assigned is read, and the day is the plain one.
  const assignedTakes: Take[] = [];
  const assignedPassages = new Set<number>();
  if (!skip.has('old') && agenda.assigned?.length && pastDue + repairOwed <= extra + EPS) {
    // Late material in the walk's reach comes first too: assigned review leaves the walk the minutes to get through it.
    let reachLate = 0;
    let sum = 0;
    for (const t of reach?.takes ?? []) {
      sum += t.minutes;
      const p = byNumber.get(t.passage);
      if (p && isLate(p)) reachLate = sum;
    }
    const room = Math.min(Math.max(0, afterRescueAll - extra) * pullShare, Math.max(0, afterRescueAll - extra - reachLate), piecesLeft(0)) - minutesIn(checkTakes);
    let used = 0;
    fill: for (const a of assignedReviews(agenda.assigned)) {
      const since = sinceOf(a);
      for (let n = passageOfAyah(a.range.start); n <= passageOfAyah(a.range.end); n++) {
        const p = byNumber.get(n);
        if (!p || p.recent || p.young || exclude.has(n) || inReach.has(n) || assignedPassages.has(n) || rescue?.take.passage === n) continue;
        const whole = passageRange(n);
        const ids: number[] = [];
        for (let id = Math.max(whole.start, a.range.start); id <= Math.min(whole.end, a.range.end); id++) {
          if (reviewWaits(snapshot, id, since) && !masks.review?.[id] && !blocked[id]) ids.push(id);
        }
        if (!ids.length) continue;
        const first = AYAH_LINES[ids[0]] * p.perLine;
        const fit = prefix(ids, p.perLine, room - used, assignedTakes.length === 0 && checkTakes.length === 0 && afterRescueAll - extra >= first - EPS);
        if (!fit.ids.length) break fill;
        const take = { passage: n, ids: fit.ids, minutes: fit.minutes, partial: fit.ids.length < ids.length };
        assignedTakes.push(take);
        assignedPassages.add(n);
        used += fit.minutes;
        block([take]);
        if (take.partial) break fill;
      }
    }
  }
  const checked = minutesIn(checkTakes) + minutesIn(assignedTakes);
  const afterRescue = Math.max(0, afterRescueAll - checked);

  // Pieces pulled forward: set-aside material back early; then material needing repair that is
  // due, what is past its deadline, and what the walk would reach only after it, longest late first.
  type Pull = { takes: Take[]; role: 'overdue' | 'returned' | 'check' | 'assigned'; reason?: ReturnReason };
  const pulls: Pull[] = [];
  // Minutes tails took past their piece's room today (E11): the run's to pay (the run is sized after the pieces).
  let tailsPaid = 0;
  // The day's free minutes beyond its older review and those found for late material (new work's time),
  // and how much of them late passages that did not otherwise fit took (see the overdue pieces below).
  const spare = Math.max(0, free - baseLeft - extra);
  let spareUsed = 0;
  if (!skip.has('old')) {
    const candidates: { p: Scheduled; role: 'overdue' | 'returned'; reason?: ReturnReason; ids: number[]; late: number }[] = [];
    // No passage is in two pieces: one read as assigned review is not pulled again.
    const seen = new Set<number>(assignedPassages);
    for (const back of agenda.returned) {
      if (back.purpose !== 'review' || (back.reason !== 'weak' && back.reason !== 'overdue')) continue;
      const since = startOf(back.day);
      for (let n = passageOfAyah(back.range.start); n <= passageOfAyah(back.range.end); n++) {
        const p = byNumber.get(n);
        if (!p || p.recent || p.young || exclude.has(n) || inReach.has(n) || seen.has(n) || rescue?.take.passage === n) continue;
        const ids = ayahsOf(n, back.range.start).filter((id) => id <= back.range.end && snapshot.reviewedAt[id] < since);
        if (!ids.length) continue;
        seen.add(n);
        candidates.push({ p, role: 'returned', reason: back.reason, ids, late: Infinity });
      }
    }
    // When the walk would reach each passage: minutes of eligible material ahead of it, at today's pace.
    const ahead = new Map<number, number>();
    {
      let minutes = 0;
      const from = passageOfAyah(Math.min(Math.max(1, begin), TOTAL_AYAHS));
      for (let i = 0; i < TOTAL_PASSAGES; i++) {
        const n = ((from - 1 + i) % TOTAL_PASSAGES) + 1;
        const p = byNumber.get(n);
        if (!p || !eligible(p)) continue;
        ahead.set(n, minutes);
        minutes += p.minutes;
      }
    }
    const perWeek = oldLeft * activeDays(settings);
    const pullResting = split.levers.focus !== 'balanced' || switchedLately(settings, now);
    // "Fix my weak spots" (lib/motives): material needing repair comes forward from this share of its interval, not only once due.
    const repairFrom = split.levers.repairFrom;
    for (const p of old) {
      // A resting passage waits for the walk, unless the walk is slower than the lap rule assumed (see PULL_RESTING).
      if (inReach.has(p.passage) || seen.has(p.passage) || rescue?.take.passage === p.passage || !p.reviewedAt || (resting(p, now) && !(pullResting && eligibleRec(p)))) continue;
      // On a cycle longer than the plain plan's (New first, or one being phased down), a standard passage may
      // drift below the repair line before its deadline, and would be late the day it did: it is judged by that day.
      const deadline = split.cycle > CYCLE_MAX && p.tier === 'standard' ? Math.min(deadlineOf(p), repairDayOf(p.recorded, snapshot.recall?.[passageRange(p.passage).start] ?? 1)) : deadlineOf(p);
      const age = ageOf(p);
      // Material needing repair is never left to the lap: once due (or, for "Fix my weak spots",
      // part-way there), it comes forward; so does a passage softened by a Shaky on firm material
      // (`softenedInterval`) once due. Sorted after anything later than it, as all early pieces are.
      const repairDue =
        (p.tier === 'repair' && (isDueOn(p.dueDay, now) || (repairFrom !== null && age >= Math.ceil(p.interval * repairFrom)))) ||
        (p.softened && p.tier === 'standard' && isDueOn(p.dueDay, now));
      // Calendar days until the walk gets there; a passage it cannot reach at all counts as far off.
      const wait = perWeek > EPS ? Math.floor(((ahead.get(p.passage) ?? Infinity) / perWeek) * 7) : Infinity;
      const late = age + wait - deadline;
      if (!repairDue && (late <= 0 || age < deadline - LOOKAHEAD_DAYS)) continue;
      // Whether it has anything to read now (the pieces below work out what, as the day's takes block ayahs).
      if (withSiblings(p, true).length) candidates.push({ p, role: 'overdue', ids: [], late: age - deadline });
    }
    candidates.sort((a, b) => (a.role === b.role ? b.late - a.late || a.p.passage - b.p.passage : a.role === 'returned' ? -1 : 1));
    // Never past what rescue and the checks leave (`afterRescue`): rescue's share is of the day's older review with the
    // minutes found for late material, so it can spend some of them, and the pieces' room then held more than was left
    // (review 8.036 on 8 minutes: sixth review of E8). Late material may still take new work's time beyond it (`spare`).
    const pullRoom = Math.min(Math.min(Math.max(0, (afterRescue - extra) * pullShare), piecesLeft(checked)) + extra, afterRescue);
    let used = 0;
    // Back early from being set aside: each its own piece.
    for (const c of candidates.filter((x) => x.role === 'returned')) {
      const fit = prefix(c.ids, c.p.perLine, pullRoom - used, pulls.length === 0 && afterRescue >= AYAH_LINES[c.ids[0]] * c.p.perLine);
      if (!fit.ids.length) break;
      const take = { passage: c.p.passage, ids: fit.ids, minutes: fit.minutes, partial: fit.ids.length < c.ids.length };
      pulls.push({ takes: [take], role: c.role, reason: c.reason });
      used += fit.minutes;
      block([take]);
      if (fit.ids.length < c.ids.length) break;
    }
    // Overdue: pieces read in order like the run, each from the passage that has waited longest
    // (of those not yet taken) on through the late or due material right after it, outside today's run.
    // Records (a stretch, a whole passage) and, for a passage back from being set aside, its merged entry: all of it joins.
    const pullable = new Set<Scheduled>(candidates.map((c) => c.p));
    const candidatePassages = new Set(candidates.map((c) => c.p.passage));
    // No passage is in two pieces in a day.
    const pulledPassages = new Set(pulls.flatMap((x) => x.takes.map((t) => t.passage)));
    if (rescue) pulledPassages.add(rescue.take.passage);
    for (const n of assignedPassages) pulledPassages.add(n);
    const joinsRec = (p: Scheduled) =>
      !p.recent &&
      !p.young &&
      !exclude.has(p.passage) &&
      !inReach.has(p.passage) &&
      !pulledPassages.has(p.passage) &&
      (pullable.has(p) || pullable.has(byNumber.get(p.passage)!) || (!resting(p, now) && isDueOn(p.dueDay, now)) || (candidatePassages.has(p.passage) && sibling(p)));
    const joins = some(joinsRec);
    let overduePieces = 0;
    // Past-deadline material is paid first up to the whole day. The minutes found for it (`extra`) count
    // late passages alone, but a late piece reads on through the due material after it and can use them
    // up, leaving other late passages out while new work's time sits unplanned and new work is held. So
    // a late passage that does not fit is read from that time too (`spare`), on its own and through the
    // late material after it only: never due material on new work's time.
    const lateOnes = new Set<Scheduled>(candidates.filter((x) => x.role === 'overdue' && x.late > 0).map((x) => x.p));
    const lateJoinsRec = (p: Scheduled) => lateOnes.has(p) && joinsRec(p);
    const lateJoins = some(lateJoinsRec);
    for (const late of candidates.filter((x) => x.role === 'overdue')) {
      // Material already past its deadline is paid first, in as many pieces as it takes; the cap is for the rest
      // (and does not hold the floor's due repair either).
      if (late.late <= 0 && !floorDue(late.p) && overduePieces >= MAX_OVERDUE_PIECES) continue;
      if (pulledPassages.has(late.p.passage)) continue;
      let ids = withSiblings(late.p);
      if (!ids.length) continue;
      // A stretch past its deadline is what its piece is for (E8 with E13's coordination): its siblings before it in the
      // passage come only if the piece still reaches it, else the piece begins at the stretch (the siblings after it may
      // still follow). Not for material only nearing its deadline, whose siblings are read with it as before.
      const own = late.p.span ? ayahsOfRec(late.p)[0] : undefined;
      const left = pullRoom - used;
      // The room for a piece beginning at `from`: what is left of the pieces' room, or for the day's first piece its
      // first ayah alone when that is all there is room for. The walk reads a first ayah whatever its limit, so it is
      // priced as the walk prices it: at its passage's pace (`byNumber`: of a passage surveyed by stretches, its records'
      // paces over their lines), not the piece's own record's. (E8, delta review: a piece for a settled stretch began at
      // the repair stretch before it, its room found at the settled pace; review 8.008 of 8, three juz at 8, partial,
      // seed 10, day 132.)
      const roomFrom = (from: number) => {
        const first = AYAH_LINES[from] * (byNumber.get(late.p.passage) ?? late.p).perLine;
        return left >= first - EPS ? left : pulls.length === 0 && afterRescue >= first - EPS ? first : 0;
      };
      let room = roomFrom(ids[0]);
      // A short surah finished past the pieces' share takes it from the run's minutes (the run is sized after the
      // pieces), within a tenth of the budget (DAY_OVER_SHARE: the minutes allowance would starve a small day's run); not
      // overloaded (H1: the pieces keep their quarter) and not while late material is paid from new work's time (the run
      // is then not shortened by the pieces). Never past what the run can give up: `afterRescue` less the pieces' room,
      // this piece's included, so the pieces never pass `afterRescue`. (No tail paid earlier the same day needs taking off:
      // a piece that finished one spent the pieces' whole room, below, so no piece follows it.)
      const shortOverOf = (r: number) => (tight || extra > EPS ? 0 : Math.min(DAY_OVER_SHARE * budget, Math.max(0, afterRescue - Math.max(used + r, pullRoom))));
      // A tail is finished (E11) within the same over-room minutes, and only while nothing owed first waits anywhere in
      // older review (`owedFirst`, of each record: a stretch of a passage surveyed by stretches, E8, owes for itself): the
      // tail is the run's to pay, and the run it shortens may then stop before such a passage in its reach (due repair
      // waited a day that way), or a later piece may lose its room to it.
      const owedWaits = old.some((p) => p.passage !== late.p.passage && owedFirst(p) && !pulledPassages.has(p.passage));
      const pieceFrom = (from: number) => {
        const shortOver = shortOverOf(room);
        return room > EPS ? walk(byNumber, ayahsBy(joinsRec), joins, from, room, true, undefined, 0, isLate, () => false, oldLeft, shortOver, owedWaits ? 0 : shortOver) : null;
      };
      let piece = pieceFrom(ids[0]);
      // (No room for a sibling's first ayah is a piece that does not reach the stretch either.)
      if (late.late > 0 && own !== undefined && own > ids[0] && !piece?.takes.some((t) => t.ids.includes(own))) {
        ids = ids.filter((id) => id >= own);
        room = roomFrom(own);
        piece = pieceFrom(own);
      }
      let fromSpare = 0;
      const whole = !!piece?.takes.length && piece.takes[0].passage === late.p.passage && !piece.takes[0].partial;
      if (late.late > 0 && !whole && spare - spareUsed > EPS) {
        const base = Math.max(0, left);
        const wider = walk(byNumber, ayahsBy(lateJoinsRec), lateJoins, ids[0], base + spare - spareUsed, true);
        // Only within what new work's time has left: the walk takes a first ayah past its limit (a piece reads at least
        // one), which here would pass the budget (ten juz at 45, the eight-day forecast's 2026-11-20: review 45.205).
        if (wider.minutes > (piece?.minutes ?? 0) + EPS && wider.minutes <= base + spare - spareUsed + EPS) {
          fromSpare = Math.max(0, wider.minutes - base);
          piece = wider;
        }
      }
      if (!piece) break;
      if (!piece.takes.length) continue;
      pulls.push({ takes: piece.takes, role: 'overdue' });
      overduePieces++;
      // A piece that finished a tail (E11, `finishesTail`) spends its whole room; only what the tail took past it is the
      // run's to pay (`tailsPaid`). Counted once: the room is not left to later pieces as well (they read the first ayah
      // or two of another passage in it, and with a short surah's or another tail's over-room minutes passed `afterRescue`:
      // review fix). The pieces' room spent, the loop ends at the next candidate.
      const tailOverRoom = !fromSpare && piece.tail ? Math.max(0, piece.minutes - room) : 0;
      used += piece.minutes - fromSpare - tailOverRoom;
      tailsPaid += tailOverRoom;
      spareUsed += fromSpare;
      block(piece.takes);
      for (const t of piece.takes) pulledPassages.add(t.passage);
    }
  }
  const pulled = pulls.reduce((s, x) => s + minutesIn(x.takes), 0);
  // The yearly checks are read with the day's pieces.
  if (checkTakes.length) pulls.push(...checkTakes.map((take) => ({ takes: [take], role: 'check' as const })));
  // And so is assigned review.
  if (assignedTakes.length) pulls.push(...assignedTakes.map((take) => ({ takes: [take], role: 'assigned' as const })));

  // Second pass: the run, with what is left.
  // Minutes kept for late material that pulled pieces did not use may finish a late passage the run ends in.
  // (What late passages took of new work's time is beyond these minutes: it is not the run's to give.)
  const pulledInRoom = pulled - spareUsed;
  // As the pieces' room: of what rescue and the checks left.
  const lateLeft = Math.max(0, Math.min(extra, afterRescue) - pulledInRoom);
  // The run ends before a passage read in a piece of its own today, so the two are one stretch
  // (joinSegments) rather than the run reading on either side of the piece.
  const pulledToday = new Set(pulls.flatMap((x) => x.takes.map((t) => t.passage)));
  const taken = (n: number) => pulledToday.has(n);
  const runLimit = Math.max(0, afterRescue - extra - Math.max(0, pulledInRoom - extra));
  // A surah finished past the run's minutes uses the day's allowance (DAY_OVER_*, capped in `runWalk`), never past
  // the budget for review: new work keeps its minutes and gives up only its own allowance (see `surahOver` below),
  // so the day stays within it.
  const runOver = () => Math.max(0, free - runLimit - pulled - checked - (rescue?.take.minutes ?? 0));
  const runFrom = behind.length ? behind[0] : begin;
  // The run, by whole surahs or passage by passage, with what it may use (`runCap`) and its allowance (for the trace).
  const runOf = (whole: boolean): { run: Walk; runCap: number; runAllowance: number } => {
    let run = runWalk(whole, runFrom, runLimit, runOver(), lateLeft, isLate, taken);
    let runCap = runLimit;
    // The minutes past the run's limit a surah owed today may take (walkWhole's `over`, as `runWalk` caps it): for the trace.
    let runAllowance = whole ? Math.min(dayAllowance(budget), runOver()) : 0;
    // Late material in the first pass's reach was not counted as late material to pay first, since the
    // walk would read it. When rescue and pulled pieces leave the run too little to get there, it is paid
    // first after all: the run takes what it needs to get as far as the last such passage, out of the
    // day's free minutes beyond its older review (new work's time), as late material the walk does not
    // reach is. (Without this the walk could stand still day after day before a passage none of them
    // counted, holding new work back for lateness while the day went half unused; under the 'juz' order
    // a motive or focus made material up to 7 days late on 10 minutes that way.)
    if (reach) {
      const read = new Set(run.takes.filter((t) => !t.partial).map((t) => t.passage));
      let owed = 0;
      let sum = 0;
      for (const t of reach.takes) {
        sum += t.minutes;
        const p = byNumber.get(t.passage);
        if (p && !read.has(t.passage) && !pulledToday.has(t.passage) && isLate(p)) owed = sum;
      }
      const room = Math.max(0, spare - spareUsed);
      const short = Math.min(Math.max(0, owed - runLimit), room);
      if (short > EPS) {
        const longer = runWalk(whole, runFrom, runLimit + short, Math.max(0, runOver() - short), lateLeft, isLate, taken);
        if (longer.minutes > run.minutes + EPS) {
          run = longer;
          runCap = runLimit + short;
          runAllowance = whole ? Math.min(dayAllowance(budget), Math.max(0, runOver() - short)) : 0;
        }
      }
    }
    return { run, runCap, runAllowance };
  };
  // Second pull pass (E42b, E42c): minutes the run left of its own (it stopped before a resting passage it may only read
  // whole, or with less than SPLIT_FROM of the next passage room) go to late material left out of the day (past its
  // deadline, `isLate`: `deadlineDays`' rule), longest late first; otherwise they stay new work's, or, while keeping falls
  // short (`keepShort`: new work gets nothing), unused. (Material at its deadline today, not yet late, was read here too:
  // marked Overdue though not late and uncut by the hard limit, as E43 F1 was; it is not, review fix 2026-12-08.) (Due material read in them, on from where the run stopped, was built
  // and measured: the passage the run stopped before then waited longer, and the longest gap at 15 juz and the whole
  // Quran on short days grew by days; not kept.) Whole passages only (beginning a late passage in part left its tail late for days at seed 505).
  // Within the run's minutes, so never past the budget for review; the walk does not move for them. This is also what
  // keeps E42a's cases within their deadlines: a passage stepped over at a wrap against a lap the pieces made too short
  // is read in minutes the run leaves once late, instead of waiting for the pieces' share (sizing the lap and lookahead
  // from the run's expected minutes instead was measured: more pieces and more lateness elsewhere, not kept).
  // Worked out for a run, committed below for the run chosen.
  let lateOrdered: { p: Scheduled; by: number }[] | null = null;
  const lateOrder = () =>
    (lateOrdered ??= old
      .filter((p) => p.reviewedAt > 0 && isLate(p))
      .map((p) => ({ p, by: ageOf(p) - deadlineOf(p) }))
      .sort((a, b) => b.by - a.by || a.p.passage - b.p.passage));
  const leftoverOf = (run: Walk, runCap: number): Take[] => {
    const takes: Take[] = [];
    let left = Math.max(0, runCap - run.minutes);
    if (left <= EPS) return takes;
    const inRun = new Set(run.takes.map((t) => t.passage));
    const out = (p: Scheduled) => p.reviewedAt > 0 && !inRun.has(p.passage) && !pulledToday.has(p.passage) && rescue?.take.passage !== p.passage;
    // Not when overloaded (H1; owner, 2026-12-08): the rotation is what brings the oldest material round there. Late
    // passages read out of the rotation's order fall out of step with it: the walk next reaches one inside its freshness
    // window (FRESH_SHARE of its interval), passes it as recited lately and comes back a whole lap later (whole Quran at
    // 30 minutes: longest gap 62 to 77 days against its bound of 66, with the run's minutes and pace unchanged).
    // Continuing the rotation in these minutes instead (dividing the next passage below SPLIT_FROM) nearly doubled the
    // passages cut: not kept. The minutes stay unused (CLOSURE E44).
    // Each passage's lateness is reckoned once, not twice a comparison; the same values, so the same order. Late older
    // review in that order is worked out once a plan (`lateOrder`); what the run read is left out of it here.
    const lateOnes = tight ? [] : lateOrder().filter(({ p }) => out(p));
    // A passage surveyed by stretches is read once, its late stretch with the siblings: another late stretch of it is in
    // that read, or waits with it (E8).
    const seen = new Set<number>();
    for (const { p } of lateOnes) {
      if (left <= EPS) break;
      if (seen.has(p.passage)) continue;
      // Its waiting ayahs (`withSiblings`: of a passage surveyed by stretches, E8, the late stretch with the siblings the
      // walk would take now, each by its own freshness and pace), given up once they cost more than is left: the sum only
      // grows, so such a passage is passed either way, without every ayah's last review reckoned. One that fits is summed
      // whole, in the same order. (Nothing here is blocked until the run is chosen; each late passage is another passage,
      // so the same ayahs wait.)
      const ids: number[] = [];
      let cost = 0;
      for (const { r, lo, hi, split, fresh } of recordsOf(p.passage)) {
        if (split && p.span && r !== p && !sibling(r!)) continue;
        const perLine = (r ?? p).perLine;
        for (let id = lo; id <= hi && cost <= left + EPS; id++) {
          if (blocked[id] || !waits(id, fresh)) continue;
          ids.push(id);
          cost += AYAH_LINES[id] * perLine;
        }
        if (cost > left + EPS) break;
      }
      if (!ids.length || cost > left + EPS) continue;
      takes.push({ passage: p.passage, ids, minutes: cost, partial: false });
      seen.add(p.passage);
      left -= cost;
    }
    return takes;
  };
  // Late material the first pass counted on reaching (E46): its passage in the first pass's reach, so neither late
  // material to pay first (`pastDue`) nor a pull candidate, while rescue and the pieces left the run too little to get to
  // it (or the run ended inside its passage, short of it). Read from the minutes left unused once the run and every pull
  // are placed (new work's among them: while such material waits, new work is held), whole or not at all, longest late
  // first, after the second pull pass and as it reads (of a passage surveyed by stretches, E8, the late stretch with the
  // siblings the walk would take now, each at its own pace), not when overloaded. The first pass, the pull candidates and their
  // order are untouched (late material in the reach ranked as the pieces' own, LATE_IN_REACH, was built and measured on
  // 2026-12-09 and not kept: CLOSURE E46). Of a passage the run read in part, what follows where the run stopped, which
  // the day's piece joins to it, judged late on those ayahs alone, each by its own last review at its own record's tier (`daysPastDeadline`), and
  // ranked by them: a remainder holding due ayahs and no late one waits, its minutes unused (fifth review, 2026-12-10:
  // judged by its passage, 4 of 100 such reads held none late, and read as late material `fitLimit` never cuts). Such a
  // passage keeps the round's reason (`finishedRun`): the round reached it, and this only finished it.
  // Worked out for a run and its second pull pass, so that the choice of run below counts it, and committed for the run
  // chosen (sixth review, 2026-12-10: E12's choice counted the run and the second pass alone, and chose whole surahs whose
  // allowance left this too few minutes for a late passage it would have read after the run passage by passage).
  const lateInReachOf = (run: Walk, leftover: Take[]): { take: Take; inRun: boolean }[] => {
    const out: { take: Take; inRun: boolean }[] = [];
    if (skip.has('old') || tight) return out;
    let unused = free - (run.minutes + pulled + checked + minutesIn(leftover) + (rescue?.take.minutes ?? 0));
    if (unused <= EPS) return out;
    const readWhole = new Set(run.takes.filter((t) => !t.partial).map((t) => t.passage));
    const second = new Set(leftover.map((t) => t.passage));
    const counted = old
      .filter((p) => inReach.has(p.passage) && !readWhole.has(p.passage) && !pulledToday.has(p.passage) && !second.has(p.passage) && rescue?.take.passage !== p.passage && isLate(p))
      .map((p) => {
        const inRun = run.takes.find((t) => t.passage === p.passage);
        const from = inRun ? inRun.ids[inRun.ids.length - 1] + 1 : 0;
        const ids = p.span ? ayahsOf(p.passage, from, (x) => x === p || sibling(x)) : ayahsOf(p.passage, from);
        let by = inRun ? -Infinity : ageOf(p) - deadlineOf(p);
        if (inRun) {
          const info = byNumber.get(p.passage);
          for (const id of ids) {
            if (!snapshot.reviewedAt[id]) continue;
            const r = recordAt(info, id) ?? p;
            by = Math.max(by, daysPastDeadline(r.tier, r.interval, snapshot.reviewedAt[id], now));
          }
        }
        return { p, ids, by, inRun: !!inRun };
      })
      .filter((c) => c.by > 0)
      .sort((a, b) => b.by - a.by || a.p.passage - b.p.passage);
    // A passage surveyed by stretches is read once (E8, as above).
    const seen = new Set<number>();
    for (const { p, ids, inRun } of counted) {
      if (unused <= EPS) break;
      if (seen.has(p.passage)) continue;
      const info = byNumber.get(p.passage);
      const cost = ids.reduce((m, id) => m + AYAH_LINES[id] * (recordAt(info, id) ?? p).perLine, 0);
      if (!ids.length || cost > unused + EPS) continue;
      out.push({ take: { passage: p.passage, ids, minutes: cost, partial: false }, inRun });
      seen.add(p.passage);
      unused -= cost;
    }
    return out;
  };
  let built = !skip.has('old') ? runOf(keepWhole) : null;
  let leftover = built ? leftoverOf(built.run, built.runCap) : [];
  let inReachLate = built ? lateInReachOf(built.run, leftover) : [];
  // Whole surahs on a day with late material (E12, `WHOLE_WITH_LATE`; owner D-B, PLAN §7.4): when the day is not
  // overloaded, the run reads whole surahs as on any other day once the late material is paid first: the run by whole
  // surahs is kept only when the late passages it, the second pull pass and E46 after it read in full are at least those
  // the run passage by passage would (today's pieces are the same either way). Otherwise every minute goes passage by
  // passage, as before.
  if (WHOLE_WITH_LATE && built && anyLate && !tight) {
    const whole = runOf(true);
    // A passage the run read in part and E46 finished is read in full.
    const lateRead = (r: Walk, l: Take[], e: { take: Take }[]) => {
      const out = new Set([...l, ...e.map((x) => x.take)].map((t) => t.passage));
      for (const t of r.takes) if (!t.partial && isLate(byNumber.get(t.passage)!)) out.add(t.passage);
      return out;
    };
    // And only when it costs the walk nothing: the run by whole surahs gets at least as far round as passage by passage
    // (what it reads beyond, resting passages of the surahs it enters, comes out of the day's allowance). Ending at a surah's
    // end short of where passage by passage would stop slowed the rotation: the minutes left went to late passages read out
    // of turn (second pull pass), and settled material came round later (whole Quran at 60 minutes, seeds 1-20: settled
    // reads past their deadline 1.2 % to 3.0 %, 10 % fewer settled reads; measured on the first form of this rule).
    // A run that came round to where it began read a full lap: the farthest, not none (sixth review, 2026-12-10).
    const far = (r: Walk) => (r.takes.length ? (r.resume - runFrom + TOTAL_AYAHS) % TOTAL_AYAHS || TOTAL_AYAHS : 0);
    // And only when it spends no more of the day's allowance than passage by passage would: what a run reads past its limit
    // is new work's (`surahOver`), and on a day with late material new work and relearning never pay for material read
    // only because its surah was entered (sixth review, 2026-12-10: the run by whole surahs read firm and settled passages
    // not due on the allowance, and relearning was dropped on 3 days of the review's grid).
    const allowanceOf = (r: { run: Walk; runCap: number }) => Math.max(0, r.run.minutes - r.runCap);
    // (Its second pull pass and E46's reads, pure, are worked out only once the two conditions above hold.)
    if (far(whole.run) >= far(built.run) && allowanceOf(whole) <= allowanceOf(built) + EPS) {
      const wholeLeft = leftoverOf(whole.run, whole.runCap);
      const wholeLate = lateInReachOf(whole.run, wholeLeft);
      const byWhole = lateRead(whole.run, wholeLeft, wholeLate);
      if ([...lateRead(built.run, leftover, inReachLate)].every((n) => byWhole.has(n))) {
        built = whole;
        leftover = wholeLeft;
        inReachLate = wholeLate;
        keepWhole = true;
      }
    }
  }
  const run = built?.run ?? null;
  const runCap = built?.runCap ?? runLimit;
  const runAllowance = built?.runAllowance ?? 0;
  let secondPulled = 0;
  const secondPassages: number[] = [];
  for (const take of leftover) {
    pulls.push({ takes: [take], role: 'overdue' });
    block([take]);
    pulledToday.add(take.passage);
    secondPulled += take.minutes;
    secondPassages.push(take.passage);
  }
  // E46's reads for the run chosen (above).
  const finishedRun = new Set<number>();
  for (const { take, inRun } of inReachLate) {
    pulls.push({ takes: [take], role: 'overdue' });
    block([take]);
    pulledToday.add(take.passage);
    if (inRun) finishedRun.add(take.passage);
    secondPulled += take.minutes;
    secondPassages.push(take.passage);
  }
  // Late material in today's review, and late material left out of it (the day had no room).
  const wholeToday = new Set(
    [...(run?.takes ?? []), ...pulls.flatMap((x) => x.takes), ...(rescue ? [rescue.take] : [])].filter((t) => !t.partial).map((t) => t.passage),
  );
  // Whether a trifle may wait a day (OLD_TRIFLE_MINUTES): its passage not late, and its own ayahs (the oldest last
  // review among them) under their interval plus TRIFLE_WAIT_DAYS, and still within the deadline tomorrow.
  // Only at or after where the walk stands: a stretch reached by starting the round again (nothing eligible after
  // the saved position) is behind it, and waiting would leave it to the next lap rather than to tomorrow.
  const trifleWaits = (take: Take): boolean => {
    const info = byNumber.get(take.passage);
    if (!info || isLate(info) || take.ids[0] < begin) return false;
    // Its own stretch's interval and deadline when the passage is surveyed by stretches.
    const p = recordAt(info, take.ids[0]) ?? info;
    let oldest = 0;
    for (const id of take.ids) {
      const at = snapshot.reviewedAt[id];
      if (!at) return false;
      if (!oldest || at < oldest) oldest = at;
    }
    const age = daysSince(oldest);
    return age < p.interval + TRIFLE_WAIT_DAYS && age + 1 <= deadlineOf(p);
  };
  // Late material left out: an ayah of a late passage past its deadline by its own last review (`daysPastDeadline`, as
  // `isLate` judges the passage by its oldest) that no piece of the day reads. A passage read in part, every late ayah of it
  // read (the rest of it due, not late, and waiting: E46), leaves none out (sixth review, 2026-12-10: judged by the
  // passage, new work was held on days whose every late ayah was read).
  const readToday = new Set<number>();
  for (const t of [...(run?.takes ?? []), ...pulls.flatMap((x) => x.takes), ...(rescue ? [rescue.take] : [])]) for (const id of t.ids) readToday.add(id);
  const lateLeftIn = (p: Scheduled) => {
    // Of a passage surveyed by stretches (E8), each record's own ayahs at its own tier.
    const { start, end } = p.span ?? passageRange(p.passage);
    for (let id = start; id <= end; id++) {
      const at = snapshot.reviewedAt[id];
      if (at && snapshot.state[id] === AyahState.Memorized && !masks.review?.[id] && !readToday.has(id) && daysPastDeadline(p.tier, p.interval, at, now) > 0) return true;
    }
    return false;
  };
  let lateIn = false;
  let lateOut = false;
  for (const p of old) {
    if (!isLateRec(p)) continue;
    if (wholeToday.has(p.passage)) lateIn = true;
    else if (!lateOut && lateLeftIn(p)) lateOut = true;
  }
  // Late material the day had no room for holds new work back until review is within its deadlines
  // again (after an absence, the first days back are review). Not when old review was skipped or done.
  // (While new work is paused for repair, that is the reason given, not this.)
  const held = lateOut && !skip.has('old') && !skip.has('new') && load.learning && split.slowed !== 'paused';
  let oldMinutes = 0;
  // A trifle is no task (OLD_TRIFLE_MINUTES): the walk alone, reaching one stretch of a few seconds (the last ayah of
  // a passage whose others were recited lately) with nothing late in it, waits for a day when there is more to read
  // with it. (A year of a beginner from An-Naba forward had a day whose older review was Al-Ghashiyah 26 alone, 3
  // seconds.) The walk is not moved, so the stretch is first tomorrow; it waits at most TRIFLE_WAIT_DAYS past its own
  // due day and never into its deadline (a partial take of a late passage is not `lateIn`, hence its own test).
  const trifle = !!run && !pulls.length && !rescue && run.takes.length === 1 && run.takes[0].minutes < OLD_TRIFLE_MINUTES && !lateIn && trifleWaits(run.takes[0]);
  if (trifle && trace) trace.trifle = { passage: run!.takes[0].passage, ranges: rangesOf(run!.takes[0].ids) };
  if (run && (run.takes.length || pulls.length) && !trifle) {
    // Each piece as the takes it reads, each take with why it was chosen; a rescue that runs on from a
    // piece (or into one) is read with it rather than as a task of its own.
    // A passage surveyed by stretches (E8) that the run reads and that also has a piece of its own today (its rescued
    // or pulled stretch; only ever the run's first passage, as `walk` and `walkWhole` end before the others) is one
    // piece: that stretch is read inside the run, in mushaf order, with its own reason (`joined`).
    let runSegment: Segment = run.takes.map((take) => ({ take, role: 'run' as const }));
    const pullTakes = pulls.map((x) => [...x.takes]);
    let rescueInRun = false;
    for (const t of run.takes) {
      if (!byNumber.get(t.passage)?.parts) continue;
      const others: Segment = [];
      if (rescue && rescue.take.passage === t.passage) {
        others.push({ take: rescue.take, role: 'rescue' });
        rescueInRun = true;
      }
      pulls.forEach((x, i) => {
        const k = pullTakes[i].findIndex((o) => o.passage === t.passage);
        if (k < 0) return;
        others.push({ take: pullTakes[i][k], role: x.role, reason: x.reason });
        pullTakes[i].splice(k, 1);
      });
      if (others.length) runSegment = interleave(runSegment, t, others);
    }
    const segments: Segment[] = [];
    // A rescue of a passage the run reads on in (passage by passage the run steps over the rescue's ayahs, the first of the
    // passage, and reads the rest) is read in the run's piece, before the run's part of that passage: the passage in one
    // piece, the run's minutes as before (E51, sixth review: ending the run at the rescued passage instead left the minutes
    // after it unused while late material waited). (Of a passage surveyed by stretches it is read inside the run above.)
    // Otherwise the rescue joins a piece it runs on from or into, or is its own task (`joinSegments`).
    if (rescue && !rescueInRun) {
      const at = runSegment.findIndex((x) => x.role === 'run' && x.take.passage === rescue!.take.passage);
      if (at >= 0 && runSegment[at].take.ids[0] > rescue.take.ids[rescue.take.ids.length - 1]) {
        runSegment.splice(at, 0, { take: rescue.take, role: 'rescue' });
        rescueInRun = true;
      }
    }
    if (runSegment.length) segments.push(runSegment);
    pulls.forEach((x, i) => {
      if (pullTakes[i].length) segments.push(pullTakes[i].map((take) => ({ take, role: x.role, reason: x.reason })));
    });
    // A gap inside one passage is joined over only when no ayah of it waits (`waits` ignores what pieces took).
    const rests = (id: number) => !waits(id, freshAt(id));
    const joined = joinSegments(rescue && !rescueInRun ? [...segments, [{ take: rescue.take, role: 'rescue' }]] : segments, rests);
    const alone = (s: Segment) => s.length === 1 && s[0].role === 'rescue';
    const rescueFolded = !!rescue && (rescueInRun || !joined.some(alone));
    const kept = inSurahOrder(joined.filter((s) => !alone(s)));
    const pieces = kept.map(pieceOf);
    const takes = kept.flatMap((s) => s.map((x) => x.take));
    const folded = rescueFolded ? rescue!.take.minutes : 0;
    oldMinutes = run.minutes + pulled + secondPulled + checked + folded;
    const ranges = mergeRanges(pieces.flatMap((p) => p.ranges));
    const sections = new Set(takes.map((t) => t.passage)).size;
    const returnedEarly = pieces.flatMap((p) => [
      ...(p.role === 'returned' ? [{ title: p.title, reason: p.reason! }] : []),
      ...(p.joined ?? []).filter((j) => j.role === 'returned').map((j) => ({ title: titleOfRanges(j.ranges), reason: j.reason! })),
    ]);
    // The walk goes on after the last ayah its piece reads, which may now be material pulled forward that ran on from it.
    const runPiece = run.takes.length ? kept.find((s) => s.some((x) => x.role === 'run'))! : null;
    const lastOfRun = runPiece ? runPiece[runPiece.length - 1].take : null;
    const resume = !runPiece ? begin : lastOfRun === run.takes[run.takes.length - 1] ? run.resume : lastOfRun!.ids[lastOfRun!.ids.length - 1] + 1;
    tasks.push({
      id: 'old',
      kind: 'old',
      title: oldTitle(pieces),
      subtitle: sectionsCount(sections),
      ranges,
      noor: BASE_NOOR.old,
      minutes: oldMinutes,
      done: false,
      unit: 'passage',
      pieces,
      resume: resume > TOTAL_AYAHS ? 1 : resume,
      ...(pulls.some((x) => x.role === 'overdue') ? { overdue: true } : {}),
      ...(lateIn ? { catchUp: true } : {}),
      ...(checkTakes.length ? { heartCheck: true } : {}),
      ...(assignedTakes.length ? { assigned: true } : {}),
      ...(held ? { holdsNew: true } : {}),
      ...(held && load.relearning ? { holdsRelearn: true } : {}),
      ...(returnedEarly.length ? { returnedEarly } : {}),
      ...(run.long ? { longAyah: true } : {}),
      ...(repairOwed > EPS && pulls.some((x) => x.takes.some((t) => t.ids.some((id) => recordAt(byNumber.get(t.passage), id)?.tier === 'repair'))) ? { repairFirst: true } : {}),
      ...flags('old'),
    });
    if (trace) {
      const chosen = new Map<number, Chosen>();
      for (const t of run.takes) chosen.set(t.passage, 'walk');
      // A passage the run read in part and E46 finished stays the round's (`finishedRun`), as does a stretch read inside the
      // run (E8: `pullTakes` holds what was not); their rest keeps its own reason in the piece's `joined`.
      pulls.forEach((x, i) => {
        for (const t of pullTakes[i]) if (!finishedRun.has(t.passage)) chosen.set(t.passage, x.role);
      });
      if (rescueFolded) chosen.set(rescue!.take.passage, 'rescue');
      const runBegin = run.takes.length ? run.takes[0].ids[0] : begin;
      trace.old = {
        chosen,
        limit: oldLeft,
        minutes: oldMinutes,
        begin: runBegin,
        resumed: agenda.walk !== null && agenda.walk > 0,
        from: agenda.walk,
        // Began behind the saved position: nothing was left after it, so the walk started a new round.
        restarted: agenda.walk !== null && run.takes.length > 0 && runBegin < runFrom,
        wrapped: run.wrapped,
        stepped: run.stepped,
        continues: !!lastOfRun?.partial,
        pulledMinutes: pulled + secondPulled + checked + folded,
        leftoverMinutes: secondPulled,
        leftoverPassages: secondPassages,
        runLimit: runCap,
        runAllowance,
        tailMinutes: tailsPaid,
        spareMinutes: spareUsed,
        overloaded: tight,
        late: pastDue > 0,
        lap,
        whole: keepWhole,
      };
    }
    // Read with old review now: not a task of its own.
    if (rescueFolded) rescue = null;
  }

  // New work gets what review left today, so a day with little old review due
  // gives the time to new work rather than losing it.
  const reviewAll = spentReview + recentTaken + oldMinutes + (rescue?.take.minutes ?? 0);
  // What the run took past its minutes to finish a surah (walkWhole) is the day's allowance, not new work's time:
  // new work is sized without it, and its room (budget plus allowance less review) keeps the day within the allowance.
  const surahOver = keepWhole && oldMinutes > 0 && run ? Math.min(dayAllowance(budget), Math.max(0, run.minutes - runCap)) : 0;
  const perLine = lineMinutes(settings, load.relearning);
  // A session is sized as a normal day's new work whatever today's review asks, never slowed or held (the
  // reciter asked for it), and at least SESSION_SHARE of the day's minutes when review would leave less.
  const sessionMinutes = () => Math.max(load.learning ? Math.max(0, settings.minutes - split.reviewMinutes) * split.levers.newShare : 0, settings.minutes * SESSION_SHARE);
  const lines = session
    ? load.learning
      ? Math.min(MAX_NEW_LINES, sessionMinutes() / perLine)
      : 0
    : held || (keepShort && !load.relearning)
      ? 0
      : Math.min(MAX_NEW_LINES, newMinutesAfter(load, settings, reviewAll - surahOver) / perLine);
  if (trace) trace.newHeld = held && newMinutesAfter(load, settings, reviewAll - surahOver) >= perLine;
  if (lines >= 1 && !skip.has('new')) {
    const room = (budget - reviewAll + dayAllowance(budget)) / perLine;
    const ceiling = Math.min(lines * (1 + NEW_OVER_MAX), room);
    // What was recited today is not new work again today (`withRecitedToday`); the schedule above is untouched.
    // A stretch chosen with Recite now and not yet recited is held out too (audit 2026-12-02: a chosen "Al-Mulk 1–5"
    // beside a pending new "Al-Mulk 1–8"), as `withHeld` does for a session; done tasks are held whatever their state.
    // Sessions too (Do more, Memorize now: QA 2026-12-02, lines rated Forgot were offered again as "More new lines").
    const learnMask = withRecitedToday(session ? masks.memorize : withHeld(masks, extras).memorize, snapshot, [...frozen.filter((t) => t.done), ...extras.filter((t) => t.done)]);
    const wanted = wantedFor(snapshot, settings, load.relearning, learnMask, masks.goal);
    // An ayah longer than a day's new work, already begun, carries on before anything else (relearned the same way).
    const going = agenda.longAyah && wanted(agenda.longAyah.ayah) ? agenda.longAyah : null;
    // A long ayah whose part was recited today waits for tomorrow's part: nothing after it is offered meanwhile, so no
    // other new task can write the ayah after it or overwrite its record (E28, S12; owner D-K).
    const long = agenda.longAyah;
    const waiting = !going && !!long && snapshot.state[long.ayah] !== AyahState.Memorized && [...frozen, ...extras].some((t) => t.done && t.ranges.some((r) => r.start <= long.ayah && long.ayah <= r.end));
    const found = going || waiting ? null : nextPortion(snapshot, settings, lines, ceiling, load.relearning, learnMask, room, masks.goals, masks.later);
    const single = found && found.long && found.ranges.length === 1 && found.ranges[0].start === found.ranges[0].end ? found.ranges[0].start : 0;
    // Lines tried before and not learned: new lines again, said so (see `Task.retry`).
    const tried = (ranges: AyahRange[]) =>
      !load.relearning && ranges.some(({ start, end }) => {
        for (let id = start; id <= end; id++) if (snapshot.state[id] === AyahState.NotStarted && snapshot.reviewedAt[id] > 0) return true;
        return false;
      });
    // Lines a class's teacher assigned (lib/assigned): said on the card.
    const assignedNew = (ranges: AyahRange[]) => (assignedIn(agenda.assigned, 'memorize', ranges) ? { assigned: true } : {});
    if (trace) trace.new = { lines, perLine, end: found?.end ?? 'reach', room, cutShort: found?.cutShort ?? false, relearning: load.relearning, retry: false };
    if (going || single) {
      // Spread over as many days as it needs, each asking only for about the day's new minutes.
      const ayah = going ? going.ayah : single;
      const whole = AYAH_LINES[ayah] * perLine;
      // The parts left are sized to today's new minutes: a day with less room adds a day rather than running over.
      const done = going ? going.done : 0;
      const left = going ? (whole * (going.parts - going.done)) / going.parts : whole;
      const partsLeft = Math.max(going ? 1 : 2, Math.ceil(left / (lines * perLine) - EPS));
      const of = done + partsLeft;
      const index = done + 1;
      tasks.push({
        id: 'new',
        kind: 'new',
        title: `${titleOf({ start: ayah, end: ayah })}, day ${index} of ${of}`,
        subtitle: ayahsCount([{ start: ayah, end: ayah }]),
        ranges: [{ start: ayah, end: ayah }],
        noor: BASE_NOOR.new,
        minutes: left / partsLeft,
        done: false,
        unit: 'passage',
        part: { ayah, index, of },
        ...(load.relearning ? { relearn: true } : {}),
        ...(tried([{ start: ayah, end: ayah }]) ? { retry: true } : {}),
        ...assignedNew([{ start: ayah, end: ayah }]),
        ...flags('new'),
      });
      if (trace?.new) trace.new.retry = tried([{ start: ayah, end: ayah }]);
    } else if (found && found.ranges.length > 0) {
      const portion = found.ranges;
      const portionMinutes = linesIn(portion) * perLine;
      // Everything forgotten fits today with time to spare: the rest of new work's time goes to new
      // lines, in the same task, after the relearning (a beginner who forgot one short lesson
      // otherwise gets a day of a few minutes).
      let then: Task['then'];
      if (load.relearning && found.end === 'rest' && !found.long && !keepShort) {
        const freshSlowed = slowedOf({ ...load, relearning: false });
        const freshPerLine = lineMinutes(settings, false);
        const spare = lines * perLine - portionMinutes;
        const freshLines = Math.min(MAX_NEW_LINES, (freshSlowed === 'paused' ? 0 : freshSlowed === 'halved' ? spare / 2 : spare) / freshPerLine);
        if (freshLines >= 1) {
          const freshRoom = (budget - reviewAll - portionMinutes + dayAllowance(budget)) / freshPerLine;
          const freshCeiling = Math.min(freshLines * (1 + NEW_OVER_MAX), freshRoom);
          const next = nextPortion(snapshot, settings, freshLines, freshCeiling, false, learnMask, freshRoom, masks.goals, masks.later);
          if (next.ranges.length && !next.long) {
            then = { title: portionTitle(next.ranges), ranges: next.ranges, minutes: linesIn(next.ranges) * freshPerLine };
            if (trace?.new && next.cutShort) trace.new.cutShort = true;
          }
        }
      }
      const all = then ? [...portion, ...then.ranges] : portion;
      tasks.push({
        id: 'new',
        kind: 'new',
        title: then ? `${portionTitle(portion)}, then ${thenTail(portion, then)}` : portionTitle(portion),
        subtitle: ayahsCount(all),
        ranges: all,
        noor: BASE_NOOR.new,
        minutes: portionMinutes + (then?.minutes ?? 0),
        done: false,
        unit: 'passage',
        ...(found.long ? { longAyah: true } : {}),
        ...(load.relearning ? { relearn: true } : {}),
        ...(tried(portion) ? { retry: true } : {}),
        ...(then ? { then } : {}),
        ...(split.slowed === 'halved' && !load.relearning ? { slowed: 'halved' as const } : {}),
        ...assignedNew(all),
        ...flags('new'),
      });
      if (trace?.new) trace.new.retry = tried(portion);
    }
  }

  // A passage being learned today keeps its memorized ayahs in the recent block: clipped, so no
  // ayah is in both tasks. Leaving the whole passage out left a slow learner's earlier ayahs in it
  // unreviewed for as long as the passage took to learn (12 days in the 180-day runs).
  if (recentTakes.length) {
    const ranges = rangesOf(idsIn(recentTakes));
    tasks.push({
      id: 'recent',
      kind: 'recent',
      title: titleOfRanges(ranges),
      subtitle: sectionsCount(recentTakes.length),
      ranges,
      noor: BASE_NOOR.recent,
      minutes: minutesIn(recentTakes),
      done: false,
      unit: 'passage',
      ...(recentLong ? { longAyah: true } : {}),
      ...(only === 'new' ? { floor: true } : {}),
      ...flags('recent'),
    });
  }

  if (rescue) {
    const ranges = rangesOf(rescue.take.ids);
    tasks.push({
      id: 'rescue',
      kind: 'rescue',
      title: titleOfRanges(ranges),
      subtitle: sectionsCount(1),
      ranges,
      noor: BASE_NOOR.rescue,
      minutes: rescue.take.minutes,
      done: false,
      unit: 'passage',
      ...(rescue.take.minutes > oldLeft + EPS ? { longAyah: true } : {}),
      ...flags('rescue'),
    });
  }

  return KIND_ORDER.flatMap((kind) => tasks.filter((task) => task.kind === kind));
}

export type PlanStatus = {
  /**
   * The daily minutes are not enough (owner's decision 2026-12-01, audit M1; `overloadedOf`):
   * they cannot keep everything memorized within its deadlines even at the longest
   * cycle, or they are below `neededMinutes`, or memorized material is still past
   * its deadline (`behind`: a late backlog being paid off). Adopting
   * `neededMinutes` with nothing late clears it.
   */
  overloaded: boolean;
  /**
   * The one "minutes a day needed" figure, the same number `summarizePlan` gives
   * (see `minutesNeeded`): to meet the target date when it is missed, else to
   * reach the end when the plan never does, else to keep everything memorized
   * within its deadlines (review only, with the walk's room where older review
   * may have the whole day: NEEDED_ROOM).
   */
  neededMinutes: number;
  /** Memorized passages (not set aside) already past their deadline today. */
  behind: number;
  /** New memorization halved or paused because much of what is memorized needs repair; 'none' below SLOW_FROM_PAGES. */
  slowed: Slowed;
  /** Whole percent of what is memorized that needs repair (below repair strength now). */
  repairPercent: number;
  /** Forgotten material is being relearned: it takes new work's time, at the relearning pace. */
  relearning: boolean;
  /** A target date is set and the projection misses it (the same answer `summarizePlan` gives); `neededMinutes` is then the target's figure. */
  targetMissed: boolean;
  /** The projected finish (as `summarizePlan().finishAt`), or null when nothing is left to learn or it is never reached at this budget. */
  finishAt: number | null;
  /**
   * Every dated goal as it stands today (lib/goals): unmet ones the nearest day
   * first, then the met, newest first. Behind goals that more minutes would meet
   * (`canMeet`) are in `neededMinutes`.
   */
  goals: GoalOutlook[];
};

/**
 * Days after a goal's day that a projected landing still counts as on track. The projection is an estimate good to
 * about a week and deliberately conservative (never more than a week earlier than a day-by-day run): held to the day,
 * a reciter doing exactly the plan was told "behind" for weeks and asked for more minutes, then met the goal on time
 * (a landing one or two days over, moving with rest days and the hour). One rule for the status, the demands behind
 * the needed minutes and the search for them (`byAt` carries it), so adopting the figure still clears what it asks.
 * A goal past its own day is late whatever this says.
 */
export const GOAL_GRACE_DAYS = 3;

/** A dated goal as the projection sees it: the lines it needs, the end of its day and grace, and (filled by `projectFinish`) when it lands. */
type GoalMark = { goal: DatedGoal; need: GoalNeed; relearn: number; fresh: number; byAt: number; at: number | null };

/** Each unmet dated goal with what it still needs, counted along the order new work is learned in. */
function goalMarksOf(snapshot: Snapshot, settings: PlanSettings, agenda: Agenda, masks: Masks, now: number): GoalMark[] {
  const active = activeGoals(agenda.goals);
  if (!active.length) return [];
  // Counted along the order new work is learned in, which assigned memorization is part of.
  const fresh = wantedFor(snapshot, settings, false, masks.memorize, masks.goal);
  const needs = goalNeeds(
    masks.goals ?? agenda.goals,
    snapshot,
    orderKeyOf(settings),
    wantedFor(snapshot, settings, true, masks.memorize, masks.goal),
    fresh,
    steerOf(snapshot, settings, fresh, masks.later),
  );
  const today = dayKey(now);
  return active.map((goal) => {
    const need = needs.get(goal.id)!;
    // The grace is for a goal still ahead. One past its day is late whatever the projection says: with the grace it
    // read as a demand minutes could still "meet" (165 a day, the day after), and no longer held the goals behind it.
    const grace = goal.by >= today ? GOAL_GRACE_DAYS : 0;
    return { goal, need, relearn: need.relearn, fresh: need.fresh, byAt: startOf(shiftDay(goal.by, 1 + grace)), at: null };
  });
}

/** The goals the projection lands after their day (or never): what more minutes are asked to meet. Set-aside goals ask for nothing. */
const behindOf = (marks: GoalMark[]) => marks.filter((m) => !m.need.aside && (m.at === null || m.at > m.byAt));

/**
 * The fewest whole minutes a day that keep everything memorized within its
 * deadlines: the recent block plus every older passage once per the longest
 * interval its tier allows (the 30-day cycle: standard 30, repair 15, firm 40,
 * settled 60), on the reciter's active days. This is also the review `allocate`
 * gives at the longest cycle, so `overloaded` means the same everywhere. The
 * walk's room is not in it: the needed figure counts it apart (NEEDED_ROOM,
 * `roomFigure`), and nothing the day reads moves for it, so new work is never
 * held for it (`keepShort`) and the overloaded rotation is the same.
 */
function keepMinutes(load: Load, settings: PlanSettings): number {
  // At the focus's longest cycle ("New first": 38 days, standard passages held to it), as `allocate` gives there.
  const lv = leversFor(load, settings);
  const longest = lv.cycleMax;
  const perCycle = OLD_TIERS.reduce((s, tier) => s + (load.old[tier] * longest) / intervalDays(tier, longest, lv), 0);
  return load.recentMinutes + perCycle / Math.max(1, Math.round((longest * activeDays(settings)) / 7));
}

/** A day may be planned this far over the budget before it counts as overloaded (`overloaded`). */
const OVERLOAD_SLACK = 0.5;

/**
 * The one overloaded rule, for `planStatus` and `summarizePlan` alike (owner's
 * decision 2026-12-01, audit M1): the budget cannot keep what is memorized
 * (`keep`, at the longest cycle), or it is below the needed figure (`needed`,
 * `minutesNeeded`: so "needs N minutes" is never said beside "not overloaded"),
 * or memorized passages are past their deadline (`behind`, `deadlineDays`): a
 * late backlog is still being paid, and the reciter is told so until it is.
 * `needed` is never below `keepFigure(keep)`, so adopting it with nothing late
 * clears all three.
 */
function overloadedOf(keep: number, minutes: number, needed: number | null, behind: number): boolean {
  return keep > minutes + OVERLOAD_SLACK || (needed !== null && minutes < needed) || behind > 0;
}

/** Memorized passages (not recent, reviewed before) past their deadline (`deadlineDays`) at `now`: `planStatus().behind`. */
function behindCount(passages: Scheduled[], now: number): number {
  let behind = 0;
  // Counted in passages: a passage surveyed by stretches (E8) is behind once, however many of them are.
  let last = 0;
  for (const p of passages) {
    if (p.recent || !p.reviewedAt || p.passage === last) continue;
    if (daysPastDeadline(p.tier, p.interval, p.reviewedAt, now) > 0) {
      behind++;
      last = p.passage;
    }
  }
  return behind;
}

/** The fewest whole minutes that `keep` does not overload: `overloaded` is false there and true a minute less. */
function keepFigure(keep: number): number {
  return Math.max(0, Math.ceil(keep - OVERLOAD_SLACK - 1e-9));
}

/** Doublings `roomFigure` tries before it stops: past 2^16 minutes a day, never reached. */
const ROOM_FIGURE_DOUBLINGS = 16;

/**
 * The needed figure's floor with the walk's room counted (NEEDED_ROOM): the fewest whole minutes at which `allocate`
 * leaves none of the room unpaid (`unpaid`) with review within the minutes (not `overloaded`), never below
 * `keepFigure`. Asked of the set days with no cycle being phased in, as the plain figure is. More minutes only widen
 * the cycles that hold older review and its room, so it is found by doubling from the plain figure, then halving: about
 * a dozen allocations. Beside new work no room is reckoned, so it is the plain figure there. Null where the room is not
 * counted (NEEDED_ROOM false, `withoutNeededRoom`): the plain figure stands.
 */
function roomFigure(load: Load, settings: PlanSettings): number | null {
  if (!NEEDED_ROOM || neededRoomWithheld) return null;
  const plain = keepFigure(keepMinutes(load, settings));
  const pays = (minutes: number) => {
    const day = allocate(load, { ...settings, minutes });
    return !day.overloaded && day.unpaid <= EPS;
  };
  if (pays(plain)) return plain;
  let low = plain;
  let high = Math.max(1, plain * 2);
  for (let k = 0; k < ROOM_FIGURE_DOUBLINGS && !pays(high); k++) {
    low = high;
    high *= 2;
  }
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (pays(mid)) high = mid;
    else low = mid;
  }
  return high;
}

/** The most minutes a day `minutesNeeded` searches up to, in steps of NEEDED_STEP. */
const NEEDED_MAX = 300;
export const NEEDED_STEP = 5;

/**
 * The single "minutes a day needed" answer, for the summary and for Today alike.
 * With a target date the projection misses: the fewest minutes (in steps of 5)
 * that meet it, or null when none up to 300 would. Else, when the goal is never
 * reached at this budget: the fewest that reach it. Else the minutes that keep
 * what is memorized (`keepMinutes`), whether or not the budget covers them,
 * with the walk's room where it is counted (NEEDED_ROOM, `roomFigure`, also
 * returned as `room`, null where it is not): no answer is below it.
 *
 * Dated goals that are behind (`goals`) are demands beside those: the figure is
 * the fewest minutes that meet every demand some budget in the search can meet
 * (`endMet`: the target or the end is among them; `goalsMet`: which goals are).
 * A demand no budget meets is left out rather than making the figure null, so
 * adopting the figure clears what it speaks for and asks no more.
 */
function minutesNeeded(
  found: Survey,
  load: Load,
  settings: PlanSettings,
  now: number,
  finishAt: number | null,
  goals: GoalMark[] = [],
  pace: Pace = EVERY_DAY,
): { minutes: number | null; room: number | null; targetMissed: boolean; reachesEnd: boolean; endMet: boolean; goalsMet: boolean[] } {
  const room = roomFigure(load, settings);
  const keep = room ?? keepFigure(keepMinutes(load, settings));
  const none = goals.map(() => false);
  if (!load.learning) return { minutes: keep, room, targetMissed: false, reachesEnd: true, endMet: true, goalsMet: none };
  const targetMissed = settings.targetAt > 0 && (finishAt === null || finishAt > settings.targetAt);
  const needEnd = targetMissed || finishAt === null;
  if (!needEnd && goals.length === 0) return { minutes: keep, room, targetMissed: false, reachesEnd: true, endMet: true, goalsMet: none };
  // More minutes never finish later, so the fewest that work are found by halving the range of
  // steps; the last day asked about bounds each projection, so a miss is known without projecting to the end.
  const until = needEnd && !targetMissed ? undefined : Math.max(targetMissed ? settings.targetAt : 0, ...goals.map((g) => g.byAt));
  const run = (minutes: number) => {
    const marks = goals.map((g) => ({ ...g, at: null as number | null }));
    const finish = projectFinish(found, { ...settings, minutes }, now, undefined, until, undefined, marks, pace);
    return { end: finish !== null && (!targetMissed || finish <= settings.targetAt), goals: marks.map((m) => m.at !== null && m.at <= m.byAt) };
  };
  const fail = { minutes: null, room, targetMissed, reachesEnd: finishAt !== null, endMet: false, goalsMet: none };
  let low = 1;
  let high = Math.floor((NEEDED_MAX - settings.minutes) / NEEDED_STEP);
  if (high < 1) return fail;
  // What the most minutes searched can meet: only that is asked for.
  const top = run(settings.minutes + high * NEEDED_STEP);
  const wantEnd = needEnd && top.end;
  if (!wantEnd && !top.goals.some(Boolean)) return fail;
  const works = (minutes: number) => {
    const got = run(minutes);
    return (!wantEnd || got.end) && top.goals.every((can, i) => !can || got.goals[i]);
  };
  while (low < high) {
    const mid = (low + high) >> 1;
    if (works(settings.minutes + mid * NEEDED_STEP)) high = mid;
    else low = mid + 1;
  }
  // Never below what keeps what is memorized: adopted as the budget, the figure must clear
  // `overloaded` too, or Today would ask for more again (40, then 49).
  return { minutes: Math.max(keep, settings.minutes + low * NEEDED_STEP), room, targetMissed, reachesEnd: finishAt !== null, endMet: !needEnd || top.end, goalsMet: top.goals };
}

/** The dated goals as the screens show them: how each stands against the projection's landing day. */
function outlooksOf(agenda: Agenda, snapshot: Snapshot, now: number, marks: GoalMark[], canMeet: Map<string, boolean>, blocked: Map<string, string>): GoalOutlook[] {
  const all = agenda.goals ?? [];
  if (!all.length) return [];
  const today = dayKey(now);
  const base = (goal: DatedGoal) => ({ goal, title: goalTitle(goal.target), daysLeft: daysUntil(today, goal.by), count: goalCount(goal.target, snapshot) });
  const unmet = marks.map((m): GoalOutlook => {
    const status = m.need.aside ? 'aside' : m.goal.by < today ? 'late' : m.at !== null && m.at <= m.byAt ? 'on-track' : 'behind';
    // On track inside the grace: the landing is said as its own day, never a day after the one it is on track for.
    const landed = m.at !== null && !m.need.aside ? dayKey(m.at) : null;
    const lands = landed && status === 'on-track' && landed > m.goal.by ? m.goal.by : landed;
    const waits = status === 'behind' ? blocked.get(m.goal.id) : undefined;
    return { ...base(m.goal), status, landsOn: lands, canMeet: status === 'behind' && canMeet.get(m.goal.id) === true, ...(waits ? { blockedBy: waits } : {}) };
  });
  const met = all
    .filter((g) => g.met)
    .sort((a, b) => (a.met! < b.met! ? 1 : a.met! > b.met! ? -1 : 0))
    .map((g): GoalOutlook => ({ ...base(g), status: 'met', landsOn: null, canMeet: false }));
  return [...unmet, ...met];
}

/**
 * Whether the reciter's minutes can keep what they know, and whether new work
 * is slowed and why: for Today, not only the summary card. `neededMinutes` is
 * the summary's figure (`minutesNeeded`); when no budget up to 300 minutes
 * reaches the goal it falls back to the minutes that keep what is memorized.
 * It projects the plan forward (one projection, a few more while a target is
 * missed or the end never reached), so memoise it as the store does.
 */
export function planStatus(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda = NO_AGENDA, outlook: Outlook = NO_OUTLOOK): PlanStatus {
  [snapshot, now] = planningView(snapshot, now);
  const masks = masksOf(agenda, now);
  const { found, load, passages } = scheduleOf(snapshot, settings, now, masks);
  const keep = keepMinutes(load, settings);
  const { marks, finishAt, need, asked, blocked } = projected(snapshot, settings, now, agenda, masks, found, load, outlook.point);
  const canMeet = new Map(asked.map((m, i) => [m.goal.id, need.goalsMet[i]]));
  const needed = need.minutes;
  const behind = behindCount(passages, now);
  return {
    overloaded: overloadedOf(keep, settings.minutes, needed ?? need.room, behind),
    neededMinutes: needed ?? need.room ?? keepFigure(keep),
    behind,
    slowed: slowedOf(load),
    repairPercent: Math.round(load.weakShare * 100),
    relearning: load.relearning,
    targetMissed: need.targetMissed,
    finishAt,
    goals: outlooksOf(agenda, snapshot, now, marks, canMeet, blocked),
  };
}

/**
 * Whether keeping what is memorized is itself what the minutes fall short of: the
 * summary's `slipping`, asked alone (`overloadedOf` without the needed figure, but with
 * the walk's room where the figure counts it, NEEDED_ROOM: minutes asked for the room
 * are said as keeping). Today's minutes sheet says "keeps everything" only then;
 * otherwise the shortfall is new work or a date. Reporting only: nothing in the plan
 * reads it.
 */
export function keepingShort(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda = NO_AGENDA): boolean {
  [snapshot, now] = planningView(snapshot, now);
  const { load, passages } = scheduleOf(snapshot, settings, now, masksOf(agenda, now));
  return overloadedOf(keepMinutes(load, settings), settings.minutes, roomFigure(load, settings), behindCount(passages, now));
}

/**
 * True when the focus dial means something for this reciter, and so is shown:
 * memorizing (not only keeping, not only reading), with something still to
 * learn, and at least SLOW_FROM_PAGES (half a juz) memorized. Below that the
 * plan is new work with the recent review whatever the focus says.
 */
export function focusOffered(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda = NO_AGENDA): boolean {
  [snapshot, now] = planningView(snapshot, now);
  if (settings.hifz === false || settings.goal === 'keep') return false;
  return dialOffered(loadOf(survey(snapshot, settings, now, masksOf(agenda, now)), settings));
}

/**
 * The day's split as the plan makes it: the cycle, older review's minutes, the walk's room no cycle pays at this budget
 * (`unpaid`, NEEDED_ROOM: reckoned, never spent), the review and new work's minutes, whether a cycle being phased in
 * holds the cycle (`ramped`) and whether review overflows the day (`overloaded`). Tests only: the app never calls it.
 */
export function allocationOf(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda = NO_AGENDA) {
  [snapshot, now] = planningView(snapshot, now);
  const { split } = scheduleOf(snapshot, settings, now, masksOf(agenda, now), [], attendedOf(agenda));
  return {
    cycle: split.cycle,
    oldMinutes: split.oldMinutes,
    reviewMinutes: split.reviewMinutes,
    newMinutes: split.newMinutes,
    unpaid: split.unpaid,
    ramped: split.ramped,
    overloaded: split.overloaded,
  };
}

/** The cycle (days for older material to come round) the plan uses on the day of `now`. */
export function cycleOn(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda = NO_AGENDA): number {
  [snapshot, now] = planningView(snapshot, now);
  return scheduleOf(snapshot, settings, now, masksOf(agenda, now), [], attendedOf(agenda)).split.cycle;
}

/**
 * `settings` with the focus moved to `focus`, and the cycle in effect today kept
 * as `cycleFrom`. When the new focus shortens the cycle, the shorter one is
 * phased in from it (`rampFloor`, CYCLE_EASE_PER_DAY), so nothing becomes late
 * the day the dial moves. A longer cycle applies at once (it only makes material
 * less due); for a lap after either move, resting material the slower or faster
 * walk would now reach late is pulled forward (PULL_RESTING).
 */
export function withFocus(snapshot: Snapshot, settings: PlanSettings, focus: Focus, now: number, agenda: Agenda = NO_AGENDA): PlanSettings {
  [snapshot, now] = planningView(snapshot, now);
  // Choosing what is already in effect (a first choice of Balanced) moves nothing.
  if (focusOf(settings) === focus) return settings.focus === focus ? settings : { ...settings, focus };
  const before = cycleOn(snapshot, settings, now, agenda);
  return { ...settings, focus, cycleFrom: { cycle: before, day: dayKey(now) } };
}

/**
 * The `review_log` kind of a recitation: the task's kind, except that relearning
 * is logged as 'relearn' (it is a new-work task, but History tells them apart).
 * The column is free text, so this needs no schema change.
 */
export const RELEARN_LOG = 'relearn';

export function logKindOf(task: Pick<Task, 'kind' | 'relearn'>): string {
  return task.kind === 'new' && task.relearn ? RELEARN_LOG : task.kind;
}

/** The task kind a logged recitation was ('relearn' was new work), or null for a kind the log does not know. */
export function kindOfLog(kind: string): TaskKind | null {
  if (kind === RELEARN_LOG) return 'new';
  return kind in BASE_NOOR ? (kind as TaskKind) : null;
}

/**
 * Completed tasks rebuilt from a day's `review_log` rows, for when the saved plan
 * cannot be read. Ranges are empty (the log does not store them). One task per
 * kind, the first logged; a kind logged again that day was an extra ("Do more",
 * lib/extra) and comes back as one, after the day's own tasks, in the order recited.
 */
export function tasksFromLog(rows: (LogRow & { task?: string; covered?: AyahRange[] })[]): Task[] {
  // Each entry's undo record keeps the task's id in its day's plan and what it covered (lib/rewind `recoveryOf`): the
  // done tasks come back with their ids and ranges (E22). Entries without one (older ones) keep the old reading: the
  // first of a kind under its kind, the rest as extras.
  const used = new Set<string>();
  const tasks: Task[] = [];
  const extras: Task[] = [];
  for (const row of rows) {
    const kind = kindOfLog(row.kind);
    if (!kind) continue;
    const given = row.task && !used.has(row.task) ? row.task : null;
    const id = given ?? (used.has(kind) ? nextExtraId([...tasks, ...extras]) : kind);
    used.add(id);
    const extra = id.startsWith(EXTRA_PREFIX);
    const covered = row.covered ?? [];
    (extra ? extras : tasks).push({
      id,
      kind,
      title: row.title,
      subtitle: '',
      ranges: mergeRanges(covered),
      noor: BASE_NOOR[kind],
      done: true,
      rating: row.rating as Confidence,
      earned: row.noor,
      ...(row.kind === RELEARN_LOG ? { relearn: true } : {}),
      ...(extra ? { extra: true } : {}),
    });
  }
  return [...KIND_ORDER.flatMap((kind) => tasks.filter((task) => task.kind === kind)), ...extras];
}

/** Extra tasks' ids are this and a number from 1 ("extra-1"): never one of the four kinds. */
export const EXTRA_PREFIX = 'extra-';

/** The next free extra id in a day's plan: never one already there (an extra can leave the plan, so a count would repeat one). */
export function nextExtraId(plan: Pick<Task, 'id'>[]): string {
  const taken = new Set(plan.map((t) => t.id));
  let n = 1;
  while (taken.has(`${EXTRA_PREFIX}${n}`)) n++;
  return `${EXTRA_PREFIX}${n}`;
}

const KIND_ORDER: TaskKind[] = ['old', 'recent', 'new', 'rescue'];

/**
 * Today's plan after progress changed. Completed tasks are frozen as they were
 * recited; a completed or skipped kind is not built again; passages already
 * recited (or skipped) today are not asked for again. Everything still pending
 * is rebuilt from the snapshot. With nothing completed this is exactly `buildPlan`.
 * Extras ("Do more", lib/extra) are kept exactly as they are, done or not, after
 * the day's own tasks: they were asked for, and are beyond the day's plan.
 */
export function rebuildPlan(snapshot: Snapshot, settings: PlanSettings, now: number, previous: Task[], agenda: Agenda = NO_AGENDA): Task[] {
  [snapshot, now] = planningView(snapshot, now);
  return planWithTrace(snapshot, settings, now, previous, agenda);
}

/**
 * New lines to memorize now, asked for by the reciter (lib/extra "Memorize now"): what a day's new work
 * would be next, relearning first, sized as a normal day's new minutes (at least SESSION_SHARE of the
 * day), on any day and whatever today's review, holds, slowdowns, skips, "Today only" or lighter days
 * say. Set-asides, goals, assignments and the direction are kept. `today` are today's tasks: their
 * lines are left out (a pending new task's lines are not offered twice). Null when nothing is left to learn.
 */
export function sessionNew(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda = NO_AGENDA, today: Task[] = []): Task | null {
  [snapshot, now] = planningView(snapshot, now);
  const task = compose(snapshot, settings, now, [], agenda, undefined, today, true).find((t) => t.kind === 'new');
  if (!task) return null;
  const { skippedTimes: _times, slowed: _slowed, ...rest } = task;
  return rest;
}

/** Why a stretch is where it is in Up next. */
export type UpNextWhy = 'goal' | 'assigned' | 'pin' | 'begun' | 'order' | 'later';
/** A stretch new work will learn, in order: what is still to learn of one surah (or of a goal's part of it). */
export type UpNextItem = { surah: number; ranges: AyahRange[]; title: string; lines: number; why: UpNextWhy };
export type UpNext = {
  /** Forgotten material waits to be relearned: it comes before every item. */
  relearning: boolean;
  /** The next stretches of new lines, in the order the plan takes them (at most `count`). */
  items: UpNextItem[];
};

/**
 * What new work will learn next, stretch by stretch, read from the same order
 * `nextPortion` walks (`learningOrder` through `learningPlaces`), with the same
 * wanted ayahs: so the first item begins where today's new task begins (tested).
 * Review is not in it.
 */
export function upNext(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda = NO_AGENDA, count = 6): UpNext {
  [snapshot, now] = planningView(snapshot, now);
  const masks = masksOf(agenda, now);
  const fresh = wantedFor(snapshot, settings, false, masks.memorize, masks.goal);
  const relearn = wantedFor(snapshot, settings, true, masks.memorize);
  let relearning = false;
  for (let id = 1; id <= TOTAL_AYAHS && !relearning; id++) if (relearn(id)) relearning = true;
  const places = learningPlaces(orderKeyOf(settings), masks.goals, steerOf(snapshot, settings, fresh, masks.later));
  const seen = new Uint8Array(TOTAL_AYAHS + 2);
  const items: UpNextItem[] = [];
  for (const place of places) {
    if (items.length >= count) break;
    const ranges: AyahRange[] = [];
    let lines = 0;
    for (let id = place.range.start; id <= place.range.end; id++) {
      if (seen[id] || !fresh(id)) continue;
      seen[id] = 1;
      lines += AYAH_LINES[id];
      const last = ranges[ranges.length - 1];
      if (last && last.end === id - 1) last.end = id;
      else ranges.push({ start: id, end: id });
    }
    if (!ranges.length) continue;
    const why: UpNextWhy =
      place.from !== 'goal' ? place.from : place.goal?.startsWith(PIN_GOAL_PREFIX) ? 'pin' : place.goal?.startsWith(ASSIGNED_GOAL_PREFIX) ? 'assigned' : 'goal';
    const surah = surahOfAyah(ranges[0].start).n;
    const prev = items[items.length - 1];
    // A goal's part of a surah followed straight by the rest of it is one stretch.
    if (prev && prev.surah === surah && prev.why === why) {
      prev.ranges = mergeRanges([...prev.ranges, ...ranges]);
      prev.lines += lines;
      prev.title = titleOfRanges(prev.ranges);
      continue;
    }
    items.push({ surah, ranges, title: titleOfRanges(ranges), lines, why });
  }
  return { relearning, items };
}

/**
 * A pending extra as progress now allows it (E33): review only over memorized ayahs, new lines only over ayahs not
 * memorized. Kept as it is while all of it still qualifies, trimmed to what does (its minutes and Noor in proportion),
 * dropped when nothing does. Done extras are frozen records and are never touched.
 */
export function stillEligible(task: Task, snapshot: Snapshot): Task | null {
  if (task.done) return task;
  const wanted = (id: number) => (task.kind === 'new' ? snapshot.state[id] !== AyahState.Memorized : snapshot.state[id] === AyahState.Memorized);
  const all: number[] = [];
  const kept: number[] = [];
  for (const r of task.ranges) for (let id = r.start; id <= r.end; id++) (wanted(id) ? kept : all).push(id);
  if (!all.length) return task;
  if (!kept.length) return null;
  const share = linesIn(coverOfIds(kept)) / Math.max(EPS, linesIn(task.ranges));
  const ranges = task.kind === 'new' ? runsOf(kept, true) : coverOfIds(kept);
  // What described the whole is dropped with it: pieces; for new lines, the lines after a relearning (`then`), and
  // relearning itself unless a kept ayah is still one to relearn (as `stoppedTask` does when it cuts a task).
  const { pieces: _pieces, then: _then, relearn: _relearn, ...rest } = task;
  const relearn = task.kind === 'new' && task.relearn && kept.some((id) => snapshot.state[id] === AyahState.Memorizing);
  return {
    ...rest,
    ...(relearn ? { relearn: true } : {}),
    ranges,
    title: task.kind === 'new' ? portionTitle(ranges) : titleOfRanges(ranges),
    noor: Math.max(1, Math.round(task.noor * share)),
    ...(task.minutes !== undefined ? { minutes: task.minutes * share } : {}),
  };
}

function planWithTrace(snapshot: Snapshot, settings: PlanSettings, now: number, previous: Task[], agenda: Agenda, trace?: PlanTrace): Task[] {
  const extras = previous.filter((task) => task.extra).map((task) => stillEligible(task, snapshot)).filter((task): task is Task => task !== null);
  const frozen = previous.filter((task) => task.done && !task.extra);
  const pending = compose(snapshot, settings, now, frozen, agenda, trace, extras);
  const all = [...frozen, ...pending];
  return [...KIND_ORDER.flatMap((kind) => all.filter((task) => task.kind === kind)), ...extras];
}

type ExplainedRow = PassageOutlook & { recordedAt: number; dueness: number };
/**
 * `outlook`: each passage's row (`outlookByPassage`'s choice, `rowFirst`, when it is surveyed by stretches); `parts`: the rows of
 * each passage surveyed by stretches (E8), in mushaf order, so a reason names the stretch it is about (`whyOf`).
 */
type Explained = { tasks: Task[]; trace: PlanTrace; outlook: Map<number, ExplainedRow>; parts?: Map<number, ExplainedRow[]> };
const explainMemo: Memo<Snapshot, Explained> = new WeakMap();

/**
 * Today's plan exactly as `rebuildPlan` makes it from `today` (or `buildPlan`
 * with nothing done), with the decisions behind it, and every memorized
 * passage as the plan sees it. For `whyOf`; it decides nothing of its own.
 */
export function explainPlan(snapshot: Snapshot, settings: PlanSettings, now: number, today: Task[] = [], agenda: Agenda = NO_AGENDA): Explained {
  [snapshot, now] = planningView(snapshot, now);
  // Today asks once per card (`whyOf`), with the same inputs: the same answer, worked out once.
  return remembered(explainMemo, snapshot, [settings, now, today, agenda, weakStretchesWithheld], () => explained(snapshot, settings, now, today, agenda));
}

function explained(snapshot: Snapshot, settings: PlanSettings, now: number, today: Task[], agenda: Agenda): Explained {
  const trace: PlanTrace = { slowed: 'none', weakShare: 0 };
  const tasks = planWithTrace(snapshot, settings, now, today, agenda, trace);
  const schedule = scheduleOf(snapshot, settings, now, masksOf(agenda, now), agenda.byHeart?.items, attendedOf(agenda));
  const outlook = new Map<number, ExplainedRow>();
  const parts = new Map<number, ExplainedRow[]>();
  const dueAtOf = dueAtsOf();
  for (const p of schedule.passages) {
    const row: ExplainedRow = {
      passage: p.passage,
      range: p.span ?? passageRange(p.passage),
      strength: p.strength,
      tier: p.tier,
      intervalDays: p.interval,
      dueDay: p.dueDay,
      dueAt: dueAtOf(p.dueDay),
      recordedAt: p.reviewedAt,
      dueness: dueness(p, now),
    };
    const was = outlook.get(p.passage);
    if (!was || rowFirst(row, was, now)) outlook.set(p.passage, row);
    if (p.span) parts.set(p.passage, [...(parts.get(p.passage) ?? []), row]);
  }
  for (const c of schedule.checks) {
    if (outlook.has(c.passage)) continue;
    let oldest = 0;
    for (const r of c.item.ranges) for (let id = r.start; id <= r.end; id++) if (snapshot.reviewedAt[id] && (!oldest || snapshot.reviewedAt[id] < oldest)) oldest = snapshot.reviewedAt[id];
    const since = Math.max(oldest, c.item.at);
    outlook.set(c.passage, { ...heartOutlook(c), recordedAt: oldest, dueness: calendarDaysBetween(since, now) / c.interval });
  }
  return { tasks, trace, outlook, ...(parts.size ? { parts } : {}) };
}

/** True when a saved plan still has pending tasks from the older page engine: rebuild it with `rebuildPlan`. */
export function isStalePlan(tasks: Task[]): boolean {
  return tasks.some((task) => !task.done && task.unit !== 'passage');
}

const WEEK_MS = 7 * DAY_MS;

/**
 * How the reciter really goes, for the estimates only (lib/attendance works it
 * out; the day's plan never reads it). `attendance`: the share of active days
 * recited lately, 0–1. `rate`: lines learned per minute against the plan's
 * assumption (the self-check's bias, lib/selfcheck), 1 as assumed.
 */
export type Pace = { attendance: number; rate: number };
/** Every active day recited, at the assumed pace: the projection as it was before attendance. */
export const EVERY_DAY: Pace = { attendance: 1, rate: 1 };

/** The estimates' inputs: the likely pace and a slower and a faster one for the window (lib/attendance `outlookOf`). */
export type Outlook = {
  point: Pace;
  /** The faster end of the window (about the 20th percentile of the finish). */
  early: Pace;
  /** The slower end (about the 80th). */
  late: Pace;
  /** Enough history (ATTENDANCE_FIRM_DAYS active days) that the estimate is the reciter's own. */
  firm: boolean;
};
/** No history: every active day, no window. Identical to the projection before attendance. */
export const NO_OUTLOOK: Outlook = { point: EVERY_DAY, early: EVERY_DAY, late: EVERY_DAY, firm: false };

/** Lines within which a goal's need counts as learned (the projection's own rounding). */
const MARK_EPS = 0.02;
const MAX_WEEKS = 52 * 60;

/**
 * The share of `tier` (row `index` of `weekShares`) that comes round in a week of the projection at this split's cycle,
 * `Math.min(1, 7 / interval)`, from the table where the cycle is in it. A function, not a closure in `projectFinish`'s
 * loop, which then compiles to a plain loop with its figures in locals (a closure in it had the loop compiled to a
 * function called once a week, its figures in a shared context).
 */
function seenInWeek(split: Allocation, index: number, tier: OldTier, shares: Float64Array[] | null): number {
  return shares ? shares[index][split.cycle] : Math.min(1, 7 / intervalDays(tier, split.cycle, split.levers));
}

/**
 * Walks the plan forward a week at a time, letting review grow as more is
 * memorized, and returns when the goal would be reached. Null means never at
 * this budget. The first week is costed exactly as today's plan is (`allocate`
 * on the survey's own minutes), so the projection never promises new work that
 * today's split does not give unless review gets lighter. It gets lighter only
 * as a review would make it: a weak passage is repaired to standard, and a
 * shaky one costs what a solid one does, once its review comes round. New
 * material stays standard, and nothing is assumed to become firm or settled:
 * only what is firm or settled today is costed lighter. Amounts are in 15-line
 * units (`size`).
 */
function projectFinish(
  found: Survey,
  settings: PlanSettings,
  now: number,
  trace?: number[],
  until?: number,
  /** Filled with the first week (0 is this one) in which a whole new or relearned line is learned, if any. */
  first?: { firstNew: number | null },
  /**
   * Dated goals (lib/goals): each is given the moment (`at`) the projection has learned the lines it
   * needs, relearning first and then new lines in the order new work takes them; left null when the
   * projection stops first. Within a week new work is taken as spread evenly over it.
   */
  marks?: { relearn: number; fresh: number; at: number | null }[],
  /** How the reciter really goes (lib/attendance): absent, every active day at the assumed pace. */
  pace: Pace = EVERY_DAY,
  /**
   * Weeks a day's split (`allocate`, most of a week's cost) is kept for: 1, worked out every week, for
   * everything but `finishWindow`'s ends, which take 2 (the split is reused the week after; the state
   * still moves week by week), so they cost about half and land within a week of a weekly run.
   */
  allocateEvery = 1,
  /** Filled week by week with a day's review minutes in the split (`reviewOutlook`). */
  reviewTrace?: number[],
): number | null {
  const strong = STRONG_PAGE_MINUTES * settings.speed.review;
  const held: Record<OldTier, number> = { repair: 0, standard: 0, firm: 0, settled: 0 };
  /** Minutes to recite each tier once, as the survey costs it today. */
  const cost: Record<OldTier, number> = { repair: 0, standard: 0, firm: 0, settled: 0 };
  let recentSize = 0;
  let recentMinutes = 0;
  // Recent material needing repair counts toward the weak share this week, as it does in `loadOf`.
  let recentWeak = 0;
  // Young material (YOUNG_DAYS): every `youngEvery` days, costed in the recent minutes as `loadOf` does.
  let youngSize = 0;
  let youngMinutes = 0;
  let youngWeak = 0;
  for (const p of found.passages) {
    if (p.tier === 'recent') {
      recentSize += p.size;
      recentMinutes += p.minutes;
      if (p.strength < REPAIR_BELOW) recentWeak += p.size;
    } else if (p.young) {
      youngSize += p.size;
      youngMinutes += p.minutes;
      if (p.strength < REPAIR_BELOW) youngWeak += p.size;
    } else {
      held[p.tier] += p.size;
      cost[p.tier] += p.minutes;
    }
  }
  let fresh = found.freshLines;
  let relearn = found.relearnLines;
  // What was learned in the last two weeks sits in the daily recent block.
  let lastWeek = recentSize / 2;
  let weekBefore = recentSize / 2;
  // The recent block above the solid pace this week (shaky recent material): recited daily, so solid after it.
  let recentExtra = Math.max(0, recentMinutes - recentSize * strong);
  // The two weeks after that, young: their minutes over `youngEvery` a day.
  let weekThree = youngSize / 2;
  let weekFour = youngSize / 2;
  let youngExtra = Math.max(0, youngMinutes - youngSize * strong);
  // Days a week actually recited: review is sized over them (a missed day's review falls to the
  // days that are recited, as the walk does), and new work is learned on them only.
  const days = activeDays(settings) * pace.attendance;
  // Lines learned per minute against the assumption (the self-check's bias): 1 as assumed.
  const rate = pace.rate;
  // Lines of relearning and of new work learned so far, for the goals' marks.
  let doneRelearn = 0;
  let doneFresh = 0;

  let kept: ReturnType<typeof allocate> | null = null;
  for (let week = 0; week < MAX_WEEKS; week++) {
    const total = held.repair + held.standard + held.firm + held.settled + lastWeek + weekBefore + weekThree + weekFour;
    trace?.push(total);
    if (fresh + relearn <= 0.01) {
      // Everything is learned: whatever a goal still needed (a rounding's worth) is learned too.
      if (marks) for (const m of marks) if (m.at === null && Number.isFinite(m.relearn + m.fresh)) m.at = now + week * WEEK_MS;
      return now + week * WEEK_MS;
    }
    // Past `until` it is a miss whatever comes after: the caller only asks whether it is reached by then.
    if (until !== undefined && now + week * WEEK_MS > until) return null;
    const youngEvery = leversFor({ learning: true, size: total }, settings).youngEvery;
    const split = (kept = kept && week % allocateEvery !== 0 ? kept : allocate(
      {
        recentMinutes: (lastWeek + weekBefore) * strong + recentExtra + ((weekThree + weekFour) * strong + youngExtra) / youngEvery,
        // Read, never kept or changed, by `allocate`: no copy needed each week.
        old: cost,
        weakShare: total ? (held.repair + recentWeak + youngWeak) / total : 0,
        size: total,
        learning: true,
        relearning: relearn > 0.01,
      },
      settings,
      rampFloor(settings, now + week * WEEK_MS),
      days,
    ));
    // Nothing for new work, and nothing left that a review or time would make lighter: never at this budget. Lines
    // still in the recent or young blocks get lighter by themselves (they age into the cycle at a fraction of their
    // daily cost), so a spike the projection's own front-loaded weeks made is waited out, not taken as permanent
    // (owner's report 2026-12-02: "About 170 min a day" for a target about 85 met; more minutes made a bigger spike
    // and an earlier "never", so the search's "more minutes never finish later" failed).
    const lighter =
      lastWeek + weekBefore + weekThree + weekFour > EPS ||
      held.repair >= 0.5 ||
      recentExtra > EPS ||
      recentWeak > EPS ||
      youngExtra > EPS ||
      youngWeak > EPS ||
      cost.standard - held.standard * strong > 0.5 ||
      cost.firm - held.firm * strong > 0.5 ||
      cost.settled - held.settled * strong > 0.5;
    reviewTrace?.push(split.reviewMinutes);
    if (split.newMinutes <= 0 && !lighter) return null;

    let minutes = split.newMinutes * days;
    let learned = 0;
    let room = MAX_NEW_LINES * days;
    let weekRelearn = 0;
    let weekFresh = 0;
    if (relearn > 0.01) {
      const lines = Math.min(relearn, (minutes * rate) / lineMinutes(settings, true), room);
      relearn -= lines;
      minutes -= (lines * lineMinutes(settings, true)) / rate;
      room -= lines;
      learned += lines;
      weekRelearn = lines;
    }
    // Once everything forgotten is relearned, what is left of the week goes to new lines (see `Task.then`).
    if (relearn <= 0.01 && minutes > EPS) {
      const lines = Math.min(fresh, (minutes * rate) / lineMinutes(settings, false), room);
      fresh -= lines;
      learned += lines;
      weekFresh = lines;
    }
    if (marks) {
      const weekMinutes = weekRelearn * lineMinutes(settings, true) + weekFresh * lineMinutes(settings, false);
      for (const m of marks) {
        if (m.at !== null || doneRelearn + weekRelearn < m.relearn - MARK_EPS || doneFresh + weekFresh < m.fresh - MARK_EPS) continue;
        const needFresh = Math.max(0, Math.min(weekFresh, m.fresh - doneFresh));
        const needRelearn = needFresh > 0 ? weekRelearn : Math.max(0, Math.min(weekRelearn, m.relearn - doneRelearn));
        const used = needRelearn * lineMinutes(settings, true) + needFresh * lineMinutes(settings, false);
        m.at = now + (week + (weekMinutes > EPS ? Math.min(1, used / weekMinutes) : 0)) * WEEK_MS;
      }
      doneRelearn += weekRelearn;
      doneFresh += weekFresh;
    }
    if (first && first.firstNew === null && learned >= 1) first.firstNew = week;

    // A week of review: the share of each tier that came round is now held solid. Weak passages
    // are seen twice a cycle and repaired to standard; shaky ones cost what solid ones do.
    // Nothing is assumed to rise further: only what is firm or settled today is costed lighter,
    // so the estimate does not promise on the reciter's behalf.
    // The shares from a table kept with the one `allocate` reads (exactly `Math.min(1, 7 / intervalDays(...))`), not
    // worked out four times a week.
    const shares = split.cycle < RATIO_CYCLES ? weekShares(split.levers) : null;
    const seenRepair = seenInWeek(split, 0, 'repair', shares);
    const repaired = held.repair * seenRepair;
    cost.repair -= cost.repair * seenRepair;
    held.repair -= repaired;
    // Each solid tier, in order (standard, firm, settled): what was above the solid pace, less the share that came round.
    const extraStandard = Math.max(0, cost.standard - held.standard * strong);
    cost.standard = held.standard * strong + extraStandard * (1 - seenInWeek(split, 1, 'standard', shares));
    const extraFirm = Math.max(0, cost.firm - held.firm * strong);
    cost.firm = held.firm * strong + extraFirm * (1 - seenInWeek(split, 2, 'firm', shares));
    const extraSettled = Math.max(0, cost.settled - held.settled * strong);
    cost.settled = held.settled * strong + extraSettled * (1 - seenInWeek(split, 3, 'settled', shares));
    held.standard += repaired + weekFour;
    cost.standard += (repaired + weekFour) * strong;
    recentExtra = 0;
    recentWeak = 0;
    youngExtra = 0;
    youngWeak = 0;
    weekFour = weekThree;
    weekThree = weekBefore;
    weekBefore = lastWeek;
    lastWeek = learned / LINES_PER_PAGE;
  }
  return null;
}


export type PlanSummary = {
  days: number;
  minutes: number;
  /** New lines (of a 15-line page's text) on an active day right now; 0 when there is no time or nothing left. */
  lines: number;
  /**
   * New lines in a week of active days right now (`lines` × days, rounded): for
   * a plan with time for less than a line a day, which is still some each week.
   */
  weekLines: number;
  /**
   * Not a line a week today (`weekLines` 0, not paused), but new lines do start
   * later: review gets lighter as what slipped is reviewed. Say so, not "no time".
   */
  newLater: boolean;
  relearning: boolean;
  /** Nothing left to learn: the plan is maintenance only. */
  maintaining: boolean;
  hasReview: boolean;
  cycle: number;
  reviewMinutes: number;
  slowed: Slowed;
  /** The same answer as `planStatus().overloaded` (`overloadedOf`). */
  overloaded: boolean;
  /**
   * Overloaded because something will slip: the minutes cannot keep what is memorized (with room for the walk where it
   * is counted, NEEDED_ROOM), or memorized material is past its deadline. False when only a date or goal is missed
   * (owner's report, 2026-12-02: "some will slip" was said with everything coming round in time; the missed date has its
   * own card).
   */
  slipping: boolean;
  /** Estimated finish, or null when the goal is never reached at this budget. */
  finishAt: number | null;
  /** A target date is set and the projection misses it. */
  targetMissed: boolean;
  /**
   * Set when a target date is missed: the minutes a day that would meet it, or
   * null if none would. Always the same number as `minimumMinutes` when both
   * are set, and as `planStatus().neededMinutes`: one figure, never two.
   */
  neededMinutes: number | null;
  /**
   * Set when there is no finish at this budget: the minutes a day to show. With
   * a missed target this is the target's figure (which also reaches the end),
   * so the summary never shows two different "minutes needed".
   */
  minimumMinutes: number | null;
};

type Projected = {
  marks: GoalMark[];
  finishAt: number | null;
  need: ReturnType<typeof minutesNeeded>;
  seen: { firstNew: number | null };
  /** The goals the needed minutes were asked to meet, in the order of `need.goalsMet`. */
  asked: GoalMark[];
  /** A goal behind only in the queue: its id, and the id of the goal ahead of it that no minutes meet. */
  blocked: Map<string, string>;
};
const projectedMemo: Memo<Survey, Projected> = new WeakMap();

/**
 * The finish projection and the minutes needed, which `planStatus` and `summarizePlan` both give:
 * worked out once for the same survey (itself one per snapshot, settings, now and masks), settings,
 * now and agenda. The goals' marks are filled by the projection and only read after.
 */
function projected(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda, masks: Masks, found: Survey, load: Load, pace: Pace = EVERY_DAY): Projected {
  return remembered(projectedMemo, found, [settings, now, agenda, masks, pace.attendance, pace.rate], () => {
    const seen = { firstNew: null as number | null };
    const marks = goalMarksOf(snapshot, settings, agenda, masks, now);
    const finishAt = load.learning ? projectFinish(found, settings, now, undefined, undefined, seen, marks, pace) : null;
    let asked = behindOf(marks);
    let need = minutesNeeded(found, load, settings, now, finishAt, asked, pace);
    // New work learns goals the nearest day first, so a goal no minutes can meet (too much for its day, or past it)
    // holds every goal after it: more minutes are not what those need, the goal ahead moved or removed is. They are
    // left out of the figure (it was "100 min a day" for a goal that lands in two weeks alone) and say what they wait for.
    const blocked = new Map<string, string>();
    const stuck = asked.findIndex((_, i) => !need.goalsMet[i]);
    if (stuck >= 0 && stuck < asked.length - 1) {
      // Only a goal more minutes would have met waits on it: one out of reach by itself says so (its own date).
      const first = need.goalsMet;
      asked.forEach((m, i) => {
        if (i > stuck && first[i]) blocked.set(m.goal.id, asked[stuck].goal.id);
      });
      if (blocked.size) {
        asked = asked.filter((m) => !blocked.has(m.goal.id));
        need = minutesNeeded(found, load, settings, now, finishAt, asked, pace);
      }
    }
    return { marks, finishAt, need, seen, asked, blocked };
  });
}

/** The plan in plain figures, for the summary shown to the reciter. */
export function summarizePlan(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda = NO_AGENDA, outlook: Outlook = NO_OUTLOOK): PlanSummary {
  [snapshot, now] = planningView(snapshot, now);
  const masks = masksOf(agenda, now);
  const { found, load, split, passages } = scheduleOf(snapshot, settings, now, masks);
  const lines = Math.min(MAX_NEW_LINES, split.newMinutes / lineMinutes(settings, load.relearning));
  // Dated goals behind are in the figure here as in `planStatus`: one number everywhere (and one projection).
  const { finishAt, need: needed, seen } = projected(snapshot, settings, now, agenda, masks, found, load, outlook.point);
  const weekLines = lines * activeDays(settings) >= 1 ? Math.round(lines * activeDays(settings)) : 0;
  const targetMissed = needed.targetMissed;
  // Only when the figure does meet the target (or reach the end): a figure that only serves a dated goal is not said here.
  const neededMinutes = targetMissed && needed.endMet ? needed.minutes : null;
  const minimumMinutes = load.learning && finishAt === null && needed.endMet ? needed.minutes : null;

  return {
    days: activeDays(settings),
    minutes: settings.minutes,
    lines: lines >= 1 ? Math.round(lines) : 0,
    weekLines,
    newLater: load.learning && weekLines === 0 && split.slowed !== 'paused' && seen.firstNew !== null,
    relearning: load.relearning,
    maintaining: !load.learning,
    hasReview: found.passages.length > 0,
    cycle: split.cycle,
    reviewMinutes: split.reviewMinutes,
    slowed: split.slowed,
    // The same rule as `planStatus` (`overloadedOf`), so the summary and Today never disagree.
    overloaded: overloadedOf(keepMinutes(load, settings), settings.minutes, needed.minutes ?? needed.room, behindCount(passages, now)),
    slipping: overloadedOf(keepMinutes(load, settings), settings.minutes, needed.room, behindCount(passages, now)),
    finishAt,
    targetMissed,
    neededMinutes,
    minimumMinutes,
  };
}

/** A projected moment (ms) and the window around it; null is "never at this budget". */
export type Window = {
  point: number | null;
  /** The faster end (about the 20th percentile): never after `point`. */
  early: number | null;
  /** The slower end (about the 80th): never before `point`. */
  late: number | null;
  /** Every active day recited at the same pace: differs from `point` only when attendance is below 1. */
  everyDay: number | null;
};

export type FinishWindow = {
  finish: Window;
  /** Each unmet dated goal's landing, by goal id (as `planStatus().goals[].landsOn`, with its window). */
  goals: Map<string, Window>;
  /** The estimate rests on enough history (lib/attendance). */
  firm: boolean;
};

const later = (a: number | null, b: number | null) => (a === null || b === null ? null : Math.max(a, b));
const sooner = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.min(a, b));
const windowOf = (point: number | null, early: number | null, late: number | null, everyDay: number | null): Window => ({
  point,
  early: sooner(early, point),
  late: later(late, point),
  everyDay: sooner(everyDay, point),
});

const windowMemo: Memo<Survey, FinishWindow> = new WeakMap();

/**
 * The finish and each dated goal's landing as windows, not one false-precise
 * date: the point is `planStatus`'s (one projection, shared with it), the ends
 * are the projection at the outlook's faster and slower pace, and `everyDay`
 * the projection had every active day been recited. Up to three projections
 * more than the status, so only the screens that show a date ask for it (Your
 * plan, the focus picker, setup's summary, the goals), memoised per survey.
 */
export function finishWindow(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda = NO_AGENDA, outlook: Outlook = NO_OUTLOOK): FinishWindow {
  [snapshot, now] = planningView(snapshot, now);
  const masks = masksOf(agenda, now);
  const found = survey(snapshot, settings, now, masks);
  const load = loadOf(found, settings);
  const { point, early, late, firm } = outlook;
  return remembered(windowMemo, found, [settings, now, agenda, masks, point.attendance, point.rate, early.attendance, early.rate, late.attendance, late.rate, firm], () => {
    const base = projected(snapshot, settings, now, agenda, masks, found, load, point);
    // The goals' needs once (the same for every pace); each projection fills its own copy.
    let needs: GoalMark[] | null = null;
    const at = (pace: Pace) => {
      if (pace.attendance === point.attendance && pace.rate === point.rate) return { finish: base.finishAt, marks: base.marks };
      needs ??= goalMarksOf(snapshot, settings, agenda, masks, now);
      const marks = needs.map((m) => ({ ...m, at: null }));
      const finish = load.learning ? projectFinish(found, settings, now, undefined, undefined, undefined, marks, pace, 2) : null;
      return { finish, marks };
    };
    const fast = at(early);
    const slow = at(late);
    const every = point.attendance < 1 ? at({ attendance: 1, rate: point.rate }) : at(point);
    const goals = new Map<string, Window>();
    base.marks.forEach((m, i) => {
      if (m.need.aside) return;
      goals.set(m.goal.id, windowOf(m.at, fast.marks[i]?.at ?? null, slow.marks[i]?.at ?? null, every.marks[i]?.at ?? null));
    });
    return { finish: windowOf(base.finishAt, fast.finish, slow.finish, every.finish), goals, firm };
  });
}

/** Lines in an average juz, for turning amounts into juz. */
const LINES_PER_JUZ = (() => {
  let total = 0;
  for (let id = 1; id < AYAH_LINES.length; id++) total += AYAH_LINES[id];
  return total / 30;
})();

/**
 * How much is memorized week by week under the plan, for the chart shown with
 * it. At most ten years. `juz` is in juz; `pages` the same amount in 15-line
 * units (Madinah-page equivalents), kept for existing charts.
 */
export function projectCurve(
  snapshot: Snapshot,
  settings: PlanSettings,
  now: number,
  agenda: Agenda = NO_AGENDA,
  pace: Pace = EVERY_DAY,
): { juz: number[]; pages: number[]; finishAt: number | null } {
  [snapshot, now] = planningView(snapshot, now);
  const trace: number[] = [];
  const finishAt = projectFinish(survey(snapshot, settings, now, masksOf(agenda, now)), settings, now, trace, undefined, undefined, undefined, pace);
  const pages = trace.slice(0, 521);
  return { juz: pages.map((p) => (p * LINES_PER_PAGE) / LINES_PER_JUZ), pages, finishAt };
}

/**
 * The day's review minutes, week by week, as the projection sees them while new lines are still being
 * learned (owner's request, 2026-11-30: the Week ahead's workload forecast). The projection's own figures,
 * so as conservative as it is; at most a year. `strainWeek`: the first week review alone would take more
 * than the day's minutes, null when it never does in that time.
 */
export function reviewOutlook(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda = NO_AGENDA): { weeks: number[]; strainWeek: number | null } {
  [snapshot, now] = planningView(snapshot, now);
  const trace: number[] = [];
  const reviews: number[] = [];
  projectFinish(survey(snapshot, settings, now, masksOf(agenda, now)), settings, now, trace, now + 53 * WEEK_MS, undefined, undefined, EVERY_DAY, 1, reviews);
  const weeks = reviews.slice(0, 52);
  const strain = weeks.findIndex((m) => m > settings.minutes + OVERLOAD_SLACK);
  return { weeks, strainWeek: strain < 0 ? null : strain };
}

const RATING_SHARE: Record<Confidence, number> = { solid: 1, shaky: 0.6, weak: 0.3 };

/** Noor rewards strength, not speed: a shaky or forgotten recitation still earns something. */
export function noorFor(task: Task, rating: Confidence): number {
  return Math.round(task.noor * RATING_SHARE[rating]);
}
