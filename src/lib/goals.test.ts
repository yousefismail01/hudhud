import { AYAH_LINES, juzRange, surahRange } from '@/data/quran';
import {
  activeGoals,
  addGoal,
  type DatedGoal,
  daysUntil,
  daysWord,
  goalCount,
  goalMask,
  goalMet,
  goalNeeds,
  type GoalOutlook,
  goalsText,
  goalTitle,
  goalToSay,
  learningOrder,
  MAX_GOALS,
  moveGoal,
  readGoals,
  removeGoal,
  settleGoals,
  unitsComplete,
} from '@/lib/goals';
import { juzCounts } from '@/lib/outline';
import { emptySnapshot, withRows } from '@/lib/snapshot';
import { AyahState } from '@/lib/strength';
import { NOW, rowsFor, snapshotOf } from '@/lib/testing';

const TODAY = '2026-11-16';
const linesOf = (r: { start: number; end: number }) => {
  let n = 0;
  for (let id = r.start; id <= r.end; id++) n += AYAH_LINES[id];
  return n;
};
const known = (...ranges: { start: number; end: number }[]) => snapshotOf([{ ranges, strength: 0.9, reviewedDaysAgo: 3 }]);
const goal = (id: string, target: DatedGoal['target'], by: string, met?: string): DatedGoal => ({ id, target, by, from: TODAY, ...(met ? { met } : {}) });

describe('names, never free text', () => {
  test('material by its own name, an amount by its count', () => {
    expect(goalTitle({ unit: 'juz', n: 30 })).toBe('Juz 30');
    expect(goalTitle({ unit: 'surah', n: 2 })).toBe('Al-Baqara');
    expect(goalTitle({ unit: 'hizb', n: 57 })).toBe('Hizb 57');
    expect(goalTitle({ unit: 'amount', of: 'juz', count: 5, base: 2 })).toBe('5 more juz');
    expect(goalTitle({ unit: 'amount', of: 'sections', count: 1, base: 0 })).toBe('1 more section');
  });
  test('days in words', () => {
    expect(daysUntil(TODAY, '2026-12-16')).toBe(30);
    expect(daysUntil('2027-03-01', '2027-02-27')).toBe(-2);
    expect([daysWord(12), daysWord(1), daysWord(0), daysWord(-3)]).toEqual(['12 days left', '1 day left', 'Today', '3 days late']);
  });
});

describe('storage is read tolerantly', () => {
  test('a round trip', () => {
    const goals = [goal('g1', { unit: 'juz', n: 30 }, '2027-01-15'), goal('g2', { unit: 'amount', of: 'juz', count: 3, base: 1 }, '2027-06-01', '2026-12-01')];
    expect(readGoals(goalsText(goals))).toEqual(goals);
  });
  test('nothing, nonsense and damage read as what is good in them', () => {
    expect(readGoals(null)).toEqual([]);
    expect(readGoals('not json')).toEqual([]);
    expect(readGoals('{"goals":7}')).toEqual([]);
    const good = goal('g1', { unit: 'surah', n: 18 }, '2027-01-01');
    const text = JSON.stringify({
      goals: [
        good,
        { ...good, id: 'g1' },
        { ...good, id: 'x', target: { unit: 'surah', n: 115 } },
        { ...good, id: 'y', target: { unit: 'page', n: 3 } },
        { ...good, id: 'z', by: 'June' },
        { ...good, id: 'w', target: { unit: 'amount', of: 'juz', count: 0, base: 0 } },
        { ...good, id: 'v', target: { unit: 'amount', of: 'juz', count: 20, base: 20 } },
        null,
        'goal',
      ],
    });
    expect(readGoals(text)).toEqual([good]);
  });
  test('never more than MAX_GOALS unmet', () => {
    const many = Array.from({ length: 6 }, (_, i) => goal(`g${i}`, { unit: 'juz', n: i + 1 }, '2027-01-01'));
    expect(readGoals(goalsText(many))).toHaveLength(MAX_GOALS);
  });
});

