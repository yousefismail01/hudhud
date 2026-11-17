/**
 * `npm run bench`: the performance suite (lib/perf-suite) on Node, printed as a
 * table, each bench's worst median held to its budget in `PERF_BUDGETS`.
 * Not part of `npm test`.
 */
import { perfReciters } from '@/lib/perf-fixtures';
import { BENCHES, type Cell, formatTable, OVER_TARGET, PERF_BUDGETS, suiteCells, worstOf } from '@/lib/perf-suite';

describe('performance budgets (Node)', () => {
  const cells: Cell[] = [];

  beforeAll(() => {
    const reciters = perfReciters();
    // Node's own high-resolution clock: the test environment's `performance` may be a stand-in.
    const { performance: hr } = jest.requireActual<{ performance: { now: () => number } }>('perf_hooks');
    for (const cell of suiteCells(reciters, { clock: () => hr.now() })) cells.push(cell);
    const worst = worstOf(cells);
    const table = formatTable(cells, (bench) => (bench ? `${worst.get(bench)!.toFixed(1)} / ${PERF_BUDGETS[bench] ?? '-'}${OVER_TARGET[bench] ? '  over target' : ''}` : 'worst / budget'));
    process.stdout.write(`\n${table}\n\nOver their phone target still:\n${Object.entries(OVER_TARGET).map(([k, v]) => `- ${k}: ${v}`).join('\n')}\n\n`);
  });

  it.each(BENCHES.map((b) => b.name))('%s is within its budget', (name) => {
    const worst = worstOf(cells).get(name)!;
    const budget = PERF_BUDGETS[name];
    expect(budget).toBeDefined();
    expect(worst).toBeLessThanOrEqual(budget);
  });
});
