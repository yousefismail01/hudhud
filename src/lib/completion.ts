/**
 * What a completion is bound to (docs/quality/engine-audit/PLAN.md §7.6): the task Recite **showed**, not whatever
 * task carries its id when the save arrives. A task id alone is not enough: today's plan may be rebuilt while Recite
 * is open (a check, an assignment, an edit, the foreground), giving the id other coverage, and extra ids are reused
 * (`nextExtraId` takes the lowest free one). So a completion carries the shown task's fingerprint: its credited day,
 * id, kind, coverage, long-ayah part and walk position. The done record keeps it (`Task.fp`).
 *
 * `resolveCompletion` decides, purely, what a submission does against the credited day's plan:
 * - same id done with the same fingerprint (or a done record saved before fingerprints): `already`, nothing written;
 * - same id pending with the same fingerprint: credit it in place (the common path);
 * - a planned kind (`old`, `recent`, `rescue`, `new`) pending under the id with other coverage: credit what was
 *   shown in place of the live task (`replace`): the kind closes for the day and the rest of the day is rebuilt
 *   around it, so nothing recited is lost and nothing unrelated is overwritten;
 * - an extra changed, removed or reused, a planned id dropped from the plan, or the id done with another
 *   fingerprint: credited as a **new** extra (`extra`) under a fresh id, never replacing a task.
 * A long ayah's part is refused (`stale`) when the record has moved on; the screen offers the next part.
 */
import type { Task } from '@/lib/plan';
import { cover } from '@/lib/coverage';

/** The fingerprint of a task as shown on `day`. Two tasks share it exactly when a recitation of one is a recitation of the other. */
export function fingerprintOf(task: Pick<Task, 'id' | 'kind' | 'ranges' | 'part' | 'resume' | 'relearn'>, day: string): string {
  const ranges = cover(task.ranges)
    .map((r) => (r.start === r.end ? `${r.start}` : `${r.start}-${r.end}`))
    .join(',');
  const part = task.part ? `${task.part.ayah}:${task.part.index}/${task.part.of}` : '';
  return [day, task.id, task.kind, task.relearn ? 'r' : '', ranges, part, task.resume ?? ''].join('|');
}

export type Resolution =
  | { kind: 'credit'; live: Task }
  | { kind: 'replace'; live: Task }
  | { kind: 'extra' }
  | { kind: 'already' }
  | { kind: 'stale'; reason: 'part' };

const PLANNED = new Set(['old', 'recent', 'rescue', 'new']);

/**
 * What a submission of `shown` (fingerprint `fp`) does against the credited day's `plan`. `longAyah` is the
 * agenda's long-ayah record now: a part whose turn has passed is refused.
 */
export function resolveCompletion(shown: Task, fp: string, plan: readonly Task[], longAyah: { ayah: number; done: number } | null): Resolution {
  // A done record submitted (a screen that opened on a task already saved, device check 2026-12-03), or this very task
  // already saved, under its own id or as an extra: never credited twice (C3).
  if (shown.done) return { kind: 'already' };
  if (plan.some((t) => t.done && t.fp === fp)) return { kind: 'already' };
  if (shown.part && shown.part.index > 1 && (!longAyah || longAyah.ayah !== shown.part.ayah || longAyah.done !== shown.part.index - 1)) return { kind: 'stale', reason: 'part' };
  if (shown.part && shown.part.index === 1 && longAyah && longAyah.ayah === shown.part.ayah && longAyah.done > 0) return { kind: 'stale', reason: 'part' };
  const live = plan.find((t) => t.id === shown.id);
  if (live?.done) return live.fp === undefined || live.fp === fp ? { kind: 'already' } : { kind: 'extra' };
  if (live && fingerprintOf(live, fp.slice(0, fp.indexOf('|'))) === fp) return { kind: 'credit', live };
  if (live && PLANNED.has(shown.id)) return { kind: 'replace', live };
  return { kind: 'extra' };
}

/** The one line Recite says when a completion wrote nothing (C2: never silent). `busy` says nothing: a save is under way. */
export function refusalLine(refused: 'busy' | 'already' | 'stale' | 'nothing' | 'gone'): string | null {
  switch (refused) {
    case 'busy':
      return null;
    case 'already':
      return 'Already saved.';
    case 'stale':
      return 'Not saved. Your progress changed while you were reciting.';
    case 'nothing':
      return 'Not saved. None of these ayahs can be counted now.';
    case 'gone':
      return 'Not saved. Today’s plan has changed.';
  }
}
