/**
 * Which path-node sprite stands for a stretch of the Quran, read from the
 * existing summaries and outlook (no new logic: it only names what they say).
 */
import { type AyahRange, passageRange } from '@/data/quran';
import type { PassageOutlook } from '@/lib/plan';
import { summarize, type Snapshot } from '@/lib/snapshot';
import { confidenceOf } from '@/lib/strength';
import type { PathNodeState } from '@/ui/path-node';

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

export type JuzSummary = { juz: number; state: PathNodeState; kept: number; total: number; slipping: number };
