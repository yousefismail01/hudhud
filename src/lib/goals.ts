/**
 * Dated goals: personal milestones inside the overall plan ("Juz 30 by 1 March",
 * "Al-Baqarah by June", "5 more juz this year").
 *
 * THE DESIGN
 *
 * What a goal is. Material to have **memorized** by a calendar day: a surah, a
 * juz or a hizb, or an amount more than when it was set ("3 more juz", "20 more
 * sections": whatever the plan learns next). Named by lib/labels ("Juz 30",
 * "Al-Baqarah") or as its count ("3 more juz"); never free text. At most
 * MAX_GOALS (10, the owner's number) open at once; met goals do not count toward it.
 * Ten costs the engine nothing more than one: the order is one list of stretches,
 * the needs one pass over the ayahs, and all ten ride the plan's single projection. It is met when every ayah of its material is
 * memorized (an amount: when that many more juz are complete, or sections kept),
 * by a recitation, an edit or setup alike; material already memorized is met at once.
 *
 * What is left out, and why. A *review* goal ("Juz 30 solid by…") is not offered:
 * "met" could be defined (every passage at standard strength or better) but
 * "on track" could not be said honestly, since it depends on ratings the reciter
 * has not given yet, and the engine never promises strength on their behalf
 * (the projection assumes nothing becomes firm). The review guarantees already
 * do what such a goal would ask. A *reading* goal stays with the khatm
 * (lib/khatm), which has its own finish day and pace. Readers who do no hifz
 * have no goals of this kind.
 *
 * Storage. One `settings` key, `goals` (JSON, read tolerantly by `readGoals`:
 * a bad entry is dropped, never the app), no schema change; carried to the
 * engine on the agenda (`agenda.goals`, as by heart is), so every `buildPlan`,
 * forecast and projection sees it. It travels in the backup as every setting
 * does and is not in the social summary.
 *
 * What the engine does with it (lib/plan).
 * 1. Order. New work learns goal material first, the nearest day first, then
 *    goes back to the reciter's usual order; inside a goal, the usual direction
 *    (`learningOrder`, the one sequence `nextPortion` and the pace figures both
 *    walk). An amount goal names no material, so it moves nothing. Relearning
 *    still comes before any new line, in mushaf order, goal or not; set-aside
 *    and by-heart rules are untouched (set-aside goal material is stepped over,
 *    and the goal says "Set aside"). Goal material outside the overall goal
 *    (another juz while the goal is "certain juz", anything while it is "keep")
 *    is learned as if it were in it.
 * 2. Pace. Each goal needs so many lines of new work before it is met, counted
 *    along that same sequence (`goalNeeds`); the plan's one projection
 *    (`projectFinish`) says when that many are learned at today's minutes, focus
 *    and review load. Lands by its day, or within the grace after it (lib/plan
 *    `GOAL_GRACE_DAYS`: the projection is an estimate good to days, and held to
 *    the day it called a goal behind for weeks that was then met on time): on
 *    track. After: behind ("Needs more time"), with the day it would land. Past
 *    its day unmet: late ("Past its date"); it stays, first in line, until met,
 *    moved or removed. Never deleted silently.
 *    A goal behind only because a goal ahead of it in the order cannot be met by
 *    any minutes (or is past its day) is `blockedBy` that goal: it asks for no
 *    minutes, and its fix is the goal ahead moved or removed.
 * 3. Minutes. The one "minutes a day needed" figure (`minutesNeeded`) is the
 *    fewest minutes that meet every demand more minutes can meet: the overall
 *    finish date, each goal behind, reaching the end; and never below what keeps
 *    what is memorized. A goal no budget up to the search's limit can meet is
 *    left out of the figure (`canMeet` false: "Move the date" is its only offer),
 *    so adopting the figure clears every demand it speaks for and asks no more.
 * A goal never thins review: it changes the order of new work and what is
 * asked of the reciter, nothing in the budget, the deadlines, catch-up or the floor.
 *
 * One source for what the screens say. How a goal stands (count, status, landing,
 * whether minutes meet it, what it waits behind) is `planStatus().goals` and
 * nothing else. Which goal a task advances is `goalsServed` (Today's card, Why);
 * what a recitation moved is `goalSteps`, read from the two snapshots (the result
 * after reciting). Only memorizing moves a goal: a review moves none, and
 * material in two goals moves both without anything being counted twice, since
 * every count is read from the snapshot. The words are lib/goal-words.
 *
 * Not offered: pausing a goal. Lighter days ease the plan, set aside holds the
 * material (the goal then asks for nothing), and Move the date lifts the
 * deadline; a fourth state would be one more thing to tell apart, and an older
 * app reading a newer backup would drop the field and resume the goal.
 */
