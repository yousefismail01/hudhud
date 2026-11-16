/**
 * The engine findings of the hands-on UX test (docs/UX_FINDINGS.md), each as
 * the tester met it: three reciters set up as they were, planned day by day as
 * the store plans them. Each test names the finding and what the code did
 * before it was fixed.
 */
import { AYAH_LINES, juzRange, surahRange } from '@/data/quran';
import { AWAY_MISSED_DAYS, awayOf } from '@/lib/away';
import { forecast } from '@/lib/forecast';
import { MAX_FREEZES, NO_FREEZES, settleFreezes, settleRecitation } from '@/lib/freeze';
import { streakFor } from '@/lib/game';
import { type KnownPart, rowsForParts } from '@/lib/parts';
import {
  buildPlan,
  dayAllowance,
  DEFAULT_SETTINGS,
  type PlanSettings,
  planStatus,
  SLOW_FROM_PAGES,
  summarizePlan,
  type Task,
} from '@/lib/plan';
import { applyRecitation } from '@/lib/recitation';
import { emptySnapshot, type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState, type Confidence, DAY_MS, dayKey, shiftDay } from '@/lib/strength';
import { NOW, snapshotOf } from '@/lib/testing';
import { noonOf, simulate } from '@/lib/testing-sim';
import { whyOf } from '@/lib/why';

const WEEKDAYS = [false, true, true, true, true, true, false];
const minutesOf = (tasks: Task[]) => tasks.reduce((sum, t) => sum + (t.minutes ?? 0), 0);
const setUp = (parts: KnownPart[]) => withRows(emptySnapshot(), rowsForParts(parts, NOW));
const linesOf = (ranges: { start: number; end: number }[]) =>
  ranges.reduce((sum, r) => {
    for (let id = r.start; id <= r.end; id++) sum += AYAH_LINES[id];
    return sum;
  }, 0);
const recite = (snapshot: Snapshot, tasks: Task[], rating: Confidence, time: number, settings: PlanSettings) => {
  for (const task of tasks) snapshot = applyRecitation({ snapshot, task, rating, time, startedAt: 0, day: dayKey(time), settings, log: [] }).after;
  return snapshot;
};

/** Persona 1: a beginner, nothing memorized, weekdays only. */
const beginner = (minutes: number): PlanSettings => ({ ...DEFAULT_SETTINGS, minutes, days: WEEKDAYS });

/** Persona 2: Juz 30 solid, half of Juz 29 shaky, 30 minutes, memorizing Juz 28 to 30. */
const PERSONA_2: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30, goal: 'parts', goalJuz: [28, 29, 30] };
const persona2 = () =>
  setUp([
    { juz: [30], confidence: 'solid', reviewedAt: NOW - 3 * DAY_MS },
    { ranges: [{ start: surahRange(72).start, end: surahRange(77).end }], confidence: 'shaky', reviewedAt: NOW - 20 * DAY_MS },
  ]);

/** Persona 3: a hafiz keeping Juz 1 to 25, Juz 3 forgotten, 60 minutes. */
const PERSONA_3: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 60, goal: 'keep' };
const persona3 = () =>
  setUp([
    { juz: [1, 2, ...Array.from({ length: 22 }, (_, i) => i + 4)], confidence: 'solid', reviewedAt: NOW - 10 * DAY_MS },
    { juz: [3], confidence: 'weak', reviewedAt: NOW - 200 * DAY_MS },
  ]);

