import { AYAH_LINES, hizbRange, juzRange, passageOfAyah, passageRange, surahRange } from '@/data/quran';
import {
  activeGoals,
  addGoal,
  type DatedGoal,
  daysUntil,
  daysWord,
  goalCount,
  goalsServed,
  goalSteps,
  goalMask,
  goalMet,
  goalNeeds,
  goalRefusal,
  GOALS_FULL,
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
    expect([daysWord(12), daysWord(1), daysWord(0), daysWord(-3)]).toEqual(['12 days left', '1 day left', 'Today', '3 days past']);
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
  test('never more than MAX_GOALS open from storage: the earliest due are kept, and met ones do not count', () => {
    expect(MAX_GOALS).toBe(10);
    // Fourteen open, the later-numbered due sooner; and three met.
    const many = Array.from({ length: 14 }, (_, i) => goal(`g${i}`, { unit: 'juz', n: i + 1 }, `2027-${String(14 - i).padStart(2, '0').replace(/^1[34]$/, '12')}-01`));
    const met = [20, 21, 22].map((n) => goal(`m${n}`, { unit: 'juz', n }, '2026-12-01', '2026-11-20'));
    const read = readGoals(goalsText([...many, ...met]));
    const open = read.filter((g) => !g.met);
    expect(open).toHaveLength(MAX_GOALS);
    expect(read.filter((g) => g.met)).toHaveLength(3);
    const kept = new Set(open.map((g) => g.id));
    const latest = [...many].sort((a, b) => (a.by < b.by ? 1 : a.by > b.by ? -1 : 0)).slice(0, 2);
    // Whatever was dropped is due no sooner than anything kept.
    for (const g of many.filter((x) => !kept.has(x.id))) for (const k of open) expect(g.by >= k.by).toBe(true);
    expect(latest.length).toBe(2);
  });
});

describe('adding, moving, removing', () => {
  const empty = emptySnapshot();
  test('a goal is added with the day it was set', () => {
    const goals = addGoal([], { unit: 'juz', n: 30 }, '2027-01-15', empty, TODAY)!;
    expect(goals).toEqual([{ id: 'g1', target: { unit: 'juz', n: 30 }, by: '2027-01-15', from: TODAY }]);
  });
  test('refused, each with its line: a day not after today, a bad target, the same target twice', () => {
    expect(addGoal([], { unit: 'juz', n: 30 }, TODAY, empty, TODAY)).toBeNull();
    expect(goalRefusal([], { unit: 'juz', n: 30 }, TODAY, empty, TODAY)).toBe('Choose a day after today.');
    expect(addGoal([], { unit: 'juz', n: 31 }, '2027-01-15', empty, TODAY)).toBeNull();
    const goals = addGoal([], { unit: 'juz', n: 30 }, '2027-01-15', empty, TODAY)!;
    expect(addGoal(goals, { unit: 'juz', n: 30 }, '2027-02-15', empty, TODAY)).toBeNull();
    expect(goalRefusal(goals, { unit: 'juz', n: 30 }, '2027-02-15', empty, TODAY)).toBe('That goal is already set.');
    expect(goalRefusal(goals, { unit: 'surah', n: 18 }, '2027-02-15', empty, TODAY)).toBeNull();
  });
  test('at the cap: ten open goals, an eleventh refused with its line, a met one still added', () => {
    const snapshot = known(surahRange(36));
    let goals: DatedGoal[] = [];
    for (let n = 1; n <= MAX_GOALS; n++) goals = addGoal(goals, { unit: 'juz', n }, `2027-0${(n % 9) + 1}-15`, snapshot, TODAY)!;
    expect(activeGoals(goals)).toHaveLength(10);
    expect(new Set(goals.map((g) => g.id)).size).toBe(10);
    expect(addGoal(goals, { unit: 'surah', n: 18 }, '2027-02-15', snapshot, TODAY)).toBeNull();
    expect(goalRefusal(goals, { unit: 'surah', n: 18 }, '2027-02-15', snapshot, TODAY)).toBe(GOALS_FULL);
    expect(GOALS_FULL).toBe('You have 10 goals. Remove one first.');
    // Only open goals count: material already memorized is met on the spot and takes no place.
    const more = addGoal(goals, { unit: 'surah', n: 36 }, '2027-02-15', snapshot, TODAY)!;
    expect(more).toHaveLength(11);
    expect(activeGoals(more)).toHaveLength(10);
    // Removing one makes room.
    expect(addGoal(removeGoal(goals, 'g1')!, { unit: 'surah', n: 18 }, '2027-02-15', snapshot, TODAY)).not.toBeNull();
    // The order is by day, ties by the one set first, and stable.
    const order = activeGoals(goals).map((g) => g.by);
    expect(order).toEqual([...order].sort());
    expect(activeGoals(goals).map((g) => g.id)).toEqual(activeGoals([...goals]).map((g) => g.id));
  });
  test('material already memorized is met at once, and does not take a place', () => {
    const snapshot = known(juzRange(30));
    let goals = addGoal([], { unit: 'juz', n: 30 }, '2027-01-15', snapshot, TODAY)!;
    expect(goals[0].met).toBe(TODAY);
    for (let n = 1; n <= MAX_GOALS; n++) goals = addGoal(goals, { unit: 'juz', n }, '2027-01-15', snapshot, TODAY)!;
    expect(activeGoals(goals)).toHaveLength(MAX_GOALS);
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
    // Ten goals, all with something to say: still one line, the most pressing.
    const ten = Array.from({ length: 10 }, (_, i) => outlook(`g${i}`, i % 3 === 0 ? 'late' : 'behind', i % 3 === 0 ? -i - 1 : i));
    expect(goalToSay(ten)!.title).toBe('g9');
  });
});

