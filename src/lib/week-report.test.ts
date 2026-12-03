import { pageEquivalents, tenth } from '@/lib/pages';
/**
 * The weekly insights' figures (lib/week-report): each counts exactly what its label says, from the log's own
 * undo records, for any week.
 */
import { passageOfAyah, passageRange, surahRange } from '@/data/quran';
import { AyahState } from '@/lib/strength';
import { hasPerfectWeek } from '@/lib/game';
import { daysAsSet } from '@/lib/schedule';
import { consistencyHeadline, type DetailRow, MIN_RATED_FOR_SHARE, qualitySummary, statesDrawn, valueOf, weekDaysFigure, weekInsight, weekReport, type WeekInput, weekTrend, wholeShares } from '@/lib/week-report';

// Monday 2026-11-30 to Sunday 2026-12-06 (lib/calendar); "today" is Thursday 2026-12-03.
const SUN = '2026-11-30';
const TODAY = '2026-12-03';
const at = (day: string) => new Date(`${day}T12:00:00`).getTime();
const ALL = [true, true, true, true, true, true, true];

/** New lines from `start` to `end` never learned before, rated `rating`. */
const learn = (day: string, start: number, end: number, rating = 'solid', noor = 40): DetailRow => ({ day, kind: 'new', rating, noor, at: at(day), undo: JSON.stringify({ p: { n: 1, r: rating, b: [[start, end]] } }) });
/** A review of `start`..`end`, memorized before. */
const review = (day: string, kind: string, start: number, end: number, rating = 'solid'): DetailRow => ({
  day,
  kind,
  rating,
  noor: 20,
  at: at(day),
  undo: JSON.stringify({ p: { n: 0, r: rating, b: [[start, end, AyahState.Memorized, 0.9, at('2026-11-02'), at('2026-10-02')]] } }),
});

const base = (rows: DetailRow[], over: Partial<WeekInput> = {}): WeekInput => ({
  rows,
  day: TODAY,
  today: TODAY,
  activeDays: ALL,
  frozenDays: new Set(),
  pausedDays: new Set(),
  began: '2026-10-02',
  memorizedNow: () => false,
  ...over,
});

const mulk = surahRange(67);

describe('what each figure counts', () => {
  test('ayahs memorized are distinct ayahs the week turned memorized, never sessions', () => {
    // Three sessions; the third repeats two ayahs of the second (already memorized by then: its prior says so).
    const again: DetailRow = { ...review('2026-12-02', 'new', mulk.start + 3, mulk.start + 4), kind: 'new' };
    const r = weekReport(base([learn(SUN, mulk.start, mulk.start + 2), learn('2026-12-01', mulk.start + 3, mulk.start + 4), again]));
    expect(r.newAyahs).toBe(5);
    expect(r.activity.find((a) => a.kind === 'new')).toMatchObject({ sessions: 3, ayahs: 5 });
  });

  test('lines rated Forgot were not learned', () => {
    const r = weekReport(base([learn(SUN, mulk.start, mulk.start + 2, 'weak')]));
    expect(r.newAyahs).toBe(0);
  });

  test('relearned ayahs are counted apart from new ones', () => {
    const relearn: DetailRow = { day: SUN, kind: 'relearn', rating: 'solid', noor: 10, at: at(SUN), undo: JSON.stringify({ p: { n: 1, r: 'solid', b: [[mulk.start, mulk.start + 1, AyahState.Memorizing, 0, 0, 0]] } }) };
    const r = weekReport(base([relearn]));
    expect(r.newAyahs).toBe(0);
    expect(r.relearnedAyahs).toBe(2);
  });

  test('sections reviewed are distinct sections, however often each came round', () => {
    const p = passageRange(passageOfAyah(mulk.start));
    const r = weekReport(base([review(SUN, 'old', p.start, p.end), review('2026-12-01', 'old', p.start, p.end), review('2026-12-02', 'recent', p.start, p.end)]));
    expect(r.sections).toBe(1);
    expect(r.activity.map((a) => [a.kind, a.sessions, a.sections])).toEqual([
      ['old', 2, 1],
      ['recent', 1, 1],
    ]);
  });

  test('a row with no undo record makes its figure unknown, never a guess', () => {
    const r = weekReport(base([{ day: SUN, kind: 'old', rating: 'solid', noor: 5, at: at(SUN), undo: null }]));
    expect(r.sections).toBeNull();
    expect(r.sessions).toBe(1);
  });

  test('ratings are per session, reading never rated; Noor is each row once', () => {
    const read: DetailRow = { day: SUN, kind: 'read', rating: 'solid', noor: 7, at: at(SUN), undo: JSON.stringify({ k: { s: SUN, f: 1, t: 8, c: 0 } }) };
    const r = weekReport(base([learn(SUN, mulk.start, mulk.start), review(SUN, 'old', 10, 12, 'shaky'), read]));
    expect(r.ratings).toEqual({ solid: 1, shaky: 1, weak: 0 });
    expect(r.noor).toBe(40 + 20 + 7);
    expect(r.activity.find((a) => a.kind === 'read')!.pages).toBeGreaterThan(0);
  });

  test('rows outside the week are not counted', () => {
    const r = weekReport(base([learn('2026-11-29', mulk.start, mulk.start + 5), learn('2026-12-07', mulk.start, mulk.start + 5)]));
    expect(r.sessions).toBe(0);
    expect(r.newAyahs).toBe(0);
  });
});

