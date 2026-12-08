/**
 * Real reciters over months, run day by day as the store runs them (`simulate`), with
 * every promise the plan makes checked on every day: the budget and its allowance, review
 * names memorized ayahs only and no passage twice, the floor, late material paid before
 * new work, nothing left unreviewed past its deadline in normal use, no empty or 0-minute
 * task, and what Today says (the day line, an empty day's line, the why-lines) agreeing
 * with what the plan did. Also what a reciter would find wrong though no invariant names
 * it: material that never comes back, review piling up, new work stalling unexplained, a
 * day left half unused while something is late. All long: `npm run test:long`.
 */
import { juzRange, passageOfAyah, passageRange, surahRange, TOTAL_AYAHS } from '@/data/quran';
import { type Assigned } from '@/lib/assigned';
import { type DatedGoal, settleGoals } from '@/lib/goals';
import { markHeart, settleHeart } from '@/lib/heart';
import {
  type Agenda,
  anythingToLearn,
  buildPlan,
  dayAllowance,
  DEFAULT_SETTINGS,
  deadlineDays,
  explainPlan,
  FLOOR_RECENT_DAYS,
  isActiveDay,
  NO_AGENDA,
  type PlanSettings,
  planStatus,
  summarizePlan,
  type Task,
} from '@/lib/plan';
import { pauseMinutes, pausedOn, startPause } from '@/lib/pause';
import { daySummary, nothingToday } from '@/lib/shown';
import { emptySnapshot, type Snapshot } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween, type Confidence, dayKey, resetDayCache, shiftDay } from '@/lib/strength';
import { NOW } from '@/lib/testing';
import { asideMask, describeLong, hash, mixedStart, type Pattern, type SimDay, simulate } from '@/lib/testing-sim';
import { passagePastDeadline } from '@/lib/testing-metrics';
import { SHORT_WORDS, SUMMARY_WORDS, whyOf } from '@/lib/why';

const minutesOf = (tasks: Task[]) => tasks.reduce((sum, t) => sum + (t.minutes ?? 0), 0);
const idsOf = (ranges: { start: number; end: number }[]) => ranges.flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, i) => start + i));
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/** As walk.test: a rest weekend and a day of the walk's unevenness. */
const TOLERANCE_DAYS = 3;
/** Starting states are behind (reviewed up to 45 days ago): deadlines are judged from the end of the first month. */
const WARMUP_DAYS = 30;

type Run = {
  name: string;
  start: () => Snapshot;
  settings: PlanSettings;
  settingsOn?: (day: number) => PlanSettings;
  days: number;
  pattern?: Pattern;
  rate?: (task: Task, snapshot: Snapshot, time: number, day: number, k: number) => Confidence;
  agenda?: (start: Snapshot) => Agenda;
  edit?: (agenda: Agenda, day: number, snapshot: Snapshot, time: number) => Agenda;
  attend?: (day: number) => boolean;
  /** Days on which lateness is not judged (back from an absence or a lighter period: the honest catch-up). */
  forgiven?: (day: number) => boolean;
  /** Called before each day is planned (a change of time zone). */
  before?: (day: number) => void;
  /** Called with each day planned, for checks of a scenario's own. */
  check?: (d: SimDay) => void;
  /** One seed-ensemble variation (lib/testing-ensemble), named explicitly: a pin for what the ensemble found. */
  seed?: number;
};

type Report = {
  problems: string[];
  /** Counts by problem kind, so one noisy kind does not hide the others. */
  kinds: Record<string, number>;
  days: number;
  maxLate: number;
  /** Longest any memorized ayah (not by heart) went unreviewed. */
  maxAge: number;
  /** Longest run of opened days with something to learn and no new lines. */
  noNewRun: number;
  /** Opened days with no new lines, something to learn, not lighter, and nothing on Today saying why. */
  noNewUnexplained: number;
  /** Planned minutes on ordinary days after the warm-up. */
  low: number;
  high: number;
  /** Minutes of late material, sampled. */
  lateMinutes: number[];
  emptyCauses: Record<string, number>;
  newTasks: number;
  /** Days something was late in normal use while the plan said the minutes cannot keep it all. */
  overloadedLateDays: number;
  finishDay: number | null;
  /** Each day's snapshot after it, by day: for comparisons beside another run. */
  plans: Map<number, Task[]>;
};

