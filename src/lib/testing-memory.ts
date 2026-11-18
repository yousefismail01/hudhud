/**
 * Test-only: the offline evaluation of lib/memory-model.
 *
 * A simulated reciter has a true memory of each passage that the app never
 * sees: a half-life in days, which a successful review lengthens (more when it
 * came late, as spaced-repetition research finds), a shaky one barely, and a
 * forgotten one cuts. Their recall of a passage after t days is 0.5^(t / H),
 * and each review's rating is drawn from that recall. The reciter's kind
 * multiplies every half-life (fast forgetter 0.5, slow 2) and hard passages
 * multiply theirs again. This truth is independent of the app's own strength
 * rules, so the learned model (a calibration of the app's curve) is tested
 * against something it does not assume.
 *
 * Two questions:
 * - Prediction, on one rating stream (the fixed plan's): before each review is
 *   seen, how well do today's fixed curve and the learned model predict its
 *   rating? Log-loss, Brier and calibration (expected calibration error of
 *   P(solid) in ten bins). Prequential: each prediction is made before the
 *   model has seen that rating, so every scored review is held out.
 * - Outcomes: the same reciter run twice, once planned by the fixed curve and
 *   once by the learned one (`Snapshot.recall`): share of reviews forgotten,
 *   review minutes a day, new lines, and the recall truly held at the end.
 */
import { AYAH_LINES, passageOfAyah, passageRange, TOTAL_AYAHS, TOTAL_PASSAGES } from '@/data/quran';
import { afterReview, NO_MEMORY, type MemoryState, observationOf, predictRating, ratingChances, recallOf } from '@/lib/memory-model';
import { DEFAULT_SETTINGS, type PlanSettings, type Task } from '@/lib/plan';
import { type Snapshot, withRecall } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween, type Confidence, CONFIDENCE_STRENGTH, confidenceOf, DAY_MS, halfLifeDays, strengthAfter } from '@/lib/strength';
import { mixedStart, simulate } from '@/lib/testing-sim';

/** How a simulated reciter really forgets. */
export type Truth = {
  name: string;
  /** Every half-life against an average reciter's. */
  reciter: number;
  /** Share of passages that are hard for them, and how much shorter those hold. */
  hardShare: number;
  hard: number;
  /** How noisy their ratings are around the thresholds (the model assumes 12). */
  slope: number;
};

export const TRUTHS: Truth[] = [
  { name: 'Average', reciter: 1, hardShare: 0, hard: 1, slope: 16 },
  { name: 'Fast forgetter', reciter: 0.5, hardShare: 0, hard: 1, slope: 16 },
  { name: 'Slow forgetter', reciter: 2, hardShare: 0, hard: 1, slope: 16 },
  { name: 'Hard passages', reciter: 1, hardShare: 0.2, hard: 0.35, slope: 16 },
  { name: 'Fast, hard passages', reciter: 0.6, hardShare: 0.2, hard: 0.4, slope: 16 },
];