describe('adding, moving, removing', () => {
  const empty = emptySnapshot();
  test('a goal is added with the day it was set', () => {
    const goals = addGoal([], { unit: 'juz', n: 30 }, '2027-01-15', empty, TODAY)!;
    expect(goals).toEqual([{ id: 'g1', target: { unit: 'juz', n: 30 }, by: '2027-01-15', from: TODAY }]);
  });
  test('refused: a day not after today, a bad target, the same target twice, a fourth', () => {
    expect(addGoal([], { unit: 'juz', n: 30 }, TODAY, empty, TODAY)).toBeNull();
    expect(addGoal([], { unit: 'juz', n: 31 }, '2027-01-15', empty, TODAY)).toBeNull();
    let goals = addGoal([], { unit: 'juz', n: 30 }, '2027-01-15', empty, TODAY)!;
    expect(addGoal(goals, { unit: 'juz', n: 30 }, '2027-02-15', empty, TODAY)).toBeNull();
    goals = addGoal(goals, { unit: 'surah', n: 18 }, '2027-02-15', empty, TODAY)!;
    goals = addGoal(goals, { unit: 'amount', of: 'juz', count: 2 }, '2027-02-15', empty, TODAY)!;
    expect(goals).toHaveLength(3);
    expect(addGoal(goals, { unit: 'surah', n: 36 }, '2027-02-15', empty, TODAY)).toBeNull();
    expect(new Set(goals.map((g) => g.id)).size).toBe(3);
  });
  test('material already memorized is met at once, and does not take a place', () => {
    const snapshot = known(juzRange(30));
    let goals = addGoal([], { unit: 'juz', n: 30 }, '2027-01-15', snapshot, TODAY)!;
    expect(goals[0].met).toBe(TODAY);
    for (const n of [1, 2, 3]) goals = addGoal(goals, { unit: 'juz', n }, '2027-01-15', snapshot, TODAY)!;
    expect(activeGoals(goals)).toHaveLength(3);
  });
  test('an amount starts from what is complete now', () => {
    const snapshot = known(juzRange(30), juzRange(29));
    const goals = addGoal([], { unit: 'amount', of: 'juz', count: 3 }, '2027-06-01', snapshot, TODAY)!;
    expect(goals[0].target).toEqual({ unit: 'amount', of: 'juz', count: 3, base: 2 });
    expect(addGoal([], { unit: 'amount', of: 'juz', count: 29 }, '2027-06-01', snapshot, TODAY)).toBeNull();
  });
  test('moving the day, and removing', () => {
    const goals = [goal('g1', { unit: 'juz', n: 30 }, '2027-01-15'), goal('g2', { unit: 'surah', n: 18 }, '2026-12-01', '2026-11-20')];
    expect(moveGoal(goals, 'g1', '2027-03-01', TODAY)![0].by).toBe('2027-03-01');
    expect(moveGoal(goals, 'g1', TODAY, TODAY)).toBeNull();
    expect(moveGoal(goals, 'g2', '2027-03-01', TODAY)).toBeNull();
    expect(moveGoal(goals, 'nope', '2027-03-01', TODAY)).toBeNull();
    expect(removeGoal(goals, 'g2')).toEqual([goals[0]]);
    expect(removeGoal(goals, 'nope')).toBeNull();
  });
});

describe('met', () => {
  test('when every ayah is memorized; an amount when the count is reached', () => {
    expect(goalMet({ unit: 'surah', n: 112 }, known(surahRange(112)))).toBe(true);
    const all = surahRange(112);
    expect(goalMet({ unit: 'surah', n: 112 }, known({ start: all.start, end: all.end - 1 }))).toBe(false);
    const two = known(juzRange(30), juzRange(29));
    expect(unitsComplete(two, 'juz')).toBe(2);
    expect(goalMet({ unit: 'amount', of: 'juz', count: 1, base: 1 }, two)).toBe(true);
    expect(goalMet({ unit: 'amount', of: 'juz', count: 2, base: 1 }, two)).toBe(false);
  });
  test('settling marks it once, with the day, and keeps the array when nothing changed', () => {
    const goals = [goal('g1', { unit: 'surah', n: 112 }, '2027-01-15'), goal('g2', { unit: 'juz', n: 1 }, '2027-01-15')];
    const same = settleGoals(goals, emptySnapshot(), TODAY);
    expect(same.goals).toBe(goals);
    const done = settleGoals(goals, known(surahRange(112)), '2026-11-20');
    expect(done.met.map((g) => g.id)).toEqual(['g1']);
    expect(done.goals![0].met).toBe('2026-11-20');
    // Forgotten later: it stays met, on the day it was met.
    const again = settleGoals(done.goals, emptySnapshot(), '2026-12-01');
    expect(again.goals).toBe(done.goals);
    expect(again.met).toEqual([]);
  });
  test('progress in sections, a juz as juzCounts counts it', () => {
    const snapshot = known(surahRange(114), surahRange(113), surahRange(112));
    expect(goalCount({ unit: 'juz', n: 30 }, snapshot)).toEqual(juzCounts(snapshot, 30).passages);
    expect(goalCount({ unit: 'surah', n: 112 }, snapshot)).toEqual({ kept: 1, total: 1 });
    expect(goalCount({ unit: 'surah', n: 2 }, snapshot).total).toBe(40);
    expect(goalCount({ unit: 'amount', of: 'sections', count: 5, base: 1 }, snapshot)).toEqual({ kept: 2, total: 5 });
  });
});

