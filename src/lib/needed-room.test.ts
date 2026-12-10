/**
 * The needed figure counts the walk's room (lib/plan NEEDED_ROOM, E42a; owner, 2026-12-09: "Correct the figure only"),
 * beside the same figures without it (`withoutNeededRoom`): where older review may have the whole day, the figure is the
 * fewest minutes at which no cycle leaves the room unpaid with review within the minutes, never below the plain one;
 * beside new work it is the plain one; and the day is never changed for it. The cases are the figure's from the review
 * of the room's first candidate (2026-12-09, its findings 3 and 5) and of the advice-only figure (finding 4).
 */
import { juzRange, surahRange } from '@/data/quran';
import { allocationOf, buildPlan, DEFAULT_SETTINGS, keepingShort, type PlanSettings, planStatus, summarizePlan, withoutNeededRoom } from '@/lib/plan';
import { type Snapshot, withRows } from '@/lib/snapshot';
import { DAY_MS } from '@/lib/strength';
import { NOW, snapshotOf } from '@/lib/testing';
import { spread } from '@/lib/testing-sim';

/** A fresh copy: the memoised readers (`planStatus`, `summarizePlan`) answer by the snapshot's identity. */
const fresh = (snapshot: Snapshot) => withRows(snapshot, []);

/** Today's weekday and the ones `others` days on: set days of one to three a week. */
const setDays = (...others: number[]) => {
  const today = new Date(NOW).getDay();
  return Array.from({ length: 7 }, (_, d) => d === today || others.some((o) => d === (today + o) % 7));
};

describe('the needed figure and the day agree (finding 3)', () => {
  // Juz 2 to 30, alternately needing repair (0.5) and firm (0.95), reviewed 1 to 3 days ago, learning Juz 1, "New first",
  // three set days a week. The figure was the least review over every cycle, room included, and a cycle the day never
  // chooses (its rounding of active days) needed less than the longest: 157 minutes, at which the day ran overloaded.
  const start = () => {
    const parts = [];
    for (let j = 2; j <= 30; j++) parts.push({ ranges: [juzRange(j)], strength: j % 2 ? 0.5 : 0.95, reviewedDaysAgo: 1 + ((j * 7 + 1) % 3) });
    return snapshotOf(parts);
  };
  const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 10, goal: 'all', focus: 'new', days: setDays(2, 4) };

  test('at the needed figure the day is not overloaded and its review fits the minutes; never below the figure without the room', () => {
    const base = start();
    const needed = planStatus(fresh(base), settings, NOW).neededMinutes;
    const at: PlanSettings = { ...settings, minutes: needed };
    const status = planStatus(fresh(base), at, NOW);
    expect(status.overloaded).toBe(status.behind > 0);
    const day = allocationOf(fresh(base), at, NOW);
    expect(day.overloaded).toBe(false);
    expect(day.reviewMinutes).toBeLessThanOrEqual(needed + 0.5);
    expect(needed).toBeGreaterThanOrEqual(withoutNeededRoom(() => planStatus(fresh(base), settings, NOW).neededMinutes));
  });

  // The figure is the fewest minutes at which no cycle leaves the room unpaid, worked out from `allocate`, so at the
  // figure none of it is, and a minute less some is unless the figure is the plain one. Tolerance: 1e-9 minutes for
  // "none unpaid" (allocate's own EPS).
  test('at the needed figure no cycle leaves the room unpaid and review fits the minutes, a minute less does not, and the plain figure is never above it', () => {
    const base = start();
    const needed = planStatus(fresh(base), settings, NOW).neededMinutes;
    const plain = withoutNeededRoom(() => planStatus(fresh(base), settings, NOW).neededMinutes);
    expect(needed).toBeGreaterThanOrEqual(plain);
    const at: PlanSettings = { ...settings, minutes: needed };
    const status = planStatus(fresh(base), at, NOW);
    expect([status.overloaded, status.neededMinutes]).toEqual([status.behind > 0, needed]);
    const day = allocationOf(fresh(base), at, NOW);
    expect([day.overloaded, day.unpaid <= 1e-9, day.reviewMinutes <= needed]).toEqual([false, true, true]);
    if (needed > plain) {
      expect(allocationOf(fresh(base), { ...settings, minutes: needed - 1 }, NOW).unpaid).toBeGreaterThan(1e-9);
      expect(planStatus(fresh(base), { ...settings, minutes: needed - 1 }, NOW).overloaded).toBe(true);
    }
  });
});

