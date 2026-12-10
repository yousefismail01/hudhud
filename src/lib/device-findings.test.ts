/**
 * Findings of an agent that drove the app on a device, each reproduced here as
 * the device met it and kept as a test. (The relearning and away findings are
 * in ux-findings.test.ts, beside the tests they changed.)
 */
import { planRows } from '@/components/plan-summary';
import { juzRange } from '@/data/quran';
import { forecast } from '@/lib/forecast';
import {
  allocationOf,
  buildPlan,
  DAY_OVER_MINUTES,
  DEFAULT_SETTINGS,
  isDueOn,
  NEEDED_STEP,
  type PlanSettings,
  planStatus,
  projectCurve,
  RESCUE_BELOW,
  summarizePlan,
  type Task,
  withoutNeededRoom,
} from '@/lib/plan';
import { type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState } from '@/lib/strength';
import { NOW, rowsFor, snapshotOf } from '@/lib/testing';
import { describeLong, hash, simulate } from '@/lib/testing-sim';

const minutesOf = (tasks: Task[]) => tasks.reduce((sum, t) => sum + (t.minutes ?? 0), 0);
const STRENGTHS = [0.6, 0.7, 0.9, 0.95, 1];

/** Juz 30 back to 31 − `count`, each at a drawn strength, reviewed 0 to 89 days ago: much of it late. */
function lateBase(c: number, count: number) {
  const parts = [];
  for (let j = 30; j > 30 - count; j--) {
    parts.push({ ranges: [juzRange(j)], strength: STRENGTHS[Math.floor(hash(c * 101 + j) * 5)], reviewedDaysAgo: Math.floor(hash(c * 37 + j) * 90) });
  }
  return snapshotOf(parts);
}

describe('catch-up holds relearning only when late review takes the day', () => {
  // Seen on the device: `holdsNew` holding back a relearning at 15 minutes, worded "New waits".
  // Past-deadline review is paid first, up to the whole budget, and relearning is new work's
  // time, so holding it is consistent; the wording was not. The hold must also never leave
  // minutes a relearning could have used: it comes only when the day is full.
  test('held days are full, and say that what waits is relearning', () => {
    let held = 0;
    for (let c = 0; c < 80; c++) {
      const count = 1 + Math.floor(hash(c * 3 + 1) * 10);
      const forgot = juzRange(30 - count);
      const snapshot = withRows(
        lateBase(c, count),
        rowsFor([{ start: forgot.start, end: forgot.start + 20 }], { state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW }),
      );
      const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 5 + Math.floor(hash(c * 7 + 2) * 8) * 5 };
      const plan = buildPlan(snapshot, settings, NOW);
      const old = plan.find((t) => t.kind === 'old');
      if (!old?.holdsNew) {
        expect(old?.holdsRelearn).toBeUndefined();
        continue;
      }
      held++;
      expect(old.holdsRelearn).toBe(true);
      expect(plan.some((t) => t.kind === 'new')).toBe(false);
      expect(settings.minutes - minutesOf(plan)).toBeLessThan(DAY_OVER_MINUTES);
    }
    expect(held).toBeGreaterThan(40);
  });

  test('with nothing forgotten, held new lines are new lines', () => {
    const snapshot = lateBase(4, 6);
    const plan = buildPlan(snapshot, { ...DEFAULT_SETTINGS, minutes: 15 }, NOW);
    const old = plan.find((t) => t.kind === 'old')!;
    expect(old.holdsNew).toBe(true);
    expect(old.holdsRelearn).toBeUndefined();
  });
});

/**
 * A reciter drawn from `c`: Juz 1 to 1–20 memorized, each juz solid, firm, settled, shaky
 * (standard, costed at the shaky pace) or needing repair, last reviewed 0 to 39 days ago;
 * every day or weekdays only; a measured review pace from 0.8 to 1.5.
 */
function reciter(c: number): { snapshot: Snapshot; settings: PlanSettings } {
  const count = 1 + Math.floor(hash(c * 3 + 1) * 20);
  const parts = [];
  for (let j = 1; j <= count; j++) {
    parts.push({ ranges: [juzRange(j)], strength: STRENGTHS[Math.floor(hash(c * 101 + j) * 5)], reviewedDaysAgo: Math.floor(hash(c * 37 + j) * 40) });
  }
  const days = hash(c * 11) < 0.5 ? DEFAULT_SETTINGS.days : [false, true, true, true, true, true, false];
  return {
    snapshot: snapshotOf(parts),
    settings: { ...DEFAULT_SETTINGS, days, direction: hash(c * 13) < 0.5 ? 'end' : 'start', speed: { review: 0.8 + hash(c * 17) * 0.7, fresh: 1 } },
  };
}

/**
 * `reciter(c)` under "New first" with one to three set days a week (today among them), drawn from `c`: where few active
 * days round each cycle's days unevenly, so a cycle the day never chooses can cost less than the longest (the walk's
 * room review, 2026-12-09: the needed figure fell below what the day plans, and the day ran overloaded at it).
 */