describe('a goal’s count agrees with whether it is met', () => {
  const mem = (ranges: { start: number; end: number }[]) => withRows(emptySnapshot(), rowsFor(ranges, { state: AyahState.Memorized, strength: 0.9, last_reviewed_at: NOW, memorized_at: NOW, updated_at: NOW }));

  it('every juz and hizb: exactly memorized is all of its sections, and sections alone are never all', () => {
    for (let n = 1; n <= 30; n++) {
      const target = { unit: 'juz' as const, n };
      const whole = mem([juzRange(n)]);
      const count = goalCount(target, whole);
      expect(goalMet(target, whole)).toBe(true);
      expect(count.kept).toBe(count.total);
      // Only the sections that begin in it: a section cut at its start is missing, so it is not met and says so.
      const range = juzRange(n);
      const begins: { start: number; end: number }[] = [];
      for (let p = passageOfAyah(range.start); p <= passageOfAyah(range.end); p++) if (passageRange(p).start >= range.start) begins.push(passageRange(p));
      const partial = mem(begins);
      if (!goalMet(target, partial)) expect(goalCount(target, partial).kept).toBeLessThan(goalCount(target, partial).total);
    }
    for (let n = 1; n <= 60; n++) {
      const target = { unit: 'hizb' as const, n };
      const whole = mem([hizbRange(n)]);
      expect(goalCount(target, whole).kept).toBe(goalCount(target, whole).total);
    }
  });

  it('nothing memorized is none, and the total is the juz’s own (juzCounts)', () => {
    const none = goalCount({ unit: 'juz', n: 30 }, emptySnapshot());
    expect(none.kept).toBe(0);
    expect(none.total).toBe(juzCounts(emptySnapshot(), 30).passages.total);
  });
});

