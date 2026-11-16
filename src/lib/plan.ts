/**
 * Builds the day's plan from what the reciter knows and the time they have.
 *
 * The unit of work is the **passage**: a ruku' section, the natural stopping
 * point every tradition marks (556 of them, each inside one surah). Every
 * memorized passage has a strength, a review tier and a due day; review is
 * planned passage by passage and named by surah and ayah, never by page.
 *
 * Everything is costed in minutes. Review is paid for first: the recent block
 * every day, plus a slice of older material. Older material is reviewed on a
 * cycle of 7 to 30 days, and each passage comes round at its own interval: the
 * cycle shortened for passages needing repair, lengthened for passages recited
 * solidly after days away (see TIER_FACTOR). Whatever time is left goes to new
 * memorization. New work slows or pauses while too much of what is already
 * memorized needs repair.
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
  startsQuarter,
  surahOfAyah,
  surahRange,
  surahs,
  TOTAL_PASSAGES,
} from '@/data/quran';
import type { LogRow } from '@/lib/db';
import { ayahsCount, describeRange, placeOf, sectionsCount, titleOf, titleOfRanges } from '@/lib/labels';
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

export type Task = {
  id: string;
  kind: TaskKind;
  title: string;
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

/** Assumed minutes to recite 15 lines that are known well, and 15 that are not. */
const STRONG_PAGE_MINUTES = 1.5;
const SHAKY_PAGE_MINUTES = 3;
/** Assumed minutes to memorize a new line, and to relearn a forgotten one. */
const NEW_LINE_MINUTES = 4;
const RELEARN_LINE_MINUTES = 2;

const RECENT_DAYS = 14;
const CYCLE_MIN = 7;
const CYCLE_MAX = 30;
/** While there is still new material to learn, review aims to stay within this share of the day. */
const REVIEW_SHARE = 0.5;
/** A passage below this strength counts as needing repair. */
const REPAIR_BELOW = 0.65;
const HALVE_NEW_ABOVE = 0.3;
const PAUSE_NEW_ABOVE = 0.5;
const MAX_NEW_LINES = 45;
const RESCUE_BELOW = 0.45;

/**
 * Where a new portion may end. Its size comes from the reciter's minutes and
 * measured pace; its end then moves to the end of a ruku' when one falls
 * between 70% and 110% of that size (the nearest to it), so a day's lesson
 * closes on a natural stopping point. Short of one, it ends at the ayah that
 * reaches the size. It may fall short more than run over, because review time
 * is fixed and new work is what gives.
 */
const NEW_END_UNDER = 0.3;
const NEW_END_OVER = 0.1;

/**
 * Review checkpoints. The day's older review is taken as checkpoints: runs of
 * consecutive passages in one surah, grown from the most overdue passage while
 * the day's review budget (at the reciter's measured pace) holds them. So a
 * reciter with little time or a slow pace is asked for one section, and a
 * faster one for a quarter or more. A neighbour joins a checkpoint if it is
 * due, or if it is at least GROUP_FROM through its interval and taking it early
 * leaves room for every passage that is due. A checkpoint never crosses into
 * the next surah, always ends at a ruku' end, and prefers to end where a
 * quarter (or the surah) ends: neighbours taken early past the last such end
 * are dropped again.
 */
const GROUP_FROM = 0.5;

/**
 * How often an older passage comes round, as a multiple of the cycle. A passage
 * that needs repair comes twice as often. One that has held solid after days
 * away is firm and can wait twice as long; one that has also held after two
 * weeks away is settled and waits four times as long. This is what lets a juz
 * known for years (often the short surahs) rest while newer material gets the
 * attention.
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
  reviewedAt: number;
  recent: boolean;
  /** Minutes to recite the memorized part of this passage. */
  minutes: number;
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

function inGoal(settings: PlanSettings, juz: ReadonlySet<number>, id: number): boolean {
  if (settings.goal === 'all') return true;
  if (settings.goal === 'keep') return false;
  return juz.has(juzOfAyah(id));
}

