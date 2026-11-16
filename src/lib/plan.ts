/**
 * Builds the day's plan from what the reciter knows and the time they have.
 *
 * The unit of work is the **passage**: a ruku' section, the natural stopping
 * point every tradition marks (556 of them, each inside one surah). Every
 * memorized passage has a strength, a review tier and a due day; review is
 * named by surah and ayah, never by page.
 *
 * Everything is costed in minutes. Review is paid for first: the recent block
 * every day, plus a slice of older material. Older material is reviewed on a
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
import type { LogRow } from '@/lib/db';
import { ayahsCount, describeRange, mergeRanges, sectionsCount, titleOf, titleOfRanges } from '@/lib/labels';
import type { Snapshot } from '@/lib/snapshot';
import {
  AyahState,
  calendarDaysBetween,
  type Confidence,
  DAY_MS,
  dayKey,
  effectiveStrength,
  shiftDay,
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
 */
export type TaskPiece = {
  role: 'run' | 'overdue' | 'returned';
  title: string;
  ranges: AyahRange[];
  minutes: number;
  /** Ends part-way through a section: the rest follows next time, from the next ayah. */
  continues?: boolean;
  /** For `returned`: why it came back early. */
  reason?: ReturnReason;
};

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
  rating?: Confidence;
  earned?: number;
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
};

export type Goal = 'all' | 'parts' | 'keep';

export type PlanSettings = {
  /** 'end' starts at An-Nas and works backward by surah; 'start' begins at Al-Fatiha. */
  direction: 'end' | 'start';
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
  /** Why they are here, as chosen during setup. */
  motives: string[];
  /** The streak length they committed to, or 0 if they have not chosen one. */
  streakGoal: number;
  /** Their measured pace against the assumed speeds; 1 means as assumed. */
  speed: { review: number; fresh: number };
  /** The print page references come from (an id in `MUSHAFS`). Only labels read it; the plan never does. */
  mushaf: string;
};

export const DEFAULT_SETTINGS: PlanSettings = {
  direction: 'end',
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
};

export const NO_AGENDA: Agenda = { walk: null, skipped: { day: '', tasks: [] }, skipDays: {}, asides: [], returned: [] };

/** Assumed minutes to recite 15 lines that are known well, and 15 that are not. */
const STRONG_PAGE_MINUTES = 1.5;
const SHAKY_PAGE_MINUTES = 3;
/** Assumed minutes to memorize a new line, and to relearn a forgotten one. */
const NEW_LINE_MINUTES = 4;
const RELEARN_LINE_MINUTES = 2;

/** Material memorized within this many calendar days is in the recent block, recited daily. */
export const RECENT_DAYS = 14;
const CYCLE_MIN = 7;
const CYCLE_MAX = 30;
/** While there is still new material to learn, review aims to stay within this share of the day. */
const REVIEW_SHARE = 0.5;
/** A passage below this strength counts as needing repair. */
export const REPAIR_BELOW = 0.65;
const HALVE_NEW_ABOVE = 0.3;
const PAUSE_NEW_ABOVE = 0.5;
const MAX_NEW_LINES = 45;
const RESCUE_BELOW = 0.45;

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
 * Rescue, and pieces pulled forward (overdue or back early from being set
 * aside), may each take at most this share of the day's older review (rescue at
 * least one ayah), so after an absence or a bad week the walk still moves on.
 */
const PULL_SHARE = 0.5;
/**
 * A due passage is pulled forward once the walk, at today's pace, would reach
 * it only after its deadline; and only within this many days of that deadline,
 * so a far-off estimate does not pull material out of the walk too soon.
 */
const LOOKAHEAD_DAYS = 14;

/**
 * How often an older passage comes round, as a multiple of the cycle. A passage
 * that needs repair comes twice as often. One that has held solid after days
 * away is firm and can wait twice as long; one that has also held after two
 * weeks away is settled and waits four times as long. This is what lets a juz
 * known for years (often the short surahs) rest while newer material gets the
 * attention. The walk honours this two ways: the cycle sets the day's minutes,
 * and firm and settled passages are stepped over until they are due.
 */
const TIER_FACTOR: Record<OldTier, number> = { repair: 0.5, standard: 1, firm: 2, settled: 4 };
/**
 * Recorded strength (at the last review, not decayed) that marks a passage firm
 * or settled. Solid recitations close together climb no higher than 0.9; a
 * solid one after at least 5 days away lifts it to 0.95 (firm), and another
 * after at least 14 days lifts it to 1 (settled). See `strengthAfter`.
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
const BASE_NOOR: Record<TaskKind, number> = { new: 60, recent: 40, old: 80, rescue: 60 };
/** A kind of task skipped this many active days running is flagged when it next appears. */
export const SKIP_FLAG_AFTER = 3;
const EPS = 1e-9;

export function activeDays(settings: PlanSettings): number {
  return Math.max(1, settings.days.filter(Boolean).length);
}

export function isActiveDay(settings: PlanSettings, time: number): boolean {
  return settings.days[new Date(time).getDay()] !== false;
}

export { describeRange };

/** How a memorized passage is reviewed: daily while recent, then at an interval set by how well it is held. */
export type ReviewTier = 'recent' | 'repair' | 'standard' | 'firm' | 'settled';
type OldTier = Exclude<ReviewTier, 'recent'>;
const OLD_TIERS: OldTier[] = ['repair', 'standard', 'firm', 'settled'];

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
  /** Minutes to recite the memorized part of this passage. */
  minutes: number;
  /** Minutes a line of it takes at the reciter's pace. */
  perLine: number;
  /** How much of the passage is memorized, 0 to 1. */
  share: number;
  /** The memorized part in lines over 15 (Madinah-page equivalents): the measure of length. */
  size: number;
};

type Survey = {
  passages: PassageInfo[];
  /** Lines still to memorize inside the goal, and forgotten lines to relearn. */
  freshLines: number;
  relearnLines: number;
};

