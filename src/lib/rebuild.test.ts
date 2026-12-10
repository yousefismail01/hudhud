import { passageOfAyah } from '@/data/quran';
import { buildPlan, DEFAULT_SETTINGS, noorFor, passageOutlook, rebuildPlan, type PlanSettings, type Task, type TaskKind } from '@/lib/plan';
import { emptySnapshot, type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween, type Confidence, CONFIDENCE_STRENGTH, strengthAfter } from '@/lib/strength';
import { juz, memorizedRows, NOW, pages, rowsFor, snapshotOf, type Part } from '@/lib/testing';

const settings: PlanSettings = { ...DEFAULT_SETTINGS };
const KINDS: TaskKind[] = ['old', 'recent', 'new', 'rescue'];

/** What `completeTask` in the store does to progress, applied to a snapshot. */
function recite(snapshot: Snapshot, task: Task, rating: Confidence, time = NOW): Snapshot {
  const rows = [];
  for (const { start, end } of task.ranges) {
    for (let id = start; id <= end; id++) {
      const known = snapshot.state[id] === AyahState.Memorized;
      if (task.kind !== 'new' && !known) continue;
      rows.push({
        ayah_id: id,
        state: AyahState.Memorized,
        strength: known ? strengthAfter(snapshot.strength[id], rating, calendarDaysBetween(snapshot.reviewedAt[id], time)) : CONFIDENCE_STRENGTH[rating],
        last_reviewed_at: time,
        memorized_at: known ? snapshot.memorizedAt[id] : time,
        updated_at: time,
      });
    }
  }
  return withRows(snapshot, rows);
}

function finish(plan: Task[], kind: TaskKind, rating: Confidence): Task[] {
  return plan.map((t) => (t.kind === kind ? { ...t, done: true, rating, earned: noorFor(t, rating) } : t));
}

/** The passages the tasks touch. */
const pagesOf = (tasks: Task[]): Set<number> => {
  const out = new Set<number>();
  for (const { ranges } of tasks) {
    for (const { start, end } of ranges) for (let p = passageOfAyah(start); p <= passageOfAyah(end); p++) out.add(p);
  }
  return out;
};
const ayahsOf = (tasks: Task[]): Set<number> => {
  const out = new Set<number>();
  for (const { ranges } of tasks) for (const { start, end } of ranges) for (let id = start; id <= end; id++) out.add(id);
  return out;
};

// Juz 30 solid and 28 weak are old; a few pages are recent; juz 29 and 27 are old and solid.
const MIXED: Part[] = [
  { ranges: [juz(29)], strength: 0.9, reviewedDaysAgo: 3 },
  // Weak (rescue) but not yet past its deadline: a juz 40 days late now takes the whole day, new work included.
  { ranges: [juz(28)], strength: 0.3, reviewedDaysAgo: 6 },
  { ranges: [juz(27)], strength: 0.9, reviewedDaysAgo: 5 },
  { ranges: pages(300, 301), strength: 0.9, reviewedDaysAgo: 1, learnedDaysAgo: 2 },
];

// Three old pages: one weak and long unreviewed, two strong. Old review takes the weak one.
const FEW_OLD: Part[] = [
  { ranges: pages(600), strength: 0.3, reviewedDaysAgo: 60 },
  { ranges: pages(601, 602), strength: 0.9, reviewedDaysAgo: 3 },
];

const fixtures: Record<string, { snapshot: Snapshot; settings: PlanSettings }> = {
  beginner: { snapshot: emptySnapshot(), settings },
  mixed: { snapshot: snapshotOf(MIXED), settings },
  'few old': { snapshot: snapshotOf(FEW_OLD), settings },
  'start direction': { snapshot: snapshotOf(MIXED), settings: { ...settings, direction: 'start' } },
};