describe('the days of the week', () => {
  test('each state is told apart, and today unrecited never counts against the week', () => {
    const days = [true, true, false, true, true, true, true]; // Tuesday a rest day (settings.days is Sunday first)
    const r = weekReport(base([learn(SUN, mulk.start, mulk.start)], { activeDays: days, frozenDays: new Set(['2026-12-02']) }));
    expect(r.days.map((d) => d.state)).toEqual(['recited', 'rest', 'freeze', 'today', 'ahead', 'ahead', 'ahead']);
    // Monday only: Tuesday is rest, Wednesday's freeze is excused (owner, 2026-12-02), today not yet.
    expect(r.plannedDays).toBe(1);
    expect(r.recitedDays).toBe(1);
    expect(r.plannedRecited).toBe(1);
    expect(consistencyHeadline(r, TODAY)).toMatchObject({ headline: 'On track', line: 'Recited on the planned day so far. Today counts once you recite.' });
    expect(statesDrawn(r)).toEqual(['recited', 'freeze', 'rest', 'today', 'ahead']);
  });

  test('a date skipped by travel is its own mark: not planned, not missed, not rest (lib/travel)', () => {
    // Tuesday the 1st skipped by a flight east; Wednesday the 2nd a plain miss.
    const r = weekReport(base([learn(SUN, mulk.start, mulk.start)], { travelDays: new Set(['2026-12-01']) }));
    expect(r.days[1].state).toBe('travel');
    expect(r.days[2].state).toBe('missed');
    // Monday and Wednesday planned; Tuesday never.
    expect(r.plannedDays).toBe(2);
    expect(statesDrawn(r)).toContain('travel');
  });

  test('today counts once recited', () => {
    const r = weekReport(base([learn(TODAY, mulk.start, mulk.start)], { began: TODAY }));
    expect(r.days.map((d) => d.state).slice(0, 4)).toEqual(['before', 'before', 'before', 'recited']);
    expect(r.plannedDays).toBe(1);
    expect(consistencyHeadline(r, TODAY)).toMatchObject({ headline: 'On track', line: 'Recited on the planned day so far.' });
  });

  test('a lighter day is not planned and not missed; a past week is complete', () => {
    const r = weekReport(base([], { day: '2026-11-23', pausedDays: new Set(['2026-11-24']) }));
    expect(r.current).toBe(false);
    expect(r.days[1].state).toBe('lighter');
    expect(r.days.filter((d) => d.state === 'missed')).toHaveLength(6);
    expect(r.plannedDays).toBe(6);
    expect(consistencyHeadline(r, TODAY)).toEqual({ headline: 'No recitation this week', line: '6 planned days this week.', spoken: 'No recitation this week. 6 planned days this week.' });
  });
});

