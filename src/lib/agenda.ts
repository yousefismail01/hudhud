/**
 * Plan state beyond progress: where the review walk continues, what was
 * skipped today, and what is set aside. All of it is saved as JSON in
 * `settings` (no schema change) and read tolerantly: anything unreadable means
 * "nothing". Everything here is pure; the store writes the results.
 *
 * - The walk position (`walk`) is **stored**, not derived. Progress alone cannot
 *   say where old review stopped: rescue and pulled-forward pieces, edits on the
 *   Juz screen and setup all stamp review times too, and passages on different
 *   intervals (a firm passage just come due is older than the walk's next
 *   passage) would send a derived walk jumping about. It moves only when an old
 *   review is recited, to that task's `resume`.
 * - A skip lasts the day: the task leaves today's plan, and tomorrow its
 *   material is first in line because nothing moved (the walk did not advance,
 *   the portion was not learned). The kind's skip days are kept a while so a
 *   task skipped SKIP_FLAG_AFTER days running is flagged.
 * - An aside holds until its day comes, or comes back early (review only) when
 *   its material needs repair or has gone twice its interval unreviewed. One set
 *   "until I bring it back" never returns by itself; slipping, it is offered back
 *   (`asideViews().suggest`). New memorization set aside returns once nothing
 *   else in the goal is left to learn.
 */
import { type AyahRange, hizbRange, juzRange, passageRange, quarterRange, surahRange, TOTAL_AYAHS } from '@/data/quran';
import { BY_HEART_KEY, heartText, NO_HEART, readByHeart, settleHeart } from '@/lib/heart';
import { parseJson } from '@/lib/json';
import { titleOf } from '@/lib/labels';
import {
  type Agenda,
  type Aside,
  asideHolds,
  type AsidePurpose,
  type AsideUnit,
  anythingToLearn,
  NO_AGENDA,
  type PlanSettings,
  rangeHealth,
  readTask,
  REPAIR_BELOW,
  type Returned,
  type ReturnReason,
  type Task,
  type TaskKind,
  type TodayOnly,
} from '@/lib/plan';
import { GOALS_KEY, goalsText, readGoals, settleGoals } from '@/lib/goals';
import { ASSIGNED_KEY, assignedText, orderGoals, readAssigned } from '@/lib/assigned';
import { PAUSE_KEY, pauseText, readPause } from '@/lib/pause';
import { hasOrder, ORDER_KEY, orderText, readOrder, settleOrder } from '@/lib/order';
import type { Snapshot } from '@/lib/snapshot';
import { AyahState, dayKey, shiftDay } from '@/lib/strength';

export const WALK_KEY = 'review_walk';
export const SKIPS_KEY = 'skips';
export const ASIDE_KEY = 'set_aside';
/** An ayah longer than a day's new work, being learned over several days: `{ ayah, parts, done }`. */
export const LONG_AYAH_KEY = 'long_ayah';
export { ASSIGNED_KEY, GOALS_KEY, ORDER_KEY, PAUSE_KEY };
/**
 * A set-aside holds at least this many days, however its material is doing:
 * the early-return rules (and the suggestion to bring back) apply only after.
 * Setting aside material that is already slipping is warned of instead (`asideWarning`).
 */
export const ASIDE_MIN_DAYS = 3;

/** The lengths offered for setting something aside, in days; null is "until I bring it back". */
export const ASIDE_LENGTHS = [7, 14, 30, null] as const;
export const DEFAULT_ASIDE_DAYS = 7;
/** Skip days and returns older than this are forgotten. */
const KEEP_DAYS = 30;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (v: unknown): v is string => typeof v === 'string' && DAY.test(v);
const KINDS: TaskKind[] = ['old', 'recent', 'new', 'rescue'];
const UNITS: AsideUnit[] = ['surah', 'quarter', 'hizb', 'juz', 'passage'];
const REASONS: ReturnReason[] = ['time', 'weak', 'overdue', 'goal', 'brought-back'];

export type AsideTarget = { unit: AsideUnit; n: number };

