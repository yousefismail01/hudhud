/**
 * Which path-node sprite stands for a stretch of the Quran, read from the
 * existing summaries and outlook (no new logic: it only names what they say).
 */
import { type AyahRange, passageRange } from '@/data/quran';
import { attentionIn } from '@/lib/health';
import type { PassageOutlook } from '@/lib/plan';
import { summarize, type Snapshot } from '@/lib/snapshot';
import { confidenceOf } from '@/lib/strength';
import type { PathNodeState } from '@/ui/path-node';

function rangeNode(snapshot: Snapshot, range: AyahRange, now: number, outlook?: PassageOutlook): PathNodeState {
  const found = summarize(snapshot, range, now);
  if (found.memorized === 0 && found.memorizing === 0) return 'locked';
  if (found.memorized < found.total) return 'memorizing';
  // Needs attention is the one rule (lib/health `attentionIn`, D-F): repair or past its deadline, by heart never.
  if (outlook && attentionIn(outlook, now)) return 'slipping';
  if (outlook?.byHeart) return 'settled';
  const level = confidenceOf(found.strength);
  if (level !== 'solid') return 'shaky';
  return outlook && (outlook.tier === 'settled' || outlook.tier === 'firm') ? 'settled' : 'solid';
}

/** A passage: nothing kept is locked; partly kept is memorizing; needing attention by the plan's outlook (`attentionIn`); then Developing or Solid by strength, with settled for resting firm ones. */
export function passageNode(snapshot: Snapshot, passage: number, now: number, outlook?: PassageOutlook): PathNodeState {
  return rangeNode(snapshot, passageRange(passage), now, outlook);
}

/**
 * An outlook row's own stretch, as `passageNode` reads a passage: of a passage surveyed by stretches (plan E8) its
 * strength is the stretch's, never the passage's mean; a passage that is one row reads exactly as `passageNode`.
 */
export function rowNode(snapshot: Snapshot, row: PassageOutlook, now: number): PathNodeState {
  return rangeNode(snapshot, row.range, now, row);
}

export type JuzSummary = { juz: number; state: PathNodeState; kept: number; total: number; slipping: number };
