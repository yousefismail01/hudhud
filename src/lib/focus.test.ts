/**
 * The focus dial (lib/focus): Balanced is the plain plan, New first and Keep it
 * strong move new lines, review and the cycle the way they say, every figure
 * agrees, moving the dial never makes a day explode, and the floor holds.
 */
import { AYAH_LINES, juzRange, passageOfAyah, passageRange, surahRange, TOTAL_AYAHS } from '@/data/quran';
import { afterDay } from '@/lib/forecast';
import {
  FOCUSES,
  focusLevers,
  focusOf,
  KEEP_OLD_BOOST,
  KEEP_REVIEW_SHARE,
  migrateFocus,
  NEW_CYCLE_MAX,
  NEW_CYCLE_MIN,
  NEW_FOCUS_NEW_SHARE,
  NEW_WAIT_MAX_DAYS,
  planLevers,
  stepFocus,
  type Focus,
} from '@/lib/focus';
import {
  anythingToLearn,
  buildPlan,
  cycleOn,
  dayAllowance,
  deadlineDays,
  DEFAULT_SETTINGS,
  FLOOR_RECENT_DAYS,
  focusOffered,
  isDueOn,
  passageOutlook,
  type PlanSettings,
  planStatus,
  rampFloor,
  summarizePlan,
  type Task,
  withFocus,
} from '@/lib/plan';
import { emptySnapshot, type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween, DAY_MS, dayKey, shiftDay } from '@/lib/strength';
import { juz, NOW, rowsFor, snapshotOf } from '@/lib/testing';
import { mixedStart, noonOf, simulate } from '@/lib/testing-sim';
import { whyOf } from '@/lib/why';

const minutesOf = (tasks: Task[], pick: (t: Task) => boolean = () => true) => tasks.filter(pick).reduce((s, t) => s + (t.minutes ?? 0), 0);
const isReview = (t: Task) => t.kind !== 'new';
const idsOf = (ranges: { start: number; end: number }[]) => ranges.flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, i) => start + i));

/** A small (juz 30, about 23 pages), a mid-size (five juz) and a large memorizer (fifteen juz), each still learning. */
const RECITERS: Record<string, { start: () => Snapshot; minutes: number }> = {
  small: { start: () => mixedStart(30, 30), minutes: 30 },
  mid: { start: () => mixedStart(26, 30), minutes: 30 },
  large: { start: () => mixedStart(16, 30), minutes: 60 },
};

describe('the levers', () => {
  test('balanced, and a focus not offered, are the plain plan', () => {
    expect(focusLevers('balanced', true)).toEqual(focusLevers('new', false));
    expect(focusLevers('keep', false)).toEqual(focusLevers('balanced', true));
    expect(focusLevers('balanced', true)).toMatchObject({ cycleShare: 0.5, cycleMin: 7, cycleMax: 30, oldBoost: 1 });
  });

  test('new first and keep it strong move their levers the way they say', () => {
    const n = focusLevers('new', true);
    const k = focusLevers('keep', true);
    expect(1 - n.cycleShare).toBeCloseTo(NEW_FOCUS_NEW_SHARE);
    expect(NEW_FOCUS_NEW_SHARE).toBeCloseTo(0.65);
    expect(n.cycleMin).toBe(NEW_CYCLE_MIN);
    expect(n.cycleMax).toBe(NEW_CYCLE_MAX);
    // Nothing standard waits past 45 days, its slack included.
    expect(deadlineDays('standard', n.standardMax)).toBe(NEW_WAIT_MAX_DAYS);
    expect(k.cycleShare).toBe(KEEP_REVIEW_SHARE);
    expect(k.oldBoost).toBe(KEEP_OLD_BOOST);
    expect(k.cycleMax).toBeLessThanOrEqual(30);
  });

  test('the motives combine with the dial in one set', () => {
    expect(planLevers({ focus: 'new', motives: ['weak', 'steady'] }, true)).toMatchObject({ focus: 'new', flexShare: 0.65, repairFrom: 0.5, newShare: 0.85 });
    expect(planLevers({ motives: [] }, true)).toMatchObject({ focus: 'balanced', flexShare: 0.5, repairFrom: null, newShare: 1 });
  });

  test('focusOf and stepFocus', () => {
    expect(focusOf({})).toBe('balanced');
    expect(focusOf({ focus: 'nonsense' })).toBe('balanced');
    expect(focusOf({ focus: 'keep' })).toBe('keep');
    expect(FOCUSES).toEqual(['new', 'balanced', 'keep']);
    expect(stepFocus('new', 'keep')).toBe('balanced');
    expect(stepFocus('balanced', 'keep')).toBe('keep');
    expect(stepFocus('keep', 'keep')).toBeNull();
    expect(stepFocus('keep', 'new')).toBe('balanced');
    expect(stepFocus('new', 'new')).toBeNull();
  });
});

