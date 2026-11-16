/**
 * The days ahead, read from the plan engine without changing anything.
 *
 * `forecast` lays out what each of the next few days asks for, assuming every
 * day goes to plan: each pending task is recited and rated one step better
 * than its material holds now (forgotten to shaky, shaky to solid), and the next
 * day is planned from the result exactly as the store would plan it.
 * `weakSpots` and `restingWell` name the material that needs attention and the
 * material that has earned a rest.
 */
import { type Layout, REFERENCE } from '@/data/mushafs';
import { type AyahRange, surahRange, surahs } from '@/data/quran';
import {
  buildPlan,
  isActiveDay,
  layoutFor,
  pageOutlook,
  type PlanSettings,
  type ReviewTier,
  type Task,
} from '@/lib/plan';
import { applyRecitation } from '@/lib/recitation';
import type { Snapshot } from '@/lib/snapshot';
import { AyahState, type Confidence, confidenceOf, dayKey, effectiveStrength, shiftDay } from '@/lib/strength';

export type ForecastDay = {
  /** Local day, YYYY-MM-DD. */
  day: string;
  rest: boolean;
  tasks: Task[];
  /** Planned minutes for the day's tasks, done and pending. */
  minutes: number;
};

/** Local noon on a YYYY-MM-DD day: where each later day is planned from. */
function noonOf(key: string): number {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day, 12).getTime();
}

/** Mean effective strength of the memorized ayahs in the ranges, or null when none are memorized. */
function strengthOf(snapshot: Snapshot, ranges: AyahRange[], now: number): number | null {
  let sum = 0;
  let count = 0;
  for (const { start, end } of ranges) {
    for (let id = start; id <= end; id++) {
      if (snapshot.state[id] !== AyahState.Memorized) continue;
      sum += effectiveStrength(snapshot.strength[id], snapshot.reviewedAt[id], now);
      count++;
    }
  }
  return count ? sum / count : null;
}

/** A day that goes to plan improves things one step. */
const ONE_STEP_UP: Record<Confidence, Confidence> = { weak: 'shaky', shaky: 'solid', solid: 'solid' };

/**
 * How a task is assumed to go: review one step better than its material holds
 * now (forgotten to shaky, shaky to solid, solid stays solid); new work solid.
 */
export function expectedRating(snapshot: Snapshot, task: Task, now: number): Confidence {
  if (task.kind === 'new') return 'solid';
  const strength = strengthOf(snapshot, task.ranges, now);
  return strength === null ? 'solid' : ONE_STEP_UP[confidenceOf(strength)];
}

/** Progress after every pending task in `tasks` is recited at `time`, in plan order. */
export function afterDay(snapshot: Snapshot, settings: PlanSettings, tasks: Task[], time: number): Snapshot {
  let current = snapshot;
  const day = dayKey(time);
  for (const task of tasks) {
    if (task.done) continue;
    const rating = expectedRating(current, task, time);
    current = applyRecitation({ snapshot: current, task, rating, time, startedAt: 0, day, settings, log: [] }).after;
  }
  return current;
}

const minutesOf = (tasks: Task[]) => tasks.reduce((sum, task) => sum + (task.minutes ?? 0), 0);

/**
 * One entry per calendar day from today. Today is `todayPlan` as given; each
 * later day is `buildPlan` at local noon after the day before went to plan.
 */
export function forecast(
  snapshot: Snapshot,
  settings: PlanSettings,
  now: number,
  todayPlan: Task[],
  days = 7,
): ForecastDay[] {
  const today = dayKey(now);
  const out: ForecastDay[] = [
    { day: today, rest: !isActiveDay(settings, now), tasks: todayPlan, minutes: minutesOf(todayPlan) },
  ];
  let current = afterDay(snapshot, settings, todayPlan, now);
  for (let i = 1; i < days; i++) {
    const day = shiftDay(today, i);
    const noon = noonOf(day);
    const rest = !isActiveDay(settings, noon);
    const tasks = rest ? [] : buildPlan(current, settings, noon);
    out.push({ day, rest, tasks, minutes: minutesOf(tasks) });
    if (i + 1 < days) current = afterDay(current, settings, tasks, noon);
  }
  return out;
}

/** A run of pages within one surah. Name it with `stretchLabel` (lib/labels), never by its page numbers directly. */
export type Stretch = {
  surah: number;
  /** English name of the surah. */
  name: string;
  /** First and last page of the run, in the layout it was found with. */
  from: number;
  to: number;
  /** The juz to open for this run: the one its first page is listed under. */
  juz: number;
  /** Mean effective strength of the run's memorized ayahs. */
  strength: number;
  confidence: Confidence;
};