function fewDaysReciter(c: number): { snapshot: Snapshot; settings: PlanSettings } {
  const { snapshot, settings } = reciter(c);
  const today = new Date(NOW).getDay();
  const others = [[], [3], [2], [2, 4], [1, 3], [3, 5]][Math.floor(hash(c * 19 + 3) * 6)];
  const days = Array.from({ length: 7 }, (_, d) => d === today || others.some((o) => d === (today + o) % 7));
  return { snapshot, settings: { ...settings, focus: 'new', days } };
}

/** The least of from, from + step, … up to 300 that passes `ok` (which turns true and stays true), or null. */
function least(from: number, ok: (minutes: number) => boolean, step = 1): number | null {
  let low = 0;
  let high = Math.floor((300 - from) / step);
  if (high < 0 || !ok(from + high * step)) return null;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (ok(from + mid * step)) high = mid;
    else low = mid + 1;
  }
  return from + low * step;
}

describe('"needs N minutes" is a fixed point', () => {
  // Seen on the device: at 10 minutes with about Juz 1-7, Today said "Needs 40 min"; at 40 it
  // still said overloaded, now needing 49; it cleared at 49. The figure was the least budget whose
  // projection reaches the end, which can be below what keeps everything memorized (the
  // projection costs review lighter than today's plan does), and `overloaded` goes by the latter.
  test('a reciter needing 84 minutes is told 84, not 45', () => {
    // Before: 45, and at 45 still overloaded, now needing 83. The figure counts the walk's room (lib/plan NEEDED_ROOM,
    // owner 2026-12-09, a deliberate change): 82 without it, 84 with it, the fewest minutes at which a cycle holds older
    // review and its room within the day.
    const { snapshot, settings } = reciter(8);
    const at30 = planStatus(snapshot, { ...settings, minutes: 30 }, NOW);
    expect(at30.overloaded).toBe(true);
    expect(at30.neededMinutes).toBe(84);
    expect(withoutNeededRoom(() => planStatus(withRows(snapshot, []), { ...settings, minutes: 30 }, NOW).neededMinutes)).toBe(82);
    // Overloaded at 84 only while late material is still being paid (lib/plan `overloadedOf`).
    const at84 = planStatus(snapshot, { ...settings, minutes: 84 }, NOW);
    expect([at84.overloaded, at84.neededMinutes]).toEqual([at84.behind > 0, 84]);
    expect(planStatus(snapshot, { ...settings, minutes: 83 }, NOW).overloaded).toBe(true);
  });

  test('whenever overloaded, planning at neededMinutes is not, asks for no more, and is the least that does', () => {
    expect(fixedPoint(20, [10, 30])).toBeGreaterThan(15);
  });

  test('the same under "New first" with one to three set days a week', () => {
    expect(fixedPoint(20, [10, 30], fewDaysReciter)).toBeGreaterThan(15);
  });
});

describeLong('"needs N minutes" is a fixed point (long)', () => {
  test('80 reciters at 10, 25 and 40 minutes', () => {
    expect(fixedPoint(80, [10, 25, 40])).toBeGreaterThan(100);
  });

  test('80 reciters at 10, 25 and 40 minutes, "New first" with one to three set days a week', () => {
    expect(fixedPoint(80, [10, 25, 40], fewDaysReciter)).toBeGreaterThan(100);
  });
});

/** Checks the figure for each drawn reciter overloaded at each budget; returns how many were. */
function fixedPoint(cases: number, budgets: number[], draw: (c: number) => { snapshot: Snapshot; settings: PlanSettings } = reciter): number {
  let overloaded = 0;
  for (let c = 0; c < cases; c++) {
    const { snapshot, settings } = draw(c);
    for (const minutes of budgets) {
      const status = planStatus(snapshot, { ...settings, minutes }, NOW);
      // Overloaded for a late backlog alone (the minutes are enough: needed ≤ minutes) asks for no minutes: not this check.
      if (!status.overloaded || status.neededMinutes <= minutes) continue;
      overloaded++;
      const needed = status.neededMinutes;
      const adopted = planStatus(snapshot, { ...settings, minutes: needed }, NOW);
      // Overloaded also while late material is still being paid (lib/plan `overloadedOf`): the minutes clear it, a backlog does not.
      expect(adopted.overloaded).toBe(adopted.behind > 0);
      expect(adopted.neededMinutes).toBeLessThanOrEqual(needed);
      // And the day planned there agrees: its review fits the minutes, so it is not in the overloaded rotation, and no
      // cycle there leaves the walk's room unpaid, as the figure counts it (lib/plan NEEDED_ROOM: reckoned, never spent).
      // Tolerance: allocate's own 1e-9.
      const day = allocationOf(snapshot, { ...settings, minutes: needed }, NOW);
      expect([c, minutes, day.overloaded, day.unpaid <= 1e-9]).toEqual([c, minutes, false, true]);
      // Not wildly above what it has to be: the least that reaches the end (this budget, or more
      // in the summary's steps of 5), or else the least that clears the overload.
      const ends = least(minutes, (m) => projectCurve(snapshot, { ...settings, minutes: m }, NOW).finishAt !== null, NEEDED_STEP);
      if (ends === null || needed > ends) expect(planStatus(snapshot, { ...settings, minutes: needed - 1 }, NOW).overloaded).toBe(true);
      else expect(needed).toBe(ends);
    }
  }
  return overloaded;
}

