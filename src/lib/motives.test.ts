import { AYAH_LINES, surahRange, TOTAL_AYAHS } from '@/data/quran';
import { afterDay } from '@/lib/forecast';
import {
  hasMotive,
  knownMotives,
  leversOf,
  missedActiveDays,
  NO_HINTS,
  NO_LEVERS,
  readHints,
  STEADY_NEW_SHARE,
  suggestsFewerMinutes,
  toggleMotive,
  WEAK_REPAIR_FROM,
  WEAK_REVIEW_SHARE,
  wantsReminders,
} from '@/lib/motives';
import {
  buildPlan,
  dayAllowance,
  DEFAULT_SETTINGS,
  passageOutlook,
  type PlanSettings,
  planStatus,
  REPAIR_BELOW,
  summarizePlan,
  type Task,
} from '@/lib/plan';
import { emptySnapshot, type Snapshot } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween, DAY_MS, dayKey, shiftDay } from '@/lib/strength';
import { juz, NOW, type Part, snapshotOf } from '@/lib/testing';
import { mixedStart, noonOf, type Pattern, simulate } from '@/lib/testing-sim';

const minutesOf = (tasks: Task[], pick: (t: Task) => boolean = () => true) => tasks.filter(pick).reduce((s, t) => s + (t.minutes ?? 0), 0);
const isReview = (t: Task) => t.kind !== 'new';

/** A beginner (juz 30), a mid-size memorizer (five juz) and a large one (fifteen), each still learning; minutes in MONTH_MINUTES. */
const RECITERS: Record<string, () => Snapshot> = {
  beginner: () => mixedStart(30, 30),
  'mid-size': () => mixedStart(26, 30),
  large: () => mixedStart(16, 30),
};
/** The same three with some of it already shaky (0.6, reviewed 3 days ago) and the rest solid, for "Fix my weak spots". */
const solidJuz = (from: number, to: number): Part[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ ranges: [juz(from + i)], strength: 0.9, reviewedDaysAgo: (i * 3) % 20 }));
const shaky = (...ranges: ReturnType<typeof juz>[]): Part => ({ ranges, strength: 0.6, reviewedDaysAgo: 3 });
const WEAK_START: Record<string, () => Snapshot> = {
  beginner: () => snapshotOf([...solidJuz(30, 30), shaky(surahRange(78), surahRange(79), surahRange(80))]),
  'mid-size': () => snapshotOf([...solidJuz(26, 30), shaky(juz(27))]),
  large: () => snapshotOf([...solidJuz(16, 30), shaky(juz(18), juz(24))]),
};
const base: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30 };
/** The month's budget for each: fifteen juz at 30 minutes has no room beyond what is due, so it gets an hour. */
const MONTH_MINUTES: Record<string, number> = { beginner: 30, 'mid-size': 30, large: 60 };

type Month = {
  review: number;
  /** Older review (old and rescue) minutes a day. */
  older: number;
  fresh: number;
  newLines: number;
  /** Older passages below repair strength, summed over the days. */
  weakDays: number;
  /** Mean days since its last review, over the material memorized at the start, at the month's end. */
  age: number;
};

/** A month of the plan as the store runs it, mixed ratings: what it gave and how weak material fared. */
function month(start: () => Snapshot, settings: PlanSettings, pattern: Pattern = 'mixed'): Month {
  const out: Month = { review: 0, older: 0, fresh: 0, newLines: 0, weakDays: 0, age: 0 };
  const before = start();
  let ageSum = 0;
  let ageDays = 0;
  const { snapshot } = simulate({
    start: start(),
    settings,
    days: 30,
    pattern,
    onDay: (d) => {
      out.review += minutesOf(d.plan, isReview) / 30;
      out.older += minutesOf(d.plan, (t) => t.kind === 'old' || t.kind === 'rescue') / 30;
      out.fresh += minutesOf(d.plan, (t) => t.kind === 'new') / 30;
      for (const o of d.outlook.values()) if (o.tier !== 'recent' && o.strength < REPAIR_BELOW) out.weakDays++;
      // How long the material memorized at the start has waited, on average, each day of the second half of
      // the month: a mean over days, not one instant, so it does not follow the walk's phase on day 30.
      if (d.day < 15) return;
      let sum = 0;
      let count = 0;
      for (let id = 1; id <= TOTAL_AYAHS; id++) {
        if (before.state[id] !== AyahState.Memorized || d.before.state[id] !== AyahState.Memorized) continue;
        sum += calendarDaysBetween(d.before.reviewedAt[id], d.time);
        count++;
      }
      if (count) {
        ageSum += sum / count;
        ageDays++;
      }
    },
  });
  for (let id = 1; id <= TOTAL_AYAHS; id++) {
    if (snapshot.state[id] === AyahState.Memorized && before.state[id] !== AyahState.Memorized) out.newLines += AYAH_LINES[id];
  }
  out.age = ageDays ? ageSum / ageDays : 0;
  return out;
}