describe('1. forgotten material is relearned, and says so (findings 56, 57, 63)', () => {
  // Before: the task was plain new work ("New ayahs") beginning at Aal-i-Imraan 1. The reciter's
  // direction ('end', from An-Naas) orders whole surahs, so Aal-i-Imraan came before Al-Baqara,
  // and Juz 3 begins inside Al-Baqara (2:253).
  const plan = buildPlan(persona3(), PERSONA_3, NOW);
  const relearn = plan.find((t) => t.kind === 'new')!;

  test('the task is marked as relearning, under the usual new-work id', () => {
    expect(relearn.id).toBe('new');
    expect(relearn.relearn).toBe(true);
    expect(planStatus(persona3(), PERSONA_3, NOW).relearning).toBe(true);
  });

  test('relearning begins where Juz 3 begins, Al-Baqara 253, in mushaf order', () => {
    expect(relearn.ranges[0].start).toBe(juzRange(3).start);
    expect(relearn.title.startsWith('Al-Baqara 253')).toBe(true);
    for (let i = 1; i < relearn.ranges.length; i++) expect(relearn.ranges[i].start).toBeGreaterThan(relearn.ranges[i - 1].end);
  });

  test('it is costed at the relearning pace, half the new-lines pace', () => {
    // 2 minutes a line (RELEARN_LINE_MINUTES), against 4 for new lines: Al-Baqara 253-256 is about
    // 15 lines, so 30 minutes; the 9 ayahs of Aal-i-Imraan the tester saw were 15 lines too.
    expect(relearn.minutes).toBeCloseTo(linesOf(relearn.ranges) * 2, 6);
    expect(summarizePlan(persona3(), PERSONA_3, NOW).relearning).toBe(true);
  });

  test('a saved relearning task reads back as one', () => {
    const fresh = buildPlan(persona3(), PERSONA_3, NOW);
    const back = JSON.parse(JSON.stringify(fresh)) as Task[];
    expect(back.find((t) => t.kind === 'new')!.relearn).toBe(true);
  });
});

describe('2. one "Forgot" does not stop everything (findings 11, 32)', () => {
  test('new lines rated Forgot come back the next day first, as new lines tried again', () => {
    // Before: the forgotten lines were filed as memorized at strength 0.3; with nothing else
    // memorized that was 100% needing repair, so new work paused and the next days held only a
    // 1-minute review on a 30-minute budget, with the reason only in Settings. Then they came
    // back as relearning ("Once known, relearning"), which they never were.
    const settings = beginner(30);
    const day1 = buildPlan(emptySnapshot(), settings, NOW);
    const after = recite(emptySnapshot(), day1, 'weak', NOW, settings);
    const tomorrow = NOW + DAY_MS;
    const plan = buildPlan(after, settings, tomorrow);
    const task = plan.find((t) => t.kind === 'new')!;
    expect(task.relearn).toBeUndefined();
    expect(task.retry).toBe(true);
    expect(task.ranges[0].start).toBe(day1[0].ranges[0].start);
    // At the new-lines pace: the same lesson again, sized to the day.
    expect(task.ranges).toEqual(day1[0].ranges);
    expect(minutesOf(plan)).toBeGreaterThan(settings.minutes * 0.75);
    expect(minutesOf(plan)).toBeLessThanOrEqual(settings.minutes + dayAllowance(settings.minutes));
    expect(planStatus(after, settings, tomorrow).relearning).toBe(false);
  });

  test('a beginner who rates An-Naas "Forgot" is told it is a retry, not relearning', () => {
    const settings = beginner(30);
    const naas = { start: surahRange(114).start, end: surahRange(114).end };
    const lesson: Task = { id: 'new', kind: 'new', title: 'An-Naas', subtitle: '6 ayahs', ranges: [naas], noor: 60, minutes: 5, done: false, unit: 'passage' };
    const after = recite(emptySnapshot(), [lesson], 'weak', NOW, settings);
    const tomorrow = NOW + DAY_MS;
    const task = buildPlan(after, settings, tomorrow).find((t) => t.kind === 'new')!;
    expect(task.ranges[0].start).toBe(naas.start);
    expect(task.relearn).toBeUndefined();
    expect(task.retry).toBe(true);
    const why = whyOf(task, after, settings, tomorrow);
    expect(why).toMatchObject({ kind: 'new', relearning: false, retrying: true, short: 'Trying again' });
    expect(why.summary).not.toMatch(/knew|relearn/i);
    // Learned the day after, it is new lines from then on: the next lesson is not a retry.
    const learned = recite(after, [task], 'solid', tomorrow, settings);
    expect(buildPlan(learned, settings, tomorrow + DAY_MS).find((t) => t.kind === 'new')?.retry).toBeUndefined();
  });

  test('material marked forgotten in setup is still relearning, and stays so when rated Forgot again', () => {
    const settings = { ...beginner(30), goal: 'keep' as const };
    const start = setUp([{ surahs: [114], confidence: 'weak', reviewedAt: NOW - 100 * DAY_MS }]);
    const task = buildPlan(start, settings, NOW).find((t) => t.kind === 'new')!;
    expect(task.relearn).toBe(true);
    expect(task.retry).toBeUndefined();
    expect(whyOf(task, start, settings, NOW)).toMatchObject({ relearning: true, retrying: false, short: 'Once known, relearning' });
    const again = recite(start, [task], 'weak', NOW, settings);
    expect(buildPlan(again, settings, NOW + DAY_MS).find((t) => t.kind === 'new')?.relearn).toBe(true);
  });

  test('below SLOW_FROM_PAGES memorized, review rated Forgot does not halve or pause new work', () => {
    // Three short surahs learned this week, all rated Forgot at their review: 100% needs repair.
    const small = snapshotOf([{ ranges: [{ start: surahRange(112).start, end: surahRange(114).end }], strength: 0.3, reviewedDaysAgo: 1, learnedDaysAgo: 3 }]);
    const settings = beginner(30);
    const status = planStatus(small, settings, NOW);
    expect(status.repairPercent).toBe(100);
    expect(status.slowed).toBe('none');
    const plan = buildPlan(small, settings, NOW);
    expect(plan.some((t) => t.kind === 'new')).toBe(true);
    expect(minutesOf(plan)).toBeGreaterThan(settings.minutes * 0.75);
  });

  test('above it, mostly weak material still pauses new work, and review takes the day instead', () => {
    const weak = snapshotOf([
      { ranges: [juzRange(30)], strength: 0.9, reviewedDaysAgo: 3 },
      { ranges: [juzRange(28), juzRange(27)], strength: 0.3, reviewedDaysAgo: 2 },
    ]);
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30 };
    const status = planStatus(weak, settings, NOW);
    expect(status.slowed).toBe('paused');
    expect(status.repairPercent).toBeGreaterThan(50);
    const plan = buildPlan(weak, settings, NOW);
    expect(plan.some((t) => t.kind === 'new')).toBe(false);
    // Before: review was capped at half the day while there was something to learn, so a paused day
    // was at most half used. Now the time new work would have had goes to review.
    expect(minutesOf(plan)).toBeGreaterThan(settings.minutes * 0.75);
    expect(SLOW_FROM_PAGES).toBeGreaterThan(0);
  });

  test('halved new work says so on the task', () => {
    const shaky = snapshotOf([
      { ranges: [juzRange(30), juzRange(29)], strength: 0.9, reviewedDaysAgo: 3 },
      { ranges: [juzRange(28)], strength: 0.4, reviewedDaysAgo: 3 },
    ]);
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 45 };
    expect(planStatus(shaky, settings, NOW).slowed).toBe('halved');
    expect(buildPlan(shaky, settings, NOW).find((t) => t.kind === 'new')?.slowed).toBe('halved');
  });
});

