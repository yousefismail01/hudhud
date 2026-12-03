import { DEFAULT_MUSHAF, mushafOf, NO_PAGES } from '@/data/mushafs';
import {
  AYAH_LINES,
  juzOfAyah,
  pageRange,
  passageOfAyah,
  passageRange,
  quarterRange,
  surahOfAyah,
  surahRange,
  TOTAL_AYAHS,
} from '@/data/quran';
import { afterDay, forecast, restingWell, weakSpots } from '@/lib/forecast';
import { labelOf } from '@/lib/labels';
import { orderKeyOf, surahOrder } from '@/lib/order';
import {
  buildPlan,
  dayAllowance,
  DEFAULT_SETTINGS,
  isStalePlan,
  noorFor,
  passageOutlook,
  type PlanSettings,
  rebuildPlan,
  summarizePlan,
  type Task,
} from '@/lib/plan';
import { emptySnapshot, type Snapshot } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween, dayKey, shiftDay } from '@/lib/strength';
import { juz, NOW, type Part, snapshotOf } from '@/lib/testing';

const noonOf = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12).getTime();
};
const minutesOf = (tasks: Task[]) => tasks.reduce((sum, t) => sum + (t.minutes ?? 0), 0);
const linesOf = ({ start, end }: { start: number; end: number }) => {
  let lines = 0;
  for (let id = start; id <= end; id++) lines += AYAH_LINES[id];
  return lines;
};
const isPassage = (r: { start: number; end: number }) => {
  const p = passageRange(passageOfAyah(r.start));
  return p.start === r.start && p.end === r.end;
};

// A reciter with three juz: juz 30 solid, 29 a little older, 28 shaky.
const THREE_JUZ: Part[] = [
  { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 5 },
  { ranges: [juz(29)], strength: 0.85, reviewedDaysAgo: 12 },
  { ranges: [juz(28)], strength: 0.6, reviewedDaysAgo: 25 },
];

describe('minutes for the same ayahs are those of the page engine', () => {
  // Recorded from the page-based engine (commit 7f89091) for the same fixture and day. The finish
  // at 45 minutes moved once since, on purpose: the young step-down (plan.ts YOUNG_DAYS, 2026-11-30)
  // reviews what was learned 14 to 30 days ago every few days, and the projection pays for it each
  // week (2031-09-08 before). Today's figures are unchanged: nothing in the fixture is young.
  test.each([
    [20, { cycle: 19, review: 9.7, lines: 1, finish: null }],
    [45, { cycle: 9, review: 20.5, lines: 3, finish: '2031-12-15' }],
  ])('three juz at %i minutes: same cycle, review load, new lines and finish', (minutes, before) => {
    const s = summarizePlan(snapshotOf(THREE_JUZ), { ...DEFAULT_SETTINGS, minutes }, NOW);
    expect(s.cycle).toBe(before.cycle);
    // Tolerance: the page engine's figures were rounded to 0.1 minute for the record.
    expect(Math.abs(s.reviewMinutes - before.review)).toBeLessThanOrEqual(0.05);
    expect(s.lines).toBe(before.lines);
    expect(s.finishAt && new Date(s.finishAt).toISOString().slice(0, 10)).toBe(before.finish);
  });

  test('each review task costs exactly the lines of its memorized ayahs', () => {
    // Uniform strength, so every passage is costed at the strong rate.
    const snapshot = snapshotOf([{ ranges: [juz(30), juz(29)], strength: 0.9, reviewedDaysAgo: 8 }]);
    const plan = buildPlan(snapshot, DEFAULT_SETTINGS, NOW);
    const old = plan.find((t) => t.kind === 'old')!;
    let lines = 0;
    for (const r of old.ranges) for (let id = r.start; id <= r.end; id++) if (snapshot.state[id] === AyahState.Memorized) lines += AYAH_LINES[id];
    expect(old.minutes!).toBeCloseTo((lines / 15) * 1.5, 9);
  });
});

/** The size of the day's biggest checkpoint: its longest continuous range, in lines, and the passages it touches. */
function biggestCheckpoint(task: Task | undefined): { lines: number; sections: number } {
  let best = { lines: 0, sections: 0 };
  for (const r of task?.ranges ?? []) {
    const lines = linesOf(r);
    if (lines > best.lines) best = { lines, sections: passageOfAyah(r.end) - passageOfAyah(r.start) + 1 };
  }
  return best;
}

