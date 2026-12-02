import { AYAH_LINES, juzRange, pageRange, passageOfAyah, passageRange, surahOfAyah, surahRange, TOTAL_AYAHS } from '@/data/quran';
import { afterDay, afterDayWith } from '@/lib/forecast';
import { NEW_YOUNG_EVERY } from '@/lib/focus';
import {
  buildPlan,
  deadlineDays,
  DEFAULT_SETTINGS,
  explainPlan,
  isDueOn,
  NO_AGENDA,
  passageOutlook,
  REPAIR_BELOW,
  type PlanSettings,
  type ReviewTier,
  summarizePlan,
  type Task,
  YOUNG_EVERY,
} from '@/lib/plan';
import { emptySnapshot, type Snapshot, withRows } from '@/lib/snapshot';
import {
  AyahState,
  calendarDaysBetween,
  DAY_MS,
  dayKey,
  effectiveStrength,
  FIRM_GAP_DAYS,
  FIRM_STRENGTH,
  halfLifeDays,
  isSoftened,
  SETTLED_GAP_DAYS,
  shiftDay,
  SOFTENED_STRENGTH,
  strengthAfter,
} from '@/lib/strength';
import { juz, memorizedRows, NOW, type Part, pages, snapshotOf } from '@/lib/testing';

const settings: PlanSettings = { ...DEFAULT_SETTINGS };

const noonOf = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12).getTime();
};

/** The passages a task covers. */
const passagesIn = (task: Task | undefined): number[] => {
  const out: number[] = [];
  for (const { start, end } of task?.ranges ?? []) {
    for (let p = passageOfAyah(start); p <= passageOfAyah(end); p++) out.push(p);
  }
  return out;
};
/** The passages a stretch of ayahs touches. */
const passagesOf = ({ start, end }: { start: number; end: number }): number[] => {
  const out: number[] = [];
  for (let p = passageOfAyah(start); p <= passageOfAyah(end); p++) out.push(p);
  return out;
};

const outlookOf = (snapshot: Snapshot, s: PlanSettings, now: number) =>
  new Map(passageOutlook(snapshot, s, now).map((p) => [p.passage, p]));

const minutesOf = (tasks: Task[]) => tasks.reduce((sum, t) => sum + (t.minutes ?? 0), 0);

/** Lines of one ayah, as the plan counts them. */
const linesOfAyah = (id: number) => AYAH_LINES[id];

/**
 * The most a new portion may run past its share of the day: it stops only after
 * the ayah that reaches its target and may take a closing tail of two ayahs.
 */
function newOverrun(task: Task | undefined, perLine: number): number {
  if (!task) return 0;
  const last = task.ranges[task.ranges.length - 1].end;
  let lines = 0;
  for (let id = last; id > last - 3; id--) lines += linesOfAyah(id);
  return lines * perLine;
}

