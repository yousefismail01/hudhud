/**
 * "What you've memorized" (`/memorized`): the reciter edits what they know as
 * they said it in setup, and this turns the edit into progress rows and a
 * summary to confirm. Pure.
 *
 * The edit is a mask over the ayahs ("I know this": memorized or forgotten),
 * begun from the snapshot (`knownMask`), plus the answers given on the way:
 * how well newly added material is held, and any explicit change to how well
 * existing material is held. The rules, so real history is never overwritten
 * silently:
 * - an ayah known before and still in the mask gets no row unless a change
 *   names it: adding "a whole juz" over ayahs already memorized keeps their
 *   strength and dates;
 * - an ayah newly in the mask is added as setup would add it (Strong or Shaky
 *   with a last review, or Forgotten: to relearn), as older material;
 * - an ayah taken out of the mask becomes not memorized;
 * - a change ("Juz 29: Shaky") rewrites the ayahs it names as marking by hand
 *   on the path does (reviewed now), and is counted in the summary.
 * A no-op edit gives no rows.
 */
import { AYAH_LINES, type AyahRange, juzOfAyah, juzRange, passageOfAyah, passageRange, surahOfAyah, surahRange, TOTAL_AYAHS } from '@/data/quran';
import type { ProgressRow } from '@/lib/db';
import type { Ask } from '@/lib/menu';
import type { Snapshot } from '@/lib/snapshot';
import { AyahState, type Confidence, CONFIDENCE_STRENGTH, DAY_MS } from '@/lib/strength';

/** How well a stretch is held, as setup asks it. */
export type Hold = { ranges: AyahRange[]; confidence: Confidence; reviewedAt: number };
/** An explicit change to how well existing material is held. */
export type HoldChange = { ranges: AyahRange[]; confidence: Confidence };

export type MemorizedEdit = {
  /** 1 where the reciter says they know the ayah (index 0 unused). */
  known: Uint8Array;
  /** Answers for added material; later ones win. Added ayahs none covers are Strong, reviewed this week. */
  added?: Hold[];
  /** Changes to material already known; later ones win. */
  changed?: HoldChange[];
};

const WORD: Record<Confidence, string> = { solid: 'Solid', shaky: 'Shaky', weak: 'Forgot' };
/** "This week", as setup takes it. */
const DEFAULT_REVIEW_DAYS = 3;

/** What the reciter knows now: every ayah memorized or forgotten (to relearn). */
export function knownMask(snapshot: Snapshot): Uint8Array {
  const mask = new Uint8Array(TOTAL_AYAHS + 1);
  for (let id = 1; id <= TOTAL_AYAHS; id++) if (snapshot.state[id] !== AyahState.NotStarted) mask[id] = 1;
  return mask;
}

/** Every ayah of the range is in the mask. */
export function allKnown(mask: Uint8Array, { start, end }: AyahRange): boolean {
  for (let id = start; id <= end; id++) if (!mask[id]) return false;
  return true;
}

/** The passages of `within` whose part inside it is wholly in the mask. */
export function knownPassages(mask: Uint8Array, within: AyahRange): number[] {
  const out: number[] = [];
  for (let p = passageOfAyah(within.start); p <= passageOfAyah(within.end); p++) {
    const r = passageRange(p);
    if (allKnown(mask, { start: Math.max(r.start, within.start), end: Math.min(r.end, within.end) })) out.push(p);
  }
  return out;
}

/** The share of a stretch in the mask, by length (lines of the Madinah print), 0 to 1. */
export function knownShare(mask: Uint8Array, { start, end }: AyahRange): number {
  let known = 0;
  let all = 0;
  for (let id = start; id <= end; id++) {
    all += AYAH_LINES[id];
    if (mask[id]) known += AYAH_LINES[id];
  }
  return all ? known / all : 0;
}

/** Some, not all, of a passage's part inside `within` is in the mask (a custom range inside it). */
export function partlyKnown(mask: Uint8Array, passage: number, within: AyahRange): boolean {
  const r = passageRange(passage);
  let some = false;
  let every = true;
  for (let id = Math.max(r.start, within.start); id <= Math.min(r.end, within.end); id++) {
    if (mask[id]) some = true;
    else every = false;
  }
  return some && !every;
}

