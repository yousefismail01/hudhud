/**
 * A long ayah's attempt as the history keeps it (PLAN §7.7, D-K, E32): one rule for what a part's entries hold, read
 * by the last part's rating (`longAyahRatings`) and by deletion (lib/rewind `deletion`).
 *
 * An attempt at ayah A is the run of entries (in `seq` order) between two entries that end one. An entry ends an
 * attempt at A when it wrote A's progress row (a graduation, a review, an edit or check naming A: a part before the
 * last writes nothing, nor does a part rated Forgot or a graduation a deletion took back), or when it moved the
 * long-ayah record to anything but A (another long ayah's part: the record holds one ayah, so A's count was gone).
 * A graduation by A's last part therefore closes the attempt it completes, and an edit setting A to Not started
 * after it starts nothing: the next part 1 begins a new attempt.
 *
 * Within one attempt a part is its index (`l[1].done`). The engine keeps the count across a re-split (lib/plan: when
 * the day's minutes change, the parts left are sized again, parts 1..done stay done and `of` changes), so index k is
 * the k-th day's portion of the same attempt whatever the split was then, and the engine's record after a replay of
 * the attempt's entries is the same count. Indices are never compared across attempts.
 *
 * What an attempt holds: the longest unbroken run of parts from 1 that have a non-Forgot entry in it. Ratings: each
 * part's latest such entry.
 */
import type { Agenda } from '@/lib/plan';
import type { KeptEdit, PriorRun, Undo } from '@/lib/rewind';
import type { Confidence } from '@/lib/strength';

/** An entry of the history with what it keeps: a recitation's undo (`undo`) or an edit's or check's (`edit`). */
export type KeptEntry = { seq: number; id?: number; undo?: Pick<Undo, 'p' | 'l'> | null; edit?: KeptEdit | null };

const covers = (runs: readonly PriorRun[] | undefined, ayah: number) => !!runs?.some((r) => r[0] <= ayah && ayah <= r[1]);

/** Whether the entry ends an attempt at `ayah` (module comment). */
export function endsAttempt(e: KeptEntry, ayah: number): boolean {
  if (e.edit) return 'c' in e.edit ? covers(e.edit.c.b, ayah) : covers(e.edit.a, ayah) || covers(e.edit.b, ayah);
  const u = e.undo;
  if (!u) return false;
  if (covers(u.p?.b, ayah)) return true;
  return !!u.l && u.l[1]?.ayah !== ayah;
}

/** The part an entry recited in an attempt at `ayah`, and its rating; null for anything else or a Forgot. */
function partOf(e: KeptEntry, ayah: number): { index: number; r: Confidence } | null {
  const after: Agenda['longAyah'] | undefined = e.undo?.l?.[1];
  const r = e.undo?.p?.r;
  if (!after || after.ayah !== ayah || !r || r === 'weak') return null;
  return { index: after.done, r };
}

/**
 * The attempt at `ayah` around the point `seq` (an entry left out, or Infinity for the attempt going now): the entries
 * after the last one ending an attempt before it and before the first one ending an attempt after it. `open`: nothing
 * after it ends the attempt (it is the current one).
 */
export function attemptAround(entries: readonly KeptEntry[], ayah: number, seq: number): { entries: KeptEntry[]; open: boolean } {
  let lo = -Infinity;
  let hi = Infinity;
  for (const e of entries) {
    if (!endsAttempt(e, ayah)) continue;
    if (e.seq < seq && e.seq > lo) lo = e.seq;
    if (e.seq > seq && e.seq < hi) hi = e.seq;
  }
  return { entries: entries.filter((e) => e.seq > lo && e.seq < hi).sort((a, b) => a.seq - b.seq), open: hi === Infinity };
}

/** The parts an attempt's entries hold: the unbroken run from part 1 with a non-Forgot entry. */
export function heldParts(attempt: readonly KeptEntry[], ayah: number): number {
  const have = new Set<number>();
  for (const e of attempt) {
    const p = partOf(e, ayah);
    if (p) have.add(p.index);
  }
  let done = 0;
  while (have.has(done + 1)) done++;
  return done;
}

/**
 * The ratings of a long ayah's parts before `below` (the last part's index) in the attempt going now: for each part,
 * its latest non-Forgot entry's (PLAN §7.7: read from the log's undo records, no new field). An entry rated Forgot
 * never moved the record (since D-K); one from an older version that did is passed over, so a legacy Forgot never
 * keeps the ayah from being memorized. Parts of an earlier attempt (before a graduation, an edit naming the ayah, or
 * another long ayah) never count.
 */
export function longAyahRatings(entries: readonly KeptEntry[], ayah: number, below: number): Confidence[] {
  const latest = new Map<number, Confidence>();
  for (const e of attemptAround(entries, ayah, Infinity).entries) {
    const p = partOf(e, ayah);
    if (p && p.index < below) latest.set(p.index, p.r);
  }
  return [...latest.values()];
}

/** Recitations and edits that keep an undo as one history, in `seq` order. */
export function keptEntries(logs: readonly { seq: number; id?: number; undo: Pick<Undo, 'p' | 'l'> }[], edits: readonly { seq: number; undo: KeptEdit }[]): KeptEntry[] {
  return [...logs.map((l): KeptEntry => ({ seq: l.seq, id: l.id, undo: l.undo })), ...edits.map((e): KeptEntry => ({ seq: e.seq, edit: e.undo }))].sort((a, b) => a.seq - b.seq);
}
