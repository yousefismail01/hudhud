/**
 * Builds the day's plan from what the reciter knows and the time they have.
 *
 * Everything is costed in minutes. Review is paid for first: the recent block
 * every day, plus a slice of older material. Older material is reviewed on a
 * cycle of 7 to 30 days, and each page comes round at its own interval: the
 * cycle shortened for pages needing repair, lengthened for pages recited
 * solidly after days away (see TIER_FACTOR). Whatever time is left goes to new
 * memorization, measured in lines. New work slows or pauses while too much of
 * what is already memorized needs repair.
 *
 * Work is cut into the pages of the reciter's chosen print (`settings.mushaf`),
 * but always measured in reference lines: the Madinah print's, 15 to a page,
 * the unit the speeds below were set in. So the same ayahs cost the same minutes
 * in any print, and a page of a 13-line print costs less than a Madinah page.
 *
 * The speeds and thresholds here are starting assumptions. They should be
 * reviewed by a hifz teacher, and the speeds adjust to the reciter's own pace.
 */
import { DEFAULT_MUSHAF, type Layout, type Mushaf, mushafOf, REFERENCE, REFERENCE_LINES } from '@/data/mushafs';
import { type AyahRange, ayahRef, juzOfAyah, surahRange, surahs } from '@/data/quran';
import type { LogRow } from '@/lib/db';
import { describePages, describeRange, linesCount, pageLabel, pagesCount } from '@/lib/labels';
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
  /** The print they recite from, an id in `MUSHAFS`. Unknown ids fall back to the default. */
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

/** Lines on a reference page: the unit work is measured in, whatever the reciter's print. */
export const LINES_PER_PAGE = REFERENCE.lines;
/** Assumed minutes to recite a page that is known well, and one that is not. */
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
/** A page below this strength counts as needing repair. */
const REPAIR_BELOW = 0.65;
const HALVE_NEW_ABOVE = 0.3;
const PAUSE_NEW_ABOVE = 0.5;
const MAX_NEW_LINES = 45;
const RESCUE_BELOW = 0.45;

/**
 * How often an older page comes round, as a multiple of the cycle. A page that
 * needs repair comes twice as often. A page that has held solid after days
 * away is firm and can wait twice as long; one that has also held after two
 * weeks away is settled and waits four times as long. This is what lets a juz
 * known for years (often the short surahs) rest while newer material gets the
 * attention.
 */
const TIER_FACTOR: Record<OldTier, number> = { repair: 0.5, standard: 1, firm: 2, settled: 4 };
/**
 * Recorded strength (at the last review, not decayed) that marks a page firm or
 * settled. Solid recitations close together climb no higher than 0.9; a solid
 * one after at least 5 days away lifts a page to 0.95 (firm), and another after
 * at least 14 days lifts it to 1 (settled). See `strengthAfter`.
 */
const FIRM_FROM = 0.93;
const SETTLED_FROM = 0.99;
/** No page waits longer than this, however long the cycle. */
const MAX_INTERVAL_DAYS = 60;
/**
 * A firm page waits at most this long. At the firm threshold (0.93, half-life
 * about 136 days) 40 days still leaves it solid, 0.76; 60 days would let it
 * drift to shaky, 0.69, before it came round.
 */
const FIRM_MAX_DAYS = 40;
/**
 * Each page's interval is nudged by up to this share, by a fixed amount from
 * its page number, so pages learned or reviewed together do not all come due
 * on the same day. Deterministic, so a page's day does not move between runs.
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

/** The reciter's chosen print. */
export function mushafFor(settings: PlanSettings): Mushaf {
  return mushafOf(settings.mushaf);
}

/** The pages work is cut by under these settings. */
export function layoutFor(settings: PlanSettings): Layout {
  return mushafOf(settings.mushaf).layout;
}