describe('the trend and Hudhud', () => {
  test('the trend is the weeks ending with the one asked, oldest first, the current one marked', () => {
    const trend = weekTrend({ ...base([learn('2026-11-17', mulk.start, mulk.start + 9), learn(SUN, mulk.start + 10, mulk.start + 11)]), count: 3 });
    expect(trend.map((w) => [w.start, w.newAyahs, w.current])).toEqual([
      ['2026-11-16', 10, false],
      ['2026-11-23', 0, false],
      ['2026-11-30', 2, true],
    ]);
  });

  test('a surah the week completed comes first', () => {
    const r = weekReport(base([learn(SUN, mulk.start, mulk.end)], { memorizedNow: (id) => id >= mulk.start && id <= mulk.end }));
    expect(r.finished).toEqual([67]);
    expect(weekInsight(r)).toMatchObject({ text: 'You completed Al-Mulk this week.', surah: 67 });
  });

  test('the most sections reviewed, only against enough earlier weeks, never a fall', () => {
    const weekOf = (day: string, n: number) => Array.from({ length: n }, (_, i) => review(day, 'old', passageRange(i + 1).start, passageRange(i + 1).end));
    const rows = [...weekOf('2026-11-09', 2), ...weekOf('2026-11-16', 3), ...weekOf('2026-11-23', 1), ...weekOf(SUN, 5)];
    const trend = weekTrend({ ...base(rows), count: 4 });
    const r = weekReport(base(rows));
    expect(weekInsight(r, trend)?.text).toBe('Your most sections reviewed in 4 weeks.');
    // Fewer than an earlier week: nothing said.
    const less = weekReport(base(weekOf(SUN, 2)));
    expect(weekInsight(less, weekTrend({ ...base([...weekOf('2026-11-16', 3), ...weekOf(SUN, 2)]), count: 4 }))).toBeNull();
  });

  test('ratings and every planned day are not for Hudhud to say again (Recitation quality and the headline say them)', () => {
    const shaky = Array.from({ length: 5 }, (_, i) => review('2026-11-2' + (3 + i), 'old', 10, 12, 'shaky'));
    const solid = Array.from({ length: 5 }, () => review(SUN, 'old', 10, 12, 'solid'));
    expect(weekInsight(weekReport(base(solid)), [])).toBeNull();
    expect(weekInsight(weekReport(base(shaky, { day: '2026-11-23' })))).toBeNull();
  });
});

describe('QA findings (2026-12-03)', () => {
  test('a logged stretch holding forgotten and never-learned ayahs: the figure and the rows agree', () => {
    const mixed: DetailRow = { day: SUN, kind: 'new', rating: 'solid', noor: 30, at: at(SUN), undo: JSON.stringify({ p: { n: 1, r: 'solid', b: [[mulk.start, mulk.start, AyahState.Memorizing, 0, 0, 0], [mulk.start + 1, mulk.start + 3]] } }) };
    const r = weekReport(base([mixed]));
    expect(r.newAyahs).toBe(3);
    expect(r.relearnedAyahs).toBe(1);
    expect(r.activity.find((a) => a.kind === 'new')!.ayahs).toBe(3);
  });

  test('a completed surah is said only beside the week holding today', () => {
    const r = weekReport(base([learn('2026-11-24', mulk.start, mulk.end)], { day: '2026-11-24', memorizedNow: (id) => id >= mulk.start && id <= mulk.end }));
    expect(r.finished).toEqual([67]);
    expect(weekInsight(r)).toBeNull();
  });

  test('a reading with no record leaves the pages unknown, never zero', () => {
    const r = weekReport(base([{ day: SUN, kind: 'read', rating: 'read', noor: 5, at: at(SUN), undo: '{}' }]));
    expect(r.activity.find((a) => a.kind === 'read')!.pages).toBeNull();
  });
});