describe('3. no day runs over the minutes asked for (findings 3, 12)', () => {
  // Before the budget fixes the tester saw 24 minutes on a 15-minute day and 31 on 30. These are
  // their two reciters from the day setup finishes (at any hour) through two weeks.
  const cases: [string, () => Snapshot, PlanSettings][] = [
    ['persona 1, 15 minutes, weekdays', emptySnapshot, beginner(15)],
    ['persona 1, 30 minutes, weekdays', emptySnapshot, beginner(30)],
    ['persona 2, 30 minutes, three juz', persona2, PERSONA_2],
  ];
  for (const [name, start, settings] of cases) {
    const ceiling = settings.minutes + dayAllowance(settings.minutes);
    test(`${name}: the day setup finishes, at any hour`, () => {
      for (const hour of [0.5, 1.5, 4, 12, 20, 23.9]) {
        const time = new Date(2026, 10, 16, 0).getTime() + hour * 3600e3;
        const plan = buildPlan(start(), settings, time);
        if (!plan.some((t) => t.longAyah)) expect(minutesOf(plan)).toBeLessThanOrEqual(ceiling + 1e-6);
        // The week ahead shown on that day keeps to it too.
        for (const day of forecast(start(), settings, time, plan, 14)) {
          if (!day.tasks.some((t) => t.longAyah)) expect(day.minutes).toBeLessThanOrEqual(ceiling + 1e-6);
        }
      }
    });
    test(`${name}: days 1 to 14, recited with mixed ratings`, () => {
      const days: number[] = [];
      simulate({
        start: start(),
        settings,
        days: 14,
        pattern: 'mixed',
        onDay: (d) => {
          if (!d.plan.length) return;
          days.push(minutesOf(d.plan));
          if (!d.plan.some((t) => t.longAyah)) expect(minutesOf(d.plan)).toBeLessThanOrEqual(ceiling + 1e-6);
          // And no active day is left mostly unused.
          expect(minutesOf(d.plan)).toBeGreaterThanOrEqual(settings.minutes * 0.5);
        },
      });
      expect(days.length).toBeGreaterThanOrEqual(10);
    });
  }
});

