/**
 * Pooled ratings: opt-in, anonymous, so a new reciter can start from what many
 * reciters' recitations say rather than from the app's guesses alone. Pure: the
 * phone's side of it is src/state/pooled.tsx, the server's
 * supabase/migrations/20261116300000_pooled_ratings.sql.
 *
 * **Collected, not used yet** (the owner's decision: "collected but not shown
 * yet", until there is enough data). `USE_POOLED_PRIORS` is false: nothing
 * here reaches the plan, the pace model or any screen but the consent sheet.
 *
 * What is sent, and nothing else:
 *   * One `PooledRecord` per passage a recitation covered: the passage number,
 *     the kind (new, review, relearn), how long since it was last recited and
 *     how strong it was then (both in coarse buckets), the rating, and once
 *     per timed recitation its seconds a line (a bucket). Plus the app
 *     version. No time: the server stamps the week it arrived. No account,
 *     handle, title, log id, plan, friend or group.
 *   * With a random install key (`newKey`), 128 bits made on the phone, not
 *     the account id and not the backup's install id; a new one each year
 *     (`KEY_YEARS`). The server keeps only its SHA-256, which counts distinct
 *     phones and lets "Delete what I sent" find this phone's rows.
 *   * Always signed out: the request carries the publishable key and no
 *     session, and the server lets only the signed-out role write. So a
 *     signed-in reciter's records cannot be joined to their account even by
 *     the server.
 *   * Queued on the phone and sent once a week (`SEND_EVERY_DAYS`).
 *
 * Off by default. Turning it off empties the queue and sends nothing more;
 * "Delete what I sent" deletes every row the keys still held made.
 *
 * ## Turning it on (USE_POOLED_PRIORS)
 *
 * The evidence to ask for first, all of it:
 *   1. Enough phones: at least `GATE.installs` (1000) distinct phones over at
 *      least `GATE.weeks` (8) weeks, and a pooled difficulty for at least
 *      `GATE.passages` (300) of the 556 passages (each cell already needs
 *      `POOLED_K` phones to be shown at all).
 *   2. It predicts: split the raw rows by contributor (the owner can, in the
 *      SQL editor), fit `priorsOf` on 80% of phones and score the other 20%:
 *      predicting Shaky/Forgot from gap and strength with the passage's
 *      multiplier must beat the same without it in log loss by at least 2%,
 *      and stay calibrated (predicted vs seen failure within 5 points in
 *      every gap bucket).
 *   3. Pace: for held-out phones, the pooled pace as the prior must give a
 *      smaller median error of their first 8 timed recitations than speed 1.
 *   4. The owner says yes: it changes every new reciter's first plan.
 *
 * ## How it plugs in (when on)
 *
 *   * The pace model (lib/pace): a reciter with no samples starts from
 *     `pooledSpeeds(priors)` instead of 1, as the `fallback` of `readPace` for
 *     a reciter with no saved pace, so the prior is still blended away by
 *     their own samples (`SUFFICIENT_SAMPLES`). A kind the pool knows nothing
 *     of keeps 1.
 *   * The memory model (src/lib/memory-model.ts, built separately): take a
 *     `PooledPriors` and read `reviewDifficulty[passage]` as a multiplier on
 *     the odds of a lapse (or divide a passage's starting half-life by it);
 *     `null` means typical (1). `recall` is the pooled curve by gap and
 *     strength, the shape a starting forgetting curve can be fitted to before
 *     a reciter has history of their own. Their own history must always win
 *     as it grows, as the pace model's blend does.
 */
import { passageOfAyah, TOTAL_PASSAGES } from '@/data/quran';
import { sampleOf, SHOWN_SECONDS_PER_LINE } from '@/lib/pace';
import type { PaceKind, Task } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween, type Confidence, DAY_MS, effectiveStrength } from '@/lib/strength';

/** The switch. False: pooled priors are fetched and kept, never used. See the doc comment for the evidence it needs. */
export const USE_POOLED_PRIORS = false;

/** The evidence gate's numbers (see the doc comment). */
export const GATE = { installs: 1000, weeks: 8, passages: 300 } as const;

