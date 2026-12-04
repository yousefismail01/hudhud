#!/usr/bin/env node
/**
 * Seed ensembles for the long simulations (src/lib/testing-ensemble.ts has the design; owner, 2026-12-03, E8/U4).
 *
 *   node scripts/ensemble.mjs run <out-dir> [--seeds 20] [--set tuning|validation] [--from N] [--jobs 4] [--only <test-name regex>] <test files...>
 *     Runs the files once per seed with LONG=1 and every assertion soft and recorded: <out-dir>/seed-<s>.jsonl. The
 *     tuning set (default) is 0 (the single trajectory, unvaried) then 1 to N; the validation set is 401 to 400 + N,
 *     independent seeds kept for the final check only, never while tuning (owner, 2026-12-03: no overfitting to the
 *     ensemble the work was tuned on). Seed sets and their use are registered in ensemble-gate.json; a spent
 *     validation set is refused (a candidate tuned after its held-out run needs a new, untouched set).
 *   node scripts/ensemble.mjs gate base=<dir> cand=<dir> [--seeds 1-60] [--offset N] [--json <file>]
 *     The statistical gate (the permanent methodology, below and in ensemble-gate.json): invariants at zero tolerance,
 *     absolute bounds, and paired bootstrap non-regression of every stochastic metric with Holm per family.
 *     `--offset 60` is the A/A calibration (base seeds 1-60 against base seeds 61-120, relabelled).
 *   node scripts/ensemble.mjs report <name>=<out-dir> ... [--base <name>] [--all] [--keys <report.json>] [--json <file>]
 *     For each assertion that fails on seed 0 in any run but the base (every assertion with --all; the rows of an
 *     earlier --json report too with --keys): the single trajectory's value, then over the varied seeds (every seed
 *     but 0) the median, p90 (nearest rank) and max of the figure each test asserts, the number and share of seeds
 *     violating the absolute bound, the bound, and for each run beside the base: the paired per-seed comparison with the
 *     base (seeds worse / better / equal, and the three worst regressions with their seeds) and the verdict. The
 *     verdict: its median and p90 meet the bound and are no worse than the base's; where the base itself fails the
 *     bound (median or p90 over it), "no worse than base" (owner, 2026-12-03): median and p90 no worse than the base's,
 *     the paired comparison read beside it (its worst regressions are printed to be examined, never hidden).
 *
 * `npm run test:ensemble` runs the E8/U4 set (ENSEMBLE_FILES, ENSEMBLE_ONLY below) into .ensemble/run; then
 *   node scripts/ensemble.mjs report base=<dir> e8=.ensemble/run  (a base run made the same way on the base branch).
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The files and tests holding the bounds the E8/U4 decision is judged on (failing on E8's single trajectory). */
export const ENSEMBLE_FILES = [
  'src/lib/scheduling-audit.test.ts',
  'src/lib/walk.test.ts',
  'src/lib/reciters.test.ts',
  'src/lib/shape-load.test.ts',
  'src/lib/engine-defects.test.ts',
  'src/lib/engine-invariants.test.ts',
];
export const ENSEMBLE_ONLY = [
  'E11: a passage',
  'U3 DISPROVEN',
  'lighter days: 14',
  'all: every budget',
  '5juz, 30 min',
  '15juz, 30 min',
  'J7 extensive',
  'J12b skips',
  '^motives.*steady, ten juz at 30 minutes',
  '^motives.*steady, three juz at 10 minutes',
  'keep, ten juz at 30 minutes',
  '25 juz kept at 60, mixed',
  // Every load journey (owner, 2026-12-03, lateness metric correction: re-baseline on them all).
  'load: J',
  // The shape grid (fragmentation, tails, review frequency, unit episodes): the statistical gate's stochastic figures.
  'shape: ',
].join('|');

function args(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      if (k === 'all') opts.all = true;
      else if (k === 'keys') (opts.keys ??= []).push(argv[++i]);
      else opts[k] = argv[++i];
    } else opts._.push(a);
  }
  return opts;
}

