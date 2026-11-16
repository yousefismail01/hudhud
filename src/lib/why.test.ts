import { passageRange } from '@/data/quran';
import { afterDayWith } from '@/lib/forecast';
import { buildPlan, DEFAULT_SETTINGS, explainPlan, isDueOn, NO_AGENDA, noorFor, type PlanSettings, rebuildPlan } from '@/lib/plan';
import { dayKey, shiftDay } from '@/lib/strength';
import { juz, NOW, type Part, snapshotOf } from '@/lib/testing';
import { SHORT_WORDS, SUMMARY_WORDS, type Why, whyOf } from '@/lib/why';

const noonOf = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12).getTime();
};

const THREE_JUZ: Part[] = [
  { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 5 },
  { ranges: [juz(29)], strength: 0.85, reviewedDaysAgo: 12 },
  { ranges: [juz(28)], strength: 0.6, reviewedDaysAgo: 25 },
];

/** Every string and number in a reason, however deep. */
function leaves(value: unknown, strings: string[], numbers: number[]): void {
  if (typeof value === 'string') strings.push(value);
  else if (typeof value === 'number') numbers.push(value);
  else if (Array.isArray(value)) for (const v of value) leaves(v, strings, numbers);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) leaves(v, strings, numbers);
}

describe('reasons agree with what the engine did, over a simulated month', () => {
  const cases: [string, Part[], PlanSettings][] = [
    ['three juz, 45 minutes', THREE_JUZ, { ...DEFAULT_SETTINGS, minutes: 45 }],
    ['three juz, 20 minutes, slow', THREE_JUZ, { ...DEFAULT_SETTINGS, minutes: 20, speed: { review: 1.4, fresh: 1.3 } }],
    ['two juz kept, weak half', [{ ranges: [juz(1)], strength: 0.95, reviewedDaysAgo: 20 }, { ranges: [juz(2)], strength: 0.4, reviewedDaysAgo: 30 }], { ...DEFAULT_SETTINGS, minutes: 30 }],
  ];

  test.each(cases)('%s', (_name, parts, s) => {
    let snapshot = snapshotOf(parts);
    let agenda = NO_AGENDA;
    let key = dayKey(NOW);
    const kinds = new Set<string>();
    let resumed = 0;
    for (let day = 0; day < 30; day++) {
      const time = noonOf(key);
      const plan = buildPlan(snapshot, s, time, agenda);
      const { outlook } = explainPlan(snapshot, s, time, [], agenda);
      for (const task of plan) {
        const why: Why = whyOf(task, snapshot, s, time, [], agenda);
        if (why.kind === 'old' && why.continuesFrom) resumed++;
        kinds.add(why.kind);
        expect(why.kind).toBe(task.kind);

        const strings: string[] = [];
        const numbers: number[] = [];
        leaves(why, strings, numbers);
        for (const n of numbers) expect(Number.isInteger(n)).toBe(true);
        for (const text of strings) {
          expect(text).not.toMatch(/tier|interval|factor/i);
          expect(text).not.toMatch(/\d\.\d/);
        }
        expect(why.summary.length).toBeGreaterThan(10);

        // Short enough for a card, and one short sentence for the sheet.
        expect(why.short.split(/\s+/).length).toBeLessThanOrEqual(SHORT_WORDS);
        expect(why.summary.split(/\s+/).length).toBeLessThanOrEqual(SUMMARY_WORDS);
        expect(why.summary.replace(/\.$/, '')).not.toMatch(/[.!?] /);

        if (why.kind === 'old') {
          // Ported for the walk: every passage is next in the walk, or pulled forward, as the engine built it,
          // and none is resting.
          for (const p of why.passages) {
            const o = outlook.get(p.passage)!;
            expect(['walk', 'overdue', 'returned']).toContain(p.chosen);
            if (o.tier === 'firm' || o.tier === 'settled') expect(isDueOn(o.dueDay, time)).toBe(true);
            const piece = task.pieces!.find((x) => x.ranges.some((r) => r.start <= passageRange(p.passage).end && r.end >= passageRange(p.passage).start))!;
            expect(p.chosen).toBe(piece.role === 'run' ? 'walk' : piece.role);
          }
          // Pieces are the engine's, the run first; a run that continues from yesterday says where.
          expect(why.pieces.map((x) => x.role)).toEqual(task.pieces!.map((x) => x.role));
          expect(why.pieces.flatMap((piece) => piece.passages).sort((x, y) => x - y)).toEqual(why.passages.map((p) => p.passage));
          if (why.continuesFrom) expect(why.summary).toContain(why.continuesFrom);
          expect(why.minutes).toBeLessThanOrEqual(why.dayMinutes + 3);
        }
        if (why.kind === 'new') {
          expect(why.end).not.toBeNull();
          expect(why.summary).toMatch(/^(Relearns what slipped|Continues from|Begins) /);
        }
        if (why.kind === 'rescue') expect(why.summary).toMatch(/last recited/);
        if (task.skippedTimes) expect(why.skippedTimes).toBe(task.skippedTimes);
      }
      ({ snapshot, agenda } = afterDayWith(snapshot, s, plan, time, agenda));
      key = shiftDay(key, 1);
    }
    expect(kinds.has('old')).toBe(true);
    expect(resumed).toBeGreaterThan(10);
  });
});