function run(c: Run): Report {
  const r: Report = { problems: [], kinds: {}, days: 0, maxLate: -Infinity, maxAge: 0, noNewRun: 0, noNewUnexplained: 0, low: Infinity, high: 0, lateMinutes: [], emptyCauses: {}, newTasks: 0, overloadedLateDays: 0, finishDay: null, plans: new Map() };
  const problem = (d: SimDay, kind: string, text: string) => {
    r.kinds[kind] = (r.kinds[kind] ?? 0) + 1;
    if (r.problems.length < 12) r.problems.push(`${c.name} day ${d.day} (${d.key}) [${kind}]: ${text}`);
  };
  const deadlines = new Map<number, { day: number; days: number }[]>();
  let noNew = 0;
  const start = c.start();
  const normal = ['solid', 'mixed', 'expected'].includes(c.pattern ?? 'mixed') || c.rate !== undefined;
  simulate({
    start,
    settings: c.settings,
    settingsOn: c.settingsOn,
    days: c.days,
    pattern: c.pattern ?? 'mixed',
    rate: c.rate,
    attend: c.attend,
    agenda: c.agenda?.(start),
    edit: (agenda, day, snapshot, time) => {
      c.before?.(day);
      let next = c.edit ? c.edit(agenda, day, snapshot, time) : agenda;
      // As the store does after each recitation: met goals marked, by heart ended on a slip.
      const goals = settleGoals(next.goals, snapshot, dayKey(time)).goals;
      if (goals !== next.goals) next = { ...next, goals };
      if (next.byHeart) {
        const heart = settleHeart(next.byHeart, snapshot, time).heart;
        if (heart !== next.byHeart) next = { ...next, byHeart: heart };
      }
      return next;
    },
    onDay: (d) => {
      const settings = d.settings;
      const plan = d.plan;
      r.plans.set(d.day, plan);
      c.check?.(d);
      for (const o of d.outlook.values()) {
        const list = deadlines.get(o.passage) ?? [];
        list.push({ day: d.day, days: deadlineDays(o.tier === 'recent' ? 'standard' : o.tier, o.intervalDays) });
        deadlines.set(o.passage, list);
      }
      if (!isActiveDay(settings, d.time)) return;
      r.days++;
      const lighter = pausedOn(d.agenda.pause, d.key);
      const budget = lighter ? pauseMinutes(settings.minutes) : settings.minutes;
      const mask = asideMask(d.agenda, d.time);
      const forgiven = d.day < WARMUP_DAYS || !!c.forgiven?.(d.day);

      // The budget, with its allowance, unless one ayah too long to divide is why.
      const total = minutesOf(plan);
      if (total > budget + dayAllowance(budget) + 1e-9 && !plan.some((t) => t.longAyah)) problem(d, 'budget', `${total.toFixed(1)} min against ${budget}`);

      // No empty task, no task of 0 minutes.
      for (const t of plan) {
        if (!t.ranges.length || !idsOf(t.ranges).length) problem(d, 'empty', `${t.id} has no ayahs`);
        if (!(typeof t.minutes === 'number' && t.minutes > 0.05) || !Number.isFinite(t.minutes)) problem(d, 'zero', `${t.id} is ${t.minutes} minutes (${t.title})`);
        if (!t.title) problem(d, 'title', `${t.id} has no title`);
      }

      // Review names memorized, not set-aside ayahs, and no passage is in two pieces.
      const reviewed = new Set<number>();
      const seenPassage = new Map<number, string>();
      for (const t of plan) {
        if (t.kind === 'new') continue;
        const checks = new Set(idsOf((t.pieces ?? []).flatMap((p) => [...(p.role === 'check' ? [p.ranges] : []), ...(p.joined ?? []).filter((j) => j.role === 'check').map((j) => j.ranges)]).flat()));
        const pieces = t.pieces?.length ? t.pieces.map((p) => ({ tag: `${t.kind}:${p.role}`, ranges: p.ranges })) : [{ tag: t.kind, ranges: t.ranges }];
        for (const piece of pieces) {
          const passages = new Set<number>();
          for (const id of idsOf(piece.ranges)) {
            if (d.before.state[id] !== AyahState.Memorized) problem(d, 'unmemorized', `${t.kind} names ayah ${id}, not memorized`);
            if (mask[id] && !checks.has(id)) problem(d, 'masked', `${t.kind} names set-aside or by-heart ayah ${id}`);
            if (reviewed.has(id)) problem(d, 'twice', `ayah ${id} twice`);
            reviewed.add(id);
            passages.add(passageOfAyah(id));
          }
          for (const p of passages) {
            const before = seenPassage.get(p);
            if (before && !before.startsWith('recent') && !piece.tag.startsWith('recent')) problem(d, 'two-pieces', `passage ${p} in ${before} and ${piece.tag}`);
            seenPassage.set(p, piece.tag);
          }
        }
      }

      // Floor (a): lines memorized in the last FLOOR_RECENT_DAYS days are reviewed, whatever the day.
      let floorMissing = 0;
      for (let id = 1; id <= TOTAL_AYAHS; id++) {
        if (d.before.state[id] !== AyahState.Memorized || mask[id] || !d.before.memorizedAt[id]) continue;
        if (calendarDaysBetween(d.before.memorizedAt[id], d.time) > FLOOR_RECENT_DAYS) continue;
        if (!reviewed.has(id)) floorMissing++;
      }
      if (floorMissing) problem(d, 'floor-a', `${floorMissing} ayahs memorized in the last ${FLOOR_RECENT_DAYS} days not reviewed`);

      // Floor (b): forgotten lines are relearned (or tried again) before further new lines.
      const newTask = plan.find((t) => t.kind === 'new');
      if (newTask) {
        r.newTasks++;
        const memorizeMask = asideMask(d.agenda, d.time, 'memorize');
        let forgotten = 0;
        for (let id = 1; id <= TOTAL_AYAHS; id++) if (d.before.state[id] === AyahState.Memorizing && !memorizeMask[id]) forgotten++;
        if (forgotten && !newTask.relearn && !newTask.part) problem(d, 'floor-b', `${forgotten} forgotten ayahs wait while new lines ${newTask.title} are planned`);
      }

      // Late material: what is past its deadline (the most generous one its passage had since its last review).
      const late: { passage: number; days: number; minutes: number }[] = [];
      const byPassage = new Map<number, number>();
      for (let id = 1; id <= TOTAL_AYAHS; id++) {
        if (d.before.state[id] !== AyahState.Memorized || mask[id] || !d.before.reviewedAt[id]) continue;
        const p = passageOfAyah(id);
        const at = d.before.reviewedAt[id];
        if (!byPassage.has(p) || at < byPassage.get(p)!) byPassage.set(p, at);
        r.maxAge = Math.max(r.maxAge, d.day >= WARMUP_DAYS ? calendarDaysBetween(at, d.time) : 0);
      }
      for (const [p, at] of byPassage) {
        const o = d.outlook.get(p);
        if (!o || o.byHeart || o.tier === 'recent') continue;
        const age = calendarDaysBetween(at, d.time);
        let deadline = deadlineDays(o.tier, o.intervalDays);
        const since = d.day - age;
        for (const e of deadlines.get(p) ?? []) if (e.day >= since && e.days > deadline) deadline = e.days;
        if (age > deadline) {
          const { start: s, end } = passageRange(p);
          let n = 0;
          for (let id = s; id <= end; id++) if (d.before.state[id] === AyahState.Memorized && !mask[id]) n++;
          late.push({ passage: p, days: age - deadline, minutes: n * 0.15 });
        }
      }
      const lateOut = late.filter((l) => !reviewed.has(passageRange(l.passage).start) && !idsOf([passageRange(l.passage)]).some((id) => reviewed.has(id)));
      if (d.day % 30 === 0) r.lateMinutes.push(Math.round(late.reduce((s, l) => s + l.minutes, 0)));
      if (!forgiven) for (const l of late) r.maxLate = Math.max(r.maxLate, l.days);
      // Late in normal use is a broken promise, unless the plan says that day the minutes cannot keep it all (overloaded).
      const tooLate = late.filter((l) => l.days > TOLERANCE_DAYS);
      if (!forgiven && normal && tooLate.length) {
        if (planStatus(d.before, settings, d.time, d.agenda).overloaded) r.overloadedLateDays++;
        else for (const l of tooLate) problem(d, 'late', `passage ${l.passage} ${l.days} days past its deadline`);
      }

      // Late material is paid before new work: new lines while late material waits outside the day.
      if (newTask && !newTask.extra && lateOut.length) problem(d, 'new-before-late', `new lines (${newTask.minutes?.toFixed(1)} min) while ${lateOut.length} late passages wait (e.g. ${lateOut[0].passage}, ${lateOut[0].days} days)`);
      // The budget unused while late material waits.
      if (lateOut.length && total < budget - dayAllowance(budget)) problem(d, 'idle-while-late', `${total.toFixed(1)} of ${budget} min planned while ${lateOut.length} late passages wait`);

      // New work: stalls, and whether Today says why.
      const learning = settings.goal !== 'keep' && anythingToLearn(d.before, settings, asideMask(d.agenda, d.time, 'memorize'), d.agenda.goals);
      if (learning && !newTask && !lighter) {
        noNew++;
        r.noNewRun = Math.max(r.noNewRun, noNew);
        const old = plan.find((t) => t.kind === 'old');
        const status = planStatus(d.before, settings, d.time, d.agenda);
        if (!old?.holdsNew && status.slowed !== 'paused' && !status.overloaded) r.noNewUnexplained++;
      } else if (newTask) noNew = 0;
      if (!learning && r.finishDay === null && settings.goal !== 'keep') r.finishDay = d.day;

      // What Today says.
      if (plan.length) {
        const said = daySummary(plan.map((t) => ({ state: 'pending', minutes: t.minutes ?? 0 })));
        const line = said ? `${said.title} · ${said.line}` : null;
        const expected = `0 of ${plan.length} done · ${Math.max(1, Math.round(total))} min left`;
        if (line !== expected) problem(d, 'day-line', `${line} for ${expected}`);
        // The why-lines, every week (they rebuild the day: costly).
        if (d.day % 7 === 0) {
          for (const t of plan) {
            const why = whyOf(t, d.before, settings, d.time, [], d.agenda);
            if (words(why.short) > SHORT_WORDS) problem(d, 'why', `short "${why.short}" for ${t.id}`);
            if (words(why.summary) > SUMMARY_WORDS) problem(d, 'why', `summary "${why.summary}" for ${t.id}`);
          }
        }
        if (d.day >= WARMUP_DAYS && !lighter && !c.forgiven?.(d.day)) {
          r.low = Math.min(r.low, total);
          r.high = Math.max(r.high, total);
        }
      } else {
        const status = planStatus(d.before, settings, d.time, d.agenda);
        const known = d.before.state.reduce((n: number, s: number) => n + (s === AyahState.Memorized ? 1 : 0), 0);
        const nothing = nothingToday({
          settings,
          known,
          learning: settings.goal !== 'keep' && (known === 0 || status.finishAt !== null || status.targetMissed),
          paused: status.slowed === 'paused',
          asides: d.agenda.asides.length,
          canDoMore: false,
          canRead: false,
          lighter,
        });
        r.emptyCauses[nothing.cause] = (r.emptyCauses[nothing.cause] ?? 0) + 1;
        // An empty ordinary day with something to learn has nothing to say but "No new lines fit today", which it should not be.
        if (nothing.cause === 'noLines') problem(d, 'empty-day', `an empty day with lines to learn (${nothing.line})`);
        if (late.length) problem(d, 'empty-day', `an empty day while ${late.length} passages are late`);
      }
    },
  }, c.seed);
  return r;
}