describe('review checkpoints', () => {
  // Juz 1 to 3 standard and due, so the size comes from ability and time alone.
  const snapshot = snapshotOf([{ ranges: [juz(1), juz(2), juz(3)], strength: 0.85, reviewedDaysAgo: 9 }]);
  const slow: PlanSettings = { ...DEFAULT_SETTINGS, goal: 'keep', minutes: 5, speed: { review: 1.6, fresh: 1 } };
  const fast: PlanSettings = { ...DEFAULT_SETTINGS, goal: 'keep', minutes: 60, speed: { review: 0.7, fresh: 1 } };

  test('a slow reciter with little time is asked for one section, a fast one for a quarter or more', () => {
    const small = biggestCheckpoint(buildPlan(snapshot, slow, NOW).find((t) => t.kind === 'old'));
    const big = biggestCheckpoint(buildPlan(snapshot, fast, NOW).find((t) => t.kind === 'old'));
    expect(small.sections).toBeLessThanOrEqual(2);
    expect(small.lines).toBeLessThan(linesOf(quarterRange(5)));
    // A quarter is 24 to 76 lines; the median is 37.5.
    expect(big.lines).toBeGreaterThanOrEqual(linesOf(quarterRange(5)));
    expect(big.sections).toBeGreaterThan(2);
  });

  // Ported for the walk: a run now crosses surahs and divides a passage too long for the day, so
  // ranges are no longer whole passages. What holds: whole ayahs, memorized ones only, and the day
  // within its budget and allowance.
  test('review names only memorized ayahs, and the day stays within its budget', () => {
    for (const s of [slow, fast, DEFAULT_SETTINGS]) {
      for (let day = 0; day < 20; day++) {
        const plan = buildPlan(snapshot, s, NOW + day * 86400000);
        for (const t of plan.filter((x) => x.kind !== 'new')) {
          for (const r of t.ranges) for (let id = r.start; id <= r.end; id++) expect(snapshot.state[id]).toBe(AyahState.Memorized);
        }
        const over = minutesOf(plan) - s.minutes;
        if (!plan.some((t) => t.longAyah)) expect(over).toBeLessThanOrEqual(dayAllowance(s.minutes) + 1e-9);
      }
    }
  });
});

/** A beginner's learning order under the settings: the surahs in order, each from its first ayah. */
const learningOrderOf = (s: PlanSettings): number[] =>
  surahOrder(orderKeyOf(s)).flatMap((n) => {
    const { start, end } = surahRange(n);
    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
  });
const endsPassage = (id: number) => passageRange(passageOfAyah(id)).end === id;

describe('new portions end on a stopping point', () => {
  // The default (Juz 'Amma from An-Naba: sections of several lines) and from An-Nas back (`ammaFrom: 'end'`,
  // the short surahs first), which this was written for.
  const ORDERS = [
    ['from An-Naba', {}],
    ['from An-Nas', { ammaFrom: 'end' }],
  ] as const;
  const SIZES = [8, 12, 20, 30, 45, 60, 90, 120, 180];
  test.each(ORDERS.flatMap(([name, order]) => SIZES.map((minutes) => [minutes, name, order] as const)))('%i minutes, %s: a ruku’ end when one is within 70–110%% of the size, else the ayah that reaches it', (minutes, _name, order) => {
    const s: PlanSettings = { ...DEFAULT_SETTINGS, ...order, minutes };
    const LEARNING_ORDER = learningOrderOf(s);
    expect(LEARNING_ORDER[0]).toBe(surahRange(s.ammaFrom === 'end' ? 114 : 78).start);
    const task = buildPlan(emptySnapshot(), s, NOW).find((t) => t.kind === 'new')!;
    const target = Math.min(45, minutes / 4);
    const last = task.ranges[task.ranges.length - 1].end;
    const index = LEARNING_ORDER.indexOf(last);
    expect(task.ranges.map((r) => r.end - r.start + 1).reduce((a, b) => a + b, 0)).toBe(index + 1);
    let amount = 0;
    const candidates: number[] = [];
    for (let i = 0; i < LEARNING_ORDER.length && amount <= target * 1.1; i++) {
      amount += AYAH_LINES[LEARNING_ORDER[i]];
      if (endsPassage(LEARNING_ORDER[i]) && amount >= target * 0.7 && amount <= target * 1.1) candidates.push(i);
    }
    if (candidates.length) {
      expect(endsPassage(last)).toBe(true);
      expect(candidates).toContain(index);
    } else {
      // The ayah that reaches the size, or a closing tail of one or two after it.
      let reach = 0;
      let i = 0;
      while (i < LEARNING_ORDER.length && (reach += AYAH_LINES[LEARNING_ORDER[i]]) < target) i++;
      expect(index - i).toBeGreaterThanOrEqual(0);
      expect(index - i).toBeLessThanOrEqual(2);
    }
    for (const r of task.ranges) expect(surahOfAyah(r.start).n).toBe(surahOfAyah(r.end).n);
  });

  test('a long ayah is taken whole', () => {
    // Al-Baqarah 282, the longest ayah (about a page), is the next to learn; the day's size is a few lines.
    const id = surahRange(2).start + 281;
    const snapshot = snapshotOf([{ ranges: [{ start: juz(3).start, end: id - 1 }], strength: 0.95, reviewedDaysAgo: 1 }]);
    const s: PlanSettings = { ...DEFAULT_SETTINGS, direction: 'start', goal: 'parts', goalJuz: [3], minutes: 20 };
    const task = buildPlan(snapshot, s, NOW).find((t) => t.kind === 'new')!;
    expect(task).toBeDefined();
    expect(task.ranges[0]).toEqual({ start: id, end: id });
    expect(linesOf(task.ranges[0])).toBeGreaterThan(10);
  });
});