/** A cell is shown only when at least this many phones made it (the server's `pooled_k()`). */
export const POOLED_K = 20;
/** The server's limits (`pooled_batch_max`, `pooled_records_per_day`), so the phone never sends what it would refuse. */
export const BATCH_MAX = 1000;
export const RECORDS_PER_DAY = 1500;
/** Queued records are sent once this many days after the first was queued. */
export const SEND_EVERY_DAYS = 7;
/** The pooled aggregate is fetched again after this many days. */
export const PRIORS_EVERY_DAYS = 7;
/** A new install key each year; the last one is kept a second year so "Delete what I sent" still reaches its rows. */
export const KEY_DAYS = 365;
export const KEY_YEARS = 2;
/** The most the phone queues; past it the oldest go (a phone offline for months). */
export const OUTBOX_MAX = RECORDS_PER_DAY;

export type PooledKind = 'new' | 'review' | 'relearn';
export type PooledRating = 'solid' | 'shaky' | 'forgot';

/** One record exactly as sent. The server refuses anything else (`pooled_record_ok`). */
export type PooledRecord = {
  /** Passage (ruku') 1–556. */
  passage: number;
  kind: PooledKind;
  /** Days since it was last recited, as `GAP_BUCKETS`' index; null for new lines. */
  gap: number | null;
  /** Its strength just before, as `STRENGTH_EDGES`' index; null for new lines. */
  strength: number | null;
  rating: PooledRating;
  /** Seconds a line, as `PACE_EDGES`' index: once per timed recitation, else null. */
  pace: number | null;
  version: string;
};

// ---------------------------------------------------------------------------
// Buckets. Coarse on purpose: a record must not be able to say much.

/** Gap buckets by their last day: 0–1, 2–4, 5–13, 14–29, 30–59, 60 and more (FIRM_GAP_DAYS 5 and SETTLED_GAP_DAYS 14 are edges). */
export const GAP_BUCKETS = [1, 4, 13, 29, 59] as const;
export const GAP_WORDS = ['0–1 days', '2–4 days', '5–13 days', '14–29 days', '30–59 days', '60+ days'] as const;
/** Strength edges: rescue 0.45, repair 0.65, 0.8, firm 0.93. */
export const STRENGTH_EDGES = [0.45, 0.65, 0.8, 0.93] as const;
/** Seconds-a-line edges, about ×1.5 apart: 19 buckets from under 2 s to 768 s and more. */
export const PACE_EDGES = [2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256, 384, 512, 768] as const;

export function gapBucket(days: number): number {
  const i = GAP_BUCKETS.findIndex((last) => days <= last);
  return i < 0 ? GAP_BUCKETS.length : i;
}

export function strengthBucket(s: number): number {
  const i = STRENGTH_EDGES.findIndex((edge) => s < edge);
  return i < 0 ? STRENGTH_EDGES.length : i;
}

export function paceBucket(secondsPerLine: number): number {
  const i = PACE_EDGES.findIndex((edge) => secondsPerLine < edge);
  return i < 0 ? PACE_EDGES.length : i;
}

/** A bucket's middle in seconds a line (the geometric mean of its edges; the end buckets take the next step out). */
export function paceSeconds(bucket: number): number {
  const lo = bucket === 0 ? PACE_EDGES[0] / 1.5 : PACE_EDGES[bucket - 1];
  const hi = bucket >= PACE_EDGES.length ? PACE_EDGES[PACE_EDGES.length - 1] * 1.5 : PACE_EDGES[bucket];
  return Math.sqrt(lo * hi);
}

const RATING: Record<Confidence, PooledRating> = { solid: 'solid', shaky: 'shaky', weak: 'forgot' };
const OF_PACE: Record<PaceKind, PooledKind> = { review: 'review', fresh: 'new', relearn: 'relearn' };

// ---------------------------------------------------------------------------
// From a recitation to records.

/**
 * The records one recitation gives: one per passage it covered. `snapshot`
 * is progress before the recitation (as the plan saw it), `now` when it was
 * recited, `seconds` its active time (null when untimed). A passage's kind is
 * what most of the ayahs recited in it were (not started: new; forgotten:
 * relearn; memorized: review); its gap is from the oldest of those ayahs, as
 * the plan counts a passage recited in part; its strength their mean,
 * decayed to `now`. A passage whose last recitation is unknown gives no
 * record, and nor does one day's part of a long ayah.
 */
