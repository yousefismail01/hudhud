/**
 * Sections newly memorized (owner's decision, 2026-12-02; docs/METRICS.md C11): the one count behind friends'
 * "Sections this month" and each day's `sectionsNew` sent with the activity (lib/social/summary). Pure.
 *
 * THE DEFINITION
 * A section (a passage, data/quran `passageOfAyah`) is newly memorized on the day of the new-lines session that
 * completes it for the first time, and on no other day, ever. Session R completes section S for the first time when:
 *  1. R is a new-lines session (its undo record says new lines, `p.n === 1`; a "Relearning" row is one too, judged
 *     ayah by ayah below), and
 *  2. R memorizes for the first time at least one ayah of S: the ayah was never memorized (prior `NotStarted`, not
 *     `Memorizing`, which is material once known and forgotten), the one per-ayah rule (`ayahAfter`, with the row's
 *     own rating for that ayah) makes it Memorized, and no earlier row of the log ever saw it memorized; and
 *  3. after R every ayah of S is memorized.
 * S is counted once, on R's day (the row's own `day`, never a time finer than that). A section whose ayahs were
 * learned across several sessions counts on the session that learns its last missing ayah; one with ayahs known
 * before (setup, a "What you've memorized" edit) counts when new lines complete it.
 *
 * WHAT NEVER COUNTS
 * - Relearning: an ayah forgotten and learned again (prior `Memorizing`) is never "first time", so a session that
 *   only relearns completes nothing (2), even if it makes the section whole again.
 * - Review, repeated completion of a task, overlapping ranges: nothing in them goes from never memorized to
 *   memorized, and a section is counted once however often it comes round.
 * - Inventory edits, onboarding and backup restores: they write no log row of their own (a restore brings back
 *   the original rows on their original days, so it changes no count for any day).
 * - Undo: a deleted entry is gone from the log, so the count without it is the history without it.
 * - Sync retries: the result is a function of the log (and, for ayahs no row ever wrote, the phone's state), so the
 *   same log always gives the same figure.
 *
 * WHERE AN AYAH STANDS WHEN R RUNS (for 3, ayahs R did not write)
 * The state the latest earlier row left it in; else the state the first later row found it in (that row's undo
 * prior); else, for an ayah no row ever wrote (known from setup or an edit, never recited), `untouched(id)`. A row
 * with no undo record (logged before undo was kept) can move nothing and complete nothing: unknown, never a guess.
 * `untouched` is asked with the session's time: an edit after the session never changes what it completed (owner, D3,
 * 2026-12-03; `untouchedAt` reads each ayah as the first later edit found it).
 *
 * Pass the whole log, oldest first (as `weekEntries` reads it), not only the period: "first time" needs what came
 * before. Each section is dated to exactly one day, so a sum over any window of days counts each section once.
 */
import { passageOfAyah, passageRange } from '@/data/quran';
import { ayahAfter, type Prior } from '@/lib/recitation';
import { type PriorRun, priorsOf, readUndo, type Recited } from '@/lib/rewind';
import { AyahState, type AyahStateValue, type Confidence, settleGapIn } from '@/lib/strength';
import type { DetailRow } from '@/lib/week-report';

/** A day before any log row: `weekEntries(EARLIEST_DAY, today)` reads the whole log. */
export const EARLIEST_DAY = '0000-01-01';

const ratingIn = (p: Recited, id: number): Confidence => p.q?.find(([start, end]) => start <= id && id <= end)?.[2] ?? p.r;

type Parsed = { day: string; at: number; p: Recited };

/** An edit of what is memorized, as `newSectionDays` reads it: when, and the rows it replaced (lib/rewind `EditUndo.b`). */
export type PastEdit = { at: number; b: PriorRun[] };

/**
 * Whether an ayah no log row wrote was memorized at a time: as the first edit after that time found it (its replaced
 * row), else as it is now (`memorizedNow`). Edits oldest or newest first, either.
 */
export function untouchedAt(edits: readonly PastEdit[], memorizedNow: (id: number) => boolean): (id: number, at: number) => boolean {
  const sorted = [...edits].sort((a, b) => a.at - b.at);
  return (id, at) => {
    for (const edit of sorted) {
      if (edit.at <= at) continue;
      const run = edit.b.find((r) => r[0] <= id && id <= r[1]);
      if (run) return run.length === 6 && run[2] === AyahState.Memorized;
    }
    return memorizedNow(id);
  };
}

/**
 * Every section the log shows newly memorized, with the day it was (see the doc comment). `untouched` says whether an
 * ayah no row ever wrote was memorized at a time (absent: it is not).
 */
export function newSectionDays(rows: readonly DetailRow[], untouched?: (id: number, at: number) => boolean): Map<number, string> {
  const parsed: Parsed[] = [];
  for (const row of rows) {
    if (row.kind === 'read') continue;
    const p = readUndo(row.undo)?.p;
    if (p) parsed.push({ day: row.day, at: row.at, p });
  }
  parsed.sort((a, b) => a.at - b.at);

  // The state the first row to write each ayah found it in: where it stood until then.
  const firstSeen = new Map<number, AyahStateValue>();
  const written = parsed.map((r) => priorsOf(r.p.b));
  for (const priors of written) for (const [id, prior] of priors) if (!firstSeen.has(id)) firstSeen.set(id, prior.state);

  const now = new Map<number, AyahStateValue>();
  const ever = new Set<number>();
  const out = new Map<number, string>();
  const memorized = (id: number, at: number): boolean => {
    const known = now.get(id) ?? firstSeen.get(id);
    return known === undefined ? !!untouched?.(id, at) : known === AyahState.Memorized;
  };

  parsed.forEach((row, i) => {
    const isNew = row.p.n === 1;
    const candidates = new Set<number>();
    for (const [id, prior] of written[i]) {
      const after: Prior = ayahAfter(prior, isNew, ratingIn(row.p, id), row.at, settleGapIn(row.p.s, id)) ?? prior;
      const first = isNew && prior.state === AyahState.NotStarted && after.state === AyahState.Memorized && !ever.has(id);
      if (first) candidates.add(passageOfAyah(id));
      if (prior.state !== AyahState.NotStarted || after.state === AyahState.Memorized) ever.add(id);
      now.set(id, after.state);
    }
    for (const passage of candidates) {
      if (out.has(passage)) continue;
      const { start, end } = passageRange(passage);
      let whole = true;
      for (let id = start; id <= end && whole; id++) whole = memorized(id, row.at);
      if (whole) out.set(passage, row.day);
    }
  });
  return out;
}

/** Sections newly memorized on each day from `from` to `to` (inclusive), days with none left out. */
export function newSectionsByDay(rows: readonly DetailRow[], from: string, to: string, untouched?: (id: number, at: number) => boolean): Map<string, number> {
  const out = new Map<string, number>();
  for (const day of newSectionDays(rows, untouched).values()) if (day >= from && day <= to) out.set(day, (out.get(day) ?? 0) + 1);
  return out;
}

/** Unique sections newly memorized from `from` to `to` (inclusive): a calendar month, a week. */
export function newSectionsIn(rows: readonly DetailRow[], from: string, to: string, untouched?: (id: number, at: number) => boolean): number {
  let count = 0;
  for (const n of newSectionsByDay(rows, from, to, untouched).values()) count += n;
  return count;
}
