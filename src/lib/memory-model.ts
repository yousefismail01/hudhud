/**
 * How this reciter remembers: a calibration of the fixed forgetting curve
 * (`halfLifeDays` in lib/strength), learned from their own review ratings.
 *
 * The plan decays recorded strength with one formula for everyone. Here each
 * review is evidence about how much longer or shorter than that formula this
 * reciter (and this passage) holds: the half-life is multiplied by
 * exp(reciter + passage), two numbers in log space, each a Gaussian belief
 * (mean, variance). With no evidence both are 0 and the multiplier is exactly 1,
 * so nothing changes for a reciter who has never been observed.
 *
 * A review gives: the passages it covered (weighted by lines), each ayah's
 * recorded strength before it and the time since its previous review, and the
 * rating. The model predicts the strength the reciter holds now (the decayed
 * strength, weighted by lines over the task) and turns it into the chance of
 * each rating with an ordinal logistic around the app's own thresholds
 * (`confidenceOf`: 0.75 solid, 0.45 shaky). Each rating then moves both beliefs
 * by one Laplace (Kalman-style) step, sharing the update by their variances:
 * early ratings mostly move the reciter, a passage moves once it has been seen
 * often and keeps surprising. The prior is today's formula; the posterior is
 * the blend towards the reciter's own curve as evidence accumulates, the role
 * `SUFFICIENT_SAMPLES` plays for pace.
 *
 * A passage's prior is wider where it has many mutashabihat (verses that
 * resemble verses elsewhere: lib/similar), so a passage known to be easily
 * confused moves sooner; its prior mean stays 0, so the seed changes nothing
 * until ratings say so.
 *
 * Only reviews of material last recited Solid are evidence (`HELD_FROM`).
 *
 * The gate. `memory-eval.test.ts` simulates reciters with known forgetting
 * (average, fast, slow, some hard passages) and compares the fixed and learned
 * curves: log-loss, Brier and calibration of the predicted rating on held-out
 * reviews, and 180-day outcomes (forgotten reviews, review minutes, new lines,
 * what is truly held at the end). The learned curve goes into the plan only if
 * it is better on prediction and not worse on outcomes for every reciter type;
 * `LEARNED_IN_PLAN` records the verdict and the test checks it. It is false:
 * the learned curve predicts ratings a little better, but planning by it did
 * not keep hard passages better within the same minutes (see the test's table).
 *
 * What is kept meanwhile is the evidence, not the model: each review's
 * passages, strengths before, gaps and rating (`addEvidence`, the
 * `memory_log` setting, newest `MAX_EVIDENCE`, tolerant `readEvidence`,
 * written inside the recitation's commit and carried in the backup like every
 * setting), because the log and progress keep neither the strength before a
 * review nor the gap. `replay` rebuilds the model from it, so the gate can be
 * run on real ratings. The plan reads a model only as `Snapshot.recall`
 * (`recallOf`): a half-life multiplier per ayah, O(1) to read, absent today.
 */
import { AYAH_LINES, passageOfAyah, passageRange, TOTAL_AYAHS, TOTAL_PASSAGES } from '@/data/quran';
import type { AyahRange } from '@/data/quran';
import { countSimilarAyahs } from '@/lib/similar';
import type { Snapshot } from '@/lib/snapshot';
import { AyahState, type Confidence, DAY_MS, halfLifeDays } from '@/lib/strength';

/** The retired setting that kept each review's evidence; now derived from the log's undo data (lib/rewind `evidenceOfLog`). */
export const MEMORY_LOG_KEY = 'memory_log';

/** Prior standard deviation of the reciter's log multiplier: ×0.37 to ×2.7 within two. */
const RECITER_SD = 0.5;
/** Prior standard deviation of a passage's own log multiplier, before its resemblances widen it. */
const PASSAGE_SD = 0.35;
/** A passage whose every ayah resembles another verse has a prior this much wider (in sd). */
const SIMILAR_WIDEN = 0.5;
/** How sharply the chance of a rating turns at the thresholds (per unit of strength). */
export const RATING_SLOPE = 20;
/** The app's rating thresholds (`confidenceOf`). */
const SHAKY_FROM = 0.45;
const SOLID_FROM = 0.75;
/** The multiplier never goes beyond these, whatever the data. */
const SCALE_MIN = 1 / 3;
const SCALE_MAX = 3;
/** A belief's variance never falls below this, so the model keeps following a reciter who changes. */
const MIN_VARIANCE = 0.003;
/**
 * Only material last recited Solid is evidence. A rating below what was recorded
 * after a Shaky or Forgot (0.6, 0.3) cannot be explained by any half-life, as the
 * decayed strength never rises above the recorded one: such reviews would push
 * the multiplier up without end (seen in the evaluation), so they are left out.
 */