/** Ayahs set aside today: for review (memorized ayahs the review steps over) and for memorizing. */
type Masks = { review: Uint8Array | null; memorize: Uint8Array | null };
const NO_MASKS: Masks = { review: null, memorize: null };

/** True while an aside holds on the day of `now`: from the day it was set until the day it comes back. */
export function asideHolds(aside: Aside, now: number): boolean {
  const today = dayKey(now);
  return aside.until === null || today < aside.until;
}

function masksOf(agenda: Agenda, now: number): Masks {
  if (agenda.asides.length === 0) return NO_MASKS;
  let review: Uint8Array | null = null;
  let memorize: Uint8Array | null = null;
  for (const aside of agenda.asides) {
    if (!asideHolds(aside, now)) continue;
    const mask = aside.purpose === 'review' ? (review ??= new Uint8Array(TOTAL_AYAHS + 2)) : (memorize ??= new Uint8Array(TOTAL_AYAHS + 2));
    mask.fill(1, Math.max(1, aside.range.start), Math.min(TOTAL_AYAHS, aside.range.end) + 1);
  }
  return { review, memorize };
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

const perLineOf = (strength: number, settings: PlanSettings) =>
  ((strength >= 0.75 ? STRONG_PAGE_MINUTES : SHAKY_PAGE_MINUTES) * settings.speed.review) / LINES_PER_PAGE;

/** One pass over the Quran, passage by passage: what is memorized, how strong, and what is left. Set-aside ayahs are left out. */
function survey(snapshot: Snapshot, settings: PlanSettings, now: number, masks: Masks = NO_MASKS): Survey {
  const goalJuz = new Set(settings.goalJuz);
  const passages: PassageInfo[] = [];
  let freshLines = 0;
  let relearnLines = 0;
  for (let passage = 1; passage <= TOTAL_PASSAGES; passage++) {
    const { start, end } = passageRange(passage);
    let memorized = 0;
    let lines = 0;
    let strengthSum = 0;
    let recordedSum = 0;
    let oldest = 0;
    let newest = 0;
    for (let id = start; id <= end; id++) {
      const state = snapshot.state[id];
      if (state === AyahState.Memorized) {
        if (masks.review?.[id]) continue;
        memorized++;
        lines += AYAH_LINES[id];
        const reviewed = snapshot.reviewedAt[id];
        strengthSum += effectiveStrength(snapshot.strength[id], reviewed, now);
        recordedSum += snapshot.strength[id];
        if (reviewed && (!oldest || reviewed < oldest)) oldest = reviewed;
        if (snapshot.memorizedAt[id] > newest) newest = snapshot.memorizedAt[id];
      } else if (masks.memorize?.[id]) {
        continue;
      } else if (state === AyahState.Memorizing) {
        relearnLines += AYAH_LINES[id];
      } else if (inGoal(settings, goalJuz, id)) {
        freshLines += AYAH_LINES[id];
      }
    }
    if (memorized === 0) continue;
    const strength = strengthSum / memorized;
    const recorded = recordedSum / memorized;
    const size = lines / LINES_PER_PAGE;
    const recent = isRecent(newest, now);
    const perLine = perLineOf(strength, settings);
    passages.push({
      passage,
      strength,
      recorded,
      tier: tierOf(recent, strength, recorded),
      reviewedAt: oldest,
      recent,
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

const capOf = (tier: OldTier) => (tier === 'firm' ? FIRM_MAX_DAYS : MAX_INTERVAL_DAYS);

/**
 * The most calendar days a passage of this tier may go unreviewed: past it, the
 * engine pulls the passage forward out of the walk. Firm and settled passages
 * rest until their interval (at most 40 and 60 days) and are then taken when the
 * walk reaches them, so their deadline leaves the walk time to arrive: 50 days
 * for firm (0.95 decays to about 0.77, still solid) and 90 for settled (1.0
 * decays to about 0.77). Everything else: 60 days.
 */
const DEADLINE_DAYS: Record<ReviewTier, number> = { recent: 1, repair: MAX_INTERVAL_DAYS, standard: MAX_INTERVAL_DAYS, firm: 50, settled: 90 };

export function deadlineDays(tier: ReviewTier): number {
  return DEADLINE_DAYS[tier];
}

/** Typical days between reviews in this tier, at this cycle, for costing the load. Recent passages come every day. */
function intervalDays(tier: ReviewTier, cycle: number): number {
  if (tier === 'recent') return 1;
  return Math.min(cycle * TIER_FACTOR[tier], capOf(tier));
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
function passageInterval(tier: ReviewTier, cycle: number, passage: number): number {
  if (tier === 'recent') return 1;
  const base = intervalDays(tier, cycle);
  const nudge = INTERVAL_SPREAD * passageJitter(passage);
  const days = base * (1 + nudge) > capOf(tier) ? base * (1 - Math.abs(nudge)) : base * (1 + nudge);
  return Math.max(1, Math.round(days));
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
};

/** The most a day's review may take: half the day while there is still something to learn, else all of it. */
function reviewCap(load: Load, settings: PlanSettings): number {
  return load.learning ? settings.minutes * REVIEW_SHARE : settings.minutes;
}

function slowedOf(load: Load): Slowed {
  // Relearning forgotten material is itself repair, so it is never held back.
  if (load.relearning) return 'none';
  if (load.weakShare > PAUSE_NEW_ABOVE) return 'paused';
  if (load.weakShare > HALVE_NEW_ABOVE) return 'halved';
  return 'none';
}

/** Minutes for new work once review has taken `reviewMinutes`, slowed while too much needs repair. */
function newMinutesAfter(load: Load, settings: PlanSettings, reviewMinutes: number): number {
  if (!load.learning) return 0;
  const left = Math.max(0, settings.minutes - reviewMinutes);
  const slowed = slowedOf(load);
  return slowed === 'paused' ? 0 : slowed === 'halved' ? left / 2 : left;
}

/** Splits the day's minutes: review first, then whatever is left for new work. */
function allocate(load: Load, settings: PlanSettings): Allocation {
  const days = activeDays(settings);
  const budget = settings.minutes;
  const cap = reviewCap(load, settings);
  // Each passage's share of a cycle is its minutes over its interval in cycles, so
  // settled material costs a quarter of what it would on the plain cycle.
  const perCycle = (cycle: number) =>
    OLD_TIERS.reduce((sum, tier) => sum + (load.old[tier] * cycle) / intervalDays(tier, cycle), 0);
  const perDay = (cycle: number) => perCycle(cycle) / Math.max(1, Math.round((cycle * days) / 7));
  let cycle = CYCLE_MIN;
  while (cycle < CYCLE_MAX && load.recentMinutes + perDay(cycle) > cap) cycle++;
  const oldMinutes = perDay(cycle);
  const reviewMinutes = load.recentMinutes + oldMinutes;
  const newMinutes = newMinutesAfter(load, settings, reviewMinutes);
  return { cycle, oldMinutes, reviewMinutes, newMinutes, slowed: slowedOf(load), overloaded: reviewMinutes > budget + 0.5 };
}

function loadOf(found: Survey): Load {
  let recentMinutes = 0;
  const old: Record<OldTier, number> = { repair: 0, standard: 0, firm: 0, settled: 0 };
  let total = 0;
  let weak = 0;
  for (const passage of found.passages) {
    if (passage.tier === 'recent') recentMinutes += passage.minutes;
    else old[passage.tier] += passage.minutes;
    total += passage.size;
    if (passage.strength < REPAIR_BELOW) weak += passage.size;
  }
  return {
    recentMinutes,
    old,
    weakShare: total ? weak / total : 0,
    learning: found.freshLines + found.relearnLines > 0.01,
    relearning: found.relearnLines > 0.01,
  };
}

function lineMinutes(settings: PlanSettings, relearning: boolean): number {
  return (relearning ? RELEARN_LINE_MINUTES : NEW_LINE_MINUTES) * settings.speed.fresh;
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

/** True when ayah `id` is one the reciter still has to memorize (or relearn), and is not set aside. */
function wantedFor(snapshot: Snapshot, settings: PlanSettings, relearning: boolean, mask: Uint8Array | null) {
  const goalJuz = new Set(settings.goalJuz);
  return (id: number) =>
    !mask?.[id] &&
    (relearning
      ? snapshot.state[id] === AyahState.Memorizing
      : snapshot.state[id] === AyahState.NotStarted && inGoal(settings, goalJuz, id));
}

/**
 * The next ayahs to learn, about `lines` long (see NEW_END_UNDER) and never
 * past `ceiling` lines (see NEW_OVER_MAX). Forgotten material is relearned
 * before anything new. The end moves to a ruku' end when one is within reach;
 * otherwise a short surah is finished rather than left with a tail of one or
 * two ayahs. Always whole ayahs: a first ayah longer than the ceiling is taken alone.
 */
function nextPortion(
  snapshot: Snapshot,
  settings: PlanSettings,
  lines: number,
  ceiling: number,
  relearning: boolean,
  mask: Uint8Array | null,
): { ranges: AyahRange[]; end: PortionEnd; long: boolean } {
  const wanted = wantedFor(snapshot, settings, relearning, mask);
  const order = settings.direction === 'end' ? [...surahs].reverse() : surahs;
  // Wanted ayahs in learning order, with the running size after each, as far as the latest end allowed.
  const taken: { id: number; amount: number }[] = [];
  let amount = 0;
  let plainEnd = -1;
  let tailTaken = false;
  scan: for (const surah of order) {
    const { start, end } = surahRange(surah.n);
    for (let id = start; id <= end; id++) {
      if (!wanted(id)) continue;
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
    }
  }
  if (taken.length === 0) return { ranges: [], end: 'rest', long: false };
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
  const cut = best >= 0 ? best : plainEnd;
  const how: PortionEnd = best >= 0 ? 'section' : !reached ? 'rest' : tailTaken && cut === taken.length - 1 ? 'surah' : 'reach';

  const ranges: AyahRange[] = [];
  for (const { id } of taken.slice(0, cut + 1)) {
    const last = ranges[ranges.length - 1];
    if (last && last.end === id - 1 && surahOfAyah(id).n === surahOfAyah(last.start).n) last.end = id;
    else ranges.push({ start: id, end: id });
  }
  return { ranges, end: how, long: taken[cut].amount > ceiling + EPS };
}

/** Size of the ranges in lines. */
function linesIn(ranges: AyahRange[]): number {
  let lines = 0;
  for (const { start, end } of ranges) {
    for (let id = start; id <= end; id++) lines += AYAH_LINES[id];
  }
  return lines;
}

function portionTitle(ranges: AyahRange[]): string {
  if (ranges.length === 1) return titleOf(ranges[0]);
  const first = ayahRef(ranges[0].start).surah.en;
  const last = ayahRef(ranges[ranges.length - 1].end).surah.en;
  return `${first} to ${last}`;
}

/**
 * Why a passage is in the day's old review: next in the walk ('walk'), pulled
 * forward because the walk would reach it too late ('overdue'), or back early
 * from being set aside ('returned'). The older values are kept for reasons
 * read from plans saved before the walk.
 */
export type Chosen = 'walk' | 'overdue' | 'returned' | 'due' | 'neighbour' | 'early';

/** What `compose` decided and why, for `explainPlan`. Filled only when asked for. */
export type PlanTrace = {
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
  };
  new?: {
    /** Lines the day leaves for new work, and minutes a line at the reciter's pace. */
    lines: number;
    perLine: number;
    end: PortionEnd;
    relearning: boolean;
  };
  slowed: Slowed;
  /** Share (0 to 1) of what is memorized that needs repair. */
  weakShare: number;
};

type Scheduled = PassageInfo & {
  /** Calendar days between reviews. */
  interval: number;
  /** The calendar day the passage next comes due, '' when it has never been reviewed. */
  dueDay: string;
};

type Schedule = { found: Survey; load: Load; split: Allocation; passages: Scheduled[] };

/** The first active day after the day of `time`, or '' when it is 0. */
function nextActiveDayAfter(settings: PlanSettings, time: number): string {
  if (!time) return '';
  let key = shiftDay(dayKey(time), 1);
  for (let i = 0; i < 7 && settings.days[weekdayOf(key)] === false; i++) key = shiftDay(key, 1);
  return key;
}

/** Survey, split the day, and give every memorized passage its interval and due time. */
function scheduleOf(snapshot: Snapshot, settings: PlanSettings, now: number, masks: Masks = NO_MASKS): Schedule {
  const found = survey(snapshot, settings, now, masks);
  const load = loadOf(found);
  const split = allocate(load, settings);
  const passages = found.passages.map((p): Scheduled => {
    const interval = passageInterval(p.tier, split.cycle, p.passage);
    const dueDay = p.tier === 'recent' ? nextActiveDayAfter(settings, p.reviewedAt) : dueDayOf(p.reviewedAt, interval);
    return { ...p, interval, dueDay };
  });
  return { found, load, split, passages };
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
};

/** Every memorized passage with how it is being reviewed and when it comes back, as the plan sees it. Set-aside ayahs are left out. */
export function passageOutlook(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda = NO_AGENDA): PassageOutlook[] {
  return scheduleOf(snapshot, settings, now, masksOf(agenda, now)).passages.map((p) => ({
    passage: p.passage,
    range: passageRange(p.passage),
    strength: p.strength,
    tier: p.tier,
    intervalDays: p.interval,
    dueDay: p.dueDay,
    dueAt: startOf(p.dueDay),
  }));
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
      s += effectiveStrength(snapshot.strength[id], at, now);
      rec += snapshot.strength[id];
      if (at && (!oldest || at < oldest)) oldest = at;
      newest = Math.max(newest, snapshot.memorizedAt[id]);
    }
    if (!n) continue;
    sum += s;
    count += n;
    const tier = tierOf(isRecent(newest, now), s / n, rec / n);
    if (oldest && calendarDaysBetween(oldest, now) > 2 * passageInterval(tier, split.cycle, p)) overdue = true;
  }
  return { strength: count ? sum / count : null, overdue };
}

/** True when there is anything left to memorize or relearn in the goal outside `mask`. */
export function anythingToLearn(snapshot: Snapshot, settings: PlanSettings, mask: Uint8Array | null): boolean {
  const fresh = wantedFor(snapshot, settings, false, mask);
  const relearn = wantedFor(snapshot, settings, true, mask);
  for (let id = 1; id <= TOTAL_AYAHS; id++) if (fresh(id) || relearn(id)) return true;
  return false;
}

export function buildPlan(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda = NO_AGENDA): Task[] {
  return compose(snapshot, settings, now, [], agenda);
}

/** Ayahs taken from one passage. */
type Take = { passage: number; ids: number[]; minutes: number; partial: boolean };

/** Ayahs as contiguous ranges, in order. */
function rangesOf(ids: number[]): AyahRange[] {
  const sorted = [...ids].sort((a, b) => a - b);
  const out: AyahRange[] = [];
  for (const id of sorted) {
    const last = out[out.length - 1];
    if (last && last.end === id - 1) last.end = id;
    else if (!last || last.end < id) out.push({ start: id, end: id });
  }
  return out;
}

const idsIn = (takes: Take[]) => takes.flatMap((t) => t.ids);
const minutesIn = (takes: Take[]) => takes.reduce((sum, t) => sum + t.minutes, 0);

/** Whole ayahs from the start of `ids` that fit in `room` minutes; at least one when `atLeastOne`. */
function prefix(ids: number[], perLine: number, room: number, atLeastOne: boolean): { ids: number[]; minutes: number } {
  const out: number[] = [];
  let minutes = 0;
  for (const id of ids) {
    const cost = AYAH_LINES[id] * perLine;
    if (minutes + cost > room + EPS && !(atLeastOne && out.length === 0)) break;
    out.push(id);
    minutes += cost;
  }
  return { ids: out, minutes };
}

type Walk = { takes: Take[]; minutes: number; resume: number; stepped: number[]; long: boolean };

/**
 * The walk: from ayah `start`, through the passages that follow in mushaf
 * order, into the next surah when one ends, until `limit` minutes are used or
 * the last memorized passage is passed (the next day then begins again from
 * the first). Passages `eligible` refuses are stepped over and the run goes on
 * after them. A passage that does not fit is divided (see SPLIT_FROM); the
 * first ayah is always taken. `resume` is where the next walk begins.
 */
function walk(
  byNumber: ReadonlyMap<number, Scheduled>,
  ayahsOf: (p: number, from: number) => number[],
  eligible: (p: Scheduled) => boolean,
  start: number,
  limit: number,
): Walk {
  const none: Walk = { takes: [], minutes: 0, resume: start, stepped: [], long: false };
  if (limit <= EPS) return none;
  // Where the walk picks up: the first eligible ayah at or after `start`, else from the beginning.
  const findFrom = (from: number): { passage: number; from: number } | null => {
    for (let p = passageOfAyah(from); p <= TOTAL_PASSAGES; p++) {
      const info = byNumber.get(p);
      if (info && eligible(info) && ayahsOf(p, from).length) return { passage: p, from };
    }
    return null;
  };
  const first = findFrom(Math.min(Math.max(1, start), TOTAL_AYAHS)) ?? findFrom(1);
  if (!first) return none;
  const takes: Take[] = [];
  const stepped: number[] = [];
  let minutes = 0;
  let resume = first.from;
  let long = false;
  for (let p = first.passage; p <= TOTAL_PASSAGES; p++) {
    const info = byNumber.get(p);
    if (!info) continue;
    if (!eligible(info)) {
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
    const fit = prefix(ids, info.perLine, limit - minutes, takes.length === 0);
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
  const last = takes.length ? takes[takes.length - 1].passage : 0;
  return { takes, minutes, resume: resume > TOTAL_AYAHS ? 1 : resume, stepped: stepped.filter((p) => p < last), long };
}

/** "Al-Mujaadila 1 to Al-Hashr 10": a run named from its first ayah to its last. */
function runTitle(ranges: AyahRange[]): string {
  if (!ranges.length) return '';
  const span = { start: ranges[0].start, end: ranges[ranges.length - 1].end };
  // When the walk passes the last memorized passage it stops, so a run never wraps; a span is exact.
  return titleOf(span);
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

/** The passages a set of tasks touches. */
function passagesTouched(tasks: Task[]): Set<number> {
  const out = new Set<number>();
  for (const { ranges } of tasks) {
    for (const { start, end } of ranges) {
      for (let passage = passageOfAyah(start); passage <= passageOfAyah(end); passage++) out.add(passage);
    }
  }
  return out;
}

const sum = (tasks: Task[], pick: (t: Task) => boolean) => tasks.filter(pick).reduce((s, t) => s + (t.minutes ?? 0), 0);

/**
 * Builds the tasks for a day. `closed` are the tasks already done today (frozen)
 * and `agenda` says what was skipped today and what is set aside: kinds done or
 * skipped are not built again, their passages are left out of the rest, and
 * their minutes count as spent. Time is still split from the full load.
 */
function compose(snapshot: Snapshot, settings: PlanSettings, now: number, frozen: Task[], agenda: Agenda, trace?: PlanTrace): Task[] {
  if (!isActiveDay(settings, now)) return [];
  const today = dayKey(now);
  const masks = masksOf(agenda, now);
  const { load, split, passages } = scheduleOf(snapshot, settings, now, masks);
  if (trace) {
    trace.slowed = split.slowed;
    trace.weakShare = load.weakShare;
  }
  const skipped = agenda.skipped.day === today ? agenda.skipped.tasks : [];
  const closed = [...frozen, ...skipped];
  const skip = new Set(closed.map((t) => t.kind));
  const exclude = passagesTouched(closed);
  const budget = settings.minutes;
  const spentReview = sum(closed, (t) => t.kind !== 'new');
  const spentRecent = sum(closed, (t) => t.kind === 'recent');
  const spentOld = sum(closed, (t) => t.kind === 'old' || t.kind === 'rescue');
  const flags = (kind: TaskKind): Partial<Task> => {
    const times = skippedRun(agenda, kind, settings, now);
    return times > 0 ? { skippedTimes: times } : {};
  };
  const byNumber = new Map(passages.map((p) => [p.passage, p]));
  // Memorized ayahs of passage `p` from ayah `from`, less what is set aside and what is already taken today.
  const blocked = new Uint8Array(TOTAL_AYAHS + 2);
  const ayahsOf = (p: number, from: number) => {
    const { start, end } = passageRange(p);
    const out: number[] = [];
    for (let id = Math.max(start, from); id <= end; id++) {
      if (snapshot.state[id] === AyahState.Memorized && !masks.review?.[id] && !blocked[id]) out.push(id);
    }
    return out;
  };
  const tasks: Task[] = [];

  // The recent block, every day, stalest first when the day cannot hold it all; listed in mushaf order.
  const recentTakes: Take[] = [];
  let recentLong = false;
  if (!skip.has('recent')) {
    const order = passages
      .filter((p) => p.recent && !exclude.has(p.passage))
      .sort((a, b) => (dayKey(a.reviewedAt) < dayKey(b.reviewedAt) ? -1 : dayKey(a.reviewedAt) > dayKey(b.reviewedAt) ? 1 : a.passage - b.passage));
    const room = Math.max(0, budget - spentReview);
    let used = 0;
    for (const p of order) {
      const ids = ayahsOf(p.passage, 0);
      const fit = prefix(ids, p.perLine, room - used, recentTakes.length === 0);
      if (!fit.ids.length) break;
      recentTakes.push({ passage: p.passage, ids: fit.ids, minutes: fit.minutes, partial: fit.ids.length < ids.length });
      used += fit.minutes;
      if (used > room + EPS) recentLong = true;
      if (fit.ids.length < ids.length) break;
    }
  }
  const recentTaken = minutesIn(recentTakes);

  // Older review: the day's minutes, from the cycle, or more while a backlog is due (up to the review cap).
  const old = passages.filter((p) => !p.recent && !exclude.has(p.passage));
  const eligible = (p: Scheduled) => !p.recent && !exclude.has(p.passage) && !resting(p, now);
  let backlog = 0;
  for (const p of old) if (!resting(p, now) && isDueOn(p.dueDay, now)) backlog += p.minutes;
  // While anything is already past its deadline, review comes before new work: older review may use the whole day.
  const behind = old.some((p) => p.reviewedAt && !resting(p, now) && calendarDaysBetween(p.reviewedAt, now) > deadlineDays(p.tier));
  const room = Math.max(0, (behind ? budget : reviewCap(load, settings)) - recentTaken - spentRecent);
  const oldDay = Math.max(split.oldMinutes, Math.min(backlog, room));
  const oldLeft = Math.max(0, Math.min(oldDay - spentOld, budget - spentReview - recentTaken));

  // Where the walk begins: where the last recited old review left off, or (before there is one) the material reviewed longest ago.
  let begin = agenda.walk ?? 0;
  if (!begin) {
    let best: Scheduled | null = null;
    for (const p of old) {
      if (!eligible(p)) continue;
      if (!best || dayKey(p.reviewedAt) < dayKey(best.reviewedAt)) best = p;
    }
    if (best) {
      const ids = ayahsOf(best.passage, 0);
      const oldestDay = ids.reduce((m, id) => (dayKey(snapshot.reviewedAt[id]) < m ? dayKey(snapshot.reviewedAt[id]) : m), '9999');
      begin = ids.find((id) => dayKey(snapshot.reviewedAt[id]) === oldestDay) ?? passageRange(best.passage).start;
    } else begin = 1;
  }

  // First pass: where the walk alone would go today. What it reaches needs no separate piece.
  const reach = !skip.has('old') ? walk(byNumber, ayahsOf, eligible, begin, oldLeft) : null;
  const inReach = new Set(reach?.takes.map((t) => t.passage) ?? []);
  const block = (takes: Take[]) => {
    for (const t of takes) for (const id of t.ids) blocked[id] = 1;
  };

  // Rescue: the weakest slipping passage the walk does not reach, paid from the day's older review.
  let rescue: { take: Take; info: Scheduled } | null = null;
  if (!skip.has('rescue')) {
    const slipping = old
      .filter((p) => !inReach.has(p.passage) && p.strength < RESCUE_BELOW)
      .sort((a, b) => a.strength - b.strength || a.passage - b.passage)[0];
    if (slipping && oldLeft > EPS) {
      const ids = ayahsOf(slipping.passage, 0);
      // At most PULL_SHARE of the day, so the walk keeps moving; the rest of a long passage comes next time.
      const fit = prefix(ids, slipping.perLine, oldLeft * PULL_SHARE, true);
      if (fit.ids.length) {
        rescue = { take: { passage: slipping.passage, ids: fit.ids, minutes: fit.minutes, partial: fit.ids.length < ids.length }, info: slipping };
        block([rescue.take]);
      }
    }
  }
  const afterRescue = Math.max(0, oldLeft - (rescue?.take.minutes ?? 0));

  // Pieces pulled forward: set-aside material back early, then what has waited past its deadline, longest first.
  type Pull = { take: Take; role: 'overdue' | 'returned'; reason?: ReturnReason };
  const pulls: Pull[] = [];
  if (!skip.has('old')) {
    const candidates: { p: Scheduled; role: 'overdue' | 'returned'; reason?: ReturnReason; ids: number[]; late: number }[] = [];
    const seen = new Set<number>();
    for (const back of agenda.returned) {
      if (back.purpose !== 'review' || (back.reason !== 'weak' && back.reason !== 'overdue')) continue;
      const since = startOf(back.day);
      for (let n = passageOfAyah(back.range.start); n <= passageOfAyah(back.range.end); n++) {
        const p = byNumber.get(n);
        if (!p || p.recent || exclude.has(n) || inReach.has(n) || seen.has(n)) continue;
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
    for (const p of old) {
      if (inReach.has(p.passage) || seen.has(p.passage) || !p.reviewedAt || resting(p, now)) continue;
      const deadline = deadlineDays(p.tier);
      const age = calendarDaysBetween(p.reviewedAt, now);
      // Calendar days until the walk gets there; a passage it cannot reach at all counts as far off.
      const wait = perWeek > EPS ? Math.floor(((ahead.get(p.passage) ?? Infinity) / perWeek) * 7) : Infinity;
      const late = age + wait - deadline;
      if (late <= 0 || age < deadline - LOOKAHEAD_DAYS) continue;
      const ids = ayahsOf(p.passage, 0).filter((id) => calendarDaysBetween(snapshot.reviewedAt[id], now) >= age - 1);
      if (ids.length) candidates.push({ p, role: 'overdue', ids, late: age - deadline });
    }
    candidates.sort((a, b) => (a.role === b.role ? b.late - a.late || a.p.passage - b.p.passage : a.role === 'returned' ? -1 : 1));
    const pullRoom = afterRescue * PULL_SHARE;
    let used = 0;
    // Back early from being set aside: each its own piece.
    for (const c of candidates.filter((x) => x.role === 'returned')) {
      const fit = prefix(c.ids, c.p.perLine, pullRoom - used, pulls.length === 0 && afterRescue >= AYAH_LINES[c.ids[0]] * c.p.perLine);
      if (!fit.ids.length) break;
      pulls.push({ take: { passage: c.p.passage, ids: fit.ids, minutes: fit.minutes, partial: fit.ids.length < c.ids.length }, role: c.role, reason: c.reason });
      used += fit.minutes;
      block([pulls[pulls.length - 1].take]);
      if (fit.ids.length < c.ids.length) break;
    }
    // Overdue: one piece a day, read in order like the run: from the passage that has waited
    // longest, on through what follows it, outside today's run.
    const late = candidates.find((x) => x.role === 'overdue');
    if (late) {
      const first = AYAH_LINES[late.ids[0]] * late.p.perLine;
      const room = pullRoom - used >= first - EPS ? pullRoom - used : pulls.length === 0 && afterRescue >= first - EPS ? first : 0;
      const piece = walk(byNumber, ayahsOf, (p) => eligible(p) && !inReach.has(p.passage) && isDueOn(p.dueDay, now), late.ids[0], room);
      for (const take of piece.takes) pulls.push({ take, role: 'overdue' });
      block(piece.takes);
    }
  }
  const pulled = pulls.reduce((s, x) => s + x.take.minutes, 0);

  // Second pass: the run, with what is left.
  const run = !skip.has('old') ? walk(byNumber, ayahsOf, eligible, begin, Math.max(0, afterRescue - pulled)) : null;
  const runIds = run ? idsIn(run.takes) : [];
  let oldMinutes = 0;
  if (run && (run.takes.length || pulls.length)) {
    const runRanges = rangesOf(runIds);
    const pieces: TaskPiece[] = [];
    if (run.takes.length) {
      pieces.push({
        role: 'run',
        title: runTitle(runRanges),
        ranges: runRanges,
        minutes: run.minutes,
        ...(run.takes[run.takes.length - 1].partial ? { continues: true } : {}),
      });
    }
    for (const x of pulls.filter((y) => y.role === 'returned')) {
      const ranges = rangesOf(x.take.ids);
      pieces.push({
        role: x.role,
        title: titleOfRanges(ranges),
        ranges,
        minutes: x.take.minutes,
        ...(x.take.partial ? { continues: true } : {}),
        ...(x.reason ? { reason: x.reason } : {}),
      });
    }
    const overdueTakes = pulls.filter((y) => y.role === 'overdue').map((y) => y.take);
    if (overdueTakes.length) {
      const ranges = rangesOf(idsIn(overdueTakes));
      pieces.push({
        role: 'overdue',
        title: runTitle(ranges),
        ranges,
        minutes: minutesIn(overdueTakes),
        ...(overdueTakes[overdueTakes.length - 1].partial ? { continues: true } : {}),
      });
    }
    oldMinutes = run.minutes + pulled;
    const ranges = mergeRanges(pieces.flatMap((p) => p.ranges));
    const sections = new Set([...run.takes, ...pulls.map((x) => x.take)].map((t) => t.passage)).size;
    const returned = pieces.filter((p) => p.role === 'returned');
    tasks.push({
      id: 'old',
      kind: 'old',
      title: run.takes.length ? pieces[0].title : titleOfRanges(ranges),
      subtitle: sectionsCount(sections),
      ranges,
      noor: BASE_NOOR.old,
      minutes: oldMinutes,
      done: false,
      unit: 'passage',
      pieces,
      resume: run.takes.length ? run.resume : begin,
      ...(pulls.some((x) => x.role === 'overdue') ? { overdue: true } : {}),
      ...(returned.length ? { returnedEarly: returned.map((p) => ({ title: p.title, reason: p.reason! })) } : {}),
      ...(run.long ? { longAyah: true } : {}),
      ...flags('old'),
    });
    if (trace) {
      const chosen = new Map<number, Chosen>();
      for (const t of run.takes) chosen.set(t.passage, 'walk');
      for (const x of pulls) chosen.set(x.take.passage, x.role);
      trace.old = {
        chosen,
        limit: oldLeft,
        minutes: oldMinutes,
        begin: run.takes.length ? run.takes[0].ids[0] : begin,
        resumed: agenda.walk !== null && agenda.walk > 0,
        stepped: run.stepped,
        continues: run.takes.length > 0 && run.takes[run.takes.length - 1].partial,
      };
    }
  }

  // New work gets what review left today, so a day with little old review due
  // gives the time to new work rather than losing it.
  const reviewAll = spentReview + recentTaken + oldMinutes + (rescue?.take.minutes ?? 0);
  const perLine = lineMinutes(settings, load.relearning);
  const lines = Math.min(MAX_NEW_LINES, newMinutesAfter(load, settings, reviewAll) / perLine);
  if (lines >= 1 && !skip.has('new')) {
    const ceiling = Math.min(lines * (1 + NEW_OVER_MAX), (budget - reviewAll + dayAllowance(budget)) / perLine);
    const found = nextPortion(snapshot, settings, lines, ceiling, load.relearning, masks.memorize);
    const portion = found.ranges;
    if (trace) trace.new = { lines, perLine, end: found.end, relearning: load.relearning };
    if (portion.length > 0) {
      tasks.push({
        id: 'new',
        kind: 'new',
        title: portionTitle(portion),
        subtitle: ayahsCount(portion),
        ranges: portion,
        noor: BASE_NOOR.new,
        minutes: linesIn(portion) * perLine,
        done: false,
        unit: 'passage',
        ...(found.long ? { longAyah: true } : {}),
        ...flags('new'),
      });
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

/**
 * Completed tasks rebuilt from a day's `review_log` rows, for when the saved plan
 * cannot be read. Ranges are empty (the log does not store them). One task per
 * kind, the first logged, even if old data logged a kind twice.
 */
export function tasksFromLog(rows: LogRow[]): Task[] {
  const seen = new Set<string>();
  const tasks: Task[] = [];
  for (const row of rows) {
    const kind = row.kind as TaskKind;
    if (!(kind in BASE_NOOR) || seen.has(kind)) continue;
    seen.add(kind);
    tasks.push({
      id: kind,
      kind,
      title: row.title,
      subtitle: '',
      ranges: [],
      noor: BASE_NOOR[kind],
      done: true,
      rating: row.rating as Confidence,
      earned: row.noor,
    });
  }
  return KIND_ORDER.flatMap((kind) => tasks.filter((task) => task.kind === kind));
}

const KIND_ORDER: TaskKind[] = ['old', 'recent', 'new', 'rescue'];

/**
 * Today's plan after progress changed. Completed tasks are frozen as they were
 * recited; a completed or skipped kind is not built again; passages already
 * recited (or skipped) today are not asked for again. Everything still pending
 * is rebuilt from the snapshot. With nothing completed this is exactly `buildPlan`.
 */
export function rebuildPlan(snapshot: Snapshot, settings: PlanSettings, now: number, previous: Task[], agenda: Agenda = NO_AGENDA): Task[] {
  return planWithTrace(snapshot, settings, now, previous, agenda);
}

function planWithTrace(snapshot: Snapshot, settings: PlanSettings, now: number, previous: Task[], agenda: Agenda, trace?: PlanTrace): Task[] {
  const frozen = previous.filter((task) => task.done);
  const pending = compose(snapshot, settings, now, frozen, agenda, trace);
  const all = [...frozen, ...pending];
  return KIND_ORDER.flatMap((kind) => all.filter((task) => task.kind === kind));
}

/**
 * Today's plan exactly as `rebuildPlan` makes it from `today` (or `buildPlan`
 * with nothing done), with the decisions behind it, and every memorized
 * passage as the plan sees it. For `whyOf`; it decides nothing of its own.
 */
export function explainPlan(
  snapshot: Snapshot,
  settings: PlanSettings,
  now: number,
  today: Task[] = [],
  agenda: Agenda = NO_AGENDA,
): { tasks: Task[]; trace: PlanTrace; outlook: Map<number, PassageOutlook & { recordedAt: number; dueness: number }> } {
  const trace: PlanTrace = { slowed: 'none', weakShare: 0 };
  const tasks = planWithTrace(snapshot, settings, now, today, agenda, trace);
  const outlook = new Map(
    scheduleOf(snapshot, settings, now, masksOf(agenda, now)).passages.map((p) => [
      p.passage,
      {
        passage: p.passage,
        range: passageRange(p.passage),
        strength: p.strength,
        tier: p.tier,
        intervalDays: p.interval,
        dueDay: p.dueDay,
        dueAt: startOf(p.dueDay),
        recordedAt: p.reviewedAt,
        dueness: dueness(p, now),
      },
    ]),
  );
  return { tasks, trace, outlook };
}

/** True when a saved plan still has pending tasks from the older page engine: rebuild it with `rebuildPlan`. */
export function isStalePlan(tasks: Task[]): boolean {
  return tasks.some((task) => !task.done && task.unit !== 'passage');
}

const WEEK_MS = 7 * DAY_MS;
const MAX_WEEKS = 52 * 60;

/**
 * Walks the plan forward a week at a time, letting review grow as more is
 * memorized, and returns when the goal would be reached. Null means never at
 * this budget. A weak passage is assumed repaired by its review; new material
 * stays standard, so only what is already firm or settled costs less. Amounts
 * are in 15-line units (`size`).
 */
function projectFinish(found: Survey, settings: PlanSettings, now: number, trace?: number[]): number | null {
  const review = settings.speed.review;
  const held: Record<OldTier, number> = { repair: 0, standard: 0, firm: 0, settled: 0 };
  let recentSize = 0;
  for (const p of found.passages) {
    if (p.tier === 'recent') recentSize += p.size;
    else held[p.tier] += p.size;
  }
  let fresh = found.freshLines;
  let relearn = found.relearnLines;
  // What was learned in the last two weeks sits in the daily recent block.
  let lastWeek = recentSize / 2;
  let weekBefore = recentSize / 2;
  const days = activeDays(settings);

  for (let week = 0; week < MAX_WEEKS; week++) {
    const total = held.repair + held.standard + held.firm + held.settled + lastWeek + weekBefore;
    trace?.push(total);
    if (fresh + relearn <= 0.01) return now + week * WEEK_MS;
    const split = allocate(
      {
        recentMinutes: (lastWeek + weekBefore) * STRONG_PAGE_MINUTES * review,
        old: {
          repair: held.repair * SHAKY_PAGE_MINUTES * review,
          standard: held.standard * STRONG_PAGE_MINUTES * review,
          firm: held.firm * STRONG_PAGE_MINUTES * review,
          settled: held.settled * STRONG_PAGE_MINUTES * review,
        },
        weakShare: total ? held.repair / total : 0,
        learning: true,
        relearning: relearn > 0.01,
      },
      settings,
    );
    if (split.newMinutes <= 0 && held.repair < 0.5) return null;

    let minutes = split.newMinutes * days;
    let learned = 0;
    if (relearn > 0.01) {
      const lines = Math.min(relearn, minutes / lineMinutes(settings, true), MAX_NEW_LINES * days);
      relearn -= lines;
      minutes -= lines * lineMinutes(settings, true);
      learned += lines;
    } else {
      const lines = Math.min(fresh, minutes / lineMinutes(settings, false), MAX_NEW_LINES * days);
      fresh -= lines;
      learned += lines;
    }

    // Weak passages are seen twice a cycle; a review repairs them to standard.
    // Nothing is assumed to rise further: only what is firm or settled today
    // is costed lighter, so the estimate does not promise on the reciter's behalf.
    const repaired = held.repair * Math.min(1, 7 / intervalDays('repair', split.cycle));
    held.repair -= repaired;
    held.standard += repaired + weekBefore;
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
  relearning: boolean;
  /** Nothing left to learn: the plan is maintenance only. */
  maintaining: boolean;
  hasReview: boolean;
  cycle: number;
  reviewMinutes: number;
  slowed: Slowed;
  overloaded: boolean;
  /** Estimated finish, or null when the goal is never reached at this budget. */
  finishAt: number | null;
  /** Set when a target date is missed: the minutes a day that would meet it, or null if none would. */
  targetMissed: boolean;
  neededMinutes: number | null;
  /** Set when there is no finish at this budget: the fewest minutes a day that do reach the end. */
  minimumMinutes: number | null;
};

/** The plan in plain figures, for the summary shown to the reciter. */
export function summarizePlan(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda = NO_AGENDA): PlanSummary {
  const found = survey(snapshot, settings, now, masksOf(agenda, now));
  const load = loadOf(found);
  const split = allocate(load, settings);
  const lines = Math.min(MAX_NEW_LINES, split.newMinutes / lineMinutes(settings, load.relearning));
  const finishAt = load.learning ? projectFinish(found, settings, now) : null;

  let targetMissed = false;
  let neededMinutes: number | null = null;
  if (load.learning && settings.targetAt && (finishAt === null || finishAt > settings.targetAt)) {
    targetMissed = true;
    for (let minutes = settings.minutes + 5; minutes <= 300; minutes += 5) {
      const finish = projectFinish(found, { ...settings, minutes }, now);
      if (finish !== null && finish <= settings.targetAt) {
        neededMinutes = minutes;
        break;
      }
    }
  }

  let minimumMinutes: number | null = null;
  if (load.learning && finishAt === null) {
    for (let minutes = settings.minutes + 5; minutes <= 300; minutes += 5) {
      if (projectFinish(found, { ...settings, minutes }, now) !== null) {
        minimumMinutes = minutes;
        break;
      }
    }
  }

  return {
    days: activeDays(settings),
    minutes: settings.minutes,
    lines: lines >= 1 ? Math.round(lines) : 0,
    relearning: load.relearning,
    maintaining: !load.learning,
    hasReview: found.passages.length > 0,
    cycle: split.cycle,
    reviewMinutes: split.reviewMinutes,
    slowed: split.slowed,
    overloaded: split.overloaded,
    finishAt,
    targetMissed,
    neededMinutes,
    minimumMinutes,
  };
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
): { juz: number[]; pages: number[]; finishAt: number | null } {
  const trace: number[] = [];
  const finishAt = projectFinish(survey(snapshot, settings, now, masksOf(agenda, now)), settings, now, trace);
  const pages = trace.slice(0, 521);
  return { juz: pages.map((p) => (p * LINES_PER_PAGE) / LINES_PER_JUZ), pages, finishAt };
}

const RATING_SHARE: Record<Confidence, number> = { solid: 1, shaky: 0.6, weak: 0.3 };

/** Noor rewards strength, not speed: a shaky or forgotten recitation still earns something. */
export function noorFor(task: Task, rating: Confidence): number {
  return Math.round(task.noor * RATING_SHARE[rating]);
}
