/**
 * Builds the day's plan from what the reciter knows and the time they have.
 *
 * Everything is costed in minutes. Review is paid for first: the recent block
 * every day, plus a slice of older material sized so that all of it comes
 * round within a cycle of 7 to 30 days. Whatever time is left goes to new
 * memorization, measured in lines (15 to a mushaf page). New work slows or
 * pauses while too much of what is already memorized needs repair.
 *
 * The speeds and thresholds here are starting assumptions. They should be
 * reviewed by a hifz teacher, and the speeds adjust to the reciter's own pace.
 */
import {
  type AyahRange,
  ayahRef,
  juzOfAyah,
  pageRange,
  surahRange,
  surahs,
  TOTAL_PAGES,
} from '@/data/quran';
import type { LogRow } from '@/lib/db';
import type { Snapshot } from '@/lib/snapshot';
import { AyahState, type Confidence, DAY_MS, effectiveStrength } from '@/lib/strength';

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
};

export const LINES_PER_PAGE = 15;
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
const BASE_NOOR: Record<TaskKind, number> = { new: 60, recent: 40, old: 80, rescue: 60 };

export function activeDays(settings: PlanSettings): number {
  return Math.max(1, settings.days.filter(Boolean).length);
}

export function isActiveDay(settings: PlanSettings, time: number): boolean {
  return settings.days[new Date(time).getDay()] !== false;
}

/** "Al-Mulk 1–5", or "An-Nas to Al-Falaq" when a range crosses surahs. */
export function describeRange(range: AyahRange): string {
  const a = ayahRef(range.start);
  const b = ayahRef(range.end);
  if (a.surah.n !== b.surah.n) return `${a.surah.en} ${a.ayah} to ${b.surah.en} ${b.ayah}`;
  if (a.ayah === 1 && b.ayah === a.surah.ayahs) return a.surah.en;
  return `${a.surah.en} ${a.ayah}–${b.ayah}`;
}

function describePages(pages: number[]): string {
  if (pages.length === 1) return `Page ${pages[0]}`;
  const contiguous = pages[pages.length - 1] - pages[0] === pages.length - 1;
  return contiguous
    ? `Pages ${pages[0]}–${pages[pages.length - 1]}`
    : `${pages.length} pages from ${pages[0]}`;
}

function pagesLabel(count: number): string {
  return count === 1 ? '1 page' : `${count} pages`;
}

function linesLabel(lines: number): string {
  const rounded = Math.max(1, Math.round(lines));
  return rounded === 1 ? '1 line' : `${rounded} lines`;
}

type PageInfo = {
  page: number;
  strength: number;
  reviewedAt: number;
  recent: boolean;
  /** Minutes to recite the memorized part of this page. */
  minutes: number;
  /** How much of the page is memorized, 0 to 1. */
  share: number;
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
  let freshLines = 0;
  let relearnLines = 0;
  for (let page = 1; page <= TOTAL_PAGES; page++) {
    const { start, end } = pageRange(page);
    const lineShare = LINES_PER_PAGE / (end - start + 1);
    let memorized = 0;
    let strengthSum = 0;
    let oldest = 0;
    let newest = 0;
    for (let id = start; id <= end; id++) {
      const state = snapshot.state[id];
      if (state === AyahState.Memorized) {
        memorized++;
        const reviewed = snapshot.reviewedAt[id];
        strengthSum += effectiveStrength(snapshot.strength[id], reviewed, now);
        if (reviewed && (!oldest || reviewed < oldest)) oldest = reviewed;
        if (snapshot.memorizedAt[id] > newest) newest = snapshot.memorizedAt[id];
      } else if (state === AyahState.Memorizing) {
        relearnLines += lineShare;
      } else if (inGoal(settings, goalJuz, id)) {
        freshLines += lineShare;
      }
    }
    if (memorized === 0) continue;
    const strength = strengthSum / memorized;
    const share = memorized / (end - start + 1);
    pages.push({
      page,
      strength,
      reviewedAt: oldest,
      recent: now - newest < RECENT_DAYS * DAY_MS,
      share,
      minutes: (strength >= 0.75 ? STRONG_PAGE_MINUTES : SHAKY_PAGE_MINUTES) * share * settings.speed.review,
    });
  }
  return { pages, freshLines, relearnLines };
}

