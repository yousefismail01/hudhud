/** A class's assignments as the plan holds them (lib/assigned): reading, the hand-over from the social layer, and "ready to mark done". */
import { surahRange } from '@/data/quran';
import { agendaRows, readAgenda, settleAgenda } from '@/lib/agenda';
import { ASSIGNED_KEY, type Assigned, assignedGoals, assignedIn, assignedOf, assignedReady, assignedReviews, assignedText, assignmentReady, cleanAssigned, MAX_ASSIGNED, orderGoals, readAssigned } from '@/lib/assigned';
import { isLocalKey } from '@/lib/backup';
import { activeGoals, addGoal, goalsText, learningOrder, MAX_GOALS, readGoals } from '@/lib/goals';
import { DEFAULT_SETTINGS, NO_AGENDA } from '@/lib/plan';
import { emptySnapshot, withRows } from '@/lib/snapshot';
import { assignedWork, readAssignments, readDone } from '@/lib/social/assignments';
import { AyahState, DAY_MS, dayKey, shiftDay } from '@/lib/strength';
import { NOW, rowsFor, snapshotOf } from '@/lib/testing';

const TODAY = dayKey(NOW);
const mulk = surahRange(67);
const item = (over: Partial<Assigned> = {}): Assigned => ({ id: 'a1', kind: 'memorize', range: mulk, due: shiftDay(TODAY, 7), from: TODAY, ...over });

describe('reading what is saved', () => {
  test('a round trip keeps every field; the order is soonest due first, none last', () => {
    const list = [item({ id: 'c', due: null }), item({ id: 'b', due: shiftDay(TODAY, 9), className: 'Saturday class' }), item({ id: 'a', kind: 'review', due: shiftDay(TODAY, 2) })];
    const read = readAssigned(assignedText(list));
    expect(read.map((a) => a.id)).toEqual(['a', 'b', 'c']);
    expect(read[1]).toEqual({ id: 'b', kind: 'memorize', range: mulk, due: shiftDay(TODAY, 9), from: TODAY, className: 'Saturday class' });
    expect(readAssigned(assignedText(read))).toEqual(read);
  });

  test('anything malformed is dropped entry by entry, never thrown on', () => {
    for (const text of [null, '', '{', 'null', '7', '"x"', '{"assigned":7}', '[[]]']) expect(readAssigned(text)).toEqual([]);
    const bad = [
      null,
      7,
      { ...item(), id: '' },
      { ...item(), kind: 'read' },
      { ...item(), range: { start: 0, end: 5 } },
      { ...item(), range: { start: 9, end: 5 } },
      { ...item(), range: { start: 1, end: 6237 } },
      { ...item(), range: { start: 1.5, end: 5 } },
      { ...item(), from: 'yesterday' },
      { ...item(), due: '2026-13' },
      item({ id: 'ok' }),
      item({ id: 'ok' }),
      item({ id: 'ok', kind: 'review' }),
    ];
    expect(cleanAssigned(bad).map((a) => `${a.id}:${a.kind}`).sort()).toEqual(['ok:memorize', 'ok:review']);
    expect(cleanAssigned('x')).toEqual([]);
  });

  test('a class name is trimmed, cut and cleaned of control characters; at most MAX_ASSIGNED are kept', () => {
    expect(cleanAssigned([item({ className: `  A\u0000B${'x'.repeat(100)} ` })])[0].className).toHaveLength(60);
    expect(cleanAssigned([item({ className: '   ' })])[0]).not.toHaveProperty('className');
    const many = Array.from({ length: MAX_ASSIGNED + 5 }, (_, i) => item({ id: `a${i}`, due: shiftDay(TODAY, i) }));
    const kept = cleanAssigned(many);
    expect(kept).toHaveLength(MAX_ASSIGNED);
    expect(kept[0].id).toBe('a0');
  });

  test('it is the phone’s own key: not in a backup or an export', () => {
    expect(isLocalKey(ASSIGNED_KEY)).toBe(true);
  });

  test('the agenda carries it, saves it under its key only when it changes, and settling keeps it', () => {
    const list = [item()];
    const agenda = readAgenda(null, null, null, null, null, null, null, assignedText(list));
    expect(agenda.assigned).toEqual(list);
    expect(readAgenda(null, null, null, null, null, null, null, assignedText([]))).not.toHaveProperty('assigned');
    expect(readAgenda(null, null, null)).not.toHaveProperty('assigned');
    expect(agendaRows(NO_AGENDA, agenda)).toEqual([{ key: ASSIGNED_KEY, value: assignedText(list) }]);
    expect(agendaRows(agenda, agenda)).toEqual([]);
    expect(agendaRows(NO_AGENDA, { ...NO_AGENDA, assigned: [] })).toEqual([]);
    const settled = settleAgenda(agenda, emptySnapshot(), DEFAULT_SETTINGS, NOW + 3 * DAY_MS);
    expect(settled.agenda.assigned).toEqual(list);
  });
});