describe('reading as recorded (owner, 2026-12-02)', () => {
  test('a reading outside a khatm counts by its record; overlapping ranges in one session count once', () => {
    const outside: DetailRow = { day: SUN, kind: 'read', rating: 'read', noor: 5, at: at(SUN), undo: JSON.stringify({ r: { g: [[1, 7], [5, 7]], a: 0, e: at(SUN), s: 300, k: false } }) };
    const page = weekReport(base([outside])).activity.find((a) => a.kind === 'read')!.pages;
    const once = weekReport(base([{ ...outside, undo: JSON.stringify({ r: { g: [[1, 7]], a: 0, e: at(SUN), s: 300, k: false } }) }])).activity.find((a) => a.kind === 'read')!.pages;
    expect(page).toBe(once);
    expect(page).toBeGreaterThan(0);
  });

  test('reading volume is page equivalents: the same pages read in two sessions count twice', () => {
    const session = (n: number): DetailRow => ({ day: SUN, kind: 'read', rating: 'read', noor: 5, at: at(SUN) + n, undo: JSON.stringify({ r: { g: [[1, 148]], a: 0, e: at(SUN), s: 300, k: false } }) });
    const one = weekReport(base([session(0)])).activity.find((a) => a.kind === 'read')!.pages!;
    const two = weekReport(base([session(0), session(1)])).activity.find((a) => a.kind === 'read')!.pages!;
    expect(one).toBe(tenth(pageEquivalents([{ start: 1, end: 148 }])));
    expect(two).toBeCloseTo(2 * one, 1);
  });
});

describe('weekly consistency in words (owner, 2026-12-02)', () => {
  const recitedOn = (days: string[]) => days.map((d) => review(d, 'old', 10, 12));
  const LAST = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'];

  test('a completed week recited on every planned day is a perfect week', () => {
    const r = weekReport(base(recitedOn(LAST), { day: LAST[0] }));
    expect(r.perfect).toBe(true);
    expect(consistencyHeadline(r, TODAY)).toMatchObject({ headline: 'A perfect week', line: 'All 7 planned days recited.' });
  });

  test('at least 80% of a completed week is a strong week; fewer is building; never "1 of 1"', () => {
    expect(consistencyHeadline(weekReport(base(recitedOn(LAST.slice(0, 6)), { day: LAST[0] })), TODAY)).toMatchObject({ headline: 'A strong week', line: '6 of 7 planned days recited.' });
    expect(consistencyHeadline(weekReport(base(recitedOn(LAST.slice(0, 3)), { day: LAST[0] })), TODAY)).toMatchObject({ headline: 'Building consistency', line: '3 of 7 planned days recited.' });
    // Recited on a rest day too: added, never counted as a planned day.
    const restSunday = [true, true, true, true, true, true, true].map((_, i) => i !== 0);
    const r = weekReport(base(recitedOn(LAST.slice(0, 2).concat(LAST[6])), { day: LAST[0], activeDays: restSunday }));
    expect(consistencyHeadline(r, TODAY).line).toBe('2 of 6 planned days recited, plus 1 more day.');
  });

  test('planned days are matched day by day, never by count (audit F2)', () => {
    // Set days Monday to Thursday; recited Monday, Tuesday, Wednesday and Saturday; Thursday not.
    const monThu = [false, true, true, true, true, false, false];
    const r = weekReport(base(recitedOn([LAST[0], LAST[1], LAST[2], LAST[5]]), { day: LAST[0], activeDays: monThu }));
    expect([r.recitedDays, r.plannedDays, r.plannedRecited, r.perfect]).toEqual([4, 4, 3, false]);
    expect(consistencyHeadline(r, TODAY)).toMatchObject({ headline: 'Building consistency', line: '3 of 4 planned days recited, plus 1 more day.' });
  });

  test('the week holding today: underway, on track or building, "so far", today never counted before it is recited', () => {
    // Monday only today (Monday is today): underway.
    expect(consistencyHeadline(weekReport(base([], { today: SUN, day: SUN })), SUN)).toMatchObject({ headline: 'Your week is underway', line: 'No planned days so far. Today counts once you recite.' });
    const on = weekReport(base(recitedOn([SUN, '2026-12-01', '2026-12-02'])));
    expect(consistencyHeadline(on, TODAY)).toMatchObject({ headline: 'On track', line: 'All 3 planned days recited so far. Today counts once you recite.' });
    const some = weekReport(base(recitedOn([SUN])));
    expect(consistencyHeadline(some, TODAY)).toMatchObject({ headline: 'Building consistency', line: '1 of 3 planned days recited so far. Today counts once you recite.' });
    const none = weekReport(base([]));
    expect(consistencyHeadline(none, TODAY)).toMatchObject({ headline: 'Your week is underway', line: 'No recitation on the 3 planned days so far. Today counts once you recite.' });
    // A week holding today is never perfect, even with every day so far recited.
    expect(on.perfect).toBe(false);
  });

  test('the words never say "missed" and the spoken form is headline then line', () => {
    const r = weekReport(base(recitedOn([SUN])));
    const c = consistencyHeadline(r, TODAY);
    expect(c.spoken).toBe(`${c.headline}. ${c.line}`);
    expect(c.spoken).not.toMatch(/miss/i);
  });

  test('perfect agrees with lib/game hasPerfectWeek on the same week (rest, lighter, frozen; begun mid-week)', () => {
    // A small deterministic generator: every week of 2026-11-23 with random recited, rest, frozen and lighter days.
    let seed = 7;
    const next = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let run = 0; run < 400; run++) {
      const active = Array.from({ length: 7 }, () => next() > 0.25);
      const recited = LAST.filter(() => next() > 0.2);
      const frozen = new Set(LAST.filter(() => next() > 0.85));
      const paused = new Set(LAST.filter(() => next() > 0.9));
      const began = next() > 0.8 ? LAST[3] : '2026-10-02';
      const r = weekReport(base(recitedOn(recited), { day: LAST[0], activeDays: active, frozenDays: frozen, pausedDays: paused, began }));
      expect(r.perfect).toBe(hasPerfectWeek(new Set(recited), at(TODAY), active, frozen, paused));
    }
  });
});

