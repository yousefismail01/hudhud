/**
 * The reciter's own pace: how long review, new lines and relearning really
 * take them, learned from recitations they timed.
 *
 * The plan costs everything from fixed starting assumptions (minutes per 15
 * lines of review, per new line, per relearned line: see plan.ts) multiplied by
 * `settings.speed`. This module owns that multiplier. Each timed recitation is
 * a sample: its active seconds against what the plan assumed for the same
 * lines at speed 1 (`assumedCost`). Per kind of work the recent samples give a
 * robust ratio (a recency-weighted median, so one wild session moves nothing),
 * blended with the prior by how many there are: none → the prior, a handful →
 * mostly the prior, `SUFFICIENT_SAMPLES` or more → the reciter's own figure.
 * A kind with no data of its own borrows the ratio the others show, at up to half weight.
 *
 * The prior is what the reciter had before this model existed (the old single
 * nudge's `settings.speed`), or the defaults (1) after a reset. Saved as JSON
 * in the `pace` setting; anything unreadable reads as no samples.
 */
import { READ_SECONDS_PER_LINE } from '@/lib/khatm';
import { assumedCost, type PaceKind, type PlanSettings, type Task } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import type { Confidence } from '@/lib/strength';

export type { PaceKind } from '@/lib/plan';

export const PACE_KEY = 'pace';
export const PACE_KINDS: readonly PaceKind[] = ['review', 'fresh', 'relearn'];

/**
 * Reading (a khatm, lib/khatm) is its own category beside the hifz kinds:
 * reading with the mushaf open is not recalling, so it neither lends its ratio
 * to the hifz kinds nor borrows theirs, and it is never part of
 * `settings.speed` (the plan engine never costs reading). Its samples share
 * the saved `pace` setting.
 */
export type PaceCategory = PaceKind | 'read';

/** Samples of a kind at which its estimate is the reciter's own, with no prior left in it. */
export const SUFFICIENT_SAMPLES = 8;
/** The newest samples of each kind kept in storage (older ones say little about the reciter now). */
const KEEP_PER_KIND = 24;
/** The newest samples of each kind the estimate reads. */
const USE_RECENT = 20;
/** Each sample counts this much less than the one after it. */
const RECENCY = 0.85;
/** How much a kind with no data of its own trusts the ratio the other kinds show, at most. */
const BORROW = 0.5;
/** Shorter than this is a tap through, not a recitation. */
export const MIN_SECONDS = 20;
/** The multiplier never goes beyond these, whatever the data. */
const SPEED_MIN = 0.25;
const SPEED_MAX = 4;

/**
 * Seconds per line outside which a timed recitation is not believed, by kind
 * (lines of the Madinah print, 15 a page). The assumptions are 6–12 s a line
 * of review, 4 min a new line, 2 min a relearned one.
 * - Review faster than 2 s a line is a page in 30 s: quicker than the fastest
 *   hadr recitation (about 45–60 s a page), so it was not recited through.
 *   Slower than 60 s a line is 15 min a page, five times the shaky figure:
 *   the screen was left open.
 * - New lines faster than 15 s a line is reading each a couple of times, not
 *   memorizing it; slower than 15 min a line (nearly four times the
 *   assumption) is a session left running.
 * - Relearning: half those, as its assumption is half the new pace (8 s,
 *   10 min).
 * Rejected samples are dropped, not clamped: a clamped outlier would still
 * pull the estimate toward the bound.
 */
export const SECONDS_PER_LINE: Record<PaceKind, { min: number; max: number }> = {
  review: { min: 2, max: 60 },
  fresh: { min: 15, max: 900 },
  relearn: { min: 8, max: 600 },
};

/**
 * Reading with the mushaf open, against the 5 s a line assumed: faster than
 * 1.5 s a line (a page in about 20 s) is turning pages, not reading them; slower
 * than 40 s a line (10 minutes a page) is a session left running.
 */
export const READ_SECONDS_BOUNDS = { min: 1.5, max: 40 } as const;

export type Speeds = Record<PaceKind, number>;

export type PaceSample = {
  kind: PaceCategory;
  /** Lines covered (Madinah lines, `AYAH_LINES`). */
  lines: number;
  /** Active seconds: the timer running, pauses and time in the background left out. */
  seconds: number;
  /** Minutes the plan assumed for these lines at speed 1. */
  assumed: number;
  rating: Confidence;
  /** When it was recited (ms). */
  at: number;
};

