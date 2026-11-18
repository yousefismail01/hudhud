/**
 * Guidance on the focus dial (lib/focus): it notices and suggests, never
 * changes anything by itself. Pure: reads progress, the log and the saved
 * hints, and returns at most one suggestion for Today's one line of notes.
 *
 * - "more-review": on New first or Balanced, when material is slipping this
 *   month: at least SLIPPED_FROM passages (and SLIPPED_SHARE of what is
 *   memorized) last recited in the last SLIP_WINDOW_DAYS and now below the
 *   repair line. A recitation rated Shaky or Forgot leaves a passage there, so
 *   this is what the ratings said, not old marks from setup. One tap moves the
 *   dial a step towards Keep it strong.
 * - "more-new": on Keep it strong or Balanced, when everything is holding: no
 *   memorized passage below the repair line, and at least SOLID_FROM review
 *   recitations in the last SOLID_WINDOW_DAYS, every one rated Solid, and new
 *   work is going (not paused, not relearning). One tap moves it a step towards New first.
 *
 * Hysteresis: the two need opposite evidence (several passages slipping
 * against none below repair and weeks of Solid), so no state asks for both;
 * and after the dial moves, by a suggestion or by hand, guidance is quiet for
 * SETTLE_DAYS, so a suggestion taken is not answered by its opposite before
 * the new plan has had time to show. Each kind once dismissed stays away
 * QUIET_DAYS (kept in the `motive_hints` setting, lib/motives).
 *
 * Never for a reciter the dial is not offered to (below half a juz memorized,
 * only keeping, nothing left to learn), and never in their first FIRST_DAYS
 * days of reciting. "available" is the one-time line that announces the dial
 * once it is offered to someone who has never chosen a focus.
 */
import { passageRange, TOTAL_PASSAGES } from '@/data/quran';
import type { LogRow } from '@/lib/db';
import type { HeartItem } from '@/lib/heart';
import { type Focus, focusOf, stepFocus } from '@/lib/focus';
import { type FocusHintKind, type MotiveHints } from '@/lib/motives';
import { REPAIR_BELOW } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween, dayKey, effectiveStrength, shiftDay } from '@/lib/strength';

export const SLIP_WINDOW_DAYS = 28;
export const SLIPPED_FROM = 4;
export const SLIPPED_SHARE = 0.05;
export const SOLID_WINDOW_DAYS = 21;
export const SOLID_FROM = 10;
export const SETTLE_DAYS = 21;
export const QUIET_DAYS = 30;
export const FIRST_DAYS = 14;

/** Review kinds in `review_log` ('relearn' and 'new' are learning, 'read' is reading). */
const REVIEW_LOGS = new Set(['old', 'recent', 'rescue']);

export type Guidance =
  | { kind: FocusHintKind; to: Focus; count: number }
  | { kind: 'available' };

/**
 * Passages slipping this month, and memorized passages below the repair line at all, out of those
 * memorized. Ayahs known by heart (lib/heart) are left out: they are not reviewed and do not decay
 * for the plan, so they say nothing about whether review is enough. A passage that has just left
 * by heart (rated Shaky or Forgot at its check) is ordinary again and counts, once, like any other.
 */
export function slipping(snapshot: Snapshot, now: number, heart: readonly HeartItem[] = []): { slipped: number; weak: number; memorized: number } {
  const known = new Set<number>();
  for (const item of heart) for (const r of item.ranges) for (let id = r.start; id <= r.end; id++) known.add(id);
  let slipped = 0;
  let weak = 0;
  let memorized = 0;
  for (let p = 1; p <= TOTAL_PASSAGES; p++) {
    const { start, end } = passageRange(p);
    let n = 0;
    let sum = 0;
    let newest = 0;
    for (let id = start; id <= end; id++) {
      if (snapshot.state[id] !== AyahState.Memorized || known.has(id)) continue;
      n++;
      sum += effectiveStrength(snapshot.strength[id], snapshot.reviewedAt[id], now, snapshot.recall?.[id] ?? 1);
      newest = Math.max(newest, snapshot.reviewedAt[id]);
    }
    if (!n) continue;
    memorized++;
    if (sum / n >= REPAIR_BELOW) continue;
    weak++;
    if (newest && calendarDaysBetween(newest, now) < SLIP_WINDOW_DAYS) slipped++;
  }
  return { slipped, weak, memorized };
}

/**
 * At most one suggestion about the focus, or null. `offered` is `focusOffered`
 * (plan.ts); `newGoing` is whether new work is going (not paused for repair,
 * not relearning: `planStatus`), for the "more new" suggestion.
 */
export function guidanceOf(opts: {
  snapshot: Snapshot;
  settings: { focus?: unknown };
  log: readonly LogRow[];
  now: number;
  hints: MotiveHints;
  offered: boolean;
  newGoing: boolean;
  /** What is known by heart (`agenda.byHeart.items`): left out of every count. */
  heart?: readonly HeartItem[];
}): Guidance | null {
  const { snapshot, settings, log, now, hints, offered, newGoing, heart = [] } = opts;
  if (!offered) return null;
  const today = dayKey(now);
  // Never chosen: say once that it can be.
  if (settings.focus === undefined && !hints.focusAnnounced) return { kind: 'available' };
  let first: string | null = null;
  for (const row of log) if (first === null || row.day < first) first = row.day;
  if (first === null || today < shiftDay(first, FIRST_DAYS)) return null;
  if (hints.focusChanged && today < shiftDay(hints.focusChanged, SETTLE_DAYS)) return null;
  const quiet = (kind: FocusHintKind) => {
    const day = hints.focusDismissed[kind];
    return !!day && today < shiftDay(day, QUIET_DAYS);
  };
  const focus = focusOf(settings);
  const state = slipping(snapshot, now, heart);

  const towardsKeep = stepFocus(focus, 'keep');
  if (towardsKeep && focus !== 'keep' && !quiet('more-review')) {
    const needed = Math.max(SLIPPED_FROM, Math.ceil(SLIPPED_SHARE * state.memorized));
    if (state.slipped >= needed) return { kind: 'more-review', to: towardsKeep, count: state.slipped };
  }

  const towardsNew = stepFocus(focus, 'new');
  if (towardsNew && focus !== 'new' && newGoing && !quiet('more-new') && state.weak === 0) {
    const since = shiftDay(today, -SOLID_WINDOW_DAYS);
    const reviews = log.filter((row) => REVIEW_LOGS.has(row.kind) && row.day >= since && row.day < today);
    if (reviews.length >= SOLID_FROM && reviews.every((row) => row.rating === 'solid')) return { kind: 'more-new', to: towardsNew, count: reviews.length };
  }
  return null;
}

/** The hints after a suggestion was dismissed today. */
export function dismissGuidance(hints: MotiveHints, kind: Guidance['kind'], now: number): MotiveHints {
  if (kind === 'available') return { ...hints, focusAnnounced: true };
  return { ...hints, focusDismissed: { ...hints.focusDismissed, [kind]: dayKey(now) } };
}

/** The hints after the focus changed today, by any means: guidance waits SETTLE_DAYS, and the dial needs no announcing. */
export function focusMoved(hints: MotiveHints, now: number): MotiveHints {
  return { ...hints, focusChanged: dayKey(now), focusAnnounced: true };
}