describe('strengthAfter: above 0.9 is earned by spaced solid recitations', () => {
  test('close together, solid climbs to 0.9 and no higher', () => {
    expect(strengthAfter(0.6, 'solid', 1)).toBeCloseTo(0.87);
    expect(strengthAfter(0.87, 'solid', 1)).toBeCloseTo(0.9);
    expect(strengthAfter(0.9, 'solid', 1)).toBeCloseTo(0.9);
    expect(strengthAfter(0.9, 'solid', FIRM_GAP_DAYS - 1)).toBeCloseTo(0.9);
    expect(strengthAfter(0.87, 'solid', 30)).toBeCloseTo(0.9);
  });

  test('after five days away, solid makes it firm; after fourteen more, settled', () => {
    expect(strengthAfter(0.9, 'solid', FIRM_GAP_DAYS)).toBe(FIRM_STRENGTH);
    // A long gap on a standard page earns one step, not two.
    expect(strengthAfter(0.9, 'solid', 60)).toBe(FIRM_STRENGTH);
    expect(strengthAfter(FIRM_STRENGTH, 'solid', SETTLED_GAP_DAYS - 1)).toBe(FIRM_STRENGTH);
    expect(strengthAfter(FIRM_STRENGTH, 'solid', SETTLED_GAP_DAYS)).toBe(1);
    // As stored in the snapshot's 32-bit floats.
    expect(strengthAfter(Float32Array.of(0.9)[0], 'solid', FIRM_GAP_DAYS)).toBe(FIRM_STRENGTH);
    expect(strengthAfter(Float32Array.of(FIRM_STRENGTH)[0], 'solid', SETTLED_GAP_DAYS)).toBe(1);
  });

  test('a solid review at a short gap never lowers what was earned; anything else drops it', () => {
    expect(strengthAfter(1, 'solid', 1)).toBe(1);
    expect(strengthAfter(FIRM_STRENGTH, 'solid', 0)).toBe(FIRM_STRENGTH);
    expect(strengthAfter(1, 'weak', 30)).toBe(0.3);
    expect(strengthAfter(FIRM_STRENGTH, 'weak', 30)).toBe(0.3);
  });

  test('Shaky on firm or settled material is a slip: standard (softened, 0.89), above repair; below firm it is repair (M4)', () => {
    // Owner's decision 2026-12-01: it comes back soon (lib/plan `softenedInterval`), not into repair.
    expect(strengthAfter(1, 'shaky', 30)).toBe(SOFTENED_STRENGTH);
    expect(strengthAfter(FIRM_STRENGTH, 'shaky', 0)).toBe(SOFTENED_STRENGTH);
    expect(strengthAfter(Float32Array.of(FIRM_STRENGTH)[0], 'shaky', 3)).toBe(SOFTENED_STRENGTH);
    expect(isSoftened(Float32Array.of(SOFTENED_STRENGTH)[0])).toBe(true);
    expect([0.3, 0.6, 0.87, 0.9, FIRM_STRENGTH, 1].some((x) => isSoftened(Float32Array.of(x)[0]))).toBe(false);
    // The next Solid, spaced, makes it firm again; close together, 0.9.
    expect(strengthAfter(Float32Array.of(SOFTENED_STRENGTH)[0], 'solid', FIRM_GAP_DAYS)).toBe(FIRM_STRENGTH);
    expect(strengthAfter(Float32Array.of(SOFTENED_STRENGTH)[0], 'solid', 1)).toBeCloseTo(0.9);
    expect(strengthAfter(1, 'shaky', 30)).toBeGreaterThanOrEqual(REPAIR_BELOW);
    // Anything below firm drops to 0.6 as before, under the repair line.
    expect(strengthAfter(0.9, 'shaky', 30)).toBe(0.6);
    expect(strengthAfter(Float32Array.of(0.9)[0], 'shaky', 30)).toBe(0.6);
    expect(strengthAfter(0.94, 'shaky', 30)).toBe(0.6);
    expect(strengthAfter(0.6, 'shaky', 1)).toBe(0.6);
    expect(strengthAfter(0.6, 'shaky', 1)).toBeLessThan(REPAIR_BELOW);
    // A second Shaky on what the first left softened is repair.
    expect(strengthAfter(strengthAfter(1, 'shaky', 30), 'shaky', 2)).toBe(0.6);
  });

  test('the gap is counted in calendar days, across a clock change', () => {
    const lateSat = new Date(2026, 9, 31, 23, 30).getTime();
    const earlySun = new Date(2026, 10, 1, 0, 30).getTime();
    expect(calendarDaysBetween(lateSat, earlySun)).toBe(1);
    expect(calendarDaysBetween(new Date(2026, 9, 27, 8).getTime(), new Date(2026, 10, 1, 7).getTime())).toBe(5);
    expect(calendarDaysBetween(0, NOW)).toBe(0);
  });
});

