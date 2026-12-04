/**
 * A trifle (plan.ts OLD_TRIFLE_MINUTES): older review that would be the walk alone
 * reaching one stretch of a few seconds makes no task that day. What these keep:
 * the threshold's edges, the stretch is never dropped (the walk is not moved, so
 * it is read first next time), and it waits at most TRIFLE_WAIT_DAYS past its own
 * due day and never into its deadline.
 */
import { AYAH_LINES, juzRange, passageOfAyah, passageRange, surahRange } from '@/data/quran';
import { type Agenda, buildPlan, DEFAULT_SETTINGS, deadlineDays, explainPlan, FRESH_SHARE, NO_AGENDA, passageOutlook, type PlanSettings, type Task, TRIFLE_WAIT_DAYS } from '@/lib/plan';
import { type Snapshot } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween, DAY_MS } from '@/lib/strength';
import { NOW, snapshotOf, type Part } from '@/lib/testing';
import { describeLong, type Pattern, type SimDay, simulate } from '@/lib/testing-sim';

const SETTINGS: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 20, direction: 'juz', goal: 'keep' };

/**
 * One passage memorized, standard: `stretch` last reviewed `age` days ago, the rest of it today
 * (so not asked for again: FRESH_SHARE), and the walk saved at the stretch's first ayah.
 */
function scene(stretch: number[], age: number, extra: Part[] = [], only = false): { snapshot: Snapshot; agenda: Agenda } {
  const passage = passageOfAyah(stretch[0]);
  const { start, end } = passageRange(passage);
  const parts: Part[] = [];
  if (!only) for (let id = start; id <= end; id++) if (!stretch.includes(id)) parts.push({ ranges: [{ start: id, end: id }], strength: 0.9, reviewedDaysAgo: 0 });
  for (const id of stretch) parts.push({ ranges: [{ start: id, end: id }], strength: 0.9, reviewedDaysAgo: age });
  return { snapshot: snapshotOf([...parts, ...extra]), agenda: { ...NO_AGENDA, walk: stretch[0] } };
}

const oldOf = (plan: Task[]) => plan.find((t) => t.kind === 'old');
const covers = (task: Task | undefined, ids: number[]) => !!task && ids.every((id) => task.ranges.some((r) => r.start <= id && id <= r.end));
const trifleOf = (snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda) => explainPlan(snapshot, settings, now, [], agenda).trace.trifle;
const outlookOf = (snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda, passage: number) =>
  passageOutlook(snapshot, settings, now, agenda).find((p) => p.passage === passage)!;

/** The first age at which the stretch is asked for again (FRESH_SHARE of its passage's interval): a day it may wait. */
function askedAge(stretch: number[], extra: Part[] = [], only = false): number {
  const probe = scene(stretch, 1, extra, only);
  const o = outlookOf(probe.snapshot, SETTINGS, NOW, probe.agenda, passageOfAyah(stretch[0]));
  return Math.max(1, Math.floor(o.intervalDays * FRESH_SHARE));
}

/** Al-Ghashiyah 26, the ayah of the case that led to the rule: under one line. */
const GHASHIYAH_26 = surahRange(88).end;

