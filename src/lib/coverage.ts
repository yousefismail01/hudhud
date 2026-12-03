/**
 * Canonical ayah coverage: the one place ranges are normalised, joined and combined.
 *
 * A **cover** is a list of inclusive `AyahRange`s that is sorted ascending, disjoint and non-adjacent, every
 * range inside 1..TOTAL_AYAHS with integer ends. Two covers are equal exactly when they hold the same ayahs.
 *
 * Rules (docs/quality/engine-audit/PLAN.md §7.1 canonical ranges):
 * - `cover()` normalises any input: non-finite or reversed ranges are dropped, the rest intersected with
 *   1..TOTAL_AYAHS (an id outside it is not an ayah) and joined. It never invents an ayah.
 * - Masks are applied before joining, so an unmemorized gap is never joined into a review range: build a cover
 *   from the ids that qualify (`coverOfIds`, `coverOfMask`), never by joining the ends of what surrounds a gap.
 * - Order of recitation is not a cover's business. A task read out of mushaf order keeps its order elsewhere
 *   (`runsOf` joins ids in the order given; `stopped.ts` reads a task in order).
 *
 * Every operation is property-tested against a bitset over 1..TOTAL_AYAHS (`coverage.test.ts`).
 */
import { type AyahRange, surahOfAyah, TOTAL_AYAHS } from '@/data/quran';

export type Cover = AyahRange[];

const isWhole = (n: number) => Number.isFinite(n) && Math.floor(n) === n;

/** True when `ranges` is already canonical (sorted, disjoint, non-adjacent, valid integers inside the Quran). */
export function isCover(ranges: readonly AyahRange[]): boolean {
  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i];
    if (!isWhole(r.start) || !isWhole(r.end) || r.start < 1 || r.end > TOTAL_AYAHS || r.end < r.start) return false;
    if (i > 0 && r.start <= ranges[i - 1].end + 1) return false;
  }
  return true;
}

/** The canonical cover of any ranges: dropped when non-finite or reversed, clipped to the Quran, sorted and joined. Fresh objects. */
export function cover(ranges: readonly AyahRange[]): Cover {
  const clean: AyahRange[] = [];
  for (const r of ranges) {
    if (!r || !Number.isFinite(r.start) || !Number.isFinite(r.end)) continue;
    const start = Math.max(1, Math.ceil(r.start));
    const end = Math.min(TOTAL_AYAHS, Math.floor(r.end));
    if (end >= start) clean.push({ start, end });
  }
  clean.sort((a, b) => a.start - b.start || a.end - b.end);
  const out: Cover = [];
  for (const r of clean) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end + 1) last.end = Math.max(last.end, r.end);
    else out.push(r);
  }
  return out;
}

/**
 * Ids joined into runs **in the order given**: an id one past the run before it extends that run, anything
 * else starts a new one. Ascending ids give a cover; ids in reading order give the stretches in that order.
 * `withinSurah`: never join across a surah's end (a new portion's stretches are named surah by surah).
 */
export function runsOf(ids: Iterable<number>, withinSurah = false): AyahRange[] {
  const out: AyahRange[] = [];
  for (const id of ids) {
    const last = out[out.length - 1];
    if (last && last.end === id - 1 && (!withinSurah || surahOfAyah(id).n === surahOfAyah(last.start).n)) last.end = id;
    else out.push({ start: id, end: id });
  }
  return out;
}

/** The cover of any ids, in any order, repeats allowed. */
export function coverOfIds(ids: Iterable<number>): Cover {
  return cover(runsOf([...ids].sort((a, b) => a - b)));
}

/** The ayahs `mask[id]` marks (truthy), optionally only inside `within`. */
export function coverOfMask(mask: ArrayLike<number>, within?: readonly AyahRange[]): Cover {
  const ids: number[] = [];
  for (const r of within ? cover(within) : [{ start: 1, end: TOTAL_AYAHS }]) {
    for (let id = r.start; id <= r.end; id++) if (mask[id]) ids.push(id);
  }
  return runsOf(ids);
}

/** Every ayah id of the cover of `ranges`, ascending, each once. */
export function idsOf(ranges: readonly AyahRange[]): number[] {
  const out: number[] = [];
  for (const r of cover(ranges)) for (let id = r.start; id <= r.end; id++) out.push(id);
  return out;
}

/** Distinct ayahs in `ranges` (overlaps counted once). */
export function size(ranges: readonly AyahRange[]): number {
  let n = 0;
  for (const r of cover(ranges)) n += r.end - r.start + 1;
  return n;
}

export function union(...parts: readonly (readonly AyahRange[])[]): Cover {
  return cover(parts.flat());
}

/** The ayahs of `a` that are not in `b`. */
export function minus(a: readonly AyahRange[], b: readonly AyahRange[]): Cover {
  let out = cover(a);
  for (const c of cover(b)) {
    const next: Cover = [];
    for (const r of out) {
      if (c.end < r.start || c.start > r.end) {
        next.push(r);
        continue;
      }
      if (r.start < c.start) next.push({ start: r.start, end: c.start - 1 });
      if (r.end > c.end) next.push({ start: c.end + 1, end: r.end });
    }
    out = next;
  }
  return out;
}

/** The ayahs in both. */
export function intersect(a: readonly AyahRange[], b: readonly AyahRange[]): Cover {
  const x = cover(a);
  const y = cover(b);
  const out: Cover = [];
  let i = 0;
  let j = 0;
  while (i < x.length && j < y.length) {
    const start = Math.max(x[i].start, y[j].start);
    const end = Math.min(x[i].end, y[j].end);
    if (start <= end) out.push({ start, end });
    if (x[i].end < y[j].end) i++;
    else j++;
  }
  return out;
}

/** True when ayah `id` is in the cover `c` (canonical: binary search). */
export function contains(c: readonly AyahRange[], id: number): boolean {
  let lo = 0;
  let hi = c.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (id < c[mid].start) hi = mid - 1;
    else if (id > c[mid].end) lo = mid + 1;
    else return true;
  }
  return false;
}

/** True when every ayah of `b` is in `a`. */
export function covers(a: readonly AyahRange[], b: readonly AyahRange[]): boolean {
  return minus(b, a).length === 0;
}

/** True when the two hold the same ayahs. */
export function sameCover(a: readonly AyahRange[], b: readonly AyahRange[]): boolean {
  const x = cover(a);
  const y = cover(b);
  return x.length === y.length && x.every((r, i) => r.start === y[i].start && r.end === y[i].end);
}