/**
 * A stretch's sections as the picker's sheet applied them: those switched on are known, those switched off are not,
 * and those left as they were keep their ayahs (a custom range inside one stays). `touched` are the sections the
 * reciter acted on in the sheet (a row tapped, a quarter cleared, Clear all): one of those left off is cleared even
 * when it was only partly known as the sheet opened, so a partly known section can be unselected and Clear all
 * clears all of the stretch. Without it only what was wholly known before can be switched off.
 */
export function withSections(mask: Uint8Array, within: AyahRange, chosen: ReadonlySet<number>, before: ReadonlySet<number>, touched: ReadonlySet<number> = NO_SECTIONS): Uint8Array {
  const clip = (p: number) => ({ start: Math.max(passageRange(p).start, within.start), end: Math.min(passageRange(p).end, within.end) });
  const on = [...chosen].filter((p) => !before.has(p)).map(clip);
  const off = [...new Set([...before, ...touched])].filter((p) => !chosen.has(p)).map(clip);
  return withKnown(withKnown(mask, off, false), on, true);
}
const NO_SECTIONS: ReadonlySet<number> = new Set();

/** What the mask holds, juz by juz: its ranges in each juz, and whether that is all of the juz. */
export function knownByJuz(mask: Uint8Array): { juz: number; ranges: AyahRange[]; whole: boolean }[] {
  const out: { juz: number; ranges: AyahRange[]; whole: boolean }[] = [];
  for (let juz = 1; juz <= 30; juz++) {
    const { start, end } = juzRange(juz);
    const ranges: AyahRange[] = [];
    for (let id = start; id <= end; id++) {
      if (!mask[id]) continue;
      const last = ranges[ranges.length - 1];
      if (last && last.end === id - 1) last.end = id;
      else ranges.push({ start: id, end: id });
    }
    if (ranges.length) out.push({ juz, ranges, whole: ranges.length === 1 && ranges[0].start === start && ranges[0].end === end });
  }
  return out;
}

/** A copy of the mask with the ranges switched on or off. */
export function withKnown(mask: Uint8Array, ranges: AyahRange[], on: boolean): Uint8Array {
  const next = mask.slice();
  for (const { start, end } of ranges) next.fill(on ? 1 : 0, start, end + 1);
  return next;
}

/** Runs of consecutive ids, as ranges. */
function runs(ids: number[]): AyahRange[] {
  const out: AyahRange[] = [];
  for (const id of ids) {
    const last = out[out.length - 1];
    if (last && last.end === id - 1) last.end = id;
    else out.push({ start: id, end: id });
  }
  return out;
}

/** How many whole units the ranges are made of exactly, or 0 when they are not. */
function wholeUnits(ranges: AyahRange[], unitAt: (id: number) => AyahRange): number {
  let count = 0;
  for (const { start, end } of ranges) {
    for (let id = start; id <= end; ) {
      const unit = unitAt(id);
      if (unit.start !== id || unit.end > end) return 0;
      count++;
      id = unit.end + 1;
    }
  }
  return count;
}

/** Sections (passages) the ranges touch. */
function sectionsIn(ranges: AyahRange[]): number {
  const seen = new Set<number>();
  for (const { start, end } of ranges) for (let p = passageOfAyah(start); p <= passageOfAyah(end); p++) seen.add(p);
  return seen.size;
}

/**
 * How much the ranges are, in the largest unit they are exactly: "2 juz",
 * "1 surah", "4 sections", else ayahs. `ranges` are merged and in order.
 */
export function sizeWord(ranges: AyahRange[]): string {
  const juz = wholeUnits(ranges, (id) => juzRange(juzOfAyah(id)));
  if (juz) return `${juz} juz`;
  const surah = wholeUnits(ranges, (id) => surahRange(surahOfAyah(id).n));
  if (surah) return `${surah} ${surah === 1 ? 'surah' : 'surahs'}`;
  const sections = wholeUnits(ranges, (id) => passageRange(passageOfAyah(id)));
  if (sections) return `${sections} ${sections === 1 ? 'section' : 'sections'}`;
  const ayahs = ranges.reduce((sum, r) => sum + r.end - r.start + 1, 0);
  return `${ayahs} ${ayahs === 1 ? 'ayah' : 'ayahs'}`;
}

export type MemorizedDiff = {
  /** What to save; empty when nothing changes. */
  rows: ProgressRow[];
  added: AyahRange[];
  removed: AyahRange[];
  /** Existing material whose hold changes, by the new answer. */
  changed: { confidence: Confidence; ranges: AyahRange[]; sections: number }[];
  /** "Adds 2 juz · removes 1 surah · 4 sections set to Shaky", or "No changes". */
  summary: string;
};

