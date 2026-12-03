/**
 * Settling (E21, PLAN §7.9, owner-approved 2026-12-03): a Solid review settles a firm ayah when it comes at least the
 * settling gap in force before it after the last review: the firm interval the plan gave the passage then (lib/plan
 * `settleGapsFor`), never above SETTLED_GAP_DAYS, kept in the entry's undo so a replay (lib/rewind) reads the same
 * gap. No gap kept (older entries, checks, the forecast) is SETTLED_GAP_DAYS, as before.
 */
import { juzRange, passageOfAyah, passageRange } from '@/data/quran';
import { DEFAULT_SETTINGS, NO_AGENDA, passageOutlook, type PlanSettings, settleGapsFor, SHORTEST_SETTLE_GAP, type Task } from '@/lib/plan';
import { applyRecitation, ayahAfter, type Prior } from '@/lib/recitation';
import { AyahState, calendarDaysBetween, type Confidence, DAY_MS, dayKey, FIRM_STRENGTH, SETTLED_GAP_DAYS, settleGapIn, SOFTENED_STRENGTH, strengthAfter } from '@/lib/strength';
import { juz, NOW, snapshotOf } from '@/lib/testing';
import { describeLong, type SimDay, simulate } from '@/lib/testing-sim';

const FIRM = Math.fround(FIRM_STRENGTH);
const ID = 100;
const firmRow = (at: number): Prior => ({ state: AyahState.Memorized, strength: FIRM, reviewedAt: at, memorizedAt: at - 200 * DAY_MS });
/** The row after a review `days` calendar days after `row`'s, with the gap kept (none: SETTLED_GAP_DAYS). */
const next = (row: Prior, days: number, rating: Confidence = 'solid', gap?: number): Prior => {
  const after = ayahAfter(row, false, rating, row.reviewedAt + days * DAY_MS, gap)!;
  return { ...after, strength: Math.fround(after.strength) };
};