describe('fixtures are meaningful', () => {
  test('mixed has all four kinds', () => {
    expect(buildPlan(fixtures.mixed.snapshot, settings, NOW).map((t) => t.kind)).toEqual(KINDS);
  });
  test('few old has old review only for the weak material, and no rescue', () => {
    const plan = buildPlan(fixtures['few old'].snapshot, settings, NOW);
    // Madinah page 600 (100:10 to 102:8) lies in three one-section surahs; review takes the memorized
    // ayahs of those passages, and names exactly those (the passage engine named the whole passages). The page is late:
    // whole surahs would read Al-'Asr (page 601, recited 3 days ago, not due) on the day's allowance, which on a day with
    // late material they never spend beyond what passage by passage would (E12, sixth review), so the run is passage by
    // passage.
    expect(plan.find((t) => t.kind === 'old')?.title).toBe('Al-\'Adiyat 10 to At-Takathur 8');
    expect(plan.some((t) => t.kind === 'rescue')).toBe(false);
  });
});

describe('rebuildPlan', () => {
  test('nothing done: equals buildPlan, whatever the pending tasks were', () => {
    for (const { snapshot, settings: s } of Object.values(fixtures)) {
      const built = buildPlan(snapshot, s, NOW);
      expect(rebuildPlan(snapshot, s, NOW, [])).toEqual(built);
      expect(rebuildPlan(snapshot, s, NOW, built)).toEqual(built);
    }
  });

  test.each(KINDS)('%s completed: frozen as given, and not built a second time', (kind) => {
    const { snapshot } = fixtures.mixed;
    const plan = finish(buildPlan(snapshot, settings, NOW), kind, 'shaky');
    const done = plan.find((t) => t.kind === kind)!;
    const after = recite(snapshot, done, 'shaky');
    const rebuilt = rebuildPlan(after, settings, NOW, plan);
    expect(rebuilt.filter((t) => t.kind === kind)).toEqual([done]);
    expect(new Set(rebuilt.map((t) => t.id)).size).toBe(rebuilt.length);
    const order = rebuilt.map((t) => KINDS.indexOf(t.kind));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  test('new completed: pending recent leaves out the pages just memorized', () => {
    const { snapshot } = fixtures.mixed;
    const plan = finish(buildPlan(snapshot, settings, NOW), 'new', 'solid');
    const done = plan.find((t) => t.kind === 'new')!;
    const after = recite(snapshot, done, 'solid');
    const fresh = pagesOf([done]);

    // Without the rule, the recent block would take them in: they are recent now.
    const recentNow = new Set(passageOutlook(after, settings, NOW).filter((p) => p.tier === 'recent').map((p) => p.passage));
    expect([...fresh].some((p) => recentNow.has(p))).toBe(true);
    const naive = { minutes: Infinity };

    const rebuilt = rebuildPlan(after, settings, NOW, plan);
    const recent = rebuilt.find((t) => t.kind === 'recent')!;
    expect(recent).toBeDefined();
    expect([...pagesOf([recent])].some((p) => fresh.has(p))).toBe(false);
    // Minutes follow the pages that remain.
    expect(recent.minutes).toBeLessThan(naive.minutes!);
    expect(recent.subtitle).toBe(`${pagesOf([recent]).size} sections`);
  });

  test('old completed as Forgot: no rescue for those passages', () => {
    const { snapshot } = fixtures['few old'];
    const plan = finish(buildPlan(snapshot, settings, NOW), 'old', 'weak');
    const done = plan.find((t) => t.kind === 'old')!;
    const after = recite(snapshot, done, 'weak');
    const recited = pagesOf([done]);

    // Control, ported: with the old task frozen but nothing excluded (and none of the day's older review
    // spent), the passage just heard is still not rescued: ayahs recited today are fresh (FRESH_SHARE).
    const noExclusion = rebuildPlan(after, settings, NOW, [{ ...done, ranges: [], minutes: 0 }]);
    for (const p of pagesOf(noExclusion.filter((t) => t.kind === 'rescue'))) expect(recited.has(p)).toBe(false);

    const rebuilt = rebuildPlan(after, settings, NOW, plan);
    expect(rebuilt.some((t) => t.kind === 'rescue')).toBe(false);
    expect(rebuilt.find((t) => t.kind === 'old')).toEqual(done);
  });

  test('old completed, then an unrelated juz marked memorized: old unchanged, pending reflects it', () => {
    const snapshot = snapshotOf(MIXED);
    const plan = finish(buildPlan(snapshot, settings, NOW), 'old', 'solid');
    const done = plan.find((t) => t.kind === 'old')!;
    const afterRecital = recite(snapshot, done, 'solid');
    const before = rebuildPlan(afterRecital, settings, NOW, plan);

    const edited = withRows(afterRecital, memorizedRows({ ranges: [juz(26)], strength: 0.9, reviewedDaysAgo: 0 }));
    const rebuilt = rebuildPlan(edited, settings, NOW, plan);
    expect(rebuilt.find((t) => t.kind === 'old')).toEqual(done);
    expect(before.find((t) => t.kind === 'new')).toBeDefined();
    const newTask = rebuilt.find((t) => t.kind === 'new')!;
    expect(newTask).toBeDefined();
    expect(newTask).not.toEqual(before.find((t) => t.kind === 'new'));
    // Juz 26 holds the first half of Adh-Dhariyat, the begun surah new work was finishing (lib/order).
    const marked = ayahsOf([{ ...done, ranges: [juz(26)] }]);
    expect([...ayahsOf([newTask])].some((id) => marked.has(id))).toBe(false);
  });

  test('a pending task whose ranges are marked Not memorized changes or disappears; completed are untouched', () => {
    const { snapshot } = fixtures.mixed;
    const plan = finish(buildPlan(snapshot, settings, NOW), 'old', 'solid');
    const done = plan.find((t) => t.kind === 'old')!;
    const afterRecital = recite(snapshot, done, 'solid');
    const before = rebuildPlan(afterRecital, settings, NOW, plan);
    const recent = before.find((t) => t.kind === 'recent')!;

    const cleared = withRows(
      afterRecital,
      rowsFor(recent.ranges, { state: AyahState.NotStarted, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW }),
    );
    const rebuilt = rebuildPlan(cleared, settings, NOW, plan);
    expect(rebuilt.find((t) => t.kind === 'recent')).toBeUndefined();
    expect(rebuilt.find((t) => t.kind === 'old')).toEqual(done);
  });

  test('rest day: only the completed tasks', () => {
    const { snapshot } = fixtures.mixed;
    const rest: PlanSettings = { ...settings, days: [true, false, true, true, true, true, true] };
    const plan = finish(buildPlan(snapshot, settings, NOW), 'recent', 'solid');
    const done = plan.find((t) => t.kind === 'recent')!;
    expect(rebuildPlan(snapshot, rest, NOW, plan)).toEqual([done]);
    expect(rebuildPlan(snapshot, rest, NOW, buildPlan(snapshot, settings, NOW))).toEqual([]);
  });

  // Holds here because these fixtures memorize whole pages. The guarantee itself is per page and
  // for old, recent and rescue: a completed page task also spans ayahs on it that are not memorized.
  test('nothing recited today is pending again, on whole-page fixtures; ids are unique', () => {
    for (const { snapshot, settings: s } of Object.values(fixtures)) {
      const start = buildPlan(snapshot, s, NOW);
      const subsets: TaskKind[][] = KINDS.flatMap((a, i) => [[a], ...KINDS.slice(i + 1).map((b) => [a, b])]);
      for (const kinds of subsets) {
        let plan = start;
        let current = snapshot;
        for (const kind of kinds) {
          const task = plan.find((t) => t.kind === kind && !t.done);
          if (!task) continue;
          plan = finish(plan, kind, kind === 'old' ? 'weak' : 'solid');
          current = recite(current, task, kind === 'old' ? 'weak' : 'solid');
          plan = rebuildPlan(current, s, NOW, plan);
        }
        const done = plan.filter((t) => t.done);
        const pending = plan.filter((t) => !t.done);
        const clash = [...ayahsOf(done)].filter((id) => ayahsOf(pending).has(id));
        expect(clash).toEqual([]);
        expect(new Set(plan.map((t) => t.id)).size).toBe(plan.length);
      }
    }
  });
});