/** The plan summary's rows, by title. */
const titles = (snapshot: Snapshot, settings: PlanSettings) => planRows(summarizePlan(snapshot, settings, NOW), NOW).map((r) => r.title);
const NO_TIME = 'No time left for new lines';

function summaryAgreesWithWeek(cases: number, budgets: (needed: number, plain: number) => number[]) {
  let later = 0;
  for (let c = 0; c < cases; c++) {
    const { snapshot, settings: base } = reciter(c);
    const needed = planStatus(snapshot, { ...base, minutes: 10 }, NOW).neededMinutes;
    // The figure without the walk's room (lib/plan NEEDED_ROOM): what Today asked before it counted the room.
    const plain = withoutNeededRoom(() => planStatus(withRows(snapshot, []), { ...base, minutes: 10 }, NOW).neededMinutes);
    for (const minutes of budgets(needed, plain)) {
      const settings = { ...base, minutes };
      const shown = titles(snapshot, settings);
      // A finish date and "no time for new lines" are never shown together.
      if (shown.some((t) => t.startsWith('Finish around'))) expect(shown).not.toContain(NO_TIME);
      if (shown.includes('New lines once review eases')) later++;
      // New lines in the coming week: the summary does not say there is no time for them.
      const week = forecast(snapshot, settings, NOW, buildPlan(snapshot, settings, NOW), 7);
      if (week.some((d) => d.tasks.some((t) => t.kind === 'new'))) expect(shown).not.toContain(NO_TIME);
    }
  }
  return later;
}

describe('the plan summary agrees with the week', () => {
  // Seen on the device at 49 minutes, "From the beginning": Settings said "No time left for new
  // lines" and "Finish around April 2030", while the week ahead had a day of 47 minutes of new
  // lines. The summary's lines came from today's split, its finish from a projection that costs
  // review lighter than today's plan from its first week, so the two disagreed; and today's split
  // leaves no new lines when review fills the day now, though it gets lighter as what slipped is
  // reviewed; and it rounded less than a line a day down to none, though light days in the week
  // give new lines. Now the projection's first week is today's split, less than a line a day is
  // told as lines a week, and a plan whose new lines start only later says they come once review eases.
  // Around them includes the figure without the walk's room (NEEDED_ROOM), below the one Today asks for where the room
  // is counted: there new lines often start only once review eases, and the summary must say so.
  test('at the minutes Today asks for, and around them', () => {
    expect(summaryAgreesWithWeek(16, (needed, plain) => [needed, Math.min(300, needed + 10), plain])).toBeGreaterThan(0);
  });

  test('the first projected week is today: no new lines today and nothing to repair or firm up is never a finish', () => {
    // Juz 1-7 all solid, reviewed a week ago: nothing a review would make lighter.
    const snapshot = snapshotOf([{ ranges: [{ start: juzRange(1).start, end: juzRange(7).end }], strength: 0.9, reviewedDaysAgo: 7 }]);
    let none = 0;
    for (let minutes = 5; minutes <= 40; minutes++) {
      const summary = summarizePlan(snapshot, { ...DEFAULT_SETTINGS, minutes }, NOW);
      if (summary.lines > 0) continue;
      none++;
      expect(summary.finishAt).toBeNull();
      expect(summary.newLater).toBe(false);
    }
    expect(none).toBeGreaterThan(0);
  });

  test('a day with no old review has nothing old due for repair or slipping unrescued', () => {
    // The week ahead showed a day of new lines with no old review while shaky material was listed
    // under "Needs attention". That is the walk resting: what was just reviewed is not asked for
    // again within half its interval, and firm material rests. Repair that is due, and anything
    // slipping below rescue strength, is never left out of a day.
    let empty = 0;
    for (let c = 0; c < 12; c++) {
      const { snapshot, settings: base } = reciter(c);
      const settings = { ...base, minutes: Math.max(10, planStatus(snapshot, { ...base, minutes: 10 }, NOW).neededMinutes) };
      simulate({
        start: snapshot,
        settings,
        days: 10,
        pattern: 'expected',
        onDay: (d) => {
          if (d.plan.length === 0 || d.plan.some((t) => t.kind === 'old')) return;
          empty++;
          const rescued = d.plan.some((t) => t.kind === 'rescue');
          for (const o of d.outlook.values()) {
            if (o.tier === 'recent') continue;
            expect(o.tier === 'repair' && isDueOn(o.dueDay, d.time)).toBe(false);
            if (!rescued) expect(o.strength).toBeGreaterThanOrEqual(RESCUE_BELOW);
          }
        },
      });
    }
    expect(empty).toBeGreaterThan(0);
  });
});

describeLong('the plan summary agrees with the week (long)', () => {
  test('60 reciters at several budgets', () => {
    summaryAgreesWithWeek(60, (needed, plain) => [10, 30, 45, needed, Math.min(300, needed + 10), plain]);
  });
});