export type PaceState = {
  /** The figure each kind starts from before (and blends with while) there is data. */
  prior: Speeds;
  samples: PaceSample[];
};

export const DEFAULT_SPEEDS: Speeds = { review: 1, fresh: 1, relearn: 1 };
export const NO_PACE: PaceState = { prior: DEFAULT_SPEEDS, samples: [] };

/** The prior from a reciter's existing `settings.speed` (relearning followed new lines then). */
export function speedsFrom(speed: PlanSettings['speed']): Speeds {
  const ok = (n: unknown, fallback: number) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? clampSpeed(n) : fallback);
  const fresh = ok(speed?.fresh, 1);
  return { review: ok(speed?.review, 1), fresh, relearn: ok(speed?.relearn, fresh) };
}

const clampSpeed = (n: number) => Math.min(SPEED_MAX, Math.max(SPEED_MIN, n));
const isKind = (k: unknown): k is PaceCategory => k === 'review' || k === 'fresh' || k === 'relearn' || k === 'read';
const isRating = (r: unknown): r is Confidence => r === 'solid' || r === 'shaky' || r === 'weak';
const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

/**
 * Reads the saved `pace` setting. Missing or unreadable → no samples, with
 * `fallback` (the reciter's existing speeds) as the prior; a damaged sample is
 * dropped, never thrown on.
 */
export function readPace(text: string | null | undefined, fallback: Speeds = DEFAULT_SPEEDS): PaceState {
  let value: unknown = null;
  try {
    value = text ? JSON.parse(text) : null;
  } catch {
    value = null;
  }
  if (!value || typeof value !== 'object') return { prior: fallback, samples: [] };
  const raw = value as { prior?: unknown; samples?: unknown };
  const p = (raw.prior && typeof raw.prior === 'object' ? raw.prior : {}) as Partial<Record<PaceKind, unknown>>;
  const prior: Speeds = {
    review: positive(p.review) ? clampSpeed(p.review) : fallback.review,
    fresh: positive(p.fresh) ? clampSpeed(p.fresh) : fallback.fresh,
    relearn: positive(p.relearn) ? clampSpeed(p.relearn) : fallback.relearn,
  };
  const samples: PaceSample[] = [];
  for (const s of Array.isArray(raw.samples) ? raw.samples : []) {
    if (!s || typeof s !== 'object') continue;
    const { kind, lines, seconds, assumed, rating, at } = s as Partial<PaceSample>;
    if (!isKind(kind) || !positive(lines) || !positive(seconds) || !positive(assumed) || !isRating(rating) || !positive(at)) continue;
    samples.push({ kind, lines, seconds, assumed, rating, at });
  }
  return { prior, samples: trim(samples) };
}

/** Oldest first, at most KEEP_PER_KIND of each kind (the newest). */
function trim(samples: PaceSample[]): PaceSample[] {
  const sorted = [...samples].sort((a, b) => a.at - b.at);
  const left: Record<PaceCategory, number> = { review: KEEP_PER_KIND, fresh: KEEP_PER_KIND, relearn: KEEP_PER_KIND, read: KEEP_PER_KIND };
  const kept: PaceSample[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const s = sorted[i];
    if (left[s.kind] <= 0) continue;
    left[s.kind]--;
    kept.push(s);
  }
  return kept.reverse();
}

/**
 * The sample a timed recitation of `task` gives, or null when it gives none:
 * untimed (`seconds` null), a tap through (under MIN_SECONDS), nothing the
 * plan costs, or a pace outside SECONDS_PER_LINE. A task mixing kinds
 * (relearning then new lines) counts for the kind most of its minutes were.
 * `snapshot` is progress before the recitation, as the plan saw it.
 */