/** How a memorized page is reviewed: daily while recent, then at an interval set by how well it is held. */
export type ReviewTier = 'recent' | 'repair' | 'standard' | 'firm' | 'settled';
type OldTier = Exclude<ReviewTier, 'recent'>;
const OLD_TIERS: OldTier[] = ['repair', 'standard', 'firm', 'settled'];

type PageInfo = {
  page: number;
  /** Effective strength now: decayed since the last review. */
  strength: number;
  /** Strength as recorded at the last review, not decayed. */
  recorded: number;
  tier: ReviewTier;
  reviewedAt: number;
  recent: boolean;
  /** Minutes to recite the memorized part of this page. */
  minutes: number;
  /** How much of the page is memorized, 0 to 1. */
  share: number;
  /** The memorized part in reference pages: the same for the same ayahs in any print. */
  size: number;
};

type Survey = {
  pages: PageInfo[];
  /** Lines still to memorize inside the goal, and forgotten lines to relearn. */
  freshLines: number;
  relearnLines: number;
};

function inGoal(settings: PlanSettings, juz: ReadonlySet<number>, id: number): boolean {
  if (settings.goal === 'all') return true;
  if (settings.goal === 'keep') return false;
  return juz.has(juzOfAyah(id));
}

/** One pass over the mushaf: what is memorized, how strong, and what is left. */
function survey(snapshot: Snapshot, settings: PlanSettings, now: number): Survey {
  const goalJuz = new Set(settings.goalJuz);
  const pages: PageInfo[] = [];
  const layout = layoutFor(settings);
  let freshLines = 0;
  let relearnLines = 0;
  for (let page = 1; page <= layout.totalPages; page++) {
    const { start, end } = layout.pageRange(page);
    let memorized = 0;
    // The memorized share of each reference page this page overlaps, summed.
    let size = 0;
    let refPage = 0;
    let refCount = 0;
    let strengthSum = 0;
    let recordedSum = 0;
    let oldest = 0;
    let newest = 0;
    for (let id = start; id <= end; id++) {
      const state = snapshot.state[id];
      if (state === AyahState.Memorized) {
        memorized++;
        const ref = REFERENCE.pageOfAyah(id);
        if (ref !== refPage) {
          size += refShare(refPage, refCount);
          refPage = ref;
          refCount = 0;
        }
        refCount++;
        const reviewed = snapshot.reviewedAt[id];
        strengthSum += effectiveStrength(snapshot.strength[id], reviewed, now);
        recordedSum += snapshot.strength[id];
        if (reviewed && (!oldest || reviewed < oldest)) oldest = reviewed;
        if (snapshot.memorizedAt[id] > newest) newest = snapshot.memorizedAt[id];
      } else if (state === AyahState.Memorizing) {
        relearnLines += REFERENCE_LINES[id];
      } else if (inGoal(settings, goalJuz, id)) {
        freshLines += REFERENCE_LINES[id];
      }
    }
    if (memorized === 0) continue;
    size += refShare(refPage, refCount);
    const strength = strengthSum / memorized;
    const recorded = recordedSum / memorized;
    const share = memorized / (end - start + 1);
    const recent = now - newest < RECENT_DAYS * DAY_MS;
    pages.push({
      page,
      strength,
      recorded,
      tier: tierOf(recent, strength, recorded),
      reviewedAt: oldest,
      recent,
      share,
      size,
      minutes: (strength >= 0.75 ? STRONG_PAGE_MINUTES : SHAKY_PAGE_MINUTES) * size * settings.speed.review,
    });
  }
  return { pages, freshLines, relearnLines };
}

/** `count` ayahs of a reference page as a share of it; 0 for no page. */
function refShare(page: number, count: number): number {
  if (!page) return 0;
  const { start, end } = REFERENCE.pageRange(page);
  return count / (end - start + 1);
}

/** Repair goes by how the page holds now; firm and settled by how it was last recited. */
function tierOf(recent: boolean, strength: number, recorded: number): ReviewTier {
  if (recent) return 'recent';
  if (strength < REPAIR_BELOW) return 'repair';
  if (recorded >= SETTLED_FROM) return 'settled';
  if (recorded >= FIRM_FROM) return 'firm';
  return 'standard';
}

