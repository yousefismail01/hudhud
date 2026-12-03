#!/usr/bin/env node
/**
 * Seed ensembles for the long simulations (src/lib/testing-ensemble.ts has the design; owner, 2026-12-03, E8/U4).
 *
 *   node scripts/ensemble.mjs run <out-dir> [--seeds 20] [--jobs 4] [--only <test-name regex>] <test files...>
 *     Runs the files once per seed, 0 (the single trajectory, unvaried) to N, with LONG=1 and every assertion soft and
 *     recorded: <out-dir>/seed-<s>.jsonl.
 *   node scripts/ensemble.mjs report <name>=<out-dir> ... [--base <name>] [--all] [--json <file>]
 *     For each assertion that fails on seed 0 in any run but the base (every assertion with --all): the single
 *     trajectory's value, then over seeds 1 to N the median, p90 (nearest rank) and max of the figure each test asserts,
 *     the bound, and the verdict for each run beside the base: its median and p90 meet the bound and are no worse
 *     than the base's.
 *
 * `npm run test:ensemble` runs the E8/U4 set (ENSEMBLE_FILES, ENSEMBLE_ONLY below) into .ensemble/run; then
 *   node scripts/ensemble.mjs report base=<dir> e8=.ensemble/run  (a base run made the same way on the base branch).
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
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
].join('|');

function args(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      if (k === 'all') opts.all = true;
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
  const queue = Array.from({ length: seeds + 1 }, (_, s) => s);
  await Promise.all(
    Array.from({ length: jobs }, async () => {
      while (queue.length) await runSeed(dir, queue.shift(), files.length ? files : ENSEMBLE_FILES, opts.only ?? (files.length ? undefined : ENSEMBLE_ONLY));
    }),
  );
}

/** One assertion: file, test, the asserting line, the simulation before it (budget/length) and its ordinal there. */
const keyOf = (r) => `${r.file} | ${r.test} | ${r.line} | ${r.sim} #${r.ordinal}`;

function load(dir) {
  const byKey = new Map();
  for (let s = 0; existsSync(join(dir, `seed-${s}.jsonl`)); s++) {
    for (const line of readFileSync(join(dir, `seed-${s}.jsonl`), 'utf8').split('\n')) {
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

function stats(seeds) {
  const single = seeds.get(0);
  const varied = [...seeds.values()].filter((r) => r.seed > 0);
  const figure = (r) => (r.value === null || r.bound === null ? (r.pass ? 0 : 1) : r.value);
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
  };
}

function report(opts) {
  const sets = opts._.map((a) => a.split('='));
  const baseName = opts.base ?? sets[0][0];
  const loaded = new Map(sets.map(([name, dir]) => [name, load(dir)]));
  const keys = new Set();
  for (const [name, byKey] of loaded)
    for (const [k, seeds] of byKey) if (opts.all || (name !== baseName && seeds.get(0) && !seeds.get(0).pass)) keys.add(k);
  const rows = [];
  const fmt = (x) => (x === null || Number.isNaN(x) ? '-' : Number.isInteger(x) ? String(x) : x.toFixed(3));
  for (const k of [...keys].sort()) {
    const any = [...loaded.values()].map((b) => b.get(k)).find(Boolean);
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
        st.verdict = medOk && p90Ok && noWorse !== false ? 'pass' : 'FAIL';
        st.why = [!medOk && 'median over bound', !p90Ok && 'p90 over bound', noWorse === false && 'worse than base'].filter(Boolean).join(', ');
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
          `${st.verdict ? `  → ${st.verdict}${st.why ? ` (${st.why})` : ''}` : ''}`,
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

const [mode, ...rest] = process.argv.slice(2);
const opts = args(rest);
if (mode === 'run') await run(opts);
else if (mode === 'report') report(opts);
else {
  console.error('usage: ensemble.mjs run <out-dir> [--seeds N] [--jobs J] [--only regex] [files...] | report name=dir ... [--base name] [--all] [--json file]');
  process.exit(2);
}