describe('the order new lines are learned in', () => {
  test('with no goal, the surahs in the reciter’s direction', () => {
    expect(learningOrder('end', [])[0]).toEqual(surahRange(114));
    expect(learningOrder('start', undefined)[0]).toEqual(surahRange(1));
    expect(learningOrder('end', [goal('g1', { unit: 'amount', of: 'juz', count: 2, base: 0 }, '2027-01-01')])[0]).toEqual(surahRange(114));
  });
  test('goal material first, the nearest day first, each in the usual direction', () => {
    const goals = [goal('g1', { unit: 'juz', n: 29 }, '2027-06-01'), goal('g2', { unit: 'surah', n: 18 }, '2027-01-01'), goal('g3', { unit: 'surah', n: 36 }, '2026-12-01', '2026-11-20')];
    const order = learningOrder('end', goals);
    expect(order[0]).toEqual(surahRange(18));
    // Juz 29 from its end: Al-Mursalaat first, Al-Mulk last.
    expect(order[1]).toEqual(surahRange(77));
    expect(order[11]).toEqual(surahRange(67));
    expect(order[12]).toEqual(surahRange(114));
    expect(learningOrder('start', goals)[1]).toEqual(surahRange(67));
  });
  test('a juz that begins inside a surah takes only its part of it', () => {
    const order = learningOrder('start', [goal('g1', { unit: 'juz', n: 3 }, '2027-01-01')]);
    expect(order[0]).toEqual({ start: juzRange(3).start, end: surahRange(2).end });
    expect(order[1].start).toBe(surahRange(3).start);
    expect(order[1].end).toBe(juzRange(3).end);
  });
  test('the mask covers unmet material only', () => {
    const mask = goalMask([goal('g1', { unit: 'surah', n: 18 }, '2027-01-01'), goal('g2', { unit: 'surah', n: 36 }, '2027-01-01', TODAY), goal('g3', { unit: 'amount', of: 'juz', count: 1, base: 0 }, '2027-01-01')])!;
    expect(mask[surahRange(18).start]).toBe(1);
    expect(mask[surahRange(36).start]).toBe(0);
    expect(goalMask([])).toBeNull();
  });
});

