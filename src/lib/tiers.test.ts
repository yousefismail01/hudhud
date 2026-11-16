import { pageOfAyah, pageRange } from '@/data/quran';
import { afterDay } from '@/lib/forecast';
import { buildPlan, DEFAULT_SETTINGS, pageOutlook, type PlanSettings, summarizePlan, type Task } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { DAY_MS, dayKey, effectiveStrength, halfLifeDays, shiftDay, strengthAfter } from '@/lib/strength';
import { juz, NOW, type Part, pages, snapshotOf } from '@/lib/testing';

const settings: PlanSettings = { ...DEFAULT_SETTINGS };

const noonOf = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12).getTime();
};

const pagesIn = (task: Task | undefined): number[] => {
  const out: number[] = [];
  for (const { start, end } of task?.ranges ?? []) {
    for (let p = pageOfAyah(start); p <= pageOfAyah(end); p++) out.push(p);
  }
  return out;
};

const outlookOf = (snapshot: Snapshot, s: PlanSettings, now: number) =>
  new Map(pageOutlook(snapshot, s, now).map((p) => [p.page, p]));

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

  test('the solid ladder: 0.87 or 0.9, then 0.94 or 0.97, then 1.0', () => {
    expect(strengthAfter(0.6, 'solid')).toBeCloseTo(0.87);
    expect(strengthAfter(0.87, 'solid')).toBeCloseTo(0.94);
    expect(strengthAfter(0.9, 'solid')).toBeCloseTo(0.97);
    expect(strengthAfter(0.94, 'solid')).toBe(1);
    expect(strengthAfter(0.97, 'solid')).toBe(1);
  });

  test('settled material is still solid at the 60-day cap; firm at its 40-day cap', () => {
    const at = (s: number, days: number) => effectiveStrength(s, NOW, NOW + days * DAY_MS);
    expect(at(1, 60)).toBeGreaterThanOrEqual(0.75);
    expect(at(0.99, 60)).toBeGreaterThanOrEqual(0.75);
    expect(at(0.93, 40)).toBeGreaterThanOrEqual(0.75);
    // Why firm stops at 40: at the threshold, 60 days would let it drift to shaky.
    expect(at(0.93, 60)).toBeLessThan(0.75);
  });
});

// Juz 30 settled, juz 29 firm, juz 28 standard; a few pages in repair; two pages recent.
const TIERED: Part[] = [
  { ranges: [juz(30)], strength: 1, reviewedDaysAgo: 5 },
  { ranges: [juz(29)], strength: 0.97, reviewedDaysAgo: 3 },
  { ranges: [juz(28)], strength: 0.9, reviewedDaysAgo: 2 },
  { ranges: pages(500, 502), strength: 0.3, reviewedDaysAgo: 20 },
  { ranges: pages(300, 301), strength: 0.9, reviewedDaysAgo: 1, learnedDaysAgo: 2 },
];

