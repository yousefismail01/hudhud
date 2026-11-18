/**
 * The gate for lib/memory-model: is the learned forgetting curve better than
 * today's fixed one? See lib/testing-memory for the simulated reciters.
 *
 * `npm run test:long` prints the table and checks the verdict against
 * `LEARNED_IN_PLAN`. The rule: for every reciter type (averaged over seeds and
 * starts, in both truths), the learned curve's log-loss is lower, and planning
 * by it is not worse: no more than 1 point more reviews forgotten, no less than
 * 0.01 lower recall truly held at the end, and (for reciters who forget no
 * faster than average, for whom fewer new lines is not the right answer) no
 * more than 10% fewer new lines.
 */
import { LEARNED_IN_PLAN } from '@/lib/memory-model';
import { EVAL_SETTINGS, type Family, type Outcome, runReciter, score, type Scores, type Truth, TRUTHS } from '@/lib/testing-memory';
import { describeLong, mixedStart, spread } from '@/lib/testing-sim';

const DAYS = 180;
const SEEDS = [1, 2, 3];
const STARTS = [
  { name: 'Juz 30, 30 min', start: () => spread(30, 30, 0.9, 10), settings: { ...EVAL_SETTINGS, minutes: 30 } },
  { name: '10 juz, 60 min', start: () => mixedStart(21, 30), settings: { ...EVAL_SETTINGS, minutes: 60 } },
];
const FAMILIES: Family[] = ['latent', 'curve'];

type Row = { family: Family; start: string; truth: Truth; fixed: Scores; learned: Scores; a: Outcome; b: Outcome; m: number };

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
const avgOutcome = (os: Outcome[]): Outcome => ({
  reviews: mean(os.map((o) => o.reviews)),
  forgot: mean(os.map((o) => o.forgot)),
  slipped: mean(os.map((o) => o.slipped)),
  reviewMinutes: mean(os.map((o) => o.reviewMinutes)),
  newLines: mean(os.map((o) => o.newLines)),
  heldAtEnd: mean(os.map((o) => o.heldAtEnd)),
});

function evaluate(): Row[] {
  const rows: Row[] = [];
  for (const family of FAMILIES)
    for (const st of STARTS)
      for (const truth of TRUTHS) {
        const fixedPreds = [];
        const learnedPreds = [];
        const a: Outcome[] = [];
        const b: Outcome[] = [];
        const ms: number[] = [];
        for (const seed of SEEDS) {
          const fixedRun = runReciter(truth, { learn: false, days: DAYS, family, seed, start: st.start(), settings: st.settings });
          const learnedRun = runReciter(truth, { learn: true, days: DAYS, family, seed, start: st.start(), settings: st.settings });
          fixedPreds.push(...fixedRun.fixed);
          learnedPreds.push(...fixedRun.learned);
          a.push(fixedRun.outcome);
          b.push(learnedRun.outcome);
          ms.push(Math.exp(fixedRun.memory.reciter.mu));
        }
        rows.push({ family, start: st.name, truth, fixed: score(fixedPreds), learned: score(learnedPreds), a: avgOutcome(a), b: avgOutcome(b), m: mean(ms) });
      }
  return rows;
}

const better = (r: Row) => r.learned.logLoss < r.fixed.logLoss;
const notWorse = (r: Row) =>
  r.b.forgot <= r.a.forgot + 0.01 && r.b.heldAtEnd >= r.a.heldAtEnd - 0.01 && (r.truth.reciter < 1 || r.b.newLines >= 0.9 * r.a.newLines);

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const f3 = (x: number) => x.toFixed(3);

function table(rows: Row[]): string {
  const head =
    '| Truth | Start | Reciter | n | Log-loss fixed→learned | Brier | ECE | Learned × | Forgot | Review min/day | New lines | Held at end | Pred. better | Outcomes not worse |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|';
  const lines = rows.map(
    (r) =>
      `| ${r.family} | ${r.start} | ${r.truth.name} (×${r.truth.reciter}${r.truth.hardShare ? `, ${pct(r.truth.hardShare)} at ×${r.truth.hard}` : ''}) | ${r.fixed.n} | ${f3(r.fixed.logLoss)}→${f3(r.learned.logLoss)} | ${f3(r.fixed.brier)}→${f3(r.learned.brier)} | ${f3(r.fixed.ece)}→${f3(r.learned.ece)} | ${r.m.toFixed(2)} | ${pct(r.a.forgot)}→${pct(r.b.forgot)} | ${r.a.reviewMinutes.toFixed(1)}→${r.b.reviewMinutes.toFixed(1)} | ${r.a.newLines.toFixed(0)}→${r.b.newLines.toFixed(0)} | ${f3(r.a.heldAtEnd)}→${f3(r.b.heldAtEnd)} | ${better(r) ? 'yes' : 'no'} | ${notWorse(r) ? 'yes' : 'no'} |`,
  );
  return [head, ...lines].join('\n');
}

describeLong('memory model gate', () => {
  it('learned curve goes into the plan only if it passes for every reciter type', () => {
    const rows = evaluate();
    const fs = jest.requireActual<{ writeFileSync: (path: string, text: string) => void }>('fs');
    if (process.env.EVAL_OUT) fs.writeFileSync(process.env.EVAL_OUT, table(rows));
    console.log(table(rows));
    const passes = rows.every((r) => better(r) && notWorse(r));
    expect(passes).toBe(LEARNED_IN_PLAN);
  }, 900_000);
});

describe('memory model evaluation, short', () => {
  it('learns a fast forgetter as fast and predicts their ratings better', () => {
    const truth = TRUTHS.find((t) => t.name === 'Fast forgetter')!;
    const run = runReciter(truth, { learn: false, days: 90, family: 'latent', start: spread(30, 30, 0.9, 10), settings: { ...EVAL_SETTINGS, minutes: 30 } });
    expect(Math.exp(run.memory.reciter.mu)).toBeLessThan(0.8);
    expect(score(run.learned).logLoss).toBeLessThan(score(run.fixed).logLoss);
  }, 60_000);
});