describe('"Stop forgetting old parts" became Keep it strong', () => {
  test('saved motives with forgetting read as focus keep, the rest kept', () => {
    expect(migrateFocus({ motives: ['habit', 'forgetting', 'prayer'] })).toEqual({ motives: ['habit', 'prayer'], focus: 'keep' });
    // A focus already chosen wins; forgetting still leaves the motives.
    expect(migrateFocus({ motives: ['forgetting'], focus: 'new' })).toEqual({ motives: [], focus: 'new' });
    expect(migrateFocus({ motives: ['forgetting'], focus: 7 })).toEqual({ motives: [], focus: 'keep' });
  });

  test('anything else is left alone, tolerantly', () => {
    const plain = { motives: ['habit'] };
    expect(migrateFocus(plain)).toBe(plain);
    expect(migrateFocus({ motives: 'forgetting' })).toEqual({ motives: 'forgetting' });
    expect(migrateFocus({ motives: null, focus: 'keep' })).toEqual({ motives: null, focus: 'keep' });
    // An unreadable focus is dropped, so it reads as never chosen.
    expect(migrateFocus({ motives: [], focus: 'loud' })).toEqual({ motives: [] });
  });
});

describe('balanced is the plain plan', () => {
  test.each(Object.keys(RECITERS))('%s: the day, the outlook and the summary are the same with focus balanced as with none', (name) => {
    const { start, minutes } = RECITERS[name];
    const snapshot = start();
    const plain: PlanSettings = { ...DEFAULT_SETTINGS, minutes };
    const balanced: PlanSettings = { ...plain, focus: 'balanced' };
    expect(buildPlan(snapshot, balanced, NOW)).toEqual(buildPlan(snapshot, plain, NOW));
    expect(passageOutlook(snapshot, balanced, NOW)).toEqual(passageOutlook(snapshot, plain, NOW));
    expect(summarizePlan(snapshot, balanced, NOW)).toEqual(summarizePlan(snapshot, plain, NOW));
  });

  test('choosing balanced first time moves nothing: no ramp', () => {
    const snapshot = mixedStart(26, 30);
    expect(withFocus(snapshot, DEFAULT_SETTINGS, 'balanced', NOW)).toEqual({ ...DEFAULT_SETTINGS, focus: 'balanced' });
  });
});

describe('beginners: below half a juz the dial is not offered and changes nothing', () => {
  // Three short surahs (a few pages) and a reciter only keeping what they know.
  const small = () => snapshotOf([{ ranges: [surahRange(112), surahRange(113), surahRange(114), surahRange(67)], strength: 0.6, reviewedDaysAgo: 20 }]);

  test('not offered below SLOW_FROM_PAGES, nor for keeping or reading only', () => {
    expect(focusOffered(small(), DEFAULT_SETTINGS, NOW)).toBe(false);
    expect(focusOffered(emptySnapshot(), DEFAULT_SETTINGS, NOW)).toBe(false);
    expect(focusOffered(mixedStart(30, 30), DEFAULT_SETTINGS, NOW)).toBe(true);
    expect(focusOffered(mixedStart(30, 30), { ...DEFAULT_SETTINGS, goal: 'keep' }, NOW)).toBe(false);
    expect(focusOffered(mixedStart(30, 30), { ...DEFAULT_SETTINGS, hifz: false }, NOW)).toBe(false);
  });

  test.each(['new', 'keep'] as Focus[])('%s builds the plain plan for a beginner and for a keep-only reciter', (focus) => {
    expect(buildPlan(small(), { ...DEFAULT_SETTINGS, focus }, NOW)).toEqual(buildPlan(small(), DEFAULT_SETTINGS, NOW));
    const keeping: PlanSettings = { ...DEFAULT_SETTINGS, goal: 'keep', minutes: 45 };
    expect(buildPlan(mixedStart(26, 30), { ...keeping, focus }, NOW)).toEqual(buildPlan(mixedStart(26, 30), keeping, NOW));
  });
});