describe('halfLifeDays', () => {
  test('unchanged up to 0.9, then rising to 240 days at 1.0', () => {
    expect(halfLifeDays(0)).toBeCloseTo(20);
    expect(halfLifeDays(0.5)).toBeCloseTo(60);
    expect(halfLifeDays(0.9)).toBeCloseTo(92);
    expect(halfLifeDays(0.95)).toBeCloseTo(166);
    expect(halfLifeDays(1)).toBeCloseTo(240);
  });

  test('continuous and increasing', () => {
    expect(halfLifeDays(0.9 + 1e-9)).toBeCloseTo(halfLifeDays(0.9), 4);
    for (let s = 0; s < 1; s += 0.01) expect(halfLifeDays(s + 0.01)).toBeGreaterThan(halfLifeDays(s));
  });

  test('settled material is still solid at the 60-day cap; firm at its 40-day cap', () => {
    const at = (s: number, days: number) => effectiveStrength(s, NOW, NOW + days * DAY_MS);
    expect(at(1, 60)).toBeGreaterThanOrEqual(0.75);
    expect(at(0.99, 60)).toBeGreaterThanOrEqual(0.75);
    expect(at(FIRM_STRENGTH, 40)).toBeGreaterThanOrEqual(0.75);
    expect(at(0.93, 40)).toBeGreaterThanOrEqual(0.75);
    // Why firm stops at 40: at the threshold, 60 days would let it drift to shaky.
    expect(at(0.93, 60)).toBeLessThan(0.75);
  });
});

// Juz 30 settled, juz 29 firm, juz 28 standard; a few pages' worth in repair; two pages' worth recent.
const TIERED: Part[] = [
  { ranges: [juz(30)], strength: 1, reviewedDaysAgo: 5 },
  { ranges: [juz(29)], strength: FIRM_STRENGTH, reviewedDaysAgo: 3 },
  { ranges: [juz(28)], strength: 0.9, reviewedDaysAgo: 2 },
  { ranges: pages(500, 502), strength: 0.3, reviewedDaysAgo: 20 },
  { ranges: pages(300, 301), strength: 0.9, reviewedDaysAgo: 1, learnedDaysAgo: 2 },
];