describe('reading a day mid-way', () => {
  test('with one task done, the others are explained from the same rebuild', () => {
    const snapshot = snapshotOf(THREE_JUZ);
    const s = { ...DEFAULT_SETTINGS, minutes: 45 };
    const plan = buildPlan(snapshot, s, NOW);
    const today = plan.map((t) => (t.kind === 'old' ? { ...t, done: true, rating: 'solid' as const, earned: noorFor(t, 'solid') } : t));
    const pending = rebuildPlan(snapshot, s, NOW, today).find((t) => !t.done)!;
    const why = whyOf(pending, snapshot, s, NOW, today);
    expect(why.kind).toBe(pending.kind);
    if (why.kind === 'new') expect(why.end).not.toBeNull();
    // The completed task is still explained, from the facts as they stand.
    expect(whyOf(today.find((t) => t.done)!, snapshot, s, NOW, today).kind).toBe('old');
  });
});

test('examples from the three-juz reciter', () => {
  const snapshot = snapshotOf(THREE_JUZ);
  const s = { ...DEFAULT_SETTINGS, minutes: 45 };
  const plan = buildPlan(snapshot, s, NOW);
  const old = whyOf(plan.find((t) => t.kind === 'old')!, snapshot, s, NOW);
  const fresh = whyOf(plan.find((t) => t.kind === 'new')!, snapshot, s, NOW);
  // No walk recited yet: it starts with what has waited longest.
  expect(old.summary).toBe('Starts with what has waited longest.');
  expect(old.short).toBe('Due for review');
  expect(fresh.summary).toBe('Begins Al-Hadid.');
  expect(fresh.short).toBe('Begins Al-Hadid');
});

test('the second day of the walk continues from where the first ended', () => {
  const snapshot = snapshotOf(THREE_JUZ);
  const s = { ...DEFAULT_SETTINGS, minutes: 45 };
  const first = buildPlan(snapshot, s, NOW);
  const { snapshot: next, agenda } = afterDayWith(snapshot, s, first, NOW, NO_AGENDA);
  const tomorrow = noonOf(shiftDay(dayKey(NOW), 1));
  const old = buildPlan(next, s, tomorrow, agenda).find((t) => t.kind === 'old')!;
  const why = whyOf(old, next, s, tomorrow, [], agenda);
  expect(why.kind).toBe('old');
  if (why.kind !== 'old') return;
  expect(why.continuesFrom).not.toBeNull();
  expect(why.summary).toBe(`Continues from ${why.continuesFrom}, where your last review stopped.`);
  expect(why.short).toMatch(/^Continues \S+$/);
});

test('a kind skipped three days running says so', () => {
  const snapshot = snapshotOf(THREE_JUZ);
  const s = { ...DEFAULT_SETTINGS, minutes: 45 };
  const days = [1, 2, 3].map((n) => shiftDay(dayKey(NOW), -n));
  const agenda = { ...NO_AGENDA, skipDays: { new: days } };
  const fresh = buildPlan(snapshot, s, NOW, agenda).find((t) => t.kind === 'new')!;
  expect(fresh.skippedTimes).toBe(3);
  const why = whyOf(fresh, snapshot, s, NOW, [], agenda);
  expect(why.short).toBe('Skipped 3 times');
  expect(why.summary.split(/\s+/).length).toBeLessThanOrEqual(SUMMARY_WORDS);
});
