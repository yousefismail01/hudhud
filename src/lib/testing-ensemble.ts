/**
 * Test-only: seed ensembles for the long simulations (owner, 2026-12-03, E8/U4: "re-run each failing lateness bound
 * over ~20 seeded variations, base vs E8"). A single trajectory can pass or fail a bound by one unlucky draw; an
 * ensemble asks how the bound holds over reciters who differ only in what no plan can know in advance.
 *
 * `ENSEMBLE_SEED` (environment) chooses the variation; absent or 0, nothing changes and every simulation is exactly
 * the single trajectory the tests assert on. Seed s > 0 changes every `simulate` run (testing-sim) in two ways, both
 * deterministic from s and the same on every branch, so base and a variant see the same reciters:
 *
 * - The draws made during the run: `testing-sim` `hash` is offset by `s * SALT_STEP` while a simulation runs. That is
 *   the ratings (the pattern's, or a test's own `rate`), skips, and attendance that is drawn (`erratic`, J3's 35 %
 *   missed). Their shares are unchanged (the same thresholds over the same uniform draws); only which day gets
 *   which draw moves. Starting states built before the run (`mixedStart`, a test's own juz draws) are not offset,
 *   so the reciter's memorized amount and its strengths are the scenario's own.
 * - The starting ages: each passage's last review moves by a whole number of days in [-JITTER_DAYS, +JITTER_DAYS]
 *   (never after the first day, never before the ayah was memorized). That moves the walk's phase and which passages
 *   fall due together, without changing what is memorized, its strength or the backlog's size by more than the jitter.
 *
 * Not varied: the calendar. Tests date goals, assignments and pauses from `NOW`, so moving the start date would change
 * what they mean.
 *
 * The recorder (`installEnsembleRecorder`, run by `jest.ensemble.config.js`) makes every `expect` soft and writes each
 * assertion's received value and bound to `ENSEMBLE_OUT` (JSON lines), so each test's own metric is read exactly as
 * it asserts it, without copying the scenarios. `scripts/ensemble.mjs` runs the seeds and reports.
 */
import { dayKey } from '@/lib/strength';
import { type Snapshot } from '@/lib/snapshot';
import { passageOfAyah, TOTAL_AYAHS } from '@/data/quran';

export const ENSEMBLE_SEED = Math.max(0, Math.floor(Number(process.env.ENSEMBLE_SEED ?? 0) || 0));
/** Far beyond any index a test hashes (day × 13 + k and the like over a few years), so streams never meet. */
export const SALT_STEP = 1_000_003;
export const JITTER_DAYS = 2;
/** `ENSEMBLE_VARY`: 'draws' or 'ages' varies only that (to see which moves a figure); absent or 'both', both. */
const VARY = process.env.ENSEMBLE_VARY ?? 'both';
export const VARY_DRAWS = VARY !== 'ages';
export const VARY_AGES = VARY !== 'draws';

/** Unsalted mix of (n, seed) to [0, 1): the jitter's draw, independent of the run's offset stream. */
function mix(n: number, seed: number): number {
  let x = (Math.imul(n, 2654435761) ^ Math.imul(seed, 40503)) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 2246822519) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 3266489917) >>> 0;
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

const shiftTime = (t: number, days: number) => {
  const d = new Date(t);
  d.setDate(d.getDate() + days);
  return d.getTime();
};

/** Days passage `p`'s last review moves under `seed`. */
export const jitterOf = (p: number, seed: number) => Math.floor(mix(p * 7919 + 17, seed) * (2 * JITTER_DAYS + 1)) - JITTER_DAYS;

/** `start` with each passage's last review moved by its jitter, never later than `now`'s day nor before its memorizing. */
export function jitterReviews(start: Snapshot, seed: number, now: number): Snapshot {
  if (!seed) return start;
  const reviewedAt = Float64Array.from(start.reviewedAt);
  const today = dayKey(now);
  let moved = false;
  for (let id = 1; id <= TOTAL_AYAHS; id++) {
    const at = start.reviewedAt[id];
    if (!at) continue;
    let next = shiftTime(at, jitterOf(passageOfAyah(id), seed));
    if (dayKey(next) > today) next = Math.min(at, now);
    if (start.memorizedAt[id] && next < start.memorizedAt[id]) next = start.memorizedAt[id];
    if (next !== at) {
      reviewedAt[id] = next;
      moved = true;
    }
  }
  return moved ? { ...start, reviewedAt } : start;
}