describe('the threshold', () => {
  it('Al-Ghashiyah 26 alone is a trifle, and its walk position is kept', () => {
    expect(AYAH_LINES[GHASHIYAH_26]).toBeLessThan(1);
    const { snapshot, agenda } = scene([GHASHIYAH_26], askedAge([GHASHIYAH_26]));
    const plan = buildPlan(snapshot, SETTINGS, NOW, agenda);
    expect(oldOf(plan)).toBeUndefined();
    expect(trifleOf(snapshot, SETTINGS, NOW, agenda)).toEqual({ passage: passageOfAyah(GHASHIYAH_26), ranges: [{ start: GHASHIYAH_26, end: GHASHIYAH_26 }] });
  });

  it('is a task at exactly 0.1 minutes and above, a trifle just under', () => {
    const { snapshot, agenda } = scene([GHASHIYAH_26], askedAge([GHASHIYAH_26]));
    // Minutes are linear in the review pace: find the pace that makes the ayah 0.1 minutes.
    const big = oldOf(buildPlan(snapshot, { ...SETTINGS, speed: { review: 10, fresh: 1 } }, NOW, agenda))!;
    const unit = (big.minutes ?? 0) / 10;
    const at = (review: number) => oldOf(buildPlan(snapshot, { ...SETTINGS, speed: { review, fresh: 1 } }, NOW, agenda));
    expect(at((0.1 / unit) * 0.999)).toBeUndefined();
    expect(at((0.1 / unit) * 1.001)?.minutes).toBeGreaterThan(0.1);
    // Exactly at the threshold: some pace in the last bits of 0.1 / unit gives 0.1 itself, and that is a task.
    let exact = false;
    for (let k = -8; k <= 8; k++) {
      const task = at((0.1 / unit) * (1 + k * Number.EPSILON));
      if (task) expect(task.minutes).toBeGreaterThanOrEqual(0.1);
      if (task?.minutes === 0.1) exact = true;
    }
    expect(exact).toBe(true);
  });

  it('an isolated ayah (the only one memorized in its passage) waits too, and comes back by the bound', () => {
    const { start, end } = juzRange(30);
    let id = start;
    for (let k = start; k <= end; k++) if (AYAH_LINES[k] < AYAH_LINES[id]) id = k;
    const { snapshot, agenda } = scene([id], askedAge([id], [], true), [], true);
    expect(oldOf(buildPlan(snapshot, SETTINGS, NOW, agenda))).toBeUndefined();
    const o = outlookOf(snapshot, SETTINGS, NOW, agenda, passageOfAyah(id));
    const bound = Math.min(o.intervalDays + TRIFLE_WAIT_DAYS, deadlineDays(o.tier, o.intervalDays));
    const late = scene([id], bound, [], true);
    expect(covers(oldOf(buildPlan(late.snapshot, SETTINGS, NOW, late.agenda)), [id])).toBe(true);
  });

  it('two short ayahs apart in one passage are one trifle, named as two ranges, and read together later', () => {
    // In Juz 'Amma: ayahs a and a + 2 of one passage, short enough together, the only ones memorized in their surah
    // (old review reads a surah through, so the gap is an ayah not memorized).
    const { start, end } = juzRange(30);
    let a = 0;
    for (let id = start; id + 2 <= end && !a; id++) {
      if (passageOfAyah(id) === passageOfAyah(id + 2) && AYAH_LINES[id] + AYAH_LINES[id + 2] < 0.9) a = id;
    }
    expect(a).toBeGreaterThan(0);
    const { snapshot, agenda } = scene([a, a + 2], askedAge([a, a + 2], [], true), [], true);
    expect(oldOf(buildPlan(snapshot, SETTINGS, NOW, agenda))).toBeUndefined();
    expect(trifleOf(snapshot, SETTINGS, NOW, agenda)?.ranges).toEqual([
      { start: a, end: a },
      { start: a + 2, end: a + 2 },
    ]);
    const o = outlookOf(snapshot, SETTINGS, NOW, agenda, passageOfAyah(a));
    const due = scene([a, a + 2], o.intervalDays + TRIFLE_WAIT_DAYS, [], true);
    const task = oldOf(buildPlan(due.snapshot, SETTINGS, NOW, due.agenda));
    expect(covers(task, [a, a + 2])).toBe(true);
    expect(covers(task, [a + 1])).toBe(false);
  });

  it('at a surah’s end: a trifle alone, and read on into the next surah once that has review due', () => {
    const fajr = passageRange(passageOfAyah(surahRange(89).start));
    // Al-Fajr's first passage recited today: nothing to read with Al-Ghashiyah 26.
    const fresh = scene([GHASHIYAH_26], askedAge([GHASHIYAH_26]), [{ ranges: [fajr], strength: 0.9, reviewedDaysAgo: 0 }]);
    expect(oldOf(buildPlan(fresh.snapshot, SETTINGS, NOW, fresh.agenda))).toBeUndefined();
    // Recited 12 days ago: the walk reads Al-Ghashiyah 26 and goes on into Al-Fajr, one task.
    const due = scene([GHASHIYAH_26], askedAge([GHASHIYAH_26]), [{ ranges: [fajr], strength: 0.9, reviewedDaysAgo: 12 }]);
    const task = oldOf(buildPlan(due.snapshot, SETTINGS, NOW, due.agenda));
    expect(covers(task, [GHASHIYAH_26, fajr.start])).toBe(true);
    expect(task!.ranges[0].start).toBe(GHASHIYAH_26);
    expect(task!.resume).toBeGreaterThan(fajr.start);
  });
});