export function recordsOf(input: { task: Task; snapshot: Snapshot; now: number; seconds: number | null; rating: Confidence; version: string }): PooledRecord[] {
  const { task, snapshot, now, seconds, rating, version } = input;
  if (task.part || !versionOk(version)) return [];
  type Acc = { ids: number[][] };
  const byPassage = new Map<number, Acc>();
  for (const range of task.ranges) {
    for (let id = Math.max(1, range.start); id <= range.end && id < snapshot.state.length; id++) {
      const p = passageOfAyah(id);
      let acc = byPassage.get(p);
      if (!acc) byPassage.set(p, (acc = { ids: [[], [], []] }));
      acc.ids[snapshot.state[id]]?.push(id);
    }
  }
  const out: PooledRecord[] = [];
  for (const [passage, acc] of [...byPassage].sort((a, b) => a[0] - b[0])) {
    const [fresh, relearn, review] = acc.ids;
    // Most of the ayahs; a tie goes to review, then relearning.
    const state = review.length >= relearn.length && review.length >= fresh.length ? AyahState.Memorized : relearn.length >= fresh.length ? AyahState.Memorizing : AyahState.NotStarted;
    const kind: PooledKind = state === AyahState.Memorized ? 'review' : state === AyahState.Memorizing ? 'relearn' : 'new';
    if (kind === 'new') {
      out.push({ passage, kind, gap: null, strength: null, rating: RATING[rating], pace: null, version });
      continue;
    }
    const ids = acc.ids[state];
    let oldest = Infinity;
    let sum = 0;
    for (const id of ids) {
      const at = snapshot.reviewedAt[id];
      if (!at) {
        oldest = 0;
        break;
      }
      oldest = Math.min(oldest, at);
      sum += effectiveStrength(snapshot.strength[id], at, now);
    }
    if (!oldest || !Number.isFinite(oldest) || oldest > now) continue;
    out.push({
      passage,
      kind,
      gap: gapBucket(calendarDaysBetween(oldest, now)),
      strength: strengthBucket(sum / ids.length),
      rating: RATING[rating],
      pace: null,
      version,
    });
  }
  // Pace once per recitation, so the histogram counts recitations rather than passages: on the first
  // record of the kind the pace model would credit (lib/pace `sampleOf`, which drops untimed and implausible times).
  const sample = out.length ? sampleOf({ task, snapshot, now, seconds, rating }) : null;
  if (sample && sample.kind !== 'read' && sample.lines > 0) {
    const kind = OF_PACE[sample.kind as PaceKind];
    const at = Math.max(0, out.findIndex((r) => r.kind === kind));
    out[at] = { ...out[at], pace: paceBucket(sample.seconds / sample.lines) };
  }
  return out;
}

const VERSION = /^[0-9]{1,3}(\.[0-9]{1,3}){0,3}$/;
function versionOk(v: unknown): v is string {
  return typeof v === 'string' && VERSION.test(v);
}

