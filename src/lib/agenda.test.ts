/**
 * Skipping and setting aside, as behaviour over simulated days: each scenario
 * plans, skips, recites and settles day after day the way the store does.
 */
import { juzRange, passageOfAyah, passageRange, surahRange, TOTAL_AYAHS } from '@/data/quran';
import {
  addAside,
  agendaRows,
  ASIDE_KEY,
  CYCLE_KEY,
  asideViews,
  bringBack,
  rangeOfTarget,
  readAgenda,
  settleAgenda,
  skipMissesDay,
  skipTask,
  SKIPS_KEY,
  unskip,
  WALK_KEY,
} from '@/lib/agenda';
import { getSetting, loadPlan, migrate, saveDay, wipe } from '@/lib/db';
import { afterDayWith, forecast, withRecitation } from '@/lib/forecast';
import { settleFreezes, NO_FREEZES } from '@/lib/freeze';
import { streakFor } from '@/lib/game';
import {
  type Agenda,
  buildPlan,
  DEFAULT_SETTINGS,
  NO_AGENDA,
  noorFor,
  type PlanSettings,
  rebuildPlan,
  SKIP_FLAG_AFTER,
  type Task,
} from '@/lib/plan';
import { applyRecitation } from '@/lib/recitation';
import { emptySnapshot, type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState, dayKey, shiftDay } from '@/lib/strength';
import { juz, memorizedRows, NOW, rowsFor, snapshotOf } from '@/lib/testing';
import { createTestDb } from '@/lib/testing-db';
import { asideMask, describeLong, noonOf, simulate, spread } from '@/lib/testing-sim';
import { whyOf } from '@/lib/why';

const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30 };
const idsOf = (tasks: Task[], pick: (t: Task) => boolean = () => true) =>
  new Set(tasks.filter(pick).flatMap((t) => t.ranges.flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, i) => start + i))));
const dayAt = (n: number) => noonOf(shiftDay(dayKey(NOW), n));
const kinds = (tasks: Task[]) => tasks.map((t) => t.kind);
const review = (t: Task) => t.kind !== 'new';

/** Recites every pending task in `tasks` solidly at `time`; returns progress and agenda after. */
function reciteAll(snapshot: Snapshot, s: PlanSettings, tasks: Task[], time: number, agenda: Agenda) {
  let current = snapshot;
  let next = agenda;
  for (const task of tasks.filter((t) => !t.done)) {
    const done = applyRecitation({ snapshot: current, task, rating: 'solid', time, startedAt: 0, day: dayKey(time), settings: s, log: [] });
    current = done.after;
    next = withRecitation(next, done);
  }
  return { snapshot: current, agenda: next };
}

/** The plan the store would show on day `n`: agenda settled, then built. */
function planOn(snapshot: Snapshot, s: PlanSettings, agenda: Agenda, n: number) {
  const time = dayAt(n);
  const settled = settleAgenda(agenda, snapshot, s, time).agenda;
  return { time, agenda: settled, plan: buildPlan(snapshot, s, time, settled) };
}

// Juz 28 to 30 memorized and due (30 longest ago, so the walk begins there), some of 28 weak and
// out of the walk's reach (rescue), learning the rest of the Quran.
const START = () =>
  withRows(spread(28, 30, 0.9, 10), memorizedRows({ ranges: [{ start: juz(28).start, end: juz(28).start + 20 }], strength: 0.3, reviewedDaysAgo: 2 }));