describe('the hand-over from the social layer', () => {
  const id = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
  const [me, klass, other] = [id(1), id(2), id(3)];
  const rows = readAssignments([
    { id: id(10), class_id: klass, student_id: null, memorize_from: mulk.start, memorize_to: mulk.end, review_from: null, review_to: null, due: shiftDay(TODAY, 5), note: null, created_at: `${shiftDay(TODAY, -2)}T10:00:00Z` },
    { id: id(11), class_id: klass, student_id: me, memorize_from: null, memorize_to: null, review_from: 5000, review_to: 5050, due: null, note: null, created_at: `${shiftDay(TODAY, 1)}T01:00:00Z` },
    { id: id(12), class_id: klass, student_id: me, memorize_from: 5100, memorize_to: 5110, review_from: 5000, review_to: 5010, due: shiftDay(TODAY, 1), note: null, created_at: `${TODAY}T08:00:00Z` },
    { id: id(13), class_id: klass, student_id: me, memorize_from: 1, memorize_to: 7, review_from: null, review_to: null, due: shiftDay(TODAY, 1), note: null, created_at: `${TODAY}T08:00:00Z` },
    { id: id(14), class_id: other, student_id: other, memorize_from: 8, memorize_to: 20, review_from: null, review_to: null, due: null, note: null, created_at: `${TODAY}T08:00:00Z` },
  ]);
  const done = readDone([{ assignment_id: id(13), student_id: me, done_on: TODAY }]);
  const open = assignedWork(rows, done, me, TODAY).open;
  const names = new Map([[klass, 'Saturday class']]);

  test('open assignments become entries: one per kind, with the class’s name, done and other students’ left out', () => {
    const list = assignedOf(open, TODAY, names);
    expect(list.map((a) => `${a.id.slice(-2)}:${a.kind}`)).toEqual(['12:memorize', '12:review', '10:memorize', '11:review']);
    expect(list.every((a) => a.className === 'Saturday class')).toBe(true);
    expect(list.find((a) => a.id === id(10))).toMatchObject({ kind: 'memorize', range: mulk, due: shiftDay(TODAY, 5), from: shiftDay(TODAY, -2) });
  });

  test('the day it counts from is never after today, and never moves later once held', () => {
    const list = assignedOf(open, TODAY, names);
    // Made "tomorrow" by the server's clock: counted from today.
    expect(list.find((a) => a.id === id(11))!.from).toBe(TODAY);
    // The next day the server's day is no longer ahead, but the phone keeps the day it held.
    const next = assignedOf(open, shiftDay(TODAY, 2), names, list);
    expect(next.find((a) => a.id === id(11))!.from).toBe(TODAY);
    expect(assignedOf(open, shiftDay(TODAY, 2), names).find((a) => a.id === id(11))!.from).toBe(shiftDay(TODAY, 1));
  });

  test('nothing open is nothing assigned', () => {
    expect(assignedOf([], TODAY)).toEqual([]);
  });
});

