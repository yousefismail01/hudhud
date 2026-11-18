import { surahRange } from '@/data/quran';
import { answerOf, applyCheck, checksToAsk, checksToMark, checkTime, MAX_ANSWERS, mayApply, NO_CHECKS, readTeacherChecks, withAnswer } from '@/lib/checks';
import { DEFAULT_SETTINGS } from '@/lib/plan';
import type { Check } from '@/lib/social/assignments';
import { emptySnapshot, withRows } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween, CONFIDENCE_STRENGTH, dayKey, shiftDay, strengthAfter } from '@/lib/strength';
import { NOW, rowsFor } from '@/lib/testing';

const DAY_MS = 86_400_000;
const TODAY = dayKey(NOW);
const MULK = surahRange(67);
const settings = { ...DEFAULT_SETTINGS };

/** Al-Mulk memorized at `strength`, last reviewed `ago` days before NOW. */
const held = (strength = 0.9, ago = 10, range = MULK) =>
  withRows(emptySnapshot(), rowsFor([range], { state: AyahState.Memorized, strength, last_reviewed_at: NOW - ago * DAY_MS, memorized_at: 1, updated_at: 1 }));

const input = (rating: 'solid' | 'shaky' | 'weak', day = shiftDay(TODAY, -2), range = MULK) => ({ id: 'c1', range, rating, day });

describe('applyCheck', () => {
  it('moves memorized ayahs as a review rated by the teacher would, credited to the check’s day', () => {
    const snapshot = held(0.9, 10);
    const out = applyCheck({ snapshot, check: input('shaky'), settings, now: NOW });
    const at = checkTime(shiftDay(TODAY, -2), NOW);
    expect(out.time).toBe(at);
    expect(dayKey(at)).toBe(shiftDay(TODAY, -2));
    expect(out.applied).toBe(MULK.end - MULK.start + 1);
    for (const row of out.rows) {
      expect(row.state).toBe(AyahState.Memorized);
      expect(row.strength).toBeCloseTo(strengthAfter(0.9, 'shaky', calendarDaysBetween(NOW - 10 * DAY_MS, at)), 6);
      expect(row.last_reviewed_at).toBe(at);
      expect(row.memorized_at).toBe(1);
    }
  });

  it('never marks an ayah memorized: what is not memorized here is left alone', () => {
    const half = { start: MULK.start, end: MULK.start + 9 };
    const snapshot = held(0.9, 10, half);
    const out = applyCheck({ snapshot, check: input('solid'), settings, now: NOW });
    expect(out.applied).toBe(10);
    expect(out.notMemorized).toBe(MULK.end - MULK.start + 1 - 10);
    expect(out.rows.every((r) => r.ayah_id <= half.end)).toBe(true);
    for (let id = half.end + 1; id <= MULK.end; id++) expect(out.after.state[id]).toBe(AyahState.NotStarted);
  });

  it('leaves the student’s own recitation on the check’s day or later alone: theirs is newer', () => {
    // Recited by the student yesterday; the check is from three days ago.
    const snapshot = held(0.95, 1);
    const out = applyCheck({ snapshot, check: input('weak', shiftDay(TODAY, -3)), settings, now: NOW });
    expect(out.rows).toEqual([]);
    expect(out.applied).toBe(0);
    expect(out.newer).toBe(MULK.end - MULK.start + 1);
    expect(out.after).toBe(snapshot);
    // The same day goes to the student too: a check carries a day, not a time.
    const sameDay = applyCheck({ snapshot: held(0.95, 3), check: input('weak', shiftDay(TODAY, -3)), settings, now: NOW });
    expect(sameDay.applied).toBe(0);
  });

  it('a Forgot check resets as a Forgot review does; a check dated today is credited no later than now', () => {
    const morning = NOW - 4 * 3600_000;
    const out = applyCheck({ snapshot: held(0.9, 10), check: input('weak', dayKey(morning)), settings, now: morning });
    expect(out.time).toBe(morning);
    expect(out.rows[0].strength).toBeCloseTo(CONFIDENCE_STRENGTH.weak, 6);
  });
});

describe('the teacher_checks setting', () => {
  it('reads tolerantly: off and nothing answered unless it says otherwise', () => {
    expect(readTeacherChecks(null)).toEqual(NO_CHECKS);
    expect(readTeacherChecks('{bad')).toEqual(NO_CHECKS);
    expect(readTeacherChecks('[1]')).toEqual(NO_CHECKS);
    expect(readTeacherChecks('{"auto": "yes", "answers": [{"id": "a", "how": "applied", "on": "2026-11-16"}, {"id": 3}, {"id": "b", "how": "maybe", "on": "2026-11-16"}]}')).toEqual({
      auto: false,
      answers: [{ id: 'a', how: 'applied', on: '2026-11-16' }],
    });
  });

  it('records one answer a check, the newest kept, at most MAX_ANSWERS', () => {
    let state = withAnswer(NO_CHECKS, 'a', 'declined', TODAY);
    state = withAnswer(state, 'a', 'applied', TODAY);
    expect(state.answers).toEqual([{ id: 'a', how: 'applied', on: TODAY }]);
    expect(answerOf(state, 'a')).toBe('applied');
    expect(answerOf(state, 'b')).toBeNull();
    for (let i = 0; i < MAX_ANSWERS + 5; i++) state = withAnswer(state, `x${i}`, 'declined', TODAY);
    expect(state.answers).toHaveLength(MAX_ANSWERS);
    expect(readTeacherChecks(JSON.stringify(state))).toEqual(state);
  });
});

describe('which checks to ask about', () => {
  const ME = '00000000-0000-4000-8000-000000000001';
  const OTHER = '00000000-0000-4000-8000-000000000002';
  const CLASS = '00000000-0000-4000-8000-000000000103';
  const check = (id: string, extra: Partial<Check> = {}): Check => ({ id, classId: CLASS, studentId: ME, teacherId: null, day: '2026-11-10', range: MULK, rating: 'shaky', note: null, appliedOn: null, ...extra });
  const classes = new Set([CLASS]);

  it('the student’s own, in their classes, not applied anywhere nor answered here, oldest first', () => {
    const list = [
      check('b', { day: '2026-11-12' }),
      check('a'),
      check('mine-applied', { appliedOn: '2026-11-11' }),
      check('theirs', { studentId: OTHER }),
      check('other-class', { classId: OTHER }),
      check('declined'),
    ];
    const state = withAnswer(NO_CHECKS, 'declined', 'declined', TODAY);
    expect(checksToAsk(list, ME, classes, state).map((c) => c.id)).toEqual(['a', 'b']);
  });

  it('applied here but not on the server: told again; declined can still be applied', () => {
    const list = [check('a'), check('b'), check('c', { appliedOn: '2026-11-11' })];
    let state = withAnswer(NO_CHECKS, 'a', 'applied', TODAY);
    state = withAnswer(state, 'b', 'declined', TODAY);
    expect(checksToMark(list, ME, state).map((c) => c.id)).toEqual(['a']);
    expect(mayApply(list[1], ME, state)).toBe(true);
    expect(mayApply(list[0], ME, state)).toBe(false);
    expect(mayApply(list[2], ME, state)).toBe(false);
    expect(mayApply(list[1], OTHER, state)).toBe(false);
  });
});