describe('the needed figure counts the room, and only what is said moves (NEEDED_ROOM)', () => {
  // Switched off, the figures are the engine's without the room: the day reckons none (`unpaid` 0), and a reciter keeping
  // only is asked for the plain figure, the fewest whole minutes that the review at the longest cycle does not overload
  // (`keepFigure`, OVERLOAD_SLACK 0.5), here read from the day's split at 0 minutes, where every cycle is over and the
  // longest is taken; keeping falls short (`slipping`, `keepingShort`) only by that review or late material.
  // Tolerance: none.
  test('without it, the day reckons no room and a reciter keeping only is told the plain figures: one to seven set days', () => {
    for (const [name, start] of [
      ['Juz 1 to 30 at 0.95', spread(1, 30, 0.95, 20)],
      ['Juz 6 to 30 at 1', spread(6, 30, 1, 20)],
      ['Juz 11 to 30 at 1', spread(11, 30, 1, 5)],
      ['Juz 21 to 30 at 0.9', spread(21, 30, 0.9, 40)],
    ] as [string, Snapshot][])
      for (const days of [setDays(), setDays(2, 4), DEFAULT_SETTINGS.days])
        for (const minutes of [10, 30, 60]) {
          const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes, goal: 'keep', days };
          const where = `${name}, ${days.filter(Boolean).length} days, ${minutes} min`;
          withoutNeededRoom(() => {
            const longest = allocationOf(fresh(start), { ...settings, minutes: 0 }, NOW).reviewMinutes;
            const plain = Math.max(0, Math.ceil(longest - 0.5 - 1e-9));
            const status = planStatus(fresh(start), settings, NOW);
            const short = longest > minutes + 0.5 || status.behind > 0;
            expect([where, allocationOf(fresh(start), settings, NOW).unpaid, status.neededMinutes, status.overloaded]).toEqual([where, 0, plain, short || minutes < plain]);
            expect([where, summarizePlan(fresh(start), settings, NOW).slipping, keepingShort(fresh(start), settings, NOW)]).toEqual([where, short, short]);
          });
        }
  });

  // Keeping only, the figure is where no cycle leaves the room unpaid, and every minute above it too, so adopting it or
  // more never leaves the walk's room unpaid and "overloaded" is never said at or above it. Tolerance: allocate's own 1e-9.
  test('keeping only, held strongly to weakly, every focus, one to seven set days: none of the room unpaid at the figure and at every minute up to 40 above it', () => {
    let rose = 0;
    for (const start of [spread(1, 30, 0.9, 20), spread(11, 30, 1, 5), spread(21, 30, 0.95, 40)])
      for (const days of [setDays(), setDays(3), setDays(2, 4), DEFAULT_SETTINGS.days])
        for (const focus of ['balanced', 'new', 'keep'] as const) {
          const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 10, goal: 'keep', focus, days };
          const needed = planStatus(fresh(start), settings, NOW).neededMinutes;
          const plain = withoutNeededRoom(() => planStatus(fresh(start), settings, NOW).neededMinutes);
          if (needed > plain) rose++;
          const label = `${focus}, ${days.filter(Boolean).length} days`;
          for (let minutes = needed; minutes <= needed + 40; minutes++) {
            const day = allocationOf(fresh(start), { ...settings, minutes }, NOW);
            expect([label, minutes, day.overloaded, day.unpaid <= 1e-9]).toEqual([label, minutes, false, true]);
          }
          if (needed > plain) {
            // A minute less, some of the room is unpaid at every cycle, or review is over the minutes.
            const below = allocationOf(fresh(start), { ...settings, minutes: needed - 1 }, NOW);
            expect([label, below.overloaded || below.unpaid > 1e-9]).toEqual([label, true]);
          }
        }
    expect(rose).toBeGreaterThan(10);
  });

  // The day is never changed for the figure: the same plan with it or without it, beside new work and keeping only alike.
  // Finding 2's reciter of the room's first review (Juz 5 to 30 held strongly, learning the rest, Balanced, every day):
  // older review is 13.07 minutes at the longest cycle, its room about 4.6 more; beside new work the figure is the plain
  // one (only the projection can ask more), and the day reckons no room. Thirty juz kept at 0.95: the figure counts the
  // room, the plan does not. Tolerance: none.
  test('the day at every minutes is the same plan with the figure or without it; beside new work the figure is never below the plain one and no room is reckoned', () => {
    const learner = spread(5, 30, 1, 10);
    for (let minutes = 12; minutes <= 40; minutes++) {
      const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes, goal: 'all' };
      expect([minutes, buildPlan(fresh(learner), settings, NOW)]).toEqual([minutes, withoutNeededRoom(() => buildPlan(fresh(learner), settings, NOW))]);
      const status = planStatus(fresh(learner), settings, NOW);
      const plain = withoutNeededRoom(() => planStatus(fresh(learner), settings, NOW));
      expect([minutes, status.neededMinutes >= plain.neededMinutes]).toEqual([minutes, true]);
      // Overloaded exactly where the minutes are below the figure (nothing is late here).
      expect([minutes, status.behind, status.overloaded]).toEqual([minutes, 0, minutes < status.neededMinutes]);
      expect([minutes, allocationOf(fresh(learner), settings, NOW).unpaid]).toEqual([minutes, 0]);
    }
    const keeper = spread(1, 30, 0.95, 20);
    for (let minutes = 20; minutes <= 60; minutes += 5) {
      const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes, goal: 'keep' };
      expect([minutes, buildPlan(fresh(keeper), settings, NOW)]).toEqual([minutes, withoutNeededRoom(() => buildPlan(fresh(keeper), settings, NOW))]);
    }
  });

  test('a reciter keeping only: the figure is the minutes at which review and its room fit the day, and the summary says so', () => {
    const base = spread(1, 30, 0.95, 20);
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 10, goal: 'keep' };
    const needed = planStatus(fresh(base), settings, NOW).neededMinutes;
    const plain = withoutNeededRoom(() => planStatus(fresh(base), settings, NOW).neededMinutes);
    expect(needed).toBeGreaterThan(plain);
    for (const minutes of [plain, needed - 1]) {
      const between = { ...settings, minutes };
      expect([minutes, planStatus(fresh(base), between, NOW).overloaded, summarizePlan(fresh(base), between, NOW).slipping, keepingShort(fresh(base), between, NOW)]).toEqual([minutes, true, true, true]);
      expect([minutes, withoutNeededRoom(() => [planStatus(fresh(base), between, NOW).overloaded, summarizePlan(fresh(base), between, NOW).slipping, keepingShort(fresh(base), between, NOW)])]).toEqual([minutes, [false, false, false]]);
    }
    const at = { ...settings, minutes: needed };
    expect([planStatus(fresh(base), at, NOW).overloaded, summarizePlan(fresh(base), at, NOW).slipping, keepingShort(fresh(base), at, NOW)]).toEqual([false, false, false]);
  });
});