const ordinary = (r: Report, allow: string[] = []) => Object.entries(r.kinds).filter(([k]) => !allow.includes(k));
const summary = (name: string, r: Report) =>
  `${name}: ${r.days} days, ${r.newTasks} with new lines, late at most ${r.maxLate}, oldest ${r.maxAge} days, no new ${r.noNewRun} days running (${r.noNewUnexplained} unexplained), ` +
  `day ${r.low === Infinity ? '-' : r.low.toFixed(0)}–${r.high.toFixed(0)} min, late minutes ${r.lateMinutes.join(' ')}, empty ${JSON.stringify(r.emptyCauses)}, finished ${r.finishDay ?? '-'}, late while overloaded ${r.overloadedLateDays} days; problems ${JSON.stringify(r.kinds)}`;

const results: string[] = [];
afterAll(() => {
  if (results.length) console.log(results.join('\n'));
});

/** Mostly Shaky or Forgot: 20% solid, 50% shaky, 30% forgot, new lines as review. */
const struggling = (task: Task, _s: Snapshot, _t: number, day: number, k: number): Confidence => {
  const h = hash(day * 13 + k * 5 + 1);
  return h < 0.2 ? 'solid' : h < 0.7 ? 'shaky' : 'weak';
};

describeLong('real reciters over months', () => {
  test('a beginner on Juz ‘Amma at 10 minutes, a year', () => {
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 10, goal: 'parts', goalJuz: [30] };
    const r = run({ name: 'beginner', start: () => emptySnapshot(), settings, days: 365 });
    results.push(summary('beginner, Juz Amma, 10 min', r));
    expect(r.problems).toEqual([]);
    // The projection made on the first day is never more than a week earlier than a run rated as it assumes.
    // (Rated 30% shaky or forgot in review, as `mixed` is, the run finishes about 47 days later: the estimate moves as it goes.)
    const projected = summarizePlan(emptySnapshot(), settings, NOW).finishAt;
    expect(projected).not.toBeNull();
    const expected = run({ name: 'beginner, expected', start: () => emptySnapshot(), settings, days: 365, pattern: 'expected' });
    expect(expected.problems).toEqual([]);
    expect(expected.finishDay).not.toBeNull();
    const projectedDay = calendarDaysBetween(NOW, projected!);
    results.push(`beginner: projected to finish on day ${projectedDay}, finished on day ${expected.finishDay} rated as expected, ${r.finishDay} rated mixed`);
    expect(projectedDay).toBeGreaterThanOrEqual(expected.finishDay! - 7);
  });

  test('a slow beginner (new lines at twice the assumed pace) at 10 minutes, Juz ‘Amma, two years: reported', () => {
    // An owner question, not a guarantee: new work is built only when the day has a whole line's minutes for it,
    // while the projection and the summary's `weekLines` count the fractions. Here most days are left half empty
    // and the run finishes far later than the first day's estimate. Only the structural checks are asserted.
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 10, goal: 'parts', goalJuz: [30], speed: { review: 1, fresh: 2 } };
    const summaryNow = summarizePlan(emptySnapshot(), settings, NOW);
    const r = run({ name: 'slow beginner', start: () => emptySnapshot(), settings, days: 730, pattern: 'expected' });
    let halfEmpty = 0;
    for (const plan of r.plans.values()) if (minutesOf(plan) < settings.minutes / 2) halfEmpty++;
    results.push(
      summary('slow beginner, 10 min', r) +
        `; projected day ${summaryNow.finishAt ? calendarDaysBetween(NOW, summaryNow.finishAt) : null}, said ${summaryNow.lines} lines a day and ${summaryNow.weekLines} a week; ${halfEmpty} of ${r.plans.size} days under half the minutes`,
    );
    expect(ordinary(r)).toEqual([]);
  });

  test('ten juz at 30 minutes, a year', () => {
    const r = run({ name: 'ten juz', start: () => mixedStart(21, 30), settings: { ...DEFAULT_SETTINGS, minutes: 30 }, days: 365 });
    results.push(summary('ten juz, 30 min', r));
    expect(r.problems).toEqual([]);
  });

  test('a hafiz with all 30 juz at 60 minutes, keeping, a year', () => {
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 60, goal: 'keep' };
    const status = planStatus(mixedStart(1, 30), settings, NOW);
    const r = run({ name: 'hafiz', start: () => mixedStart(1, 30), settings, days: 365 });
    results.push(summary(`hafiz, 60 min (overloaded ${status.overloaded}, needs ${status.neededMinutes})`, r));
    // Overloaded (needs more than 60): lateness is the honest answer, said every day. Everything else holds.
    expect(ordinary(r, status.overloaded ? ['late', 'idle-while-late'] : [])).toEqual([]);
    if (!status.overloaded) expect(r.problems).toEqual([]);
  });

  // At the needed minutes with 10% of review forgotten, repair grows to near half by month six: the plan then says
  // it is overloaded (and asks for about 70 minutes) on every day anything is late. Late only on those days.
  test('a hafiz at the minutes the plan says are needed is on time, or told it needs more', () => {
    const base: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 60, goal: 'keep' };
    const needed = planStatus(mixedStart(1, 30), base, NOW).neededMinutes;
    const settings = { ...base, minutes: needed };
    // At the needed minutes the budget is enough: overloaded only for the late backlog it starts with (lib/plan `overloadedOf`).
    const start = planStatus(mixedStart(1, 30), settings, NOW);
    expect([start.overloaded, start.neededMinutes]).toEqual([start.behind > 0, needed]);
    const r = run({ name: `hafiz at ${needed}`, start: () => mixedStart(1, 30), settings, days: 240 });
    results.push(summary(`hafiz at the needed ${needed} min`, r));
    expect(r.problems).toEqual([]);
  });

  test('ten juz at 30, away a week at day 60 and three weeks at day 150', () => {
    const away = (day: number) => (day >= 60 && day < 67) || (day >= 150 && day < 171);
    // Back from an absence: the first weeks are the catch-up (late is paid first, new work held).
    const forgiven = (day: number) => (day >= 60 && day < 67 + 35) || (day >= 150 && day < 171 + 50);
    const r = run({ name: 'away', start: () => mixedStart(21, 30), settings: { ...DEFAULT_SETTINGS, minutes: 30 }, days: 365, attend: (d) => !away(d), forgiven });
    results.push(summary('ten juz, away 1 and 3 weeks', r));
    expect(r.problems).toEqual([]);
  });

  test('three juz at 20, rating mostly Shaky or Forgot, a year', () => {
    const r = run({ name: 'struggling', start: () => mixedStart(28, 30), settings: { ...DEFAULT_SETTINGS, minutes: 20 }, days: 365, rate: struggling });
    results.push(summary('three juz, mostly shaky/forgot, 20 min', r));
    expect(r.problems).toEqual([]);
  });

  test('a beginner at 10 minutes with dated goals they cannot meet', () => {
    const goals: DatedGoal[] = [
      { id: 'g1', target: { unit: 'juz', n: 30 }, by: shiftDay(dayKey(NOW), 30), from: dayKey(NOW) },
      { id: 'g2', target: { unit: 'surah', n: 67 }, by: shiftDay(dayKey(NOW), 45), from: dayKey(NOW) },
    ];
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 10 };
    const agenda = { ...NO_AGENDA, goals };
    const status = planStatus(emptySnapshot(), settings, NOW, agenda);
    expect(status.goals.some((g) => g.status === 'behind')).toBe(true);
    const r = run({ name: 'goals', start: () => emptySnapshot(), settings, days: 240, agenda: () => agenda });
    results.push(summary(`beginner with goals (needs ${status.neededMinutes} min; ${status.goals.map((g) => `${g.title} ${g.status}`).join(', ')})`, r));
    expect(r.problems).toEqual([]);
  });

  test('three juz with goals at 20 minutes: review is what it is without them', () => {
    const goals: DatedGoal[] = [{ id: 'g1', target: { unit: 'juz', n: 27 }, by: shiftDay(dayKey(NOW), 40), from: dayKey(NOW) }];
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 20 };
    const r = run({ name: 'three juz, goal', start: () => mixedStart(28, 30), settings, days: 150, agenda: () => ({ ...NO_AGENDA, goals }) });
    results.push(summary('three juz with a goal, 20 min', r));
    expect(r.problems).toEqual([]);
  });

  test('ten juz at 30 with lighter days: 14 from day 40, 7 from day 100', () => {
    const edit = (agenda: Agenda, day: number, _s: Snapshot, time: number) => {
      if (day === 40) return { ...agenda, pause: startPause(agenda.pause, dayKey(time), 14) ?? agenda.pause };
      if (day === 100) return { ...agenda, pause: startPause(agenda.pause, dayKey(time), 7) ?? agenda.pause };
      return agenda;
    };
    const forgiven = (day: number) => (day >= 40 && day < 54 + 40) || (day >= 100 && day < 107 + 30);
    const r = run({ name: 'lighter', start: () => mixedStart(21, 30), settings: { ...DEFAULT_SETTINGS, minutes: 30 }, days: 240, edit, forgiven });
    results.push(summary('ten juz, lighter days', r));
    expect(r.problems).toEqual([]);
  });

  // E42b, found by the seed ensemble (seeds 25 and 34): the run stopped short of its minutes (at a resting passage, or
  // with less than SPLIT_FROM of the next passage left) and the pieces were held to their quarter while a late passage
  // waited outside the day, so the day was planned under its budget less the allowance with late material left out.
  test.each([25, 34])('E42b: no idle minutes while late material waits (ten juz at 30 with lighter days, seed %i)', (seed) => {
    const edit = (agenda: Agenda, day: number, _s: Snapshot, time: number) => {
      if (day === 40) return { ...agenda, pause: startPause(agenda.pause, dayKey(time), 14) ?? agenda.pause };
      if (day === 100) return { ...agenda, pause: startPause(agenda.pause, dayKey(time), 7) ?? agenda.pause };
      return agenda;
    };
    const forgiven = (day: number) => (day >= 40 && day < 54 + 40) || (day >= 100 && day < 107 + 30);
    const r = run({ name: 'lighter', start: () => mixedStart(21, 30), settings: { ...DEFAULT_SETTINGS, minutes: 30 }, days: 240, edit, forgiven, seed });
    expect(r.problems).toEqual([]);
  });

  // Review fix (2026-12-08): the second pull pass took material at its deadline (not yet late) too, as an 'overdue' piece:
  // the coral Overdue mark on material that is not late and a piece the hard limit may not cut (E43 F1's defect again).
  // Late is `deadlineDays`' rule, past the deadline. Every passage it takes is past its deadline; the days it acts on are
  // counted so the check is not met by nothing.
  test.each([25, 34, 0])('the second pull pass takes only material past its deadline (ten juz at 30 with lighter days, seed %i)', (seed) => {
    const edit = (agenda: Agenda, day: number, _s: Snapshot, time: number) => {
      if (day === 40) return { ...agenda, pause: startPause(agenda.pause, dayKey(time), 14) ?? agenda.pause };
      if (day === 100) return { ...agenda, pause: startPause(agenda.pause, dayKey(time), 7) ?? agenda.pause };
      return agenda;
    };
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30 };
    const notLate: string[] = [];
    let taken = 0;
    simulate(
      {
        start: mixedStart(21, 30),
        settings,
        days: 240,
        pattern: 'mixed',
        edit,
        onDay: (d: SimDay) => {
          const { trace } = explainPlan(d.before, d.settings, d.time, [], d.agenda);
          for (const n of trace.old?.leftoverPassages ?? []) {
            taken++;
            const past = passagePastDeadline(d.outlook.get(n)!, d.before, d.time) ?? 0;
            if (past <= 0) notLate.push(`day ${d.day} passage ${n}: ${past} days past its deadline`);
            expect(trace.old!.chosen.get(n)).toBe('overdue');
          }
        },
      },
      seed,
    );
    expect(notLate).toEqual([]);
    expect(taken).toBeGreaterThan(0);
  });

  test('three juz, Juz ‘Amma by heart, 420 days: its yearly checks come and the rest is on time', () => {
    const byHeart = (start: Snapshot): Agenda => {
      let h = markHeart(undefined, { unit: 'surah', n: 78 }, start, NOW)!;
      for (let n = 79; n <= 114; n++) h = markHeart(h, { unit: 'surah', n }, start, NOW)!;
      return { ...NO_AGENDA, byHeart: h };
    };
    const checked = new Set<number>();
    let lastCheck = 0;
    const r = run({
      name: 'by heart',
      start: () => mixedStart(28, 30),
      settings: { ...DEFAULT_SETTINGS, minutes: 20, goal: 'keep' },
      days: 420,
      pattern: 'solid',
      agenda: byHeart,
    });
    // The checks themselves: read off the plans.
    for (const [day, plan] of r.plans) {
      // A check is its own piece, or joined to another it runs on from (the run, read as one stretch: `joined`).
      for (const t of plan)
        for (const p of t.pieces ?? [])
          for (const ranges of [...(p.role === 'check' ? [p.ranges] : []), ...(p.joined ?? []).filter((j) => j.role === 'check').map((j) => j.ranges)])
            for (const id of idsOf(ranges)) {
              checked.add(id);
              lastCheck = Math.max(lastCheck, day);
            }
    }
    const juz30 = juzRange(30);
    let unchecked = 0;
    for (let id = juz30.start; id <= juz30.end; id++) if (!checked.has(id)) unchecked++;
    results.push(summary('three juz, Juz 30 by heart', r) + `; ${unchecked} ayahs of Juz 30 never checked, last check day ${lastCheck}`);
    expect(r.problems).toEqual([]);
    expect(unchecked).toBe(0);
  });

  test('ten juz with the budget changed: 30, then 10 at day 90, then 60 at day 180', () => {
    const base: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30 };
    const s10 = { ...base, minutes: 10 };
    const s60 = { ...base, minutes: 60 };
    const settingsOn = (day: number) => (day < 90 ? base : day < 180 ? s10 : s60);
    // At 10 minutes ten juz cannot be kept (overloaded, said every day): lateness then, and its catch-up, are the honest answer.
    const forgiven = (day: number) => day >= 90 && day < 180 + 45;
    const r = run({ name: 'budget', start: () => mixedStart(21, 30), settings: base, settingsOn, days: 300, forgiven });
    results.push(summary('ten juz, 30 → 10 → 60 min', r));
    expect(ordinary(r, ['idle-while-late'])).toEqual([]);
    expect(r.kinds['idle-while-late'] ?? 0).toBe(0);
  });

  test('three juz at 20, moving from New York to Tokyo at day 50 and to Los Angeles at day 100', () => {
    const zone = process.env.TZ;
    const zones: [number, string][] = [
      [50, 'Asia/Tokyo'],
      [100, 'America/Los_Angeles'],
    ];
    try {
      const r = run({
        name: 'time zones',
        start: () => mixedStart(28, 30),
        settings: { ...DEFAULT_SETTINGS, minutes: 20 },
        days: 160,
        before: (day) => {
          for (const [at, z] of zones)
            if (day === at) {
              process.env.TZ = z;
              resetDayCache();
            }
        },
      });
      results.push(summary('three juz, time zones', r));
      expect(r.problems).toEqual([]);
    } finally {
      process.env.TZ = zone;
      resetDayCache();
    }
  });

  test('ten juz at 30, a teacher’s assignments arriving at day 30 and leaving at day 75', () => {
    const memorize: Assigned = { id: 'a1', kind: 'memorize', range: surahRange(18), due: shiftDay(dayKey(NOW), 60), from: shiftDay(dayKey(NOW), 30) };
    const review: Assigned = { id: 'a2', kind: 'review', range: juzRange(25), due: shiftDay(dayKey(NOW), 40), from: shiftDay(dayKey(NOW), 30) };
    let firstNewAfter: string | null = null;
    const plainAfter: number[] = [];
    const r = run({
      name: 'assigned',
      start: () => mixedStart(21, 30),
      settings: { ...DEFAULT_SETTINGS, minutes: 30 },
      days: 150,
      edit: (agenda, day) => {
        if (day === 30) return { ...agenda, assigned: [memorize, review] };
        if (day === 75) return { ...agenda, assigned: [] };
        return agenda;
      },
      // Once they have left, the plan is exactly the plain one.
      check: (d) => {
        if (d.day >= 75 && JSON.stringify(buildPlan(d.before, d.settings, d.time, { ...d.agenda, assigned: undefined })) !== JSON.stringify(d.plan)) plainAfter.push(d.day);
      },
    });
    expect(plainAfter).toEqual([]);
    for (let day = 30; day < 75; day++) {
      const t = r.plans.get(day)?.find((x) => x.kind === 'new');
      if (t && !firstNewAfter) firstNewAfter = `${day}: ${t.title}${t.assigned ? ' (assigned)' : ''}`;
    }
    // Review of Juz 25: every memorized ayah recited at least once after it was set, before it was due.
    const recited = new Set<number>();
    for (let day = 30; day <= 40; day++) for (const t of r.plans.get(day) ?? []) if (t.kind !== 'new') for (const id of idsOf(t.ranges)) recited.add(id);
    const j = juzRange(25);
    let waiting = 0;
    for (let id = j.start; id <= j.end; id++) if (!recited.has(id)) waiting++;
    results.push(summary('ten juz, assignments', r) + `; first new lines after: ${firstNewAfter}; Juz 25 ayahs not reviewed by its due day: ${waiting}`);
    expect(r.problems).toEqual([]);
    expect(firstNewAfter).toMatch(/assigned/);
  });

  test('ten juz at 30, skipping a quarter of tasks, then reciting only the first task: no structural problem', () => {
    for (const pattern of ['skips', 'partial'] as Pattern[]) {
      const r = run({ name: pattern, start: () => mixedStart(21, 30), settings: { ...DEFAULT_SETTINGS, minutes: 30 }, days: 240, pattern });
      results.push(summary(`ten juz, ${pattern}`, r));
      // Letting material wait is the reciter's choice: late, and late before new, are expected there.
      expect(ordinary(r, ['late', 'new-before-late', 'idle-while-late'])).toEqual([]);
    }
  });
});