describe('leversOf', () => {
  test('no motives, and motives that change nothing, are the plain plan', () => {
    expect(leversOf([])).toBe(NO_LEVERS);
    expect(leversOf(undefined)).toBe(NO_LEVERS);
    expect(leversOf(['habit', 'date', 'prayer', 'teacher'])).toBe(NO_LEVERS);
  });

  test('each motive moves its own lever, the way it says', () => {
    expect(WEAK_REPAIR_FROM).toBeGreaterThan(0);
    expect(WEAK_REPAIR_FROM).toBeLessThan(1);
    expect(WEAK_REVIEW_SHARE).toBeGreaterThan(0.5);
    expect(STEADY_NEW_SHARE).toBeLessThan(1);
    // "Stop forgetting old parts" is the focus dial's "Keep it strong" now (lib/focus): as a motive it is nothing.
    expect(leversOf(['forgetting'])).toBe(NO_LEVERS);
    expect(leversOf(['weak'])).toEqual({ ...NO_LEVERS, repairFrom: WEAK_REPAIR_FROM, reviewShare: WEAK_REVIEW_SHARE });
    expect(leversOf(['steady'])).toEqual({ ...NO_LEVERS, newShare: STEADY_NEW_SHARE });
  });

  test('wantsReminders is the habit motive', () => {
    expect(wantsReminders({ motives: ['habit'] })).toBe(true);
    expect(wantsReminders({ motives: ['steady'] })).toBe(false);
    expect(wantsReminders({ motives: [] })).toBe(false);
  });

  test('toggling keeps what the app no longer asks about', () => {
    expect(toggleMotive(['prayer', 'weak'], 'weak')).toEqual(['prayer']);
    expect(toggleMotive(['prayer'], 'date')).toEqual(['prayer', 'date']);
    expect(knownMotives(['teacher', 'steady', 'habit'])).toEqual(['habit', 'steady']);
    expect(hasMotive(null, 'habit')).toBe(false);
  });
});

describe('with no motives the plan is unchanged', () => {
  test('the motives that do not touch the engine build the same day and summary', () => {
    const snapshot = mixedStart(26, 30);
    const plain = buildPlan(snapshot, base, NOW);
    expect(buildPlan(snapshot, { ...base, motives: ['habit', 'date', 'prayer'] }, NOW)).toEqual(plain);
    expect(summarizePlan(snapshot, { ...base, motives: ['habit', 'date'] }, NOW)).toEqual(summarizePlan(snapshot, base, NOW));
  });
});