describe('tiers and intervals', () => {
  test('each passage gets its tier, and an interval near its tier’s, on a 7-day cycle', () => {
    const snapshot = snapshotOf(TIERED);
    expect(summarizePlan(snapshot, settings, NOW).cycle).toBe(7);
    const outlook = passageOutlook(snapshot, settings, NOW);
    const expect_ = (tier: ReviewTier, base: number, reviewedDaysAgo: number) => {
      const of = outlook.filter((p) => p.tier === tier);
      expect(of.length).toBeGreaterThan(0);
      for (const p of of) {
        expect(Number.isInteger(p.intervalDays)).toBe(true);
        expect(p.intervalDays).toBeGreaterThanOrEqual(Math.floor(base * 0.85));
        expect(p.intervalDays).toBeLessThanOrEqual(Math.ceil(base * 1.15));
        expect(p.dueDay).toBe(shiftDay(dayKey(NOW - reviewedDaysAgo * DAY_MS), p.intervalDays));
      }
      return of;
    };
    expect_('settled', 28, 5);
    expect_('firm', 14, 3);
    expect_('standard', 7, 2);
    expect_('repair', 3.5, 20);
    const recent = outlook.find((p) => p.passage === passageOfAyah(pageRange(300).start))!;
    expect(recent.tier).toBe('recent');
    expect(recent.intervalDays).toBe(1);
    expect(recent.dueDay).toBe(dayKey(NOW));
    expect(recent.dueAt).toBe(new Date(2026, 10, 16).getTime());
  });

  test('intervals are spread across passages, so a cohort does not come due on one day', () => {
    const outlook = passageOutlook(snapshotOf([{ ranges: [juz(28), juz(29), juz(30)], strength: 1, reviewedDaysAgo: 0 }]), settings, NOW);
    const days = new Set(outlook.map((p) => p.dueDay));
    expect(days.size).toBeGreaterThanOrEqual(6);
    // And stable: the same passages get the same days.
    const again = passageOutlook(snapshotOf([{ ranges: [juz(28), juz(29), juz(30)], strength: 1, reviewedDaysAgo: 0 }]), settings, NOW);
    expect(again.map((p) => p.dueDay)).toEqual(outlook.map((p) => p.dueDay));
  });

  test('on the longest cycle, settled stays within 60 days and firm within 40, and both are solid when due', () => {
    const heavy: Part[] = [
      { ranges: Array.from({ length: 20 }, (_, i) => juz(i + 1)), strength: 0.9, reviewedDaysAgo: 3 },
      { ranges: [juz(30)], strength: 1, reviewedDaysAgo: 5 },
      { ranges: [juz(29)], strength: FIRM_STRENGTH, reviewedDaysAgo: 5 },
    ];
    const snapshot = snapshotOf(heavy);
    expect(summarizePlan(snapshot, settings, NOW).cycle).toBe(30);
    const outlook = passageOutlook(snapshot, settings, NOW);
    const settled = outlook.filter((p) => p.tier === 'settled');
    const firm = outlook.filter((p) => p.tier === 'firm');
    expect(Math.max(...settled.map((p) => p.intervalDays))).toBeLessThanOrEqual(60);
    expect(Math.min(...settled.map((p) => p.intervalDays))).toBeGreaterThanOrEqual(51);
    expect(Math.max(...firm.map((p) => p.intervalDays))).toBeLessThanOrEqual(40);
    for (const p of [...settled, ...firm]) {
      const at = noonOf(p.dueDay);
      expect(outlookOf(snapshot, settings, at).get(p.passage)!.strength).toBeGreaterThanOrEqual(0.75);
    }
  });

  test('a decayed passage needs repair whatever it was recorded at', () => {
    const snapshot = snapshotOf([{ ranges: pages(590), strength: 1, reviewedDaysAgo: 200 }]);
    expect(passageOutlook(snapshot, settings, NOW)[0].tier).toBe('repair');
  });

  // Ported for the walk: weak material no longer jumps the queue as an early checkpoint. Slipping
  // material (below the rescue line) is rescued at once; material needing repair above it is taken
  // when the walk reaches it, which is well within its deadline.
  test('slipping material is rescued at once; repair above the rescue line comes with the walk', () => {
    const slipping = snapshotOf([
      { ranges: pages(400, 499), strength: 0.9, reviewedDaysAgo: 6 },
      { ranges: pages(500), strength: 0.4, reviewedDaysAgo: 4 },
    ]);
    const plan = buildPlan(slipping, settings, NOW);
    const rescued = passagesIn(plan.find((t) => t.kind === 'rescue'));
    expect(rescued.length).toBe(1);
    expect(passagesOf(pageRange(500))).toContain(rescued[0]);

    let snapshot = snapshotOf([
      { ranges: pages(400, 499), strength: 0.9, reviewedDaysAgo: 6 },
      { ranges: pages(500), strength: 0.5, reviewedDaysAgo: 4 },
    ]);
    let agenda = NO_AGENDA;
    let key = dayKey(NOW);
    let reached = -1;
    for (let day = 0; day < 60 && reached < 0; day++) {
      const time = noonOf(key);
      const today = buildPlan(snapshot, settings, time, agenda);
      if (passagesIn(today.find((t) => t.kind === 'old')).some((p) => passagesOf(pageRange(500)).includes(p))) reached = day;
      ({ snapshot, agenda } = afterDayWith(snapshot, settings, today, time, agenda));
      key = shiftDay(key, 1);
    }
    expect(reached).toBeGreaterThanOrEqual(0);
    expect(reached + 4).toBeLessThanOrEqual(60);
  });

  test('settled material lowers the review load and frees minutes for new work', () => {
    const at = (strength: number) =>
      summarizePlan(snapshotOf([{ ranges: [juz(28), juz(29), juz(30)], strength, reviewedDaysAgo: 3 }]), settings, NOW);
    const standard = at(0.9);
    const firm = at(FIRM_STRENGTH);
    const settled = at(1);
    expect(firm.reviewMinutes).toBeLessThan(standard.reviewMinutes);
    expect(settled.reviewMinutes).toBeLessThan(firm.reviewMinutes);
    expect(settled.reviewMinutes).toBeCloseTo(standard.reviewMinutes / 4, 0);
    expect(settled.lines).toBeGreaterThan(standard.lines);
  });
});