describe('what a goal still needs', () => {
  const fresh = (snapshot: ReturnType<typeof emptySnapshot>) => (id: number) => snapshot.state[id] === AyahState.NotStarted;
  const relearn = (snapshot: ReturnType<typeof emptySnapshot>) => (id: number) => snapshot.state[id] === AyahState.Memorizing;

  test('a goal first in line needs its own lines; the next needs both', () => {
    const snapshot = emptySnapshot();
    const goals = [goal('g1', { unit: 'surah', n: 18 }, '2027-01-01'), goal('g2', { unit: 'surah', n: 36 }, '2027-02-01')];
    const needs = goalNeeds(goals, snapshot, 'end', relearn(snapshot), fresh(snapshot));
    expect(needs.get('g1')!.fresh).toBeCloseTo(linesOf(surahRange(18)));
    expect(needs.get('g2')!.fresh).toBeCloseTo(linesOf(surahRange(18)) + linesOf(surahRange(36)));
    expect(needs.get('g2')!.left).toBeCloseTo(linesOf(surahRange(36)));
    expect(needs.get('g1')).toMatchObject({ relearn: 0, aside: false });
  });
  test('overlapping goals: the wider one needs only what the narrower leaves', () => {
    const snapshot = emptySnapshot();
    const goals = [goal('g1', { unit: 'juz', n: 30 }, '2027-03-01'), goal('g2', { unit: 'surah', n: 78 }, '2027-01-01')];
    const needs = goalNeeds(goals, snapshot, 'end', relearn(snapshot), fresh(snapshot));
    expect(needs.get('g2')!.fresh).toBeCloseTo(linesOf(surahRange(78)));
    expect(needs.get('g1')!.fresh).toBeCloseTo(linesOf(juzRange(30)));
  });
  test('forgotten material is counted as relearning, all of it before any new line', () => {
    const forgotten = surahRange(67);
    const snapshot = withRows(known(juzRange(30)), rowsFor([forgotten, surahRange(50)], { state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW }));
    const goals = [goal('g1', { unit: 'surah', n: 67 }, '2027-01-01'), goal('g2', { unit: 'surah', n: 68 }, '2027-01-01')];
    const needs = goalNeeds(goals, snapshot, 'end', relearn(snapshot), fresh(snapshot));
    // Al-Mulk comes after Qaaf in mushaf order: both are relearned before it is whole.
    expect(needs.get('g1')).toMatchObject({ fresh: 0 });
    expect(needs.get('g1')!.relearn).toBeCloseTo(linesOf(forgotten) + linesOf(surahRange(50)));
    expect(needs.get('g2')!.relearn).toBeCloseTo(linesOf(forgotten) + linesOf(surahRange(50)));
    expect(needs.get('g2')!.fresh).toBeCloseTo(linesOf(surahRange(68)));
  });
  test('material the plan will not learn (set aside) marks the goal', () => {
    const snapshot = emptySnapshot();
    const aside = surahRange(18);
    const needs = goalNeeds([goal('g1', { unit: 'surah', n: 18 }, '2027-01-01')], snapshot, 'end', relearn(snapshot), (id) => fresh(snapshot)(id) && (id < aside.start || id > aside.end));
    expect(needs.get('g1')).toMatchObject({ aside: true, left: 0 });
  });
  test('an amount needs everything up to the ayah that completes its last unit', () => {
    const snapshot = known(juzRange(30));
    const goals = [goal('g1', { unit: 'amount', of: 'juz', count: 2, base: 1 }, '2027-06-01'), goal('g2', { unit: 'amount', of: 'sections', count: 1, base: unitsComplete(snapshot, 'sections') }, '2027-06-01')];
    const needs = goalNeeds(goals, snapshot, 'end', relearn(snapshot), fresh(snapshot));
    expect(needs.get('g1')!.fresh).toBeCloseTo(linesOf(juzRange(29)) + linesOf(juzRange(28)));
    // From the end, the next section whole is the last of Al-Mursalaat.
    expect(needs.get('g2')!.fresh).toBeGreaterThan(0);
    expect(needs.get('g2')!.fresh).toBeLessThan(linesOf(surahRange(77)) + 1e-6);
    // Past what there is to learn: never.
    const keep = goalNeeds(goals, snapshot, 'end', relearn(snapshot), () => false);
    expect(keep.get('g1')!.fresh).toBe(Infinity);
  });
});

describe('Today says one line at most', () => {
  const outlook = (id: string, status: GoalOutlook['status'], daysLeft: number): GoalOutlook => ({
    goal: goal(id, { unit: 'juz', n: 30 }, '2027-01-01'),
    title: id,
    status,
    landsOn: null,
    daysLeft,
    count: { kept: 0, total: 1 },
    canMeet: false,
  });
  test('late, then behind, then due within a week; nothing for a goal on track and far off', () => {
    expect(goalToSay([outlook('a', 'on-track', 40), outlook('b', 'met', 3), outlook('c', 'aside', 2)])).toBeNull();
    expect(goalToSay([outlook('a', 'on-track', 5), outlook('b', 'behind', 60), outlook('c', 'late', -2)])!.title).toBe('c');
    expect(goalToSay([outlook('a', 'on-track', 5), outlook('b', 'behind', 60)])!.title).toBe('b');
    expect(goalToSay([outlook('a', 'on-track', 5), outlook('b', 'on-track', 3)])!.title).toBe('b');
  });
});
