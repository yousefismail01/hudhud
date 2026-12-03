import { adoptLabel, aheadWord, countLine, fixLabel, fixLine, fixOf, goalDay, goalFact, goalFor, goalOfTask, goalRowSpoken, goalRowWord, goalShort, goalsRowDetail, moveDays, paceLine, planGoalValue, prefillOf, previewGoal, sheetMessage, shortDay, standingLine, stepLine, suggestedDays, weekGoalLines } from '@/lib/goal-words';
import { addGoal, type DatedGoal, type GoalOutlook, MAX_GOALS } from '@/lib/goals';
import { DEFAULT_SETTINGS, NO_AGENDA, planStatus } from '@/lib/plan';
import { emptySnapshot } from '@/lib/snapshot';
import { dayKey, shiftDay } from '@/lib/strength';
import { juz, NOW, snapshotOf } from '@/lib/testing';

const TODAY = dayKey(NOW);
const known = snapshotOf([{ ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 2 }]);
const settings = { ...DEFAULT_SETTINGS, minutes: 30 };

const outlook = (over: Partial<GoalOutlook>): GoalOutlook => ({
  goal: { id: 'g1', target: { unit: 'surah', n: 18 }, by: shiftDay(TODAY, 21), from: TODAY },
  title: 'Al-Kahf',
  status: 'on-track',
  landsOn: shiftDay(TODAY, 20),
  daysLeft: 21,
  count: { kept: 3, total: 12 },
  canMeet: false,
  ...over,
});

describe('previewGoal', () => {
  it('is exactly how planStatus shows the goal once saved', () => {
    const by = shiftDay(TODAY, 60);
    const preview = previewGoal(known, settings, NOW, NO_AGENDA, { add: { unit: 'surah', n: 18 }, by });
    const goals = addGoal(undefined, { unit: 'surah', n: 18 }, by, known, TODAY)!;
    const saved = planStatus(known, settings, NOW, { ...NO_AGENDA, goals });
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.outlook).toEqual(saved.goals[0]);
    expect(preview.neededMinutes).toBe(saved.neededMinutes);
  });

  it('a near day is behind, a far one on track, for the same goal', () => {
    const near = previewGoal(known, settings, NOW, NO_AGENDA, { add: { unit: 'juz', n: 29 }, by: shiftDay(TODAY, 7) });
    const far = previewGoal(known, settings, NOW, NO_AGENDA, { add: { unit: 'juz', n: 29 }, by: shiftDay(TODAY, 365) });
    expect(near.ok && near.outlook.status).toBe('behind');
    expect(far.ok && far.outlook.status).toBe('on-track');
  });

  it('says why a goal cannot be added', () => {
    const goals = addGoal(undefined, { unit: 'surah', n: 18 }, shiftDay(TODAY, 30), known, TODAY)!;
    const again = previewGoal(known, settings, NOW, { ...NO_AGENDA, goals }, { add: { unit: 'surah', n: 18 }, by: shiftDay(TODAY, 40) });
    expect(again).toEqual({ ok: false, refusal: 'That goal is already set.' });
    let full: DatedGoal[] = [];
    for (let n = 1; n <= MAX_GOALS; n++) full = addGoal(full, { unit: 'juz', n }, shiftDay(TODAY, 30 + n), emptySnapshot(), TODAY)!;
    const eleventh = previewGoal(emptySnapshot(), settings, NOW, { ...NO_AGENDA, goals: full }, { add: { unit: 'surah', n: 18 }, by: shiftDay(TODAY, 40) });
    expect(eleventh.ok).toBe(false);
  });

  it('previews a moved day, and the same day unchanged', () => {
    const goals = addGoal(undefined, { unit: 'juz', n: 29 }, shiftDay(TODAY, 7), known, TODAY)!;
    const agenda = { ...NO_AGENDA, goals };
    const moved = previewGoal(known, settings, NOW, agenda, { move: goals[0].id, by: shiftDay(TODAY, 365) });
    expect(moved.ok && moved.outlook.status).toBe('on-track');
    const same = previewGoal(known, settings, NOW, agenda, { move: goals[0].id, by: goals[0].by });
    expect(same.ok && same.outlook.status).toBe('behind');
  });
});