describe('a month of plans speaks in passages', () => {
  const FIXTURES: Part[][] = [
    THREE_JUZ,
    [{ ranges: [juz(1), juz(2)], strength: 0.95, reviewedDaysAgo: 20 }],
    [{ ranges: [juz(28)], strength: 0.3, reviewedDaysAgo: 40 }, { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 3 }],
    [],
  ];

  test('no title, subtitle or place contains a page; the page reference is its own field', () => {
    const madinah = mushafOf(DEFAULT_MUSHAF);
    const none = mushafOf(NO_PAGES);
    const kinds = new Set<string>();
    for (const parts of FIXTURES) {
      const s: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 40 };
      let snapshot = snapshotOf(parts);
      let key = dayKey(NOW);
      for (let day = 0; day < 30; day++) {
        const time = noonOf(key);
        const plan = buildPlan(snapshot, s, time);
        for (const t of plan) {
          kinds.add(t.kind);
          expect(`${t.title} ${t.subtitle}`).not.toMatch(/page/i);
          const label = labelOf(t.ranges, madinah);
          expect(`${label.title} ${label.place}`).not.toMatch(/page/i);
          // One run of pages, or the runs a plan of stretches apart is on (lib/labels pageRefOf, Q-066).
          expect(label.pageRef).toMatch(/^pages?\u00A0(\d+(\u2060–\u2060\d+)?)((, (\d+(\u2060–\u2060\d+)?))* and (\d+(\u2060–\u2060\d+)?)|, in parts)?$/);
          expect(labelOf(t.ranges, none).pageRef).toBeNull();
        }
        snapshot = afterDay(snapshot, s, plan, time);
        key = shiftDay(key, 1);
      }
      for (const day of forecast(snapshot, s, noonOf(key), buildPlan(snapshot, s, noonOf(key)))) {
        for (const t of day.tasks) expect(`${t.title} ${t.subtitle}`).not.toMatch(/page/i);
      }
      for (const spot of [...weakSpots(snapshot, s, noonOf(key), 10), ...restingWell(snapshot, s, noonOf(key), 10)]) {
        expect(labelOf(spot.range, madinah).title).not.toMatch(/page/i);
      }
    }
    expect([...kinds].sort()).toEqual(['new', 'old', 'recent', 'rescue']);
  });

  test('the print chosen for page references changes nothing the plan schedules', () => {
    const snapshot = snapshotOf(THREE_JUZ);
    expect(buildPlan(snapshot, { ...DEFAULT_SETTINGS, mushaf: NO_PAGES }, NOW)).toEqual(buildPlan(snapshot, DEFAULT_SETTINGS, NOW));
  });
});