type Run = { lines: number; reviewShare: number; cycle: number; over: number };

/** Sixty days as the store runs them, mixed ratings: new lines a day, review's share of the planned minutes, the mean cycle. */
function sixty(start: Snapshot, settings: PlanSettings, days = 60): Run {
  let review = 0;
  let total = 0;
  let cycles = 0;
  let over = 0;
  const { snapshot } = simulate({
    start,
    settings,
    days,
    pattern: 'mixed',
    onDay: (d) => {
      review += minutesOf(d.plan, isReview);
      total += minutesOf(d.plan);
      cycles += cycleOn(d.before, settings, d.time, d.agenda);
      if (minutesOf(d.plan) - settings.minutes > dayAllowance(settings.minutes) + 1e-9 && !d.plan.some((t) => t.longAyah)) over++;
    },
  });
  let lines = 0;
  for (let id = 1; id <= TOTAL_AYAHS; id++) if (snapshot.state[id] === AyahState.Memorized && start.state[id] !== AyahState.Memorized) lines += AYAH_LINES[id];
  return { lines: lines / days, reviewShare: review / total, cycle: cycles / days, over };
}

describe('each focus moves what it claims, over 60 days', () => {
  const figures: string[] = [];
  afterAll(() => console.log(`Focus over 60 days, mixed ratings:\n${figures.join('\n')}`));

  test.each(Object.keys(RECITERS))('%s', (name) => {
    const { start, minutes } = RECITERS[name];
    const base: PlanSettings = { ...DEFAULT_SETTINGS, minutes };
    const runs = Object.fromEntries(FOCUSES.map((focus) => [focus, sixty(start(), { ...base, focus })])) as Record<Focus, Run>;
    const f = (r: Run) => `${r.lines.toFixed(1)} new lines a day, review ${Math.round(r.reviewShare * 100)}%, cycle ${r.cycle.toFixed(1)} days`;
    for (const focus of FOCUSES) figures.push(`${name} at ${minutes} min, ${focus}: ${f(runs[focus])}`);
    // New first: more new lines, a smaller share for review, a longer cycle.
    expect(runs.new.lines).toBeGreaterThan(runs.balanced.lines);
    expect(runs.new.reviewShare).toBeLessThan(runs.balanced.reviewShare);
    expect(runs.new.cycle).toBeGreaterThan(runs.balanced.cycle);
    // Keep it strong: fewer new lines, a larger share for review, a cycle no longer.
    expect(runs.keep.lines).toBeLessThan(runs.balanced.lines);
    expect(runs.keep.reviewShare).toBeGreaterThan(runs.balanced.reviewShare);
    expect(runs.keep.cycle).toBeLessThanOrEqual(runs.balanced.cycle);
    // And no day over its budget under any of them.
    for (const focus of FOCUSES) expect(runs[focus].over).toBe(0);
  });
});

describe('New first holds standard material to 45 days', () => {
  test.each(Object.keys(RECITERS))('%s: no standard passage is given longer than 45 days, its deadline included', (name) => {
    const { start, minutes } = RECITERS[name];
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: Math.max(5, minutes / 3), focus: 'new' };
    let checked = 0;
    simulate({
      start: start(),
      settings,
      days: 40,
      pattern: 'solid',
      onDay: (d) => {
        for (const o of d.outlook.values()) {
          if (o.tier !== 'standard') continue;
          checked++;
          expect(o.intervalDays).toBeLessThanOrEqual(NEW_CYCLE_MAX);
          expect(deadlineDays(o.tier, o.intervalDays)).toBeLessThanOrEqual(NEW_WAIT_MAX_DAYS);
        }
      },
    });
    expect(checked).toBeGreaterThan(0);
  });
});

