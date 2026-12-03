/**
 * Settling (E21, PLAN §7.9, owner-approved 2026-12-03): a Solid review settles a firm ayah when it comes at
 * least its passage's settling gap (lib/plan `settleGapDays`: the shortest firm interval the plan gives the
 * passage, never above SETTLED_GAP_DAYS) after the last review. The gap is the one that stood before the review,
 * from the ayah's own row and passage, so a replay after a deletion (lib/rewind) gives what reciting gave.
 */
import { juzRange, passageRange, TOTAL_PASSAGES } from '@/data/quran';
import { DEFAULT_SETTINGS, passageOutlook, type PlanSettings, SHORTEST_SETTLE_GAP, settleGapDays } from '@/lib/plan';
import { ayahAfter, type Prior } from '@/lib/recitation';
import { AyahState, calendarDaysBetween, DAY_MS, FIRM_STRENGTH, SETTLED_GAP_DAYS, SOFTENED_STRENGTH, strengthAfter } from '@/lib/strength';
import { juz, NOW, snapshotOf } from '@/lib/testing';
import { describeLong, type SimDay, simulate } from '@/lib/testing-sim';

const FIRM = Math.fround(FIRM_STRENGTH);
const firmRow = (at: number): Prior => ({ state: AyahState.Memorized, strength: FIRM, reviewedAt: at, memorizedAt: at - 200 * DAY_MS });
/** The first ayah of a passage whose settling gap is `gap`. */
const ayahWithGap = (gap: number) => {
  for (let p = 1; p <= TOTAL_PASSAGES; p++) if (settleGapDays(p) === gap) return passageRange(p).start;
  throw new Error(`no passage with gap ${gap}`);
};
/** Solid on `id`, `days` calendar days after its firm row's review. */
const solidAfter = (id: number, days: number, row = firmRow(NOW)) => ayahAfter(row, false, 'solid', row.reviewedAt + days * DAY_MS, id)!;

