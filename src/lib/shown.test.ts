import { juzRange } from '@/data/quran';
import type { ForecastDay } from '@/lib/forecast';
import { buildPlan, DEFAULT_SETTINGS, type PlanSettings, type Task } from '@/lib/plan';
import { dayLine, foldedLine, foldsDone, nextLine, type NothingInput, nothingToday, recitedDayCount, restWord, REVIEW_FROM_DAYS, showsGoalsRow, showsHistoryCount, showsLogSession, showsMemorizedRow, showsMemorizeNow, showsQuranActions, showsTimerNote, showsTomorrow, showsWeekAhead, showsWeekAheadRow, showsWeeklyReview, startLabel, SUMMARY_ROWS, timedKindOf, TIMER_NOTE, tomorrowLine } from '@/lib/shown';
import { emptySnapshot } from '@/lib/snapshot';
import { NOW, snapshotOf } from '@/lib/testing';

// NOW is Monday 16 November 2026; its week began on Sunday the 15th.
const TODAY = '2026-11-16';
const task = (kind: Task['kind'], more: Partial<Task> = {}): Task => ({ id: kind, kind, title: 'x', subtitle: '', ranges: [], noor: 0, minutes: 12, done: false, ...more });
const day = (key: string, tasks: Task[], rest = false): ForecastDay => ({ day: key, rest, tasks, minutes: tasks.reduce((n, t) => n + (t.minutes ?? 0), 0), skipped: [], returning: [] });

describe('what a new reciter is shown', () => {
  it('no weekly review until there is a week to look back on', () => {
    expect(showsWeeklyReview([], TODAY)).toBe(false);
    expect(showsWeeklyReview([{ day: TODAY }], TODAY)).toBe(false);
    expect(showsWeeklyReview([{ day: '2026-11-15' }, { day: TODAY }], TODAY)).toBe(false);
    // Three recited days this week, or anything in a week already over.
    expect(showsWeeklyReview([{ day: '2026-11-15' }, { day: TODAY }, { day: '2026-11-17' }], '2026-11-17')).toBe(true);
    expect(showsWeeklyReview([{ day: '2026-11-14' }], TODAY)).toBe(true);
    expect(REVIEW_FROM_DAYS).toBe(3);
  });

  it('counts recited days once each', () => {
    expect(recitedDayCount([{ day: TODAY }, { day: TODAY }, { day: '2026-11-15' }])).toBe(2);
    expect(showsHistoryCount([])).toBe(false);
    expect(showsHistoryCount([{ day: TODAY }])).toBe(true);
  });

  it('no Tomorrow card with nothing in it', () => {
    expect(showsTomorrow(undefined, true)).toBe(false);
    expect(showsTomorrow(day('2026-11-17', []), true)).toBe(false);
    expect(showsTomorrow(day('2026-11-17', [], true), false)).toBe(false);
    expect(showsTomorrow(day('2026-11-17', [], true), true)).toBe(true);
    expect(showsTomorrow(day('2026-11-17', [task('new')]), false)).toBe(true);
  });

  it('the week ahead needs a day ahead with something in it', () => {
    expect(showsWeekAhead([day(TODAY, [task('new')]), day('2026-11-17', [])])).toBe(false);
    expect(showsWeekAhead([day(TODAY, []), day('2026-11-17', []), day('2026-11-18', [task('old')])])).toBe(true);
    expect(showsWeekAheadRow(0, 0)).toBe(false);
    expect(showsWeekAheadRow(0, 1)).toBe(true);
    expect(showsWeekAheadRow(120, 0)).toBe(true);
    // Goals: everyone who memorizes (absent means memorizing), never a reader only.
    expect(showsGoalsRow(undefined)).toBe(true);
    expect(showsGoalsRow(true)).toBe(true);
    // The editor and the Quran tab's actions: for anyone who memorizes, from the first day; never for a reader.
    expect([showsMemorizedRow(undefined), showsMemorizedRow(true), showsMemorizedRow(false)]).toEqual([true, true, false]);
    expect([showsQuranActions(undefined), showsQuranActions(false)]).toEqual([true, false]);
    expect(showsGoalsRow(false)).toBe(false);
  });
});