export function sampleOf(input: { task: Task; snapshot: Snapshot; now: number; seconds: number | null; rating: Confidence }): PaceSample | null {
  const { task, snapshot, now, seconds, rating } = input;
  if (seconds === null || !Number.isFinite(seconds) || seconds < MIN_SECONDS) return null;
  const cost = assumedCost(task, snapshot, now);
  let kind: PaceKind = 'review';
  let lines = 0;
  let assumed = 0;
  for (const k of PACE_KINDS) {
    lines += cost[k].lines;
    assumed += cost[k].minutes;
    if (cost[k].minutes > cost[kind].minutes) kind = k;
  }
  if (lines <= 0 || assumed <= 0) return null;
  const perLine = seconds / lines;
  const bounds = SECONDS_PER_LINE[kind];
  if (perLine < bounds.min || perLine > bounds.max) return null;
  return { kind, lines, seconds: Math.round(seconds), assumed, rating, at: now };
}

/**
 * The sample a timed reading of `lines` lines gives, or null: untimed, a tap
 * through (under MIN_SECONDS), or a pace outside READ_SECONDS_BOUNDS. Reading
 * is not rated; samples carry 'solid' so the shared format holds.
 */
export function readSampleOf(input: { lines: number; seconds: number | null; at: number }): PaceSample | null {
  const { lines, seconds, at } = input;
  if (seconds === null || !Number.isFinite(seconds) || seconds < MIN_SECONDS || !(lines > 0)) return null;
  const perLine = seconds / lines;
  if (perLine < READ_SECONDS_BOUNDS.min || perLine > READ_SECONDS_BOUNDS.max) return null;
  return { kind: 'read', lines, seconds: Math.round(seconds), assumed: (lines * READ_SECONDS_PER_LINE) / 60, rating: 'solid', at };
}

/** The state with one more sample (older ones of its kind dropped past KEEP_PER_KIND). */
export function addSample(state: PaceState, sample: PaceSample): PaceState {
  return { prior: state.prior, samples: trim([...state.samples, sample]) };
}

/** Measured over assumed: 1 as assumed, 2 twice as long. */
const ratioOf = (s: PaceSample) => s.seconds / 60 / s.assumed;

/** The weighted median of `values` (weights > 0). */
function weightedMedian(values: { v: number; w: number }[]): number {
  const sorted = [...values].sort((a, b) => a.v - b.v);
  const total = sorted.reduce((sum, x) => sum + x.w, 0);
  let run = 0;
  for (const x of sorted) {
    run += x.w;
    if (run >= total / 2) return x.v;
  }
  return sorted[sorted.length - 1].v;
}

/**
 * A kind's own figure from its samples alone: the recency-weighted median of
 * log ratios of the newest USE_RECENT, and how many went into it. A "Forgot"
 * recitation counts only when it was slower than the rest say (or than
 * `fallback`, with no others): stopping early because it would not come is
 * not a fast pace, but needing longer is real.
 */
function ownOf(samples: PaceSample[], fallback: number): { log: number; n: number } | null {
  const recent = samples.slice(-USE_RECENT);
  const weigh = (list: PaceSample[]) => list.map((s) => ({ v: Math.log(ratioOf(s)), w: Math.pow(RECENCY, recent.length - 1 - recent.indexOf(s)) }));
  const kept = recent.filter((s) => s.rating !== 'weak');
  const floor = kept.length ? weightedMedian(weigh(kept)) : Math.log(fallback);
  const used = [...kept, ...recent.filter((s) => s.rating === 'weak' && Math.log(ratioOf(s)) >= floor)];
  if (used.length === 0) return null;
  return { log: weightedMedian(weigh(used)), n: used.length };
}

export type PaceEstimate = {
  /** The multiplier the plan uses for this kind. */
  speed: number;
  /** 0 (the prior alone) to 1 (the reciter's own figure). Below 1, say "about". */
  confidence: number;
  /** Samples of this kind that went into it. */
  samples: number;
};

