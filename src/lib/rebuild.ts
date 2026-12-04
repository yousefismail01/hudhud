/**
 * Today's plan rebuilt during the day (docs/quality/engine-audit/PLAN.md §7.1; defects E4, E5, E6, E29, E30, E34).
 *
 * A rebuild is **the basis plan less what today holds out**:
 * - the basis plan is the plan the day would have with nothing recited today: `buildPlan` on the day's basis (lib/rewind
 *   `dayBasis`: progress and agenda with today's recitations undone, every edit, check, aside, assignment and setting
 *   kept). Every input that changed since the morning is in it, so nothing new needs adding; and since it is a fresh
 *   plan, its kinds are funded and ranked exactly as a fresh day's are (S10), within the hard limit (S5, S11);
 * - a kind with a done planned task is closed for the day (it keeps its frozen record; what it did not reach is first
 *   tomorrow, S3b); so is a kind skipped today, and one done as Do more;
 * - from the rest, exactly the ayahs held today are taken out (owner D-D, 2026-12-03): every ayah a done task or extra
 *   recited, every ayah of a skipped task, every ayah of a pending extra; and whatever progress no longer allows (review
 *   only over memorized ayahs, new lines only over ayahs not memorized). The rest of a passage stays (E4).
 *
 * Voluntary work (an extra, a logged session, Recite now) over planned ayahs satisfies them: the task shrinks, nothing
 * replaces it (no backfill). A basis that cannot be known (`null`: a recitation of the day kept no undo) falls back to
 * the older rule (`rebuildPlan`, passages touched today held out), as before this module.
 */
import { AYAH_LINES } from '@/data/quran';
import { pausedOn, pauseMinutes } from '@/lib/pause';
import { type Agenda, buildPlan, dayAllowance, NO_AGENDA, type PlanSettings, rebuildPlan, stillEligible, type Task, type TaskKind } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { keptTask } from '@/lib/stopped';
import { AyahState, dayKey } from '@/lib/strength';

export type DayBasis = { snapshot: Snapshot; agenda: Agenda };

const KIND_ORDER: TaskKind[] = ['old', 'recent', 'new', 'rescue'];

/**
 * Today's plan rebuilt from `previous` (today's plan as it stands) at `now`, with progress `snapshot` and `agenda` now.
 * `basis`: the day's basis (lib/rewind `dayBasis`); absent, progress and agenda now are taken as the basis (right when
 * nothing has been recited today); null, unknown: the older rule.
 */
export function rebuildDay(snapshot: Snapshot, settings: PlanSettings, now: number, previous: Task[], agenda: Agenda = NO_AGENDA, basis?: DayBasis | null): Task[] {
  if (basis === null) return rebuildPlan(snapshot, settings, now, previous, agenda);
  const base = basis ?? { snapshot, agenda };
  const today = dayKey(now);
  const skipped = agenda.skipped.day === today ? agenda.skipped.tasks : [];
  // The morning's plan: nothing recited, nothing skipped; the day's "Today only", lighter day and attendance as now.
  const morningAgenda: Agenda = { ...base.agenda, skipped: { day: today, tasks: [] }, only: agenda.only, pause: agenda.pause, attendance: agenda.attendance };
  const morning = buildPlan(base.snapshot, settings, now, morningAgenda);

  const frozen = previous.filter((t) => t.done && !t.extra);
  // Pending extras as progress now allows them (E33); done ones are records.
  const extras = previous.filter((t) => t.extra).map((t) => stillEligible(t, snapshot)).filter((t): t is Task => t !== null);
  const closed = new Set<TaskKind>([
    ...frozen.map((t) => t.kind),
    ...skipped.map((t) => t.kind),
    // A kind done as Do more is not built again today; a logged session or Recite now closes nothing.
    ...extras.filter((t) => t.done && !t.logged && !t.chosen).map((t) => t.kind),
  ]);
  const held = new Uint8Array(snapshot.state.length + 1);
  for (const t of [...frozen, ...skipped, ...extras]) {
    if (!Array.isArray(t.ranges)) continue;
    for (const r of t.ranges) for (let id = Math.max(1, r.start); id <= r.end && id < held.length; id++) held[id] = 1;
  }
  const pending: Task[] = [];
  for (const task of morning) {
    if (closed.has(task.kind)) continue;
    const allowed = new Set<number>();
    for (const r of task.ranges) {
      for (let id = r.start; id <= r.end; id++) {
        if (held[id]) continue;
        const memorized = snapshot.state[id] === AyahState.Memorized;
        if (task.kind === 'new' ? !memorized : memorized) allowed.add(id);
      }
    }
    const kept = keptTask(task, allowed, snapshot);
    if (kept) pending.push(kept);
  }
  // The hard limit on what is planned (S11, E29): what was done today was paid for by an earlier basis (before an
  // edit, a check, a change of minutes), so done and pending together may ask more than the day allows. Then pending
  // work gives way in reverse precedence: the walk's run from its end (the walk then resumes at the first ayah cut),
  // then rescue; late material, checks and assigned review are never cut; recent review (the floor) and new lines never
  // grow. What is cut keeps its due day and is first tomorrow. One indivisible long ayah is the exception.
  fitLimit(pending, frozen, settings, agenda, today, snapshot);
  const all = [...frozen, ...pending];
  return [...KIND_ORDER.flatMap((kind) => all.filter((t) => t.kind === kind)), ...extras];
}

const minutesOf = (t: Task) => (typeof t.minutes === 'number' && Number.isFinite(t.minutes) && t.minutes > 0 ? t.minutes : 0);