const capOf = (tier: OldTier) => (tier === 'firm' ? FIRM_MAX_DAYS : MAX_INTERVAL_DAYS);

/** Typical days between reviews of a page in this tier, at this cycle, for costing the load. Recent pages come every day. */
function intervalDays(tier: ReviewTier, cycle: number): number {
  if (tier === 'recent') return 1;
  return Math.min(cycle * TIER_FACTOR[tier], capOf(tier));
}

/** A fixed number in [-1, 1] for each page, well scattered between neighbours. */
function pageJitter(page: number): number {
  return (((page * 7919) % 101) / 100) * 2 - 1;
}

/**
 * Whole calendar days between reviews of this page: its tier's interval nudged
 * by `pageJitter`, never above the tier's cap (a nudge past it is mirrored
 * below) and never under a day.
 */
function pageInterval(tier: ReviewTier, cycle: number, page: number): number {
  if (tier === 'recent') return 1;
  const base = intervalDays(tier, cycle);
  const nudge = INTERVAL_SPREAD * pageJitter(page);
  const days = base * (1 + nudge) > capOf(tier) ? base * (1 - Math.abs(nudge)) : base * (1 + nudge);
  return Math.max(1, Math.round(days));
}

/** The calendar day a page reviewed at `reviewedAt` comes due, or '' (due already) when never reviewed. */
function dueDayOf(reviewedAt: number, interval: number): string {
  return reviewedAt ? shiftDay(dayKey(reviewedAt), interval) : '';
}

