/**
 * Which path-node sprite stands for a stretch of the Quran, read from the
 * existing summaries and outlook (no new logic: it only names what they say).
 */
import { type Layout, REFERENCE } from '@/data/mushafs';
import type { PageOutlook } from '@/lib/plan';
import { summarize, type Snapshot } from '@/lib/snapshot';
import { confidenceOf } from '@/lib/strength';
import type { PathNodeState } from '@/ui/path-node';

export const NODE_WORD: Record<PathNodeState, string> = {
  locked: 'not started',
  current: 'up next',
  memorizing: 'being memorized',
  solid: 'solid',
  shaky: 'shaky',
  slipping: 'slipping',
  settled: 'settled',
  juzComplete: 'juz complete',
};

/** A page of `layout`: nothing kept is locked; partly kept is memorizing; then by strength, with settled for resting firm pages. */
export function pageNode(
  snapshot: Snapshot,
  page: number,
  now: number,
  outlook?: PageOutlook,
  layout: Layout = REFERENCE,
): PathNodeState {
  const found = summarize(snapshot, layout.pageRange(page), now);
  if (found.memorized === 0 && found.memorizing === 0) return 'locked';
  if (found.memorized < found.total) return 'memorizing';
  const level = confidenceOf(found.strength);
  if (level === 'weak') return 'slipping';
  if (level === 'shaky') return 'shaky';
  return outlook && (outlook.tier === 'settled' || outlook.tier === 'firm') ? 'settled' : 'solid';
}

export type JuzSummary = { juz: number; state: PathNodeState; kept: number; total: number; slipping: number };

/** A juz: complete ends in the podium; otherwise its weakest kept page decides, and untouched is locked. */
export function juzNode(snapshot: Snapshot, juz: number, now: number, layout: Layout = REFERENCE): JuzSummary {
  const pages = layout.juzPages[juz - 1];
  let kept = 0;
  let full = 0;
  let slipping = 0;
  let shaky = 0;
  for (const page of pages) {
    const found = summarize(snapshot, layout.pageRange(page), now);
    if (found.memorized === 0) continue;
    kept++;
    if (found.memorized === found.total) full++;
    const level = confidenceOf(found.strength);
    if (level === 'weak') slipping++;
    else if (level === 'shaky') shaky++;
  }
  const total = pages.length;
  const state: PathNodeState =
    kept === 0 ? 'locked' : slipping > 0 ? 'slipping' : full === total ? 'juzComplete' : shaky > kept / 2 ? 'shaky' : 'memorizing';
  return { juz, state, kept, total, slipping };
}
