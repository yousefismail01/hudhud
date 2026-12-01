/**
 * The mushaf and the hifz plan together (app/mushaf.tsx): what the ayah sheet says about an ayah's hifz and
 * what it offers, and which of today's tasks a page holds. Pure: everything is read from the plan's own
 * answers (the snapshot, `passageOutlook`, today's tasks), never worked out again.
 */
import { ayahRef, type AyahRange, passageOfAyah, passageRange } from '@/data/quran';
import { isDueOn, type PassageOutlook, type Task } from '@/lib/plan';
import { type Snapshot } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween } from '@/lib/strength';
import { passageNode } from '@/ui/nodes';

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
  /** The section the ayah is in (what Mark memorized and Log a review act on). */
  section: AyahRange;
  /** Today's pending task it is in. */
  task: Task | null;
};

export function ayahHifz(snapshot: Snapshot, ayah: number, now: number, outlook: ReadonlyMap<number, PassageOutlook>, plan: readonly Task[]): AyahHifz {
  const passage = passageOfAyah(ayah);
  const section = passageRange(passage);
  const task = taskOfAyah(plan, ayah);
  const state = snapshot.state[ayah];
  const base = { section, task, notStarted: state === AyahState.NotStarted };
  if (task) return { ...base, line: `In today's ${KIND_WORD[task.kind]}`, tone: task.kind === 'new' ? 'gold' : task.kind === 'rescue' ? 'coral' : 'emerald' };
  if (state === AyahState.NotStarted) return { ...base, line: 'Not memorized yet', tone: 'muted' };
  if (state === AyahState.Memorizing) return { ...base, line: 'Being memorized', tone: 'gold' };
  const o = outlook.get(passage);
  if (o?.byHeart) return { ...base, line: 'Known by heart', tone: 'emerald' };
  const node = passageNode(snapshot, passage, now, o);
  if (node === 'slipping') return { ...base, line: 'Slipping', tone: 'coral' };
  const tone = node === 'shaky' ? 'sand' : 'emerald';
  if (!o || !o.dueAt) return { ...base, line: 'Memorized', tone };
  if (isDueOn(o.dueDay, now)) return { ...base, line: 'Memorized, due for review', tone };
  const days = calendarDaysBetween(now, o.dueAt);
  return { ...base, line: `Memorized, back ${days <= 1 ? 'tomorrow' : `in ${days} days`}`, tone };
}

/** The surah an ayah is in, by number (what Memorize next pins). */
export const surahOfAyahN = (ayah: number) => ayahRef(ayah).surah.n;