/** A page is due on its due day, whatever the hour, and every day after. */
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
  // Each page's share of a cycle is its minutes over its interval in cycles, so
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
  for (const page of found.pages) {
    if (page.tier === 'recent') recentMinutes += page.minutes;
    else old[page.tier] += page.minutes;
    total += page.size;
    if (page.strength < REPAIR_BELOW) weak += page.size;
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

/**
 * The next ayahs to learn, about `lines` long. Forgotten material is relearned
 * before anything new. A short surah is finished rather than left with a tail.
 */
function nextPortion(snapshot: Snapshot, settings: PlanSettings, lines: number, relearning: boolean): AyahRange[] {
  const goalJuz = new Set(settings.goalJuz);
  const wanted = (id: number) =>
    relearning
      ? snapshot.state[id] === AyahState.Memorizing
      : snapshot.state[id] === AyahState.NotStarted && inGoal(settings, goalJuz, id);
  const order = settings.direction === 'end' ? [...surahs].reverse() : surahs;
  const ranges: AyahRange[] = [];
  let amount = 0;
  for (const surah of order) {
    const { start, end } = surahRange(surah.n);
    let run: AyahRange | null = null;
    for (let id = start; id <= end; id++) {
      if (!wanted(id)) {
        run = null;
        continue;
      }
      if (amount >= lines) {
        // Take a remaining tail of one or two ayahs now rather than tomorrow.
        let tail = 0;
        for (let rest = id; rest <= end && wanted(rest); rest++) tail++;
        const closes = id + tail > end;
        if (run && closes && tail <= 2) run.end = end;
        return ranges;
      }
      if (run) run.end = id;
      else {
        run = { start: id, end: id };
        ranges.push(run);
      }
      amount += REFERENCE_LINES[id];
    }
    if (amount >= lines) return ranges;
  }
  return ranges;
}

/** Size of the ranges in reference lines. */
function linesIn(ranges: AyahRange[]): number {
  let lines = 0;
  for (const { start, end } of ranges) {
    for (let id = start; id <= end; id++) lines += REFERENCE_LINES[id];
  }
  return lines;
}

/** New work is named by surah in every print: it does not follow page boundaries. */
function portionTitle(ranges: AyahRange[]): string {
  if (ranges.length === 1) return describeRange(ranges[0]);
  const first = ayahRef(ranges[0].start).surah.en;
  const last = ayahRef(ranges[ranges.length - 1].end).surah.en;
  return `${first} to ${last}`;
}

type Scheduled = PageInfo & {
  /** Calendar days between reviews. */
  interval: number;
  /** The calendar day the page next comes due, '' when it has never been reviewed. */
  dueDay: string;
};

type Schedule = { found: Survey; load: Load; split: Allocation; pages: Scheduled[] };

/** The first active day after the day of `time`, or '' when it is 0. */
function nextActiveDayAfter(settings: PlanSettings, time: number): string {
  if (!time) return '';
  let key = shiftDay(dayKey(time), 1);
  for (let i = 0; i < 7 && settings.days[weekdayOf(key)] === false; i++) key = shiftDay(key, 1);
  return key;
}

/** Survey, split the day, and give every memorized page its interval and due time. */
function scheduleOf(snapshot: Snapshot, settings: PlanSettings, now: number): Schedule {
  const found = survey(snapshot, settings, now);
  const load = loadOf(found);
  const split = allocate(load, settings);
  const pages = found.pages.map((page): Scheduled => {
    const interval = pageInterval(page.tier, split.cycle, page.page);
    const dueDay =
      page.tier === 'recent' ? nextActiveDayAfter(settings, page.reviewedAt) : dueDayOf(page.reviewedAt, interval);
    return { ...page, interval, dueDay };
  });
  return { found, load, split, pages };
}

/** Firm and settled pages rest until they are due; everything else may come early to spread the load. */
function resting(page: Scheduled, now: number): boolean {
  return (page.tier === 'firm' || page.tier === 'settled') && !isDueOn(page.dueDay, now);
}

/** How far through its interval a page is, in calendar days: 1 is due today, above 1 overdue. */
function dueness(page: Scheduled, now: number): number {
  return page.reviewedAt ? calendarDaysBetween(page.reviewedAt, now) / page.interval : Infinity;
}

export type PageOutlook = {
  page: number;
  /** Effective strength now. */
  strength: number;
  tier: ReviewTier;
  /** Calendar days between reviews; 1 for recent pages. */
  intervalDays: number;
  /** The calendar day the page next comes due ('' if never reviewed); due from that day on, whatever the hour. */
  dueDay: string;
  /** The start of `dueDay`, for showing as a date. 0 when never reviewed. */
  dueAt: number;
};

/** Every memorized page with how it is being reviewed and when it comes back, as the plan sees it. */
export function pageOutlook(snapshot: Snapshot, settings: PlanSettings, now: number): PageOutlook[] {
  return scheduleOf(snapshot, settings, now).pages.map((p) => ({
    page: p.page,
    strength: p.strength,
    tier: p.tier,
    intervalDays: p.interval,
    dueDay: p.dueDay,
    dueAt: startOf(p.dueDay),
  }));
}

const NO_KINDS: ReadonlySet<TaskKind> = new Set();
const NO_PAGES: ReadonlySet<number> = new Set();

export function buildPlan(snapshot: Snapshot, settings: PlanSettings, now: number): Task[] {
  return compose(snapshot, settings, now, NO_KINDS, NO_PAGES);
}

/**
 * Builds the tasks for a day. `skip` names kinds that are not built (already
 * done today) and `exclude` the pages that old, recent and rescue must leave
 * out (already recited today). Time is still split from the full load.
 */
function compose(
  snapshot: Snapshot,
  settings: PlanSettings,
  now: number,
  skip: ReadonlySet<TaskKind>,
  exclude: ReadonlySet<number>,
): Task[] {
  if (!isActiveDay(settings, now)) return [];
  const mushaf = mushafFor(settings);
  const { layout } = mushaf;
  const { load, split, pages } = scheduleOf(snapshot, settings, now);
  const tasks: Task[] = [];

  const recent = pages.filter((p) => p.recent && !exclude.has(p.page));
  const old = pages.filter((p) => !p.recent && !exclude.has(p.page));

  // Review first: older material, then the recent block, then anything new.
  const chosen: Scheduled[] = [];
  const queue = old.filter((p) => !resting(p, now));
  // Minutes of review the day has taken; the recent block counts in full.
  let reviewed = load.recentMinutes + (skip.has('old') ? split.oldMinutes : 0);
  if (queue.length > 0 && !skip.has('old')) {
    // Most overdue first, each page measured against its own interval.
    queue.sort((a, b) => dueness(b, now) - dueness(a, now) || a.page - b.page);
    // A backlog of pages already due may take more than the day's usual share,
    // up to the review cap, so a cohort that came due together clears quickly.
    let backlog = 0;
    for (const page of queue) if (isDueOn(page.dueDay, now)) backlog += page.minutes;
    const room = Math.max(0, reviewCap(load, settings) - load.recentMinutes);
    const limit = Math.max(split.oldMinutes, Math.min(backlog, room));
    let minutes = 0;
    for (const page of queue) {
      if (chosen.length > 0 && minutes + page.minutes / 2 > limit) break;
      chosen.push(page);
      minutes += page.minutes;
    }
    reviewed += minutes;
    const numbers = chosen.map((p) => p.page).sort((a, b) => a - b);
    tasks.push({
      id: 'old',
      kind: 'old',
      title: describePages(mushaf, numbers),
      subtitle: `Old review, ${pagesCount(mushaf, numbers)}`,
      ranges: numbers.map(layout.pageRange),
      noor: BASE_NOOR.old,
      minutes,
      done: false,
    });
  }

  if (recent.length > 0 && !skip.has('recent')) {
    const numbers = recent.map((p) => p.page);
    tasks.push({
      id: 'recent',
      kind: 'recent',
      title: describePages(mushaf, numbers),
      subtitle: `Recent review, ${pagesCount(mushaf, numbers)}`,
      ranges: numbers.map(layout.pageRange),
      noor: BASE_NOOR.recent,
      minutes: recent.reduce((sum, p) => sum + p.minutes, 0),
      done: false,
    });
  }

  // New work gets what review left today, so a day with little old review due
  // gives the time to new work rather than losing it.
  const perLine = lineMinutes(settings, load.relearning);
  const lines = Math.min(MAX_NEW_LINES, newMinutesAfter(load, settings, reviewed) / perLine);
  if (lines >= 1 && !skip.has('new')) {
    const portion = nextPortion(snapshot, settings, lines, load.relearning);
    if (portion.length > 0) {
      const size = linesIn(portion);
      tasks.push({
        id: 'new',
        kind: 'new',
        title: portionTitle(portion),
        subtitle: `${load.relearning ? 'Relearn' : 'New'}, ${linesCount(mushaf, portion)}`,
        ranges: portion,
        noor: BASE_NOOR.new,
        minutes: size * perLine,
        done: false,
      });
    }
  }

  const inPlan = new Set(chosen.map((p) => p.page));
  const slipping = old
    .filter((p) => !inPlan.has(p.page) && p.strength < RESCUE_BELOW)
    .sort((a, b) => a.strength - b.strength)[0];
  if (slipping && !skip.has('rescue')) {
    const range = layout.pageRange(slipping.page);
    tasks.push({
      id: 'rescue',
      kind: 'rescue',
      title: mushaf.numbered ? `Rescue page ${slipping.page}` : `Rescue ${pageLabel(mushaf, slipping.page)}`,
      subtitle: `${ayahRef(range.start).surah.en}, slipping`,
      ranges: [range],
      noor: BASE_NOOR.rescue,
      minutes: slipping.minutes,
      done: false,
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
 * recited; a completed kind is not built again; pages already recited today are
 * not asked for again. Everything still pending is rebuilt from the snapshot.
 * With nothing completed this is exactly `buildPlan`.
 */
export function rebuildPlan(snapshot: Snapshot, settings: PlanSettings, now: number, previous: Task[]): Task[] {
  const frozen = previous.filter((task) => task.done);
  if (frozen.length === 0) return buildPlan(snapshot, settings, now);

  // Pages of the current print: after a change of mushaf, any page overlapping what was recited is left out.
  const { pageOfAyah } = layoutFor(settings);
  const exclude = new Set<number>();
  for (const { ranges } of frozen) {
    for (const { start, end } of ranges) {
      for (let page = pageOfAyah(start); page <= pageOfAyah(end); page++) exclude.add(page);
    }
  }
  const pending = compose(snapshot, settings, now, new Set(frozen.map((task) => task.kind)), exclude);
  const all = [...frozen, ...pending];
  return KIND_ORDER.flatMap((kind) => all.filter((task) => task.kind === kind));
}

const WEEK_MS = 7 * DAY_MS;
const MAX_WEEKS = 52 * 60;

/**
 * Walks the plan forward a week at a time, letting review grow as more is
 * memorized, and returns when the goal would be reached. Null means never at
 * this budget. A weak page is assumed repaired by its review; new material
 * stays standard, so only what is already firm or settled costs less.
 */
function projectFinish(found: Survey, settings: PlanSettings, now: number, trace?: number[]): number | null {
  const review = settings.speed.review;
  // Reference pages (by size) in each older tier.
  const held: Record<OldTier, number> = { repair: 0, standard: 0, firm: 0, settled: 0 };
  let recentPages = 0;
  for (const page of found.pages) {
    if (page.tier === 'recent') recentPages += page.size;
    else held[page.tier] += page.size;
  }
  let fresh = found.freshLines;
  let relearn = found.relearnLines;
  // Pages learned in the last two weeks sit in the daily recent block.
  let lastWeek = recentPages / 2;
  let weekBefore = recentPages / 2;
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

    // Weak pages are seen twice a cycle; a review repairs them to standard.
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
  /** New lines on an active day right now, in lines of the reciter's print; 0 when there is no time or nothing left. */
  lines: number;
  /** Lines on a page of the reciter's print, or null when they go by surah and ayah. */
  linesPerPage: number | null;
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

/**
 * Reference lines to lines of this print, across the whole mushaf: a 13-line
 * print spreads the same text over more lines. 1 for the reference itself.
 */
function printLineScale(layout: Layout): number {
  return layout === REFERENCE ? 1 : (layout.lines * layout.totalPages) / (REFERENCE.lines * REFERENCE.totalPages);
}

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
    lines: lines >= 1 ? Math.round(lines * printLineScale(layoutFor(settings))) : 0,
    linesPerPage: mushafFor(settings).numbered ? layoutFor(settings).lines : null,
    relearning: load.relearning,
    maintaining: !load.learning,
    hasReview: found.pages.length > 0,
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

/**
 * Pages memorized week by week under the plan, for the chart shown with it. At
 * most ten years. In pages of the reciter's print, scaled from reference pages
 * by the two prints' page counts (a chart, not a count to the ayah).
 */
export function projectCurve(snapshot: Snapshot, settings: PlanSettings, now: number): { pages: number[]; finishAt: number | null } {
  const trace: number[] = [];
  const finishAt = projectFinish(survey(snapshot, settings, now), settings, now, trace);
  const layout = layoutFor(settings);
  const pages = trace.slice(0, 521);
  const scale = layout.totalPages / REFERENCE.totalPages;
  return { pages: layout === REFERENCE ? pages : pages.map((p) => p * scale), finishAt };
}

const RATING_SHARE: Record<Confidence, number> = { solid: 1, shaky: 0.6, weak: 0.3 };

/** Noor rewards strength, not speed: a shaky or forgotten recitation still earns something. */
export function noorFor(task: Task, rating: Confidence): number {
  return Math.round(task.noor * RATING_SHARE[rating]);
}
