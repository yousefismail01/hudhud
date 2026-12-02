/**
 * A class's assignments in the plan engine (lib/assigned, lib/plan): assigned
 * memorization ordered as a dated goal is, assigned review read as a piece of
 * old review, and the review guarantees unchanged beside the same reciter with
 * nothing assigned. Day-by-day runs as the store plans them (`simulate`).
 */
import { type AyahRange, juzRange, passageOfAyah, surahRange } from '@/data/quran';
import { settleAgenda } from '@/lib/agenda';
import { type Assigned, assignedReady } from '@/lib/assigned';
import { extraChoices } from '@/lib/extra';
import { forecast } from '@/lib/forecast';
import { addGoal, type DatedGoal, type NewGoal } from '@/lib/goals';
import { type Agenda, buildPlan, dayAllowance, DEFAULT_SETTINGS, explainPlan, FLOOR_RECENT_DAYS, NO_AGENDA, type PlanSettings, planStatus, readPlan, rebuildPlan, summarizePlan, type Task } from '@/lib/plan';
import { pauseMinutes, startPause } from '@/lib/pause';
import { applyRecitation } from '@/lib/recitation';
import { emptySnapshot, type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween, dayKey, shiftDay } from '@/lib/strength';
import { NOW, rowsFor, snapshotOf } from '@/lib/testing';
import { describeLong, mixedStart, simulate, spread } from '@/lib/testing-sim';
import { whyOf } from '@/lib/why';

const S = DEFAULT_SETTINGS;
const TODAY = dayKey(NOW);
const minutesOf = (tasks: Task[]) => tasks.reduce((sum, t) => sum + (t.minutes ?? 0), 0);
const within = (task: Task | undefined, range: AyahRange) => !!task && task.ranges.every((r) => r.start >= range.start && r.end <= range.end);
const set = (kind: Assigned['kind'], range: AyahRange, dueIn: number | null, over: Partial<Assigned> = {}): Assigned => ({
  id: `${kind}-${range.start}`,
  kind,
  range,
  due: dueIn === null ? null : shiftDay(TODAY, dueIn),
  from: TODAY,
  ...over,
});
const withAssigned = (...assigned: Assigned[]): Agenda => ({ ...NO_AGENDA, assigned });
const withGoals = (snapshot: Snapshot, ...wanted: [NewGoal, number][]): DatedGoal[] => {
  let goals: DatedGoal[] = [];
  for (const [target, days] of wanted) goals = addGoal(goals, target, shiftDay(TODAY, days), snapshot, TODAY)!;
  return goals;
};
/** The assigned pieces of an old review, with what was read with another piece. */
const assignedParts = (task: Task | undefined): AyahRange[] =>
  (task?.pieces ?? []).flatMap((p) => [...(p.role === 'assigned' ? p.ranges : []), ...(p.joined ?? []).filter((j) => j.role === 'assigned').flatMap((j) => j.ranges)]);

type Run = { titles: string[]; over: string[]; behind: number; behindMean: number; floorMissed: string[]; heldDays: number; snapshot: Snapshot; agenda: Agenda; days: { day: number; plan: Task[] }[] };

/**
 * Runs the reciter day by day, checking the day's budget, the floor (lines memorized in the last
 * FLOOR_RECENT_DAYS days are in the day's review whenever a recent review is asked for) and counting
 * passages past their deadline after `warmup` days.
 */