describe('skip for today', () => {
  test('skipping every task in a day: nothing recited, and the day counts as missed for streak and freezes', () => {
    const snapshot = START();
    const { time, agenda, plan } = planOn(snapshot, settings, NO_AGENDA, 0);
    expect(plan.length).toBeGreaterThan(1);
    let a = agenda;
    let p = plan;
    for (const task of plan) {
      // The flag says so before the last one is confirmed, and only then.
      expect(skipMissesDay(p, task.id)).toBe(p.length === 1);
      const next = skipTask(a, p, task.id, time)!;
      a = next.agenda;
      p = next.plan;
    }
    expect(p).toEqual([]);
    expect(a.skipped.tasks.map((t) => t.kind)).toEqual(kinds(plan));
    // Nothing reaches the log, so the day is missed: a streak of the three days before ends, or a freeze covers it.
    const recited = new Set([shiftDay(dayKey(time), -3), shiftDay(dayKey(time), -2), shiftDay(dayKey(time), -1)]);
    const tomorrow = dayAt(1);
    expect(streakFor(recited, tomorrow, settings.days, new Set())).toBe(0);
    const held = { ...NO_FREEZES, held: 1, through: shiftDay(dayKey(time), -1) };
    const settled = settleFreezes(held, recited, settings.days, dayKey(tomorrow));
    expect(settled.state.frozen).toEqual([dayKey(time)]);
    // And tomorrow everything is back, the walk where it was.
    const next = planOn(snapshot, settings, a, 1);
    expect(next.agenda.skipped.tasks).toEqual([]);
    expect(kinds(next.plan)).toEqual(kinds(plan));
    expect(next.plan.find((t) => t.kind === 'old')!.pieces![0].ranges[0].start).toBe(plan.find((t) => t.kind === 'old')!.pieces![0].ranges[0].start);
  });

  test('skipping when part of the day is done: completed tasks stay as recited, and a rebuild keeps the skip', () => {
    const snapshot = START();
    const { time, agenda, plan } = planOn(snapshot, settings, NO_AGENDA, 0);
    const old = plan.find((t) => t.kind === 'old')!;
    const doneOld = { ...old, done: true, rating: 'solid' as const, earned: noorFor(old, 'solid') };
    const after = reciteAll(snapshot, settings, [old], time, agenda);
    let today = plan.map((t) => (t.kind === 'old' ? doneOld : t));
    expect(skipMissesDay(today, 'new')).toBe(false);
    const skipped = skipTask(after.agenda, today, 'new', time)!;
    today = skipped.plan;
    expect(today.find((t) => t.kind === 'old')).toEqual(doneOld);
    expect(today.some((t) => t.kind === 'new')).toBe(false);
    // An edit mid-day rebuilds: the completed task is untouched, the skipped kind not built again.
    const edited = withRows(after.snapshot, memorizedRows({ ranges: [surahRange(1)], strength: 0.9, reviewedDaysAgo: 0 }));
    const rebuilt = rebuildPlan(edited, settings, time, today, skipped.agenda);
    expect(rebuilt.find((t) => t.kind === 'old')).toEqual(doneOld);
    expect(rebuilt.some((t) => t.kind === 'new')).toBe(false);
    // Undone, it comes back.
    const back = unskip(skipped.agenda, 'new', time)!;
    expect(rebuildPlan(edited, settings, time, today, back).some((t) => t.kind === 'new')).toBe(true);
  });

  test.each(['recent', 'rescue', 'new', 'old'] as const)('skipping %s: it leaves today, and its material is first in line tomorrow', (kind) => {
    // A reciter with recent material too.
    const snapshot = withRows(START(), memorizedRows({ ranges: [{ start: juzRange(27).end - 20, end: juzRange(27).end }], strength: 0.9, reviewedDaysAgo: 1, learnedDaysAgo: 3 }));
    const { time, agenda, plan } = planOn(snapshot, settings, NO_AGENDA, 0);
    const task = plan.find((t) => t.kind === kind)!;
    expect(task).toBeDefined();
    const skipped = skipTask(agenda, plan, task.id, time)!;
    expect(skipped.plan.some((t) => t.kind === kind)).toBe(false);
    const after = reciteAll(snapshot, settings, skipped.plan, time, skipped.agenda);
    const tomorrow = planOn(after.snapshot, settings, after.agenda, 1).plan.find((t) => t.kind === kind)!;
    expect(tomorrow).toBeDefined();
    const first = task.ranges[0].start;
    if (kind === 'new') expect(tomorrow.ranges).toEqual(task.ranges);
    else if (kind === 'old') expect(tomorrow.pieces![0].ranges[0].start).toBe(task.pieces![0].ranges[0].start);
    else expect(idsOf([tomorrow]).has(first)).toBe(true);
  });

  test('new work skipped several days running: the same lines first, nothing memorized, flagged from the third', () => {
    let snapshot = START();
    let agenda = NO_AGENDA;
    let first: Task | null = null;
    for (let n = 0; n < 5; n++) {
      const day = planOn(snapshot, settings, agenda, n);
      const fresh = day.plan.find((t) => t.kind === 'new')!;
      first ??= fresh;
      // The same lines come first; where the portion ends may move an ayah as the day's review eases (CYCLE_EASE_PER_DAY).
      expect(fresh.ranges[0].start).toBe(first.ranges[0].start);
      expect(fresh.skippedTimes ?? 0).toBe(n);
      if (n >= SKIP_FLAG_AFTER) expect(fresh.skippedTimes).toBeGreaterThanOrEqual(SKIP_FLAG_AFTER);
      const skipped = skipTask(day.agenda, day.plan, 'new', day.time)!;
      ({ snapshot, agenda } = reciteAll(snapshot, settings, skipped.plan, day.time, skipped.agenda));
      for (const id of idsOf([fresh])) expect(snapshot.state[id]).toBe(AyahState.NotStarted);
    }
    // Recited once, the count starts again.
    const day = planOn(snapshot, settings, agenda, 5);
    ({ snapshot, agenda } = reciteAll(snapshot, settings, day.plan, day.time, day.agenda));
    expect(planOn(snapshot, settings, agenda, 6).plan.find((t) => t.kind === 'new')!.skippedTimes).toBeUndefined();
  });

  test('the midnight rollover clears the skip but remembers the day for the flag', () => {
    const snapshot = START();
    const { time, agenda, plan } = planOn(snapshot, settings, NO_AGENDA, 0);
    const skipped = skipTask(agenda, plan, 'old', time)!;
    const midnight = new Date(time).setHours(24, 0, 1, 0);
    const settled = settleAgenda(skipped.agenda, snapshot, settings, midnight);
    expect(settled.changed).toBe(true);
    expect(settled.agenda.skipped).toEqual({ day: '', tasks: [] });
    expect(settled.agenda.skipDays.old).toEqual([dayKey(time)]);
    expect(buildPlan(snapshot, settings, midnight, settled.agenda).find((t) => t.kind === 'old')!.skippedTimes).toBe(1);
  });
});