describe('every figure uses the same adjusted cycle', () => {
  test.each(FOCUSES)('%s: the summary, the status and the outlook agree with the day', (focus) => {
    const snapshot = mixedStart(26, 30);
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30, focus, targetAt: NOW + 365 * DAY_MS };
    const summary = summarizePlan(snapshot, settings, NOW);
    const status = planStatus(snapshot, settings, NOW);
    expect(summary.cycle).toBe(cycleOn(snapshot, settings, NOW));
    if (summary.neededMinutes !== null) expect(status.neededMinutes).toBe(summary.neededMinutes);
    expect(status.finishAt).toBe(summary.finishAt);
    expect(status.targetMissed).toBe(summary.targetMissed);
    // Deadlines and lateness are read from the same intervals the day was planned with.
    const late = passageOutlook(snapshot, settings, NOW).filter((o) => {
      const { start, end } = passageRange(o.passage);
      let oldest = 0;
      for (let id = start; id <= end; id++) if (snapshot.state[id] === AyahState.Memorized && snapshot.reviewedAt[id] && (!oldest || snapshot.reviewedAt[id] < oldest)) oldest = snapshot.reviewedAt[id];
      return o.tier !== 'recent' && oldest && calendarDaysBetween(oldest, NOW) > deadlineDays(o.tier, o.intervalDays);
    }).length;
    expect(status.behind).toBe(late);
  });

  test('new first finishes sooner, keep it strong later, than balanced', () => {
    const snapshot = mixedStart(26, 30);
    const at = (focus: Focus) => summarizePlan(snapshot, { ...DEFAULT_SETTINGS, minutes: 30, focus }, NOW).finishAt!;
    expect(at('new')).toBeLessThan(at('balanced'));
    expect(at('keep')).toBeGreaterThan(at('balanced'));
  });

  test.each(FOCUSES)('%s: juz 28 learned beside juz 29–30: the projection is no more than 7 days earlier than a day-by-day run', (focus) => {
    const s: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30, goal: 'parts', goalJuz: [28, 29, 30], focus };
    let snapshot = snapshotOf([{ ranges: [juz(29), juz(30)], strength: 0.9, reviewedDaysAgo: 5 }]);
    const projected = summarizePlan(snapshot, s, NOW).finishAt!;
    expect(projected).not.toBeNull();
    let key = dayKey(NOW);
    let simulated = 0;
    for (let day = 0; day < 500 && !simulated; day++) {
      const time = noonOf(key);
      snapshot = afterDay(snapshot, s, buildPlan(snapshot, s, time), time);
      key = shiftDay(key, 1);
      if (!anythingToLearn(snapshot, s, null)) simulated = noonOf(key);
    }
    expect(simulated).toBeGreaterThan(0);
    expect(projected).toBeGreaterThanOrEqual(simulated - 7 * DAY_MS);
  });
});