describe('the perfect week before the schedule was kept (audit F5)', () => {
  test('a day with no known set days is read by the earliest schedule, as hasPerfectWeek reads it through daysAsSet', () => {
    const LAST = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'];
    // History kept from Thursday 2026-11-26, Monday a rest day (Sunday first); Monday to Wednesday are untracked.
    const history = [{ from: '2026-11-26', days: [true, false, true, true, true, true, true] }];
    const setOn = (day: string) => (day >= history[0].from ? history[0].days : null);
    const recited = LAST.slice(1); // Tuesday to Sunday; Monday not recited.
    const rows = recited.map((d) => review(d, 'old', 10, 12));
    const r = weekReport(base(rows, { day: LAST[0], activeDays: setOn, earliestDays: history[0].days }));
    expect(r.perfect).toBe(hasPerfectWeek(new Set(recited), at(TODAY), daysAsSet(history, ALL)));
    expect(r.perfect).toBe(true);
    expect(consistencyHeadline(r, TODAY)).toMatchObject({ headline: 'A perfect week', line: 'All 4 planned days recited, plus 2 more days.' });
    // Untracked days are never planned: only Thursday to Sunday count.
    expect(r.plannedDays).toBe(4);
    // Without the earliest schedule the untracked Monday is not excused (the conservative reading).
    expect(weekReport(base(rows, { day: LAST[0], activeDays: setOn })).perfect).toBe(false);
    // A whole week untracked yet perfect by the earliest schedule: the line says the days recited, never "No planned days".
    const untracked = weekReport(base(LAST.map((d) => review(d, 'old', 10, 12)), { day: LAST[0], activeDays: () => null, earliestDays: ALL }));
    expect([untracked.perfect, untracked.plannedDays]).toEqual([true, 0]);
    expect(consistencyHeadline(untracked, TODAY).line).toBe('Recited on 7 days.');
    const someUntracked = weekReport(base([review(LAST[0], 'old', 10, 12)], { day: LAST[0], activeDays: () => null, earliestDays: ALL }));
    expect(consistencyHeadline(someUntracked, TODAY)).toMatchObject({ headline: 'Recited on 1 day', line: 'Your set days were not tracked yet this week.' });
  });
});