describe('due on a calendar day', () => {
  // One Madinah page of settled material and nothing else, so old review takes it exactly when it is due.
  const reviewedAt = new Date(2026, 10, 2, 8).getTime();
  const keep: PlanSettings = { ...settings, goal: 'keep' };
  const snapshot = withRows(
    emptySnapshot(),
    memorizedRows({ ranges: pages(590), strength: 1, reviewedDaysAgo: (NOW - reviewedAt) / DAY_MS }),
  );
  const p = passageOutlook(snapshot, keep, NOW)[0];

  test('due from the first minute of its day, whatever the hour it was reviewed', () => {
    expect(p.dueDay).toBe(shiftDay('2026-11-02', p.intervalDays));
    const [y, m, d] = p.dueDay.split('-').map(Number);
    const sevenAm = new Date(y, m - 1, d, 7).getTime();
    const lateBefore = new Date(y, m - 1, d - 1, 23, 30).getTime();
    expect(isDueOn(p.dueDay, sevenAm)).toBe(true);
    expect(isDueOn(p.dueDay, lateBefore)).toBe(false);
    expect(passagesIn(buildPlan(snapshot, keep, sevenAm).find((t) => t.kind === 'old'))).toEqual([p.passage]);
    expect(buildPlan(snapshot, keep, lateBefore).find((t) => t.kind === 'old')).toBeUndefined();
    expect(p.dueAt).toBe(new Date(y, m - 1, d).getTime());
  });

  test('across the clocks going back', () => {
    // Reviewed at 8 am on 20 October; due day is counted in calendar days, not 24-hour blocks.
    const before = new Date(2026, 9, 20, 8).getTime();
    const s = withRows(emptySnapshot(), memorizedRows({ ranges: pages(590), strength: 1, reviewedDaysAgo: 0 }, before));
    const o = passageOutlook(s, keep, before)[0];
    expect(o.dueDay).toBe(shiftDay('2026-10-20', o.intervalDays));
    expect(o.dueDay > '2026-11-01').toBe(true);
    const [y, m, d] = o.dueDay.split('-').map(Number);
    const justAfterMidnight = new Date(y, m - 1, d, 0, 5).getTime();
    expect(passagesIn(buildPlan(s, keep, justAfterMidnight).find((t) => t.kind === 'old'))).toEqual([o.passage]);
    expect(buildPlan(s, keep, justAfterMidnight - 10 * 60 * 1000).find((t) => t.kind === 'old')).toBeUndefined();
  });
});

describe('minutes not needed for old review go to new work', () => {
  test('all old material resting: no old task, and new work gets the day', () => {
    // Juz 30 settled and just recited; the goal is the whole Quran, so there is plenty to learn.
    const snapshot = snapshotOf([{ ranges: [juz(30)], strength: 1, reviewedDaysAgo: 1 }]);
    const summary = summarizePlan(snapshot, settings, NOW);
    expect(summary.reviewMinutes).toBeGreaterThan(1);
    const plan = buildPlan(snapshot, settings, NOW);
    expect(plan.find((t) => t.kind === 'old')).toBeUndefined();
    const fresh = plan.find((t) => t.kind === 'new')!;
    // About the whole 30 minutes, at 4 minutes a line: more than the split alone would give.
    expect(fresh.minutes!).toBeGreaterThan(settings.minutes - summary.reviewMinutes);
    expect(fresh.minutes!).toBeGreaterThanOrEqual(settings.minutes - 4);
  });

  test('still subject to the pause on weak material', () => {
    const snapshot = snapshotOf([
      { ranges: [juz(30)], strength: 1, reviewedDaysAgo: 1 },
      { ranges: [juz(27), juz(28), juz(29)], strength: 0.3, reviewedDaysAgo: 2 },
    ]);
    expect(summarizePlan(snapshot, settings, NOW).slowed).toBe('paused');
    expect(buildPlan(snapshot, settings, NOW).find((t) => t.kind === 'new')).toBeUndefined();
  });
});