/** A fixed pseudo-random number in [0, 1) for each n. */
export function rand(n: number): number {
  let x = (Math.imul(n | 0, 0x9e3779b1) ^ Math.floor(n / 4294967296)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35) >>> 0;
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/** Each passage's true multiplier for this reciter (index = passage). */
export function trueScales(truth: Truth, seed: number): Float64Array {
  const out = new Float64Array(TOTAL_PASSAGES + 1);
  for (let p = 1; p <= TOTAL_PASSAGES; p++) out[p] = truth.reciter * (rand(p * 7919 + seed * 104729) < truth.hardShare ? truth.hard : 1);
  return out;
}

/** The reciter's true memory: per passage, a latent strength (the app's scale) and when last recited. */
export class TrueMemory {
  strength = new Float64Array(TOTAL_PASSAGES + 1);
  last = new Float64Array(TOTAL_PASSAGES + 1);
  constructor(
    start: Snapshot,
    readonly scales: Float64Array,
  ) {
    // What was memorized before starts where the app has it.
    for (let p = 1; p <= TOTAL_PASSAGES; p++) {
      const { start: a, end: b } = passageRange(p);
      let n = 0;
      let s = 0;
      let oldest = 0;
      for (let id = a; id <= b; id++) {
        if (start.state[id] !== AyahState.Memorized) continue;
        n++;
        s += start.strength[id];
        const at = start.reviewedAt[id];
        if (at && (!oldest || at < oldest)) oldest = at;
      }
      if (!n) continue;
      this.strength[p] = s / n;
      this.last[p] = oldest;
    }
  }

  recall(p: number, now: number): number {
    const s = this.strength[p];
    if (!s) return 0;
    const t = Math.max(0, (now - this.last[p]) / DAY_MS);
    return s * Math.pow(0.5, t / (halfLifeDays(s) * this.scales[p]));
  }

  /** Passages of the task's ranges with memorized ayahs (any ayah with `any`), and their lines. */
  passagesOf(snapshot: Snapshot, ranges: Task['ranges'], any = false): Map<number, number> {
    const out = new Map<number, number>();
    for (const { start, end } of ranges) {
      for (let id = start; id <= end; id++) {
        if (!any && snapshot.state[id] !== AyahState.Memorized) continue;
        const p = passageOfAyah(id);
        out.set(p, (out.get(p) ?? 0) + AYAH_LINES[id]);
      }
    }
    return out;
  }

  /** What the reciter truly holds of a review now (lines-weighted recall), or null when nothing in it was memorized. */
  held(snapshot: Snapshot, ranges: Task['ranges'], now: number): number | null {
    let total = 0;
    let sum = 0;
    for (const [p, l] of this.passagesOf(snapshot, ranges)) {
      total += l;
      sum += l * this.recall(p, now);
    }
    return total > 0 ? sum / total : null;
  }

  /**
   * A recitation. The latent strength moves by the app's own rule (`strengthAfter`), but on
   * what the reciter truly recalled, not on the rating they gave: a noisy "Shaky" does not
   * make them forget, and a lucky "Solid" does not make a forgotten passage held.
   */
  recite(task: Task, snapshot: Snapshot, now: number): void {
    if (task.kind === 'new') {
      for (const p of this.passagesOf(snapshot, task.ranges, true).keys()) {
        if (!this.strength[p] || task.relearn) this.strength[p] = CONFIDENCE_STRENGTH.solid;
        this.last[p] = now;
      }
      return;
    }
    for (const p of this.passagesOf(snapshot, task.ranges).keys()) {
      const outcome = confidenceOf(this.recall(p, now));
      this.strength[p] = strengthAfter(this.strength[p], outcome, calendarDaysBetween(this.last[p], now));
      this.last[p] = now;
    }
  }
}

/**
 * The other truth: the app's own curve is the right shape and only its speed is
 * off. What is held is the recorded strength decayed at the reciter's true
 * half-life (the model's own family, so the model is right but for its noise).
 */
export function curveHeld(snapshot: Snapshot, ranges: Task['ranges'], now: number, scales: Float64Array): number | null {
  let total = 0;
  let held = 0;
  for (const { start, end } of ranges) {
    for (let id = start; id <= end; id++) {
      if (snapshot.state[id] !== AyahState.Memorized) continue;
      const s = snapshot.strength[id];
      const at = snapshot.reviewedAt[id];
      const days = at ? Math.max(0, (now - at) / DAY_MS) : 0;
      total += AYAH_LINES[id];
      held += AYAH_LINES[id] * s * Math.pow(0.5, days / (halfLifeDays(s) * scales[passageOfAyah(id)]));
    }
  }
  return total > 0 ? held / total : null;
}

/** 'latent': a hidden memory the app's strength only estimates (`TrueMemory`); 'curve': the app's curve at the reciter's speed. */
export type Family = 'latent' | 'curve';

function draw(chances: Record<Confidence, number>, u: number): Confidence {
  if (u < chances.solid) return 'solid';
  if (u < chances.solid + chances.shaky) return 'shaky';
  return 'weak';
}

export type Scores = { n: number; logLoss: number; brier: number; ece: number };

type Pred = { p: Record<Confidence, number>; actual: Confidence };

export function score(preds: Pred[]): Scores {
  let ll = 0;
  let br = 0;
  const bins = Array.from({ length: 10 }, () => ({ n: 0, p: 0, hit: 0 }));
  for (const { p, actual } of preds) {
    ll -= Math.log(Math.max(1e-9, p[actual]));
    for (const r of ['solid', 'shaky', 'weak'] as const) br += (p[r] - (actual === r ? 1 : 0)) ** 2;
    const b = bins[Math.min(9, Math.floor(p.solid * 10))];
    b.n++;
    b.p += p.solid;
    b.hit += actual === 'solid' ? 1 : 0;
  }
  const n = preds.length;
  let ece = 0;
  for (const b of bins) if (b.n) ece += (b.n / n) * Math.abs(b.p / b.n - b.hit / b.n);
  return { n, logLoss: n ? ll / n : 0, brier: n ? br / n : 0, ece };
}

export type Outcome = {
  reviews: number;
  /** Share of review recitations rated Forgot, and Shaky or Forgot. */
  forgot: number;
  slipped: number;
  /** Review minutes the plan asked for over the run, a day. */
  reviewMinutes: number;
  /** New lines learned over the run. */
  newLines: number;
  /** Mean recall truly held the day after the run, over what is memorized (lines-weighted). */
  heldAtEnd: number;
};

export type Run = { outcome: Outcome; fixed: Pred[]; learned: Pred[]; memory: MemoryState };

export const EVAL_SETTINGS: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 40, goal: 'all', direction: 'end' };

