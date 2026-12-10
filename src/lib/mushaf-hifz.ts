/**
 * The mushaf and the hifz plan together (app/mushaf.tsx): what the ayah sheet says about an ayah's hifz and
 * what it offers, and which of today's tasks a page holds. Pure: everything is read from the plan's own
 * answers (the snapshot, `passageOutlook`, today's tasks), never worked out again.
 */
import { type AyahRange, passageOfAyah, passageRange } from '@/data/quran';
import type { PassageStanding } from '@/lib/health';
import { isDueOn, outlookAt, type PassageOutlook, type Task } from '@/lib/plan';
import { type Snapshot } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween } from '@/lib/strength';
import { passageNode, rowNode } from '@/ui/nodes';

/** What a task is called in one word, as Today names it. */
const KIND_WORD: Record<Task['kind'], string> = { old: 'old review', recent: 'recent review', new: 'new lines', rescue: 'rescue' };

const holds = (ranges: readonly AyahRange[], ayah: number) => ranges.some((r) => ayah >= r.start && ayah <= r.end);

/** Today's pending task an ayah is in, if any (the first in the plan's order). */
export function taskOfAyah(plan: readonly Task[], ayah: number): Task | null {
  return plan.find((t) => !t.done && holds(t.ranges, ayah)) ?? null;
}

/** Today's pending tasks with an ayah on a page (`range`: the page's ayahs). */
export function tasksOnPage(plan: readonly Task[], range: AyahRange): Task[] {
  return plan.filter((t) => !t.done && t.ranges.some((r) => r.start <= range.end && r.end >= range.start));
}

export type AyahHifz = {
  /** One short line: where the ayah stands. */
  line: string;
  tone: 'emerald' | 'sand' | 'coral' | 'gold' | 'muted';
  /** Not started: it can be put first in Up next, or marked memorized. */
  notStarted: boolean;
  /** The section the ayah is in (what Mark memorized and Log a session act on). */
  section: AyahRange;
  /** Today's pending task it is in. */
  task: Task | null;
};

/**
 * `outlook`: the plan's outlook rows in mushaf order (`passageOutlook`), so the ayah is read by its own row (its stretch's,
 * when its passage is surveyed by stretches, plan E8); or each passage as one section (lib/health `standingsOf`), read
 * as the juz path reads it: its weakest stretch's tone, and back when its first stretch is.
 */
export function ayahHifz(snapshot: Snapshot, ayah: number, now: number, outlook: ReadonlyMap<number, PassageStanding> | readonly PassageOutlook[], plan: readonly Task[]): AyahHifz {
  const passage = passageOfAyah(ayah);
  const section = passageRange(passage);
  const task = taskOfAyah(plan, ayah);
  const state = snapshot.state[ayah];
  const base = { section, task, notStarted: state === AyahState.NotStarted };
  if (task) return { ...base, line: `In today's ${KIND_WORD[task.kind]}`, tone: task.kind === 'new' ? 'gold' : task.kind === 'rescue' ? 'coral' : 'emerald' };
  if (state === AyahState.NotStarted) return { ...base, line: 'Not memorized yet', tone: 'muted' };
  if (state === AyahState.Memorizing) return { ...base, line: 'Being memorized', tone: 'gold' };
  const own = Array.isArray(outlook);
  const standing = own ? undefined : (outlook as ReadonlyMap<number, PassageStanding>).get(passage);
  const o = own ? outlookAt(outlook as readonly PassageOutlook[], ayah) : standing?.due;
  if (o?.byHeart) return { ...base, line: 'Known by heart', tone: 'emerald' };
  // Its own row's stretch, tone included (of a passage surveyed by stretches, never the passage's mean: sixth review of
  // E8); a passage's standing from a map speaks for the passage.
  const node = own && o ? rowNode(snapshot, o, now) : passageNode(snapshot, passage, now, standing);
  if (node === 'slipping') return { ...base, line: 'Needs attention', tone: 'coral' };
  const tone = node === 'shaky' ? 'sand' : 'emerald';
  if (!o || !o.dueAt) return { ...base, line: 'Memorized', tone };
  if (isDueOn(o.dueDay, now)) return { ...base, line: 'Memorized, due for review', tone };
  const days = calendarDaysBetween(now, o.dueAt);
  return { ...base, line: `Memorized, back ${days <= 1 ? 'tomorrow' : `in ${days} days`}`, tone };
}