const HELD_FROM = 0.9 - 1e-3;
/** A review is evidence only when most of it (by lines) is such material. */
const EVIDENCE_SHARE = 0.8;
/** A review this soon after the last one (in days) says nothing about forgetting. */
const MIN_GAP_DAYS = 0.5;

/** One Gaussian belief in log space: mean, variance, ratings that moved it. */
export type Belief = { mu: number; v: number; n: number };

export type MemoryState = {
  reciter: Belief;
  /** Passages that have been observed, by number. Absent: the prior. */
  passages: Record<number, Belief>;
};

export const NO_MEMORY: MemoryState = { reciter: { mu: 0, v: RECITER_SD * RECITER_SD, n: 0 }, passages: {} };

const LOG_MIN = Math.log(SCALE_MIN);
const LOG_MAX = Math.log(SCALE_MAX);
const clampLog = (x: number) => Math.min(LOG_MAX, Math.max(LOG_MIN, x));

/**
 * Whether the learned curve plans the day (the gate's verdict, checked by
 * memory-eval.test.ts). False: the store sets no `Snapshot.recall`, so every
 * plan, figure and screen is today's formula.
 */
export const LEARNED_IN_PLAN = false;

/** True when nothing has been learned: the plan is today's formula exactly. */
export function hasEvidence(state: MemoryState): boolean {
  return state.reciter.n > 0;
}

const priorCache = new Float64Array(TOTAL_PASSAGES + 1);
/** A passage's prior variance: wider where its ayahs resemble verses elsewhere. */
export function passagePrior(n: number): number {
  if (priorCache[n]) return priorCache[n];
  const r = passageRange(n);
  const share = countSimilarAyahs([r]) / (r.end - r.start + 1);
  const sd = PASSAGE_SD * (1 + SIMILAR_WIDEN * share);
  priorCache[n] = sd * sd;
  return priorCache[n];
}

function beliefOf(state: MemoryState, passage: number): Belief {
  return state.passages[passage] ?? { mu: 0, v: passagePrior(passage), n: 0 };
}

/** The half-life multiplier for a passage. */
export function scaleOf(state: MemoryState, passage: number): number {
  return Math.exp(clampLog(state.reciter.mu + (state.passages[passage]?.mu ?? 0)));
}

const recallMemo = new WeakMap<MemoryState, Float32Array | null>();

/**
 * The half-life multiplier for every ayah (index 0 unused), for `Snapshot.recall`,
 * or null when nothing has been learned (today's formula, unchanged). One array per state.
 */