const isSmall = (v: unknown, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max;

/** Exactly the server's check (`pooled_record_ok`): every field, of its type and range, and nothing else. */
export function isRecord(r: unknown): r is PooledRecord {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return false;
  const o = r as Record<string, unknown>;
  const keys = Object.keys(o);
  if (keys.length !== 7 || !keys.every((k) => FIELDS.includes(k))) return false;
  if (!isSmall(o.passage, TOTAL_PASSAGES) || o.passage === 0) return false;
  if (o.kind !== 'new' && o.kind !== 'review' && o.kind !== 'relearn') return false;
  if (o.rating !== 'solid' && o.rating !== 'shaky' && o.rating !== 'forgot') return false;
  if (!versionOk(o.version)) return false;
  if (o.kind === 'new') {
    if (o.gap !== null || o.strength !== null) return false;
  } else if (!isSmall(o.gap, GAP_BUCKETS.length) || !isSmall(o.strength, STRENGTH_EDGES.length)) return false;
  return o.pace === null || isSmall(o.pace, PACE_EDGES.length);
}
const FIELDS = ['passage', 'kind', 'gap', 'strength', 'rating', 'pace', 'version'];

/** What the consent sheet shows as one record: a real record's shape, field for field. */
export const EXAMPLE_RECORD: PooledRecord = { passage: 556, kind: 'review', gap: 2, strength: 3, rating: 'solid', pace: 3, version: '1.0.3' };

/** A record as the sheet prints it: the JSON sent, one field a line. */
export function recordText(r: PooledRecord): string {
  return JSON.stringify(r, FIELDS, 2);
}

// ---------------------------------------------------------------------------
// What the phone keeps (outside the progress database: src/state/pooled.tsx).

export type InstallKey = { key: string; made: number };

export type PooledState = {
  on: boolean;
  /** Newest first: this year's key, and last year's while its rows may still be on the server. */
  keys: InstallKey[];
  outbox: PooledRecord[];
  /** When the oldest queued record was queued (ms), or null. */
  queuedSince: number | null;
  /** The last aggregate fetched, and when. */
  aggregate: PooledAggregate | null;
  fetchedAt: number | null;
};

export const NO_POOLED: PooledState = { on: false, keys: [], outbox: [], queuedSince: null, aggregate: null, fetchedAt: null };

const KEY = /^[0-9a-f]{32}$/;

/** Read tolerantly: anything unreadable is off, with nothing queued (never on by accident). */
export function readPooled(value: unknown): PooledState {
  if (!value || typeof value !== 'object') return NO_POOLED;
  const v = value as Partial<Record<keyof PooledState, unknown>>;
  const keys = Array.isArray(v.keys)
    ? v.keys.filter((k): k is InstallKey => !!k && typeof k === 'object' && KEY.test(String((k as InstallKey).key)) && Number.isFinite((k as InstallKey).made)).slice(0, KEY_YEARS)
    : [];
  const outbox = Array.isArray(v.outbox) ? v.outbox.filter(isRecord).slice(-OUTBOX_MAX) : [];
  const on = v.on === true;
  return {
    on,
    keys,
    outbox: on ? outbox : [],
    queuedSince: on && outbox.length && typeof v.queuedSince === 'number' && Number.isFinite(v.queuedSince) ? v.queuedSince : null,
    aggregate: readAggregate(v.aggregate),
    fetchedAt: typeof v.fetchedAt === 'number' && Number.isFinite(v.fetchedAt) ? v.fetchedAt : null,
  };
}

/** Keys as they should be at `now`: a new one when there is none or this year's is a year old; one older than two years dropped. */
export function withKeys(state: PooledState, now: number, makeKey: () => string): PooledState {
  let keys = state.keys.filter((k) => now - k.made < KEY_DAYS * KEY_YEARS * DAY_MS);
  if (!keys.length || now - keys[0].made >= KEY_DAYS * DAY_MS) keys = [{ key: makeKey(), made: now }, ...keys];
  keys = keys.slice(0, KEY_YEARS);
  const same = keys.length === state.keys.length && keys.every((k, i) => k === state.keys[i]);
  return same ? state : { ...state, keys };
}

/** Turned on or off. On starts from nothing: only recitations from now on are queued. Off empties the queue. */
export function withConsent(state: PooledState, on: boolean): PooledState {
  if (state.on === on) return state;
  return { ...state, on, outbox: [], queuedSince: null };
}

/** Records queued, when on (off: unchanged). Past OUTBOX_MAX the oldest go. */
export function queued(state: PooledState, records: PooledRecord[], now: number): PooledState {
  const valid = records.filter(isRecord);
  if (!state.on || !valid.length) return state;
  return { ...state, outbox: [...state.outbox, ...valid].slice(-OUTBOX_MAX), queuedSince: state.queuedSince ?? now };
}

/** Whether to send now: on, something queued, and a week since the first of it was queued. */
export function sendDue(state: PooledState, now: number): boolean {
  return state.on && state.outbox.length > 0 && state.queuedSince !== null && now - state.queuedSince >= SEND_EVERY_DAYS * DAY_MS;
}

/** The queue in batches the server takes (at most BATCH_MAX each, at most RECORDS_PER_DAY in all). */
export function batchesOf(outbox: PooledRecord[]): PooledRecord[][] {
  const out: PooledRecord[][] = [];
  const all = outbox.slice(0, RECORDS_PER_DAY);
  for (let i = 0; i < all.length; i += BATCH_MAX) out.push(all.slice(i, i + BATCH_MAX));
  return out;
}

/**
 * After sending: the first `sent` records leave the queue. What is left (more than a day's
 * limit) waits for the next day, not another week.
 */
export function afterSent(state: PooledState, sent: number, now: number): PooledState {
  const outbox = state.outbox.slice(sent);
  return { ...state, outbox, queuedSince: outbox.length ? now - (SEND_EVERY_DAYS - 1) * DAY_MS : null };
}

/** After "Delete what I sent": nothing queued, and a fresh key, so nothing later is under the deleted one. */
export function afterDeleted(state: PooledState, now: number, makeKey: () => string): PooledState {
  return { ...state, outbox: [], queuedSince: null, keys: [{ key: makeKey(), made: now }] };
}

/** Whether to fetch the aggregate again. Only while on: a reciter who said no asks the server nothing. */
export function fetchDue(state: PooledState, now: number): boolean {
  return state.on && (state.fetchedAt === null || now - state.fetchedAt >= PRIORS_EVERY_DAYS * DAY_MS);
}

// ---------------------------------------------------------------------------
// The aggregate, as `pooled_priors()` answers.

/** [passage, kind, gap, strength, solid, shaky, forgot] */
export type PooledCell = [number, PooledKind, number | null, number | null, number, number, number];
/** [kind, pace bucket, recitations] */
export type PooledPaceCell = [PooledKind, number, number];
export type PooledAggregate = { asOf: string | null; k: number; cells: PooledCell[]; pace: PooledPaceCell[] };

const isKind = (k: unknown): k is PooledKind => k === 'new' || k === 'review' || k === 'relearn';
const isCount = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0;
const isBucketOrNull = (n: unknown, max: number) => n === null || isSmall(n, max);

/** The server's answer checked cell by cell: what is malformed is dropped, a malformed whole is null. */
export function readAggregate(value: unknown): PooledAggregate | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (!Array.isArray(v.cells) || !Array.isArray(v.pace)) return null;
  const cells = v.cells.filter(
    (c): c is PooledCell =>
      Array.isArray(c) &&
      c.length === 7 &&
      isSmall(c[0], TOTAL_PASSAGES) &&
      c[0] > 0 &&
      isKind(c[1]) &&
      isBucketOrNull(c[2], GAP_BUCKETS.length) &&
      isBucketOrNull(c[3], STRENGTH_EDGES.length) &&
      isCount(c[4]) &&
      isCount(c[5]) &&
      isCount(c[6]),
  );
  const pace = v.pace.filter((c): c is PooledPaceCell => Array.isArray(c) && c.length === 3 && isKind(c[0]) && isSmall(c[1], PACE_EDGES.length) && isCount(c[2]));
  return { asOf: typeof v.asOf === 'string' ? v.asOf : null, k: isCount(v.k) ? v.k : POOLED_K, cells, pace };
}