describe('the wait is bounded', () => {
  it('day after day with nothing recited: waits only to its due day plus TRIFLE_WAIT_DAYS, never into its deadline', () => {
    // Al-Ghashiyah 26 alone memorized in its passage. (With the rest of the passage memorized and recited the same day,
    // the rest comes due with it, behind where the walk stands: it is read that day with it, no trifle: below.)
    const { snapshot, agenda } = scene([GHASHIYAH_26], 0, [], true);
    const passage = passageOfAyah(GHASHIYAH_26);
    let pastDue = 0;
    let firstTask = -1;
    for (let day = 1; day <= 90 && firstTask < 0; day++) {
      const now = NOW + day * DAY_MS;
      const plan = buildPlan(snapshot, SETTINGS, now, agenda);
      const o = outlookOf(snapshot, SETTINGS, now, agenda, passage);
      const age = calendarDaysBetween(snapshot.reviewedAt[GHASHIYAH_26], now);
      if (covers(oldOf(plan), [GHASHIYAH_26])) {
        firstTask = day;
        // Never later than its due day plus the wait, and never late.
        expect(age).toBeLessThanOrEqual(o.intervalDays + TRIFLE_WAIT_DAYS);
        expect(age).toBeLessThanOrEqual(deadlineDays(o.tier, o.intervalDays));
        continue;
      }
      // Not offered: either not asked for yet (recited lately), or a trifle within its bound.
      const trifle = trifleOf(snapshot, SETTINGS, now, agenda);
      if (trifle) {
        expect(age + 1).toBeLessThanOrEqual(deadlineDays(o.tier, o.intervalDays));
        if (age >= o.intervalDays) pastDue++;
      }
    }
    expect(firstTask).toBeGreaterThan(0);
    // Here the bound is what ends the wait: three days past due, then a task.
    expect(pastDue).toBe(TRIFLE_WAIT_DAYS);
  });

  it('the rest of its passage, behind where the walk stands and due with it, is read with it the day it is due (E41 review)', () => {
    const { snapshot, agenda } = scene([GHASHIYAH_26], 0);
    const passage = passageRange(passageOfAyah(GHASHIYAH_26));
    for (let day = 1; day <= 90; day++) {
      const now = NOW + day * DAY_MS;
      const o = outlookOf(snapshot, SETTINGS, now, agenda, passageOfAyah(GHASHIYAH_26));
      if (calendarDaysBetween(snapshot.reviewedAt[GHASHIYAH_26], now) < o.intervalDays) continue;
      const ids = Array.from({ length: passage.end - passage.start + 1 }, (_, k) => passage.start + k);
      expect(covers(oldOf(buildPlan(snapshot, SETTINGS, now, agenda)), ids)).toBe(true);
      return;
    }
    throw new Error('never due');
  });

  it('a trifle whose passage is late, or whose ayahs are a day from their deadline, is a task', () => {
    const passage = passageOfAyah(GHASHIYAH_26);
    const probe = scene([GHASHIYAH_26], askedAge([GHASHIYAH_26]));
    const o = outlookOf(probe.snapshot, SETTINGS, NOW, probe.agenda, passage);
    const deadline = deadlineDays(o.tier, o.intervalDays);
    for (const age of [deadline, deadline + 1, deadline + 20]) {
      const { snapshot, agenda } = scene([GHASHIYAH_26], age);
      expect(covers(oldOf(buildPlan(snapshot, SETTINGS, NOW, agenda)), [GHASHIYAH_26])).toBe(true);
    }
  });

  it('a stretch never reviewed has no clock to wait by: it is a task', () => {
    const { snapshot, agenda } = scene([GHASHIYAH_26], askedAge([GHASHIYAH_26]));
    const copy: Snapshot = { ...snapshot, reviewedAt: snapshot.reviewedAt.slice() };
    copy.reviewedAt[GHASHIYAH_26] = 0;
    expect(covers(oldOf(buildPlan(copy, SETTINGS, NOW, agenda)), [GHASHIYAH_26])).toBe(true);
  });
});

/**
 * A run of the plan as the store runs it, watching every trifle: each waits within its bound, and
 * once it may wait no more the day's plan reads it (unless something else read it first).
 */