describe('which goal a task advances (goalsServed)', () => {
  const empty = emptySnapshot();
  const TODAY_KEY = '2026-11-16';
  const add = (goals: DatedGoal[], target: Parameters<typeof addGoal>[1], by: string) => addGoal(goals, target, by, empty, TODAY_KEY)!;
  const naba = surahRange(78);
  let goals = add([], { unit: 'juz', n: 30 }, '2027-03-01');
  goals = add(goals, { unit: 'surah', n: 78 }, '2026-12-20');
  goals = add(goals, { unit: 'surah', n: 18 }, '2026-12-01');
  goals = add(goals, { unit: 'amount', of: 'juz', count: 3 }, '2027-06-01');
  const lines = { kind: 'new', ranges: [{ start: naba.start, end: naba.start + 9 }] };

  it('names the goals the lines are in, the nearest day first, then an amount goal', () => {
    expect(goalsServed(goals, lines).map((g) => goalTitle(g.target))).toEqual(['An-Naba', 'Juz 30', '3 more juz']);
  });

  it('lines outside every goal’s material advance only an amount goal', () => {
    const baqara = surahRange(2);
    expect(goalsServed(goals, { kind: 'new', ranges: [{ start: baqara.start, end: baqara.start + 4 }] }).map((g) => goalTitle(g.target))).toEqual(['3 more juz']);
  });

  it('review advances no goal, whatever it covers', () => {
    for (const kind of ['old', 'recent', 'rescue']) expect(goalsServed(goals, { ...lines, kind })).toEqual([]);
  });

  it('relearning advances the goals it is in, never an amount', () => {
    expect(goalsServed(goals, { ...lines, relearn: true }).map((g) => goalTitle(g.target))).toEqual(['An-Naba', 'Juz 30']);
  });

  it('a met goal is no longer served, and no goals is nothing', () => {
    const met = goals.map((g) => (g.target.unit === 'surah' && g.target.n === 78 ? { ...g, met: TODAY_KEY } : g));
    expect(goalsServed(met, lines).map((g) => goalTitle(g.target))).toEqual(['Juz 30', '3 more juz']);
    expect(goalsServed(undefined, lines)).toEqual([]);
    expect(goalsServed([], lines)).toEqual([]);
  });
});

describe('what a recitation moved (goalSteps)', () => {
  const TODAY_KEY = '2026-11-16';
  const mem = (base: ReturnType<typeof emptySnapshot>, ranges: { start: number; end: number }[]) => withRows(base, rowsFor(ranges, { state: AyahState.Memorized, strength: 0.9, last_reviewed_at: NOW, memorized_at: NOW, updated_at: NOW }));
  const empty = emptySnapshot();
  let goals = addGoal([], { unit: 'juz', n: 30 }, '2027-03-01', empty, TODAY_KEY)!;
  goals = addGoal(goals, { unit: 'surah', n: 114 }, '2026-12-20', empty, TODAY_KEY)!;

  it('material in two goals moves both, each in its own count, and meets the one it completes', () => {
    const after = mem(empty, [surahRange(114)]);
    const steps = goalSteps(goals, empty, after);
    expect(steps.map((s) => [s.title, s.before.kept, s.after.kept, s.met])).toEqual([
      ['An-Naas', 0, 1, true],
      ['Juz 30', 0, 1, false],
    ]);
    expect(steps[1].after.total).toBe(juzCounts(after, 30).passages.total);
  });

  it('a few ayahs that complete no section move nothing', () => {
    const naba = surahRange(78);
    expect(goalSteps(goals, empty, mem(empty, [{ start: naba.start, end: naba.start + 2 }]))).toEqual([]);
  });

  it('the same snapshot, or a change of strength alone (a review), moves nothing', () => {
    const before = mem(empty, [surahRange(114)]);
    expect(goalSteps(goals, before, before)).toEqual([]);
    const reviewed = withRows(before, rowsFor([surahRange(114)], { state: AyahState.Memorized, strength: 0.6, last_reviewed_at: NOW, memorized_at: NOW, updated_at: NOW }));
    const open = goals.filter((g) => g.target.unit === 'juz');
    expect(goalSteps(open, before, reviewed)).toEqual([]);
  });
});
