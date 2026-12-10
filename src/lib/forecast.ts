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
import { type AyahRange, juzOfAyah, passageOfAyah, passageRange, surahRange, surahs, TOTAL_JUZ } from '@/data/quran';
import { settleAgenda } from '@/lib/agenda';
import {
  type Agenda,
  buildPlan,
  isActiveDay,
  NO_AGENDA,
  passageOutlook,
  type PlanSettings,
  type Returned,
  type Task,
} from '@/lib/plan';
import { applyRecitation } from '@/lib/recitation';
import { settleGoals } from '@/lib/goals';
import { attentionOf, standingsOf, weakestHold } from '@/lib/health';
import { heartMask, heartRated, settleHeart } from '@/lib/heart';
import { pausedOn } from '@/lib/pause';
import { type Snapshot, strengthNow, withHeart } from '@/lib/snapshot';
import { AyahState, type Confidence, confidenceOf, dayKey, shiftDay } from '@/lib/strength';

export type ForecastDay = {
  /** Local day, YYYY-MM-DD. */
  day: string;
  rest: boolean;
  tasks: Task[];
  /** Planned minutes for the day's tasks, done and pending. */
  minutes: number;
  /** A lighter day (lib/pause): a third of the minutes, review only. */
  lighter?: boolean;
  /** Tasks skipped that day (today only: later days assume nothing is skipped). */
  skipped: Task[];
  /** Set-aside material that comes back that day, with why. */
  returning: Returned[];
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
      sum += strengthNow(snapshot, id, now);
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
  return afterDayWith(snapshot, settings, tasks, time, NO_AGENDA).snapshot;
}

/**
 * The agenda after a recitation: the walk moved on, a long ayah's parts counted,
 * and anything by heart that the recitation rated below solid back in ordinary
 * review (lib/heart). By heart ends on the rating itself (`belowSolid`), since a
 * Shaky on firm material leaves it at 0.9 (lib/strength `strengthAfter`), and
 * on what no longer holds (`settleHeart`). Unchanged when none applies.
 */
export function withRecitation(
  agenda: Agenda,
  done: { walk: number | null; longAyah: Agenda['longAyah'] | undefined; after?: Snapshot; time?: number; belowSolid?: AyahRange[] },
): Agenda {
  const heart = agenda.byHeart?.items.length && done.after ? settleHeart(agenda.byHeart, done.after, done.time ?? 0) : null;
  const rated = done.belowSolid?.length ? agenda.byHeart?.items.filter((i) => heartRated(i, done.belowSolid!)) : undefined;
  const left = new Set([...(heart?.left ?? []), ...(rated ?? [])]);
  const dropped = left.size ? { ...agenda.byHeart!, items: agenda.byHeart!.items.filter((i) => !left.has(i)) } : null;
  // A dated goal this recitation completed is met, on the day it was recited (lib/goals).
  const goals = agenda.goals?.length && done.after && done.time ? settleGoals(agenda.goals, done.after, dayKey(done.time)) : null;
  const met = goals && goals.met.length ? goals.goals : null;
  if (done.walk === null && done.longAyah === undefined && !dropped && !met) return agenda;
  return {
    ...agenda,
    ...(met ? { goals: met } : {}),
    ...(done.walk !== null ? { walk: done.walk } : {}),
    ...(done.longAyah !== undefined ? { longAyah: done.longAyah } : {}),
    ...(dropped ? { byHeart: dropped } : {}),
  };
}

/** As `afterDay`, also moving the review walk on (and a long ayah's parts) as reciting would. */
export function afterDayWith(
  snapshot: Snapshot,
  settings: PlanSettings,
  tasks: Task[],
  time: number,
  agenda: Agenda,
): { snapshot: Snapshot; agenda: Agenda } {
  let current = snapshot;
  let next = agenda;
  const day = dayKey(time);
  for (const task of tasks) {
    if (task.done) continue;
    // By heart is held as known, not decayed, in judging how a check will go.
    const rating = expectedRating(withHeart(current, heartMask(next.byHeart)), task, time);
    const done = applyRecitation({ snapshot: current, task, rating, time, startedAt: 0, day, settings, log: [] });
    current = done.after;
    next = withRecitation(next, { ...done, time });
  }
  return { snapshot: current, agenda: next };
}

const minutesOf = (tasks: Task[]) => tasks.reduce((sum, task) => sum + (task.minutes ?? 0), 0);

/**
 * One entry per calendar day from today. Today is `todayPlan` as given (with
 * today's skips); each later day is planned at local noon exactly as the store
 * plans it, after the day before went to plan: the agenda is settled for that
 * day (asides coming back), then `buildPlan` with it, and the walk moves on.
 */
