import { juzRange, surahRange } from '@/data/quran';
import type { ForecastDay } from '@/lib/forecast';
import { buildPlan, DEFAULT_SETTINGS, type PlanSettings, type Task } from '@/lib/plan';
import { BY_HEART_HOW, daySpoken, minutesPill, NO_RECITATION, WEEKDAY_NAMES, beforeBeginning, companionLine, companionOfNew, beganOn, streakWords, chipWord, dayLine, dayShare, focusLine, type FocusInput, nearestJuz, surahToFinish, nextLine, type NothingInput, nothingToday, recitedDayCount, restWord, returnLine, REVIEW_FROM_DAYS, showsGoalsRow, showsLogSession, showsMemorizeNow, showsQuranActions, showsTimerNote, showsTomorrow, showsTrend, showsWeekAhead, showsWeeklyReview, showsWeekPanel, showsYouStats, bestStreakWord, thisWeek, timedKindOf, TIMER_NOTE, tomorrowLine, weekGlance } from '@/lib/shown';
import { calendarDaysBetween, dayKey, shiftDay } from '@/lib/strength';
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
  });

  it('no Tomorrow card with nothing in it', () => {
    expect(showsTomorrow(undefined, true)).toBe(false);
    expect(showsTomorrow(day('2026-11-17', []), true)).toBe(false);
    expect(showsTomorrow(day('2026-11-17', [], true), false)).toBe(false);
    expect(showsTomorrow(day('2026-11-17', [], true), true)).toBe(true);
    expect(showsTomorrow(day('2026-11-17', [task('new')]), false)).toBe(true);
    // Said once: not as a card when the page in view already has tomorrow's line (a rest day's).
    expect(showsTomorrow(day('2026-11-17', [task('new')]), true, true)).toBe(false);
  });

  it('the week ahead needs a day ahead with something in it', () => {
    expect(showsWeekAhead([day(TODAY, [task('new')]), day('2026-11-17', [])])).toBe(false);
    expect(showsWeekAhead([day(TODAY, []), day('2026-11-17', []), day('2026-11-18', [task('old')])])).toBe(true);
    // Goals: everyone who memorizes (absent means memorizing), never a reader only.
    expect(showsGoalsRow(undefined)).toBe(true);
    expect(showsGoalsRow(true)).toBe(true);
    // The Quran tab's actions: for anyone who memorizes, from the first day; never for a reader.
    expect([showsQuranActions(undefined), showsQuranActions(false)]).toEqual([true, false]);
    expect(showsGoalsRow(false)).toBe(false);
  });
});

describe('You on the first day', () => {
  it('shows no row of zeros, and the row once any figure is more than nothing', () => {
    expect(showsYouStats({ streak: 0, noor: 0, kept: 0 })).toBe(false);
    expect(showsYouStats({ streak: 1, noor: 0, kept: 0 })).toBe(true);
    expect(showsYouStats({ streak: 0, noor: 5, kept: 0 })).toBe(true);
    // Someone who knew sections before the app has a figure from the start.
    expect(showsYouStats({ streak: 0, noor: 0, kept: 12 })).toBe(true);
  });

  it('shows this week once anything is recited or read', () => {
    expect(showsWeekPanel([])).toBe(false);
    expect(showsWeekPanel([{ day: TODAY }])).toBe(true);
  });

  it('never says a best streak of 0 days', () => {
    expect(bestStreakWord(0)).toBe('Explore');
    expect(bestStreakWord(1)).toBe('1 day');
    expect(bestStreakWord(12)).toBe('12 days');
  });
});