describe('a cohort that comes due together', () => {
  test('three juz of settled passages reviewed the same day are all back within 40 days, and no day runs over', () => {
    const keep: PlanSettings = { ...settings, goal: 'keep', minutes: 30 };
    let snapshot = snapshotOf([{ ranges: [juz(28), juz(29), juz(30)], strength: 1, reviewedDaysAgo: 0 }]);
    const cohort = passageOutlook(snapshot, keep, NOW).map((p) => p.passage);
    // Juz 28 to 30 are 63 Madinah pages and many more passages (each short surah is one).
    expect(cohort.length).toBeGreaterThanOrEqual(63);
    const seen = new Set<number>();
    let key = dayKey(NOW);
    let cleared = -1;
    for (let day = 1; day <= 50; day++) {
      key = shiftDay(key, 1);
      const time = noonOf(key);
      const plan = buildPlan(snapshot, keep, time);
      expect(minutesOf(plan)).toBeLessThanOrEqual(keep.minutes + 0.5);
      for (const passage of passagesIn(plan.find((t) => t.kind === 'old'))) seen.add(passage);
      if (cleared < 0 && cohort.every((p) => seen.has(p))) cleared = day;
      snapshot = afterDay(snapshot, keep, plan, time);
    }
    expect(cleared).toBeGreaterThan(0);
    expect(cleared).toBeLessThanOrEqual(40);
  });
});

describe('passageOutlook agrees with buildPlan', () => {
  test('over a simulated month, old review never takes a resting or recent passage', () => {
    let snapshot = snapshotOf(TIERED);
    let key = dayKey(NOW);
    let firmOrSettledSeen = 0;
    for (let day = 0; day < 30; day++) {
      const time = noonOf(key);
      const outlook = passageOutlook(snapshot, settings, time);
      const { tasks: plan, trace } = explainPlan(snapshot, settings, time);
      const old = new Set(passagesIn(plan.find((t) => t.kind === 'old')));
      const recent = new Set(passagesIn(plan.find((t) => t.kind === 'recent')));
      const byPassage = new Map(outlook.map((p) => [p.passage, p]));

      // The recent task: every recent passage, and young ones only when due (YOUNG_DAYS; a day takes young material's average share, stalest first).
      expect([...recent].filter((n) => !byPassage.get(n)!.young).sort((a, b) => a - b)).toEqual(outlook.filter((p) => p.tier === 'recent').map((p) => p.passage));
      for (const n of recent) if (byPassage.get(n)!.young) expect(isDueOn(byPassage.get(n)!.dueDay, time)).toBe(true);

      // Resting means not due, and not coming due before the walk is back round (its lap): those it takes as it passes.
      const lapEnd = shiftDay(dayKey(time), trace.old?.lap ?? 0);
      const resting = (p: (typeof outlook)[number]) => (p.tier === 'firm' || p.tier === 'settled') && !isDueOn(p.dueDay, time) && p.dueDay > lapEnd;
      for (const passage of old) {
        const p = byPassage.get(passage)!;
        expect(p.tier).not.toBe('recent');
        expect(p.young).toBeUndefined();
        // Resting only when read through with its surah (plan.ts walkWhole): another passage of the surah is owed.
        if (resting(p)) expect([...old].some((q) => q !== passage && surahOfAyah(passageRange(q).start).n === surahOfAyah(passageRange(passage).start).n && !resting(byPassage.get(q)!))).toBe(true);
        if (p.tier === 'firm' || p.tier === 'settled') firmOrSettledSeen++;
      }
      // Ported for the walk: the old "most due first" ordering is replaced by mushaf order, checked
      // day to day in walk.test.ts. What still holds: nothing resting or recent is taken.
      snapshot = afterDay(snapshot, settings, plan, time);
      key = shiftDay(key, 1);
    }
    expect(firmOrSettledSeen).toBeGreaterThan(0);
  });
});