// ---------------------------------------------------------------------------
// Priors: the aggregate turned into what a model would start from.

/** The shape the memory model and the pace model take. Nothing reads it while USE_POOLED_PRIORS is false. */
export type PooledPriors = {
  asOf: string | null;
  /**
   * By passage (index 1–556, 0 unused): how much more often than a typical
   * passage at the same gap and strength its reviews (and relearning) come
   * back Shaky or Forgot. 1 is typical, 2 twice as often; null: not enough data.
   * Shrunk towards 1 by `SHRINK` expected lapses, and kept within 0.5–2.
   */
  reviewDifficulty: (number | null)[];
  /** The same for learning it: new lines rated Shaky or Forgot on the first try. */
  learnDifficulty: (number | null)[];
  /** Review across all passages by gap and strength bucket: the pooled forgetting curve. */
  recall: { gap: number; strength: number; solid: number; shaky: number; forgot: number }[];
  /** The median seconds a line by the pace model's kinds, or null with no data. */
  pace: Record<PaceKind, { secondsPerLine: number; recitations: number } | null>;
};

/** Expected lapses added to both sides of a passage's ratio, so a thin passage stays near typical. */
export const SHRINK = 5;
const MULTIPLIER = { min: 0.5, max: 2 } as const;

/** A lapse: Forgot counts whole, Shaky half. */
const lapses = (c: PooledCell) => c[6] + 0.5 * c[5];
const total = (c: PooledCell) => c[4] + c[5] + c[6];