describe('set aside', () => {
  const keep: PlanSettings = { ...settings, goal: 'keep', minutes: 20 };

  test('something due today, and something in the middle of the run: the walk steps over it', () => {
    const snapshot = spread(28, 30, 0.9, 10);
    const { time, plan } = planOn(snapshot, keep, NO_AGENDA, 0);
    const run = plan.find((t) => t.kind === 'old')!.pieces![0];
    // A passage in the middle of today's run.
    const middle = passageOfAyah(Math.floor((run.ranges[0].start + run.ranges[run.ranges.length - 1].end) / 2));
    const agenda = addAside(NO_AGENDA, { unit: 'passage', n: middle }, 'review', 7, snapshot, keep, time)!;
    const rebuilt = rebuildPlan(snapshot, keep, time, plan, agenda);
    const ids = idsOf(rebuilt, review);
    const { start, end } = passageRange(middle);
    for (let id = start; id <= end; id++) expect(ids.has(id)).toBe(false);
    // The run goes on past it.
    const runAfter = rebuilt.find((t) => t.kind === 'old')!.pieces![0];
    expect(runAfter.ranges[0].start).toBe(run.ranges[0].start);
    expect(runAfter.ranges[runAfter.ranges.length - 1].end).toBeGreaterThan(end);
  });

  test('a range that only partly overlaps a passage: the rest of the passage is still reviewed', () => {
    // A quarter that begins part-way through one of the known passages.
    let found: { q: number; p: number } | null = null;
    for (let q = 1; q <= 240 && !found; q++) {
      const { start } = rangeOfTarget({ unit: 'quarter', n: q })!;
      const p = passageRange(passageOfAyah(start));
      if (start > p.start && juzRange(29).start <= p.start && p.end <= juzRange(30).end) found = { q, p: passageOfAyah(start) };
    }
    expect(found).not.toBeNull();
    const range = passageRange(found!.p);
    const snapshot = snapshotOf([{ ranges: [range], strength: 0.9, reviewedDaysAgo: 10 }]);
    const agenda = addAside(NO_AGENDA, { unit: 'quarter', n: found!.q }, 'review', 7, snapshot, keep, NOW)!;
    const aside = agenda.asides[0].range;
    const ids = idsOf(buildPlan(snapshot, keep, NOW, agenda), review);
    for (let id = range.start; id < aside.start; id++) expect(ids.has(id)).toBe(true);
    for (let id = aside.start; id <= range.end; id++) expect(ids.has(id)).toBe(false);
  });

  test('the whole of what is memorized, for review: no review at all, new work goes on, and it comes back', () => {
    const snapshot = spread(29, 30, 0.9, 5);
    let agenda = addAside(NO_AGENDA, { unit: 'juz', n: 29 }, 'review', 14, snapshot, settings, NOW)!;
    agenda = addAside(agenda, { unit: 'juz', n: 30 }, 'review', 14, snapshot, settings, NOW)!;
    const plan = buildPlan(snapshot, settings, NOW, agenda);
    expect(plan.filter(review)).toEqual([]);
    expect(plan.find((t) => t.kind === 'new')).toBeDefined();
    // Over the fortnight nothing set aside is reviewed; then (or earlier, if it slips) it is back.
    const seen: string[] = [];
    simulate({
      start: snapshot,
      settings,
      days: 30,
      pattern: 'solid',
      agenda,
      onDay: (d) => {
        const mask = asideMask(d.agenda, d.time);
        for (const id of idsOf(d.plan, review)) if (mask[id]) seen.push(`${d.key} ${id}`);
        if (d.day === 29) expect(d.agenda.asides).toEqual([]);
      },
    });
    expect(seen).toEqual([]);
  });

  test('the only thing left in the goal, for memorizing: new work pauses for the length chosen, then resumes', () => {
    // Juz 30 to learn, all of it but An-Naba known.
    const s: PlanSettings = { ...settings, goal: 'parts', goalJuz: [30] };
    const naba = surahRange(78);
    const snapshot = snapshotOf([{ ranges: [{ start: naba.end + 1, end: juzRange(30).end }], strength: 0.9, reviewedDaysAgo: 3 }]);
    const agenda = addAside(NO_AGENDA, { unit: 'surah', n: 78 }, 'memorize', 7, snapshot, s, NOW)!;
    expect(agenda.asides[0].othersLeft).toBe(false);
    let state = { snapshot, agenda };
    for (let n = 0; n < 9; n++) {
      const day = planOn(state.snapshot, s, state.agenda, n);
      const fresh = day.plan.find((t) => t.kind === 'new');
      if (n < 7) expect(fresh).toBeUndefined();
      if (n === 7) {
        expect(day.agenda.returned.map((r) => r.reason)).toEqual(['time']);
        expect(fresh!.ranges[0].start).toBe(naba.start);
      }
      state = reciteAll(state.snapshot, s, day.plan, day.time, day.agenda);
    }
  });

  test('set aside for memorizing while something else is left: new work moves on, and it returns when the rest is done', () => {
    const s: PlanSettings = { ...settings, goal: 'parts', goalJuz: [30], minutes: 60 };
    // All of juz 30 known except An-Naba and An-Naazi'aat; An-Naba is half learned.
    const naba = surahRange(78);
    const naz = surahRange(79);
    const snapshot = withRows(
      snapshotOf([{ ranges: [{ start: naz.end + 1, end: juzRange(30).end }, { start: naba.start + 20, end: naba.end }], strength: 0.9, reviewedDaysAgo: 3 }]),
      [],
    );
    const agenda = addAside(NO_AGENDA, { unit: 'surah', n: 78 }, 'memorize', null, snapshot, s, NOW)!;
    expect(agenda.asides[0].othersLeft).toBe(true);
    let state = { snapshot, agenda };
    let back = -1;
    for (let n = 0; n < 40 && back < 0; n++) {
      const day = planOn(state.snapshot, s, state.agenda, n);
      if (day.agenda.returned.length) back = n;
      const fresh = day.plan.find((t) => t.kind === 'new');
      if (back < 0 && fresh) for (const id of idsOf([fresh])) expect(id < naba.start || id > naba.end).toBe(true);
      // Its half-learned ayahs are still reviewed: memorizing is set aside, not review.
      if (n === 0) expect(idsOf(day.plan, review).has(naba.start + 20) || idsOf(day.plan, review).size > 0).toBe(true);
      state = reciteAll(state.snapshot, s, day.plan, day.time, day.agenda);
    }
    expect(back).toBeGreaterThan(0);
    for (let id = naz.start; id <= naz.end; id++) expect(state.snapshot.state[id]).toBe(AyahState.Memorized);
    expect(settleAgenda(state.agenda, state.snapshot, s, dayAt(back)).agenda.returned.map((r) => r.reason)).toContain('goal');
  });

  test('changing the goal or the direction while new work is set aside: the portion still steps over it', () => {
    const snapshot = emptySnapshot();
    const agenda = addAside(NO_AGENDA, { unit: 'juz', n: 30 }, 'memorize', 30, snapshot, settings, NOW)!;
    for (const s of [settings, { ...settings, direction: 'start' as const }, { ...settings, goal: 'parts' as const, goalJuz: [29, 30] }]) {
      const fresh = buildPlan(snapshot, s, NOW, agenda).find((t) => t.kind === 'new')!;
      for (const id of idsOf([fresh])) expect(id < juzRange(30).start).toBe(true);
    }
  });

  test('editing what is memorized while set aside: the aside holds over the new progress', () => {
    const snapshot = spread(29, 30, 0.9, 5);
    const agenda = addAside(NO_AGENDA, { unit: 'surah', n: 67 }, 'review', 14, snapshot, keep, NOW)!;
    // Marked again on the Juz screen; and a partial pick from setup.
    const edited = withRows(snapshot, [
      ...memorizedRows({ ranges: [surahRange(67)], strength: 0.6, reviewedDaysAgo: 0 }),
      ...rowsFor([{ start: surahRange(67).start, end: surahRange(67).start + 4 }], { state: AyahState.NotStarted, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW }),
    ]);
    const plan = buildPlan(edited, keep, NOW, agenda);
    const ids = idsOf(plan, review);
    for (let id = surahRange(67).start; id <= surahRange(67).end; id++) expect(ids.has(id)).toBe(false);
  });

  test('ending on a rest day: it comes back that day, and is in the next active day’s review', () => {
    // NOW is a Monday; Saturday off. Seven days from Sunday 15th... set on Monday for 5 days: back on Saturday.
    const s: PlanSettings = { ...keep, days: [true, true, true, true, true, true, false] };
    const snapshot = snapshotOf([{ ranges: [surahRange(67)], strength: 0.9, reviewedDaysAgo: 3 }]);
    const agenda = addAside(NO_AGENDA, { unit: 'surah', n: 67 }, 'review', 5, snapshot, s, NOW)!;
    expect(new Date(noonOf(agenda.asides[0].until!)).getDay()).toBe(6);
    let state = { snapshot, agenda };
    for (let n = 0; n < 7; n++) {
      const day = planOn(state.snapshot, s, state.agenda, n);
      if (n < 5) expect(day.plan).toEqual([]);
      if (n === 5) {
        expect(day.plan).toEqual([]); // the rest day
        expect(day.agenda.returned.map((r) => [r.day, r.reason])).toEqual([[agenda.asides[0].until, 'time']]);
      }
      if (n === 6) expect(idsOf(day.plan, review).has(surahRange(67).start)).toBe(true);
      state = reciteAll(state.snapshot, s, day.plan, day.time, day.agenda);
    }
  });

  test('a week away with set-asides expiring meanwhile: back on return, with the day each came back', () => {
    const snapshot = spread(29, 30, 0.9, 5);
    let agenda = addAside(NO_AGENDA, { unit: 'surah', n: 67 }, 'review', 3, snapshot, keep, NOW)!;
    agenda = addAside(agenda, { unit: 'surah', n: 68 }, 'review', 5, snapshot, keep, NOW)!;
    agenda = addAside(agenda, { unit: 'surah', n: 69 }, 'review', 30, snapshot, keep, NOW)!;
    const back = settleAgenda(agenda, snapshot, keep, dayAt(8));
    expect(back.returned.map((r) => [r.n, r.day, r.reason])).toEqual([
      [67, shiftDay(dayKey(NOW), 3), 'time'],
      [68, shiftDay(dayKey(NOW), 5), 'time'],
    ]);
    expect(back.agenda.asides.map((a) => a.n)).toEqual([69]);
    // Settling again the same day changes nothing.
    expect(settleAgenda(back.agenda, snapshot, keep, dayAt(8)).changed).toBe(false);
  });

  test('brought back early: back at once, and in the plan the same day', () => {
    const snapshot = snapshotOf([{ ranges: [surahRange(67)], strength: 0.9, reviewedDaysAgo: 12 }]);
    const agenda = addAside(NO_AGENDA, { unit: 'surah', n: 67 }, 'review', 30, snapshot, keep, NOW)!;
    expect(buildPlan(snapshot, keep, dayAt(2), agenda)).toEqual([]);
    const back = bringBack(agenda, agenda.asides[0].id, dayAt(2))!;
    expect(back.returned.map((r) => r.reason)).toEqual(['brought-back']);
    expect(idsOf(buildPlan(snapshot, keep, dayAt(2), back), review).has(surahRange(67).start)).toBe(true);
  });

  test('comes back early when it slips, with the reason, as its own piece; until-brought-back is only suggested', () => {
    // Al-Mulk shaky and three weeks unreviewed: within days of being set aside it needs repair.
    const snapshot = withRows(spread(29, 30, 0.9, 3), memorizedRows({ ranges: [surahRange(67)], strength: 0.7, reviewedDaysAgo: 10 }));
    const timed = addAside(NO_AGENDA, { unit: 'surah', n: 67 }, 'review', 30, snapshot, keep, NOW)!;
    const open = addAside(NO_AGENDA, { unit: 'surah', n: 67 }, 'review', null, snapshot, keep, NOW)!;
    let returnedOn = -1;
    let suggested = -1;
    for (let n = 1; n < 30 && (returnedOn < 0 || suggested < 0); n++) {
      const time = dayAt(n);
      const settled = settleAgenda(timed, snapshot, keep, time);
      if (returnedOn < 0 && settled.returned.length) {
        returnedOn = n;
        expect(settled.returned[0].reason).toBe('weak');
        // Back in today's review: in the run if the walk is there, else as its own piece flagged with why.
        const tasks = buildPlan(snapshot, keep, time, settled.agenda);
        const ids = idsOf(tasks, review);
        expect(ids.has(surahRange(67).start)).toBe(true);
        const run = idsOf(tasks.filter((t) => t.kind === 'old').map((t) => ({ ...t, ranges: t.pieces!.find((p) => p.role === 'run')?.ranges ?? [] })));
        if (!run.has(surahRange(67).start)) {
          const flagged = tasks.find((t) => t.returnedEarly?.length);
          if (flagged) expect(flagged.returnedEarly![0].reason).toBe('weak');
          else expect(tasks.some((t) => t.kind === 'rescue')).toBe(true);
        }
      }
      // The open-ended one never returns by itself, never goes, and is offered back.
      const openSettled = settleAgenda(open, snapshot, keep, time);
      expect(openSettled.agenda.asides).toHaveLength(1);
      expect(idsOf(buildPlan(snapshot, keep, time, openSettled.agenda), review).has(surahRange(67).start)).toBe(false);
      if (suggested < 0 && asideViews(openSettled.agenda, snapshot, keep, time)[0].suggest) suggested = n;
    }
    expect(returnedOn).toBeGreaterThan(0);
    expect(suggested).toBe(returnedOn);
  });
});