describe('a reciter’s lifecycle, learning juz 30 from nothing at solid ratings', () => {
  const s: PlanSettings = { ...settings, goal: 'parts', goalJuz: [30], minutes: 30 };
  const DAYS = 150;
  const SLACK_DAYS = 7;

  // Run once; the tests below read what happened.
  const seenTiers: Record<ReviewTier, number> = { recent: 0, repair: 0, standard: 0, firm: 0, settled: 0 };
  const firstSettled = new Map<number, number>();
  const learnedDay = new Map<number, number>();
  const problems: string[] = [];
  let maxGap = 0;
  let finishedDay = -1;
  {
    let snapshot = emptySnapshot();
    const lastReview = new Float64Array(TOTAL_AYAHS + 1);
    let key = dayKey(NOW);
    for (let day = 0; day < DAYS; day++) {
      const time = noonOf(key);
      const plan = buildPlan(snapshot, s, time);
      const review = minutesOf(plan.filter((t) => t.kind !== 'new'));
      const fresh = plan.find((t) => t.kind === 'new');
      if (review > s.minutes + 0.5) problems.push(`day ${day}: review ${review.toFixed(1)} min`);
      if (minutesOf(plan) > s.minutes + 0.5 + newOverrun(fresh, 4)) problems.push(`day ${day}: total ${minutesOf(plan).toFixed(1)} min`);

      snapshot = afterDay(snapshot, s, plan, time);
      for (let id = 1; id <= TOTAL_AYAHS; id++) {
        if (snapshot.state[id] !== AyahState.Memorized) continue;
        if (snapshot.reviewedAt[id] === time) {
          if (lastReview[id]) maxGap = Math.max(maxGap, calendarDaysBetween(lastReview[id], time));
          lastReview[id] = time;
        }
      }
      for (const p of passageOutlook(snapshot, s, time)) {
        seenTiers[p.tier]++;
        if (!learnedDay.has(p.passage)) learnedDay.set(p.passage, day);
        if (p.tier === 'settled' && !firstSettled.has(p.passage)) firstSettled.set(p.passage, day);
      }
      if (finishedDay < 0 && summarizePlan(snapshot, s, time).maintaining) finishedDay = day;
      key = shiftDay(key, 1);
    }
  }

  test('learns the juz and then keeps it', () => {
    expect(finishedDay).toBeGreaterThan(0);
    expect(finishedDay).toBeLessThan(DAYS - 30);
  });

  test('passages pass through standard and firm on the way', () => {
    expect(seenTiers.recent).toBeGreaterThan(0);
    expect(seenTiers.standard).toBeGreaterThan(0);
    expect(seenTiers.firm).toBeGreaterThan(0);
    expect(seenTiers.settled).toBeGreaterThan(0);
  });

  test('a passage is settled only after both spaced gaps', () => {
    for (const [passage, day] of firstSettled) {
      expect(day - learnedDay.get(passage)!).toBeGreaterThanOrEqual(FIRM_GAP_DAYS + SETTLED_GAP_DAYS);
    }
  });

  test(`no passage waits longer than the 60-day cap plus ${SLACK_DAYS} days`, () => {
    expect(maxGap).toBeLessThanOrEqual(60 + SLACK_DAYS);
  });

  test('review never runs over the day; new work only by the last ayah it takes', () => {
    expect(problems).toEqual([]);
  });
});