describe('what comes next', () => {
  it('names the next thing due and its day', () => {
    const days = [day(TODAY, []), day('2026-11-17', []), day('2026-11-19', [task('old'), task('recent')])];
    expect(nextLine(days, TODAY)).toBe('Old review returns Thursday · 24 min');
    expect(nextLine([day(TODAY, []), day('2026-11-17', [task('new')])], TODAY)).toBe('New lines tomorrow · 12 min');
    expect(nextLine([day(TODAY, []), day('2026-11-17', [task('rescue')])], TODAY)).toBe('Rescue returns tomorrow · 12 min');
    expect(nextLine([day(TODAY, [task('old')]), day('2026-11-17', [])], TODAY)).toBeNull();
  });

  it('says tomorrow only when it knows', () => {
    expect(tomorrowLine(undefined)).toBeNull();
    expect(tomorrowLine(day('2026-11-17', []))).toBeNull();
    expect(tomorrowLine(day('2026-11-17', [], true))).toBe('Tomorrow is a rest day');
    expect(tomorrowLine(day('2026-11-17', [task('old')]))).toBe('Tomorrow: about 12 min');
  });

  it('a streak is safe only when there is one', () => {
    expect(restWord(0)).toBe('A day off');
    expect(restWord(4)).toBe('Streak safe');
  });
});

describe('a day with nothing in it', () => {
  const base: NothingInput = { settings: { goal: 'all', goalJuz: [] }, known: 0, learning: true, paused: false, asides: 0, canDoMore: false, canRead: true };

  it('says why, and offers what fits', () => {
    expect(nothingToday({ ...base, settings: { goal: 'keep', goalJuz: [] }, learning: false })).toEqual({ cause: 'empty', line: 'Nothing memorized yet', actions: ['add', 'plan'] });
    expect(nothingToday({ ...base, known: 500 }).cause).toBe('noLines');
    expect(nothingToday({ ...base, settings: { goal: 'parts', goalJuz: [] } })).toEqual({ cause: 'noGoal', line: 'No juz chosen yet', actions: ['plan', 'read'] });
    expect(nothingToday({ ...base, known: 500, asides: 2 })).toEqual({ cause: 'aside', line: 'The rest is set aside', actions: ['asides', 'read'] });
    expect(nothingToday({ ...base, known: 500, paused: true })).toEqual({ cause: 'held', line: 'New lines wait for review', actions: ['read', 'plan'] });
    expect(nothingToday({ ...base, settings: { goal: 'keep', goalJuz: [] }, known: 500, learning: false, canDoMore: true })).toEqual({ cause: 'kept', line: 'Nothing is due today', actions: ['more', 'read'] });
    expect(nothingToday({ ...base, settings: { goal: 'keep', goalJuz: [] }, known: 500, learning: false, canRead: false }).actions).toEqual(['goal', 'add']);
    // A session that can be started is always first.
    expect(nothingToday({ ...base, settings: { goal: 'keep', goalJuz: [] }, learning: false, canDoMore: true }).actions).toEqual(['more', 'add']);
    expect(nothingToday({ ...base, known: 500, canDoMore: true }).actions).toEqual(['more', 'plan']);
    expect(nothingToday({ ...base, known: 500, asides: 2, canDoMore: true }).actions).toEqual(['more', 'asides']);
    expect(nothingToday({ ...base, settings: { goal: 'parts', goalJuz: [] }, known: 500, canDoMore: true }).actions).toEqual(['more', 'plan']);
  });

  it('a lighter day says so, never that new lines do not fit or wait', () => {
    // Without the pause these read "No new lines fit today" and "New lines wait for review".
    expect(nothingToday({ ...base, known: 500, lighter: true })).toEqual({ cause: 'lighter', line: 'Lighter day · nothing due', actions: ['read', 'plan'] });
    expect(nothingToday({ ...base, known: 500, paused: true, lighter: true, canRead: false })).toEqual({ cause: 'lighter', line: 'Lighter day · nothing due', actions: ['plan'] });
    expect(nothingToday({ ...base, known: 500, asides: 2, lighter: true }).cause).toBe('lighter');
    // What is truer still comes first: nothing memorized, no juz chosen.
    expect(nothingToday({ ...base, settings: { goal: 'keep', goalJuz: [] }, learning: false, lighter: true }).cause).toBe('empty');
    expect(nothingToday({ ...base, settings: { goal: 'parts', goalJuz: [] }, lighter: true }).cause).toBe('noGoal');
  });

  it('never offers more than two actions', () => {
    for (const known of [0, 500])
      for (const learning of [true, false])
        for (const paused of [true, false])
          for (const asides of [0, 1])
            for (const goal of ['all', 'keep'] as const) {
              const out = nothingToday({ settings: { goal, goalJuz: [] }, known, learning, paused, asides, canDoMore: true, canRead: true });
              expect(out.actions.length).toBeGreaterThan(0);
              expect(out.actions.length).toBeLessThanOrEqual(2);
              expect(out.line.split(' ').length).toBeLessThanOrEqual(6);
            }
  });
});

