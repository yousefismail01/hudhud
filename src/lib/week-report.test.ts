import { pageEquivalents, tenth } from '@/lib/pages';
/**
 * The weekly insights' figures (lib/week-report): each counts exactly what its label says, from the log's own
 * undo records, for any week.
 */
import { passageOfAyah, passageRange, surahRange } from '@/data/quran';
import { AyahState } from '@/lib/strength';
import { consistencyLine, daysLabel, type DetailRow, statesDrawn, retentionCounts, weekInsight, weekReport, type WeekInput, weekTrend } from '@/lib/week-report';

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
    expect(consistencyLine(r)).toBe('The planned day so far');
    expect(daysLabel(r)).toBe('of 1 planned so far');
    expect(daysLabel({ recitedDays: 3, plannedDays: 2, current: false })).toBe('2 planned');
    expect(daysLabel({ recitedDays: 2, plannedDays: 0, current: true })).toBe('recited so far');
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
    expect(consistencyLine(r)).toBe('The planned day so far');
  });

  test('a lighter day is not planned and not missed; a past week is complete', () => {
    const r = weekReport(base([], { day: '2026-11-23', pausedDays: new Set(['2026-11-24']) }));
    expect(r.current).toBe(false);
    expect(r.days[1].state).toBe('lighter');
    expect(r.days.filter((d) => d.state === 'missed')).toHaveLength(6);
    expect(r.plannedDays).toBe(6);
    expect(consistencyLine(r)).toBe('0 of 6 planned days');
  });

  test('nothing planned and nothing recited says nothing', () => {
    expect(consistencyLine(weekReport(base([], { began: null })))).toBeNull();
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
    expect(weekInsight(r, null)).toMatchObject({ text: 'You completed Al-Mulk this week.', surah: 67 });
  });

  test('retention counts attention first, empty groups left out', () => {
    expect(retentionCounts({ attention: 1, developing: 0, strong: 4 })).toEqual([
      { health: 'attention', count: 1 },
      { health: 'strong', count: 4 },
    ]);
  });

  test('the most sections reviewed, only against enough earlier weeks, never a fall', () => {
    const weekOf = (day: string, n: number) => Array.from({ length: n }, (_, i) => review(day, 'old', passageRange(i + 1).start, passageRange(i + 1).end));
    const rows = [...weekOf('2026-11-09', 2), ...weekOf('2026-11-16', 3), ...weekOf('2026-11-23', 1), ...weekOf(SUN, 5)];
    const trend = weekTrend({ ...base(rows), count: 4 });
    const r = weekReport(base(rows));
    expect(weekInsight(r, null, trend)?.text).toBe('Your most sections reviewed in 4 weeks.');
    // Fewer than an earlier week: nothing said.
    const less = weekReport(base(weekOf(SUN, 2)));
    expect(weekInsight(less, null, weekTrend({ ...base([...weekOf('2026-11-16', 3), ...weekOf(SUN, 2)]), count: 4 }))).toBeNull();
  });

  test('better ratings only with enough rated sessions in both weeks; otherwise nothing filler', () => {
    const shaky = Array.from({ length: 4 }, (_, i) => review('2026-11-2' + (3 + i), 'old', 10, 12, 'shaky'));
    const solid = Array.from({ length: 4 }, () => review(SUN, 'old', 10, 12, 'solid'));
    const before = weekReport(base(shaky, { day: '2026-11-23' }));
    const now = weekReport(base(solid));
    expect(weekInsight(now, before)?.text).toBe('More of your recitations were Solid than the week before.');
    expect(weekInsight(weekReport(base(solid.slice(0, 2))), before)).toBeNull();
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
    expect(weekInsight(r, null)).toBeNull();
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
