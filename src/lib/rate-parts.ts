/**
 * "Which parts?": after a recitation rated Shaky or Forgot, the parts of the
 * task the reciter can name as the shaky (or forgotten) ones, the rest counting
 * as Solid. A part is one passage (ruku') of the task, named by labels.ts. Pure.
 */
import { type AyahRange, passageOfAyah, passageRange } from '@/data/quran';
import { titleOfRanges } from '@/lib/labels';
import type { PartRating, Task } from '@/lib/plan';
import type { Confidence } from '@/lib/strength';

export type RatePart = { key: number; title: string; ranges: AyahRange[] };

/** The task's passages in mushaf order, each with the task's own ayahs in it and its name. */
export function partsOf(task: Pick<Task, 'ranges'>): RatePart[] {
  const byPassage = new Map<number, AyahRange[]>();
  for (const r of task.ranges) {
    for (let id = r.start; id <= r.end; ) {
      const passage = passageOfAyah(id);
      const end = Math.min(r.end, passageRange(passage).end);
      const list = byPassage.get(passage) ?? [];
      list.push({ start: id, end });
      byPassage.set(passage, list);
      id = end + 1;
    }
  }
  return [...byPassage.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([key, ranges]) => ({ key, ranges, title: titleOfRanges(ranges) }));
}

/** "Which parts?" is offered: the rating is Shaky or Forgot and the task is more than one passage (never a long ayah's day). */
export function offersParts(task: Pick<Task, 'ranges' | 'part'>, rating: Confidence | null): boolean {
  if (rating !== 'shaky' && rating !== 'weak') return false;
  if (task.part) return false;
  return partsOf(task).length > 1;
}

/**
 * What to record: the chosen parts at `rating`, the rest Solid. Every part chosen (or none) is
 * the whole task at `rating`, exactly as without the step.
 */
export function ratingsFor(parts: readonly RatePart[], chosen: ReadonlySet<number>, rating: Confidence): { rating: Confidence; parts: PartRating[] | null } {
  const picked = parts.filter((p) => chosen.has(p.key));
  if (picked.length === 0 || picked.length === parts.length) return { rating, parts: null };
  return { rating: 'solid', parts: [{ rating, ranges: picked.flatMap((p) => p.ranges) }] };
}