describe('moving the dial never makes a day explode', () => {
  const SWITCHES: [Focus, Focus][] = [
    ['balanced', 'keep'],
    ['keep', 'balanced'],
    ['balanced', 'new'],
    ['new', 'balanced'],
    ['new', 'keep'],
    ['keep', 'new'],
  ];
  const cases = Object.keys(RECITERS).flatMap((name) => SWITCHES.map(([a, b]): [string, Focus, Focus] => [name, a, b]));

  test.each(cases)('%s, %s to %s: the days after are on budget, nothing new is late, new work is not held', (name, from, to) => {
    const { start, minutes } = RECITERS[name];
    const before: PlanSettings = { ...DEFAULT_SETTINGS, minutes, focus: from };
    // Forty days under the first focus, every recitation solid, so the switch meets a settled plan.
    const warm = simulate({ start: start(), settings: before, days: 40, pattern: 'solid' });
    const at = NOW + 40 * DAY_MS;
    const after = withFocus(warm.snapshot, before, to, at, warm.agenda);
    // A shorter cycle is phased in from today's; a longer one applies at once.
    expect(after.cycleFrom).toEqual({ cycle: cycleOn(warm.snapshot, before, at, warm.agenda), day: dayKey(at) });
    expect(cycleOn(warm.snapshot, after, at, warm.agenda)).toBeGreaterThanOrEqual(Math.min(cycleOn(warm.snapshot, before, at, warm.agenda), cycleOn(warm.snapshot, { ...after, cycleFrom: undefined }, at, warm.agenda)));
    const days = (settings: PlanSettings) => {
      const out: { minutes: number; held: boolean; behind: number; leftBehind: number; newMinutes: number }[] = [];
      simulate({
        start: warm.snapshot,
        agenda: warm.agenda,
        settings,
        days: 7,
        now: at,
        pattern: 'solid',
        onDay: (d) => {
          // Passages past their deadline that the day does not read: late beyond the day it is planned.
          const read = new Set(d.plan.filter(isReview).flatMap((t) => idsOf(t.ranges)));
          let leftBehind = 0;
          for (const o of d.outlook.values()) {
            if (o.tier === 'recent' || o.byHeart) continue;
            const ids = idsOf([o.range]).filter((id) => d.before.state[id] === AyahState.Memorized);
            if (!ids.length || ids.every((id) => read.has(id))) continue;
            if (calendarDaysBetween(Math.min(...ids.map((id) => d.before.reviewedAt[id])), d.time) > deadlineDays(o.tier, o.intervalDays)) leftBehind++;
          }
          out.push({
            minutes: minutesOf(d.plan),
            held: d.plan.some((t) => t.holdsNew),
            behind: planStatus(d.before, settings, d.time, d.agenda).behind,
            leftBehind,
            newMinutes: minutesOf(d.plan, (t) => t.kind === 'new'),
          });
        },
      });
      return out;
    };
    const stay = days(before);
    const moved = days(after);
    for (const [i, d] of moved.entries()) {
      expect(d.minutes - minutes).toBeLessThanOrEqual(dayAllowance(minutes) + 1e-9);
      // Nothing becomes late for the move: no more passages behind than without it, a day's noise aside;
      // and where more are behind, the day reads them (late by the day it is planned, not left waiting).
      // (Only the count was compared once. It passed while the plan without the move happened to be as far
      // behind on the same day; once the first days' late material was paid in full (walk.test), the plan
      // without the move was never behind, and the moved plan's two passages a day late, read that day, showed.)
      if (d.behind > stay[i].behind + 1) expect(d.leftBehind).toBeLessThanOrEqual(stay[i].leftBehind + 1);
      if (d.held) expect(stay[i].held).toBe(true);
    }
    // The day after the move still has new work wherever the plan had it before.
    if (stay[1].newMinutes > 0) expect(moved[1].newMinutes).toBeGreaterThan(0);
  });

  test('a shorter cycle comes down a quarter of a day a day, to the new focus', () => {
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, focus: 'keep', cycleFrom: { cycle: 30, day: dayKey(NOW) } };
    expect(rampFloor(settings, NOW)).toBe(30);
    expect(rampFloor(settings, NOW + 4 * DAY_MS)).toBe(29);
    expect(rampFloor(settings, NOW + 40 * DAY_MS)).toBe(20);
    expect(rampFloor({ cycleFrom: { cycle: Number.NaN, day: 'x' } } as never, NOW)).toBe(0);
    expect(rampFloor(DEFAULT_SETTINGS, NOW)).toBe(0);
  });
});