describe('tiers and intervals', () => {
  test('each page gets its tier and interval on a 7-day cycle', () => {
    const snapshot = snapshotOf(TIERED);
    expect(summarizePlan(snapshot, settings, NOW).cycle).toBe(7);
    const outlook = outlookOf(snapshot, settings, NOW);
    const check = (page: number, tier: string, interval: number, reviewedDaysAgo: number) => {
      const p = outlook.get(page)!;
      expect(p.tier).toBe(tier);
      expect(p.intervalDays).toBe(interval);
      expect(p.dueAt).toBe(NOW - reviewedDaysAgo * DAY_MS + interval * DAY_MS);
    };
    check(590, 'settled', 28, 5);
    check(570, 'firm', 14, 3);
    check(550, 'standard', 7, 2);
    check(501, 'repair', 3.5, 20);
    const recent = outlook.get(300)!;
    expect(recent.tier).toBe('recent');
    expect(recent.intervalDays).toBe(1);
    // Due at the start of the day after its last review.
    expect(recent.dueAt).toBe(new Date(2026, 10, 16).getTime());
  });

  test('on the longest cycle, settled waits 60 days and firm 40', () => {
    const heavy: Part[] = [
      { ranges: Array.from({ length: 20 }, (_, i) => juz(i + 1)), strength: 0.9, reviewedDaysAgo: 3 },
      { ranges: [juz(30)], strength: 1, reviewedDaysAgo: 5 },
      { ranges: [juz(29)], strength: 0.97, reviewedDaysAgo: 5 },
    ];
    const snapshot = snapshotOf(heavy);
    expect(summarizePlan(snapshot, settings, NOW).cycle).toBe(30);
    const outlook = outlookOf(snapshot, settings, NOW);
    expect(outlook.get(10)!.intervalDays).toBe(30);
    expect(outlook.get(590)!.intervalDays).toBe(60);
    expect(outlook.get(570)!.intervalDays).toBe(40);
    // And each is still solid on the day it comes due.
    for (const page of [590, 570]) {
      const due = outlook.get(page)!.dueAt;
      expect(outlookOf(snapshot, settings, due).get(page)!.strength).toBeGreaterThanOrEqual(0.75);
    }
  });

  test('a decayed page needs repair whatever it was recorded at', () => {
    const snapshot = snapshotOf([{ ranges: pages(590), strength: 1, reviewedDaysAgo: 200 }]);
    expect(pageOutlook(snapshot, settings, NOW)[0].tier).toBe('repair');
  });

  test('a settled page is not asked for again inside its interval', () => {
    // Juz 30 just recited, so settled at 1.0; juz 29 standard and due.
    let snapshot = snapshotOf([
      { ranges: [juz(30)], strength: 1, reviewedDaysAgo: 1 },
      { ranges: [juz(29)], strength: 0.85, reviewedDaysAgo: 6 },
    ]);
    const juz30 = new Set(pageOutlook(snapshot, settings, NOW).filter((p) => p.tier === 'settled').map((p) => p.page));
    expect(juz30.size).toBeGreaterThan(20);
    const firstDue = Math.min(...pageOutlook(snapshot, settings, NOW).filter((p) => juz30.has(p.page)).map((p) => p.dueAt));
    expect(firstDue).toBe(NOW + 27 * DAY_MS);

    let key = dayKey(NOW);
    for (let day = 0; day < 27; day++) {
      const time = noonOf(key);
      const plan = buildPlan(snapshot, settings, time);
      expect(pagesIn(plan.find((t) => t.kind === 'old')).filter((p) => juz30.has(p))).toEqual([]);
      snapshot = afterDay(snapshot, settings, plan, time);
      key = shiftDay(key, 1);
    }
    // Once due, it comes back.
    const due = buildPlan(snapshot, settings, noonOf(key));
    expect(pagesIn(due.find((t) => t.kind === 'old')).some((p) => juz30.has(p))).toBe(true);
  });

  test('a page needing repair still comes early', () => {
    // Page 500 weak, reviewed four days ago; the rest standard, reviewed six days ago.
    const snapshot = snapshotOf([
      { ranges: pages(400, 499), strength: 0.9, reviewedDaysAgo: 6 },
      { ranges: pages(500), strength: 0.5, reviewedDaysAgo: 4 },
    ]);
    const old = buildPlan(snapshot, settings, NOW).find((t) => t.kind === 'old')!;
    const chosen = pagesIn(old);
    expect(chosen).toContain(500);
    expect(chosen.length).toBeLessThan(30);
  });

  test('settled material lowers the review load and frees minutes for new work', () => {
    const at = (strength: number) =>
      summarizePlan(snapshotOf([{ ranges: [juz(28), juz(29), juz(30)], strength, reviewedDaysAgo: 3 }]), settings, NOW);
    const standard = at(0.9);
    const firm = at(0.97);
    const settled = at(1);
    expect(firm.reviewMinutes).toBeLessThan(standard.reviewMinutes);
    expect(settled.reviewMinutes).toBeLessThan(firm.reviewMinutes);
    // A quarter of the plain cycle's load, give or take rounding of the cycle into active days.
    expect(settled.reviewMinutes).toBeCloseTo(standard.reviewMinutes / 4, 0);
    expect(settled.lines).toBeGreaterThan(standard.lines);
    expect(standard.finishAt).not.toBeNull();
    expect(settled.finishAt!).toBeLessThan(standard.finishAt!);
  });
});

describe('pageOutlook agrees with buildPlan', () => {
  test('over a simulated month, old review takes the most due pages and never a resting one', () => {
    let snapshot = snapshotOf(TIERED);
    let key = dayKey(NOW);
    let firmOrSettledSeen = 0;
    for (let day = 0; day < 30; day++) {
      const time = noonOf(key);
      const outlook = pageOutlook(snapshot, settings, time);
      const plan = buildPlan(snapshot, settings, time);
      const old = new Set(pagesIn(plan.find((t) => t.kind === 'old')));
      const recent = new Set(pagesIn(plan.find((t) => t.kind === 'recent')));
      const byPage = new Map(outlook.map((p) => [p.page, p]));

      // The recent block is exactly the pages the outlook calls recent.
      expect([...recent].sort((a, b) => a - b)).toEqual(outlook.filter((p) => p.tier === 'recent').map((p) => p.page));

      const ratio = (p: (typeof outlook)[number]) => 1 - (p.dueAt - time) / (p.intervalDays * DAY_MS);
      const eligible = outlook.filter((p) => p.tier !== 'recent' && !((p.tier === 'firm' || p.tier === 'settled') && p.dueAt > time));
      for (const page of old) {
        const p = byPage.get(page)!;
        expect(p.tier).not.toBe('recent');
        if (p.tier === 'firm' || p.tier === 'settled') {
          expect(p.dueAt).toBeLessThanOrEqual(time);
          firmOrSettledSeen++;
        }
      }
      // Every page chosen is at least as due as every eligible page left out.
      const chosen = eligible.filter((p) => old.has(p.page));
      const left = eligible.filter((p) => !old.has(p.page));
      if (chosen.length && left.length) {
        expect(Math.min(...chosen.map(ratio))).toBeGreaterThanOrEqual(Math.max(...left.map(ratio)) - 1e-9);
      }
      snapshot = afterDay(snapshot, settings, plan, time);
      key = shiftDay(key, 1);
    }
    expect(firmOrSettledSeen).toBeGreaterThan(0);
  });

  test('every memorized page is in the outlook once', () => {
    const snapshot = snapshotOf(TIERED);
    const outlook = pageOutlook(snapshot, settings, NOW);
    expect(new Set(outlook.map((p) => p.page)).size).toBe(outlook.length);
    const juz30 = pageRange(582);
    expect(outlook.some((p) => p.page === pageOfAyah(juz30.start))).toBe(true);
  });
});