describe('recitation quality in words', () => {
  test('one session is said as itself, never 100%', () => {
    expect(qualitySummary({ solid: 1, shaky: 0, weak: 0 })).toEqual({ rated: 1, shares: null, headline: '1 session rated, Solid', spoken: '1 session rated, Solid', comparison: null, short: 'Solid', label: '1 session rated' });
    expect(qualitySummary({ solid: 0, shaky: 0, weak: 1 }).headline).toBe('1 session rated, Forgot');
  });

  test('below MIN_RATED_FOR_SHARE: counts, no shares', () => {
    expect(MIN_RATED_FOR_SHARE).toBe(5);
    expect(qualitySummary({ solid: 3, shaky: 1, weak: 0 })).toMatchObject({ rated: 4, shares: null, headline: '3 of 4 rated Solid', spoken: '3 of 4 rated Solid. 4 sessions rated: 3 Solid, 1 Shaky.' });
    expect(qualitySummary({ solid: 3, shaky: 0, weak: 0 }).headline).toBe('All 3 rated Solid');
    expect(qualitySummary({ solid: 0, shaky: 2, weak: 1 }).headline).toBe('3 sessions rated');
  });

  test('enough rated sessions: a whole-percent share of Solid that adds up to 100', () => {
    const q = qualitySummary({ solid: 8, shaky: 1, weak: 1 });
    expect(q).toMatchObject({ rated: 10, shares: { solid: 80, shaky: 10, weak: 10 }, headline: '80% Solid', short: '80%', label: 'Solid' });
    expect(qualitySummary({ solid: 3, shaky: 1, weak: 0 })).toMatchObject({ short: '3 of 4', label: 'rated Solid' });
    expect(wholeShares({ solid: 1, shaky: 1, weak: 1 })).toEqual({ solid: 34, shaky: 33, weak: 33 });
    expect(qualitySummary({ solid: 6, shaky: 0, weak: 0 }).headline).toBe('All 6 rated Solid');
  });

  test('a comparison only when both weeks have enough and Solid moved 10 points or more', () => {
    const before = { solid: 5, shaky: 5, weak: 0 };
    expect(qualitySummary({ solid: 8, shaky: 2, weak: 0 }, before).comparison).toBe('More of your sessions were Solid than the week before.');
    expect(qualitySummary({ solid: 2, shaky: 8, weak: 0 }, before).comparison).toBe('Fewer of your sessions were Solid than the week before.');
    expect(qualitySummary({ solid: 5, shaky: 4, weak: 0 }, before).comparison).toBeNull();
    // Too few in either week: nothing said.
    expect(qualitySummary({ solid: 4, shaky: 0, weak: 0 }, before).comparison).toBeNull();
    expect(qualitySummary({ solid: 8, shaky: 2, weak: 0 }, { solid: 0, shaky: 4, weak: 0 }).comparison).toBeNull();
    expect(qualitySummary({ solid: 8, shaky: 2, weak: 0 }, null).comparison).toBeNull();
  });

  test('nothing rated', () => {
    expect(qualitySummary({ solid: 0, shaky: 0, weak: 0 })).toMatchObject({ rated: 0, shares: null, comparison: null });
  });
});

describe('the trend carries reading', () => {
  test('page equivalents per week: 0 without reading, the figure with it', () => {
    const read: DetailRow = { day: SUN, kind: 'read', rating: 'read', noor: 5, at: at(SUN), undo: JSON.stringify({ r: { g: [[1, 148]], a: 0, e: at(SUN), s: 300, k: false } }) };
    const trend = weekTrend({ ...base([read]), count: 2 });
    expect(trend.map((w) => valueOf(w, 'read'))).toEqual([0, tenth(pageEquivalents([{ start: 1, end: 148 }]))]);
  });
});

describe('the week in a few words (Q-030)', () => {
  it('says planned days recited while they say more than the days recited', () => {
    expect(weekDaysFigure({ plannedDays: 4, plannedRecited: 3, recitedDays: 3 })).toEqual({ value: '3 of 4', label: 'planned days', spoken: '3 of 4 planned days recited so far' });
    expect(weekDaysFigure({ plannedDays: 1, plannedRecited: 1, recitedDays: 1 }).label).toBe('planned day');
  });

  it('says the days recited alone once more were recited than planned, or none were planned', () => {
    expect(weekDaysFigure({ plannedDays: 1, plannedRecited: 1, recitedDays: 3 })).toEqual({ value: '3', label: 'days recited', spoken: '3 days recited' });
    expect(weekDaysFigure({ plannedDays: 0, plannedRecited: 0, recitedDays: 1 })).toEqual({ value: '1', label: 'day recited', spoken: '1 day recited' });
  });
});