describe('words', () => {
  it('says how far ahead in plain words', () => {
    expect(aheadWord(0)).toBe('today');
    expect(aheadWord(1)).toBe('tomorrow');
    expect(aheadWord(10)).toBe('10 days');
    expect(aheadWord(20)).toBe('about 3 weeks');
    expect(aheadWord(120)).toBe('about 4 months');
    expect(aheadWord(365)).toBe('about a year');
    expect(aheadWord(800)).toBe('about 2 years');
  });

  it('says what the plan will do, one line', () => {
    const ok = (o: Partial<GoalOutlook>, needed = 30) => ({ ok: true as const, outlook: outlook(o), neededMinutes: needed, minutes: 30 });
    expect(paceLine(ok({}), TODAY)).toBe('Done in about 3 weeks at your pace.');
    expect(paceLine(ok({ status: 'behind', canMeet: true }, 45), TODAY)).toBe('Needs 45 min a day. You have 30.');
    expect(paceLine(ok({ status: 'behind', landsOn: shiftDay(TODAY, 90) }), TODAY)).toBe('At your pace: about 3 months. Try a later day.');
    expect(paceLine(ok({ status: 'behind', landsOn: null }), TODAY)).toBe('Too soon at any pace. Try a later day.');
    expect(paceLine(ok({ status: 'met' }), TODAY)).toBe('Already memorized.');
    expect(paceLine({ ok: false, refusal: 'That goal is already set.' }, TODAY)).toBe('That goal is already set.');
  });

  it('starts the add flow on the first preset the plan reaches', () => {
    expect(suggestedDays(shiftDay(TODAY, 10), TODAY)).toBe(14);
    expect(suggestedDays(shiftDay(TODAY, 40), TODAY)).toBe(91);
    expect(suggestedDays(shiftDay(TODAY, 900), TODAY)).toBe(365);
    expect(suggestedDays(null, TODAY)).toBe(365);
  });

  it('moves a date to the whole week the plan reaches it in', () => {
    expect(moveDays(outlook({ status: 'behind', landsOn: shiftDay(TODAY, 30) }), TODAY)).toBe(35);
    expect(moveDays(outlook({ status: 'behind', landsOn: null, daysLeft: 21 }), TODAY)).toBe(21);
    expect(moveDays(outlook({ status: 'late', landsOn: shiftDay(TODAY, 3), daysLeft: -2 }), TODAY)).toBe(7);
  });

  it('offers the one fix that works', () => {
    expect(fixOf(outlook({}), 40, 30)).toBeNull();
    expect(fixOf(outlook({ status: 'behind', canMeet: true }), 40, 30)).toEqual({ kind: 'minutes', minutes: 40 });
    expect(fixOf(outlook({ status: 'behind', canMeet: false }), 40, 30)).toEqual({ kind: 'move' });
    expect(fixOf(outlook({ status: 'late', canMeet: false }), 30, 30)).toEqual({ kind: 'move' });
    expect(fixLabel({ kind: 'minutes', minutes: 40 })).toBe('Use 40 min');
    expect(adoptLabel(40)).toBe('Use 40 min');
    expect(fixLabel({ kind: 'move' })).toBe('Move the date');
  });

  it('names how each goal stands and how far along it is', () => {
    const day = (k: string) => k;
    expect(standingLine(outlook({}), day)).toBe(`Done around ${shiftDay(TODAY, 20)}`);
    expect(standingLine(outlook({ status: 'behind', landsOn: null }), day)).toBe('Not reached at this pace');
    expect(standingLine(outlook({ status: 'late', goal: { id: 'g1', target: { unit: 'juz', n: 30 }, by: '2026-11-10', from: '2026-10-01' } }), day)).toBe(`Its date was 2026-11-10. At your pace: ${shiftDay(TODAY, 20)}`);
    // With its landing window, the landing is said as one.
    const win = { window: { early: NOW + 20 * 86400000, point: NOW + 28 * 86400000, late: NOW + 36 * 86400000, everyDay: NOW + 28 * 86400000 }, now: NOW };
    expect(standingLine(outlook({}), day, win)).toBe('Done in 3–5 weeks');
    expect(standingLine(outlook({ status: 'behind' }), day, win)).toBe('At your pace: in 3–5 weeks');
    expect(countLine(outlook({}))).toBe('3 of 12 sections');
    expect(countLine(outlook({ goal: { id: 'g2', target: { unit: 'amount', of: 'juz', count: 2, base: 1 }, by: TODAY, from: TODAY }, count: { kept: 1, total: 2 } }))).toBe('1 of 2 juz');
  });

  it('gives the You row its value', () => {
    expect(goalsRowDetail([])).toBe('A surah or juz by a date');
    expect(goalsRowDetail([outlook({ status: 'met' })])).toBe('All met');
    expect(goalsRowDetail([outlook({ status: 'behind' })])).toBe('Al-Kahf · Needs more time');
    expect(goalsRowDetail([outlook({}), outlook({}), outlook({}), outlook({ status: 'met' })])).toBe('Al-Kahf · On track, 2 other goals');
  });

  it('finds the goal for a surah or juz, and reads prefill links', () => {
    const list = [outlook({}), outlook({ goal: { id: 'g2', target: { unit: 'juz', n: 30 }, by: TODAY, from: TODAY }, status: 'met' })];
    expect(goalFor(list, 'surah', 18)?.goal.id).toBe('g1');
    expect(goalFor(list, 'juz', 30)).toBeNull();
    expect(prefillOf('juz', '30')).toEqual({ unit: 'juz', n: 30 });
    expect(prefillOf('surah', '114')).toEqual({ unit: 'surah', n: 114 });
    expect(prefillOf('juz', '31')).toBeNull();
    expect(prefillOf('hizb', '3')).toBeNull();
    expect(prefillOf('surah', 'x')).toBeNull();
  });
});