import { type AyahRange, AYAH_LINES, hizbRange, juzOfAyah, juzRange, passageOfAyah, passageRange, surahRange, TOTAL_AYAHS, TOTAL_JUZ, TOTAL_PASSAGES } from '@/data/quran';
import { parseJson } from '@/lib/json';
import { titleOf } from '@/lib/labels';
import { type OrderKey, readDirection, steeredSurahs, surahOrder } from '@/lib/order';
import { type Count, juzCounts } from '@/lib/outline';
import type { Snapshot } from '@/lib/snapshot';
import { AyahState } from '@/lib/strength';

export const GOALS_KEY = 'goals';
/** Open (unmet) goals at once: the owner's decision. Met goals do not count toward it. */
export const MAX_GOALS = 10;
/** What is said when an eleventh is asked for, and beside the add control at the cap. */
export const GOALS_FULL = `You have ${MAX_GOALS} goals. Remove one first.`;
/** Met goals kept for the list, newest first. */
export const MET_KEPT = 12;
/** A goal within this many days of its day is said on Today even when on track. */
export const GOAL_SOON_DAYS = 7;

export type GoalUnit = 'surah' | 'juz' | 'hizb';
export type AmountUnit = 'juz' | 'sections';
export type GoalTarget =
  | { unit: GoalUnit; n: number }
  /** `count` more than `base`, the number complete when the goal was set. */
  | { unit: 'amount'; of: AmountUnit; count: number; base: number }
  /**
   * A plain stretch of ayahs: a class's assigned memorization in the order of new
   * work (lib/assigned). Never a saved goal: `readTarget` refuses it and `addGoal` cannot make one.
   */
  | { unit: 'range'; start: number; end: number };

export type DatedGoal = {
  id: string;
  target: GoalTarget;
  /** The day it is to be memorized by (YYYY-MM-DD), that day included. */
  by: string;
  /** The day it was set. */
  from: string;
  /** The day it was met; absent while unmet. Once met it stays met. */
  met?: string;
};

export type GoalStatus = 'met' | 'on-track' | 'behind' | 'late' | 'aside';