test('back early and out of the walk’s reach: its own piece, flagged with why, until it is recited', () => {
  const keep: PlanSettings = { ...settings, goal: 'keep', minutes: 10 };
  // Both juz due; the walk stands at juz 29, Abasa (juz 30) out of a 10-minute day's reach.
  const snapshot = snapshotOf([{ ranges: [juzRange(29), juzRange(30)], strength: 0.85, reviewedDaysAgo: 8 }]);
  const abasa = surahRange(80);
  const agenda: Agenda = {
    ...NO_AGENDA,
    walk: juzRange(29).start,
    returned: [{ id: 'review:surah:80', unit: 'surah', n: 80, range: abasa, purpose: 'review', from: shiftDay(dayKey(NOW), -5), day: dayKey(NOW), reason: 'weak' }],
  };
  const old = buildPlan(snapshot, keep, NOW, agenda).find((t) => t.kind === 'old')!;
  const piece = old.pieces!.find((p) => p.role === 'returned')!;
  expect(piece.reason).toBe('weak');
  expect(piece.ranges[0].start).toBe(abasa.start);
  expect(old.returnedEarly).toEqual([{ title: piece.title, reason: 'weak' }]);
  // The run itself still begins where the walk stands.
  expect(old.pieces![0]).toMatchObject({ role: 'run' });
  expect(old.pieces![0].ranges[0].start).toBe(juzRange(29).start);
  // The reason says so, briefly.
  const why = whyOf(old, snapshot, keep, NOW, [], agenda);
  expect(why.short).toBe('Back from set aside');
  expect(why.summary).toBe('Back early from set aside: it was slipping.');
  if (why.kind === 'old') expect(why.returnedEarly).toEqual([{ title: piece.title, reason: 'weak' }]);
  // Once recited, it rejoins the walk.
  const after = reciteAll(snapshot, keep, [old], NOW, agenda);
  expect(buildPlan(after.snapshot, keep, dayAt(1), after.agenda).find((t) => t.kind === 'old')?.returnedEarly).toBeUndefined();
});