type Load = {
  /** Minutes to recite the whole recent block, which is done every day. */
  recentMinutes: number;
  /** Minutes to recite all the older material once. */
  oldMinutes: number;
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

/** Splits the day's minutes: review first, then whatever is left for new work. */
function allocate(load: Load, settings: PlanSettings): Allocation {
  const days = activeDays(settings);
  const budget = settings.minutes;
  const cap = load.learning ? budget * REVIEW_SHARE : budget;
  const perDay = (cycle: number) => load.oldMinutes / Math.max(1, Math.round((cycle * days) / 7));
  let cycle = CYCLE_MIN;
  while (cycle < CYCLE_MAX && load.recentMinutes + perDay(cycle) > cap) cycle++;
  const oldMinutes = perDay(cycle);
  const reviewMinutes = load.recentMinutes + oldMinutes;
  const left = Math.max(0, budget - reviewMinutes);
  // Relearning forgotten material is itself repair, so it is never held back.
  const slowed: Slowed = load.relearning
    ? 'none'
    : load.weakShare > PAUSE_NEW_ABOVE
      ? 'paused'
      : load.weakShare > HALVE_NEW_ABOVE
        ? 'halved'
        : 'none';
  const newMinutes = !load.learning ? 0 : slowed === 'paused' ? 0 : slowed === 'halved' ? left / 2 : left;
  return { cycle, oldMinutes, reviewMinutes, newMinutes, slowed, overloaded: reviewMinutes > budget + 0.5 };
}

function loadOf(found: Survey): Load {
  let recentMinutes = 0;
  let oldMinutes = 0;
  let total = 0;
  let weak = 0;
  for (const page of found.pages) {
    if (page.recent) recentMinutes += page.minutes;
    else oldMinutes += page.minutes;
    total += page.share;
    if (page.strength < REPAIR_BELOW) weak += page.share;
  }
  return {
    recentMinutes,
    oldMinutes,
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
      const page = pageRange(pageOfAyahCached(id));
      amount += LINES_PER_PAGE / (page.end - page.start + 1);
    }
    if (amount >= lines) return ranges;
  }
  return ranges;
}

// Page lookup by ayah, built once: the portion picker asks for it thousands of times.
let pageByAyah: Uint16Array | null = null;
function pageOfAyahCached(id: number): number {
  if (!pageByAyah) {
    const last = pageRange(TOTAL_PAGES).end;
    pageByAyah = new Uint16Array(last + 1);
    for (let page = 1; page <= TOTAL_PAGES; page++) {
      const { start, end } = pageRange(page);
      pageByAyah.fill(page, start, end + 1);
    }
  }
  return pageByAyah[id];
}

function linesIn(ranges: AyahRange[]): number {
  let lines = 0;
  for (const { start, end } of ranges) {
    for (let id = start; id <= end; id++) {
      const page = pageRange(pageOfAyahCached(id));
      lines += LINES_PER_PAGE / (page.end - page.start + 1);
    }
  }
  return lines;
}