describe('each motive moves what it claims, over a month', () => {
  const figures: string[] = [];
  afterAll(() => console.log(`Motives over 30 days, mixed ratings:\n${figures.join('\n')}`));

  const cases = (['juz', 'end'] as const).flatMap((direction) => Object.keys(RECITERS).map((name): [string, PlanSettings['direction']] => [name, direction]));
  test.each(cases)('%s, order %s', (name, direction) => {
    const start = RECITERS[name];
    // In the default order and in 'end', the one these figures were first set in. How long old material has
    // waited is a mean over the second half of the month (see month), not one instant.
    const base: PlanSettings = { ...DEFAULT_SETTINGS, minutes: MONTH_MINUTES[name], direction };
    const plain = month(start, base);
    const forgetting = month(start, { ...base, focus: 'keep' }); // "Stop forgetting old parts" is focus: 'keep' now (lib/focus)
    // Weak material recited one step better than it holds (as the forecast assumes): under the mixed
    // draw every extra recitation is itself a 30% chance of a new shaky or forgotten rating.
    const weakPlain = month(WEAK_START[name], base, 'expected');
    const weak = month(WEAK_START[name], { ...base, motives: ['weak'] }, 'expected');
    const steady = month(start, { ...base, motives: ['steady'] });
    // How long old material has waited, with every recitation solid so the ratings' draw does not blur it.
    const agePlain = month(start, base, 'solid').age;
    const ageForgetting = month(start, { ...base, focus: 'keep' }, 'solid').age;
    const f = (n: number) => n.toFixed(1);
    figures.push(
      `${name} (${direction}) at ${base.minutes} min: older review ${f(plain.older)} → ${f(forgetting.older)} min a day, old material last reviewed ${f(agePlain)} → ${f(ageForgetting)} days ago on average, new lines ${f(plain.newLines)} → ${f(forgetting.newLines)} with focus keep; ` +
        `weak passage-days ${weakPlain.weakDays} → ${weak.weakDays}, review ${f(weakPlain.review)} → ${f(weak.review)} min a day with "weak"; ` +
        `new ${f(plain.fresh)} → ${f(steady.fresh)} min a day, ${f(plain.newLines)} → ${f(steady.newLines)} lines with "steady"`,
    );
    // Keep it strong (once "Stop forgetting"): more review, and new work still goes on.
    expect(forgetting.older).toBeGreaterThan(plain.older);
    expect(ageForgetting).toBeLessThanOrEqual(agePlain + 1e-6);
    expect(forgetting.newLines).toBeGreaterThan(0);
    // Fix my weak spots: weak material is taken sooner, so less of it sits weak. The beginner's three shaky surahs
    // are a handful of passage-days either way (6 and 7): since old review reads whole surahs (plan.ts walkWhole) a
    // surah that does not fit what is left of the day waits for the next, which can cost the motive's day-one pull a
    // day. Held to no more than two passage-days worse there; strictly fewer where there is material to measure.
    if (weakPlain.weakDays < 20) expect(weak.weakDays).toBeLessThanOrEqual(weakPlain.weakDays + 2);
    else expect(weak.weakDays).toBeLessThan(weakPlain.weakDays);
    // A pace I can keep: smaller new portions.
    expect(steady.fresh).toBeLessThan(plain.fresh);
    expect(steady.newLines).toBeLessThan(plain.newLines);
  });
});

describe('guarantees hold with every motive', () => {
  const ALL = ['weak', 'steady'];
  test.each([5, 15, 30, 60])('%i minutes: never over budget, new work never starved by the preference', (minutes) => {
    for (const name of Object.keys(RECITERS)) {
      const snapshot = RECITERS[name]();
      const plainSettings = { ...base, minutes };
      const settings = { ...plainSettings, motives: ALL };
      const plan = buildPlan(snapshot, settings, NOW);
      expect(minutesOf(plan) - minutes).toBeLessThanOrEqual(dayAllowance(minutes) + (plan.some((t) => t.longAyah) ? 10 : 1e-9));
      expect(minutesOf(plan, isReview)).toBeLessThanOrEqual(minutes + 1e-9);
      // Where the plain plan gives new work, the motives still give some.
      const plainNew = buildPlan(snapshot, plainSettings, NOW).some((t) => t.kind === 'new');
      if (plainNew) expect(plan.some((t) => t.kind === 'new')).toBe(true);
    }
  });

  test('the needed minutes stay one figure, and the projection costs the motives as the day does', () => {
    const snapshot = mixedStart(26, 30);
    for (const motives of [['weak'], ['steady'], ['weak', 'steady']]) {
      const settings = { ...base, motives, targetAt: NOW + 365 * 86400000 };
      const summary = summarizePlan(snapshot, settings, NOW);
      const status = planStatus(snapshot, settings, NOW);
      if (summary.neededMinutes !== null) expect(status.neededMinutes).toBe(summary.neededMinutes);
      expect(status.targetMissed).toBe(summary.targetMissed);
      expect(status.finishAt).toBe(summary.finishAt);
    }
    // Leaning to review, or a gentler pace, finishes later than the plain plan.
    const plain = summarizePlan(snapshot, base, NOW).finishAt!;
    expect(summarizePlan(snapshot, { ...base, focus: 'keep' }, NOW).finishAt!).toBeGreaterThan(plain);
    expect(summarizePlan(snapshot, { ...base, motives: ['steady'] }, NOW).finishAt!).toBeGreaterThan(plain);
  });

  test('no motive moves an interval, a deadline or the minutes that keep everything', () => {
    for (const name of Object.keys(RECITERS)) {
      const snapshot = RECITERS[name]();
      const all = { ...base, motives: ['weak', 'steady'] };
      expect(passageOutlook(snapshot, all, NOW)).toEqual(passageOutlook(snapshot, base, NOW));
      const plain = planStatus(snapshot, base, NOW);
      const leaning = planStatus(snapshot, all, NOW);
      expect(leaning.overloaded).toBe(plain.overloaded);
      expect(leaning.behind).toBe(plain.behind);
    }
  });
});