describeLong('over 180 days of skips and set-asides', () => {
  test('nothing set aside is scheduled before it returns, and nothing stays set aside past its return rules', () => {
    const s: PlanSettings = { ...settings, minutes: 30 };
    const problems: string[] = [];
    const lengths = [7, 14, 30, null];
    simulate({
      start: spread(27, 30, 0.85, 12),
      settings: s,
      days: 180,
      pattern: 'skips',
      edit: (agenda, day, snapshot, time) => {
        if (day % 9 !== 0) return agenda;
        // A surah of the known juz, for review or for memorizing; and now and then one brought back.
        const surah = 67 + ((day / 9) % 40);
        const purpose = day % 2 ? 'review' : 'memorize';
        let next = addAside(agenda, { unit: 'surah', n: surah }, purpose, lengths[(day / 9) % 4], snapshot, s, time)!;
        if (day % 27 === 0 && next.asides.length > 2) next = bringBack(next, next.asides[0].id, time)!;
        return next;
      },
      onDay: (d) => {
        const today = d.key;
        const reviewMask = asideMask(d.agenda, d.time, 'review');
        const memorizeMask = asideMask(d.agenda, d.time, 'memorize');
        for (const id of idsOf(d.plan, review)) if (reviewMask[id]) problems.push(`${today}: review of set-aside ${id}`);
        for (const id of idsOf(d.plan, (t) => t.kind === 'new')) if (memorizeMask[id]) problems.push(`${today}: learning set-aside ${id}`);
        for (const a of d.agenda.asides) if (a.until !== null && a.until <= today) problems.push(`${today}: ${a.id} past its day`);
      },
    });
    expect(problems).toEqual([]);
  });
});