describe('a goal said where its work is', () => {
  const kahf = outlook({});
  const juz30 = outlook({ goal: { id: 'g2', target: { unit: 'juz', n: 30 }, by: '2027-03-01', from: TODAY }, title: 'Juz 30', landsOn: '2027-02-12' });

  it('names the first goal a task serves, as the plan sees it', () => {
    expect(goalOfTask([kahf, juz30], [juz30.goal, kahf.goal])?.title).toBe('Juz 30');
    expect(goalOfTask([kahf, juz30], [])).toBeNull();
    // A served goal the plan no longer lists (met a moment ago) names nothing.
    expect(goalOfTask([kahf], [juz30.goal])).toBeNull();
    expect(goalShort('Juz 30')).toBe('For Juz 30');
    expect(goalShort('Juz 30').split(' ').length).toBeLessThanOrEqual(4);
  });

  it('says a goal’s day in words, with the year only when it is another one', () => {
    expect(goalDay('2026-12-20', TODAY)).toMatch(/20/);
    expect(goalDay('2026-12-20', TODAY)).not.toMatch(/2026/);
    expect(goalDay('2027-03-01', TODAY)).toBe('1 March 2027');
    expect(shortDay('2027-03-07', TODAY)).toBe('7 Mar 2027');
    expect(shortDay('2026-12-06', TODAY)).toBe('6 Dec');
    expect(shortDay('2026-12-20', TODAY).length).toBeLessThan(goalDay('2026-12-20', TODAY).length);
    expect(goalFact(juz30, TODAY)).toBe(`Juz 30 by ${goalDay('2027-03-01', TODAY)}`);
    expect(goalRowWord(kahf, TODAY)).toBe(`goal by ${shortDay(kahf.goal.by, TODAY)}`);
    expect(goalRowSpoken(kahf, TODAY)).toBe(`Goal, by ${goalDay(kahf.goal.by, TODAY)}`);
  });

  it('says the count after a recitation in the goal’s own unit', () => {
    expect(stepLine({ title: 'Juz 30', unit: 'sections', after: { kept: 13, total: 30 } })).toBe('Juz 30: 13 of 30 sections');
    expect(stepLine({ title: 'An-Nas', unit: 'sections', after: { kept: 1, total: 1 } })).toBe('An-Nas: 1 of 1 section');
    expect(stepLine({ title: '3 more juz', unit: 'juz', after: { kept: 1, total: 3 } })).toBe('3 more juz: 1 done');
  });

  it('Week ahead keeps the reciter’s date and the plan’s estimate apart', () => {
    const by = kahf.goal.by;
    const week = [
      { day: kahf.landsOn!, name: 'Friday' },
      { day: by, name: 'Saturday' },
    ];
    expect(weekGoalLines([kahf], week)).toEqual(['Al-Kahf finishes around Friday', 'Al-Kahf is due Saturday']);
    expect(weekGoalLines([kahf], [{ day: shiftDay(TODAY, 3), name: 'Thursday' }])).toEqual([]);
    // Today and tomorrow are not "around": the plan has them.
    expect(weekGoalLines([kahf], [{ day: kahf.landsOn!, name: 'today' }])).toEqual(['Al-Kahf finishes today']);
    // A set date is never worded as an estimate, and an estimate never as a date.
    for (const line of weekGoalLines([kahf], week)) expect(/due/.test(line) !== /around/.test(line)).toBe(true);
    // Due on the day it lands: said once, as due.
    expect(weekGoalLines([outlook({ landsOn: by })], week)).toEqual(['Al-Kahf is due Saturday']);
    // Met, set aside and past goals have no landing to say.
    expect(weekGoalLines([outlook({ status: 'met' }), outlook({ status: 'aside' })], week)).toEqual([]);
    expect(weekGoalLines([outlook({ status: 'late', goal: { ...kahf.goal, by: shiftDay(TODAY, -2) } })], week)).toEqual([]);
  });

  it('Your plan’s row says how it stands and when the plan reaches it', () => {
    expect(planGoalValue(kahf, TODAY)).toBe(`On track · around ${shortDay(kahf.landsOn!, TODAY)}`);
    expect(planGoalValue(outlook({ status: 'behind' }), TODAY)).toBe(`Needs more time · around ${shortDay(kahf.landsOn!, TODAY)}`);
    expect(planGoalValue(outlook({ status: 'behind', landsOn: null }), TODAY)).toBe('Needs more time');
    expect(planGoalValue(outlook({ status: 'late', daysLeft: -3 }), TODAY)).toBe('3 days past its date');
    expect(planGoalValue(outlook({ status: 'aside', landsOn: null }), TODAY)).toBe('Set aside');
  });

  it('on track at the edge of its day says that day, never a window that runs past it', () => {
    const by = kahf.goal.by;
    const win = { window: { early: NOW + 18 * 86400000, late: NOW + 30 * 86400000 } as never, now: NOW };
    expect(standingLine(outlook({ landsOn: by }), (d) => d, win)).toBe(`Done around ${by}`);
  });

  it('a sheet never says its status twice', () => {
    expect(sheetMessage(outlook({ status: 'met' }), 'Met 2 November')).toBe('Met 2 November.');
    expect(sheetMessage(outlook({}), 'On track')).toBe('On track.');
    expect(sheetMessage(outlook({}), 'Done about 3 December')).toBe('On track. Done about 3 December.');
    expect(sheetMessage(outlook({ status: 'aside' }), 'Part of it is set aside')).toBe('Part of it is set aside.');
  });

  it('a goal waiting behind another is sent to that goal, never asked for minutes', () => {
    const ahead = outlook({ goal: { ...kahf.goal, id: 'g9' }, title: 'Al-Baqarah', status: 'behind' });
    const waiting = outlook({ status: 'behind', canMeet: true, blockedBy: 'g9' });
    const fix = fixOf(waiting, 100, 45, [ahead, waiting]);
    expect(fix).toEqual({ kind: 'waits', id: 'g9', title: 'Al-Baqarah' });
    expect(fixLabel(fix!)).toBe('See that goal');
    expect(fixLine(fix!, 45)).toBe('Comes after Al-Baqarah. Move or remove that goal first.');
    expect(fixLine({ kind: 'minutes', minutes: 35 }, 20)).toBe('You have 20 min a day now. 35 meets the date.');
    // Two goals the same needed figure meets: each sheet says the figure is for both (Q-069).
    const near = outlook({ status: 'behind', canMeet: true });
    const far = { ...outlook({ status: 'behind', canMeet: true }), goal: { ...near.goal, id: 'far' } };
    const shared = fixOf(near, 50, 30, [near, far]);
    expect(shared).toEqual({ kind: 'minutes', minutes: 50, shared: 1 });
    expect(fixLine(shared!, 30)).toBe('You have 30 min a day now. 50 meets this date and 1 other.');
    expect(fixOf(near, 50, 30, [near])).toEqual({ kind: 'minutes', minutes: 50 });
  });

  it('no goal word blames the reciter', () => {
    const said = [planGoalValue(outlook({ status: 'behind' }), TODAY), planGoalValue(outlook({ status: 'late', daysLeft: -3 }), TODAY), standingLine(outlook({ status: 'late' }), (d) => d)];
    for (const text of said) expect(text).not.toMatch(/\b(behind|late|missed|failed|overdue)\b/i);
  });
});