/** Each kind's multiplier and how sure it is. */
export function estimate(state: PaceState): Record<PaceKind, PaceEstimate> {
  const own = {} as Record<PaceKind, { log: number; c: number; n: number } | null>;
  for (const k of PACE_KINDS) {
    const found = ownOf(
      state.samples.filter((s) => s.kind === k),
      state.prior[k],
    );
    own[k] = found ? { log: found.log, c: Math.min(1, found.n / SUFFICIENT_SAMPLES), n: found.n } : null;
  }
  const out = {} as Record<PaceKind, PaceEstimate>;
  for (const k of PACE_KINDS) {
    const mine = own[k];
    const c = mine?.c ?? 0;
    // The ratio the other kinds show, weighted by how sure each is; trusted at most BORROW.
    let weight = 0;
    let sum = 0;
    let best = 0;
    for (const j of PACE_KINDS) {
      const other = own[j];
      if (j === k || !other) continue;
      weight += other.c;
      sum += other.c * other.log;
      best = Math.max(best, other.c);
    }
    // Only a kind with no samples of its own borrows: one with some is better served by its own,
    // and a quick session of new lines should not make review look quicker.
    const b = !mine && weight > 0 ? BORROW * best : 0;
    const base = b > 0 ? b * (sum / weight) + (1 - b) * Math.log(state.prior[k]) : Math.log(state.prior[k]);
    const log = c * (mine?.log ?? 0) + (1 - c) * base;
    out[k] = {
      speed: Math.round(clampSpeed(Math.exp(log)) * 1000) / 1000,
      confidence: c + (1 - c) * b,
      samples: mine?.n ?? 0,
    };
  }
  return out;
}

/** Reading's multiplier and how sure it is: its own samples only, against the default (1). */
export function readEstimate(state: PaceState): PaceEstimate {
  const own = ownOf(
    state.samples.filter((s) => s.kind === 'read'),
    1,
  );
  const c = own ? Math.min(1, own.n / SUFFICIENT_SAMPLES) : 0;
  return { speed: Math.round(clampSpeed(Math.exp(c * (own?.log ?? 0))) * 1000) / 1000, confidence: c, samples: own?.n ?? 0 };
}

/** The reading multiplier the khatm's minutes use (1 as assumed). */
export function readSpeedOf(state: PaceState): number {
  return readEstimate(state).speed;
}

/** The plan's `settings.speed`, from the model. */
export function speedOf(state: PaceState): PlanSettings['speed'] {
  const e = estimate(state);
  return { review: e.review.speed, fresh: e.fresh.speed, relearn: e.relearn.speed };
}

/** True when the two speeds would cost the plan the same. */
export function sameSpeed(a: PlanSettings['speed'], b: PlanSettings['speed']): boolean {
  return a.review === b.review && a.fresh === b.fresh && (a.relearn ?? a.fresh) === (b.relearn ?? b.fresh);
}

/**
 * Assumed seconds a line at speed 1, as shown to the reciter: review of
 * material known well (most review), a new line, a relearned line. These are
 * the plan's assumptions (STRONG_PAGE_MINUTES / 15, NEW_LINE_MINUTES,
 * RELEARN_LINE_MINUTES); `pace.test.ts` checks they match `assumedCost`.
 */
export const SHOWN_SECONDS_PER_LINE: Record<PaceKind, number> = { review: 6, fresh: 240, relearn: 120 };

export type PaceView = Record<PaceCategory, PaceEstimate & { secondsPerLine: number; sure: boolean }> & {
  /** No timed recitation yet. */
  empty: boolean;
  /** Nothing to reset: no samples and the default prior. */
  atDefaults: boolean;
};

/** What Settings shows: each kind's pace a line, and whether it is still being learned. */
export function paceView(state: PaceState): PaceView {
  const e = estimate(state);
  const view = {} as PaceView;
  // `sure`: enough of its own samples that the figure is the reciter's, not "about".
  for (const k of PACE_KINDS) view[k] = { ...e[k], secondsPerLine: SHOWN_SECONDS_PER_LINE[k] * e[k].speed, sure: e[k].samples >= SUFFICIENT_SAMPLES };
  const read = readEstimate(state);
  view.read = { ...read, secondsPerLine: READ_SECONDS_PER_LINE * read.speed, sure: read.samples >= SUFFICIENT_SAMPLES };
  view.empty = state.samples.length === 0;
  view.atDefaults = view.empty && PACE_KINDS.every((k) => state.prior[k] === DEFAULT_SPEEDS[k]);
  return view;
}

/** "8 sec", "4 min", "2.5 min": a line's time, short. */
export function perLineText(seconds: number): string {
  if (seconds < 59.5) return `${Math.max(1, Math.round(seconds))} sec`;
  const minutes = seconds / 60;
  const shown = minutes < 10 ? Math.round(minutes * 2) / 2 : Math.round(minutes);
  return `${shown} min`;
}