/** The ayahs of a unit, or null when the number is out of range. */
export function rangeOfTarget({ unit, n }: AsideTarget): AyahRange | null {
  const limits: Record<AsideUnit, number> = { surah: 114, quarter: 240, hizb: 60, juz: 30, passage: 556 };
  if (!Number.isInteger(n) || n < 1 || n > limits[unit]) return null;
  const of = { surah: surahRange, quarter: quarterRange, hizb: hizbRange, juz: juzRange, passage: passageRange }[unit];
  return of(n);
}

function readBase(v: unknown): Omit<Aside, 'until' | 'othersLeft'> | null {
  if (!v || typeof v !== 'object') return null;
  const a = v as Partial<Aside>;
  if (typeof a.id !== 'string' || !UNITS.includes(a.unit as AsideUnit) || !Number.isInteger(a.n) || !isDay(a.from)) return null;
  if (a.purpose !== 'review' && a.purpose !== 'memorize') return null;
  // The range is the unit's own, worked out again rather than trusted.
  const range = rangeOfTarget({ unit: a.unit as AsideUnit, n: a.n as number });
  if (!range) return null;
  return { id: a.id, unit: a.unit as AsideUnit, n: a.n as number, range, purpose: a.purpose, from: a.from };
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function readLongAyah(v: unknown): Agenda['longAyah'] {
  if (!isObject(v)) return null;
  const { ayah, parts, done } = v as { ayah: unknown; parts: unknown; done: unknown };
  if (!Number.isInteger(ayah) || !Number.isInteger(parts) || !Number.isInteger(done)) return null;
  const [a, p, d] = [ayah as number, parts as number, done as number];
  if (a < 1 || a > TOTAL_AYAHS || p < 2 || p > 365 || d < 1 || d >= p) return null;
  return { ayah: a, parts: p, done: d };
}

/**
 * Reads the saved keys. Every field of everything is checked: anything missing,
 * unreadable or malformed is dropped (a bad entry, not the whole key where the
 * rest is good). Never throws.
 */
export function readAgenda(
  walkText: string | null,
  skipsText: string | null,
  asideText: string | null,
  longText: string | null = null,
  heartSaved: string | null = null,
  goalsSaved: string | null = null,
  pauseSaved: string | null = null,
  assignedSaved: string | null = null,
  orderSaved: string | null = null,
): Agenda {
  const walk = parseJson<unknown>(walkText, null);
  const rawSkips = parseJson<unknown>(skipsText, null);
  const rawAside = parseJson<unknown>(asideText, null);
  const skips = isObject(rawSkips) ? (rawSkips as { day?: unknown; tasks?: unknown; days?: unknown; only?: unknown }) : null;
  const aside = isObject(rawAside) ? (rawAside as { asides?: unknown; returned?: unknown }) : null;
  const skipDays: Agenda['skipDays'] = {};
  const days = skips && isObject(skips.days) ? skips.days : null;
  if (days) {
    for (const kind of KINDS) {
      const list = days[kind];
      if (Array.isArray(list)) skipDays[kind] = [...new Set(list.filter(isDay))].sort();
    }
  }
  // One skipped task per kind, each rebuilt from its valid fields; never a completed one.
  const tasks: Task[] = [];
  for (const v of skips && Array.isArray(skips.tasks) ? skips.tasks : []) {
    const task = readTask(v);
    if (task && !task.done && !tasks.some((t) => t.kind === task.kind)) tasks.push(task);
  }
  const asides: Aside[] = [];
  const returned: Returned[] = [];
  const only = skips && isDay(skips.day) ? readOnly(skips.only) : null;
  if (aside && typeof aside === 'object') {
    for (const v of Array.isArray(aside.asides) ? aside.asides : []) {
      const base = readBase(v);
      if (!base) continue;
      const until = (v as Aside).until;
      if (base && (until === null || (isDay(until) && until > base.from)) && !asides.some((a) => a.id === base.id)) {
        asides.push({ ...base, until, othersLeft: (v as Aside).othersLeft !== false });
      }
    }
    for (const v of Array.isArray(aside.returned) ? aside.returned : []) {
      const base = readBase(v);
      const r = v as Returned;
      if (base && isDay(r.day) && REASONS.includes(r.reason)) returned.push({ ...base, day: r.day, reason: r.reason });
    }
  }
  return {
    walk: typeof walk === 'number' && Number.isInteger(walk) && walk >= 1 && walk <= TOTAL_AYAHS ? walk : null,
    skipped: { day: skips && isDay(skips.day) ? skips.day : '', tasks: skips && isDay(skips.day) ? tasks : [] },
    skipDays,
    asides,
    returned,
    longAyah: readLongAyah(parseJson<unknown>(longText, null)),
    ...(only ? { only } : {}),
    // Present only when something was saved, so an agenda without it reads as before.
    ...(heartSaved !== null ? { byHeart: readByHeart(heartSaved) } : {}),
    ...(goalsSaved !== null && readGoals(goalsSaved).length ? { goals: readGoals(goalsSaved) } : {}),
    ...(pauseSaved !== null && readPause(pauseSaved).periods.length ? { pause: readPause(pauseSaved) } : {}),
    ...(assignedSaved !== null && readAssigned(assignedSaved).length ? { assigned: readAssigned(assignedSaved) } : {}),
    ...(hasOrder(readOrder(orderSaved)) ? { order: readOrder(orderSaved) } : {}),
  };
}

/** "Today only", read tolerantly: anything malformed is none. */
function readOnly(v: unknown): TodayOnly | null {
  if (!isObject(v)) return null;
  const { day, keep, kinds } = v as { day: unknown; keep: unknown; kinds: unknown };
  if (!isDay(day) || (keep !== 'new' && keep !== 'review')) return null;
  return { day, keep, kinds: Array.isArray(kinds) ? KINDS.filter((k) => kinds.includes(k)) : [] };
}

/** The `settings` rows for whatever differs between two agendas. */
export function agendaRows(before: Agenda, after: Agenda): { key: string; value: string }[] {
  const rows: { key: string; value: string }[] = [];
  if (before.walk !== after.walk) rows.push({ key: WALK_KEY, value: JSON.stringify(after.walk) });
  // "Today only" lives with today's skips, in the same key: it is a day's skips by another name.
  const skips = (a: Agenda) => JSON.stringify({ day: a.skipped.day, tasks: a.skipped.tasks, days: a.skipDays, ...(a.only ? { only: a.only } : {}) });
  if (skips(before) !== skips(after)) rows.push({ key: SKIPS_KEY, value: skips(after) });
  const aside = (a: Agenda) => JSON.stringify({ asides: a.asides, returned: a.returned });
  if (aside(before) !== aside(after)) rows.push({ key: ASIDE_KEY, value: aside(after) });
  if (JSON.stringify(before.longAyah) !== JSON.stringify(after.longAyah)) rows.push({ key: LONG_AYAH_KEY, value: JSON.stringify(after.longAyah) });
  if (heartText(before.byHeart) !== heartText(after.byHeart)) rows.push({ key: BY_HEART_KEY, value: heartText(after.byHeart) });
  if (goalsText(before.goals) !== goalsText(after.goals)) rows.push({ key: GOALS_KEY, value: goalsText(after.goals) });
  if (pauseText(before.pause) !== pauseText(after.pause)) rows.push({ key: PAUSE_KEY, value: pauseText(after.pause) });
  if (assignedText(before.assigned) !== assignedText(after.assigned)) rows.push({ key: ASSIGNED_KEY, value: assignedText(after.assigned) });
  if (orderText(before.order) !== orderText(after.order)) rows.push({ key: ORDER_KEY, value: orderText(after.order) });
  return rows;
}

const maskOf = (asides: Aside[], purpose: AsidePurpose, now: number, except?: string): Uint8Array | null => {
  let mask: Uint8Array | null = null;
  for (const a of asides) {
    if (a.purpose !== purpose || a.id === except || !asideHolds(a, now)) continue;
    (mask ??= new Uint8Array(TOTAL_AYAHS + 2)).fill(1, a.range.start, a.range.end + 1);
  }
  return mask;
};

/** Why review material set aside should come back early, or null while it holds well. */
function earlyReason(snapshot: Snapshot, settings: PlanSettings, now: number, range: AyahRange): 'weak' | 'overdue' | null {
  const health = rangeHealth(snapshot, settings, now, range);
  if (health.strength !== null && health.strength < REPAIR_BELOW) return 'weak';
  if (health.overdue) return 'overdue';
  return null;
}

const back = (a: Aside, day: string, reason: ReturnReason): Returned => ({
  id: a.id,
  unit: a.unit,
  n: a.n,
  range: a.range,
  purpose: a.purpose,
  from: a.from,
  day,
  reason,
});

/**
 * The agenda as it stands on the day of `now`: asides whose time is up, or
 * that must come back early, are moved to `returned` with the day and reason;
 * yesterday's skips are cleared; old skip days and returns are forgotten.
 * Run before every plan is built (the store and the forecast both do), and
 * idempotent within a day.
 */
export function settleAgenda(
  agenda: Agenda,
  snapshot: Snapshot,
  settings: PlanSettings,
  now: number,
): { agenda: Agenda; changed: boolean; returned: Returned[]; replan: boolean } {
  const today = dayKey(now);
  const floor = shiftDay(today, -KEEP_DAYS);
  const holding: Aside[] = [];
  const came: Returned[] = [];
  for (const a of agenda.asides) {
    if (a.until !== null && today >= a.until) {
      came.push(back(a, a.until, 'time'));
      continue;
    }
    if (a.purpose === 'review' && a.until !== null && today >= shiftDay(a.from, ASIDE_MIN_DAYS)) {
      const reason = earlyReason(snapshot, settings, now, a.range);
      if (reason) {
        came.push(back(a, today, reason));
        continue;
      }
    }
    holding.push(a);
  }
  // New memorization set aside comes back once nothing else in the goal is left to learn.
  const memorizing = holding.filter((a) => a.purpose === 'memorize' && a.othersLeft);
  if (memorizing.length && !anythingToLearn(snapshot, settings, maskOf(holding, 'memorize', now), orderGoals(agenda))) {
    for (const a of memorizing) {
      came.push(back(a, today, 'goal'));
      holding.splice(holding.indexOf(a), 1);
    }
  }
  const skipDays: Agenda['skipDays'] = {};
  for (const kind of KINDS) {
    const kept = (agenda.skipDays[kind] ?? []).filter((d) => d >= floor);
    if (kept.length) skipDays[kind] = kept;
  }
  const next: Agenda = {
    walk: agenda.walk,
    skipped: agenda.skipped.day === today ? agenda.skipped : { day: '', tasks: [] },
    skipDays,
    asides: holding,
    returned: [...agenda.returned.filter((r) => r.day >= floor), ...came],
    // An ayah being learned over several days is dropped once it is memorized some other way.
    longAyah: agenda.longAyah && snapshot.state[agenda.longAyah.ayah] === AyahState.Memorized ? null : agenda.longAyah,
    // "Today only" lasts the day it was set, as a skip does.
    ...(agenda.only && agenda.only.day === today ? { only: agenda.only } : {}),
  };
  // By heart that no longer holds (a Shaky or Forgot rating, an edit) goes back to ordinary review.
  // Settled every day even with nothing by heart: the suggestion's clocks start from the first day seen.
  const heart = settleHeart(agenda.byHeart ?? NO_HEART, snapshot, now);
  if (agenda.byHeart || heart.heart !== NO_HEART) next.byHeart = heart.heart;
  // A dated goal whose material is all memorized (an edit, setup) is met today. Its material asks
  // for nothing more, so marking it changes no plan.
  const goals = settleGoals(agenda.goals, snapshot, today).goals;
  if (goals) next.goals = goals;
  // Lighter days (lib/pause) end by themselves when their day comes: nothing to settle, and past periods stay for the streak.
  if (agenda.pause) next.pause = agenda.pause;
  // A class's assignments (lib/assigned) are the server's: they change only when the store is handed a new list.
  if (agenda.assigned) next.assigned = agenda.assigned;
  // "Memorize next" and "Later" (lib/order) let go of a surah once it is all memorized: it asks for nothing more.
  const order = settleOrder(agenda.order, snapshot);
  if (order) next.order = order;
  const changed = agendaRows(agenda, next).length > 0;
  // What the plan sees changed (not only the by-heart suggestion's clocks, or a goal marked met): a saved plan is rebuilt.
  const replan = changed && (heart.left.length > 0 || agendaRows(agenda, { ...next, byHeart: agenda.byHeart, goals: agenda.goals, pause: agenda.pause, order: agenda.order }).length > 0);
  return { agenda: changed ? next : agenda, changed, returned: came, replan };
}

/**
 * Skips a pending task for today. The task leaves the plan as it is (completed
 * tasks are untouched) and is kept in `skipped`, so it can be undone. Returns
 * null when there is no such pending task.
 */
export function skipTask(agenda: Agenda, plan: Task[], taskId: string, now: number): { agenda: Agenda; plan: Task[] } | null {
  const task = plan.find((t) => t.id === taskId && !t.done);
  if (!task) return null;
  const today = dayKey(now);
  const skipped = agenda.skipped.day === today ? agenda.skipped.tasks : [];
  const days = agenda.skipDays[task.kind] ?? [];
  return {
    agenda: {
      ...agenda,
      skipped: { day: today, tasks: [...skipped.filter((t) => t.kind !== task.kind), task] },
      skipDays: { ...agenda.skipDays, [task.kind]: days.includes(today) ? days : [...days, today] },
    },
    plan: plan.filter((t) => t !== task),
  };
}

/** Takes back today's skip of a kind of task; the caller rebuilds the plan. Null when it was not skipped today. */
export function unskip(agenda: Agenda, kind: TaskKind, now: number): Agenda | null {
  const today = dayKey(now);
  if (agenda.skipped.day !== today || !agenda.skipped.tasks.some((t) => t.kind === kind)) return null;
  // A kind left with no skip days loses its key, as `settleAgenda` would drop it: an empty list read back as a
  // change made the next launch replan today from the current state (E35).
  const days = (agenda.skipDays[kind] ?? []).filter((d) => d !== today);
  const skipDays = { ...agenda.skipDays };
  if (days.length) skipDays[kind] = days;
  else delete skipDays[kind];
  return { ...agenda, skipped: { day: today, tasks: agenda.skipped.tasks.filter((t) => t.kind !== kind) }, skipDays };
}

/** The kinds "Today only" drops: review for "only new" (the floor's recent lines stay), new work for "only review". */
export const ONLY_DROPS: Record<TodayOnly['keep'], TaskKind[]> = { new: ['old', 'rescue'], review: ['new'] };

/**
 * Whether "Today only" can be offered on this plan: a new task and a review
 * task both still pending (else it would change nothing), and none set yet.
 */
export function todayOnlyOffered(agenda: Agenda, plan: Task[], now: number): boolean {
  if (agenda.only && agenda.only.day === dayKey(now)) return false;
  const pending = plan.filter((t) => !t.done && !t.extra);
  return pending.some((t) => t.kind === 'new') && pending.some((t) => t.kind !== 'new');
}

/**
 * "Only new today" or "Only review today": the pending tasks of the kinds it
 * drops are skipped, exactly as "Not today" skips them (they count as skipped,
 * their minutes as spent, and they are first in line tomorrow), and the agenda
 * remembers it for the day so a rebuild does not bring them back. On an "only
 * new" day the recent review keeps the floor's lines (`Task.floor`): the caller
 * rebuilds the plan with the agenda returned. Null when it changes nothing.
 */
export function setTodayOnly(agenda: Agenda, plan: Task[], keep: TodayOnly['keep'], now: number): { agenda: Agenda; plan: Task[] } | null {
  if (!todayOnlyOffered(agenda, plan, now)) return null;
  const drops = ONLY_DROPS[keep];
  let next = { agenda, plan };
  const kinds: TaskKind[] = [];
  for (const task of plan) {
    if (task.done || task.extra || !drops.includes(task.kind)) continue;
    const skipped = skipTask(next.agenda, next.plan, task.id, now);
    if (!skipped) continue;
    next = skipped;
    kinds.push(task.kind);
  }
  return { agenda: { ...next.agenda, only: { day: dayKey(now), keep, kinds } }, plan: next.plan };
}

/** Undoes today's "Today only": what it skipped comes back (rebuilt by the caller). Null when none is set today. */
export function clearTodayOnly(agenda: Agenda, now: number): Agenda | null {
  if (!agenda.only || agenda.only.day !== dayKey(now)) return null;
  let next: Agenda = { ...agenda, only: null };
  for (const kind of agenda.only.kinds) next = unskip(next, kind, now) ?? next;
  return next;
}

/**
 * True when skipping this task leaves the day with nothing recited and nothing
 * pending: the day then counts as missed, for the streak and freezes alike.
 */
export function skipMissesDay(plan: Task[], taskId: string): boolean {
  if (plan.some((t) => t.done)) return false;
  const pending = plan.filter((t) => !t.done);
  return pending.length === 1 && pending[0].id === taskId;
}

/**
 * Sets a unit aside for review or for memorizing, for `days` days (null: until
 * brought back). Setting the same unit aside again for the same purpose
 * replaces the earlier one. Null when the unit does not exist.
 */
export function addAside(
  agenda: Agenda,
  target: AsideTarget,
  purpose: AsidePurpose,
  days: number | null,
  snapshot: Snapshot,
  settings: PlanSettings,
  now: number,
): Agenda | null {
  const range = rangeOfTarget(target);
  if (!range || (days !== null && (!Number.isFinite(days) || days < 1))) return null;
  const today = dayKey(now);
  const id = `${purpose}:${target.unit}:${target.n}`;
  const others = agenda.asides.filter((a) => a.id !== id);
  // Whether anything else in the goal was still to learn: if not, it does not come back on that ground.
  const mask = maskOf(others, 'memorize', now) ?? new Uint8Array(TOTAL_AYAHS + 2);
  if (purpose === 'memorize') mask.fill(1, range.start, range.end + 1);
  const othersLeft = purpose === 'memorize' ? anythingToLearn(snapshot, settings, mask) : true;
  const aside: Aside = { id, unit: target.unit, n: target.n, range, purpose, from: today, until: days === null ? null : shiftDay(today, Math.round(days)), othersLeft };
  return { ...agenda, asides: [...others, aside] };
}

/** What `setAside` returns: done, and whether the material was already slipping when it was set aside. */
export type AsideResult = { ok: true; warning: 'weak' | 'overdue' | null };

/**
 * Whether setting this aside for review would put away material that is
 * already slipping (below repair strength, or twice its interval unreviewed):
 * for the UI to say so at the moment of setting it aside. Null for memorizing.
 */
export function asideWarning(
  snapshot: Snapshot,
  settings: PlanSettings,
  now: number,
  target: AsideTarget,
  purpose: AsidePurpose = 'review',
): 'weak' | 'overdue' | null {
  const range = rangeOfTarget(target);
  if (!range || purpose !== 'review') return null;
  return earlyReason(snapshot, settings, now, range);
}

/** Brings set-aside material back now. Null when there is no such aside. */
export function bringBack(agenda: Agenda, id: string, now: number): Agenda | null {
  const aside = agenda.asides.find((a) => a.id === id);
  if (!aside) return null;
  return {
    ...agenda,
    asides: agenda.asides.filter((a) => a !== aside),
    returned: [...agenda.returned, back(aside, dayKey(now), 'brought-back')],
  };
}

export type AsideView = {
  id: string;
  unit: AsideUnit;
  n: number;
  /** "Al-Mulk", "Juz 29", "Hizb 3, second quarter". */
  title: string;
  purpose: AsidePurpose;
  since: string;
  /** The day it comes back, or null for "until you bring it back". */
  returnsOn: string | null;
  /** Set until brought back, but slipping: offer to bring it back. Never acted on by itself. */
  suggest: 'weak' | 'overdue' | null;
};

/** What is set aside, with when each comes back and, for open-ended ones, whether it should. */
export function asideViews(agenda: Agenda, snapshot: Snapshot, settings: PlanSettings, now: number): AsideView[] {
  return agenda.asides.map((a) => ({
    id: a.id,
    unit: a.unit,
    n: a.n,
    title: titleOf(a.range),
    purpose: a.purpose,
    since: a.from,
    returnsOn: a.until,
    suggest: a.until === null && a.purpose === 'review' && dayKey(now) >= shiftDay(a.from, ASIDE_MIN_DAYS) ? earlyReason(snapshot, settings, now, a.range) : null,
  }));
}

export type ReturnedView = { id: string; title: string; purpose: AsidePurpose; day: string; reason: ReturnReason };

/** Set-aside material that came back in the last few weeks, newest first, with why. */
export function returnedViews(agenda: Agenda): ReturnedView[] {
  return [...agenda.returned]
    .reverse()
    .map((r) => ({ id: r.id, title: titleOf(r.range), purpose: r.purpose, day: r.day, reason: r.reason }));
}

export { NO_AGENDA };
