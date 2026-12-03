/**
 * "Stopped early?": a task recited only in part, credited for the part done. Pure.
 *
 * The model is a prefix. The reciter stopped somewhere: everything before the stop, in the order
 * the task is recited, was done, and nothing after it. That order is
 *   - old review: its `pieces` in order (the walk's run first, then what was pulled forward), each
 *     piece's ayahs in its own order (a run that wraps lists the end of the mushaf first);
 *   - any other task: its `ranges` in order (relearning with `then` already holds the relearning
 *     first, then the new lines).
 * At least one stop point is done: doing nothing is "Not today", which exists already.
 *
 * Where one can say they stopped (`stopPoints`): after any ayah of new work (new lines, relearning,
 * trying again), after any passage (ruku') of review (old, recent, rescue), as the rest of the app
 * counts review. Each is named through lib/labels. Not offered (`offersStop`) on a long ayah's day
 * (`task.part`: already one day's share of one ayah) or on a task of a single stop point.
 *
 * `stoppedTask` is the task trimmed to what was done, and from there the recitation is an ordinary
 * one (`applyRecitation` over the trimmed task): its ranges, pieces (cut or dropped), `then`, title
 * and subtitle are those of the part done; its minutes and noor are scaled by the share of lines
 * done (`AYAH_LINES`). Old review's `resume`: a stop inside the walk's run continues the walk from
 * the ayah after the stop; a stop in a piece pulled forward, the run being finished, leaves it as
 * it was. So nothing else needs new rules:
 *   - new lines not done stay NotStarted and are the first new lines tomorrow (`learningOrder`);
 *     `rebuildPlan` builds no second task of a kind completed today; Do more works as before;
 *   - review passages not done were not reviewed: they stay due (or late) and come back by the
 *     ordinary schedule; old review's walk resumes at the stop;
 *   - the pace sample is the trimmed task's (`sampleOf` over its ranges), noor what it earns, and
 *     any recitation keeps the streak;
 *   - the saved done task is the trimmed one, with its own undo data, so deleting the entry
 *     (lib/rewind) restores exactly, and the plan keeps it as a frozen record like any other.
 */
import { AYAH_LINES, type AyahRange, passageOfAyah, TOTAL_AYAHS } from '@/data/quran';
import { ayahsCount, mergeRanges, sectionsCount, titleOf, titleOfRanges } from '@/lib/labels';
import { oldTitle, type PieceJoin, portionTitle, runTitle, type Task, type TaskPiece, thenTail } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { AyahState } from '@/lib/strength';

/** One place a reciter can say they stopped: after ayah `upTo`, `count` units (ayahs or sections) in. */
export type StopPoint = { upTo: number; title: string; count: number };

/** New work stops after any ayah; review after any passage. */
export const stopsByAyah = (task: Pick<Task, 'kind'>): boolean => task.kind === 'new';

/** The task's ranges in the order it is recited (see the doc comment). */
function rangesInOrder(task: Pick<Task, 'kind' | 'ranges' | 'pieces'>): AyahRange[] {
  return task.kind === 'old' && task.pieces?.length ? task.pieces.flatMap((p) => p.ranges) : task.ranges;
}