/**
 * Trims `pending` in place until done and pending planned minutes are within the day's hard limit, in reverse precedence
 * (PLAN §7.3): first the walk's run from its end (the walk then continues from the first ayah cut, as a stop early
 * inside the run does: lib/stopped), then rescue. Late material, by-heart checks, assigned review, recent review and new
 * lines are never cut: late material may use the whole day (it is paid first), and what is left over the limit stays.
 * Exported for its tests.
 */
export function fitLimit(pending: Task[], frozen: Task[], settings: PlanSettings, agenda: Agenda, today: string, snapshot: Snapshot): void {
  const budget = pausedOn(agenda.pause, today) ? pauseMinutes(settings.minutes) : settings.minutes;
  const long = [...frozen, ...pending].filter((t) => t.longAyah || t.part).reduce((m, t) => Math.max(m, minutesOf(t)), 0);
  const limit = budget + dayAllowance(budget) + long;
  let over = [...frozen, ...pending].reduce((m, t) => m + minutesOf(t), 0) - limit;
  if (over <= 1e-9) return;
  const oldAt = pending.findIndex((t) => t.kind === 'old');
  if (oldAt >= 0) {
    const task = pending[oldAt];
    const cut = trimRun(task, over, snapshot);
    if (cut !== task) {
      over -= minutesOf(task) - (cut ? minutesOf(cut) : 0);
      if (cut) pending[oldAt] = cut;
      else pending.splice(oldAt, 1);
    }
  }
  if (over <= 1e-9) return;
  const rescueAt = pending.findIndex((t) => t.kind === 'rescue');
  if (rescueAt < 0) return;
  const task = pending[rescueAt];
  const keep = minutesOf(task) - over;
  const cut = keep > 1e-9 ? prefixWithin(task, keep, snapshot) : null;
  if (cut) pending[rescueAt] = cut;
  else pending.splice(rescueAt, 1);
}

/** Every ayah of the ranges once, in their order. */
const idsOf = (ranges: { start: number; end: number }[]): number[] => {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const r of ranges) {
    for (let id = r.start; id <= r.end; id++) {
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
  }
  return out;
};

/**
 * Old review with the tail of its walk's run cut by `over` minutes, in reverse precedence: first the walk's own ayahs from
 * the end (what was joined to the run for another reason is passed over, never cut with them), then a rescue joined to
 * the run from its end; never a late, returned, check or assigned part joined to it. The task itself when nothing can be
 * cut, null when nothing is left. `resume` becomes the first of the walk's own ayahs cut (never inside a joined part).
 */
function trimRun(task: Task, over: number, snapshot: Snapshot): Task | null {
  const run = task.pieces?.find((p) => p.role === 'run');
  if (!run) return task;
  const all = idsOf(task.pieces!.flatMap((p) => p.ranges));
  const lines = all.reduce((m, id) => m + AYAH_LINES[id], 0);
  if (!lines) return task;
  const perLine = minutesOf(task) / lines;
  const joined = new Set(idsOf((run.joined ?? []).flatMap((j) => j.ranges)));
  const rescued = new Set(idsOf((run.joined ?? []).filter((j) => j.role === 'rescue').flatMap((j) => j.ranges)));
  const order = idsOf(run.ranges);
  // Ayahs of other pieces stay whatever happens (a run and a pulled piece never share an ayah, but be sure).
  const elsewhere = new Set(idsOf(task.pieces!.filter((p) => p !== run).flatMap((p) => p.ranges)));
  const cutIds = new Set<number>();
  let freed = 0;
  let resume: number | undefined;
  const cutFrom = (may: (id: number) => boolean) => {
    for (let k = order.length - 1; k >= 0 && freed < over - 1e-9; k--) {
      const id = order[k];
      if (cutIds.has(id) || elsewhere.has(id) || !may(id)) continue;
      freed += AYAH_LINES[id] * perLine;
      cutIds.add(id);
    }
  };
  // The walk's own ayahs first; it resumes at the first of them cut.
  cutFrom((id) => !joined.has(id));
  const own = order.filter((id) => !joined.has(id) && cutIds.has(id));
  if (own.length) resume = own[0];
  // Then rescue read with the run.
  cutFrom((id) => rescued.has(id));
  if (!cutIds.size) return task;
  const kept = new Set(all.filter((id) => !cutIds.has(id)));
  const out = keptTask(task, kept, snapshot, resume ?? task.resume);
  if (!out) return null;
  // Flags of late material no longer said once none of it is left (keptTask keeps `overdue` only with a late piece).
  const stillLate = !!out.overdue || (out.pieces ?? []).some((p) => (p.joined ?? []).some((j) => j.role === 'overdue'));
  if (!stillLate && (out.catchUp || out.holdsNew)) {
    const { catchUp: _c, holdsNew: _h, holdsRelearn: _r, ...rest } = out;
    return rest;
  }
  return out;
}

/** The task cut, in its reading order, to the longest beginning costing at most `minutes` (null when none fits). */
function prefixWithin(task: Task, minutes: number, snapshot: Snapshot): Task | null {
  const order = task.ranges.flatMap((r) => Array.from({ length: r.end - r.start + 1 }, (_, k) => r.start + k));
  const total = order.reduce((m, id) => m + AYAH_LINES[id], 0);
  if (!total) return null;
  const perLine = minutesOf(task) / total;
  const kept = new Set<number>();
  let used = 0;
  for (const id of order) {
    if (used + AYAH_LINES[id] * perLine > minutes + 1e-9) break;
    used += AYAH_LINES[id] * perLine;
    kept.add(id);
  }
  return kept.size ? keptTask(task, kept, snapshot) : null;
}