describe('what comes next', () => {
  it('names the next thing due and its day', () => {
    const days = [day(TODAY, []), day('2026-11-17', []), day('2026-11-19', [task('old'), task('recent')])];
    expect(nextLine(days, TODAY)).toBe('Old review returns Thursday, 24 min');
    expect(nextLine([day(TODAY, []), day('2026-11-17', [task('new')])], TODAY)).toBe('New lines tomorrow, 12 min');
    expect(nextLine([day(TODAY, []), day('2026-11-17', [task('rescue')])], TODAY)).toBe('Rescue returns tomorrow, 12 min');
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
    expect(nothingToday({ ...base, known: 500, lighter: true })).toEqual({ cause: 'lighter', line: 'Nothing due on a lighter day', actions: ['read', 'plan'] });
    expect(nothingToday({ ...base, known: 500, paused: true, lighter: true, canRead: false })).toEqual({ cause: 'lighter', line: 'Nothing due on a lighter day', actions: ['plan'] });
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

describe("Today's day line and chips", () => {
  const row = (state: 'pending' | 'done' | 'skipped', minutes = 10) => ({ state, minutes });
  it('says the day in one line: tasks, minutes, and the tasks done', () => {
    expect(dayLine([row('pending', 12), row('pending', 8.4)])).toBe('2 tasks · 20 min');
    expect(dayLine([row('pending', 0.2)])).toBe('1 task · 1 min');
    // Once begun, how much is left.
    expect(dayLine([row('done', 18), row('pending', 11), row('pending', 8), row('pending', 5)])).toBe('1 of 4 done · 24 min left');
    expect(dayLine([row('done', 12), row('done', 8)])).toBe('All 2 done');
    expect(dayLine([row('done', 5), row('done', 5), row('pending', 20)])).toBe('2 of 3 done · 20 min left');
    // With a pill beside it, the count goes.
    expect(dayLine([row('done', 18), row('pending', 24)], true)).toBe('24 min left');
    // Skipped work is not the day's any more.
    expect(dayLine([row('skipped', 30), row('pending', 8)])).toBe('1 task · 8 min');
    expect(dayShare([row('done', 30), row('pending', 10), row('skipped', 50)])).toBe(0.75);
    expect(dayShare([row('skipped', 5)])).toBeNull();
    expect(dayLine([row('skipped')])).toBeNull();
    expect(dayLine([])).toBeNull();
  });
  it('names a chip by its kind and minutes', () => {
    expect(chipWord('Old review', row('pending', 11.4))).toBe('Old 11m');
    expect(chipWord('New ayahs', row('done', 0.3))).toBe('New 1m');
    expect(chipWord('Rescue', row('skipped', 4))).toBe('Rescue skipped');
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
  it('says why timing helps after an untimed recitation, once a day, only while not sure and timing is on', () => {
    const base = { timed: false, sure: false, notedOn: null, today: TODAY };
    expect(showsTimerNote(base)).toBe(true);
    expect(showsTimerNote({ ...base, notedOn: '2026-11-15' })).toBe(true);
    expect(showsTimerNote({ ...base, notedOn: TODAY })).toBe(false);
    expect(showsTimerNote({ ...base, timed: true })).toBe(false);
    expect(showsTimerNote({ ...base, sure: true })).toBe(false);
    expect(showsTimerNote({ ...base, timerOff: true })).toBe(false);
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

describe("Today's one line", () => {
  const base: FocusInput = { dayDone: false, rest: false, streak: 4, tomorrow: null, away: null, behind: 0, reviewTask: null, goal: null, finishing: null, nearest: null };

  it('the line, most useful first', () => {
    const all: FocusInput = { ...base, away: { reviewFirst: true }, behind: 3, reviewTask: 'old', goal: { id: 'g', title: 'Al-Kahf', status: 'on-track', by: '30 Nov' }, finishing: { title: "Al-Ma'arij", left: 12, task: 'new' }, nearest: { juz: 29, left: 2 } };
    expect(focusLine(all)).toMatchObject({ kind: 'away', text: 'Welcome back. Review first.', target: { to: 'task', id: 'old' } });
    expect(focusLine({ ...all, away: null })).toMatchObject({ kind: 'late', text: '3 sections slipping. Review first.', tone: 'coral' });
    expect(focusLine({ ...all, away: null, behind: 0 })).toMatchObject({ kind: 'goal', text: 'Al-Kahf by 30 Nov is on track', target: { to: 'goal', id: 'g' } });
    expect(focusLine({ ...all, away: null, behind: 0, goal: { id: 'g', title: 'Al-Kahf', status: 'behind', by: '30 Nov' } })).toMatchObject({ text: 'Al-Kahf by 30 Nov is behind', tone: 'coral' });
    expect(focusLine({ ...all, away: null, behind: 0, goal: null })).toMatchObject({ kind: 'finish', text: "12 ayahs left to finish Al-Ma'arij" });
    expect(focusLine({ ...base, nearest: { juz: 29, left: 2 } })).toMatchObject({ kind: 'progress', text: '2 sections from Juz 29 complete', target: { to: 'juz', juz: 29 } });
    expect(focusLine({ ...base, behind: 1 })?.text).toBe('1 section slipping. Review first.');
    expect(focusLine(base)).toBeNull();
  });

  it('a finished day and a rest day say tomorrow, and nothing without data', () => {
    expect(focusLine({ ...base, dayDone: true, behind: 3, tomorrow: 'Tomorrow: about 25 min' })).toMatchObject({ kind: 'tomorrow', text: 'Tomorrow: about 25 min', target: { to: 'week' } });
    expect(focusLine({ ...base, dayDone: true })).toBeNull();
    expect(focusLine({ ...base, rest: true, away: { reviewFirst: true }, tomorrow: 'Tomorrow: about 20 min' })).toMatchObject({ kind: 'tomorrow' });
    expect(focusLine({ ...base, rest: true })).toBeNull();
  });

  it('the surah being finished follows the begun rule, and the nearest juz is counted by juzCounts', () => {
    const maarij = surahRange(70);
    const half = { start: maarij.start, end: maarij.start + 34 };
    const snap = snapshotOf([{ ranges: [half], strength: 0.9, reviewedDaysAgo: 1, learnedDaysAgo: 3 }]);
    const task = { id: 'new', ranges: [{ start: half.end + 1, end: half.end + 4 }] };
    expect(surahToFinish(snap, task, 'juz')).toMatchObject({ left: maarij.end - half.end, task: 'new' });
    expect(surahToFinish(snap, { ...task, relearn: true }, 'juz')).toBeNull();
    // A surah not begun: nothing to finish.
    const kahf = surahRange(18);
    expect(surahToFinish(snap, { id: 'new', ranges: [{ start: kahf.start, end: kahf.start + 3 }] }, 'juz')).toBeNull();
    expect(nearestJuz(emptySnapshot())).toBeNull();
    const near = nearestJuz(snap);
    expect(near?.juz).toBe(29);
    expect(near!.left).toBeGreaterThan(0);
  });
});

describe("History's weekly chart", () => {
  it('shows only when a week in it has a recitation', () => {
    const empty = Array.from({ length: 10 }, () => ({ counts: [0, 0, 0, 0, 0] }));
    expect(showsTrend(empty)).toBe(false);
    expect(showsTrend([])).toBe(false);
    expect(showsTrend([...empty.slice(1), { counts: [0, 0, 0, 0, 1] }])).toBe(true);
  });
});

describe('a new reciter, by day', () => {
  it('counts no day before the first recitation as missed', () => {
    expect(beganOn([])).toBeNull();
    expect(beganOn([{ day: '2026-11-17' }, { day: '2026-11-15' }, { day: '2026-11-16' }])).toBe('2026-11-15');
    // Nothing recited yet: every day is before the beginning.
    expect(beforeBeginning('2026-11-16', null)).toBe(true);
    expect(beforeBeginning('2026-11-14', '2026-11-15')).toBe(true);
    expect(beforeBeginning('2026-11-15', '2026-11-15')).toBe(false);
    expect(beforeBeginning('2026-11-18', '2026-11-15')).toBe(false);
  });

  it('asks someone who never had a streak to start one, and only someone who lost one to begin again', () => {
    expect(streakWords(0, 0).title).toBe('Start your streak');
    expect(streakWords(0, 5).title).toBe('Begin again');
    expect(streakWords(3, 3).title).toBe('You stayed with it');
    expect(streakWords(12, 12).title).toBe('Keeping steady');
    expect(streakWords(40, 40).title).toBe('Steadfast');
  });
});

describe('By heart, empty', () => {
  it('says how to mark something, in the words of the button it names, in one short line', () => {
    const fs = jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string }>('fs');
    const juzScreen = fs.readFileSync(`${process.cwd()}/src/app/juz/[juz].tsx`, 'utf8');
    const named = BY_HEART_HOW.match(/“(.+)”/)?.[1];
    expect(named).toBe('I know it by heart');
    expect(juzScreen).toContain(`'${named}'`);
    expect(BY_HEART_HOW.split(' ').length).toBeLessThanOrEqual(12);
  });
});

describe('Hudhud’s line for the page in view (companionLine)', () => {
  test('each kind of work has its own words and pose', () => {
    expect(companionLine({ kind: 'old' }).pose).toBe('reciting');
    expect(companionLine({ kind: 'recent' }).pose).toBe('encourage');
    expect(companionLine({ kind: 'rescue' }).pose).toBe('determined');
    expect(companionLine({ kind: 'done' })).toEqual({ text: 'Alhamdulillah. Today is done.', pose: 'proud' });
    const texts = new Set((['old', 'recent', 'rescue', 'read', 'skipped', 'done'] as const).map((kind) => companionLine({ kind }).text));
    expect(texts.size).toBe(6);
  });

  test('new lines name the surah: beginning it, finishing it, or more of it; relearning never says new', () => {
    const nuh = surahRange(71);
    const fresh = emptySnapshot();
    expect(companionLine(companionOfNew(fresh, { ranges: [{ start: nuh.start, end: nuh.start + 4 }] })).text).toBe('Nooh begins today.');
    expect(companionLine(companionOfNew(fresh, { ranges: [{ start: nuh.start + 5, end: nuh.start + 9 }] })).text).toBe('More of Nooh today.');
    const most = snapshotOf([{ ranges: [{ start: nuh.start, end: nuh.end - 3 }], strength: 0.9, reviewedDaysAgo: 1 }]);
    expect(companionLine(companionOfNew(most, { ranges: [{ start: nuh.end - 2, end: nuh.end }] })).text).toBe('3 ayahs left of Nooh.');
    const relearn = companionLine(companionOfNew(fresh, { ranges: [{ start: nuh.start, end: nuh.start + 4 }], relearn: true }));
    expect(relearn.text).not.toMatch(/new|begin/i);
  });
});

describe('the weekly card’s figures (weekGlance)', () => {
  test('days of the planned days so far, the share rated Solid, and ayahs memorized this week', () => {
    const today = dayKey(NOW);
    const start = shiftDay(today, -new Date(NOW).getDay());
    const log = [
      { day: start, kind: 'old', rating: 'solid' },
      { day: start, kind: 'new', rating: 'shaky' },
      { day: today, kind: 'recent', rating: 'solid' },
      { day: today, kind: 'read', rating: 'solid' },
      { day: shiftDay(start, -1), kind: 'old', rating: 'weak' },
    ];
    const snapshot = snapshotOf([
      { ranges: [{ start: 1, end: 7 }], strength: 0.9, reviewedDaysAgo: 0, learnedDaysAgo: 0 },
      { ranges: [{ start: 8, end: 20 }], strength: 0.9, reviewedDaysAgo: 0, learnedDaysAgo: 30 },
    ]);
    const all = [true, true, true, true, true, true, true];
    const g = weekGlance(log, snapshot, today, all);
    expect(g.days).toBe(start === today ? 1 : 2);
    expect(g.planned).toBe(calendarDaysBetween(new Date(`${start}T12:00`).getTime(), NOW) + 1);
    expect(g.solidShare).toBeCloseTo(2 / 3);
    expect(g.ayahs).toBe(7);
    expect(weekGlance([], snapshot, today, all).solidShare).toBeNull();
  });
});

describe('You: this week', () => {
  test('Monday to Sunday around today, recited days checked (reading too), the days ahead marked', () => {
    const { days, active } = thisWeek([{ day: '2026-11-15' }, { day: '2026-11-16' }, { day: '2026-11-16' }, { day: '2026-11-17' }], '2026-11-17');
    expect(days.map((d) => d.day)).toEqual(['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22']);
    expect(days.map((d) => d.letter).join('')).toBe('MTWTFSS');
    expect(days.filter((d) => d.recited).map((d) => d.day)).toEqual(['2026-11-16', '2026-11-17']);
    expect(days.find((d) => d.today)?.day).toBe('2026-11-17');
    expect(days.filter((d) => d.ahead)).toHaveLength(5);
    // Sunday the 15th belongs to the week before.
    expect(active).toBe(2);
    // A Sunday is its week's last day.
    expect(thisWeek([], '2026-11-22').days[0].day).toBe('2026-11-16');
  });

  test('nothing recited: seven open days', () => {
    expect(thisWeek([], TODAY).active).toBe(0);
  });
});

describe('day words for calendars', () => {
  it('speaks a day key as a weekday and date, never the ISO key', () => {
    const spoken = daySpoken('2026-12-01');
    expect(spoken.startsWith('Tuesday, ')).toBe(true);
    expect(spoken).not.toContain('2026-12-01');
    expect(WEEKDAY_NAMES).toHaveLength(7);
  });
  it('names a day with nothing recited neutrally', () => {
    expect(NO_RECITATION.toLowerCase()).not.toContain('miss');
  });
});

describe("Today's minutes pill (minutesPill)", () => {
  it('shows nothing while the plan is not overloaded', () => {
    expect(minutesPill({ overloaded: false, neededMinutes: 40, behind: 0 }, 30)).toBeNull();
  });
  it('names the minutes only when they are more than the day has', () => {
    const pill = minutesPill({ overloaded: true, neededMinutes: 40, behind: 3 }, 30)!;
    expect(pill.text).toBe('Needs 40 min');
    expect(pill.sheet).toBe('About 40 keeps everything.');
    expect(minutesPill({ overloaded: true, neededMinutes: 40, behind: 0, targetMissed: true }, 30)!.sheet).toBe('About 40 meets your date.');
  });
  it('says catching up when only a late backlog keeps it overloaded (audit M1)', () => {
    for (const needed of [20, 30]) {
      const pill = minutesPill({ overloaded: true, neededMinutes: needed, behind: 12 }, 30)!;
      expect(pill.text).toBe('Catching up');
      expect(pill.text).not.toMatch(/\d/);
      expect(pill.sheet).not.toMatch(/\d/);
    }
  });
  it('keeps the copy short', () => {
    for (const pill of [minutesPill({ overloaded: true, neededMinutes: 45, behind: 1 }, 30)!, minutesPill({ overloaded: true, neededMinutes: 30, behind: 1 }, 30)!]) {
      expect(pill.text.split(' ').length).toBeLessThanOrEqual(3);
      expect(pill.sheet.split(' ').length).toBeLessThanOrEqual(10);
    }
  });
});

describe('when a passage returns', () => {
  const today = dayKey(NOW);
  const at = (start: number, end: number, dueDay: string, byHeart?: true) => ({ range: { start, end }, dueDay, ...(byHeart ? { byHeart } : {}) });
  it('names the earliest day among what was recited', () => {
    const outlook = [at(1, 7, shiftDay(today, 9)), at(8, 20, shiftDay(today, 3)), at(21, 30, shiftDay(today, 1))];
    expect(returnLine(outlook, [{ start: 5, end: 12 }], today)).toMatch(/^Back around \w+\.$/);
    expect(returnLine(outlook, [{ start: 1, end: 7 }], today)).toMatch(/^Back around \d+ \w+|^Back around \w+ \d+/);
    expect(returnLine(outlook, [{ start: 1, end: 30 }], today)).toBe('Back tomorrow.');
  });
  it('promises no day for what is due now, by heart or never reviewed', () => {
    expect(returnLine([at(1, 7, today)], [{ start: 1, end: 7 }], today)).toBeNull();
    expect(returnLine([at(1, 7, shiftDay(today, -4))], [{ start: 1, end: 7 }], today)).toBeNull();
    expect(returnLine([at(1, 7, shiftDay(today, 200), true)], [{ start: 1, end: 7 }], today)).toBeNull();
    expect(returnLine([at(1, 7, '')], [{ start: 1, end: 7 }], today)).toBeNull();
    expect(returnLine([at(1, 7, shiftDay(today, 3))], [{ start: 8, end: 9 }], today)).toBeNull();
  });
});