describe('how a reciter can land on a day with nothing (the engine, through buildPlan)', () => {
  const settings = (more: Partial<PlanSettings>): PlanSettings => ({ ...DEFAULT_SETTINGS, ...more });

  it('a new learner always has new lines on an active day, at any minutes, in either direction', () => {
    for (const minutes of [5, 10, 15, 30, 60])
      for (const direction of ['end', 'start'] as const) {
        const plan = buildPlan(emptySnapshot(), settings({ minutes, direction }), NOW);
        expect(plan.map((t) => t.kind)).toEqual(['new']);
      }
    expect(buildPlan(emptySnapshot(), settings({ goal: 'parts', goalJuz: [30] }), NOW).map((t) => t.kind)).toEqual(['new']);
  });

  it('the legitimate empty days: keeping with nothing known, a goal with no juz chosen, and review just done', () => {
    expect(buildPlan(emptySnapshot(), settings({ goal: 'keep' }), NOW)).toEqual([]);
    expect(buildPlan(emptySnapshot(), settings({ goal: 'parts', goalJuz: [] }), NOW)).toEqual([]);
    // Marked in setup as known and reviewed today: nothing is due on day 0.
    const known = snapshotOf([{ ranges: [juzRange(30)], strength: 0.9, reviewedDaysAgo: 0 }]);
    expect(buildPlan(known, settings({ goal: 'keep' }), NOW)).toEqual([]);
  });
});

describe("Today's summary", () => {
  const row = (state: 'pending' | 'done' | 'skipped', minutes = 10) => ({ state, minutes });
  it('says the day in one line: minutes and tasks, then what is left; nothing once nothing is pending', () => {
    expect(dayLine([row('pending', 12), row('pending', 8.4)])).toBe('20 min · 2 tasks');
    expect(dayLine([row('pending', 0.2)])).toBe('1 min · 1 task');
    expect(dayLine([row('done', 12), row('pending', 8)])).toBe('8 of 20 min left');
    // Skipped work is not the day's any more.
    expect(dayLine([row('skipped', 30), row('pending', 8)])).toBe('8 min · 1 task');
    expect(dayLine([row('done'), row('skipped')])).toBeNull();
    expect(dayLine([])).toBeNull();
  });
  it('folds what is done and skipped only past SUMMARY_ROWS rows, never pending work', () => {
    const many = [row('pending'), row('pending'), row('pending'), row('done'), row('done'), row('skipped')];
    expect(many.length).toBeGreaterThan(SUMMARY_ROWS);
    expect(foldsDone(many)).toBe(true);
    expect(foldedLine(many)).toBe('2 done · 1 skipped');
    expect(foldsDone(many.slice(0, SUMMARY_ROWS))).toBe(false);
    expect(foldsDone([...Array(SUMMARY_ROWS + 1)].map(() => row('pending')))).toBe(false);
  });
  it('offers Memorize now with lines to learn, and Log a session to anyone doing hifz', () => {
    expect(showsMemorizeNow(true, { new: task('new') })).toBe(true);
    expect(showsMemorizeNow(true, { new: null, pendingNew: task('new') })).toBe(true);
    expect(showsMemorizeNow(true, { new: null, pendingNew: null })).toBe(false);
    expect(showsMemorizeNow(false, { new: task('new') })).toBe(false);
    expect(showsLogSession(true)).toBe(true);
    expect(showsLogSession(false)).toBe(false);
  });
});

describe('the recite timer', () => {
  it('is the primary, named for what it does, until the pace is the reciter’s own', () => {
    expect(startLabel(false)).toBe('Start timer');
    expect(startLabel(true)).toBe('Start');
  });

  it('says why timing helps after an untimed recitation, once a day, only while not sure', () => {
    const base = { timed: false, sure: false, notedOn: null, today: TODAY };
    expect(showsTimerNote(base)).toBe(true);
    expect(showsTimerNote({ ...base, notedOn: '2026-11-15' })).toBe(true);
    expect(showsTimerNote({ ...base, notedOn: TODAY })).toBe(false);
    expect(showsTimerNote({ ...base, timed: true })).toBe(false);
    expect(showsTimerNote({ ...base, sure: true })).toBe(false);
    expect(TIMER_NOTE).toBe('Timing helps the plan learn your pace.');
  });

  it('asks about the pace of the task’s own kind', () => {
    expect(timedKindOf(task('old'))).toBe('review');
    expect(timedKindOf(task('recent'))).toBe('review');
    expect(timedKindOf(task('rescue'))).toBe('review');
    expect(timedKindOf(task('new'))).toBe('fresh');
    expect(timedKindOf(task('new', { relearn: true }))).toBe('relearn');
  });
});
