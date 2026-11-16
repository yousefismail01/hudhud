import { passageRange, surahOfAyah } from '@/data/quran';
import { afterDay } from '@/lib/forecast';
import { buildPlan, DEFAULT_SETTINGS, explainPlan, isDueOn, noorFor, type PlanSettings, rebuildPlan } from '@/lib/plan';
import { dayKey, shiftDay } from '@/lib/strength';
import { juz, NOW, type Part, snapshotOf } from '@/lib/testing';
import { type Why, whyOf } from '@/lib/why';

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
    let key = dayKey(NOW);
    const kinds = new Set<string>();
    for (let day = 0; day < 30; day++) {
      const time = noonOf(key);
      const plan = buildPlan(snapshot, s, time);
      const { outlook } = explainPlan(snapshot, s, time);
      for (const task of plan) {
        const why: Why = whyOf(task, snapshot, s, time);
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

        if (why.kind === 'old') {
          const inTask = new Set(why.passages.map((p) => p.passage));
          for (const p of why.passages) {
            const o = outlook.get(p.passage)!;
            const due = isDueOn(o.dueDay, time);
            // The reason says which: due, or beside a due-or-taken one in the same surah and half way, or early.
            expect(p.chosen === 'due').toBe(due);
            if (p.chosen === 'neighbour') {
              expect(o.dueness).toBeGreaterThanOrEqual(0.5);
              const surah = surahOfAyah(passageRange(p.passage).start).n;
              expect(inTask.has(p.passage - 1) && surahOfAyah(passageRange(p.passage - 1).start).n === surah).toBe(true);
            }
            if (p.chosen === 'early') {
              // Nothing is taken early while a due passage waits.
              for (const other of outlook.values()) {
                if (other.tier !== 'recent' && isDueOn(other.dueDay, time)) expect(inTask.has(other.passage)).toBe(true);
              }
            }
          }
          // Pieces cover the task, run on without a gap, and a scattered task names them (up to four, then a count).
          expect(why.pieces.flatMap((piece) => piece.passages)).toEqual(why.passages.map((p) => p.passage));
          for (const piece of why.pieces) for (let i = 1; i < piece.passages.length; i++) expect(piece.passages[i]).toBe(piece.passages[i - 1] + 1);
          if (why.pieces.length > 1) for (const piece of why.pieces.slice(0, why.pieces.length <= 4 ? 4 : 3)) expect(why.summary).toContain(piece.title);
          expect(why.minutes).toBeLessThanOrEqual(why.dayMinutes + 3);
        }
        if (why.kind === 'new') {
          expect(why.end).not.toBeNull();
          expect(why.summary).toMatch(/^(What slipped comes back first\. )?(Continues from|Begins) /);
        }
        if (why.kind === 'rescue') expect(why.summary).toMatch(/last recited/);
      }
      snapshot = afterDay(snapshot, s, plan, time);
      key = shiftDay(key, 1);
    }
    expect(kinds.has('old')).toBe(true);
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
  expect(old.summary).toMatch(/^Last recited \d+ days ago\. These come round about every \d+( to \d+)? days\./);
  expect(fresh.summary).toMatch(/^Begins Al-Hadid\. About \d+ minutes at your pace/);
});