describe('120 days, learning two juz and keeping them, at solid ratings', () => {
  const s: PlanSettings = { ...DEFAULT_SETTINGS, goal: 'parts', goalJuz: [29, 30], minutes: 45, speed: { review: 0.8, fresh: 1.2 } };
  const DAYS = 120;
  const problems: string[] = [];
  const seen = { recent: 0, repair: 0, standard: 0, firm: 0, settled: 0 };
  const lastReview = new Float64Array(TOTAL_AYAHS + 1);
  let maxGap = 0;
  let learned = 0;
  {
    let snapshot = emptySnapshot();
    let key = dayKey(NOW);
    for (let day = 0; day < DAYS; day++) {
      const time = noonOf(key);
      const plan = buildPlan(snapshot, s, time);
      const review = minutesOf(plan.filter((t) => t.kind !== 'new'));
      const fresh = plan.find((t) => t.kind === 'new');
      if (review > s.minutes + 0.5) problems.push(`day ${day}: review ${review.toFixed(1)}`);
      // New work may run past its share by 10% (a ruku' end) or by the ayah that reaches it and a two-ayah tail.
      const share = Math.max(0, s.minutes - review);
      const overrun = fresh ? Math.max(share * 0.1, linesOf({ start: fresh.ranges[fresh.ranges.length - 1].end - 2, end: fresh.ranges[fresh.ranges.length - 1].end }) * 4 * 1.2) : 0;
      if (minutesOf(plan) > s.minutes + 0.5 + overrun) problems.push(`day ${day}: total ${minutesOf(plan).toFixed(1)}`);
      for (const t of plan) for (const r of t.ranges) {
        if (r.start > r.end) problems.push(`day ${day}: empty range`);
        if (t.kind === 'new') for (let a = r.start; a <= r.end; a++) {
          if (snapshot.state[a] === AyahState.Memorized) problems.push(`day ${day}: new work on a memorized ayah`);
          if (juzOfAyah(a) < 29) problems.push(`day ${day}: new work outside the goal`);
        }
      }
      snapshot = afterDay(snapshot, s, plan, time);
      for (let id = 1; id <= TOTAL_AYAHS; id++) {
        if (snapshot.state[id] !== AyahState.Memorized || snapshot.reviewedAt[id] !== time) continue;
        if (lastReview[id]) maxGap = Math.max(maxGap, calendarDaysBetween(lastReview[id], time));
        lastReview[id] = time;
      }
      for (const p of passageOutlook(snapshot, s, time)) seen[p.tier]++;
      key = shiftDay(key, 1);
    }
    for (let id = juz(29).start; id <= juz(30).end; id++) if (snapshot.state[id] === AyahState.Memorized) learned++;
  }

  test('no day runs over, and new work only ever goes to new ayahs in the goal', () => {
    expect(problems).toEqual([]);
  });

  test('material moves from recent to old, through the tiers', () => {
    expect(learned).toBeGreaterThan(0);
    expect(seen.recent).toBeGreaterThan(0);
    expect(seen.standard).toBeGreaterThan(0);
    expect(seen.firm).toBeGreaterThan(0);
  });

  test('no passage waits longer than the 60-day cap plus a week', () => {
    expect(maxGap).toBeLessThanOrEqual(67);
  });
});

describe('the saved plan through a change of engine or print', () => {
  const snapshot = snapshotOf(THREE_JUZ);
  const plan = buildPlan(snapshot, DEFAULT_SETTINGS, NOW);
  const done = plan.map((t) => (t.kind === 'old' ? { ...t, done: true, rating: 'solid' as const, earned: noorFor(t, 'solid') } : t));

  test('switching print mid-day keeps the completed task exactly as recited', () => {
    const rebuilt = rebuildPlan(snapshot, { ...DEFAULT_SETTINGS, mushaf: NO_PAGES }, NOW, done);
    expect(rebuilt.filter((t) => t.done)).toEqual([done.find((t) => t.kind === 'old')]);
    expect(rebuilt.filter((t) => t.kind === 'old')).toHaveLength(1);
  });

  test('a plan saved by the page engine: completed tasks frozen, pending ones rebuilt as passages', () => {
    // As the page engine saved it: page titles, ranges of whole Madinah pages, no `unit`.
    const pageRanges = [pageRange(590), pageRange(591)];
    const saved: Task[] = [
      { id: 'old', kind: 'old', title: 'Pages 590–591', subtitle: 'Old review, 2 pages', ranges: pageRanges, noor: 80, minutes: 3, done: true, rating: 'solid', earned: 80 },
      { id: 'recent', kind: 'recent', title: 'Page 600', subtitle: 'Recent review, 1 page', ranges: [pageRange(600)], noor: 40, minutes: 1.5, done: false },
    ];
    expect(isStalePlan(saved)).toBe(true);
    const rebuilt = rebuildPlan(snapshot, DEFAULT_SETTINGS, NOW, saved);
    expect(rebuilt[0]).toEqual(saved[0]);
    expect(isStalePlan(rebuilt)).toBe(false);
    for (const t of rebuilt.filter((x) => !x.done)) {
      expect(t.title).not.toMatch(/page/i);
      // Nothing recited today is asked for again.
      for (const r of t.ranges) for (const done of pageRanges) expect(r.end < done.start || r.start > done.end).toBe(true);
    }
    expect(isStalePlan(plan)).toBe(false);
  });
});

/** Not used by the app: guards the helper above against a silly mistake. */
test('isPassage recognises passages and only them', () => {
  expect(isPassage(passageRange(18))).toBe(true);
  expect(isPassage({ start: passageRange(18).start, end: passageRange(18).end - 1 })).toBe(false);
});

export type { Snapshot };