function run(start: Snapshot, settings: PlanSettings, agenda: Agenda, days: number, opts: { warmup?: number; pattern?: 'solid' | 'mixed' | 'expected'; away?: [number, number] } = {}): Run {
  const out: Run = { titles: [], over: [], behind: 0, behindMean: 0, floorMissed: [], heldDays: 0, snapshot: start, agenda, days: [] };
  const samples: number[] = [];
  const done = simulate({
    start,
    settings,
    days,
    pattern: opts.pattern ?? 'solid',
    agenda,
    away: opts.away,
    onDay: (d) => {
      out.titles.push(d.plan.find((t) => t.kind === 'new')?.title ?? '-');
      out.days.push({ day: d.day, plan: d.plan });
      const total = minutesOf(d.plan);
      if (total > settings.minutes + dayAllowance(settings.minutes) + 1e-6 && !d.plan.some((t) => t.longAyah)) out.over.push(`day ${d.day}: ${total.toFixed(1)}`);
      if (d.plan.find((t) => t.kind === 'old')?.holdsNew) out.heldDays++;
      // The floor: yesterday's lines are in today's review (unless the whole recent block was cut by one long ayah).
      const recent = d.plan.find((t) => t.kind === 'recent');
      const inPlan = (id: number) => d.plan.some((t) => t.ranges.some((r) => r.start <= id && r.end >= id));
      if (recent && !recent.longAyah && minutesOf(d.plan.filter((t) => t.kind !== 'new')) < settings.minutes - 1) {
        for (let id = 1; id < d.before.state.length; id++) {
          if (d.before.state[id] !== AyahState.Memorized || !d.before.memorizedAt[id]) continue;
          const age = calendarDaysBetween(d.before.memorizedAt[id], d.time);
          if (age >= 1 && age <= FLOOR_RECENT_DAYS && !inPlan(id)) {
            out.floorMissed.push(`day ${d.day}: ayah ${id}`);
            break;
          }
        }
      }
      if (d.day >= (opts.warmup ?? 30) && d.day % 5 === 0) {
        const behind = planStatus(d.before, settings, d.time, d.agenda).behind;
        samples.push(behind);
        out.behind = Math.max(out.behind, behind);
      }
    },
  });
  out.behindMean = samples.length ? samples.reduce((a, b) => a + b, 0) / samples.length : 0;
  out.snapshot = done.snapshot;
  out.agenda = done.agenda;
  return out;
}

const mulk = surahRange(67);
const kahf = surahRange(18);

describe('nothing assigned is the plain plan, exactly', () => {
  const reciters: [string, Snapshot, PlanSettings][] = [
    ['a beginner', emptySnapshot(), { ...S, minutes: 20 }],
    ['five juz, steady', spread(26, 30, 0.9, 6), { ...S, minutes: 45 }],
    ['ten juz, mixed, from the start', mixedStart(1, 10), { ...S, minutes: 40, direction: 'start' }],
    ['four juz, back after an absence', spread(27, 30, 0.9, 50), { ...S, minutes: 30 }],
    ['keeping only', spread(28, 30, 0.9, 12), { ...S, minutes: 15, goal: 'keep' }],
    ['certain juz, New first', spread(29, 30, 0.9, 9), { ...S, minutes: 30, goal: 'parts', goalJuz: [27, 28], focus: 'new' }],
    ['something forgotten', withRows(spread(28, 30, 0.9, 5), rowsFor([mulk], { state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW })), { ...S, minutes: 30 }],
  ];

  test.each(reciters)('%s: the day, the status, the summary and the week ahead are identical with an empty list', (_name, snapshot, settings) => {
    for (const base of [NO_AGENDA, { ...NO_AGENDA, goals: withGoals(snapshot, [{ unit: 'surah', n: 36 }, 40]) }]) {
      const empty: Agenda = { ...base, assigned: [] };
      const plan = buildPlan(snapshot, settings, NOW, base);
      expect(buildPlan(snapshot, settings, NOW, empty)).toEqual(plan);
      expect(planStatus(snapshot, settings, NOW, empty)).toEqual(planStatus(snapshot, settings, NOW, base));
      expect(summarizePlan(snapshot, settings, NOW, empty)).toEqual(summarizePlan(snapshot, settings, NOW, base));
      expect(forecast(snapshot, settings, NOW, plan, 7, empty)).toEqual(forecast(snapshot, settings, NOW, plan, 7, base));
      expect(rebuildPlan(snapshot, settings, NOW, plan, empty)).toEqual(rebuildPlan(snapshot, settings, NOW, plan, base));
      // No task of the plain plan is marked as assigned.
      expect(plan.some((t) => t.assigned)).toBe(false);
    }
  });

  test.each(reciters)('%s: thirty days recited are the same thirty days', (_name, snapshot, settings) => {
    const plain = run(snapshot, settings, NO_AGENDA, 30, { pattern: 'mixed' });
    const empty = run(snapshot, settings, { ...NO_AGENDA, assigned: [] }, 30, { pattern: 'mixed' });
    expect(empty.days).toEqual(plain.days);
    expect(empty.snapshot.strength).toEqual(plain.snapshot.strength);
  });

  test('assigned review of material that is not memorized asks for nothing', () => {
    const snapshot = spread(26, 30, 0.9, 6);
    const settings = { ...S, minutes: 45 };
    const agenda = withAssigned(set('review', kahf, 3));
    expect(buildPlan(snapshot, settings, NOW, agenda)).toEqual(buildPlan(snapshot, settings, NOW));
  });
});