export function forecast(
  snapshot: Snapshot,
  settings: PlanSettings,
  now: number,
  todayPlan: Task[],
  days = 7,
  agenda: Agenda = NO_AGENDA,
): ForecastDay[] {
  // Each day depends only on the days before it, so a shorter forecast is the start of a longer one:
  // Today (2 days, 8 on an empty day), its week bars and the Week screen (7) share one, worked out once per store change.
  // The inputs are immutable (see plan.ts `remembered`) and the days are only read.
  const want = days > 1 ? Math.ceil(days) : 1;
  const known = forecastMemo.get(snapshot);
  if (known && known.settings === settings && known.now === now && known.todayPlan === todayPlan && known.agenda === agenda && known.out.length >= want) {
    return known.out.slice(0, want);
  }
  const out = forecastDays(snapshot, settings, now, todayPlan, days, agenda);
  if (!known || known.settings !== settings || known.now !== now || known.todayPlan !== todayPlan || known.agenda !== agenda || out.length > known.out.length) {
    forecastMemo.set(snapshot, { settings, now, todayPlan, agenda, out });
  }
  return out.slice();
}

const forecastMemo = new WeakMap<Snapshot, { settings: PlanSettings; now: number; todayPlan: Task[]; agenda: Agenda; out: ForecastDay[] }>();

function forecastDays(snapshot: Snapshot, settings: PlanSettings, now: number, todayPlan: Task[], days: number, agenda: Agenda): ForecastDay[] {
  const today = dayKey(now);
  const out: ForecastDay[] = [
    {
      day: today,
      rest: !isActiveDay(settings, now),
      ...(pausedOn(agenda.pause, today) ? { lighter: true } : {}),
      tasks: todayPlan,
      minutes: minutesOf(todayPlan),
      skipped: agenda.skipped.day === today ? agenda.skipped.tasks : [],
      returning: agenda.returned.filter((r) => r.day === today),
    },
  ];
  let state = afterDayWith(snapshot, settings, todayPlan, now, agenda);
  for (let i = 1; i < days; i++) {
    const day = shiftDay(today, i);
    const noon = noonOf(day);
    const settled = settleAgenda(state.agenda, state.snapshot, settings, noon);
    const rest = !isActiveDay(settings, noon);
    // A reading-only reciter (`settings.hifz === false`) has no hifz work on any day (PLAN X2, E24), as the store's
    // `planNow` keeps none for today: day 0 is the store's own plan, the days after are never built.
    const tasks = rest || settings.hifz === false ? [] : buildPlan(state.snapshot, settings, noon, settled.agenda);
    out.push({ day, rest, ...(pausedOn(settled.agenda.pause, day) ? { lighter: true } : {}), tasks, minutes: minutesOf(tasks), skipped: [], returning: settled.returned });
    if (i + 1 < days) state = afterDayWith(state.snapshot, settings, tasks, noon, settled.agenda);
  }
  return out;
}

/** A run of pages within one surah. Name it with `stretchLabel` (lib/labels), never by its page numbers directly. */
/** A run of consecutive passages within one surah. Name it with `labelOf(stretch.range, mushaf)` (lib/labels). */
export type Stretch = {
  surah: number;
  /** English name of the surah. */
  name: string;
  /** First and last passage (ruku') of the run. */
  first: number;
  last: number;
  /** The ayahs the run covers: from its first passage's start to its last passage's end. */
  range: AyahRange;
  /** The juz the run begins in. */
  juz: number;
  /** Mean effective strength of the run's memorized ayahs. */
  strength: number;
  confidence: Confidence;
};

/** How a weak spot needs attention: slipping ('weak' or 'shaky', as the run holds now) or past its deadline ('late'). */
export type WeakNeed = 'weak' | 'shaky' | 'late';
export type WeakSpot = Stretch & { need: WeakNeed };
export type RestingStretch = Stretch & { tier: 'firm' | 'settled'; dueDay: string; dueAt: number };

type PassageStat = { passage: number; sum: number; count: number };

/** A surah's passages, with the strength of the memorized ayahs in each (none counted in a passage not `wanted`). */
function surahPassages(snapshot: Snapshot, now: number, surah: number, wanted?: (passage: number) => boolean): PassageStat[] {
  const { start, end } = surahRange(surah);
  const out: PassageStat[] = [];
  for (let passage = passageOfAyah(start); passage <= passageOfAyah(end); passage++) {
    const range = passageRange(passage);
    const stat: PassageStat = { passage, sum: 0, count: 0 };
    if (wanted && !wanted(passage)) {
      out.push(stat);
      continue;
    }
    for (let id = range.start; id <= range.end; id++) {
      if (snapshot.state[id] !== AyahState.Memorized) continue;
      stat.sum += strengthNow(snapshot, id, now);
      stat.count++;
    }
    out.push(stat);
  }
  return out;
}

/**
 * Runs of consecutive passages within each surah whose `key` is equal and not
 * null. A passage with nothing memorized breaks the run, as does one not `wanted` (never keyed, so not measured).
 */