export function priorsOf(aggregate: PooledAggregate): PooledPriors {
  const baseline = new Map<string, { lapses: number; total: number }>();
  const cellKey = (c: PooledCell) => `${c[1] === 'new' ? 'new' : 'review'}|${c[2]}|${c[3]}`;
  for (const c of aggregate.cells) {
    const b = baseline.get(cellKey(c)) ?? { lapses: 0, total: 0 };
    b.lapses += lapses(c);
    b.total += total(c);
    baseline.set(cellKey(c), b);
  }
  const seen = (kind: 'new' | 'review') => {
    const observed = new Float64Array(TOTAL_PASSAGES + 1);
    const expected = new Float64Array(TOTAL_PASSAGES + 1);
    const any = new Uint8Array(TOTAL_PASSAGES + 1);
    for (const c of aggregate.cells) {
      if ((c[1] === 'new') !== (kind === 'new')) continue;
      const b = baseline.get(cellKey(c));
      if (!b || !b.total) continue;
      observed[c[0]] += lapses(c);
      expected[c[0]] += (total(c) * b.lapses) / b.total;
      any[c[0]] = 1;
    }
    const out: (number | null)[] = [null];
    for (let p = 1; p <= TOTAL_PASSAGES; p++) {
      out.push(any[p] ? Math.min(MULTIPLIER.max, Math.max(MULTIPLIER.min, (observed[p] + SHRINK) / (expected[p] + SHRINK))) : null);
    }
    return out;
  };
  const curve = new Map<string, { gap: number; strength: number; solid: number; shaky: number; forgot: number }>();
  for (const c of aggregate.cells) {
    if (c[1] !== 'review' || c[2] === null || c[3] === null) continue;
    const key = `${c[2]}|${c[3]}`;
    const row = curve.get(key) ?? { gap: c[2], strength: c[3], solid: 0, shaky: 0, forgot: 0 };
    row.solid += c[4];
    row.shaky += c[5];
    row.forgot += c[6];
    curve.set(key, row);
  }
  const paceOf = (kind: PooledKind) => {
    const rows = aggregate.pace.filter((p) => p[0] === kind).sort((a, b) => a[1] - b[1]);
    const n = rows.reduce((s, r) => s + r[2], 0);
    if (!n) return null;
    let run = 0;
    for (const r of rows) {
      run += r[2];
      if (run >= n / 2) return { secondsPerLine: paceSeconds(r[1]), recitations: n };
    }
    return null;
  };
  return {
    asOf: aggregate.asOf,
    reviewDifficulty: seen('review'),
    learnDifficulty: seen('new'),
    recall: [...curve.values()].sort((a, b) => a.gap - b.gap || a.strength - b.strength),
    pace: { review: paceOf('review'), fresh: paceOf('new'), relearn: paceOf('relearn') },
  };
}

/**
 * The pace model's prior from the pool: each kind's pooled seconds a line over
 * the plan's assumption at speed 1 (`SHOWN_SECONDS_PER_LINE`), for the kinds
 * the pool knows. Review is costed by strength in the plan and the pool mixes
 * strengths, so its figure is the rougher of the three.
 */
export function pooledSpeeds(priors: PooledPriors): Partial<Record<PaceKind, number>> {
  const out: Partial<Record<PaceKind, number>> = {};
  for (const kind of ['review', 'fresh', 'relearn'] as const) {
    const p = priors.pace[kind];
    if (p) out[kind] = p.secondsPerLine / SHOWN_SECONDS_PER_LINE[kind];
  }
  return out;
}

/** The priors a model should use now: none while USE_POOLED_PRIORS is false, whatever is cached. */
export function priorsInUse(state: PooledState, on: boolean = USE_POOLED_PRIORS): PooledPriors | null {
  return on && state.aggregate ? priorsOf(state.aggregate) : null;
}
