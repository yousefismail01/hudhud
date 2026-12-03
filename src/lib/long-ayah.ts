/**
 * A long ayah's attempt as the history keeps it (PLAN §7.7, D-K, E32): one rule for what a part's entries hold, read
 * by the last part's rating (`longAyahRatings`) and by deletion (lib/rewind `deletion`).
 *
 * An attempt at ayah A is the run of entries (in `seq` order) between two entries that end one, and the history and the
 * engine end it on the same entries (the record in `agenda.longAyah` is cleared by each):
 *   - a recitation that leaves A memorized (the graduation, a whole-ayah lesson, a review; settleAgenda clears the
 *     record once A is memorized). Not a part before the last, a part rated Forgot, a graduation a deletion took back,
 *     nor new lines on A rated Forgot (a whole-ayah session: a try that leaves A not started, as a Forgot on a part is;
 *     applyRecitation leaves the record as it is, so the attempt goes on, and its Shaky parts still count, D-K);
 *   - an edit naming A (marked memorized, or not started to begin again: the store clears the record in the same
 *     transaction), or a check on it;
 *   - an entry that moved the record to anything but A (another long ayah's part: the record holds one ayah);
 *   - an entry that keeps nothing readable (saved before undo was kept, or cut to its own part by a partial restore):
 *     it may have recited or edited A, so nothing before it is counted (the safe side: never a part not seen).
 * A graduation by A's last part therefore closes the attempt it completes, and an edit setting A to Not started after
 * it closes nothing more: the next part 1 begins a new attempt.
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
import { AyahState, type Confidence } from '@/lib/strength';

/**
 * An entry of the history with what it keeps: a recitation's undo (`undo`) or an edit's or check's (`edit`). Null: the
 * entry keeps nothing that can be read (saved before undo was kept, or cut to its own part by a partial restore).
 */
export type KeptEntry = { seq: number; id?: number; undo?: Pick<Undo, 'p' | 'l' | 'k' | 'r'> | null; edit?: KeptEdit | null };

const runAt = (runs: readonly PriorRun[] | undefined, ayah: number) => runs?.find((r) => r[0] <= ayah && ayah <= r[1]);
const memorizedIn = (run: PriorRun | undefined) => !!run && run.length > 2 && run[2] === AyahState.Memorized;

/** Whether the entry ends an attempt at `ayah` (module comment). */
export function endsAttempt(e: KeptEntry, ayah: number): boolean {
  if ('edit' in e) {
    const edit = e.edit;
    // Unreadable: it may have named the ayah (the safe side: nothing before it is counted).
    if (!edit) return true;
    // An edit naming the ayah (marked memorized, or not started to begin again: the store clears the record with it);
    // a check moves memorized ayahs only.
    return 'c' in edit ? !!runAt(edit.c.b, ayah) : !!runAt(edit.a, ayah) || !!runAt(edit.b, ayah);
  }
  const u = e.undo;
  // Nothing readable: it may have recited the ayah (the safe side). A reading never touches it.
  if (!u) return true;
  if (!u.p && !u.l) return !(u.k || u.r);
  if (u.l && u.l[1]?.ayah !== ayah) return true;
  // Its row written and left memorized: new lines leave it memorized unless rated Forgot on an ayah not known (lib/recitation
  // `ayahAfter`), which is a try, as a part rated Forgot is; a review writes only what was memorized.
  const before = u.p ? runAt(u.p.b, ayah) : undefined;
  if (!before || !u.p) return false;
  if (u.p.n !== 1 || memorizedIn(before)) return true;
  const rating = u.p.q?.find(([first, last]) => first <= ayah && ayah <= last)?.[2] ?? u.p.r;
  return rating !== 'weak';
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

/** How many entries `attemptBefore` reads at a time. */
export const ATTEMPT_PAGE = 64;

/**
 * The entries before `seq` (Infinity: the whole history) back to the latest that ends an attempt at `ayah`, oldest
 * first, that one included: all an attempt there can hold, read a page at a time (`page`: entries before a seq, newest
 * first) so a long history is never read whole. Stops at the start of the history.
 */
export async function attemptBefore(page: (before: number, limit: number) => Promise<KeptEntry[]>, seq: number, ayah: number): Promise<KeptEntry[]> {
  const out: KeptEntry[] = [];
  let before = seq;
  for (;;) {
    const got = await page(before, ATTEMPT_PAGE);
    for (const e of got) {
      out.push(e);
      if (endsAttempt(e, ayah)) return out.reverse();
    }
    if (got.length < ATTEMPT_PAGE) return out.reverse();
    before = got[got.length - 1].seq;
  }
}

/** Recitations and edits that keep an undo as one history, in `seq` order. */
export function keptEntries(logs: readonly { seq: number; id?: number; undo: Pick<Undo, 'p' | 'l'> }[], edits: readonly { seq: number; undo: KeptEdit }[]): KeptEntry[] {
  return [...logs.map((l): KeptEntry => ({ seq: l.seq, id: l.id, undo: l.undo })), ...edits.map((e): KeptEntry => ({ seq: e.seq, edit: e.undo }))].sort((a, b) => a.seq - b.seq);
}