describe('assigned memorization: five juz known, learning from the end, Al-Kahf set for +10 days', () => {
  const settings: PlanSettings = { ...S, minutes: 45, direction: 'end' };
  const start = spread(26, 30, 0.9, 6);
  const agenda = withAssigned(set('memorize', kahf, 10, { className: 'Saturday class' }));
  const plain = run(start, settings, NO_AGENDA, 90);
  const given = run(start, settings, agenda, 90);

  test('the next new lines are the assigned ones, flagged as assigned, until it is whole; then the usual order', () => {
    expect(plain.titles[0]).toMatch(/^Al-Jathiyah/);
    expect(given.titles[0]).toMatch(/^Al-Kahf 1–/);
    // The day the last of it is learned may go on into the usual order in the same task (as any portion
    // does): that task still carries assigned lines, so it is flagged. Whole is the first day with none.
    const touches = (task: Task | undefined) => !!task && task.ranges.some((r) => r.end >= kahf.start && r.start <= kahf.end);
    const whole = given.days.findIndex(({ plan }) => !touches(plan.find((t) => t.kind === 'new')));
    expect(whole).toBeGreaterThan(5);
    for (const { day, plan } of given.days) {
      const task = plan.find((t) => t.kind === 'new');
      if (!task) continue;
      expect([day, !!task.assigned]).toEqual([day, day < whole]);
    }
    expect(given.titles[whole]).toMatch(/^Al-Jathiyah/);
    expect(assignedReady(agenda.assigned![0], given.snapshot)).toBe(true);
  });

  test('"Why?" says it is assigned, and names the class only because the entry carries it', () => {
    const task = buildPlan(start, settings, NOW, agenda).find((t) => t.kind === 'new')!;
    const why = whyOf(task, start, settings, NOW, [], agenda);
    expect(why).toMatchObject({ short: 'Assigned', summary: 'Assigned in Saturday class.', assigned: { titles: [], className: 'Saturday class' } });
    const bare = withAssigned(set('memorize', kahf, 10));
    expect(whyOf(buildPlan(start, settings, NOW, bare).find((t) => t.kind === 'new')!, start, settings, NOW, [], bare)).toMatchObject({
      short: 'Assigned',
      summary: 'Assigned by your teacher.',
      assigned: { className: null },
    });
    expect(whyOf(buildPlan(start, settings, NOW).find((t) => t.kind === 'new')!, start, settings, NOW)).not.toHaveProperty('assigned');
  });

  test('the review guarantees are those of the same reciter with nothing assigned', () => {
    expect(given.over).toEqual([]);
    expect(plain.over).toEqual([]);
    expect(given.floorMissed).toEqual([]);
    expect(given.behind).toBeLessThanOrEqual(plain.behind);
    expect(given.behind).toBe(0);
    // Review today is exactly what it was: only the new lines differ.
    const [a, b] = [buildPlan(start, settings, NOW, agenda), buildPlan(start, settings, NOW)];
    expect(a.filter((t) => t.kind !== 'new')).toEqual(b.filter((t) => t.kind !== 'new'));
    expect(a.find((t) => t.kind === 'new')!.minutes!).toBeLessThanOrEqual(b.find((t) => t.kind === 'new')!.minutes! * 1.5);
  });

  test('it is no goal of the reciter’s: not in the status, no demand for minutes, the finish unmoved', () => {
    const [a, b] = [planStatus(start, settings, NOW, agenda), planStatus(start, settings, NOW)];
    expect(a.goals).toEqual([]);
    expect(a.neededMinutes).toBe(b.neededMinutes);
    expect(a.overloaded).toBe(b.overloaded);
    expect(dayKey(a.finishAt!)).toBe(dayKey(b.finishAt!));
    expect(summarizePlan(start, settings, NOW, agenda)).toEqual(summarizePlan(start, settings, NOW));
  });

  test('beside the reciter’s own goals it goes by date: the nearer day is learned first', () => {
    const own = withGoals(start, [{ unit: 'surah', n: 36 }, 5]);
    const first = buildPlan(start, settings, NOW, { ...agenda, goals: own }).find((t) => t.kind === 'new')!;
    expect(first.title).toMatch(/^Ya-Sin/);
    expect(first.assigned).toBeUndefined();
    const later = withGoals(start, [{ unit: 'surah', n: 36 }, 20]);
    const second = buildPlan(start, settings, NOW, { ...agenda, goals: later }).find((t) => t.kind === 'new')!;
    expect(second.title).toMatch(/^Al-Kahf/);
    // The reciter's goal is still told how it stands, counted behind the assignment's lines.
    const status = planStatus(start, settings, NOW, { ...agenda, goals: later });
    expect(status.goals.map((g) => g.goal.id)).toEqual(['g1']);
    expect(status.goals[0].landsOn! > planStatus(start, settings, NOW, { ...NO_AGENDA, goals: later }).goals[0].landsOn!).toBe(true);
    // With no due day it follows every dated goal, and still comes before the usual order.
    const open = withAssigned(set('memorize', kahf, null));
    expect(buildPlan(start, settings, NOW, { ...open, goals: later }).find((t) => t.kind === 'new')!.title).toMatch(/^Ya-Sin/);
    expect(buildPlan(start, settings, NOW, open).find((t) => t.kind === 'new')!.title).toMatch(/^Al-Kahf/);
  });

  test('past its due day it stays first in line', () => {
    const late = withAssigned(set('memorize', kahf, -3));
    expect(buildPlan(start, settings, NOW, { ...late, goals: withGoals(start, [{ unit: 'surah', n: 36 }, 5]) }).find((t) => t.kind === 'new')!.title).toMatch(/^Al-Kahf/);
  });

  test('forgotten material is relearned before it, as before anything new', () => {
    const forgot = withRows(start, rowsFor([mulk], { state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW }));
    const task = buildPlan(forgot, settings, NOW, agenda).find((t) => t.kind === 'new')!;
    expect(task.relearn).toBe(true);
    expect(task.ranges[0].start).toBe(mulk.start);
    expect(buildPlan(forgot, settings, NOW, agenda).filter((t) => t.kind !== 'new')).toEqual(buildPlan(forgot, settings, NOW).filter((t) => t.kind !== 'new'));
  });

  test('late review holds the assigned lines as it holds any new lines', () => {
    const behind = spread(26, 30, 0.9, 50);
    const plan = buildPlan(behind, settings, NOW, agenda);
    expect(plan).toEqual(buildPlan(behind, settings, NOW));
    expect(plan.some((t) => t.kind === 'new')).toBe(false);
    expect(plan.find((t) => t.kind === 'old')!.holdsNew).toBe(true);
  });

  test('a lighter day has no new lines, assigned or not', () => {
    const paused: Agenda = { ...agenda, pause: startPause(undefined, TODAY, 3)! };
    const plan = buildPlan(start, settings, NOW, paused);
    expect(plan.some((t) => t.kind === 'new')).toBe(false);
    expect(minutesOf(plan)).toBeLessThanOrEqual(pauseMinutes(settings.minutes) + dayAllowance(pauseMinutes(settings.minutes)));
  });

  test('assigned material outside the overall goal is learned all the same: "keep", and "certain juz"', () => {
    for (const goal of [{ goal: 'keep' as const }, { goal: 'parts' as const, goalJuz: [25] }]) {
      const s = { ...settings, ...goal };
      const task = buildPlan(start, s, NOW, agenda).find((t) => t.kind === 'new')!;
      expect(task.title).toMatch(/^Al-Kahf 1–/);
      expect(task.assigned).toBe(true);
    }
    // And "Do more" offers the next of it to a keep-only reciter, as it does for a goal.
    const keep = { ...settings, goal: 'keep' as const };
    let snapshot = start;
    let today = buildPlan(start, keep, NOW, agenda);
    for (const task of today) {
      const done = applyRecitation({ snapshot, task, rating: 'solid', time: NOW, startedAt: 0, day: TODAY, settings: keep, log: [] });
      snapshot = done.after;
      today = today.map((t) => (t.id === task.id ? done.doneTask : t));
    }
    expect(within(extraChoices(snapshot, keep, NOW, today, agenda).new ?? undefined, kahf)).toBe(true);
    // Without the assignment a keep-only reciter is still offered new lines ("Do more" never refuses them), only not these first.
    expect(within(extraChoices(snapshot, keep, NOW, today, NO_AGENDA).new ?? undefined, kahf)).toBe(false);
  });

  test('a saved plan keeps the mark, and the week ahead shows the assigned lines day after day', () => {
    const plan = buildPlan(start, settings, NOW, agenda);
    expect(readPlan(JSON.stringify(plan))).toEqual(plan);
    const week = forecast(start, settings, NOW, plan, 5, agenda);
    for (const day of week) if (!day.rest) expect(within(day.tasks.find((t) => t.kind === 'new'), kahf)).toBe(true);
  });
});