function runSeed(dir, seed, files, only) {
  const out = join(dir, `seed-${seed}.jsonl`);
  rmSync(out, { force: true });
  const jestArgs = ['jest', '-c', 'jest.ensemble.config.js', '--silent', '--maxWorkers=2', ...files];
  if (only) jestArgs.push('-t', only);
  return new Promise((resolve) => {
    const child = spawn('npx', jestArgs, {
      env: { ...process.env, TZ: 'America/New_York', LONG: '1', ENSEMBLE_SEED: String(seed), ENSEMBLE_OUT: out },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let err = '';
    child.stderr.on('data', (b) => (err = (err + b).slice(-4000)));
    child.on('close', (code) => {
      const summary = /Tests:.*$/m.exec(err)?.[0] ?? `exit ${code}`;
      console.log(`seed ${seed}: ${summary}`);
      resolve();
    });
  });
}

async function run(opts) {
  const [dir, ...files] = opts._;
  const seeds = Number(opts.seeds ?? 20);
  const jobs = Number(opts.jobs ?? 4);
  mkdirSync(dir, { recursive: true });
  const set = opts.set ?? 'tuning';
  if (set !== 'tuning' && set !== 'validation') throw new Error(`unknown seed set ${set}`);
  // --from N: N to N + seeds - 1 (a further independent set, e.g. 201 to 220), whatever --set says.
  const from = opts.from === undefined ? null : Number(opts.from);
  const queue =
    from !== null ? Array.from({ length: seeds }, (_, s) => from + s) : set === 'tuning' ? Array.from({ length: seeds + 1 }, (_, s) => s) : Array.from({ length: seeds }, (_, s) => VALIDATION_FROM + s);
  if (set === 'validation' || from !== null) checkSeedSet(queue[0], queue.length);
  await Promise.all(
    Array.from({ length: jobs }, async () => {
      while (queue.length) await runSeed(dir, queue.shift(), files.length ? files : ENSEMBLE_FILES, opts.only ?? (files.length ? undefined : ENSEMBLE_ONLY));
    }),
  );
}

/** The validation seed set starts here (`--set validation`): disjoint from the tuning set's 0 to N. */
const VALIDATION_FROM = 401;

/** One assertion: file, test, the asserting line, the simulation before it (budget/length) and its ordinal there. */
const keyOf = (r) => `${r.file} | ${r.test} | ${r.line} | ${r.sim} #${r.ordinal}`;

function load(dir) {
  const byKey = new Map();
  for (const file of readdirSync(dir).filter((f) => /^seed-\d+\.jsonl$/.test(f))) {
    for (const line of readFileSync(join(dir, file), 'utf8').split('\n')) {
      if (!line.trim()) continue;
      const r = JSON.parse(line);
      const k = keyOf(r);
      if (!byKey.has(k)) byKey.set(k, new Map());
      byKey.get(k).set(r.seed, r);
    }
  }
  return byKey;
}

const median = (v) => (v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : NaN);
const p90 = (v) => (v.length ? v[Math.ceil(0.9 * v.length) - 1] : NaN);

/**
 * How far a recorded figure is past its bound (positive: past it), so a bound that moves with the seed (a test's
 * "no later than the plain plan" reads the plain plan of the same seed) is judged seed by seed. Strict bounds (<, >)
 * are met only below 0, the others at 0 or below.
 */
function excessOf(r) {
  // An assertion with no figure (not.toBeNull and the like) counts 0 when it holds, 1 when it fails.
  if (r.value === null || r.bound === null) return r.pass ? 0 : 1;
  const e = r.matcher.startsWith('toBeGreater') ? r.bound - r.value : r.value - r.bound;
  return r.not ? -e : e;
}
const strict = (r) => r.value !== null && r.bound !== null && (r.matcher === 'toBeLessThan' || r.matcher === 'toBeGreaterThan') !== !!r.not;
const meets = (r, e) => (strict(r) ? e < 0 : e <= 0);
/** Lower is better for every bound here (lateness, problems), except a lower bound. */
const worse = (r, a, b) => (r.matcher.startsWith('toBeGreater') ? a < b : a > b);

// The figure a row records: its value whenever it has one (a figure has no bound), else 0 when it holds, 1 when it fails.
const figureOf = (r) => (r.value === null ? (r.pass ? 0 : 1) : r.value);

/**
 * Seed by seed against the base, over the varied seeds both ran: worse / better / equal by the figure asserted, and the
 * three worst regressions. A bound that moves with the seed is compared by its excess past the bound instead, so a
 * figure is not called worse only because its own bound rose with it.
 */
function paired(sample, cand, base, moving) {
  const out = { worse: 0, better: 0, equal: 0, n: 0, worst: [], moving };
  const at = moving ? excessOf : figureOf;
  const regressions = [];
  for (const [seed, r] of cand) {
    if (seed === 0) continue;
    const b = base.get(seed);
    if (!b) continue;
    out.n++;
    const delta = at(r) - at(b);
    const signed = sample.matcher.startsWith('toBeGreater') && !moving ? -delta : delta;
    if (Math.abs(signed) < 1e-9) out.equal++;
    else if (signed > 0) {
      out.worse++;
      regressions.push({ seed, delta: signed, base: figureOf(b), cand: figureOf(r) });
    } else out.better++;
  }
  out.worst = regressions.sort((a, b) => b.delta - a.delta || a.seed - b.seed).slice(0, 3);
  return out;
}

function stats(seeds) {
  const single = seeds.get(0);
  const varied = [...seeds.values()].filter((r) => r.seed > 0);
  const figure = figureOf;
  const vals = varied.map(figure).sort((a, b) => a - b);
  const exc = varied.map(excessOf).sort((a, b) => a - b);
  const bounds = new Set(varied.map((r) => r.bound));
  return {
    single: single ? figure(single) : null,
    singleBound: single?.bound ?? null,
    singlePass: single?.pass ?? null,
    n: vals.length,
    median: median(vals),
    p90: p90(vals),
    max: vals.length ? vals[vals.length - 1] : NaN,
    bounds: [...bounds].sort((a, b) => a - b),
    excessMedian: median(exc),
    excessP90: p90(exc),
    fails: varied.filter((r) => !r.pass).length,
    failShare: varied.length ? varied.filter((r) => !r.pass).length / varied.length : NaN,
  };
}

function report(opts) {
  const sets = opts._.map((a) => a.split('='));
  const baseName = opts.base ?? sets[0][0];
  const loaded = new Map(sets.map(([name, dir]) => [name, load(dir)]));
  const keys = new Set();
  for (const [name, byKey] of loaded)
    for (const [k, seeds] of byKey) if (opts.all || (name !== baseName && seeds.get(0) && !seeds.get(0).pass)) keys.add(k);
  for (const file of opts.keys ?? []) for (const row of JSON.parse(readFileSync(file, 'utf8'))) keys.add(row.key);
  const rows = [];
  const fmt = (x) => (x === null || Number.isNaN(x) ? '-' : Number.isInteger(x) ? String(x) : x.toFixed(3));
  for (const k of [...keys].sort()) {
    const any = [...loaded.values()].map((b) => b.get(k)).find(Boolean);
    if (!any) continue;
    const sample = [...any.values()][0];
    const row = { key: k, matcher: `${sample.not ? 'not.' : ''}${sample.matcher}`, bound: sample.bound, sets: {} };
    const base = loaded.get(baseName).get(k);
    const bs = base ? stats(base) : null;
    for (const [name, byKey] of loaded) {
      const seeds = byKey.get(k);
      if (!seeds) continue;
      const st = stats(seeds);
      if (name !== baseName) {
        const medOk = meets(sample, st.excessMedian);
        const p90Ok = meets(sample, st.excessP90);
        const noWorse = bs ? !worse(sample, st.median, bs.median) && !worse(sample, st.p90, bs.p90) : null;
        // Where the base itself fails the absolute bound over the ensemble, the gate is relative (owner, 2026-12-03).
        const baseFails = bs ? !meets(sample, bs.excessMedian) || !meets(sample, bs.excessP90) : false;
        st.relative = baseFails;
        st.verdict = (baseFails || (medOk && p90Ok)) && noWorse !== false ? 'pass' : 'FAIL';
        st.why = [!baseFails && !medOk && 'median over bound', !baseFails && !p90Ok && 'p90 over bound', noWorse === false && 'worse than base'].filter(Boolean).join(', ');
        if (base) st.paired = paired(sample, seeds, base, st.bounds.length > 1 || (bs && bs.bounds.length > 1));
      }
      row.sets[name] = st;
    }
    rows.push(row);
  }
  for (const row of rows) {
    console.log(`\n${row.key}\n  bound ${row.matcher} ${fmt(row.bound)}`);
    for (const [name, st] of Object.entries(row.sets))
      console.log(
        `  ${name.padEnd(8)} single ${fmt(st.single)}${st.singlePass === false ? ' (fails)' : ''}  n=${st.n}  median ${fmt(st.median)}  p90 ${fmt(st.p90)}  max ${fmt(st.max)}` +
          `${st.bounds.length > 1 ? `  bounds ${st.bounds.map(fmt).join('/')}, excess median ${fmt(st.excessMedian)} p90 ${fmt(st.excessP90)}` : ''}  failing seeds ${st.fails}` +
          ` (${Number.isNaN(st.failShare) ? '-' : `${Math.round(st.failShare * 100)}%`})` +
          `${st.verdict ? `  → ${st.verdict}${st.relative ? ' [base fails the bound: no worse than base]' : ''}${st.why ? ` (${st.why})` : ''}` : ''}`,
      );
    for (const [name, st] of Object.entries(row.sets))
      if (st.paired)
        console.log(
          `  ${name.padEnd(8)} vs ${baseName}: ${st.paired.worse} worse / ${st.paired.better} better / ${st.paired.equal} equal of ${st.paired.n}` +
            `${st.paired.worst.length ? `; worst: ${st.paired.worst.map((w) => `seed ${w.seed} ${fmt(w.base)}→${fmt(w.cand)}${st.paired.moving ? ` (excess +${fmt(w.delta)})` : ''}`).join(', ')}` : ''}`,
        );
  }
  if (opts.json) writeFileSync(opts.json, JSON.stringify(rows, null, 1));
  const names = sets.map(([n]) => n).filter((n) => n !== baseName);
  console.log('\nVerdict (every scenario):');
  for (const n of names) {
    const failed = rows.filter((r) => r.sets[n] && r.sets[n].verdict !== 'pass');
    console.log(`  ${n}: ${failed.length ? `FAIL on ${failed.length} of ${rows.length}` : `pass on all ${rows.length}`}`);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The statistical gate (owner, 2026-12-03, "Permanent statistical evaluation methodology"). Configuration, classes and
// tolerances: scripts/ensemble-gate.json (frozen before a candidate is evaluated). The rules:
//
// 1. Every recorded assertion is classified (first matching rule): invariant, bound, stochastic or diagnostic.
//    - invariant (zero tolerance): the candidate fails the row if any seed fails it (seed 0, the single trajectory,
//      included). A row the base also fails is printed as an existing defect; the candidate still fails it.
//    - bound: as asserted, judged over the varied seeds: median and p90 of the excess past the bound meet it. Where the
//      base meets it and the candidate does not, the candidate fails. Where the base fails it (median or p90), the
//      intermediate non-regression policy: the statistical gate below on the row's metric (the excess past the bound
//      when the bound moves with the seed, else the figure); the absolute target stays the final acceptance criterion.
//    - stochastic: the statistical gate on the row's metric.
//    - diagnostic: median, p90, max reported, never gated.
// 2. The statistical gate of a row: base seeds s in the set, candidate seeds s + offset (0 for a paired comparison;
//    A/A calibration relabels another base set). Oriented so positive is worse (sgn = +1 lower-better, -1 higher-better):
//      d_s = sgn (c_s - b_s);  T_med = median_s d_s;  T_p90 = p90(sgn c) - p90(sgn b)  (the bad side's 90th percentiles).
//    Paired bootstrap: B resamples of the seeds with replacement (both statistics on each resample; mulberry32 from the
//    config's rngSeed, so a report is reproducible). Tolerance of each statistic: max(floor, rel x |base median|).
//    - REGRESSION: the bootstrap p of "T <= tolerance", p = (1 + #{T* <= tol}) / (B + 1), is rejected by Holm's step-down
//      procedure at alpha over every test (row x statistic) of the metric's family. (Holm holds the family-wise error at
//      alpha under any dependence between the correlated rows of a family.) B is raised per family to 2m/alpha so the
//      smallest p can pass Holm's first step.
//    - non-regression established: for both statistics the one-sided 95 % upper bound (95th percentile of T*) is within
//      the tolerance. Unadjusted: "every row of a family non-regressed" is an intersection-union test, which needs no
//      adjustment.
//    - inconclusive: neither. Never read as non-regression: it is investigated (mechanism, seeds) before acceptance.
//    A family's severity decides what a regression means: safety fails the candidate; quality fails it unless the
//    mechanism is measured and justified (then recorded as an outstanding residual).
// 3. The old gate's failing-row count (report's verdicts) is printed beside it as a diagnostic only.
// ---------------------------------------------------------------------------------------------------------------------

const GATE = JSON.parse(readFileSync(new URL('./ensemble-gate.json', import.meta.url), 'utf8'));

function classOf(r) {
  const isFigure = r.matcher === 'figure';
  for (const rule of GATE.classes) {
    if ((rule.class === 'invariant' || rule.class === 'bound') && isFigure) continue;
    if (rule.file && !r.file.includes(rule.file)) continue;
    if (rule.line && !new RegExp(rule.line).test(r.line)) continue;
    return rule;
  }
  return { class: isFigure ? 'diagnostic' : 'unclassified' };
}

function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const medianOf = (sorted) => (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2);
const p90Of = (sorted) => sorted[Math.ceil(0.9 * sorted.length) - 1];

/** The paired bootstrap of one row: observed statistics, their 95 % upper bounds and the p of "within tolerance". */
function bootstrap(b, c, sgn, tol, B, rng) {
  const n = b.length;
  const d = new Float64Array(n);
  const bb = new Float64Array(n);
  const cc = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    d[i] = sgn * (c[i] - b[i]);
    bb[i] = sgn * b[i];
    cc[i] = sgn * c[i];
  }
  const obsMed = medianOf(Float64Array.from(d).sort());
  const obsP90 = p90Of(Float64Array.from(cc).sort()) - p90Of(Float64Array.from(bb).sort());
  let same = true;
  for (let i = 0; i < n; i++) if (d[i] !== 0) same = false;
  if (same) return { obsMed, obsP90, upMed: 0, upP90: 0, pMed: 1, pP90: 1, B: 0 };
  const tMed = new Float64Array(B);
  const tP90 = new Float64Array(B);
  const rd = new Float64Array(n);
  const rb = new Float64Array(n);
  const rc = new Float64Array(n);
  let inMed = 0;
  let inP90 = 0;
  for (let k = 0; k < B; k++) {
    for (let i = 0; i < n; i++) {
      const j = (rng() * n) | 0;
      rd[i] = d[j];
      rb[i] = bb[j];
      rc[i] = cc[j];
    }
    rd.sort();
    rb.sort();
    rc.sort();
    tMed[k] = medianOf(rd);
    tP90[k] = p90Of(rc) - p90Of(rb);
    if (tMed[k] <= tol.med + 1e-9) inMed++;
    if (tP90[k] <= tol.p90 + 1e-9) inP90++;
  }
  tMed.sort();
  tP90.sort();
  const q95 = (a) => a[Math.min(a.length - 1, Math.ceil(0.95 * a.length) - 1)];
  return { obsMed, obsP90, upMed: q95(tMed), upP90: q95(tP90), pMed: (1 + inMed) / (B + 1), pP90: (1 + inP90) / (B + 1), B };
}

const seedRange = (s, fallback) => {
  if (!s) return fallback;
  const [a, b] = String(s).split('-').map(Number);
  return [a, b ?? a];
};

/**
 * `node scripts/ensemble.mjs gate base=<dir> cand=<dir> [--seeds 1-60] [--offset 0] [--json out]`: the statistical
 * gate (rules above). `--offset 60` pairs base seed s with the second run's seed s + 60: the A/A calibration (base
 * against base on another seed set, relabelled, so its paired differences are pure noise).
 */
function gate(opts) {
  const sets = opts._.map((a) => a.split('='));
  if (sets.length !== 2) throw new Error('gate takes base=<dir> cand=<dir>');
  const [[baseName, baseDir], [candName, candDir]] = sets;
  const base = load(baseDir);
  const cand = load(candDir);
  const [from, to] = seedRange(opts.seeds, GATE.devSeeds);
  const offset = Number(opts.offset ?? 0);
  const alpha = GATE.alpha;
  const rows = [];
  for (const k of new Set([...base.keys(), ...cand.keys()])) {
    const bs = base.get(k);
    const cs = cand.get(k);
    const sample = [...(bs ?? cs).values()][0];
    const rule = classOf(sample);
    const row = { key: k, class: rule.class, metric: rule.metric ?? null };
    const pick = (m, shift) => {
      const out = new Map();
      if (!m) return out;
      for (let s = from; s <= to; s++) if (m.has(s + shift)) out.set(s, m.get(s + shift));
      return out;
    };
    const B0 = pick(bs, 0);
    const C0 = pick(cs, offset);
    row.n = [...B0.keys()].filter((s) => C0.has(s)).length;
    row.base = B0.size ? stats(B0) : null;
    row.cand = C0.size ? stats(C0) : null;
    if (rule.class === 'invariant') {
      const fails = (m, extra) => [...m.values(), ...(extra ? [extra] : [])].filter((r) => !r.pass).map((r) => r.seed);
      row.baseFails = fails(B0, offset === 0 ? bs?.get(0) : null);
      row.candFails = fails(C0, offset === 0 ? cs?.get(0) : null);
      row.verdict = row.candFails.length ? (row.baseFails.length ? 'FAIL (existing defect: the base fails it too)' : 'FAIL') : 'pass';
    } else if (rule.class === 'bound' && row.base && row.cand) {
      row.baseMeets = meets(sample, row.base.excessMedian) && meets(sample, row.base.excessP90);
      row.candMeets = meets(sample, row.cand.excessMedian) && meets(sample, row.cand.excessP90);
      row.moving = row.base.bounds.length > 1 || row.cand.bounds.length > 1;
      // Every bound row is also gated statistically; the verdict combines both after Holm (below).
      row.boundCase = row.baseMeets ? (row.candMeets ? 'met' : 'lost') : 'base fails';
      row.verdict = 'relative';
    } else if (rule.class === 'stochastic') row.verdict = 'relative';
    else row.verdict = rule.class === 'diagnostic' ? 'diagnostic' : rule.class === 'bound' ? 'missing on one side' : 'unclassified';
    if (row.verdict === 'relative') {
      const metric = GATE.metrics[rule.metric];
      if (!metric) throw new Error(`no metric ${rule.metric}`);
      const at = row.moving ? excessOf : figureOf;
      const b = [];
      const c = [];
      for (let s = from; s <= to; s++) {
        const rb = B0.get(s);
        const rc = C0.get(s);
        if (!rb || !rc) continue;
        const vb = at(rb);
        const vc = at(rc);
        if (!Number.isFinite(vb) || !Number.isFinite(vc)) continue;
        b.push(vb);
        c.push(vc);
      }
      row.family = metric.family;
      row.severity = metric.severity;
      row.pairs = b.length;
      const baseMed = b.length ? medianOf(Float64Array.from(b).sort()) : 0;
      row.tol = { med: Math.max(metric.med[0], metric.med[1] * Math.abs(baseMed)), p90: Math.max(metric.p90[0], metric.p90[1] * Math.abs(baseMed)) };
      row._b = b;
      row._c = c;
      row.sgn = metric.better === 'lower' ? 1 : -1;
    }
    rows.push(row);
  }
  // Holm per family over (row x statistic), B raised to 2m/alpha.
  for (const r of rows) if (r.verdict === 'relative' && r.pairs < 10) r.verdict = 'insufficient pairs';
  const families = new Map();
  for (const r of rows) if (r.verdict === 'relative') (families.get(r.family) ?? families.set(r.family, []).get(r.family)).push(r);
  const famOut = {};
  for (const [fam, list] of families) {
    const m = list.length * 2;
    const B = Math.max(GATE.resamples, Math.ceil((2 * m) / alpha));
    // Each row from its own stream (the seed and the row's key), so a row's answer never depends on the others. The
    // first pass takes the configured resamples; a row whose p is at that pass's floor is resampled B times, so the
    // smallest p's can pass Holm's first steps (the others' p's are far above any Holm threshold already).
    const streamOf = (r) => mulberry32(GATE.rngSeed ^ [...r.key].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 0));
    for (const r of list) {
      r.boot = bootstrap(r._b, r._c, r.sgn, r.tol, GATE.resamples, streamOf(r));
      if (B > GATE.resamples && Math.min(r.boot.pMed, r.boot.pP90) <= 2 / (GATE.resamples + 1)) r.boot = bootstrap(r._b, r._c, r.sgn, r.tol, B, streamOf(r));
    }
    const tests = list.flatMap((r) => [{ r, stat: 'med', p: r.boot.pMed }, { r, stat: 'p90', p: r.boot.pP90 }]).sort((a, b) => a.p - b.p);
    let stop = false;
    tests.forEach((t, i) => {
      if (!stop && t.p <= alpha / (m - i)) (t.r.rejected ??= []).push(t.stat);
      else stop = true;
    });
    for (const r of list) {
      const established = r.boot.upMed <= r.tol.med + 1e-9 && r.boot.upP90 <= r.tol.p90 + 1e-9;
      r.stat = r.rejected ? `REGRESSION (${r.rejected.join(', ')})` : established ? 'non-regression' : 'inconclusive';
      // A bound: met by both, the statistical verdict stands beside it ("pass" unless it is a regression); met by the
      // base and lost by the candidate, FAIL unless non-regression is established (then "bound at its edge": both
      // ensembles sit at the bound and the flip is within noise; listed for the verdict, never silently passed);
      // failed by the base, the statistical verdict alone (the intermediate non-regression policy).
      if (r.boundCase === 'met') r.verdict = r.rejected ? r.stat : 'pass';
      else if (r.boundCase === 'lost') r.verdict = r.rejected ? r.stat : established ? 'bound at its edge (non-regression established)' : 'FAIL (bound met by the base, lost by the candidate)';
      else r.verdict = r.stat;
    }
    famOut[fam] = {
      severity: list[0].severity,
      rows: list.length,
      tests: m,
      B,
      regressions: list.filter((r) => r.rejected).length,
      established: list.filter((r) => r.stat === 'non-regression').length,
      inconclusive: list.filter((r) => r.stat === 'inconclusive').length,
    };
  }
  for (const r of rows) {
    delete r._b;
    delete r._c;
  }
  const count = (f) => rows.filter(f).length;
  const classes = {};
  for (const r of rows) classes[r.class] = (classes[r.class] ?? 0) + 1;
  // Diagnostic only: the old gate (report's verdict) over the same seeds.
  let oldFails = 0;
  for (const r of rows) {
    if (!r.base || !r.cand || r.class === 'diagnostic') continue;
    const sample = [...(base.get(r.key) ?? cand.get(r.key)).values()][0];
    const medOk = meets(sample, r.cand.excessMedian);
    const p90Ok = meets(sample, r.cand.excessP90);
    const noWorse = !worse(sample, r.cand.median, r.base.median) && !worse(sample, r.cand.p90, r.base.p90);
    const baseFails = !meets(sample, r.base.excessMedian) || !meets(sample, r.base.excessP90);
    if (!((baseFails || (medOk && p90Ok)) && noWorse)) oldFails++;
  }
  const summary = {
    base: baseName,
    cand: candName,
    seeds: [from, to],
    offset,
    classes,
    families: famOut,
    invariantFails: count((r) => r.class === 'invariant' && r.verdict !== 'pass'),
    invariantExisting: count((r) => r.class === 'invariant' && r.verdict.includes('existing')),
    boundFails: count((r) => r.class === 'bound' && r.verdict.startsWith('FAIL')),
    boundsBaseFails: count((r) => r.class === 'bound' && r.baseMeets === false),
    boundEdges: count((r) => r.verdict.startsWith('bound at its edge')),
    gated: Object.values(famOut).reduce((s, f) => s + f.rows, 0),
    regressions: count((r) => r.verdict.startsWith('REGRESSION')),
    safetyRegressions: count((r) => r.verdict.startsWith('REGRESSION') && r.severity === 'safety'),
    inconclusive: count((r) => r.stat === 'inconclusive'),
    oldGateFailingRows: oldFails,
    oldGateRows: count((r) => r.base && r.cand && r.class !== 'diagnostic'),
  };
  const fmt = (x) => (x === null || x === undefined || Number.isNaN(x) ? '-' : Number.isInteger(x) ? String(x) : x.toFixed(3));
  console.log(`Statistical gate: ${candName} against ${baseName}, seeds ${from}-${to}${offset ? ` (second run's seeds +${offset}, unpaired relabelling)` : ''}`);
  console.log(`Classes: ${Object.entries(classes).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  console.log(`Invariant rows failing: ${summary.invariantFails} (existing in base: ${summary.invariantExisting}); bounds failed where the base meets them: ${summary.boundFails}; bounds the base already fails: ${summary.boundsBaseFails}; bounds lost at their edge within noise: ${summary.boundEdges}`);
  for (const [fam, f] of Object.entries(famOut))
    console.log(`Family ${fam} (${f.severity}): ${f.rows} rows, ${f.tests} tests, B ${f.B}: ${f.regressions} regressions, ${f.established} non-regression established, ${f.inconclusive} inconclusive`);
  console.log(`Diagnostic only: the old gate's failing rows ${oldFails} of ${summary.oldGateRows}`);
  const show = (r) =>
    `  ${r.key}\n    ${r.class}${r.metric ? `/${r.metric}` : ''}: ${r.verdict}` +
    (r.base ? `  base median ${fmt(r.base.median)} p90 ${fmt(r.base.p90)} max ${fmt(r.base.max)} fails ${r.base.fails}/${r.base.n}` : '') +
    (r.cand ? `  cand median ${fmt(r.cand.median)} p90 ${fmt(r.cand.p90)} max ${fmt(r.cand.max)} fails ${r.cand.fails}/${r.cand.n}` : '') +
    (r.boot ? `\n    T_med ${fmt(r.boot.obsMed)} (95% up ${fmt(r.boot.upMed)}, tol ${fmt(r.tol.med)}, p ${fmt(r.boot.pMed)})  T_p90 ${fmt(r.boot.obsP90)} (95% up ${fmt(r.boot.upP90)}, tol ${fmt(r.tol.p90)}, p ${fmt(r.boot.pP90)})` : '') +
    (r.candFails?.length ? `\n    second run fails on seeds ${r.candFails.join(' ')}; base on ${r.baseFails.join(' ') || 'none'}` : '');
  const flagged = rows.filter((r) => r.verdict.startsWith('REGRESSION') || r.verdict.startsWith('FAIL') || r.stat === 'inconclusive' || r.verdict.startsWith('bound at') || r.verdict === 'unclassified');
  console.log(`\nRows needing attention (${flagged.length}):`);
  for (const r of flagged.sort((a, b) => a.key.localeCompare(b.key))) console.log(show(r));
  if (opts.json) writeFileSync(opts.json, JSON.stringify({ summary, rows }, null, 1));
  return summary;
}

/** The registered seed sets (ensemble-gate.json): a run over a spent validation set is refused. */
function checkSeedSet(first, count) {
  for (const set of GATE.seedSets) {
    const [a, b] = set.seeds;
    if (first <= b && first + count - 1 >= a && set.status === 'spent')
      throw new Error(`seeds ${first}-${first + count - 1} overlap the spent set ${set.name} (${a}-${b}): a new candidate needs a new, untouched validation set`);
  }
}

const [mode, ...rest] = process.argv.slice(2);
const opts = args(rest);
if (mode === 'run') await run(opts);
else if (mode === 'report') report(opts);
else if (mode === 'gate') gate(opts);
else {
  console.error('usage: ensemble.mjs run <out-dir> [--seeds N] [--jobs J] [--only regex] [files...] | report name=dir ... [--base name] [--all] [--json file] | gate base=dir cand=dir [--seeds a-b] [--offset N] [--json file]');
  process.exit(2);
}
