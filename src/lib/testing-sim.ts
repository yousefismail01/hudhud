/** Test-only: runs the plan day by day as the store would, with ratings and skips chosen by a pattern. */
import { juzRange, passageOfAyah, TOTAL_AYAHS } from '@/data/quran';
import { settleAgenda, skipTask } from '@/lib/agenda';
import { expectedRating } from '@/lib/forecast';
import {
  type Agenda,
  buildPlan,
  deadlineDays,
  isDueOn,
  NO_AGENDA,
  passageOutlook,
  type PassageOutlook,
  type PlanSettings,
  type Task,
} from '@/lib/plan';
import { applyRecitation } from '@/lib/recitation';
import { type Snapshot } from '@/lib/snapshot';
import { AyahState, type Confidence, calendarDaysBetween, dayKey, shiftDay } from '@/lib/strength';
import { NOW, snapshotOf } from '@/lib/testing';

export const noonOf = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12).getTime();
};

/** A fixed pseudo-random number in [0, 1) for each n. */
export function hash(n: number): number {
  let x = (n * 2654435761) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 1274126177) >>> 0;
  return (x % 1000) / 1000;
}

/** Juz `from` to `to` memorized at `strength`, the first reviewed today and the last `span` days ago. */
export function spread(from: number, to: number, strength: number, span: number): Snapshot {
  const parts = [];
  for (let j = from; j <= to; j++) parts.push({ ranges: [juzRange(j)], strength, reviewedDaysAgo: Math.round(((j - from) / Math.max(1, to - from)) * span) });
  return snapshotOf(parts);
}

/** solid: every task solid. mixed: 70% solid, 20% shaky, 10% forgot. skips: mixed, and a quarter of tasks skipped. expected: as the forecast assumes. */
export type Pattern = 'solid' | 'mixed' | 'skips' | 'expected';

export type SimDay = {
  day: number;
  key: string;
  time: number;
  /** The plan as built, before any skip. */
  plan: Task[];
  /** The agenda it was built with (settled for the day). */
  agenda: Agenda;
  /** Progress the plan was built from. */
  before: Snapshot;
  outlook: Map<number, PassageOutlook>;
  skipped: Task[];
};

export function simulate(opts: {
  start: Snapshot;
  settings: PlanSettings;
  days: number;
  pattern: Pattern;
  agenda?: Agenda;
  now?: number;
  /** Called with each day before it is recited. */
  onDay?: (day: SimDay) => void;
  /** Change the agenda before the day is planned (set asides, bring back). */
  edit?: (agenda: Agenda, day: number, snapshot: Snapshot, time: number) => Agenda;
}): { snapshot: Snapshot; agenda: Agenda } {
  let snapshot = opts.start;
  let agenda = opts.agenda ?? NO_AGENDA;
  const start = dayKey(opts.now ?? NOW);
  for (let i = 0; i < opts.days; i++) {
    const key = shiftDay(start, i);
    const time = noonOf(key);
    if (opts.edit) agenda = opts.edit(agenda, i, snapshot, time);
    agenda = settleAgenda(agenda, snapshot, opts.settings, time).agenda;
    const plan = buildPlan(snapshot, opts.settings, time, agenda);
    let todo = plan;
    const skipped: Task[] = [];
    if (opts.pattern === 'skips') {
      for (const [k, task] of plan.entries()) {
        if (hash(i * 11 + k) < 0.25) {
          const next = skipTask(agenda, todo, task.id, time)!;
          agenda = next.agenda;
          todo = next.plan;
          skipped.push(task);
        }
      }
    }
    opts.onDay?.({ day: i, key, time, plan, agenda, before: snapshot, outlook: new Map(passageOutlook(snapshot, opts.settings, time, agenda).map((p) => [p.passage, p])), skipped });
    for (const [k, task] of todo.entries()) {
      const h = hash(i * 7 + k);
      const rating: Confidence =
        opts.pattern === 'expected'
          ? expectedRating(snapshot, task, time)
          : opts.pattern === 'solid' || task.kind === 'new'
            ? 'solid'
            : h < 0.7
              ? 'solid'
              : h < 0.9
                ? 'shaky'
                : 'weak';
      const done = applyRecitation({ snapshot, task, rating, time, startedAt: 0, day: key, settings: opts.settings, log: [] });
      snapshot = done.after;
      if (done.walk !== null) agenda = { ...agenda, walk: done.walk };
    }
  }
  return { snapshot, agenda };
}

/** Review ayahs set aside on the day of `time`. */
export function asideMask(agenda: Agenda, time: number, purpose: 'review' | 'memorize' = 'review'): Uint8Array {
  const mask = new Uint8Array(TOTAL_AYAHS + 2);
  const today = dayKey(time);
  for (const a of agenda.asides) if (a.purpose === purpose && (a.until === null || today < a.until)) mask.fill(1, a.range.start, a.range.end + 1);
  return mask;
}

/**
 * True when ayah `id` is one the walk may step over on this day: not memorized,
 * set aside, recent, resting, or taken by a pulled-forward piece.
 */
export function walkMaySkip(d: SimDay, id: number, pulled: ReadonlySet<number>, mask: Uint8Array): boolean {
  if (d.before.state[id] !== AyahState.Memorized || mask[id] || pulled.has(id)) return true;
  const o = d.outlook.get(passageOfAyah(id));
  if (!o) return true;
  return o.tier === 'recent' || ((o.tier === 'firm' || o.tier === 'settled') && !isDueOn(o.dueDay, d.time));
}

/** Calendar days since ayah `id` was reviewed, against the deadline for its passage's tier. */
export function lateness(d: SimDay, snapshot: Snapshot, id: number, time: number): number {
  const o = d.outlook.get(passageOfAyah(id));
  const deadline = o ? deadlineDays(o.tier) : 60;
  return calendarDaysBetween(snapshot.reviewedAt[id], time) - deadline;
}