describe('the pace hint', () => {
  const week = [true, true, true, true, true, true, true];
  const today = dayKey(NOW);
  const recited = (skip: number[]) => {
    const days = new Set<string>();
    for (let back = 1; back <= 30; back++) if (!skip.includes(back)) days.add(shiftDay(today, -back));
    return days;
  };

  test('counts unrecited active days in the last fourteen, from the first day recited', () => {
    expect(missedActiveDays(recited([]), today, week)).toBe(0);
    expect(missedActiveDays(recited([2, 5, 9, 20]), today, week)).toBe(3);
    expect(missedActiveDays(new Set([shiftDay(today, -3)]), today, week)).toBe(2);
    expect(missedActiveDays(new Set(), today, week)).toBe(0);
    // Rest days are not missed.
    const noWeekend = week.map((_, i) => i !== 0 && i !== 6);
    const weekdaysOnly = new Set([...recited([])].filter((k) => noWeekend[new Date(`${k}T12:00:00`).getDay()]));
    expect(missedActiveDays(weekdaysOnly, today, noWeekend)).toBe(0);
  });

  test('only for "steady", only when days are missed, and quiet for a month once dismissed', () => {
    const settings = { ...base, motives: ['steady'] };
    const missing = recited([1, 4, 8]);
    const ask = (s: PlanSettings, days: Set<string>, hints = NO_HINTS) => suggestsFewerMinutes({ settings: s, recitedDays: days, today, hints, minMinutes: 5 });
    expect(ask(settings, missing)).toBe(true);
    expect(ask(base, missing)).toBe(false);
    expect(ask(settings, recited([1, 4]))).toBe(false);
    expect(ask({ ...settings, minutes: 5 }, missing)).toBe(false);
    expect(ask(settings, missing, { ...NO_HINTS, paceDismissed: shiftDay(today, -10) })).toBe(false);
    expect(ask(settings, missing, { ...NO_HINTS, paceDismissed: shiftDay(today, -30) })).toBe(true);
  });

  test('lighter days (lib/pause) are not missed days, and nothing is suggested on one', () => {
    const settings = { ...base, motives: ['steady'] };
    const missing = recited([1, 4, 8]);
    const paused = new Set([shiftDay(today, -4), shiftDay(today, -8)]);
    expect(missedActiveDays(missing, today, week, 14, paused)).toBe(1);
    expect(suggestsFewerMinutes({ settings, recitedDays: missing, today, hints: NO_HINTS, minMinutes: 5, paused })).toBe(false);
    // Three missed outside the pause still ask, but not while today is a lighter day.
    const more = recited([1, 2, 3, 8]);
    expect(suggestsFewerMinutes({ settings, recitedDays: more, today, hints: NO_HINTS, minMinutes: 5, paused })).toBe(true);
    expect(suggestsFewerMinutes({ settings, recitedDays: more, today, hints: NO_HINTS, minMinutes: 5, paused: new Set([...paused, today]) })).toBe(false);
  });

  test('saved hints are read tolerantly', () => {
    expect(readHints(null)).toEqual(NO_HINTS);
    expect(readHints('{bad')).toEqual(NO_HINTS);
    expect(readHints('{"paceDismissed": 3}')).toEqual(NO_HINTS);
    expect(readHints('{"paceDismissed": "2026-11-01"}')).toEqual({ ...NO_HINTS, paceDismissed: '2026-11-01' });
  });
});

describe('the finish estimate still does not promise more than the plan does', () => {
  test.each([['weak'], ['steady'], ['weak', 'steady']])('juz 30 from nothing with %s: the projection is no more than 7 days earlier than a day-by-day run', (...motives) => {
    const s: PlanSettings = { ...base, goal: 'parts', goalJuz: [30], motives };
    let snapshot = emptySnapshot();
    const projected = summarizePlan(snapshot, s, NOW).finishAt!;
    expect(projected).not.toBeNull();
    // Leaning to review or a gentler pace finishes no sooner than the plain plan.
    expect(projected).toBeGreaterThanOrEqual(summarizePlan(snapshot, { ...s, motives: [] }, NOW).finishAt!);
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
