/**
 * Which path-node sprite stands for a stretch of the Quran, read from the
 * existing summaries and outlook (no new logic: it only names what they say).
 */
import { passageRange } from '@/data/quran';
import { type Attention, attentionIn, type PassageStanding, weakestHold } from '@/lib/health';
import type { PassageOutlook } from '@/lib/plan';
import { type RangeSummary, summarize, type Snapshot } from '@/lib/snapshot';
import { confidenceOf } from '@/lib/strength';
import type { PathNodeState } from '@/ui/path-node';

/** What the plan's outlook says of the stretch: the one attention rule, by heart, and whether it rests (firm or settled). */
type Read = { why: Attention | null; byHeart: boolean; resting: boolean };

function nodeOf(found: RangeSummary, read?: Read, strength = found.strength): PathNodeState {
  if (found.memorized === 0 && found.memorizing === 0) return 'locked';
  if (found.memorized < found.total) return 'memorizing';
  // Needs attention is the one rule (lib/health `attentionIn`, D-F): repair or past its deadline, by heart never.
  if (read?.why) return 'slipping';
  if (read?.byHeart) return 'settled';
  if (confidenceOf(strength) !== 'solid') return 'shaky';
  return read?.resting ? 'settled' : 'solid';
}

/**
 * A passage: nothing kept is locked; partly kept is memorizing; needing attention by the one rule (`attentionOf`); then
 * Developing or Solid by how it holds now, with settled for resting firm ones. Read as lib/health `standingsOf` reads
 * it: of a passage surveyed by stretches (plan E8), settled only when every stretch rests, as Weekly insights counts
 * it, and its strength its weakest stretch's (`weakestHold`), never a mean that holds a weak one up.
 */
export function passageNode(snapshot: Snapshot, passage: number, now: number, standing?: PassageStanding): PathNodeState {
  const found = summarize(snapshot, passageRange(passage), now);
  const read = standing && { why: standing.why, byHeart: standing.byHeart, resting: !!standing.resting };
  return nodeOf(found, read, weakestHold(snapshot, standing, found.strength, now));
}

/**
 * An outlook row's own stretch, as `passageNode` reads a passage: of a passage surveyed by stretches (plan E8) its
 * strength is the stretch's, never the passage's mean; a passage that is one row reads exactly as `passageNode`.
 */
export function rowNode(snapshot: Snapshot, row: PassageOutlook, now: number): PathNodeState {
  const read = { why: attentionIn(row, now), byHeart: !!row.byHeart, resting: row.tier === 'settled' || row.tier === 'firm' };
  return nodeOf(summarize(snapshot, row.range, now), read);
}

export type JuzSummary = { juz: number; state: PathNodeState; kept: number; total: number; slipping: number };