/** Every ayah of the ranges once, in order. */
function idsOf(ranges: AyahRange[]): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  for (const { start, end } of ranges) {
    for (let id = start; id <= end; id++) {
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/** Each range cut to the ayahs in `kept`, in order: a range wholly kept stays as it was. */
function keepRanges(ranges: AyahRange[], kept: ReadonlySet<number>): AyahRange[] {
  const out: AyahRange[] = [];
  for (const { start, end } of ranges) {
    let from = 0;
    for (let id = start; id <= end + 1; id++) {
      const inside = id <= end && kept.has(id);
      if (inside && !from) from = id;
      else if (!inside && from) {
        out.push({ start: from, end: id - 1 });
        from = 0;
      }
    }
  }
  return out;
}

function linesIn(ranges: AyahRange[]): number {
  let lines = 0;
  for (const { start, end } of ranges) for (let id = start; id <= end; id++) lines += AYAH_LINES[id];
  return lines;
}

const sameRanges = (a: AyahRange[], b: AyahRange[]) => a.length === b.length && a.every((r, i) => r.start === b[i].start && r.end === b[i].end);

/**
 * Where the reciter can say they stopped, in recitation order; the last is the whole task.
 * New work: after each ayah ("Al-Mulk 3"). Review: after each passage, named by its ayahs in the task.
 */
export function stopPoints(task: Pick<Task, 'kind' | 'ranges' | 'pieces'>): StopPoint[] {
  const ids = idsOf(rangesInOrder(task));
  if (stopsByAyah(task)) return ids.map((id, i) => ({ upTo: id, title: titleOf({ start: id, end: id }), count: i + 1 }));
  const out: StopPoint[] = [];
  let group: number[] = [];
  const close = () => {
    if (!group.length) return;
    const ranges = keepRanges([{ start: group[0], end: group[group.length - 1] }], new Set(group));
    out.push({ upTo: group[group.length - 1], title: titleOfRanges(ranges), count: out.length + 1 });
    group = [];
  };
  for (const id of ids) {
    const last = group[group.length - 1];
    // A passage is one stop however its ayahs lie; a run that wraps begins a new one where it goes back.
    if (last !== undefined && (passageOfAyah(id) !== passageOfAyah(last) || id < last)) close();
    group.push(id);
  }
  close();
  return out;
}

/** "Stopped early?" is offered: not a long ayah's day, not done, and more than one place to stop. */
export function offersStop(task: Pick<Task, 'kind' | 'ranges' | 'pieces' | 'part' | 'done'>): boolean {
  if (task.part || task.done) return false;
  return stopPoints(task).length > 1;
}

/** A piece cut to the kept ayahs, renamed and costed for what is left; null when none of it is kept. */
function cutPiece(piece: TaskPiece, kept: ReadonlySet<number>): TaskPiece | null {
  const ranges = keepRanges(piece.ranges, kept);
  if (!ranges.length) return null;
  if (sameRanges(ranges, piece.ranges)) return piece;
  const { joined, continues: _continues, ...rest } = piece;
  const joins = (joined ?? []).flatMap((j): PieceJoin[] => {
    const r = keepRanges(j.ranges, kept);
    return r.length ? [{ ...j, ranges: r }] : [];
  });
  // Ends part-way through a section when the piece read more of the last kept ayah's passage after it.
  const lastKept = ranges[ranges.length - 1].end;
  const passage = passageOfAyah(lastKept);
  const more = idsOf(piece.ranges).some((id) => !kept.has(id) && passageOfAyah(id) === passage);
  return {
    ...rest,
    title: piece.role === 'returned' || piece.role === 'check' || piece.role === 'assigned' ? titleOfRanges(ranges) : runTitle(ranges),
    ranges,
    minutes: (piece.minutes * linesIn(ranges)) / Math.max(linesIn(piece.ranges), Number.MIN_VALUE),
    ...(more ? { continues: true } : {}),
    ...(joins.length ? { joined: joins } : {}),
  };
}

/**
 * The task trimmed to what was recited, up to and including stop point `upTo` (an ayah id from
 * `stopPoints`): the task itself when that is all of it, null when `upTo` is not a stop point or
 * the task offers none (a long ayah's day). `snapshot`, when given, says whether new lines kept
 * are still lines tried before (`retry`).
 */
export function stoppedTask(task: Task, upTo: number, snapshot?: Snapshot): Task | null {
  if (task.part) return null;
  const points = stopPoints(task);
  const at = points.findIndex((p) => p.upTo === upTo);
  if (at < 0) return null;
  if (at === points.length - 1) return task;
  const order = idsOf(rangesInOrder(task));
  const kept = new Set(order.slice(0, order.indexOf(upTo) + 1));
  // The walk continues from the ayah after the stop when the stop is inside its run; else as planned.
  let resume = task.resume;
  if (task.kind === 'old' && task.pieces?.length && task.resume !== undefined) {
    const run = task.pieces[0].role === 'run' ? task.pieces[0] : null;
    const inRun = run && run.ranges.some((r) => r.start <= upTo && upTo <= r.end);
    const runDone = run && idsOf(run.ranges).every((id) => kept.has(id));
    resume = inRun && !runDone ? (upTo + 1 > TOTAL_AYAHS ? 1 : upTo + 1) : task.resume;
  }
  return keptTask(task, kept, snapshot, resume, at + 1);
}

/**
 * The task cut to the ayahs in `kept`, in its own order: itself when all of it is kept, null when none is. What the
 * whole said that no longer holds of the part kept is left out and set again from it (pieces, titles, minutes and
 * Noor in proportion, flags of the pieces kept, relearning and the new lines after it). `resume` is the walk's place
 * afterwards (default: as planned); `sections` the count said for review (default: the passages kept). Used to stop
 * early (`stoppedTask`) and to hold out of a rebuilt day exactly what was recited, skipped or set aside (lib/rebuild).
 */
export function keptTask(task: Task, kept: ReadonlySet<number>, snapshot?: Snapshot, resume = task.resume, sections?: number): Task | null {
  const order = idsOf(rangesInOrder(task));
  const count = order.filter((id) => kept.has(id)).length;
  if (count === order.length) return task;
  if (!count) return null;
  if (task.part) return null;
  const at = (sections ?? new Set(order.filter((id) => kept.has(id)).map(passageOfAyah)).size) - 1;
  const allLines = linesIn(task.ranges);
  let keptLines = 0;
  for (const id of order) if (kept.has(id)) keptLines += AYAH_LINES[id];
  const share = allLines > 0 ? keptLines / allLines : count / order.length;

  // Everything the full task said that no longer holds of the part done is left out, then set again from it.
  const {
    pieces: _pieces,
    then: _then,
    overdue: _overdue,
    heartCheck: _heartCheck,
    returnedEarly: _returnedEarly,
    retry: _retry,
    ...base
  } = task;
  const out: Task = {
    ...base,
    ranges: [],
    noor: Math.max(1, Math.round(task.noor * share)),
    ...(task.minutes !== undefined ? { minutes: task.minutes * share } : {}),
  };

  if (task.kind === 'old' && task.pieces?.length) {
    const pieces = task.pieces.map((p) => cutPiece(p, kept)).filter((p): p is TaskPiece => p !== null);
    out.pieces = pieces;
    out.ranges = mergeRanges(pieces.flatMap((p) => p.ranges));
    out.title = oldTitle(pieces);
    // The flags the pieces carry, of the pieces kept.
    const roles = pieces.flatMap((p) => [p.role, ...(p.joined ?? []).map((j) => j.role)]);
    if (task.overdue && roles.includes('overdue')) out.overdue = true;
    if (task.heartCheck && roles.includes('check')) out.heartCheck = true;
    if (task.assigned && !roles.includes('assigned')) delete out.assigned;
    const back = pieces.flatMap((p) => [
      ...(p.role === 'returned' && p.reason ? [{ title: p.title, reason: p.reason }] : []),
      ...(p.joined ?? []).filter((j) => j.role === 'returned' && j.reason).map((j) => ({ title: titleOfRanges(j.ranges), reason: j.reason! })),
    ]);
    if (task.returnedEarly && back.length) out.returnedEarly = back;
    if (resume !== undefined) out.resume = resume;
    out.subtitle = sectionsCount(at + 1);
    return out;
  }

  out.ranges = keepRanges(task.ranges, kept);
  if (task.kind !== 'new') {
    out.title = titleOfRanges(out.ranges);
    out.subtitle = sectionsCount(at + 1);
    return out;
  }
  // New work: relearning first, then the new lines after it (`then`) when the stop reached them.
  if (task.then) {
    const thenIds = new Set(idsOf(task.then.ranges));
    const own = keepRanges(out.ranges, new Set([...kept].filter((id) => !thenIds.has(id))));
    const after = keepRanges(task.then.ranges, kept);
    if (after.length && !own.length) {
      // Only the new lines are left (a rebuild held out the relearning): a task of new lines, no longer relearning.
      out.title = portionTitle(after);
      delete out.relearn;
    } else if (after.length) {
      const then = { title: portionTitle(after), ranges: after, minutes: (task.then.minutes * linesIn(after)) / Math.max(linesIn(task.then.ranges), Number.MIN_VALUE) };
      out.then = then;
      out.title = `${portionTitle(own)}, then ${thenTail(own, then)}`;
    } else out.title = portionTitle(own);
  } else out.title = portionTitle(out.ranges);
  out.subtitle = ayahsCount(out.ranges);
  const tried = snapshot
    ? !task.relearn && [...kept].some((id) => snapshot.state[id] === AyahState.NotStarted && snapshot.reviewedAt[id] > 0)
    : !!task.retry;
  if (tried) out.retry = true;
  return out;
}

/** The recite screen's words for stopping early. */
export const STOP_WORDS = {
  ask: 'Stopped early?',
  where: 'Where did you stop?',
} as const;

/** A stop point as a choice: "Up to Al-Mulk 3" for new work; review's passages by name. */
export function stopLabel(task: Pick<Task, 'kind'>, point: StopPoint): string {
  return stopsByAyah(task) ? `Up to ${point.title}` : point.title;
}

/** What will be credited: "Counts 2 of 5 ayahs", "Counts 1 of 4 sections"; null when `upTo` is not a stop point. */
export function stopSummary(task: Pick<Task, 'kind' | 'ranges' | 'pieces'>, upTo: number): string | null {
  const points = stopPoints(task);
  const point = points.find((p) => p.upTo === upTo);
  if (!point) return null;
  const unit = stopsByAyah(task) ? 'ayahs' : 'sections';
  return `Counts ${point.count} of ${points.length} ${unit}`;
}