/** The edit against the snapshot: the rows to save and what they amount to. */
export function diffMemorized(snapshot: Snapshot, edit: MemorizedEdit, now: number): MemorizedDiff {
  // Later answers win, so each is painted over the ones before.
  const hold = new Map<number, Hold>();
  for (const answer of edit.added ?? []) for (const { start, end } of answer.ranges) for (let id = start; id <= end; id++) hold.set(id, answer);
  const change = new Map<number, Confidence>();
  for (const c of edit.changed ?? []) for (const { start, end } of c.ranges) for (let id = start; id <= end; id++) change.set(id, c.confidence);

  const rows: ProgressRow[] = [];
  const added: number[] = [];
  const removed: number[] = [];
  const changed: Record<Confidence, number[]> = { solid: [], shaky: [], weak: [] };
  for (let id = 1; id <= TOTAL_AYAHS; id++) {
    const state = snapshot.state[id];
    const had = state !== AyahState.NotStarted;
    const wants = edit.known[id] === 1;
    if (!had && !wants) continue;
    if (had && !wants) {
      removed.push(id);
      rows.push({ ayah_id: id, state: AyahState.NotStarted, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: now });
      continue;
    }
    if (!had) {
      const answer = hold.get(id);
      const confidence = answer?.confidence ?? 'solid';
      const forgotten = confidence === 'weak';
      added.push(id);
      rows.push({
        ayah_id: id,
        state: forgotten ? AyahState.Memorizing : AyahState.Memorized,
        strength: forgotten ? 0 : CONFIDENCE_STRENGTH[confidence],
        last_reviewed_at: forgotten ? 0 : (answer?.reviewedAt ?? now - DEFAULT_REVIEW_DAYS * DAY_MS),
        // Known from before, so it counts as older material, not as freshly memorized.
        memorized_at: 0,
        updated_at: now,
      });
      continue;
    }
    // Known before and still known: untouched unless a change names it and would change something.
    const to = change.get(id);
    if (!to) continue;
    const forgotten = to === 'weak';
    if (forgotten ? state === AyahState.Memorizing : state === AyahState.Memorized && Math.abs(snapshot.strength[id] - CONFIDENCE_STRENGTH[to]) < 1e-4) continue;
    changed[to].push(id);
    rows.push({
      ayah_id: id,
      state: forgotten ? AyahState.Memorizing : AyahState.Memorized,
      strength: forgotten ? 0 : CONFIDENCE_STRENGTH[to],
      // As marking by hand on the path: held this well as of now.
      last_reviewed_at: forgotten ? 0 : now,
      memorized_at: forgotten ? 0 : snapshot.memorizedAt[id],
      updated_at: now,
    });
  }

  const out: MemorizedDiff = { rows, added: runs(added), removed: runs(removed), changed: [], summary: 'No changes' };
  const said: string[] = [];
  if (out.added.length) said.push(`adds ${sizeWord(out.added)}`);
  if (out.removed.length) said.push(`removes ${sizeWord(out.removed)}`);
  for (const confidence of ['solid', 'shaky', 'weak'] as const) {
    if (!changed[confidence].length) continue;
    const ranges = runs(changed[confidence]);
    const sections = sectionsIn(ranges);
    out.changed.push({ confidence, ranges, sections });
    said.push(`${sections} ${sections === 1 ? 'section' : 'sections'} set to ${WORD[confidence]}`);
  }
  if (said.length) out.summary = said.join(' · ').replace(/^./, (c) => c.toUpperCase());
  return out;
}

/**
 * The confirmation before an edit is saved (ui/confirm): the summary is the
 * line, and what the edit costs is said once beside it.
 */
export function applyAsk(diff: Pick<MemorizedDiff, 'summary' | 'removed' | 'changed'>): Ask {
  const notes = [diff.removed.length ? 'What you remove leaves your plan. Your history stays.' : null, diff.changed.length ? 'Changed sections lose the strength they earned.' : null];
  return { title: 'Apply these changes?', message: [`${diff.summary}.`, ...notes].filter(Boolean).join(' '), confirm: 'Apply' };
}

/** Said when the edit did not save. */
export const NOT_SAVED = { title: 'Not saved', message: 'That did not save. Try again.' } as const;

/** Asked before leaving the editor with choices made: nothing there is saved until Apply. */
export const DISCARD: Ask = { title: 'Discard changes?', message: 'What you chose here is not saved.', confirm: 'Discard', destructive: true };