describe('4. coming back after days away (finding 33)', () => {
  test('after 45 days away, the first day back is review of what waited longest, within the minutes, new work held', () => {
    const settings = PERSONA_2;
    const back: Task[][] = [];
    simulate({
      start: persona2(),
      settings,
      days: 70,
      pattern: 'solid',
      away: [8, 45],
      onDay: (d) => {
        if (d.day >= 53) back.push(d.plan);
      },
    });
    const first = back[0];
    const old = first.find((t) => t.kind === 'old')!;
    expect(old.catchUp).toBe(true);
    expect(old.holdsNew).toBe(true);
    expect(first.some((t) => t.kind === 'new')).toBe(false);
    expect(minutesOf(first)).toBeLessThanOrEqual(settings.minutes + dayAllowance(settings.minutes));
    expect(minutesOf(first)).toBeGreaterThan(settings.minutes * 0.75);
    // New work returns by itself once review is within its deadlines again.
    const resumed = back.findIndex((plan) => plan.some((t) => t.kind === 'new'));
    expect(resumed).toBeGreaterThan(0);
    expect(resumed).toBeLessThanOrEqual(4);
    for (const plan of back.slice(0, resumed)) expect(plan.find((t) => t.kind === 'old')?.holdsNew).toBe(true);
  });

  test('awayOf: 11 days away is acknowledged, the streak ended', () => {
    const today = dayKey(NOW);
    const last = shiftDay(today, -11);
    const away = awayOf(new Set([shiftDay(last, -1), last]), NOW, DEFAULT_SETTINGS.days, [])!;
    expect(away).toEqual({ days: 11, missedDays: 10, reviewFirst: false, newHeld: false });
  });

  test('awayOf: a rest weekend is not an absence, and fewer than AWAY_MISSED_DAYS missed days is none', () => {
    // NOW is a Monday; the last recitation was Friday, Saturday and Sunday are rest days.
    expect(awayOf(new Set([shiftDay(dayKey(NOW), -3)]), NOW, WEEKDAYS, [])).toBeNull();
    expect(awayOf(new Set([shiftDay(dayKey(NOW), -AWAY_MISSED_DAYS)]), NOW, DEFAULT_SETTINGS.days, [])).toBeNull();
    expect(awayOf(new Set(), NOW, DEFAULT_SETTINGS.days, [])).toBeNull();
  });

  test('awayOf: the plan says review comes first', () => {
    const today = dayKey(NOW);
    const plan = [{ id: 'old', kind: 'old', title: '', subtitle: '', ranges: [], noor: 0, done: false, catchUp: true } as Task];
    expect(awayOf(new Set([shiftDay(today, -4)]), NOW, DEFAULT_SETTINGS.days, plan)).toMatchObject({ missedDays: 3, reviewFirst: true });
  });

  test('an absence always ends the streak: freezes never cover AWAY_MISSED_DAYS missed days', () => {
    // Before: awayOf could report the streak 'frozen' (every missed day covered), which no real
    // settlement reaches: at most MAX_FREEZES are held, fewer than AWAY_MISSED_DAYS, and a gap
    // not covered to its end gives its freezes back. Driven through settleFreezes, as the store does.
    expect(MAX_FREEZES).toBeLessThan(AWAY_MISSED_DAYS);
    for (const streak of [7, 14, 21, 30]) {
      for (let gap = AWAY_MISSED_DAYS; gap <= 6; gap++) {
        const first = shiftDay(dayKey(NOW), -(streak + gap + 1));
        const recited = new Set<string>();
        let state = NO_FREEZES;
        for (let i = 0; i <= streak + gap; i++) {
          const key = shiftDay(first, i);
          if (i < streak) recited.add(key);
          state = settleFreezes(state, recited, DEFAULT_SETTINGS.days, key).state;
          if (i < streak) state = settleRecitation(state, recited, DEFAULT_SETTINGS.days, key, key).state;
        }
        state = settleFreezes(state, recited, DEFAULT_SETTINGS.days, dayKey(NOW)).state;
        const away = awayOf(recited, NOW, DEFAULT_SETTINGS.days, []);
        expect(away?.missedDays).toBe(gap + 1);
        expect(state.frozen.filter((d) => d >= shiftDay(first, streak))).toEqual([]);
        expect(streakFor(recited, NOW, DEFAULT_SETTINGS.days, new Set(state.frozen))).toBe(0);
      }
    }
    // The freezes were there: a two-day gap after 14 days is covered (and told by the store's freezeNotice).
    const first = shiftDay(dayKey(NOW), -16);
    const recited = new Set<string>();
    let state = NO_FREEZES;
    for (let i = 0; i < 16; i++) {
      const key = shiftDay(first, i);
      if (i < 14) recited.add(key);
      state = settleFreezes(state, recited, DEFAULT_SETTINGS.days, key).state;
      if (i < 14) state = settleRecitation(state, recited, DEFAULT_SETTINGS.days, key, key).state;
    }
    state = settleFreezes(state, recited, DEFAULT_SETTINGS.days, dayKey(NOW)).state;
    expect(state.frozen).toEqual([shiftDay(first, 14), shiftDay(first, 15)]);
    expect(awayOf(recited, NOW, DEFAULT_SETTINGS.days, [])).toBeNull();
  });

  test('after 11 days away a small, well-held base has nothing late: the day is rightly the usual one', () => {
    const settings = beginner(30);
    let plan: Task[] = [];
    simulate({ start: emptySnapshot(), settings, days: 21, pattern: 'solid', away: [5, 11], onDay: (d) => (plan = d.day === 16 ? d.plan : plan) });
    expect(plan.find((t) => t.kind === 'old')?.catchUp).toBeFalsy();
    expect(plan.some((t) => t.kind === 'new')).toBe(true);
    expect(minutesOf(plan)).toBeGreaterThan(settings.minutes * 0.75);
  });
});