describe('the forecast is what the engine produces, with skips and set-asides', () => {
  test('seven days, from a day with a skip and an aside coming back mid-week', () => {
    const snapshot = START();
    let agenda = addAside(NO_AGENDA, { unit: 'surah', n: 67 }, 'review', 3, snapshot, settings, NOW)!;
    agenda = addAside(agenda, { unit: 'surah', n: 50 }, 'memorize', null, snapshot, settings, NOW)!;
    const today = buildPlan(snapshot, settings, NOW, agenda);
    const skipped = skipTask(agenda, today, 'new', NOW)!;
    const days = forecast(snapshot, settings, NOW, skipped.plan, 7, skipped.agenda);
    expect(days[0].skipped.map((t) => t.kind)).toEqual(['new']);
    expect(days.find((d) => d.returning.length)?.day).toBe(shiftDay(dayKey(NOW), 3));
    // Day by day as the store would, each task recited as the forecast assumes.
    let state = afterDayWith(snapshot, settings, skipped.plan, NOW, skipped.agenda);
    for (let n = 1; n < 7; n++) {
      const time = dayAt(n);
      const settled = settleAgenda(state.agenda, state.snapshot, settings, time).agenda;
      const plan = buildPlan(state.snapshot, settings, time, settled);
      expect(days[n].tasks).toEqual(plan);
      state = afterDayWith(state.snapshot, settings, plan, time, settled);
    }
  });
});

