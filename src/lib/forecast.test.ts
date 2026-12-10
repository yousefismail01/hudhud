import { juzOfAyah, passageRange } from '@/data/quran';
import { settleAgenda } from '@/lib/agenda';
import { afterDayWith, expectedRating, forecast, restingWell, weakSectionsByJuz, weakSpots } from '@/lib/forecast';
import { buildPlan, DEFAULT_SETTINGS, NO_AGENDA, noorFor, passageOutlook, type PlanSettings, type Task } from '@/lib/plan';
import { applyRecitation } from '@/lib/recitation';
import { emptySnapshot, type Snapshot, summarize } from '@/lib/snapshot';
import { type Confidence, confidenceOf, dayKey, shiftDay } from '@/lib/strength';
import { juz, NOW, type Part, pages, snapshotOf } from '@/lib/testing';

const settings: PlanSettings = { ...DEFAULT_SETTINGS };
// Wednesday and Saturday off.
const restful: PlanSettings = { ...settings, days: [true, true, true, false, true, true, false] };

const PARTS: Part[] = [
  { ranges: [juz(30)], strength: 1, reviewedDaysAgo: 10 },
  { ranges: [juz(29)], strength: 0.9, reviewedDaysAgo: 4 },
  { ranges: pages(500, 503), strength: 0.4, reviewedDaysAgo: 30 },
  { ranges: pages(560, 561), strength: 0.9, reviewedDaysAgo: 1, learnedDaysAgo: 3 },
];

const noonOf = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12).getTime();
};

/** One step better than the task's material holds at `time`, worked out independently of the forecast. */
const STEP: Record<Confidence, Confidence> = { weak: 'shaky', shaky: 'solid', solid: 'solid' };
function ratingFor(snapshot: Snapshot, task: Task, time: number): Confidence {
  if (task.kind === 'new') return 'solid';
  let sum = 0;
  let count = 0;
  for (const range of task.ranges) {
    const found = summarize(snapshot, range, time);
    sum += found.strength * found.memorized;
    count += found.memorized;
  }
  return count ? STEP[confidenceOf(sum / count)] : 'solid';
}

function reciteAll(snapshot: Snapshot, s: PlanSettings, tasks: Task[], time: number): Snapshot {
  let current = snapshot;
  for (const task of tasks.filter((t) => !t.done)) {
    const rating = ratingFor(current, task, time);
    current = applyRecitation({ snapshot: current, task, rating, time, startedAt: 0, day: dayKey(time), settings: s, log: [] }).after;
  }
  return current;
}

describe('forecast', () => {
  const snapshot = snapshotOf(PARTS);

  test('one entry per calendar day from today, seven by default', () => {
    const today = buildPlan(snapshot, settings, NOW);
    const days = forecast(snapshot, settings, NOW, today);
    expect(days.map((d) => d.day)).toEqual([0, 1, 2, 3, 4, 5, 6].map((i) => shiftDay(dayKey(NOW), i)));
    expect(forecast(snapshot, settings, NOW, today, 3)).toHaveLength(3);
  });

  test('today is the plan as given, done and pending', () => {
    const built = buildPlan(snapshot, settings, NOW);
    const today = built.map((t, i) => (i === 0 ? { ...t, done: true, rating: 'solid' as const, earned: noorFor(t, 'solid') } : t));
    const [first] = forecast(snapshot, settings, NOW, today);
    expect(first.tasks).toBe(today);
    expect(first.rest).toBe(false);
    expect(first.minutes).toBeCloseTo(today.reduce((sum, t) => sum + (t.minutes ?? 0), 0));
  });

  test('rest days say so and have no tasks', () => {
    // NOW is a Monday: Wednesday is day 2, Saturday day 5.
    const days = forecast(snapshot, restful, NOW, buildPlan(snapshot, restful, NOW));
    expect(days.map((d) => d.rest)).toEqual([false, false, true, false, false, true, false]);
    for (const day of days.filter((d) => d.rest)) {
      expect(day.tasks).toEqual([]);
      expect(day.minutes).toBe(0);
    }
  });

  test('is deterministic', () => {
    const today = buildPlan(snapshot, settings, NOW);
    expect(forecast(snapshot, settings, NOW, today)).toEqual(forecast(snapshot, settings, NOW, today));
  });

  test('does not change the snapshot it is given', () => {
    const before = snapshot.strength.slice();
    forecast(snapshot, settings, NOW, buildPlan(snapshot, settings, NOW));
    expect(snapshot.strength).toEqual(before);
  });

  test.each([
    ['every day', settings],
    ['with rest days', restful],
  ])('each later day is what buildPlan gives after really reciting the day before (%s)', (_name, s) => {
    // Ported for the walk: the day after is planned from where the walk stopped, as the store does,
    // so the check carries the agenda (and settles it each day) alongside progress.
    const today = buildPlan(snapshot, s, NOW);
    const days = forecast(snapshot, s, NOW, today, 10);
    let state = afterDayWith(snapshot, s, today, NOW, NO_AGENDA);
    for (let i = 1; i < days.length; i++) {
      const time = noonOf(days[i].day);
      const agenda = settleAgenda(state.agenda, state.snapshot, s, time).agenda;
      const expected = days[i].rest ? [] : buildPlan(state.snapshot, s, time, agenda);
      expect(days[i].tasks).toEqual(expected);
      state = afterDayWith(state.snapshot, s, expected, time, agenda);
    }
  });

  test('pending tasks today count as recited for tomorrow; done ones do not', () => {
    const built = buildPlan(snapshot, settings, NOW);
    const allDone = built.map((t) => ({ ...t, done: true }));
    const tomorrow = noonOf(shiftDay(dayKey(NOW), 1));
    // With nothing pending, tomorrow is planned from the snapshot as it is.
    expect(forecast(snapshot, settings, NOW, allDone, 2)[1].tasks).toEqual(buildPlan(snapshot, settings, tomorrow));
    // With everything pending, tomorrow sees today's recitations.
    expect(forecast(snapshot, settings, NOW, built, 2)[1].tasks).toEqual(
      buildPlan(reciteAll(snapshot, settings, built, NOW), settings, tomorrow),
    );
  });

  test('crosses the clocks going back without losing or doubling a day', () => {
    const friday = new Date(2026, 9, 30, 9).getTime();
    const days = forecast(snapshot, settings, friday, buildPlan(snapshot, settings, friday), 5);
    expect(days.map((d) => d.day)).toEqual(['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02', '2026-11-03']);
  });
});