describe('assigned review: four juz known, Al-Mujadila set for review', () => {
  const settings: PlanSettings = { ...S, minutes: 30 };
  const start = spread(27, 30, 0.9, 6);
  const mujadila = surahRange(58);
  const agenda = withAssigned(set('review', mujadila, 4, { className: 'Saturday class' }));
  const plain = buildPlan(start, settings, NOW);
  const plan = buildPlan(start, settings, NOW, agenda);
  const old = plan.find((t) => t.kind === 'old')!;

  test('the plain walk is elsewhere today, so it comes as a piece of old review, within the range', () => {
    expect(plain.find((t) => t.kind === 'old')!.ranges.some((r) => r.start <= mujadila.end && r.end >= mujadila.start)).toBe(false);
    const parts = assignedParts(old);
    expect(parts.length).toBeGreaterThan(0);
    expect(parts[0].start).toBe(mujadila.start);
    for (const r of parts) expect(r.start >= mujadila.start && r.end <= mujadila.end).toBe(true);
    expect(old.assigned).toBe(true);
    expect(plain.some((t) => t.assigned)).toBe(false);
  });

  test('within the limits: the day’s budget, the same older-review minutes, half of them at most, no passage twice', () => {
    expect(minutesOf(plan)).toBeLessThanOrEqual(settings.minutes + dayAllowance(settings.minutes));
    const { trace } = explainPlan(start, settings, NOW, [], agenda);
    const limit = trace.old!.limit;
    expect(limit).toBeCloseTo(explainPlan(start, settings, NOW).trace.old!.limit, 6);
    expect(old.minutes!).toBeLessThanOrEqual(limit + dayAllowance(settings.minutes));
    const assignedMinutes = old.pieces!.filter((p) => p.role === 'assigned').reduce((m, p) => m + p.minutes, 0);
    expect(assignedMinutes).toBeGreaterThan(0);
    expect(assignedMinutes).toBeLessThanOrEqual(limit / 2 + 1e-6);
    const seen = new Set<number>();
    for (const piece of old.pieces!) {
      const passages = new Set(piece.ranges.flatMap((r) => Array.from({ length: passageOfAyah(r.end) - passageOfAyah(r.start) + 1 }, (_, i) => passageOfAyah(r.start) + i)));
      for (const p of passages) {
        expect(seen.has(p)).toBe(false);
        seen.add(p);
      }
    }
    // Recent review and new work's place in the day are what they were; new work only gives up minutes it never had a claim on.
    expect(plan.find((t) => t.kind === 'recent')).toEqual(plain.find((t) => t.kind === 'recent'));
    // The same older-review minutes, give or take where a whole surah ends (plan.ts walkWhole: a run ends at a
    // surah's end, finishing one within the day's allowance), never more than the allowance apart.
    expect(Math.abs(old.minutes! - plain.find((t) => t.kind === 'old')!.minutes!)).toBeLessThanOrEqual(dayAllowance(settings.minutes));
  });

  test('"Why?" lists it as assigned, with the class’s name, beside the walk’s own reason', () => {
    const why = whyOf(old, start, settings, NOW, [], agenda);
    expect(why.assigned?.className).toBe('Saturday class');
    expect(why.assigned?.titles[0]).toMatch(/^Al-Mujadila/);
    expect(why.short).not.toBe('Assigned');
    expect(why.kind === 'old' && why.passages.some((p) => p.chosen === 'assigned')).toBe(true);
    expect(whyOf(plain.find((t) => t.kind === 'old')!, start, settings, NOW)).not.toHaveProperty('assigned');
  });

  test('recited day by day it is all read by its due day, asked for once, and then ready to mark done', () => {
    const asked = new Map<number, number>();
    let readyOn = -1;
    const done = simulate({
      start,
      settings,
      days: 14,
      pattern: 'solid',
      agenda,
      onDay: (d) => {
        if (readyOn < 0 && assignedReady(agenda.assigned![0], d.before)) readyOn = d.day;
        for (const r of assignedParts(d.plan.find((t) => t.kind === 'old'))) for (let id = r.start; id <= r.end; id++) asked.set(id, (asked.get(id) ?? 0) + 1);
      },
    });
    expect(readyOn).toBeGreaterThan(0);
    expect(readyOn).toBeLessThanOrEqual(4);
    expect([...asked.values()].every((n) => n === 1)).toBe(true);
    expect(assignedReady(agenda.assigned![0], done.snapshot)).toBe(true);
    // Left open on the server it asks for nothing more.
    const after = buildPlan(done.snapshot, settings, NOW + 14 * 86400000, settleAgenda(done.agenda, done.snapshot, settings, NOW + 14 * 86400000).agenda);
    expect(after.some((t) => t.assigned)).toBe(false);
  });

  test('ayahs of the range that are not memorized are not asked for', () => {
    // Juz 26 is not memorized: a range across the start of Juz 27 gives only its memorized part.
    const known = snapshotOf([
      { ranges: [juzRange(27)], strength: 0.9, reviewedDaysAgo: 3 },
      { ranges: [juzRange(28), juzRange(29), juzRange(30)], strength: 0.9, reviewedDaysAgo: 8 },
    ]);
    const across = { start: juzRange(27).start - 30, end: juzRange(27).start + 20 };
    const parts = assignedParts(buildPlan(known, settings, NOW, withAssigned(set('review', across, 2))).find((t) => t.kind === 'old'));
    expect(parts.length).toBeGreaterThan(0);
    expect(parts[0].start).toBe(juzRange(27).start);
    for (const r of parts) expect(r.end).toBeLessThanOrEqual(across.end);
  });

  test('what the walk reads today anyway is not a separate piece, and counts when recited', () => {
    const walked = plain.find((t) => t.kind === 'old')!.ranges[0];
    const same = withAssigned(set('review', walked, 2));
    const today = buildPlan(start, settings, NOW, same);
    expect(today).toEqual(plain);
    let snapshot = start;
    for (const task of today) snapshot = applyRecitation({ snapshot, task, rating: 'solid', time: NOW, startedAt: 0, day: TODAY, settings, log: [] }).after;
    expect(assignedReady(same.assigned![0], snapshot)).toBe(true);
  });

  test('set aside for review, by the student, it is not asked for; skipped old review takes it with it', () => {
    const aside: Agenda = { ...agenda, asides: [{ id: 's1', unit: 'surah', n: 58, range: mujadila, purpose: 'review', from: TODAY, until: shiftDay(TODAY, 7), othersLeft: true }] };
    expect(buildPlan(start, settings, NOW, aside).some((t) => t.assigned)).toBe(false);
    const skipped: Agenda = { ...agenda, skipped: { day: TODAY, tasks: [old] } };
    expect(buildPlan(start, settings, NOW, skipped).some((t) => t.kind === 'old' || t.assigned)).toBe(false);
  });

  test('late review comes first: while late material does not all fit, nothing assigned is read and the day is the plain one', () => {
    const behind = spread(27, 30, 0.9, 50);
    const [a, b] = [buildPlan(behind, settings, NOW, agenda), buildPlan(behind, settings, NOW)];
    expect(b.find((t) => t.kind === 'old')!.holdsNew).toBe(true);
    expect(a).toEqual(b);
  });
});