describe('the settling gap', () => {
  test('is the shortest firm interval, 12 to 14 days, never above SETTLED_GAP_DAYS', () => {
    const gaps = new Set<number>();
    for (let p = 1; p <= TOTAL_PASSAGES; p++) {
      const g = settleGapDays(p);
      expect(g).toBeGreaterThanOrEqual(SHORTEST_SETTLE_GAP);
      expect(g).toBeLessThanOrEqual(SETTLED_GAP_DAYS);
      gaps.add(g);
    }
    expect([...gaps].sort()).toEqual([12, 13, 14]);
    expect(SHORTEST_SETTLE_GAP).toBe(12);
  });

  test.each([12, 13, 14])('gap %i: a Solid exactly at the gap settles, one day short does not', (gap) => {
    const id = ayahWithGap(gap);
    expect(solidAfter(id, gap).strength).toBe(1);
    expect(solidAfter(id, gap + 20).strength).toBe(1);
    expect(solidAfter(id, gap - 1).strength).toBeCloseTo(FIRM_STRENGTH, 6);
  });

  test('strengthAfter: the gap given is a ceiling of SETTLED_GAP_DAYS, and the default is SETTLED_GAP_DAYS as before', () => {
    expect(strengthAfter(FIRM, 'solid', 13)).toBeCloseTo(FIRM_STRENGTH, 6);
    expect(strengthAfter(FIRM, 'solid', 14)).toBe(1);
    expect(strengthAfter(FIRM, 'solid', 14, 40)).toBe(1);
    expect(strengthAfter(FIRM, 'solid', 12, 12)).toBe(1);
    expect(strengthAfter(FIRM, 'solid', 11, 12)).toBeCloseTo(FIRM_STRENGTH, 6);
    // Standard material is never lifted past firm by the settling gap, however long.
    expect(strengthAfter(0.9, 'solid', 30, 12)).toBe(FIRM_STRENGTH);
  });

  test('a review sooner than the gap does not count, and restarts the gap: premature reviews never accelerate', () => {
    const id = ayahWithGap(12);
    const early = solidAfter(id, 6);
    expect(early.strength).toBeCloseTo(FIRM_STRENGTH, 6);
    // Twelve days from the first review, six from the last: not yet.
    const again = ayahAfter({ ...early, strength: Math.fround(early.strength) }, false, 'solid', NOW + 12 * DAY_MS, id)!;
    expect(again.strength).toBeCloseTo(FIRM_STRENGTH, 6);
    // Twelve from the last: settles.
    expect(ayahAfter({ ...again, strength: Math.fround(again.strength) }, false, 'solid', NOW + 24 * DAY_MS, id)!.strength).toBe(1);
  });

  test('the same day twice: the second review is 0 days after the first and does not count', () => {
    const id = ayahWithGap(12);
    const morning = ayahAfter(firmRow(NOW), false, 'solid', NOW, id)!;
    expect(morning.strength).toBeCloseTo(FIRM_STRENGTH, 6);
    const evening = ayahAfter({ ...morning, strength: Math.fround(morning.strength) }, false, 'solid', NOW + 6 * 3600_000, id)!;
    expect(evening.strength).toBeCloseTo(FIRM_STRENGTH, 6);
  });

  test('after a Shaky: firm softens to 0.89, a spaced Solid makes it firm again, and only the next spaced Solid settles', () => {
    const id = ayahWithGap(12);
    const shaky = ayahAfter(firmRow(NOW), false, 'shaky', NOW + 20 * DAY_MS, id)!;
    expect(shaky.strength).toBe(SOFTENED_STRENGTH);
    const back = ayahAfter({ ...shaky, strength: Math.fround(shaky.strength) }, false, 'solid', NOW + 50 * DAY_MS, id)!;
    expect(back.strength).toBe(FIRM_STRENGTH);
    const settled = ayahAfter({ ...back, strength: Math.fround(back.strength) }, false, 'solid', NOW + 62 * DAY_MS, id)!;
    expect(settled.strength).toBe(1);
    // Forgot as before.
    expect(ayahAfter(firmRow(NOW), false, 'weak', NOW + 20 * DAY_MS, id)!.strength).toBe(0.3);
  });

  test('a long irregular history: each step is the rule applied to the row before it, whatever came earlier', () => {
    const id = ayahWithGap(13);
    // [days after the previous review, rating, strength expected after]
    const steps: [number, 'solid' | 'shaky' | 'weak', number][] = [
      [3, 'solid', FIRM_STRENGTH], // too soon
      [12, 'solid', FIRM_STRENGTH], // one short of 13
      [13, 'solid', 1], // settles
      [1, 'solid', 1], // never lowered
      [40, 'shaky', SOFTENED_STRENGTH],
      [2, 'solid', 0.9], // too soon for firm (FIRM_GAP_DAYS)
      [5, 'solid', FIRM_STRENGTH],
      [13, 'weak', 0.3],
      [20, 'solid', 0.87],
      [20, 'solid', 0.9],
      [20, 'solid', FIRM_STRENGTH],
      [0, 'solid', FIRM_STRENGTH],
      [13, 'solid', 1],
    ];
    let row: Prior = { state: AyahState.Memorized, strength: Math.fround(FIRM_STRENGTH), reviewedAt: NOW, memorizedAt: NOW - 400 * DAY_MS };
    for (const [days, rating, expected] of steps) {
      const next = ayahAfter(row, false, rating, row.reviewedAt + days * DAY_MS, id)!;
      expect([days, rating, next.strength]).toEqual([days, rating, expect.closeTo(expected, 6)]);
      row = { ...next, strength: Math.fround(next.strength) };
    }
  });

  test('on schedule settles: at the 7-day cycle every firm passage due on its interval settles, and none a day before its gap', () => {
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, goal: 'keep', minutes: 30 };
    const snap = snapshotOf([{ ranges: [juz(28), juz(29), juz(30)], strength: FIRM_STRENGTH, reviewedDaysAgo: 1 }]);
    const firm = passageOutlook(snap, settings, NOW).filter((o) => o.tier === 'firm');
    expect(firm.length).toBeGreaterThan(50);
    let shortest = Infinity;
    for (const o of firm) {
      const id = o.range.start;
      const row: Prior = { state: AyahState.Memorized, strength: snap.strength[id], reviewedAt: snap.reviewedAt[id], memorizedAt: snap.memorizedAt[id] };
      shortest = Math.min(shortest, o.intervalDays);
      // The interval established before the review is never under the gap: a review on schedule qualifies.
      expect(o.intervalDays).toBeGreaterThanOrEqual(settleGapDays(o.passage));
      expect(ayahAfter(row, false, 'solid', row.reviewedAt + o.intervalDays * DAY_MS, id)!.strength).toBe(1);
      expect(ayahAfter(row, false, 'solid', row.reviewedAt + (settleGapDays(o.passage) - 1) * DAY_MS, id)!.strength).toBeCloseTo(FIRM_STRENGTH, 6);
    }
    // The case E21 was about: firm intervals under 14 days at this cycle.
    expect(shortest).toBeLessThan(SETTLED_GAP_DAYS);
  });
});