export function recallOf(state: MemoryState): Float32Array | null {
  if (recallMemo.has(state)) return recallMemo.get(state)!;
  let out: Float32Array | null = null;
  if (hasEvidence(state)) {
    out = new Float32Array(TOTAL_AYAHS + 1);
    for (let p = 1; p <= TOTAL_PASSAGES; p++) {
      const { start, end } = passageRange(p);
      out.fill(scaleOf(state, p), start, end + 1);
    }
  }
  recallMemo.set(state, out);
  return out;
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

/** The chance of each rating when the reciter holds `held` (0–1) of it now. */
export function ratingChances(held: number, slope = RATING_SLOPE): Record<Confidence, number> {
  const atLeastShaky = sigmoid(slope * (held - SHAKY_FROM));
  const solid = sigmoid(slope * (held - SOLID_FROM));
  return { solid, shaky: Math.max(0, atLeastShaky - solid), weak: 1 - atLeastShaky };
}

/**
 * What one review says, as kept: when, the rating, and for each passage the
 * memorized ayahs reviewed before (not today) grouped by their strength before
 * and the days since their last review: [passage, lines, strength, days].
 */
export type Evidence = { at: number; rating: Confidence; a: [number, number, number, number][] };

/** The evidence in a review of `ranges` at `now`, from progress before it; null when there is none (new lines, relearning, a same-day repeat). */
export function evidenceOf(snapshot: Snapshot, ranges: AyahRange[], rating: Confidence, now: number): Evidence | null {
  const ids: number[] = [];
  const seen = new Set<number>();
  for (const { start, end } of ranges)
    for (let id = Math.max(1, start); id <= Math.min(TOTAL_AYAHS, end); id++) {
      if (seen.has(id) || snapshot.heart?.[id]) continue;
      seen.add(id);
      ids.push(id);
    }
  return evidenceOfAyahs(now, rating, ids, (id) => (snapshot.state[id] === AyahState.Memorized ? [snapshot.strength[id], snapshot.reviewedAt[id]] : null));
}

/**
 * The one grouping of a review's evidence: `before(id)` gives a memorized ayah's strength and last
 * review before it (null when not memorized). Shared by a recitation as it happens (`evidenceOf`) and
 * by the log's undo data read back (lib/rewind `evidenceOfLog`), so both give the same entry.
 */
export function evidenceOfAyahs(now: number, rating: Confidence, ids: Iterable<number>, before: (id: number) => [number, number] | null): Evidence | null {
  const groups = new Map<string, [number, number, number, number]>();
  for (const id of ids) {
    const prior = before(id);
    if (!prior) continue;
    const at = prior[1];
    if (!at) continue;
    const days = Math.round(((now - at) / DAY_MS) * 10) / 10;
    if (!(days >= MIN_GAP_DAYS)) continue;
    const p = passageOfAyah(id);
    const strength = Math.round(prior[0] * 1000) / 1000;
    const key = `${p}|${strength}|${days}`;
    const g = groups.get(key);
    if (g) g[1] += AYAH_LINES[id];
    else groups.set(key, [p, AYAH_LINES[id], strength, days]);
  }
  if (!groups.size) return null;
  const a = [...groups.values()].map(([p, l, st, d]) => [p, Math.round(l * 100) / 100, st, d] as [number, number, number, number]);
  return { at: now, rating, a };
}

/** What the model learns from: the ayahs of a review, flattened [strength, days, lines, passage, …]. */
export type Observation = { ayahs: Float64Array };

/** The part of a review the model learns from (`HELD_FROM`, `EVIDENCE_SHARE`), or null. */
export function observationFrom(evidence: Evidence | null): Observation | null {
  if (!evidence) return null;
  const values: number[] = [];
  let all = 0;
  let held = 0;
  for (const [p, l, st, d] of evidence.a) {
    all += l;
    if (st < HELD_FROM) continue;
    held += l;
    values.push(st, d, l, p);
  }
  if (!values.length || held < EVIDENCE_SHARE * all) return null;
  return { ayahs: Float64Array.from(values) };
}

/** The observation in a review of `ranges` at `now`, from progress before it. */
export function observationOf(snapshot: Snapshot, ranges: AyahRange[], now: number): Observation | null {
  return observationFrom(evidenceOf(snapshot, ranges, 'solid', now));
}

/** Evidence kept: about a year of daily review. */
export const MAX_EVIDENCE = 400;

const isRating = (r: unknown): r is Confidence => r === 'solid' || r === 'shaky' || r === 'weak';
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/**
 * The retired `memory_log` setting, oldest first: read only for sessions whose log row keeps no undo
 * data (lib/rewind `evidenceOfLog`); nothing writes it any more. Missing or unreadable → none; a damaged entry is dropped, never thrown on. Missing or unreadable → none; a damaged entry is dropped, never thrown on. */
export function readEvidence(text: string | null | undefined): Evidence[] {
  let value: unknown = null;
  try {
    value = text ? JSON.parse(text) : null;
  } catch {
    value = null;
  }
  const list = value && typeof value === 'object' && Array.isArray((value as { e?: unknown }).e) ? (value as { e: unknown[] }).e : [];
  const out: Evidence[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const { at, rating, a } = raw as Partial<Evidence>;
    if (!finite(at) || at <= 0 || !isRating(rating) || !Array.isArray(a)) continue;
    const groups = a.filter(
      (g): g is [number, number, number, number] =>
        Array.isArray(g) && g.length === 4 && g.every(finite) && Number.isInteger(g[0]) && g[0] >= 1 && g[0] <= TOTAL_PASSAGES && g[1] > 0 && g[2] >= 0 && g[2] <= 1 && g[3] >= 0,
    );
    if (groups.length) out.push({ at, rating, a: groups });
  }
  out.sort((x, y) => x.at - y.at);
  return out.slice(-MAX_EVIDENCE);
}

/** The `memory_log` setting's text. */
export function writeEvidence(list: readonly Evidence[]): string {
  return JSON.stringify({ v: 1, e: list });
}

/** The log with this review's evidence added (the same list when it gives none). */
export function addEvidence(list: readonly Evidence[], evidence: Evidence | null): readonly Evidence[] {
  if (!evidence) return list;
  const next = [...list, evidence];
  return next.length > MAX_EVIDENCE ? next.slice(next.length - MAX_EVIDENCE) : next;
}

/** The log without the evidence of the session recited at `at` (a deleted History entry); the same list when it has none. */
export function withoutEvidenceAt(list: readonly Evidence[], at: number): readonly Evidence[] {
  return list.some((e) => e.at === at) ? list.filter((e) => e.at !== at) : list;
}

/** The model the kept evidence gives, in order. */
export function replay(list: readonly Evidence[]): MemoryState {
  let state = NO_MEMORY;
  for (const e of list) {
    const obs = observationFrom(e);
    if (obs) state = observe(state, obs, e.rating);
  }
  return state;
}

/** Strength held now (lines-weighted over the task), and its derivative per passage's log multiplier. */
function predict(state: MemoryState, obs: Observation): { held: number; grad: Map<number, number> } {
  let total = 0;
  let held = 0;
  const grad = new Map<number, number>();
  const a = obs.ayahs;
  for (let i = 0; i < a.length; i += 4) {
    const s = a[i];
    const t = a[i + 1];
    const l = a[i + 2];
    const p = a[i + 3];
    const h = halfLifeDays(s) * scaleOf(state, p);
    const e = s * Math.pow(0.5, t / h);
    total += l;
    held += l * e;
    grad.set(p, (grad.get(p) ?? 0) + l * e * Math.LN2 * (t / h));
  }
  if (total <= 0) return { held: 0, grad };
  for (const [p, g] of grad) grad.set(p, g / total);
  return { held: held / total, grad };
}

/** The chance of each rating this model gives the review before seeing it. */
export function predictRating(state: MemoryState, obs: Observation): Record<Confidence, number> {
  return ratingChances(predict(state, obs).held);
}

/** The model after seeing `rating` for `obs`. Returns the same state when the review says nothing. */
export function observe(state: MemoryState, obs: Observation, rating: Confidence): MemoryState {
  const { held, grad } = predict(state, obs);
  const z1 = RATING_SLOPE * (held - SHAKY_FROM);
  const z2 = RATING_SLOPE * (held - SOLID_FROM);
  const s1 = sigmoid(z1);
  const s2 = sigmoid(z2);
  // dP/d(held) for each rating.
  const d1 = RATING_SLOPE * s1 * (1 - s1);
  const d2 = RATING_SLOPE * s2 * (1 - s2);
  const P = { solid: s2, shaky: Math.max(1e-6, s1 - s2), weak: Math.max(1e-6, 1 - s1) };
  const dP = { solid: d2, shaky: d1 - d2, weak: -d1 };
  const pr = Math.max(1e-6, P[rating]);
  const g = dP[rating] / pr;
  // Fisher information of the rating about the held strength (always ≥ 0).
  const info = (dP.solid * dP.solid) / Math.max(1e-6, P.solid) + (dP.shaky * dP.shaky) / P.shaky + (dP.weak * dP.weak) / P.weak;
  let D = 0;
  for (const w of grad.values()) D += w;
  if (!(D > 1e-9)) return state;
  const reciter = state.reciter;
  let S = D * D * reciter.v;
  const beliefs = new Map<number, Belief>();
  for (const [p, w] of grad) {
    const b = beliefOf(state, p);
    beliefs.set(p, b);
    S += w * w * b.v;
  }
  const denom = 1 + info * S;
  const move = (b: Belief, a: number): Belief => {
    const ca = b.v * a;
    return {
      mu: clampLog(b.mu + (ca * g) / denom),
      v: Math.max(MIN_VARIANCE, b.v - (ca * ca * info) / denom),
      n: b.n + 1,
    };
  };
  const passages = { ...state.passages };
  for (const [p, w] of grad) passages[p] = move(beliefs.get(p)!, w);
  return { reciter: move(reciter, D), passages };
}

/** The model after a recitation of `ranges` rated `rating`, from progress before it (`snapshot`). */
export function afterReview(state: MemoryState, snapshot: Snapshot, ranges: AyahRange[], rating: Confidence, now: number): MemoryState {
  const obs = observationOf(snapshot, ranges, now);
  return obs ? observe(state, obs, rating) : state;
}