/**
 * One reciter for `days`: planned by the fixed curve (`learn` false) or the
 * learned one (`learn` true). Both predictors are scored on the run's own ratings.
 */
export function runReciter(
  truth: Truth,
  opts: { learn: boolean; days: number; family?: Family; seed?: number; start?: Snapshot; settings?: PlanSettings },
): Run {
  const seed = opts.seed ?? 1;
  const family = opts.family ?? 'latent';
  const start = opts.start ?? mixedStart(21, 30);
  const settings = opts.settings ?? EVAL_SETTINGS;
  const scales = trueScales(truth, seed);
  const mind = new TrueMemory(start, scales);
  const heldNow = (snap: Snapshot, ranges: Task['ranges'], time: number) => (family === 'latent' ? mind.held(snap, ranges, time) : curveHeld(snap, ranges, time, scales));
  let memory = NO_MEMORY;
  const fixed: Pred[] = [];
  const learned: Pred[] = [];
  let reviews = 0;
  let forgot = 0;
  let slipped = 0;
  let reviewMinutes = 0;
  let lastTime = 0;
  const { snapshot } = simulate({
    start,
    settings,
    days: opts.days,
    pattern: 'mixed',
    prepare: (s) => withRecall(s, opts.learn ? recallOf(memory) : null),
    rate: (task, before, time, day, k) => {
      if (task.kind === 'new') return 'solid';
      const held = heldNow(before, task.ranges, time);
      if (held === null) return 'solid';
      return draw(ratingChances(held, truth.slope), rand(seed * 1_000_003 + day * 101 + k));
    },
    recited: (task, rating, before, time) => {
      lastTime = time;
      mind.recite(task, before, time);
      if (task.kind === 'new') return;
      reviews++;
      if (rating === 'weak') forgot++;
      if (rating !== 'solid') slipped++;
      reviewMinutes += task.minutes ?? 0;
      const obs = observationOf(before, task.ranges, time);
      if (!obs) return;
      fixed.push({ p: predictRating(NO_MEMORY, obs), actual: rating });
      learned.push({ p: predictRating(memory, obs), actual: rating });
      memory = afterReview(memory, before, task.ranges, rating, time);
    },
  });
  let lines = 0;
  for (let id = 1; id <= TOTAL_AYAHS; id++) if (snapshot.state[id] === AyahState.Memorized && start.state[id] !== AyahState.Memorized) lines += AYAH_LINES[id];
  let total = 0;
  let held = 0;
  const after = lastTime + DAY_MS;
  for (const [p, l] of mind.passagesOf(snapshot, [{ start: 1, end: TOTAL_AYAHS }])) {
    const r = family === 'latent' ? mind.recall(p, after) : (curveHeld(snapshot, [passageRange(p)], after, scales) ?? 0);
    total += l;
    held += l * r;
  }
  return {
    outcome: {
      reviews,
      forgot: reviews ? forgot / reviews : 0,
      slipped: reviews ? slipped / reviews : 0,
      reviewMinutes: reviewMinutes / opts.days,
      newLines: lines,
      heldAtEnd: total ? held / total : 0,
    },
    fixed,
    learned,
    memory,
  };
}