describe('sixty days beside the same reciter with nothing assigned', () => {
  const cases: [string, Snapshot, PlanSettings, Assigned[]][] = [
    ['five juz, 45 minutes', spread(26, 30, 0.9, 6), { ...S, minutes: 45 }, [set('memorize', kahf, 10), set('review', surahRange(55), 3), set('review', surahRange(71), null)]],
    ['four juz, 20 minutes', spread(27, 30, 0.9, 25), { ...S, minutes: 20 }, [set('memorize', surahRange(36), 14), set('review', juzRange(28), 7)]],
    // Juz 'Amma from An-Nas (`ammaFrom: 'end'`): An-Naba is assigned ahead of its place in the order, and
    // An-Nas is memorized within the sixty days, so its assigned review has something to read.
    ['a beginner, 15 minutes', emptySnapshot(), { ...S, minutes: 15, ammaFrom: 'end' }, [set('memorize', surahRange(78), 7), set('review', surahRange(114), 2)]],
  ];

  test.each(cases)('%s: the budget, the floor and the deadlines hold as without them', (_name, start, settings, assigned) => {
    const plain = run(start, settings, NO_AGENDA, 60, { warmup: 20 });
    const given = run(start, settings, withAssigned(...assigned), 60, { warmup: 20 });
    expect(given.over).toEqual([]);
    expect(given.floorMissed).toEqual(plain.floorMissed);
    expect(given.behind).toBeLessThanOrEqual(plain.behind);
    for (const a of assigned) expect([a.id, assignedReady(a, given.snapshot)]).toEqual([a.id, true]);
  });

  test('back after two weeks away: catch-up holds new lines for as many days, assigned or not', () => {
    const settings = { ...S, minutes: 30 };
    const start = spread(27, 30, 0.9, 25);
    const assigned = [set('memorize', surahRange(36), 20), set('review', surahRange(58), 16)];
    const plain = run(start, settings, NO_AGENDA, 45, { away: [3, 16], warmup: 25 });
    const given = run(start, settings, withAssigned(...assigned), 45, { away: [3, 16], warmup: 25 });
    expect(given.over).toEqual([]);
    expect(plain.heldDays).toBeGreaterThan(0);
    expect(given.heldDays).toBeLessThanOrEqual(plain.heldDays + 1);
    expect(given.heldDays).toBeGreaterThanOrEqual(plain.heldDays - 1);
    expect(given.behind).toBeLessThanOrEqual(plain.behind);
  });
});

