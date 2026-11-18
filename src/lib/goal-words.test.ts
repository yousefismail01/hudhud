import { aheadWord, countLine, fixLabel, fixOf, goalFor, goalsRowDetail, moveDays, paceLine, prefillOf, previewGoal, standingLine, suggestedDays } from '@/lib/goal-words';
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
    expect(fixLabel({ kind: 'minutes', minutes: 40 })).toBe('Use 40 min a day');
    expect(fixLabel({ kind: 'move' })).toBe('Move the date');
  });

  it('names how each goal stands and how far along it is', () => {
    const day = (k: string) => k;
    expect(standingLine(outlook({}), day)).toBe(`Done about ${shiftDay(TODAY, 20)}`);
    expect(standingLine(outlook({ status: 'behind', landsOn: null }), day)).toBe('Not reached at this pace');
    expect(standingLine(outlook({ status: 'late', goal: { id: 'g1', target: { unit: 'juz', n: 30 }, by: '2026-11-10', from: '2026-10-01' } }), day)).toBe(`Was due 2026-11-10. At your pace: ${shiftDay(TODAY, 20)}`);
    // With its landing window, the landing is said as one.
    const win = { window: { early: NOW + 20 * 86400000, point: NOW + 28 * 86400000, late: NOW + 36 * 86400000, everyDay: NOW + 28 * 86400000 }, now: NOW };
    expect(standingLine(outlook({}), day, win)).toBe('Done in 3–5 weeks');
    expect(standingLine(outlook({ status: 'behind' }), day, win)).toBe('At your pace: in 3–5 weeks');
    expect(countLine(outlook({}))).toBe('3 of 12 sections');
    expect(countLine(outlook({ goal: { id: 'g2', target: { unit: 'amount', of: 'juz', count: 2, base: 1 }, by: TODAY, from: TODAY }, count: { kept: 1, total: 2 } }))).toBe('1 of 2 juz');
  });

  it('gives the You row its value', () => {
    expect(goalsRowDetail([])).toBe('Set one');
    expect(goalsRowDetail([outlook({ status: 'met' })])).toBe('All met');
    expect(goalsRowDetail([outlook({ status: 'behind' }), outlook({})])).toBe('Al-Kahf · Behind');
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