/** A goal as the plan sees it today (built by `planStatus`). */
export type GoalOutlook = {
  goal: DatedGoal;
  title: string;
  status: GoalStatus;
  /** The day new work reaches it at today's pace; null when met, set aside, or never at this budget. */
  landsOn: string | null;
  /** Calendar days from today to its day; negative once past. */
  daysLeft: number;
  /** Sections kept of its total (an amount: units gained of the count). */
  count: Count;
  /** Behind, and more minutes a day would meet it (the plan's needed-minutes figure covers it). */
  canMeet: boolean;
  /** Behind only because a goal ahead of it in the order cannot be met by any minutes (or is past its day): that goal's id. Moving or removing that one is the fix. */
  blockedBy?: string;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (v: unknown): v is string => typeof v === 'string' && DAY.test(v);
const LIMIT: Record<GoalUnit, number> = { surah: 114, juz: 30, hizb: 60 };
const AMOUNT_MAX: Record<AmountUnit, number> = { juz: TOTAL_JUZ, sections: TOTAL_PASSAGES };

function readTarget(v: unknown): GoalTarget | null {
  if (!v || typeof v !== 'object') return null;
  const t = v as { unit?: unknown; n?: unknown; of?: unknown; count?: unknown; base?: unknown };
  if (t.unit === 'amount') {
    if (t.of !== 'juz' && t.of !== 'sections') return null;
    if (!Number.isInteger(t.count) || !Number.isInteger(t.base)) return null;
    const [count, base] = [t.count as number, t.base as number];
    if (count < 1 || base < 0 || base + count > AMOUNT_MAX[t.of]) return null;
    return { unit: 'amount', of: t.of, count, base };
  }
  if (t.unit !== 'surah' && t.unit !== 'juz' && t.unit !== 'hizb') return null;
  if (!Number.isInteger(t.n) || (t.n as number) < 1 || (t.n as number) > LIMIT[t.unit]) return null;
  return { unit: t.unit, n: t.n as number };
}

/** The saved goals; anything missing or malformed is dropped, entry by entry. Never throws. */
export function readGoals(text: string | null): DatedGoal[] {
  const raw = parseJson<unknown>(text, null);
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && Array.isArray((raw as { goals?: unknown }).goals) ? (raw as { goals: unknown[] }).goals : [];
  const out: DatedGoal[] = [];
  for (const v of list) {
    if (!v || typeof v !== 'object') continue;
    const g = v as Partial<DatedGoal>;
    const target = readTarget(g.target);
    if (!target || typeof g.id !== 'string' || !g.id || !isDay(g.by) || !isDay(g.from)) continue;
    if (out.some((o) => o.id === g.id)) continue;
    out.push({ id: g.id, target, by: g.by, from: g.from, ...(isDay(g.met) ? { met: g.met } : {}) });
  }
  return trim(out);
}

export const goalsText = (goals: DatedGoal[] | undefined) => JSON.stringify({ goals: goals ?? [] });

/** At most MAX_GOALS unmet (the earliest due win) and MET_KEPT met (the newest). */
function trim(goals: DatedGoal[]): DatedGoal[] {
  const unmet = activeGoals(goals).slice(0, MAX_GOALS);
  const met = goals.filter((g) => g.met).sort((a, b) => (a.met! < b.met! ? 1 : a.met! > b.met! ? -1 : 0)).slice(0, MET_KEPT);
  return goals.filter((g) => unmet.includes(g) || met.includes(g));
}

/** The ayahs of a goal's material; null for an amount, which names none. */
export function rangeOfGoal(target: GoalTarget): AyahRange | null {
  if (target.unit === 'amount') return null;
  if (target.unit === 'range') return { start: target.start, end: target.end };
  return target.unit === 'surah' ? surahRange(target.n) : target.unit === 'juz' ? juzRange(target.n) : hizbRange(target.n);
}

/** "Juz 30", "Al-Baqarah", "Hizb 57"; an amount as its count: "3 more juz", "1 more section". */
export function goalTitle(target: GoalTarget): string {
  const range = rangeOfGoal(target);
  if (range) return titleOf(range);
  const t = target as Extract<GoalTarget, { unit: 'amount' }>;
  return `${t.count} more ${t.of === 'juz' ? 'juz' : t.count === 1 ? 'section' : 'sections'}`;
}

const memorized = (snapshot: Snapshot, range: AyahRange) => {
  for (let id = range.start; id <= range.end; id++) if (snapshot.state[id] !== AyahState.Memorized) return false;
  return true;
};

/** Juz wholly memorized, or sections (passages) kept in full: what an amount goal counts. */
export function unitsComplete(snapshot: Snapshot, of: AmountUnit): number {
  let n = 0;
  if (of === 'juz') {
    for (let j = 1; j <= TOTAL_JUZ; j++) if (memorized(snapshot, juzRange(j))) n++;
  } else {
    for (let p = 1; p <= TOTAL_PASSAGES; p++) if (memorized(snapshot, passageRange(p))) n++;
  }
  return n;
}

/** Every ayah of the goal's material is memorized (an amount: the count is reached). */
export function goalMet(target: GoalTarget, snapshot: Snapshot): boolean {
  const range = rangeOfGoal(target);
  if (range) return memorized(snapshot, range);
  const t = target as Extract<GoalTarget, { unit: 'amount' }>;
  return unitsComplete(snapshot, t.of) >= t.base + t.count;
}

/**
 * Sections kept of the goal's total, each counted where it begins (a juz as
 * `juzCounts` counts it); for an amount, units gained of the count.
 *
 * The count never disagrees with `goalMet`. Most juz and hizb cut a section at an
 * edge, so "every section that begins here" and "every ayah here" are different
 * sets: a goal that is met says all of its sections, and one that is not says
 * fewer than all, whatever the cut sections hold.
 */
export function goalCount(target: GoalTarget, snapshot: Snapshot): Count {
  if (target.unit === 'amount') return { kept: Math.max(0, Math.min(target.count, unitsComplete(snapshot, target.of) - target.base)), total: target.count };
  const range = rangeOfGoal(target)!;
  let count: Count;
  if (target.unit === 'juz') count = juzCounts(snapshot, target.n).passages;
  else {
    count = { kept: 0, total: 0 };
    for (let p = passageOfAyah(range.start); p <= passageOfAyah(range.end); p++) {
      const passage = passageRange(p);
      if (passage.start < range.start) continue;
      count.total++;
      if (memorized(snapshot, passage)) count.kept++;
    }
  }
  if (memorized(snapshot, range)) return { kept: count.total, total: count.total };
  return { kept: Math.min(count.kept, Math.max(0, count.total - 1)), total: count.total };
}

/**
 * The open goals a task advances, the nearest day first: [0] is the one to name
 * (the one `learningOrder` is serving). Only new work advances a goal: a goal is
 * material to have memorized, and review memorizes nothing. A goal on material
 * is advanced by lines inside it (relearning included, since it is met only when
 * every ayah is memorized); an amount goal ("3 more juz") names no material, so
 * any new lines advance it, and it comes after the goals the lines belong to.
 * The reciter's own goals only: pass `agenda.goals`, never the engine's ordered
 * list, which holds a class's assignments too. No projection: cheap on a render.
 */
export function goalsServed(goals: DatedGoal[] | undefined, task: { kind: string; relearn?: boolean; ranges: readonly AyahRange[] }): DatedGoal[] {
  if (task.kind !== 'new' || !goals?.length) return [];
  const open = activeGoals(goals);
  const inside = open.filter((g) => {
    const range = rangeOfGoal(g.target);
    return !!range && task.ranges.some((r) => r.start <= range.end && r.end >= range.start);
  });
  return task.relearn ? inside : [...inside, ...open.filter((g) => g.target.unit === 'amount')];
}

/** A goal a recitation moved: its count before and after (the unit `goalCount` gives), and whether that met it. */
export type GoalStep = { id: string; title: string; /** What the counts are of. */ unit: AmountUnit; before: Count; after: Count; met: boolean };

/**
 * The goals a change to what is memorized moved, the nearest day first: each open
 * goal whose count rose between the two snapshots, or that is now met. Read from
 * the snapshots alone, so material in two goals moves both and nothing is counted
 * twice anywhere else; a review, which memorizes nothing, moves none.
 */
export function goalSteps(goals: DatedGoal[] | undefined, before: Snapshot, after: Snapshot): GoalStep[] {
  if (before === after) return [];
  const out: GoalStep[] = [];
  for (const g of activeGoals(goals)) {
    const was = goalCount(g.target, before);
    const now = goalCount(g.target, after);
    const met = goalMet(g.target, after);
    if (now.kept > was.kept || met) out.push({ id: g.id, title: goalTitle(g.target), unit: g.target.unit === 'amount' ? g.target.of : 'sections', before: was, after: now, met });
  }
  return out;
}

/** Unmet goals, the nearest day first (ties: the one set first). */
export function activeGoals(goals: DatedGoal[] | undefined): DatedGoal[] {
  const list = (goals ?? []).filter((g) => !g.met);
  return list.map((g, i) => ({ g, i })).sort((a, b) => (a.g.by < b.g.by ? -1 : a.g.by > b.g.by ? 1 : a.i - b.i)).map((x) => x.g);
}

/**
 * Goals as they stand on `today`: each unmet goal whose material is now all
 * memorized is marked met that day. Returns the same array when nothing changed.
 */
export function settleGoals(goals: DatedGoal[] | undefined, snapshot: Snapshot, today: string): { goals: DatedGoal[] | undefined; met: DatedGoal[] } {
  if (!goals?.length) return { goals, met: [] };
  const met: DatedGoal[] = [];
  const next = goals.map((g) => {
    if (g.met || !goalMet(g.target, snapshot)) return g;
    const done = { ...g, met: today };
    met.push(done);
    return done;
  });
  return met.length ? { goals: trim(next), met } : { goals, met };
}

/** Two targets are the same goal: the same surah, juz or hizb, or an amount of the same unit. */
export const sameTarget = (a: GoalTarget, b: GoalTarget) =>
  a.unit === 'range' || b.unit === 'range'
    ? false
    : a.unit === 'amount' || b.unit === 'amount'
      ? a.unit === b.unit && (a as { of: string }).of === (b as { of: string }).of
      : a.unit === b.unit && a.n === b.n;

export type NewGoal = { unit: GoalUnit; n: number } | { unit: 'amount'; of: AmountUnit; count: number };

/**
 * `goals` with a new one, or null when it cannot be added: MAX_GOALS already
 * unmet, a day not after today, a target out of range, or the same target
 * already set and unmet (`goalRefusal` says which, in words). Material already
 * memorized is met on the spot, and takes none of the MAX_GOALS places.
 */
export function addGoal(goals: DatedGoal[] | undefined, wanted: NewGoal, by: string, snapshot: Snapshot, today: string): DatedGoal[] | null {
  const list = goals ?? [];
  if (!isDay(by) || by <= today) return null;
  const target = readTarget(wanted.unit === 'amount' ? { ...wanted, base: unitsComplete(snapshot, wanted.of) } : wanted);
  if (!target) return null;
  const unmet = list.filter((g) => !g.met);
  const met = goalMet(target, snapshot);
  // Only open goals count toward the cap: one met on the spot takes no place.
  if ((!met && unmet.length >= MAX_GOALS) || unmet.some((g) => sameTarget(g.target, target))) return null;
  let k = list.length + 1;
  while (list.some((g) => g.id === `g${k}`)) k++;
  const goal: DatedGoal = { id: `g${k}`, target, by, from: today, ...(met ? { met: today } : {}) };
  return trim([...list, goal]);
}

/** Why `addGoal` would refuse, as one short line; null when it would not. */
export function goalRefusal(goals: DatedGoal[] | undefined, wanted: NewGoal, by: string, snapshot: Snapshot, today: string): string | null {
  if (addGoal(goals, wanted, by, snapshot, today)) return null;
  const unmet = (goals ?? []).filter((g) => !g.met);
  if (!isDay(by) || by <= today) return 'Choose a day after today.';
  const target = readTarget(wanted.unit === 'amount' ? { ...wanted, base: unitsComplete(snapshot, wanted.of) } : wanted);
  if (!target) return wanted.unit === 'amount' ? 'That is more than is left.' : 'Not saved. Try again.';
  if (unmet.some((g) => sameTarget(g.target, target))) return 'That goal is already set.';
  return unmet.length >= MAX_GOALS && !goalMet(target, snapshot) ? GOALS_FULL : 'Not saved. Try again.';
}

/** `goals` with the day of goal `id` moved, or null when there is no such unmet goal or the day is not after today. */
export function moveGoal(goals: DatedGoal[] | undefined, id: string, by: string, today: string): DatedGoal[] | null {
  const list = goals ?? [];
  const goal = list.find((g) => g.id === id);
  if (!goal || goal.met || !isDay(by) || by <= today || by === goal.by) return null;
  return list.map((g) => (g === goal ? { ...g, by } : g));
}

/** `goals` without goal `id`, or null when there is none. */
export function removeGoal(goals: DatedGoal[] | undefined, id: string): DatedGoal[] | null {
  const list = goals ?? [];
  return list.some((g) => g.id === id) ? list.filter((g) => g.id !== id) : null;
}

/** Ayahs inside any unmet material goal: they count as in the plan's goal whatever the overall goal is. Null when none. */
export function goalMask(goals: DatedGoal[] | undefined): Uint8Array | null {
  let mask: Uint8Array | null = null;
  for (const g of goals ?? []) {
    const range = g.met ? null : rangeOfGoal(g.target);
    if (range) (mask ??= new Uint8Array(TOTAL_AYAHS + 2)).fill(1, range.start, range.end + 1);
  }
  return mask;
}

/** A range as the stretches new work reads it in: surah by surah in the reciter's direction (lib/order), each ascending. */
function spansIn(range: AyahRange, direction: OrderKey): AyahRange[] {
  const out: AyahRange[] = [];
  for (const n of surahOrder(direction)) {
    const whole = surahRange(n);
    if (whole.end < range.start || whole.start > range.end) continue;
    out.push({ start: Math.max(whole.start, range.start), end: Math.min(whole.end, range.end) });
  }
  return out;
}

const WHOLE: Record<OrderKey, AyahRange[]> = {
  juz: surahOrder('juz').map((n) => surahRange(n)),
  'juz-amma-start': surahOrder('juz-amma-start').map((n) => surahRange(n)),
  'juz-back': surahOrder('juz-back').map((n) => surahRange(n)),
  start: surahOrder('start').map((n) => surahRange(n)),
  end: surahOrder('end').map((n) => surahRange(n)),
};

/** What the reciter's own progress and choices add to the order (lib/order): surahs begun, and surahs pushed "Later". */
export type Steer = { begun?: readonly number[]; later?: readonly number[] };

/**
 * The order new lines are learned in, as stretches (each inside one surah,
 * read ascending): the material of each unmet goal, the nearest day first
 * (assigned memorization among them, then "Memorize next" pins, which are goals
 * with no day: `orderGoals`), then the surahs begun (`steer.begun`), then every
 * surah in the reciter's direction, the ones pushed "Later" last (lib/order).
 * An ayah may appear twice (in two overlapping goals, and again in its surah):
 * whoever walks this takes the first appearance. With no material goal it is
 * each surah once.
 */
export function learningOrder(direction: OrderKey, goals: DatedGoal[] | undefined, steer?: Steer): AyahRange[] {
  const first = activeGoals(goals).flatMap((g) => {
    const range = rangeOfGoal(g.target);
    return range ? spansIn(range, direction) : [];
  });
  const rest = steer && (steer.begun?.length || steer.later?.length) ? steeredSurahs(direction, steer.begun, steer.later).map((n) => surahRange(n)) : WHOLE[direction in WHOLE ? direction : readDirection(direction)];
  return first.length ? [...first, ...rest] : rest;
}

/** Why a stretch is where it is in `learningOrder`: a goal's material (by id), a surah begun, the direction, or pushed "Later". */
export type OrderPlace = { range: AyahRange; from: 'goal' | 'begun' | 'order' | 'later'; goal?: string };

/** `learningOrder` with each stretch's reason, for Up next: the same stretches in the same order (tested). */
export function learningPlaces(direction: OrderKey, goals: DatedGoal[] | undefined, steer?: Steer): OrderPlace[] {
  const out: OrderPlace[] = [];
  for (const g of activeGoals(goals)) {
    const range = rangeOfGoal(g.target);
    if (range) for (const span of spansIn(range, direction)) out.push({ range: span, from: 'goal', goal: g.id });
  }
  const begun = new Set(steer?.begun ?? []);
  const later = new Set(steer?.later ?? []);
  for (const n of steeredSurahs(direction, steer?.begun, steer?.later)) {
    out.push({ range: surahRange(n), from: later.has(n) ? 'later' : begun.has(n) ? 'begun' : 'order' });
  }
  return out;
}

/** Lines of relearning, then of new lines, that must be learned before a goal is met; Infinity when the plan never gets there. */
export type GoalNeed = { relearn: number; fresh: number; left: number; aside: boolean };

/**
 * What each unmet goal still needs, counted along the plan's own order:
 * relearning first (every forgotten ayah wanted, in mushaf order), then new
 * lines in `learningOrder`. `relearn(id)` / `fresh(id)` say whether the plan
 * will relearn or learn ayah `id` (the engine's own tests: state, the overall
 * goal, what is set aside). A material goal needs everything up to its last
 * wanted ayah; an amount, up to the ayah that completes its last unit. `left`
 * is the goal's own lines still to learn; `aside`: some of its material is not
 * memorized and not in the plan (set aside), so it cannot be met as things stand.
 */
export function goalNeeds(
  goals: DatedGoal[] | undefined,
  snapshot: Snapshot,
  direction: OrderKey,
  relearn: (id: number) => boolean,
  fresh: (id: number) => boolean,
  steer?: Steer,
): Map<string, GoalNeed> {
  const out = new Map<string, GoalNeed>();
  const active = activeGoals(goals);
  if (!active.length) return out;
  const amounts = active.filter((g) => g.target.unit === 'amount');
  // The plan's sequence: ayah ids with the running lines of relearning and of new work after each.
  const order: number[] = [];
  const seen = new Uint8Array(TOTAL_AYAHS + 2);
  const cumRelearn = new Float64Array(TOTAL_AYAHS + 2);
  const cumFresh = new Float64Array(TOTAL_AYAHS + 2);
  let r = 0;
  for (let id = 1; id <= TOTAL_AYAHS; id++) {
    if (!relearn(id)) continue;
    r += AYAH_LINES[id];
    cumRelearn[id] = r;
    seen[id] = 1;
    order.push(id);
  }
  const relearnAll = r;
  let f = 0;
  for (const span of learningOrder(direction, goals, steer)) {
    for (let id = span.start; id <= span.end; id++) {
      if (seen[id] || !fresh(id)) continue;
      f += AYAH_LINES[id];
      cumFresh[id] = f;
      seen[id] = 1;
      order.push(id);
    }
  }
  for (const g of active) {
    const range = rangeOfGoal(g.target);
    if (!range) continue;
    const need: GoalNeed = { relearn: 0, fresh: 0, left: 0, aside: false };
    for (let id = range.start; id <= range.end; id++) {
      if (snapshot.state[id] === AyahState.Memorized) continue;
      if (!seen[id]) {
        need.aside = true;
        continue;
      }
      need.left += AYAH_LINES[id];
      if (cumFresh[id] > 0) need.fresh = Math.max(need.fresh, cumFresh[id]);
      else need.relearn = Math.max(need.relearn, cumRelearn[id]);
    }
    // New lines come only after everything forgotten is relearned.
    if (need.fresh > 0) need.relearn = relearnAll;
    out.set(g.id, need);
  }
  if (amounts.length) {
    // Units still short of complete, counted down as the sequence is learned.
    const leftIn = { juz: new Int32Array(TOTAL_JUZ + 1), sections: new Int32Array(TOTAL_PASSAGES + 1) };
    const done = { juz: 0, sections: 0 };
    for (let id = 1; id <= TOTAL_AYAHS; id++) {
      if (snapshot.state[id] === AyahState.Memorized) continue;
      leftIn.juz[juzOfAyah(id)]++;
      leftIn.sections[passageOfAyah(id)]++;
    }
    for (let j = 1; j <= TOTAL_JUZ; j++) if (leftIn.juz[j] === 0) done.juz++;
    for (let p = 1; p <= TOTAL_PASSAGES; p++) if (leftIn.sections[p] === 0) done.sections++;
    const waiting = amounts.map((g) => ({ g, t: g.target as Extract<GoalTarget, { unit: 'amount' }> }));
    for (const { g } of waiting) out.set(g.id, { relearn: Infinity, fresh: Infinity, left: Infinity, aside: false });
    const settle = (id: number) => {
      for (const { g, t } of waiting) {
        const need = out.get(g.id)!;
        if (need.left !== Infinity || done[t.of] < t.base + t.count) continue;
        const inFresh = id > 0 && cumFresh[id] > 0;
        out.set(g.id, { relearn: id === 0 ? 0 : inFresh ? relearnAll : cumRelearn[id], fresh: inFresh ? cumFresh[id] : 0, left: id === 0 ? 0 : inFresh ? cumFresh[id] + relearnAll : cumRelearn[id], aside: false });
      }
    };
    settle(0);
    for (const id of order) {
      let gained = false;
      if (--leftIn.juz[juzOfAyah(id)] === 0) {
        done.juz++;
        gained = true;
      }
      if (--leftIn.sections[passageOfAyah(id)] === 0) {
        done.sections++;
        gained = true;
      }
      if (gained) settle(id);
    }
  }
  return out;
}

/** Whole calendar days from `today` to `day` (negative once past). */
export function daysUntil(today: string, day: string): number {
  const at = (key: string) => {
    const [y, m, d] = key.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((at(day) - at(today)) / 86400000);
}

/** The presets the add flow offers: a label and the day, counted from `today`. */
export const GOAL_PRESETS: { label: string; days: number }[] = [
  { label: 'In 2 weeks', days: 14 },
  { label: 'In 30 days', days: 30 },
  { label: 'In 3 months', days: 91 },
  { label: 'In 6 months', days: 182 },
  { label: 'In a year', days: 365 },
];

/** The goal Today says one line about, if any: late first, then behind, then the nearest within GOAL_SOON_DAYS. */
export function goalToSay(outlooks: GoalOutlook[]): GoalOutlook | null {
  const rank = (o: GoalOutlook) => (o.status === 'late' ? 0 : o.status === 'behind' ? 1 : o.status === 'on-track' && o.daysLeft <= GOAL_SOON_DAYS ? 2 : 3);
  const said = outlooks.filter((o) => rank(o) < 3).sort((a, b) => rank(a) - rank(b) || a.daysLeft - b.daysLeft);
  return said[0] ?? null;
}

/**
 * A word or two for how a goal stands. The words say what the goal needs, never that the reciter fell short
 * (docs/CONTENT_STYLE_GUIDE.md, as a day with nothing recited is never "missed"): a goal the plan lands after its
 * day "needs more time", and one whose day has gone is "past its date".
 */
export const GOAL_WORD: Record<GoalStatus, string> = { met: 'Met', 'on-track': 'On track', behind: 'Needs more time', late: 'Past its date', aside: 'Set aside' };

/** A day count that stands alone, away from the status word: "3 days past its date". */
export const pastWord = (daysLeft: number) => `${Math.abs(daysLeft)} ${Math.abs(daysLeft) === 1 ? 'day' : 'days'} past its date`;

/** "12 days left", "1 day left", "Today", "3 days past" (beside the status word, which says past what). */
export function daysWord(daysLeft: number): string {
  if (daysLeft === 0) return 'Today';
  const n = Math.abs(daysLeft);
  return `${n} ${n === 1 ? 'day' : 'days'} ${daysLeft > 0 ? 'left' : 'past'}`;
}