describe('the settling gap', () => {
  test.each([12, 13, 14, 16, 30])('kept as %i: a Solid at the gap (14 at most) settles, one day short does not', (gap) => {
    const at = Math.min(SETTLED_GAP_DAYS, gap);
    expect(next(firmRow(NOW), at, 'solid', gap).strength).toBe(1);
    expect(next(firmRow(NOW), at + 20, 'solid', gap).strength).toBe(1);
    expect(next(firmRow(NOW), at - 1, 'solid', gap).strength).toBeCloseTo(FIRM_STRENGTH, 6);
  });

  test('a gap shorter than the interval in force never settles: 12 days against 13, 16 or none kept', () => {
    for (const gap of [13, 16, undefined]) expect(next(firmRow(NOW), 12, 'solid', gap).strength).toBeCloseTo(FIRM_STRENGTH, 6);
    expect(next(firmRow(NOW), 12, 'solid', 12).strength).toBe(1);
  });

  test('strengthAfter: the default is SETTLED_GAP_DAYS as before; standard material never passes firm', () => {
    expect(strengthAfter(FIRM, 'solid', 13)).toBeCloseTo(FIRM_STRENGTH, 6);
    expect(strengthAfter(FIRM, 'solid', 14)).toBe(1);
    expect(strengthAfter(FIRM, 'solid', 14, 40)).toBe(1);
    expect(strengthAfter(0.9, 'solid', 30, 12)).toBe(FIRM_STRENGTH);
    expect(settleGapIn(null, ID)).toBe(SETTLED_GAP_DAYS);
    expect(settleGapIn([[90, 110, 12]], ID)).toBe(12);
    expect(settleGapIn([[90, 110, 30]], ID)).toBe(SETTLED_GAP_DAYS);
    expect(settleGapIn([[101, 110, 12]], ID)).toBe(SETTLED_GAP_DAYS);
  });

  test('a review sooner than the gap does not count and restarts it: premature reviews never accelerate', () => {
    const early = next(firmRow(NOW), 6, 'solid', 12);
    expect(early.strength).toBeCloseTo(FIRM_STRENGTH, 6);
    const again = next(early, 6, 'solid', 12); // 12 days from the first, 6 from the last
    expect(again.strength).toBeCloseTo(FIRM_STRENGTH, 6);
    expect(next(again, 12, 'solid', 12).strength).toBe(1);
  });

  test('the same day twice: the second review is 0 days after the first and does not count', () => {
    const morning = next(firmRow(NOW), 0, 'solid', 12);
    expect(morning.strength).toBeCloseTo(FIRM_STRENGTH, 6);
    const evening = ayahAfter(morning, false, 'solid', morning.reviewedAt + 6 * 3600_000, 12)!;
    expect(evening.strength).toBeCloseTo(FIRM_STRENGTH, 6);
  });

  test('after a Shaky: firm softens to 0.89, a spaced Solid makes it firm again, only the next spaced Solid settles', () => {
    const shaky = next(firmRow(NOW), 20, 'shaky', 12);
    expect(shaky.strength).toBeCloseTo(SOFTENED_STRENGTH, 6);
    const back = next(shaky, 30, 'solid', 12);
    expect(back.strength).toBeCloseTo(FIRM_STRENGTH, 6);
    expect(next(back, 12, 'solid', 12).strength).toBe(1);
    expect(next(firmRow(NOW), 20, 'weak', 12).strength).toBeCloseTo(0.3, 6);
  });

  test('a long irregular history: each step is the rule on the row before it and the gap kept with it', () => {
    // [days after the previous review, rating, gap kept (none: 14), strength expected after]
    const steps: [number, Confidence, number | undefined, number][] = [
      [3, 'solid', 13, FIRM_STRENGTH], // too soon
      [12, 'solid', 13, FIRM_STRENGTH], // one short of 13
      [12, 'solid', undefined, FIRM_STRENGTH], // none kept: 14
      [13, 'solid', 13, 1], // settles
      [1, 'solid', 13, 1], // never lowered
      [40, 'shaky', undefined, SOFTENED_STRENGTH],
      [2, 'solid', 12, 0.9], // too soon for firm (FIRM_GAP_DAYS)
      [5, 'solid', 12, FIRM_STRENGTH],
      [13, 'weak', 12, 0.3],
      [20, 'solid', 12, 0.87],
      [20, 'solid', 12, 0.9],
      [20, 'solid', 12, FIRM_STRENGTH],
      [0, 'solid', 12, FIRM_STRENGTH],
      [16, 'solid', 20, 1], // kept 20: 14 at most
    ];
    let row: Prior = firmRow(NOW);
    for (const [days, rating, gap, expected] of steps) {
      row = next(row, days, rating, gap);
      expect([days, rating, row.strength]).toEqual([days, rating, expect.closeTo(expected, 6)]);
    }
  });

  test('settleGapsFor: the firm interval in force for firm passages under 14 days, nothing for the rest', () => {
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, goal: 'keep', minutes: 30 };
    const snap = snapshotOf([
      { ranges: [juz(29), juz(30)], strength: FIRM_STRENGTH, reviewedDaysAgo: 1 },
      { ranges: [juz(28)], strength: 0.9, reviewedDaysAgo: 1 },
    ]);
    const outlook = passageOutlook(snap, settings, NOW);
    const runs = settleGapsFor(snap, settings, NOW, NO_AGENDA, [juzRange(28), juzRange(29), juzRange(30)]);
    expect(runs.length).toBeGreaterThan(20);
    for (const o of outlook) {
      const expected = o.tier === 'firm' && !o.young && o.intervalDays < SETTLED_GAP_DAYS ? o.intervalDays : SETTLED_GAP_DAYS;
      for (let id = o.range.start; id <= o.range.end; id++) expect([o.passage, settleGapIn(runs, id)]).toEqual([o.passage, expected]);
    }
    // Every gap kept is at least the shortest firm interval (the Why sheet's "12+").
    for (const [, , days] of runs) expect(days).toBeGreaterThanOrEqual(SHORTEST_SETTLE_GAP);
    // Only the stretch asked for.
    const from = juzRange(30).start;
    const part = settleGapsFor(snap, settings, NOW, NO_AGENDA, [{ start: from, end: from + 3 }]);
    expect(part.length).toBeGreaterThan(0);
    expect(part.every(([a, b]) => a >= from && b <= from + 3)).toBe(true);
  });

  test('young material keeps the 14 days: its young cadence is not a firm-stage interval (E21 review P1)', () => {
    // Passage at the start of Juz 30 memorized 15–29 days ago, already at firm strength, reviewed 3 days ago: young,
    // so its interval is `youngEvery` (3; New first 6). A Solid on that cadence must not settle it.
    const young = passageRange(passageOfAyah(juzRange(30).start));
    for (const learned of [15, 20, 29])
      for (const focus of ['balanced', 'new'] as const)
        for (const minutes of [15, 30, 60]) {
          const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes, focus };
          const snap = snapshotOf([
            { ranges: [juz(28), juz(29)], strength: 0.95, reviewedDaysAgo: 4 },
            { ranges: [young], strength: 0.95, reviewedDaysAgo: 3, learnedDaysAgo: learned },
          ]);
          const o = passageOutlook(snap, settings, NOW).find((x) => x.passage === passageOfAyah(young.start))!;
          expect(o.young).toBe(true);
          const runs = settleGapsFor(snap, settings, NOW, NO_AGENDA, [young]);
          expect([learned, focus, minutes, runs]).toEqual([learned, focus, minutes, []]);
          const task: Task = { id: 'recent', kind: 'recent', title: 'x', subtitle: '', ranges: [young], noor: 80, done: false, unit: 'passage' };
          const after = applyRecitation({ snapshot: snap, task, rating: 'solid', time: NOW, startedAt: 0, day: dayKey(NOW), settings, log: [], settle: runs }).after;
          expect(after.strength[young.start]).toBeLessThan(1);
        }
  });

  test('applyRecitation applies the gaps given and returns those for what it wrote; none given is 14 days', () => {
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, goal: 'keep', minutes: 30 };
    const snap = snapshotOf([{ ranges: [{ start: 100, end: 110 }], strength: FIRM_STRENGTH, reviewedDaysAgo: 12 }]);
    const task: Task = { id: 'old', kind: 'old', title: 'x', subtitle: '', ranges: [{ start: 100, end: 110 }], noor: 80, done: false, unit: 'passage' };
    const input = { snapshot: snap, task, rating: 'solid' as const, time: NOW, startedAt: 0, day: dayKey(NOW), settings, log: [] };
    const given = applyRecitation({ ...input, settle: [[100, 104, 12], [200, 210, 12]] });
    expect(given.settle).toEqual([[100, 104, 12]]);
    expect(Array.from(given.after.strength.slice(100, 111)).map((x) => +x.toFixed(2))).toEqual([1, 1, 1, 1, 1, 0.95, 0.95, 0.95, 0.95, 0.95, 0.95]);
    const none = applyRecitation(input);
    expect(none.settle).toEqual([]);
    expect(none.after.strength[100]).toBeCloseTo(FIRM_STRENGTH, 6);
  });
});