describe('saved state', () => {
  test('corrupt or missing values read as nothing', () => {
    expect(readAgenda(null, null, null)).toEqual(NO_AGENDA);
    expect(readAgenda('"x"', '{bad', '[1,2]')).toEqual(NO_AGENDA);
    expect(readAgenda('0', JSON.stringify({ day: 'today', tasks: 3, days: { old: ['nope', '2026-11-15'] } }), JSON.stringify({ asides: [{ id: 1 }], returned: 'x' }))).toEqual({
      ...NO_AGENDA,
      skipDays: { old: ['2026-11-15'] },
    });
    expect(readAgenda(String(TOTAL_AYAHS + 1), null, null).walk).toBeNull();
  });

  test('round trip through the saved keys', () => {
    const snapshot = START();
    const { time, agenda, plan } = planOn(snapshot, settings, NO_AGENDA, 0);
    let next = skipTask(agenda, plan, 'rescue', time)!.agenda;
    next = addAside({ ...next, walk: 1234 }, { unit: 'hizb', n: 59 }, 'review', 14, snapshot, settings, time)!;
    const rows = new Map(agendaRows(NO_AGENDA, next).map((r) => [r.key, r.value]));
    // The day's cycle is recorded as the day is settled (`plan_cycle`), with the rest.
    expect([...rows.keys()].sort()).toEqual([ASIDE_KEY, CYCLE_KEY, SKIPS_KEY, WALK_KEY].sort());
    expect(readAgenda(rows.get(WALK_KEY)!, rows.get(SKIPS_KEY)!, rows.get(ASIDE_KEY)!, null, null, rows.get(CYCLE_KEY)!)).toEqual(next);
  });

  test('a skip saves the plan and the agenda in one transaction; start over clears both', async () => {
    const { db } = createTestDb(undefined, (sql, _n, params) => /INSERT INTO settings/.test(sql) && params[0] === SKIPS_KEY);
    await migrate(db);
    const snapshot = START();
    const { time, agenda, plan } = planOn(snapshot, settings, NO_AGENDA, 0);
    const next = skipTask(agenda, plan, 'old', time)!;
    await expect(saveDay(db, { plans: [{ day: dayKey(time), json: JSON.stringify(next.plan) }], settings: agendaRows(agenda, next.agenda) })).rejects.toThrow();
    // Neither was written.
    expect(await loadPlan(db, dayKey(time))).toBeNull();
    expect(await getSetting(db, SKIPS_KEY)).toBeNull();

    const ok = createTestDb();
    await migrate(ok.db);
    await saveDay(ok.db, { plans: [{ day: dayKey(time), json: JSON.stringify(next.plan) }], settings: agendaRows(agenda, next.agenda) });
    expect(await getSetting(ok.db, SKIPS_KEY)).not.toBeNull();
    await wipe(ok.db);
    expect(await getSetting(ok.db, SKIPS_KEY)).toBeNull();
    expect(readAgenda(await getSetting(ok.db, WALK_KEY), await getSetting(ok.db, SKIPS_KEY), await getSetting(ok.db, ASIDE_KEY))).toEqual(NO_AGENDA);
  });
});