describe('expectedRating: a day that goes to plan improves things one step', () => {
  const task = (ranges: Task['ranges']): Task => ({ id: 'old', kind: 'old', title: '', subtitle: '', ranges, noor: 80, done: false });
  const snapshot = snapshotOf([
    { ranges: pages(10), strength: 0.3, reviewedDaysAgo: 1 },
    { ranges: pages(11), strength: 0.6, reviewedDaysAgo: 1 },
    { ranges: pages(12), strength: 0.9, reviewedDaysAgo: 1 },
  ]);
  test.each([
    [10, 'shaky'],
    [11, 'solid'],
    [12, 'solid'],
  ] as const)('page %i is assumed to go %s', (page, rating) => {
    expect(expectedRating(snapshot, task(pages(page)), NOW)).toBe(rating);
  });
  test('new work is assumed solid', () => {
    expect(expectedRating(emptySnapshot(), { ...task(pages(1)), kind: 'new', id: 'new' }, NOW)).toBe('solid');
  });
});

describe('weakSpots', () => {
  const snapshot = snapshotOf([
    { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 2 },
    { ranges: pages(10, 12), strength: 0.3, reviewedDaysAgo: 30 },
    { ranges: pages(13), strength: 0.9, reviewedDaysAgo: 1 },
    { ranges: pages(14), strength: 0.3, reviewedDaysAgo: 10 },
    { ranges: pages(20, 21), strength: 0.6, reviewedDaysAgo: 0 },
    { ranges: pages(48, 51), strength: 0.5, reviewedDaysAgo: 5 },
  ]);

  test('runs of passages within a surah, weakest first, solid material left out', () => {
    const spots = weakSpots(snapshot, settings, NOW, 10);
    // Passages, not pages: Madinah pages 10-12 lie in passages 9-11, and passage 11 also holds the solid page 13, but
    // a passage is as weak as its weakest stretch (lib/health `weakestHold`, plan E8), so its slipping ayah keeps it in
    // the weak run (by the passage's mean it was a shaky run of its own); pages 48-51 split at the surah.
    expect(spots.map((s) => [s.surah, s.first, s.last, s.confidence])).toEqual([
      [2, 9, 12, 'weak'],
      [2, 40, 41, 'shaky'],
      [3, 42, 43, 'shaky'],
      [2, 16, 17, 'shaky'],
    ]);
    expect(spots[0].range).toEqual({ start: 69, end: 103 });
    expect(spots[0].name).toBe('Al-Baqarah');
    expect(spots[0].juz).toBe(1);
    expect(spots[2].juz).toBe(3);
    for (let i = 1; i < spots.length; i++) expect(spots[i].strength).toBeGreaterThanOrEqual(spots[i - 1].strength - 1e-9);
  });

  test('weakSectionsByJuz counts the same sections, each in the juz it begins in', () => {
    const byJuz = weakSectionsByJuz(snapshot, settings, NOW);
    expect(byJuz).toHaveLength(30);
    const spots = weakSpots(snapshot, settings, NOW, 1000);
    const expected = new Array<number>(30).fill(0);
    for (const spot of spots) for (let p = spot.first; p <= spot.last; p++) expected[juzOfAyah(passageRange(p).start) - 1]++;
    expect(byJuz).toEqual(expected);
    // The fixture's weak material: Juz 1 (passages 9-12 and 16-17) and Juz 3 (Al-Baqarah 40-41, Al Imran 42-43).
    expect(byJuz[0]).toBe(6);
    expect(byJuz[2]).toBe(4);
    expect(byJuz.reduce((a, b) => a + b, 0)).toBe(10);
    expect(weakSectionsByJuz(snapshotOf([{ ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 1 }]), settings, NOW).every((n) => n === 0)).toBe(true);
  });

  test('respects the limit, and finds nothing when all is solid', () => {
    expect(weakSpots(snapshot, settings, NOW, 2)).toHaveLength(2);
    expect(weakSpots(snapshotOf([{ ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 1 }]), settings, NOW, 5)).toEqual([]);
  });
});

