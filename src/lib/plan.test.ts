import { buildPlan, DEFAULT_SETTINGS, type PlanSettings, type Task } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { emptySnapshot } from '@/lib/snapshot';
import { juz, NOW, pages, snapshotOf } from '@/lib/testing';

const KIND_ORDER = ['old', 'recent', 'new', 'rescue'];

const settings: PlanSettings = { ...DEFAULT_SETTINGS };
const restDay: PlanSettings = { ...DEFAULT_SETTINGS, days: [true, false, true, true, true, true, true] };

const fixtures: Record<string, { snapshot: Snapshot; settings: PlanSettings }> = {
  beginner: { snapshot: emptySnapshot(), settings },
  'a few juz solid': {
    snapshot: snapshotOf([
      { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 3 },
      { ranges: [juz(29)], strength: 0.85, reviewedDaysAgo: 10 },
      { ranges: pages(582, 583), strength: 0.9, reviewedDaysAgo: 1, learnedDaysAgo: 2 },
    ]),
    settings,
  },
  'weak old pages, rescue': {
    snapshot: snapshotOf([
      { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 3 },
      { ranges: [juz(28)], strength: 0.3, reviewedDaysAgo: 40 },
      { ranges: [juz(27)], strength: 0.3, reviewedDaysAgo: 60 },
    ]),
    settings: { ...settings, minutes: 20 },
  },
  'rest day': {
    snapshot: snapshotOf([{ ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 3 }]),
    settings: restDay,
  },
};

describe('buildPlan characterization', () => {
  test('NOW is a Monday', () => {
    expect(new Date(NOW).getDay()).toBe(1);
  });

  for (const [name, { snapshot, settings: s }] of Object.entries(fixtures)) {
    describe(name, () => {
      const tasks: Task[] = buildPlan(snapshot, s, NOW);

      test('ids are unique and equal their kind', () => {
        expect(new Set(tasks.map((t) => t.id)).size).toBe(tasks.length);
        for (const t of tasks) expect(t.id).toBe(t.kind);
      });

      test('order is old, recent, new, rescue', () => {
        const order = tasks.map((t) => KIND_ORDER.indexOf(t.kind));
        expect(order).toEqual([...order].sort((a, b) => a - b));
      });

      test('full output', () => {
        expect(tasks).toMatchSnapshot();
      });
    });
  }

  test('a rest day returns nothing', () => {
    expect(buildPlan(fixtures['rest day'].snapshot, restDay, NOW)).toEqual([]);
  });

  test('fixtures cover every kind between them', () => {
    const kinds = new Set(Object.values(fixtures).flatMap((f) => buildPlan(f.snapshot, f.settings, NOW).map((t) => t.kind)));
    expect([...kinds].sort()).toEqual(['new', 'old', 'rescue', 'recent'].sort());
  });
});