describeLong('settling over a year (E21)', () => {
  // Measured 2026-12-03 (all Solid, 365 days): firm to settled p90 38 and 27 days (96 and 50 with the fixed 14 days).
  // Not every review of a firm passage is on schedule: the walk's lap takes resting firm passages before they are
  // due (D-A, a later phase), and such a review rightly does not settle, so one passage at 3 juz can stay firm for
  // months; the bound is on the p90, and on every on-schedule Solid.
  test.each([
    ['3 juz at 30 min', [28, 29, 30], 30],
    ['10 juz at 30 min', [21, 22, 23, 24, 25, 26, 27, 28, 29, 30], 30],
  ] as const)('%s, all Solid: every firm passage settles, every Solid on schedule settles, the max gap holds', (_, juzs, minutes) => {
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, goal: 'keep', minutes };
    const start = snapshotOf([{ ranges: juzs.map((j) => juzRange(j)), strength: 0.9, reviewedDaysAgo: 3 }]);
    const firmFrom = new Map<number, number>();
    const settledAt = new Map<number, number>();
    const wasted: string[] = [];
    let maxGap = 0;
    let yesterday: SimDay | null = null;
    simulate({
      start,
      settings,
      days: 365,
      pattern: 'solid',
      onDay: (d) => {
        const y = yesterday;
        yesterday = d;
        for (const [p, o] of d.outlook) {
          if (o.tier === 'firm' && !firmFrom.has(p)) firmFrom.set(p, d.day);
          if (o.tier === 'settled' && !settledAt.has(p)) settledAt.set(p, d.day);
          const s = passageRange(p).start;
          const at = d.before.reviewedAt[s];
          if (at && d.day > 60) maxGap = Math.max(maxGap, calendarDaysBetween(at, d.time));
          // Ayah by ayah: each firm ayah of a firm passage recited at least the passage's interval after its own last review settles.
          // (A passage recited across two days settles ayah by ayah; its tier reads them together.)
          const was = y?.outlook.get(p);
          if (!y || !was || was.tier !== 'firm') continue;
          const r = passageRange(p);
          for (let id = r.start; id <= r.end; id++) {
            const before = y.before.reviewedAt[id];
            if (d.before.reviewedAt[id] === before || y.before.strength[id] < FIRM - 1e-4) continue;
            if (calendarDaysBetween(before, d.before.reviewedAt[id]) >= was.intervalDays && d.before.strength[id] !== 1) wasted.push(`day ${y.day} ayah ${id}`);
          }
        }
      },
    });
    const firmed = [...firmFrom.keys()];
    expect(firmed.length).toBeGreaterThan(50);
    expect(firmed.filter((p) => !settledAt.has(p) && firmFrom.get(p)! < 300)).toEqual([]);
    expect(wasted).toEqual([]);
    expect(maxGap).toBeLessThanOrEqual(60 + 7);
    const days = firmed.map((p) => settledAt.get(p)! - firmFrom.get(p)!).sort((a, b) => a - b);
    expect(days[Math.floor(0.9 * days.length)]).toBeLessThanOrEqual(45);
  });
});