describeLong('assignments, long runs', () => {
  test.each([10, 20, 30, 45, 60])('%i minutes, assignments arriving every two weeks, mixed ratings, 180 days: the budget and the deadlines hold as without them', (minutes) => {
    const settings: PlanSettings = { ...S, minutes };
    const start = spread(27, 30, 0.9, 25);
    // A teacher sets something new every 14 days: a surah to memorize (working back from Al-Ahqaaf) and one to review.
    const edit = (agenda: Agenda, day: number, snapshot: Snapshot, time: number): Agenda => {
      if (day % 14 !== 0) return agenda;
      const k = day / 14;
      const today = dayKey(time);
      const open = (agenda.assigned ?? []).filter((a) => !assignedReady(a, snapshot));
      const next: Assigned[] = [
        { id: `m${k}`, kind: 'memorize', range: surahRange(46 - (k % 6)), due: shiftDay(today, 12), from: today },
        { id: `r${k}`, kind: 'review', range: surahRange(51 + ((k * 7) % 60)), due: shiftDay(today, 5), from: today },
      ];
      return { ...agenda, assigned: [...open, ...next] };
    };
    const tally = (agenda: Agenda, withEdit: boolean) => {
      const out = { over: [] as string[], samples: [] as number[], assignedDays: 0 };
      simulate({
        start,
        settings,
        days: 180,
        pattern: 'mixed',
        agenda,
        ...(withEdit ? { edit } : {}),
        onDay: (d) => {
          const total = minutesOf(d.plan);
          if (total > settings.minutes + dayAllowance(settings.minutes) + 1e-6 && !d.plan.some((t) => t.longAyah)) out.over.push(`day ${d.day}: ${total.toFixed(1)}`);
          if (d.plan.some((t) => t.assigned)) out.assignedDays++;
          if (d.day >= 30 && d.day % 5 === 0) out.samples.push(planStatus(d.before, settings, d.time, d.agenda).behind);
        },
      });
      return { ...out, mean: out.samples.reduce((a, b) => a + b, 0) / out.samples.length };
    };
    const plain = tally(NO_AGENDA, false);
    const given = tally(NO_AGENDA, true);
    expect(given.over).toEqual([]);
    expect(given.assignedDays).toBeGreaterThan(10);
    // As in the goals' long runs: with mixed ratings the count on one day is noise; the average must not move.
    expect(given.mean).toBeLessThanOrEqual(plain.mean + 0.5);
  });
});