describe('a reciter keeping only, as the minutes rise (finding 5)', () => {
  // Thirty juz kept (firm, reviewed over 20 days), 18 to 40 minutes, on two days: "overloaded" exactly where the figures
  // without the room say it or the minutes are below the figure, which is never below the plain one. Tolerance: none.
  test.each([10, 25])('day %i, 18 to 40 minutes: overloaded only where it is without the room or below the figure', (offset) => {
    const base = spread(1, 30, 0.95, 20);
    const now = NOW + offset * DAY_MS;
    for (let minutes = 18; minutes <= 40; minutes++) {
      const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes, goal: 'keep' };
      const plain = withoutNeededRoom(() => planStatus(fresh(base), settings, now));
      const status = planStatus(fresh(base), settings, now);
      expect([minutes, status.overloaded, status.neededMinutes >= plain.neededMinutes]).toEqual([minutes, plain.overloaded || minutes < status.neededMinutes, true]);
    }
  });
});

describe('beside new work no room is reckoned, at any minutes (finding 4)', () => {
  // Al-Ikhlas held firmly, learning the rest: its review is a fraction of a minute, so the plain figure is 0. The room was
  // reckoned wherever older review's cap was the budget, and at 0 minutes it is for every reciter: `roomFigure` asks 0
  // minutes first, so the figure was 1 (at 60 minutes, where the plan reaches the end), and at 0 minutes keeping was said
  // to be what the minutes fall short of. Asked of the load instead (keeping only, or new work paused). Tolerance: none.
  test('Al-Ikhlas held firmly, learning the rest: the plain figure at 60 minutes, keeping not short at 0, no room reckoned at 0', () => {
    const base = snapshotOf([{ ranges: [surahRange(112)], strength: 0.95, reviewedDaysAgo: 5 }]);
    const at = (minutes: number): PlanSettings => ({ ...DEFAULT_SETTINGS, minutes, goal: 'all' });
    expect([planStatus(fresh(base), at(60), NOW).neededMinutes, withoutNeededRoom(() => planStatus(fresh(base), at(60), NOW).neededMinutes)]).toEqual([0, 0]);
    expect([keepingShort(fresh(base), at(0), NOW), withoutNeededRoom(() => keepingShort(fresh(base), at(0), NOW))]).toEqual([false, false]);
    expect(allocationOf(fresh(base), at(0), NOW).unpaid).toBe(0);
  });
});