function portionTitle(ranges: AyahRange[]): string {
  if (ranges.length === 1) return describeRange(ranges[0]);
  const first = ayahRef(ranges[0].start).surah.en;
  const last = ayahRef(ranges[ranges.length - 1].end).surah.en;
  return `${first} to ${last}`;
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
  const found = survey(snapshot, settings, now);
  const load = loadOf(found);
  const split = allocate(load, settings);
  const tasks: Task[] = [];

  const recent = found.pages.filter((p) => p.recent && !exclude.has(p.page));
  const old = found.pages.filter((p) => !p.recent && !exclude.has(p.page));

  // Review first: older material, then the recent block, then anything new.
  let chosen: PageInfo[] = [];
  if (old.length > 0 && !skip.has('old')) {
    // Pages needing repair come round twice as often as strong ones.
    const due = (p: PageInfo) =>
      (now - p.reviewedAt) / DAY_MS / (p.strength < REPAIR_BELOW ? split.cycle / 2 : split.cycle);
    const queue = [...old].sort((a, b) => due(b) - due(a) || a.page - b.page);
    let minutes = 0;
    for (const page of queue) {
      if (chosen.length > 0 && minutes + page.minutes / 2 > split.oldMinutes) break;
      chosen.push(page);
      minutes += page.minutes;
    }
    const numbers = chosen.map((p) => p.page).sort((a, b) => a - b);
    tasks.push({
      id: 'old',
      kind: 'old',
      title: describePages(numbers),
      subtitle: `Old review, ${pagesLabel(numbers.length)}`,
      ranges: numbers.map(pageRange),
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
      title: describePages(numbers),
      subtitle: `Recent review, ${pagesLabel(numbers.length)}`,
      ranges: numbers.map(pageRange),
      noor: BASE_NOOR.recent,
      minutes: recent.reduce((sum, p) => sum + p.minutes, 0),
      done: false,
    });
  }

  const perLine = lineMinutes(settings, load.relearning);
  const lines = Math.min(MAX_NEW_LINES, split.newMinutes / perLine);
  if (lines >= 1 && !skip.has('new')) {
    const portion = nextPortion(snapshot, settings, lines, load.relearning);
    if (portion.length > 0) {
      const size = linesIn(portion);
      tasks.push({
        id: 'new',
        kind: 'new',
        title: portionTitle(portion),
        subtitle: `${load.relearning ? 'Relearn' : 'New'}, ${linesLabel(size)}`,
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
    const range = pageRange(slipping.page);
    tasks.push({
      id: 'rescue',
      kind: 'rescue',
      title: `Rescue page ${slipping.page}`,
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

  const exclude = new Set<number>();
  for (const { ranges } of frozen) {
    for (const { start, end } of ranges) {
      for (let page = pageOfAyahCached(start); page <= pageOfAyahCached(end); page++) exclude.add(page);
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
 * this budget.
 */
function projectFinish(found: Survey, settings: PlanSettings, now: number, trace?: number[]): number | null {
  const review = settings.speed.review;
  let strong = 0;
  let weak = 0;
  let recentPages = 0;
  for (const page of found.pages) {
    if (page.recent) recentPages += page.share;
    else if (page.strength < REPAIR_BELOW) weak += page.share;
    else strong += page.share;
  }
  let fresh = found.freshLines;
  let relearn = found.relearnLines;
  // Pages learned in the last two weeks sit in the daily recent block.
  let lastWeek = recentPages / 2;
  let weekBefore = recentPages / 2;
  const days = activeDays(settings);

  for (let week = 0; week < MAX_WEEKS; week++) {
    trace?.push(strong + weak + lastWeek + weekBefore);
    if (fresh + relearn <= 0.01) return now + week * WEEK_MS;
    const total = strong + weak + lastWeek + weekBefore;
    const split = allocate(
      {
        recentMinutes: (lastWeek + weekBefore) * STRONG_PAGE_MINUTES * review,
        oldMinutes: (strong * STRONG_PAGE_MINUTES + weak * SHAKY_PAGE_MINUTES) * review,
        weakShare: total ? weak / total : 0,
        learning: true,
        relearning: relearn > 0.01,
      },
      settings,
    );
    if (split.newMinutes <= 0 && weak < 0.5) return null;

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

    // Weak pages are seen twice a cycle; a review repairs them.
    const repaired = weak * Math.min(1, 14 / split.cycle);
    weak -= repaired;
    strong += repaired + weekBefore;
    weekBefore = lastWeek;
    lastWeek = learned / LINES_PER_PAGE;
  }
  return null;
}

export type PlanSummary = {
  days: number;
  minutes: number;
  /** New lines on an active day right now; 0 when there is no time or nothing left. */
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

/** Pages memorized week by week under the plan, for the chart shown with it. At most ten years. */
export function projectCurve(snapshot: Snapshot, settings: PlanSettings, now: number): { pages: number[]; finishAt: number | null } {
  const trace: number[] = [];
  const finishAt = projectFinish(survey(snapshot, settings, now), settings, now, trace);
  return { pages: trace.slice(0, 521), finishAt };
}

const RATING_SHARE: Record<Confidence, number> = { solid: 1, shaky: 0.6, weak: 0.3 };

/** Noor rewards strength, not speed: a shaky or forgotten recitation still earns something. */
export function noorFor(task: Task, rating: Confidence): number {
  return Math.round(task.noor * RATING_SHARE[rating]);
}