/** One pass over the Quran, passage by passage: what is memorized, how strong, and what is left. */
function survey(snapshot: Snapshot, settings: PlanSettings, now: number): Survey {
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
        memorized++;
        lines += AYAH_LINES[id];
        const reviewed = snapshot.reviewedAt[id];
        strengthSum += effectiveStrength(snapshot.strength[id], reviewed, now);
        recordedSum += snapshot.strength[id];
        if (reviewed && (!oldest || reviewed < oldest)) oldest = reviewed;
        if (snapshot.memorizedAt[id] > newest) newest = snapshot.memorizedAt[id];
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
    const recent = now - newest < RECENT_DAYS * DAY_MS;
    passages.push({
      passage,
      strength,
      recorded,
      tier: tierOf(recent, strength, recorded),
      reviewedAt: oldest,
      recent,
      share: memorized / (end - start + 1),
      size,
      minutes: (strength >= 0.75 ? STRONG_PAGE_MINUTES : SHAKY_PAGE_MINUTES) * size * settings.speed.review,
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
 * The next ayahs to learn, about `lines` long (see NEW_END_UNDER). Forgotten
 * material is relearned before anything new. The end moves to a ruku' end when
 * one is within reach; otherwise a short surah is finished rather than left
 * with a tail of one or two ayahs. Always whole ayahs, however long one is.
 */
function nextPortion(
  snapshot: Snapshot,
  settings: PlanSettings,
  lines: number,
  relearning: boolean,
): { ranges: AyahRange[]; end: PortionEnd } {
  const goalJuz = new Set(settings.goalJuz);
  const wanted = (id: number) =>
    relearning
      ? snapshot.state[id] === AyahState.Memorizing
      : snapshot.state[id] === AyahState.NotStarted && inGoal(settings, goalJuz, id);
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
        for (let rest = id; rest <= end && wanted(rest); rest++) tail++;
        const closes = id + tail > end;
        const touching = id > start && taken[plainEnd].id === id - 1;
        if (touching && closes && tail <= 2) {
          for (let rest = id; rest <= end; rest++) {
            amount += AYAH_LINES[rest];
            taken.push({ id: rest, amount });
          }
          plainEnd = taken.length - 1;
          tailTaken = true;
          break;
        }
      }
      if (amount >= lines * (1 + NEW_END_OVER)) break scan;
      amount += AYAH_LINES[id];
      taken.push({ id, amount });
    }
  }
  if (taken.length === 0) return { ranges: [], end: 'rest' };
  const reached = plainEnd >= 0;
  if (plainEnd < 0) plainEnd = taken.length - 1;

  // A ruku' end within reach, nearest the size, wins over the plain end.
  let best = -1;
  for (let i = 0; i < taken.length; i++) {
    const { id, amount: at } = taken[i];
    if (at < lines * (1 - NEW_END_UNDER) || at > lines * (1 + NEW_END_OVER)) continue;
    if (!endsPassage(id)) continue;
    if (best < 0 || Math.abs(at - lines) < Math.abs(taken[best].amount - lines)) best = i;
  }
  const cut = best >= 0 ? best : plainEnd;
  const how: PortionEnd = best >= 0 ? 'section' : !reached ? 'rest' : tailTaken ? 'surah' : 'reach';

  const ranges: AyahRange[] = [];
  for (const { id } of taken.slice(0, cut + 1)) {
    const last = ranges[ranges.length - 1];
    if (last && last.end === id - 1 && surahOfAyah(id).n === surahOfAyah(last.start).n) last.end = id;
    else ranges.push({ start: id, end: id });
  }
  return { ranges, end: how };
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
 * How a new portion ended: at a ruku' end within reach ('section'), at the ayah
 * that reached its size ('reach'), finishing a surah's last one or two ayahs
 * ('surah'), or with everything left to learn ('rest').
 */
export type PortionEnd = 'section' | 'reach' | 'surah' | 'rest';

/** Why a passage is in the day's old review. */
export type Chosen = 'due' | 'neighbour' | 'early';

/** What `compose` decided and why, for `explainPlan`. Filled only when asked for. */
export type PlanTrace = {
  old?: {
    /** Each chosen passage and why: due now, an adjoining passage at least half through its time, or taken early to spread the load. */
    chosen: Map<number, Chosen>;
    /** The day's minutes for older review, at the reciter's pace. */
    limit: number;
    minutes: number;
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
function scheduleOf(snapshot: Snapshot, settings: PlanSettings, now: number): Schedule {
  const found = survey(snapshot, settings, now);
  const load = loadOf(found);
  const split = allocate(load, settings);
  const passages = found.passages.map((p): Scheduled => {
    const interval = passageInterval(p.tier, split.cycle, p.passage);
    const dueDay = p.tier === 'recent' ? nextActiveDayAfter(settings, p.reviewedAt) : dueDayOf(p.reviewedAt, interval);
    return { ...p, interval, dueDay };
  });
  return { found, load, split, passages };
}

/** Firm and settled passages rest until they are due; everything else may come early to spread the load. */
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

/** Every memorized passage with how it is being reviewed and when it comes back, as the plan sees it. */
export function passageOutlook(snapshot: Snapshot, settings: PlanSettings, now: number): PassageOutlook[] {
  return scheduleOf(snapshot, settings, now).passages.map((p) => ({
    passage: p.passage,
    range: passageRange(p.passage),
    strength: p.strength,
    tier: p.tier,
    intervalDays: p.interval,
    dueDay: p.dueDay,
    dueAt: startOf(p.dueDay),
  }));
}

const NO_KINDS: ReadonlySet<TaskKind> = new Set();
const NO_PASSAGES: ReadonlySet<number> = new Set();

export function buildPlan(snapshot: Snapshot, settings: PlanSettings, now: number): Task[] {
  return compose(snapshot, settings, now, NO_KINDS, NO_PASSAGES);
}

/** True when the passage ends where a quarter or its surah ends: the preferred end of a checkpoint. */
function endsAtMarker(passage: number): boolean {
  const { end } = passageRange(passage);
  return end === surahRange(surahOfAyah(end).n).end || startsQuarter(end + 1);
}

/**
 * The day's older review as checkpoints (see GROUP_FROM): most overdue first,
 * each grown forward through its surah. Returns the passages chosen and their minutes.
 */
function checkpoints(
  queue: Scheduled[],
  limit: number,
  now: number,
): { chosen: Scheduled[]; minutes: number; why: Map<number, Chosen> } {
  const order = [...queue].sort((a, b) => dueness(b, now) - dueness(a, now) || a.passage - b.passage);
  const byNumber = new Map(queue.map((p) => [p.passage, p]));
  const due = (p: Scheduled) => isDueOn(p.dueDay, now);
  const taken = new Set<number>();
  const chosen: Scheduled[] = [];
  const why = new Map<number, Chosen>();
  let minutes = 0;
  // Minutes of due passages not yet taken: room that early neighbours may not use.
  let dueLeft = 0;
  for (const p of queue) if (due(p)) dueLeft += p.minutes;
  const take = (p: Scheduled, as: Chosen) => {
    why.set(p.passage, due(p) ? 'due' : as);
    taken.add(p.passage);
    chosen.push(p);
    minutes += p.minutes;
    if (due(p)) dueLeft -= p.minutes;
  };
  const drop = (p: Scheduled) => {
    why.delete(p.passage);
    taken.delete(p.passage);
    chosen.splice(chosen.indexOf(p), 1);
    minutes -= p.minutes;
  };
  const fits = (p: Scheduled) => chosen.length === 0 || minutes + p.minutes / 2 <= limit;

  for (const seed of order) {
    if (taken.has(seed.passage)) continue;
    if (!fits(seed)) break;
    take(seed, 'early');
    const run = [seed];
    const surah = surahOfAyah(passageRange(seed.passage).start).n;
    for (let n = seed.passage + 1; ; n++) {
      const next = byNumber.get(n);
      if (!next || taken.has(n) || surahOfAyah(passageRange(n).start).n !== surah) break;
      // A neighbour must fit whole; only a checkpoint's first passage may run half over, as a page could.
      if (minutes + next.minutes > limit) break;
      if (!due(next) && (dueness(next, now) < GROUP_FROM || minutes + next.minutes + dueLeft > limit)) break;
      take(next, 'neighbour');
      run.push(next);
    }
    // Prefer to end at a quarter or the surah's end: drop early neighbours past the last such end.
    let keep = run.length - 1;
    while (keep > 0 && !endsAtMarker(run[keep].passage) && !due(run[keep])) keep--;
    if (keep > 0 && endsAtMarker(run[keep].passage)) for (const p of run.slice(keep + 1)) if (!due(p)) drop(p);
  }
  return { chosen, minutes, why };
}

/**
 * Builds the tasks for a day. `skip` names kinds that are not built (already
 * done today) and `exclude` the passages that old, recent and rescue must leave
 * out (already recited today). Time is still split from the full load.
 */
function compose(
  snapshot: Snapshot,
  settings: PlanSettings,
  now: number,
  skip: ReadonlySet<TaskKind>,
  exclude: ReadonlySet<number>,
  trace?: PlanTrace,
): Task[] {
  if (!isActiveDay(settings, now)) return [];
  const { load, split, passages } = scheduleOf(snapshot, settings, now);
  const tasks: Task[] = [];
  if (trace) {
    trace.slowed = split.slowed;
    trace.weakShare = load.weakShare;
  }

  const recent = passages.filter((p) => p.recent && !exclude.has(p.passage));
  const old = passages.filter((p) => !p.recent && !exclude.has(p.passage));

  // Review first: older material, then the recent block, then anything new.
  let chosen: Scheduled[] = [];
  const queue = old.filter((p) => !resting(p, now));
  // Minutes of review the day has taken; the recent block counts in full.
  let reviewed = load.recentMinutes + (skip.has('old') ? split.oldMinutes : 0);
  if (queue.length > 0 && !skip.has('old')) {
    // A backlog of passages already due may take more than the day's usual share,
    // up to the review cap, so a cohort that came due together clears quickly.
    let backlog = 0;
    for (const p of queue) if (isDueOn(p.dueDay, now)) backlog += p.minutes;
    const room = Math.max(0, reviewCap(load, settings) - load.recentMinutes);
    const limit = Math.max(split.oldMinutes, Math.min(backlog, room));
    const picked = checkpoints(queue, limit, now);
    chosen = picked.chosen;
    reviewed += picked.minutes;
    if (trace) trace.old = { chosen: picked.why, limit, minutes: picked.minutes };
    const ranges = chosen.map((p) => p.passage).sort((a, b) => a - b).map(passageRange);
    tasks.push({
      id: 'old',
      kind: 'old',
      title: titleOfRanges(ranges),
      subtitle: `Old review, ${sectionsCount(ranges.length)}`,
      ranges,
      noor: BASE_NOOR.old,
      minutes: picked.minutes,
      done: false,
      unit: 'passage',
    });
  }

  if (recent.length > 0 && !skip.has('recent')) {
    const ranges = recent.map((p) => passageRange(p.passage));
    tasks.push({
      id: 'recent',
      kind: 'recent',
      title: titleOfRanges(ranges),
      subtitle: `Recent review, ${sectionsCount(ranges.length)}`,
      ranges,
      noor: BASE_NOOR.recent,
      minutes: recent.reduce((sum, p) => sum + p.minutes, 0),
      done: false,
      unit: 'passage',
    });
  }

  // New work gets what review left today, so a day with little old review due
  // gives the time to new work rather than losing it.
  const perLine = lineMinutes(settings, load.relearning);
  const lines = Math.min(MAX_NEW_LINES, newMinutesAfter(load, settings, reviewed) / perLine);
  if (lines >= 1 && !skip.has('new')) {
    const { ranges: portion, end } = nextPortion(snapshot, settings, lines, load.relearning);
    if (trace) trace.new = { lines, perLine, end, relearning: load.relearning };
    if (portion.length > 0) {
      tasks.push({
        id: 'new',
        kind: 'new',
        title: portionTitle(portion),
        subtitle: `${load.relearning ? 'Relearn' : 'New'}, ${ayahsCount(portion)}`,
        ranges: portion,
        noor: BASE_NOOR.new,
        minutes: linesIn(portion) * perLine,
        done: false,
        unit: 'passage',
      });
    }
  }

  const inPlan = new Set(chosen.map((p) => p.passage));
  const slipping = old
    .filter((p) => !inPlan.has(p.passage) && p.strength < RESCUE_BELOW)
    .sort((a, b) => a.strength - b.strength)[0];
  if (slipping && !skip.has('rescue')) {
    const range = passageRange(slipping.passage);
    tasks.push({
      id: 'rescue',
      kind: 'rescue',
      title: `Rescue ${titleOf(range)}`,
      subtitle: `Slipping, ${placeOf(range.start)}`,
      ranges: [range],
      noor: BASE_NOOR.rescue,
      minutes: slipping.minutes,
      done: false,
      unit: 'passage',
    });
  }

  return tasks;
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
 * recited; a completed kind is not built again; passages already recited today
 * are not asked for again. Everything still pending is rebuilt from the snapshot.
 * With nothing completed this is exactly `buildPlan`.
 */
export function rebuildPlan(snapshot: Snapshot, settings: PlanSettings, now: number, previous: Task[]): Task[] {
  return planWithTrace(snapshot, settings, now, previous);
}

function planWithTrace(snapshot: Snapshot, settings: PlanSettings, now: number, previous: Task[], trace?: PlanTrace): Task[] {
  const frozen = previous.filter((task) => task.done);
  if (frozen.length === 0) return compose(snapshot, settings, now, NO_KINDS, NO_PASSAGES, trace);

  // Any passage touched by a completed task (also one saved by the older page engine) is left out.
  const exclude = new Set<number>();
  for (const { ranges } of frozen) {
    for (const { start, end } of ranges) {
      for (let passage = passageOfAyah(start); passage <= passageOfAyah(end); passage++) exclude.add(passage);
    }
  }
  const pending = compose(snapshot, settings, now, new Set(frozen.map((task) => task.kind)), exclude, trace);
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
): { tasks: Task[]; trace: PlanTrace; outlook: Map<number, PassageOutlook & { recordedAt: number; dueness: number }> } {
  const trace: PlanTrace = { slowed: 'none', weakShare: 0 };
  const tasks = planWithTrace(snapshot, settings, now, today, trace);
  const outlook = new Map(
    scheduleOf(snapshot, settings, now).passages.map((p) => [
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
export function summarizePlan(snapshot: Snapshot, settings: PlanSettings, now: number): PlanSummary {
  const found = survey(snapshot, settings, now);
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
): { juz: number[]; pages: number[]; finishAt: number | null } {
  const trace: number[] = [];
  const finishAt = projectFinish(survey(snapshot, settings, now), settings, now, trace);
  const pages = trace.slice(0, 521);
  return { juz: pages.map((p) => (p * LINES_PER_PAGE) / LINES_PER_JUZ), pages, finishAt };
}

const RATING_SHARE: Record<Confidence, number> = { solid: 1, shaky: 0.6, weak: 0.3 };

/** Noor rewards strength, not speed: a shaky or forgotten recitation still earns something. */
export function noorFor(task: Task, rating: Confidence): number {
  return Math.round(task.noor * RATING_SHARE[rating]);
}