describe('the floor, under New first at tight budgets', () => {
  test.each([5, 10, 15])('%i minutes: lines learned in the last three days are reviewed every day', (minutes) => {
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes, focus: 'new' };
    let checked = 0;
    simulate({
      start: mixedStart(29, 30),
      settings,
      days: 30,
      pattern: 'solid',
      onDay: (d) => {
        const asked = new Set(idsOf(d.plan.filter(isReview).flatMap((t) => t.ranges)));
        for (let id = 1; id <= TOTAL_AYAHS; id++) {
          const at = d.before.memorizedAt[id];
          if (d.before.state[id] !== AyahState.Memorized || !at) continue;
          const ago = calendarDaysBetween(at, d.time);
          if (ago < 1 || ago > FLOOR_RECENT_DAYS) continue;
          checked++;
          expect(asked.has(id)).toBe(true);
        }
      },
    });
    expect(checked).toBeGreaterThan(0);
  });

  test.each([5, 10, 15])('%i minutes: forgotten lines are relearned before any new ones', (minutes) => {
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes, focus: 'new' };
    const base = mixedStart(28, 30);
    // A forgotten surah inside what is known: Memorizing, waiting to be relearned.
    const forgotten = withRows(
      base,
      rowsFor([surahRange(78)], { state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW }),
    );
    expect(focusOffered(forgotten, settings, NOW)).toBe(true);
    const plan = buildPlan(forgotten, settings, NOW);
    const fresh = plan.find((t) => t.kind === 'new');
    if (fresh) {
      expect(fresh.relearn).toBe(true);
      const first = fresh.ranges[0].start;
      expect(first).toBeGreaterThanOrEqual(surahRange(78).start);
      expect(first).toBeLessThanOrEqual(surahRange(78).end);
    }
  });

  test.each([5, 10, 15])('%i minutes: due repair is never left waiting while new work is given', (minutes) => {
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes, focus: 'new' };
    // Juz 30 known, with two of its surahs shaky (below the repair line) and due; at 15 minutes, juz 29 too.
    const start = () =>
      snapshotOf([
        { ranges: minutes >= 15 ? [juzRange(29), juzRange(30)] : [juzRange(30)], strength: 0.9, reviewedDaysAgo: 4 },
        { ranges: [surahRange(78), surahRange(79)], strength: 0.55, reviewedDaysAgo: 18 },
      ]);
    let checkedDays = 0;
    let flagged = 0;
    simulate({
      start: start(),
      settings,
      days: 20,
      pattern: 'solid',
      onDay: (d) => {
        const asked = new Set(idsOf(d.plan.filter(isReview).flatMap((t) => t.ranges)));
        // The first day: the shaky surahs are due and begun (all of them, where the day holds them), before any new line.
        if (d.day === 0) {
          expect(asked.has(surahRange(78).start)).toBe(true);
          if (minutes >= 15) for (const id of idsOf([surahRange(78), surahRange(79)])) expect(asked.has(id)).toBe(true);
          else expect(d.plan.some((t) => t.kind === 'new')).toBe(false);
        }
        const old = d.plan.find((t) => t.kind === 'old');
        if (old?.repairFirst) {
          flagged++;
          // The floor won, and the reason says so in a few words.
          expect(whyOf(old, d.before, settings, d.time, [], d.agenda).short).toBe('Repair comes first');
        }
        if (!d.plan.some((t) => t.kind === 'new')) return;
        for (const o of d.outlook.values()) {
          if (o.tier !== 'repair' || !o.dueDay || !isDueOn(o.dueDay, d.time)) continue;
          const { start: s, end } = passageRange(o.passage);
          const waiting: number[] = [];
          for (let id = s; id <= end; id++) {
            if (d.before.state[id] !== AyahState.Memorized) continue;
            // Recited within half its interval: not asked for again yet (FRESH_SHARE).
            if (d.before.reviewedAt[id] && calendarDaysBetween(d.before.reviewedAt[id], d.time) < Math.floor(o.intervalDays / 2)) continue;
            waiting.push(id);
          }
          if (!waiting.length) continue;
          checkedDays++;
          expect(waiting.some((id) => asked.has(id))).toBe(true);
        }
      },
    });
    // At 5 minutes the walk alone would not reach them: the floor pays them first and says so.
    if (minutes === 5) expect(flagged).toBeGreaterThan(0);
    // At 15 there is room for new lines beside them, and every such day was checked.
    if (minutes === 15) expect(checkedDays).toBeGreaterThan(0);
  });
});

describe('the passages counted', () => {
  test('juz 30 is past the beginner line, three short surahs are not', () => {
    // The dial's threshold is the repair-slowing one (SLOW_FROM_PAGES, 10 fifteen-line units).
    let lines = 0;
    for (let id = juzRange(30).start; id <= juzRange(30).end; id++) lines += AYAH_LINES[id];
    expect(lines / 15).toBeGreaterThan(10);
    expect(passageOfAyah(juzRange(30).start)).toBeGreaterThan(0);
  });
});