describe('5. one "minutes a day needed" figure (finding 12)', () => {
  // Before: the summary showed "About 45 minutes a day reaches the end" (the least that ever
  // finishes) and, under it, "About 90 minutes a day would get you there" (the target date), and
  // planStatus gave a third, review-only figure. Now there is one: the target's when it is missed,
  // else the end's when it is never reached, else what keeps what is memorized.
  const target = new Date(2029, 10, 16).getTime();
  const cases: [string, Snapshot, PlanSettings][] = [
    ['beginner, whole Quran by Nov 2029 at 15 minutes', emptySnapshot(), { ...beginner(15), targetAt: target }],
    ['beginner, whole Quran, no target, 15 minutes', emptySnapshot(), beginner(15)],
    ['three juz by Nov 2029', persona2(), { ...PERSONA_2, targetAt: target }],
    ['keeping the whole Quran at 30 minutes', snapshotOf([{ ranges: [{ start: 1, end: 6236 }], strength: 0.7, reviewedDaysAgo: 20 }]), { ...DEFAULT_SETTINGS, goal: 'keep', minutes: 30 }],
  ];
  for (const [name, snapshot, settings] of cases) {
    test(name, () => {
      const summary = summarizePlan(snapshot, settings, NOW);
      const status = planStatus(snapshot, settings, NOW);
      const shown = [summary.neededMinutes, summary.minimumMinutes].filter((m): m is number => m !== null);
      for (const m of shown) expect(m).toBe(status.neededMinutes);
      expect(new Set(shown).size).toBeLessThanOrEqual(1);
      expect(summary.overloaded).toBe(status.overloaded);
    });
  }
});

describe('the shaky half-juz is review needing repair (finding 45: working as intended)', () => {
  test('it is in old review, held as repair, so it comes round twice as often', () => {
    const snapshot = persona2();
    const shaky = surahRange(72).start;
    expect(snapshot.state[shaky]).toBe(AyahState.Memorized);
    const day = buildPlan(snapshot, PERSONA_2, noonOf(dayKey(NOW)));
    const old = day.find((t) => t.kind === 'old')!;
    expect(old.ranges.some((r) => r.start <= shaky && shaky <= r.end)).toBe(true);
  });
});