describe('as goals for the order of new work', () => {
  test('assigned memorization is a range goal by its due day; assigned review is not a goal', () => {
    const goals = assignedGoals([item({ id: 'x', due: null }), item({ id: 'y', kind: 'review' })]);
    expect(goals).toEqual([{ id: 'assigned:x', target: { unit: 'range', start: mulk.start, end: mulk.end }, by: '9999-12-31', from: TODAY }]);
    expect(learningOrder('end', goals)[0]).toEqual(mulk);
  });

  test('it sits among the reciter’s own goals by date, takes none of their places, and can never be saved as one', () => {
    const snapshot = emptySnapshot();
    let own = addGoal([], { unit: 'surah', n: 78 }, shiftDay(TODAY, 10), snapshot, TODAY)!;
    const mixed = orderGoals({ goals: own, assigned: [item({ due: shiftDay(TODAY, 3) }), item({ id: 'late', range: surahRange(80), due: shiftDay(TODAY, 20) })] })!;
    expect(activeGoals(mixed).map((g) => g.id)).toEqual(['assigned:a1', 'g1', 'assigned:late']);
    // The goals reader refuses a range target: an assignment cannot ride into the saved goals.
    expect(readGoals(goalsText(mixed)).map((g) => g.id)).toEqual(['g1']);
    // Ten of the reciter's own are still ten, whatever is assigned.
    for (let n = 79; own.length < MAX_GOALS; n++) own = addGoal(own, { unit: 'surah', n }, shiftDay(TODAY, 30), snapshot, TODAY)!;
    expect(own).toHaveLength(MAX_GOALS);
    expect(addGoal(own, { unit: 'surah', n: 100 }, shiftDay(TODAY, 30), snapshot, TODAY)).toBeNull();
  });

  test('with nothing assigned to memorize the goals are the very same list', () => {
    const goals = addGoal([], { unit: 'surah', n: 78 }, shiftDay(TODAY, 10), emptySnapshot(), TODAY)!;
    expect(orderGoals({ goals })).toBe(goals);
    expect(orderGoals({ goals, assigned: [] })).toBe(goals);
    expect(orderGoals({ goals, assigned: [item({ kind: 'review' })] })).toBe(goals);
    expect(orderGoals({})).toBeUndefined();
  });

  test('helpers: review entries soonest first, and the entry a task’s ranges touch', () => {
    const list = [item({ id: 'r2', kind: 'review', due: null }), item({ id: 'r1', kind: 'review' }), item()];
    expect(assignedReviews(list).map((a) => a.id)).toEqual(['r1', 'r2']);
    expect(assignedIn(list, 'memorize', [{ start: mulk.start + 3, end: mulk.start + 4 }])!.id).toBe('a1');
    expect(assignedIn(list, 'memorize', [{ start: mulk.end + 1, end: mulk.end + 4 }])).toBeNull();
    expect(assignedIn(undefined, 'review', [mulk])).toBeNull();
  });
});

describe('ready to mark done', () => {
  const known = snapshotOf([{ ranges: [mulk], strength: 0.9, reviewedDaysAgo: 3 }]);

  test('memorize: only when every ayah is memorized', () => {
    expect(assignedReady(item(), emptySnapshot())).toBe(false);
    const partly = snapshotOf([{ ranges: [{ start: mulk.start, end: mulk.end - 1 }], strength: 0.9, reviewedDaysAgo: 0 }]);
    expect(assignedReady(item(), partly)).toBe(false);
    expect(assignedReady(item(), known)).toBe(true);
  });

  test('review: every memorized ayah recited since the day it was set; ayahs not memorized are not asked for', () => {
    const review = item({ kind: 'review' });
    expect(assignedReady(review, known)).toBe(false);
    expect(assignedReady({ ...review, from: shiftDay(TODAY, -5) }, known)).toBe(true);
    const recited = withRows(known, rowsFor([mulk], { state: AyahState.Memorized, strength: 0.9, last_reviewed_at: NOW, memorized_at: 0, updated_at: NOW }));
    expect(assignedReady(review, recited)).toBe(true);
    // Half of it never memorized: the half that is, recited, is enough. None memorized is never ready.
    const half = snapshotOf([{ ranges: [{ start: mulk.start, end: mulk.start + 10 }], strength: 0.9, reviewedDaysAgo: 0 }]);
    expect(assignedReady(review, half)).toBe(true);
    expect(assignedReady(review, emptySnapshot())).toBe(false);
  });

  test('an assignment of both kinds needs both; the day the plan holds for it is the one counted from', () => {
    const both = { id: 'a1', memorize: mulk, review: surahRange(68), createdDay: TODAY };
    const all = snapshotOf([{ ranges: [mulk, surahRange(68)], strength: 0.9, reviewedDaysAgo: 2 }]);
    expect(assignmentReady(both, all, NOW)).toBe(false);
    expect(assignmentReady(both, all, NOW, [item({ kind: 'review', range: surahRange(68), from: shiftDay(TODAY, -3) })])).toBe(true);
    expect(assignmentReady({ ...both, review: null }, all, NOW)).toBe(true);
    expect(assignmentReady({ ...both, memorize: null, review: null }, all, NOW)).toBe(false);
  });
});