describeLong('settling over a year (E21)', () => {
  // Not every review of a firm passage is on schedule: the walk's lap takes resting firm passages before they are
  // due (D-A, a later phase), and such a review rightly does not settle, so a passage can stay firm for months; the
  // bound is on the p90, on every on-schedule Solid, and on no premature one settling.
  test.each([
    ['3 juz at 30 min', [28, 29, 30], 30],
    ['10 juz at 30 min', [21, 22, 23, 24, 25, 26, 27, 28, 29, 30], 30],
  ] as const)('%s, all Solid: every Solid on schedule settles, none sooner, every firm passage settles, the max gap holds', (_, juzs, minutes) => {
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, goal: 'keep', minutes };
    const start = snapshotOf([{ ranges: juzs.map((j) => juzRange(j)), strength: 0.9, reviewedDaysAgo: 3 }]);
    const firmFrom = new Map<number, number>();
    const settledAt = new Map<number, number>();
    const wasted: string[] = [];
    const premature: string[] = [];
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
          const at = d.before.reviewedAt[passageRange(p).start];
          if (at && d.day > 60) maxGap = Math.max(maxGap, calendarDaysBetween(at, d.time));
          // Ayah by ayah (a passage recited across two days settles ayah by ayah; its tier reads them together): a firm
          // ayah of a firm passage settles when recited at least the passage's interval after its own last review
          // (14 days at most), and never sooner.
          const was = y?.outlook.get(p);
          if (!y || !was || was.tier !== 'firm') continue;
          const r = passageRange(p);
          for (let id = r.start; id <= r.end; id++) {
            const before = y.before.reviewedAt[id];
            if (d.before.reviewedAt[id] === before || y.before.strength[id] < FIRM - 1e-4 || y.before.strength[id] === 1) continue;
            const gap = calendarDaysBetween(before, d.before.reviewedAt[id]);
            const settled = d.before.strength[id] === 1;
            if (gap >= was.intervalDays && !settled) wasted.push(`day ${y.day} ayah ${id}`);
            if (gap < Math.min(SETTLED_GAP_DAYS, was.intervalDays) && settled) premature.push(`day ${y.day} ayah ${id}: ${gap} < ${was.intervalDays}`);
          }
        }
      },
    });
    const firmed = [...firmFrom.keys()];
    expect(firmed.length).toBeGreaterThan(50);
    expect(firmed.filter((p) => !settledAt.has(p) && firmFrom.get(p)! < 300)).toEqual([]);
    expect(wasted).toEqual([]);
    expect(premature).toEqual([]);
    expect(maxGap).toBeLessThanOrEqual(60 + 7);
    const days = firmed.map((p) => settledAt.get(p)! - firmFrom.get(p)!).sort((a, b) => a - b);
    expect(days[Math.floor(0.9 * days.length)]).toBeLessThanOrEqual(45);
  });
});