function watch(settings: PlanSettings, pattern: Pattern, days: number) {
  type Waiting = { ids: number[]; since: number; at: number[] };
  const waiting = new Map<number, Waiting>();
  let trifles = 0;
  let longest = 0;
  const violations: string[] = [];
  const onDay = (d: SimDay) => {
    // Stretches waiting from an earlier day: read since (by anything), offered today, or waiting again within the bound.
    const old = oldOf(d.plan);
    const trifle = old ? undefined : explainPlan(d.before, d.settings, d.time, [], d.agenda).trace.trifle;
    for (const [key, w] of waiting) {
      if (w.ids.some((id, k) => d.before.reviewedAt[id] !== w.at[k])) waiting.delete(key);
      else if (covers(old, w.ids)) waiting.delete(key);
      else if (!trifle || trifle.ranges[0].start !== w.ids[0]) {
        // Not a trifle today and not offered: the walk has not come to it yet (or its passage rests out of the
        // lap and is passed like any resting passage). Never past its deadline.
        const o = d.outlook.get(passageOfAyah(w.ids[0]));
        const age = calendarDaysBetween(Math.min(...w.at), d.time);
        if (o && age > deadlineDays(o.tier, o.intervalDays)) violations.push(`day ${d.day}: ${w.ids[0]} waiting since day ${w.since}, past its deadline and not offered`);
      }
    }
    if (!trifle) return;
    trifles++;
    const ids = trifle.ranges.flatMap((r) => Array.from({ length: r.end - r.start + 1 }, (_, k) => r.start + k));
    const o = d.outlook.get(trifle.passage)!;
    const oldest = Math.min(...ids.map((id) => d.before.reviewedAt[id]));
    const age = calendarDaysBetween(oldest, d.time);
    if (age >= o.intervalDays + TRIFLE_WAIT_DAYS) violations.push(`day ${d.day}: ${ids[0]} waits ${age - o.intervalDays} days past due`);
    if (age + 1 > deadlineDays(o.tier, o.intervalDays)) violations.push(`day ${d.day}: ${ids[0]} waits into its deadline`);
    // Where the walk stands, or ahead of it: tomorrow's walk comes to it before anything after it.
    if (d.agenda.walk !== null && ids[0] < d.agenda.walk) violations.push(`day ${d.day}: ${ids[0]} is behind the walk (${d.agenda.walk})`);
    const w = waiting.get(ids[0]) ?? { ids, since: d.day, at: ids.map((id) => d.before.reviewedAt[id]) };
    waiting.set(ids[0], w);
    longest = Math.max(longest, Math.max(0, age - o.intervalDays + 1));
  };
  const { snapshot } = simulate({ start: snapshotOf([]), settings, days, pattern, onDay });
  // Coverage: every memorized ayah has been reviewed (or memorized) at some point, and none is still waiting unread.
  let never = 0;
  for (let id = 1; id < snapshot.state.length; id++) if (snapshot.state[id] === AyahState.Memorized && !snapshot.reviewedAt[id]) never++;
  return { trifles, longest, violations, never };
}

describe('over a run of the plan', () => {
  it.each([
    [5, 'solid'],
    [15, 'partial'],
  ] as [number, Pattern][])('a beginner from An-Naba on %i minutes (%s), a year: every trifle within its bound, read when owed', (minutes, pattern) => {
    const r = watch({ ...DEFAULT_SETTINGS, minutes, direction: 'juz' }, pattern, 365);
    // Since old review reads whole surahs (walkWhole) the walk leaves no few-second tails, and these runs, which had
    // trifles under the passage-by-passage walk, have none; the bounds are checked all the same.
    expect(r.trifles).toBe(0);
    expect(r.violations).toEqual([]);
    expect(r.never).toBe(0);
    expect(r.longest).toBeLessThanOrEqual(TRIFLE_WAIT_DAYS);
  });
});

describeLong('trifles over a year', () => {
  const cases: [number, Pattern, Partial<PlanSettings>][] = [];
  for (const minutes of [5, 10, 15, 20, 30, 45]) for (const pattern of ['solid', 'mixed', 'skips', 'partial'] as Pattern[]) cases.push([minutes, pattern, { direction: 'juz' }]);
  for (const minutes of [5, 10, 15, 30, 45, 60]) for (const pattern of ['solid', 'mixed', 'skips', 'partial'] as Pattern[]) cases.push([minutes, pattern, { direction: 'juz', focus: 'new' }]);
  cases.push([5, 'solid', { direction: 'end' }], [10, 'solid', { direction: 'end' }], [10, 'mixed', { direction: 'start' }], [60, 'partial', { direction: 'juz' }]);
  it.each(cases)('%i min, %s, %j: every trifle within its bound, none dropped', (minutes, pattern, extra) => {
    const r = watch({ ...DEFAULT_SETTINGS, minutes, ...extra }, pattern, 365);
    expect(r.violations).toEqual([]);
    expect(r.never).toBe(0);
    expect(r.longest).toBeLessThanOrEqual(TRIFLE_WAIT_DAYS);
  });
});