describe('the finish estimate does not promise more than the plan does', () => {
  test('juz 30 from nothing: the projection is no more than 7 days earlier than a day-by-day run', () => {
    const s: PlanSettings = { ...settings, goal: 'parts', goalJuz: [30], minutes: 30 };
    let snapshot = emptySnapshot();
    const projected = summarizePlan(snapshot, s, NOW).finishAt!;
    expect(projected).not.toBeNull();
    let key = dayKey(NOW);
    let simulated = 0;
    for (let day = 0; day < 400 && !simulated; day++) {
      const time = noonOf(key);
      snapshot = afterDay(snapshot, s, buildPlan(snapshot, s, time), time);
      key = shiftDay(key, 1);
      if (summarizePlan(snapshot, s, noonOf(key)).maintaining) simulated = noonOf(key);
    }
    expect(simulated).toBeGreaterThan(0);
    expect(projected).toBeGreaterThanOrEqual(simulated - 7 * DAY_MS);
  });
});

describe('young material: the step down from the recent block (YOUNG_DAYS)', () => {
  // Juz 30 and the rest of juz 29 known long ago; Al-Mulk learned 20 days ago (young), Al-Qalam 5 days ago (recent).
  const mulk = surahRange(67);
  const qalam = surahRange(68);
  const known = [juz(30), { start: surahRange(69).start, end: juzRange(29).end }];
  const parts = (mulkReviewed: number, oldReviewed = 6): Part[] => [
    { ranges: known, strength: 0.9, reviewedDaysAgo: oldReviewed },
    { ranges: [mulk], strength: 0.9, reviewedDaysAgo: mulkReviewed, learnedDaysAgo: 20 },
    { ranges: [qalam], strength: 0.9, reviewedDaysAgo: 1, learnedDaysAgo: 5 },
  ];
  const mulkPassages = new Set<number>();
  for (let n = passageOfAyah(mulk.start); n <= passageOfAyah(mulk.end); n++) mulkPassages.add(n);
  const hasMulk = (task: Task | undefined) => passagesIn(task).some((n) => mulkPassages.has(n));

  test('comes back every YOUNG_EVERY days in the recent task, never in older review; the outlook says so', () => {
    const s: PlanSettings = { ...settings, minutes: 40 };
    const outlook = passageOutlook(snapshotOf(parts(YOUNG_EVERY)), s, NOW).filter((o) => mulkPassages.has(o.passage));
    expect(outlook.length).toBe(mulkPassages.size);
    for (const o of outlook) expect(o).toMatchObject({ young: true, intervalDays: YOUNG_EVERY });
    const due = buildPlan(snapshotOf(parts(YOUNG_EVERY)), s, NOW);
    expect(hasMulk(due.find((t) => t.kind === 'recent'))).toBe(true);
    for (const t of due) if (t.kind !== 'recent') expect(hasMulk(t)).toBe(false);
    // Recited yesterday: not back today, and not in the walk either.
    for (const t of buildPlan(snapshotOf(parts(1)), s, NOW)) expect(hasMulk(t)).toBe(false);
  });

  test('New first spaces it further (NEW_YOUNG_EVERY)', () => {
    const s: PlanSettings = { ...settings, minutes: 40, focus: 'new' };
    for (const o of passageOutlook(snapshotOf(parts(1)), s, NOW)) if (mulkPassages.has(o.passage)) expect(o.intervalDays).toBe(NEW_YOUNG_EVERY);
  });

  test('yields on a day too short for late older material, but never past its own deadline', () => {
    const s: PlanSettings = { ...settings, minutes: 10 };
    // Older material long past its deadline fills the day: young material due today waits.
    expect(hasMulk(buildPlan(snapshotOf(parts(YOUNG_EVERY, 50)), s, NOW).find((t) => t.kind === 'recent'))).toBe(false);
    // At its own deadline (its interval and the slack) it is taken however short the day.
    expect(hasMulk(buildPlan(snapshotOf(parts(deadlineDays('standard', YOUNG_EVERY), 50)), s, NOW).find((t) => t.kind === 'recent'))).toBe(true);
  });
});