describe('restingWell', () => {
  const snapshot = snapshotOf([
    { ranges: [juz(30)], strength: 1, reviewedDaysAgo: 5 },
    { ranges: pages(20, 21), strength: 0.97, reviewedDaysAgo: 1 },
    { ranges: [juz(29)], strength: 0.9, reviewedDaysAgo: 2 },
  ]);

  test('firm and settled material only, soonest back first, with its tier', () => {
    const resting = restingWell(snapshot, settings, NOW, 200);
    expect(resting[0]).toMatchObject({ surah: 2, first: 16, last: 17, tier: 'firm', juz: 1 });
    expect(resting.slice(1).every((r) => r.surah >= 78 && r.tier === 'settled')).toBe(true);
    for (let i = 1; i < resting.length; i++) expect(resting[i].dueDay >= resting[i - 1].dueDay).toBe(true);
    // Juz 29 is standard and does not appear; each surah of juz 30 does.
    expect(resting.some((r) => r.surah === 67)).toBe(false);
    expect(new Set(resting.map((r) => r.surah)).size).toBe(1 + (114 - 78 + 1));
  });

  test('back on the day the plan has it due', () => {
    const outlook = new Map(passageOutlook(snapshot, settings, NOW).map((p) => [p.passage, p.dueDay]));
    for (const run of restingWell(snapshot, settings, NOW, 200)) {
      let due = outlook.get(run.first)!;
      for (let p = run.first; p <= run.last; p++) if (outlook.get(p)! < due) due = outlook.get(p)!;
      expect(run.dueDay).toBe(due);
    }
    const nas = restingWell(snapshot, settings, NOW, 200).find((r) => r.surah === 114)!;
    expect(nas.dueDay).toBe(outlook.get(556));
  });

  test('respects the limit', () => {
    expect(restingWell(snapshot, settings, NOW, 3)).toHaveLength(3);
  });
});

describe('X1: forecast day 1 is the next day the store would plan', () => {
  // A reciter several days in, so the agenda has a walk, returns and goals of its own; then a day whose plan has
  // nothing left to recite (every task done, or a rest day): tomorrow's forecast is exactly the store's own plan
  // for tomorrow (settle the agenda at tomorrow, then build), with nothing invented for today.
  function evolved(s: PlanSettings, days: number) {
    let state = { snapshot: snapshotOf(PARTS), agenda: NO_AGENDA };
    let time = NOW;
    for (let i = 0; i < days; i++) {
      time = noonOf(shiftDay(dayKey(NOW), i));
      const agenda = settleAgenda(state.agenda, state.snapshot, s, time).agenda;
      state = afterDayWith(state.snapshot, s, buildPlan(state.snapshot, s, time, agenda), time, agenda);
    }
    return { ...state, time: noonOf(shiftDay(dayKey(NOW), days)) };
  }

  test.each([
    ['every task done', settings],
    ['a rest day', restful],
  ])('%s', (_name, s) => {
    for (let days = 1; days <= 6; days++) {
      const { snapshot, agenda: before, time } = evolved(s, days);
      const agenda = settleAgenda(before, snapshot, s, time).agenda;
      const today = buildPlan(snapshot, s, time, agenda).map((t) => ({ ...t, done: true }));
      const tomorrow = noonOf(shiftDay(dayKey(time), 1));
      const real = settleAgenda(agenda, snapshot, s, tomorrow).agenda;
      const day1 = forecast(snapshot, s, time, today, 2, agenda)[1];
      expect(day1.day).toBe(dayKey(tomorrow));
      expect(day1.tasks).toEqual(day1.rest ? [] : buildPlan(snapshot, s, tomorrow, real));
    }
  });
});