function runs<K>(snapshot: Snapshot, now: number, keyOf: (passage: number, strength: number) => K | null, wanted?: (passage: number) => boolean) {
  const found: { surah: number; first: number; last: number; sum: number; count: number; key: K }[] = [];
  for (const { n } of surahs) {
    let run: (typeof found)[number] | null = null;
    for (const stat of surahPassages(snapshot, now, n, wanted)) {
      const key = stat.count ? keyOf(stat.passage, stat.sum / stat.count) : null;
      if (key === null) {
        run = null;
        continue;
      }
      if (run && run.key === key && run.last === stat.passage - 1) {
        run.last = stat.passage;
        run.sum += stat.sum;
        run.count += stat.count;
      } else {
        run = { surah: n, first: stat.passage, last: stat.passage, sum: stat.sum, count: stat.count, key };
        found.push(run);
      }
    }
  }
  return found.map((run) => {
    const strength = run.sum / run.count;
    const range = { start: passageRange(run.first).start, end: passageRange(run.last).end };
    return {
      surah: run.surah,
      name: surahs[run.surah - 1].en,
      first: run.first,
      last: run.last,
      range,
      juz: juzOfAyah(range.start),
      strength,
      confidence: confidenceOf(strength),
      key: run.key,
    };
  });
}

/**
 * Memorized material that needs attention, in runs of passages within a surah, weakest first. Which sections is
 * lib/health `attentionOf`, the one rule (D-F, E25): the plan's repair tier (`need` 'weak' or 'shaky', by how the
 * passage holds now at its weakest, lib/health `weakestHold`: of a passage surveyed by stretches, plan E8, its weakest
 * stretch, never a mean that holds it up) or past its deadline (`need` 'late'). Held but not yet proven is
 * Developing, never a weak spot.
 */
export function weakSpots(snapshot: Snapshot, settings: PlanSettings, now: number, limit: number, agenda: Agenda = NO_AGENDA): WeakSpot[] {
  const attention = attentionOf(snapshot, settings, now, agenda);
  let standings: ReturnType<typeof standingsOf> | null = null;
  return runs(snapshot, now, (passage, strength): WeakNeed | null => {
    const why = attention.get(passage);
    if (!why) return null;
    if (why === 'late') return 'late';
    standings ??= standingsOf(passageOutlook(snapshot, settings, now, agenda), now);
    const confidence = confidenceOf(weakestHold(snapshot, standings.get(passage), strength, now));
    return confidence === 'solid' ? 'shaky' : confidence;
  }, (passage) => attention.has(passage))
    // Rounded so float noise in a mean does not reorder runs that are equally weak.
    .sort((a, b) => Math.round(a.strength * 1000) - Math.round(b.strength * 1000) || a.first - b.first)
    .slice(0, limit)
    .map(({ key, ...spot }) => ({ ...spot, need: key }));
}

/**
 * How many memorized sections need attention (lib/health `attentionOf`: what `weakSpots` finds, without its limit),
 * in each juz; index 0 is Juz 1. A section counts in the juz it begins in, as lib/outline `juzCounts` counts it. The
 * Quran tab's juz rows and You's Needs attention row read it (Q-057), so no screen counts weak material again.
 */
export function weakSectionsByJuz(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda = NO_AGENDA): number[] {
  const out = new Array<number>(TOTAL_JUZ).fill(0);
  for (const passage of attentionOf(snapshot, settings, now, agenda).keys()) out[juzOfAyah(passageRange(passage).start) - 1]++;
  return out;
}

/**
 * Firm and settled material (not what is by heart), in runs of passages within a surah, with when it next comes back,
 * soonest first. A passage rests only when every row of it is firm or settled (lib/health `standingsOf`: of a passage
 * surveyed by stretches, plan E8, as Weekly insights counts it), and comes back on its row due first's day.
 */
export function restingWell(snapshot: Snapshot, settings: PlanSettings, now: number, limit: number, agenda: Agenda = NO_AGENDA): RestingStretch[] {
  const standings = standingsOf(passageOutlook(snapshot, settings, now, agenda), now);
  // Known by heart is not resting between reviews: it has none (see lib/heart). Nor is a section that needs attention
  // (lib/health `attentionIn`, the one rule, D-F: a firm one past its deadline, or one with a stretch that is, plan E8):
  // it is under Needs attention, never under Resting well too. Nor is one with a stretch still Developing.
  return runs(snapshot, now, (passage) => standings.get(passage)?.resting ?? null)
    .map(({ key, ...run }) => {
      // The run is back on the day its soonest passage is.
      let first = standings.get(run.first)!.due;
      for (let passage = run.first + 1; passage <= run.last; passage++) {
        const next = standings.get(passage)!.due;
        if (next.dueDay < first.dueDay) first = next;
      }
      return { ...run, tier: key, dueDay: first.dueDay, dueAt: first.dueAt };
    })
    .sort((a, b) => (a.dueDay < b.dueDay ? -1 : a.dueDay > b.dueDay ? 1 : a.first - b.first))
    .slice(0, limit);
}
