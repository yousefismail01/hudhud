/**
 * Which path-node sprite stands for a stretch of the Quran, read from the
 * existing summaries and outlook (no new logic: it only names what they say).
 */
import { type AyahRange, pageRange, passageRange } from '@/data/quran';
import { juzOutline } from '@/lib/outline';
import type { PassageOutlook } from '@/lib/plan';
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

type Tiered = Pick<PassageOutlook, 'tier'> & { byHeart?: true };

function rangeNode(snapshot: Snapshot, range: AyahRange, now: number, outlook?: Tiered): PathNodeState {
  const found = summarize(snapshot, range, now);
  if (found.memorized === 0 && found.memorizing === 0) return 'locked';
  if (found.memorized < found.total) return 'memorizing';
  const level = confidenceOf(found.strength);
  if (level === 'weak') return 'slipping';
  if (level === 'shaky') return 'shaky';
  return outlook && (outlook.tier === 'settled' || outlook.tier === 'firm') ? 'settled' : 'solid';
}

/** A passage: nothing kept is locked; partly kept is memorizing; then by strength, with settled for resting firm ones. */
export function passageNode(snapshot: Snapshot, passage: number, now: number, outlook?: Tiered): PathNodeState {
  return rangeNode(snapshot, passageRange(passage), now, outlook);
}

/** Interim, for the juz screen until it is drawn by passage: the same states for a Madinah page. */
export function pageNode(snapshot: Snapshot, page: number, now: number, outlook?: Tiered): PathNodeState {
  return rangeNode(snapshot, pageRange(page), now, outlook);
}

export type JuzSummary = { juz: number; state: PathNodeState; kept: number; total: number; slipping: number };

/** A juz: complete ends in the podium; otherwise its weakest kept passage decides, and untouched is locked. */
export function juzNode(snapshot: Snapshot, juz: number, now: number): JuzSummary {
  const passages = juzOutline(juz).flatMap((h) => h.quarters.flatMap((q) => q.passages));
  let kept = 0;
  let full = 0;
  let slipping = 0;
  let shaky = 0;
  for (const { range } of passages) {
    const found = summarize(snapshot, range, now);
    if (found.memorized === 0) continue;
    kept++;
    if (found.memorized === found.total) full++;
    const level = confidenceOf(found.strength);
    if (level === 'weak') slipping++;
    else if (level === 'shaky') shaky++;
  }
  const total = passages.length;
  const state: PathNodeState =
    kept === 0 ? 'locked' : slipping > 0 ? 'slipping' : full === total ? 'juzComplete' : shaky > kept / 2 ? 'shaky' : 'memorizing';
  return { juz, state, kept, total, slipping };
}