export type WeakSpot = Stretch;
export type RestingStretch = Stretch & { tier: 'firm' | 'settled'; dueDay: string; dueAt: number };

type PageStat = { page: number; sum: number; count: number };

/** For each surah, its pages with the memorized ayahs of that surah on each. */
function surahPages(snapshot: Snapshot, now: number, surah: number, layout: Layout): PageStat[] {
  const { start, end } = surahRange(surah);
  const out: PageStat[] = [];
  let stat: PageStat | null = null;
  for (let id = start; id <= end; id++) {
    const page = layout.pageOfAyah(id);
    if (!stat || stat.page !== page) {
      stat = { page, sum: 0, count: 0 };
      out.push(stat);
    }
    if (snapshot.state[id] !== AyahState.Memorized) continue;
    stat.sum += effectiveStrength(snapshot.strength[id], snapshot.reviewedAt[id], now);
    stat.count++;
  }
  return out;
}

/**
 * Contiguous runs of pages within each surah whose page `key` is equal and not
 * null. A page with nothing memorized of that surah breaks the run.
 */
function runs<K>(snapshot: Snapshot, now: number, layout: Layout, keyOf: (page: number, strength: number) => K | null) {
  const found: { surah: number; from: number; to: number; sum: number; count: number; key: K }[] = [];
  for (const { n } of surahs) {
    let run: (typeof found)[number] | null = null;
    for (const stat of surahPages(snapshot, now, n, layout)) {
      const key = stat.count ? keyOf(stat.page, stat.sum / stat.count) : null;
      if (key === null) {
        run = null;
        continue;
      }
      if (run && run.key === key && run.to === stat.page - 1) {
        run.to = stat.page;
        run.sum += stat.sum;
        run.count += stat.count;
      } else {
        run = { surah: n, from: stat.page, to: stat.page, sum: stat.sum, count: stat.count, key };
        found.push(run);
      }
    }
  }
  return found.map((run) => {
    const strength = run.sum / run.count;
    return {
      surah: run.surah,
      name: surahs[run.surah - 1].en,
      from: run.from,
      to: run.to,
      juz: layout.juzOfPage(run.from),
      strength,
      confidence: confidenceOf(strength),
      key: run.key,
    };
  });
}

/**
 * Memorized material that is no longer solid, in page runs within a surah,
 * weakest first. Pass the reciter's layout (`layoutFor(settings)`); the
 * reference default is for callers with no settings to hand.
 */
export function weakSpots(snapshot: Snapshot, now: number, limit: number, layout: Layout = REFERENCE): WeakSpot[] {
  return runs(snapshot, now, layout, (_page, strength) => {
    const confidence = confidenceOf(strength);
    return confidence === 'solid' ? null : confidence;
  })
    // Rounded so float noise in a mean does not reorder runs that are equally weak.
    .sort((a, b) => Math.round(a.strength * 1000) - Math.round(b.strength * 1000) || a.from - b.from)
    .slice(0, limit)
    .map(({ key: _key, ...spot }) => spot);
}

/** Firm and settled material, in page runs within a surah, with when it next comes back, soonest first. */
export function restingWell(snapshot: Snapshot, settings: PlanSettings, now: number, limit: number): RestingStretch[] {
  const byPage = new Map<number, { tier: ReviewTier; dueDay: string; dueAt: number }>();
  for (const page of pageOutlook(snapshot, settings, now)) byPage.set(page.page, page);
  const tierOf = (page: number) => {
    const tier = byPage.get(page)?.tier;
    return tier === 'firm' || tier === 'settled' ? tier : null;
  };
  return runs(snapshot, now, layoutFor(settings), tierOf)
    .map(({ key, ...run }) => {
      // The run is back on the day its first page is.
      let first = byPage.get(run.from)!;
      for (let page = run.from + 1; page <= run.to; page++) {
        const next = byPage.get(page)!;
        if (next.dueDay < first.dueDay) first = next;
      }
      return { ...run, tier: key, dueDay: first.dueDay, dueAt: first.dueAt };
    })
    .sort((a, b) => (a.dueDay < b.dueDay ? -1 : a.dueDay > b.dueDay ? 1 : a.from - b.from))
    .slice(0, limit);
}