/** The last simulation started (budget and length): the recorder's context for the assertions after it. */
let lastSim = '-';
export function noteSimulation(minutes: number, days: number) {
  lastSim = `${minutes}m/${days}d`;
}

type Entry = {
  file: string;
  test: string;
  line: string;
  sim: string;
  ordinal: number;
  matcher: string;
  not: boolean;
  value: number | null;
  bound: number | null;
  pass: boolean;
};

/** The figure an assertion compares: a number itself; a list of problems by its size (kind counts summed). */
export function metricOf(received: unknown): number | null {
  if (typeof received === 'number') return received;
  if (typeof received === 'boolean') return received ? 1 : 0;
  if (Array.isArray(received)) {
    if (received.length && received.every((e) => Array.isArray(e) && e.length === 2 && typeof e[1] === 'number')) return received.reduce((s, e) => s + (e[1] as number), 0);
    return received.length;
  }
  return null;
}

const boundOf = (args: unknown[]): number | null => {
  const b = args[0];
  if (typeof b === 'number') return b;
  if (Array.isArray(b) && b.length === 0) return 0;
  return null;
};

let figureSink: ((name: string, value: number) => void) | null = null;

/**
 * A figure reported, never asserted (a diagnostic beside an asserted metric): recorded under a seed ensemble as an
 * entry with matcher 'figure' and the name as its line; nothing outside one.
 */
export function recordFigure(name: string, value: number) {
  figureSink?.(name, value);
}

/** Makes `expect` soft and records every assertion (see the module comment). */
export function installEnsembleRecorder() {
  const fs = jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string; appendFileSync: (path: string, text: string) => void }>('fs');
  const out = process.env.ENSEMBLE_OUT;
  const real = (globalThis as unknown as { expect: jest.Expect }).expect;
  const records: Entry[] = [];
  const ordinals = new Map<string, number>();
  const lines = new Map<string, string[]>();
  const site = (): { file: string; line: string } => {
    const stack = new Error().stack?.split('\n') ?? [];
    for (const frame of stack) {
      const m = /\(?([^\s()]+\.test\.tsx?):(\d+):\d+\)?$/.exec(frame.trim());
      if (!m) continue;
      const [, file, n] = m;
      if (!lines.has(file)) lines.set(file, fs.readFileSync(file, 'utf8').split('\n'));
      return { file: file.replace(/^.*\/src\//, 'src/'), line: (lines.get(file)![Number(n) - 1] ?? '').trim() };
    }
    return { file: '?', line: '?' };
  };
  const record = (matcher: string, not: boolean, received: unknown, args: unknown[], pass: boolean) => {
    const { file, line } = site();
    const test = real.getState().currentTestName ?? '?';
    const key = `${file}|${test}|${line}|${lastSim}`;
    const ordinal = ordinals.get(key) ?? 0;
    ordinals.set(key, ordinal + 1);
    records.push({ file, test, line, sim: lastSim, ordinal, matcher, not, value: metricOf(received), bound: boundOf(args), pass });
  };
  const wrap = (target: object, received: unknown, not: boolean): object =>
    new Proxy(target, {
      get(t, prop) {
        const v = (t as { [k: string | symbol]: unknown })[prop];
        if (prop === 'not') return wrap(v as object, received, !not);
        if (prop === 'resolves' || prop === 'rejects' || typeof v !== 'function') return v;
        return (...args: unknown[]) => {
          let pass = true;
          try {
            const r = (v as (...a: unknown[]) => unknown).apply(t, args);
            if (r && typeof (r as Promise<unknown>).then === 'function') return r;
          } catch {
            pass = false;
          }
          record(String(prop), not, received, args, pass);
          return undefined;
        };
      },
    });
  figureSink = (name, value) => {
    const { file } = site();
    const test = real.getState().currentTestName ?? '?';
    const key = `${file}|${test}|${name}|${lastSim}`;
    const ordinal = ordinals.get(key) ?? 0;
    ordinals.set(key, ordinal + 1);
    records.push({ file, test, line: `figure ${name}`, sim: lastSim, ordinal, matcher: 'figure', not: false, value, bound: null, pass: true });
  };
  const soft = ((received: unknown) => wrap(real(received) as object, received, false)) as unknown as jest.Expect;
  Object.assign(soft, real);
  (globalThis as unknown as { expect: jest.Expect }).expect = soft;
  afterAll(() => {
    if (out && records.length) fs.appendFileSync(out, records.map((r) => JSON.stringify({ seed: ENSEMBLE_SEED, ...r })).join('\n') + '\n');
  });
}
