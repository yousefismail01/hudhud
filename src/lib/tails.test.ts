/**
 * The tail rule (E11; owner, 2026-12-08: kept, subject to its gates; `finishesTail` in plan.ts). A passage the walk would
 * leave with one or two ayahs is finished the same day when that fits the room the rule may use, and only then: the
 * run's own allowance (a run by whole surahs whose first passage is longer than the day), or, for a piece pulled forward,
 * what the run can give up (a tenth of the budget at most, the pieces' room counted once), while nothing owed first
 * waits anywhere in older review (past or at its deadline, repair due) and never on an overloaded day.
 *
 * Each guard has a case that fails without it (CLOSURE E11 records the mutations): `FINISH_TAILS` false fails the
 * finished cases; the room check, the deferred ones; the owed-first guard (or the earlier late-only one), the An-Naba,
 * Juz 'Amma and generated cases; the over-room cap, the Al-Baqarah 289 case; counting a tail piece's room twice, the saved
 * days with a second piece read in it or the pieces past older review's minutes; the overloaded guard, ten juz at 10 minutes.
 */
import { passageOfAyah, passageRange, surahRange, TOTAL_AYAHS } from '@/data/quran';
import { type Agenda, dayAllowance, DEFAULT_SETTINGS, explainPlan, isDueOn, NO_AGENDA, outlookAt, OVERLOADED_PULL_SHARE, passageOutlook, type PlanSettings, planStatus, type Task } from '@/lib/plan';
import { emptySnapshot, type Snapshot } from '@/lib/snapshot';
import { AyahState } from '@/lib/strength';
import { juz, NOW, snapshotOf } from '@/lib/testing';
import { ENSEMBLE_SEED } from '@/lib/testing-ensemble';
import { genCase } from '@/lib/testing-gen';
import { passagePastDeadline } from '@/lib/testing-metrics';
import { describeLong, mixedStart, type Pattern, type SimDay, simulate, spread } from '@/lib/testing-sim';

const EPS = 1e-9;
const fs = jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string }>('fs');
const span = (rs: { start: number; end: number }[]) => rs.map((r) => `${r.start}-${r.end}`).join(',');
const pieceOf = (old: Task, role: string) => old.pieces!.filter((p) => p.role === role);

describe('the tail rule (E11)', () => {
  test('a run by whole surahs finishes its first passage within its allowance rather than leave one ayah', () => {
    // An-Nisa' kept, 8 days since review, 5 minutes with new work: the run's first passage (An-Nisa' 1-10, 494-503) is
    // longer than the run's minutes; what fits leaves one ayah, and the run's allowance holds it.
    const snapshot = snapshotOf([{ ranges: [surahRange(4)], strength: 0.9, reviewedDaysAgo: 8 }]);
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 5, goal: 'all' };
    const { tasks, trace } = explainPlan(snapshot, settings, NOW);
    const old = tasks.find((t) => t.kind === 'old')!;
    const t = trace.old!;
    expect(t.whole).toBe(true);
    expect(passageRange(passageOfAyah(494))).toEqual({ start: 494, end: 503 });
    expect(span(pieceOf(old, 'run')[0].ranges)).toBe('494-503');
    // Not one indivisible long ayah (review fix: the flag let the hard limit's trim keep a rebuilt day over it).
    expect(old.longAyah).toBeUndefined();
    // Past the run's own minutes (it would not fit), within its allowance and the day's.
    expect(old.minutes!).toBeGreaterThan(t.runLimit + EPS);
    expect(old.minutes!).toBeLessThanOrEqual(t.runLimit + t.runAllowance + EPS);
    expect(tasks.reduce((s, x) => s + (x.minutes ?? 0), 0)).toBeLessThanOrEqual(settings.minutes + dayAllowance(settings.minutes) + EPS);
  });

  test('deferred when the allowance cannot hold it: no new work to give one up, the run leaves two ayahs', () => {
    // Al-Ma'idah kept at 3 minutes: the run's allowance is what new work gives up (almost nothing: review takes the
    // budget), so finishing Al-Ma'idah 1-5 (670-674) would pass the budget for review. The tail waits.
    const snapshot = snapshotOf([{ ranges: [surahRange(5)], strength: 0.9, reviewedDaysAgo: 8 }]);
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 3, goal: 'keep' };
    const { tasks, trace } = explainPlan(snapshot, settings, NOW);
    const old = tasks.find((t) => t.kind === 'old')!;
    expect(passageRange(passageOfAyah(670))).toEqual({ start: 670, end: 674 });
    expect(span(pieceOf(old, 'run')[0].ranges)).toBe('670-672');
    expect(trace.old!.runAllowance).toBeLessThan(0.1);
  });

  test('a piece pulled forward finishes its passage within a tenth of the budget, paid by the run, when nothing else late waits', () => {
    const snapshot = snapshotOf([{ ranges: [surahRange(2)], strength: 0.9, reviewedDaysAgo: 15 }]);
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 5, goal: 'keep' };
    const { tasks, trace } = explainPlan(snapshot, settings, NOW);
    const old = tasks.find((t) => t.kind === 'old')!;
    const piece = pieceOf(old, 'overdue')[0];
    const end = piece.ranges[piece.ranges.length - 1].end;
    expect(span(piece.ranges)).toBe('160-174');
    expect(passageRange(passageOfAyah(end)).end).toBe(end);
    // The run reads its own passage as before; the minutes are the run's, older review stays within its limit.
    expect(span(pieceOf(old, 'run')[0].ranges)).toBe('8-14');
    expect(old.minutes!).toBeLessThanOrEqual(trace.old!.limit + EPS);
  });

  test('deferred while another late passage waits: late material first, the tail another day', () => {
    // Al-Baqarah 25 days unreviewed at 10 minutes: the first late piece (37-51) would leave Al-Baqarah 44-45 (52-53);
    // finishing them would take the minutes the late passage 67-68 is read in. The tail waits; 67-68 is read.
    const snapshot = snapshotOf([{ ranges: [surahRange(2)], strength: 0.9, reviewedDaysAgo: 25 }]);
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 10, goal: 'keep' };
    const { tasks } = explainPlan(snapshot, settings, NOW);
    const old = tasks.find((t) => t.kind === 'old')!;
    const late = pieceOf(old, 'overdue').map((p) => span(p.ranges));
    expect(late).toEqual(['37-51', '67-68']);
    expect(passageRange(passageOfAyah(51)).end).toBe(53);
  });

  // Second review (2026-12-09): a piece's tail is paid by the run, and the run it shortened could stop before due repair in
  // its reach (An-Naba 1-40, repair, interval 4, waited to the next day: Juz 'Amma growing at 30, seed 1, day 12, on the
  // previous engine's trajectory), or the tail took the room of a later piece owed first. The guard now reads everything
  // owed first in older review (past or at its deadline, repair due), in the walk's reach or not. Young and recent
  // material is the recent task's, which a tail never touches.
  const owedLeftOut = (d: SimDay, tasks: Task[]) => {
    const read = new Set<number>();
    for (const t of tasks) for (const r of t.ranges) for (let id = r.start; id <= r.end; id++) read.add(passageOfAyah(id));
    const left = new Set<number>();
    // Every row: a passage surveyed by stretches (plan E8, a row per stretch) is owed when any of its stretches is.
    for (const o of d.rows) {
      if (o.tier === 'recent' || o.young || read.has(o.passage)) continue;
      const past = passagePastDeadline(o, d.before, d.time);
      if ((past !== null && past >= 0) || (o.tier === 'repair' && isDueOn(o.dueDay, d.time))) left.add(o.passage);
    }
    return [...left];
  };
  const dayOf = (start: () => Snapshot, settings: PlanSettings, pattern: Pattern, seed: number, day: number): SimDay => {
    let found: SimDay | null = null;
    simulate({ start: start(), settings, days: day + 1, pattern, onDay: (d) => { if (d.day === day) found = d; } }, seed);
    return found!;
  };

  // Days on which the guards decide, saved (`__fixtures__/e11-guard-days.json`, each ayah's state in runs of equal
  // ayahs): an engine change moves the simulated days these tests first read (the walk's room, tried on e42a on
  // 2026-12-09, did), and on the days it reaches the guards may no longer decide (the tail not offered, no mutation
  // changes the day). Two (Juz 'Amma at 15, day 70; two juz at 12, day 99) were found on cffc3d6 by re-planning every
  // day of 210 runs (five starts, budgets 5 to 30, mixed and skips, seeds 0 to 2, 160 days) under each guard's mutation.
  // Those marked (E8) were found again the same way on the weak-stretch engine (E8, 2026-12-09), which offers no tail on
  // the earlier days (each one's due repair waits there for other due repair, tail or no tail): every one is a day both
  // sibling rules plan alike and on which the mutation named beside it changes the plan.
  const guardDays = (() => {
    type Run = [number, number, number, number, number, number];
    type Saved = { settings: PlanSettings; time: number; agenda: Agenda; runs: Run[] };
    const saved = JSON.parse(fs.readFileSync(`${process.cwd()}/src/lib/__fixtures__/e11-guard-days.json`, 'utf8')) as Record<string, Saved>;
    return Object.fromEntries(
      Object.entries(saved).map(([name, x]) => {
        const snapshot = emptySnapshot();
        for (const [first, last, state, strength, reviewedAt, memorizedAt] of x.runs)
          for (let id = first; id <= last; id++) {
            snapshot.state[id] = state;
            snapshot.strength[id] = strength;
            snapshot.reviewedAt[id] = reviewedAt;
            snapshot.memorizedAt[id] = memorizedAt;
          }
        return [name, { ...x, snapshot }];
      }),
    );
  })();

  test('a tail never delays what is owed first: due repair in the run\'s reach, a later piece owed first', () => {
    // Each ayah's row (its stretch, E8) is repair due today and read today; under the late-only guard, or with no guard, a
    // tail is finished instead and it is not (in the run's reach: Al-Balad 1 on Juz 'Amma at 30, day 147; Al-Mujadila 1
    // on three juz at 15 with skips. A later piece: Sad 1 on ten juz at 15, day 76; Al-Ma'arij 1 on two juz at 12 with
    // skips).
    for (const [name, ayah] of [
      ["Juz 'Amma at 30, mixed, seed 0, day 147 (E8)", 6024],
      ['three juz at 15, skips, seed 0, day 35 (E8)', 5105],
      ['ten juz at 15, mixed, seed 2, day 76 (E8)', 3971],
      ['two juz at 12, skips, seed 2, day 43 (E8)', 5376],
    ] as const) {
      const x = guardDays[name];
      const o = outlookAt(passageOutlook(x.snapshot, x.settings, x.time, x.agenda), ayah)!;
      expect([name, o.tier, isDueOn(o.dueDay, x.time)]).toEqual([name, 'repair', true]);
      const { tasks } = explainPlan(x.snapshot, x.settings, x.time, [], x.agenda);
      expect([name, tasks.some((t) => t.ranges.some((r) => r.start <= ayah && r.end >= ayah))]).toEqual([name, true]);
    }
    // A generated reciter at 20 minutes: Al-Baqarah 79 (its passage owed first) keeps its piece.
    const g = genCase(1181);
    const gTasks = explainPlan(g.snapshot, { ...g.settings, minutes: 20 }, NOW, [], g.agenda).tasks;
    expect(gTasks.some((t) => t.kind === 'old' && t.ranges.some((r) => r.start <= 79 && r.end >= 79))).toBe(true);
  });

  test('on a day a piece finishes a tail, nothing owed first is left out of the day (runs the rule acts on)', () => {
    // The last three runs are where the guard decided on the walk's room's engine (e42a, 2026-12-09): without it, or
    // with the late-only guard, a tail was finished on a day that left due repair out (day 20, day 23, day 12: An-Naba
    // 31–40).
    const left: string[] = [];
    let tailDays = 0;
    for (const [name, start, minutes, pattern, seed, days] of [
      ['Juz Amma at 8, skips', () => mixedStart(30, 30), 8, 'skips', 0, 60],
      ['Juz Amma at 10', () => mixedStart(30, 30), 10, 'mixed', 0, 80],
      ['ten juz at 15', () => mixedStart(21, 30), 15, 'mixed', 1, 40],
      ['Juz Amma at 8, skips, seed 2', () => mixedStart(30, 30), 8, 'skips', 2, 30],
      ['three juz at 10, skips', () => mixedStart(28, 30), 10, 'skips', 1, 30],
      ['growing from Juz Amma at 30', () => spread(30, 30, 0.9, 20), 30, 'mixed', 1, 20],
    ] as const) {
      simulate({
        start: start(),
        settings: { ...DEFAULT_SETTINGS, minutes, goal: 'all' },
        days,
        pattern,
        onDay: (d) => {
          const { trace, tasks } = explainPlan(d.before, d.settings, d.time, [], d.agenda);
          if (!trace.old || trace.old.tailMinutes <= 0) return;
          tailDays++;
          for (const n of owedLeftOut(d, tasks)) left.push(`${name}, day ${d.day}: passage ${n}`);
        },
      }, seed);
    }
    expect(left).toEqual([]);
    expect(tailDays).toBeGreaterThan(0);
  });

  // Second review: the pieces could pass `afterRescue` (each piece's over-room minutes were recomputed afresh, and a tail
  // piece's room was left to later pieces as well as paid again by the run): older review over its limit, the walk
  // standing still (Juz 'Amma at 5, day 146; two juz at 12, seed 2, day 157: 3.5 minutes of pieces against 2.6).
  // `afterRescue` less the pieces' room, counted once, now caps every piece's over-room minutes.
  const inRoom = (tasks: Task[], o: NonNullable<ReturnType<typeof explainPlan>['trace']['old']>) =>
    (tasks.find((t) => t.kind === 'rescue')?.minutes ?? 0) + o.pulledMinutes - o.leftoverMinutes - o.spareMinutes;

  test('the pieces never pass older review\'s minutes: rescue and pieces within its limit', () => {
    // Al-Baqarah 289-290 weak, the walk at An-Naba, 14 minutes: finishing 290 within a tenth of the budget would take
    // 3.75 minutes of pieces against 3.11 (the run left nothing): read 289 alone.
    const cap = snapshotOf([
      { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 10 },
      { ranges: [{ start: 289, end: 290 }], strength: 0.5, reviewedDaysAgo: 8 },
      { ranges: [{ start: 3480, end: 3500 }], strength: 0.9, reviewedDaysAgo: 1, learnedDaysAgo: 2 },
    ]);
    const capPlan = explainPlan(cap, { ...DEFAULT_SETTINGS, minutes: 14, goal: 'all' }, NOW, [], { ...NO_AGENDA, walk: surahRange(78).start });
    expect(inRoom(capPlan.tasks, capPlan.trace.old!)).toBeLessThanOrEqual(capPlan.trace.old!.limit + EPS);
    expect(pieceOf(capPlan.tasks.find((t) => t.kind === 'old')!, 'overdue').map((p) => span(p.ranges))).toEqual(['289-289']);

    for (const [start, minutes, seed, day] of [
      [() => mixedStart(30, 30), 5, 0, 146],
      [() => mixedStart(29, 30), 12, 2, 157],
      [() => mixedStart(28, 30), 10, 9, 25],
    ] as const) {
      const d = dayOf(start, { ...DEFAULT_SETTINGS, minutes, goal: 'all' }, 'mixed', seed, day);
      const { tasks, trace } = explainPlan(d.before, d.settings, d.time, [], d.agenda);
      expect(inRoom(tasks, trace.old!)).toBeLessThanOrEqual(trace.old!.limit + EPS);
    }
    // Saved days where a tail piece's room counted twice takes the pieces past the limit (3.31 against 3.14 minutes,
    // 2.88 against 2.73: a second piece, and no run).
    for (const name of ["Juz 'Amma at 15, skips, seed 2, day 70", 'two juz at 12, skips, seed 0, day 99']) {
      const x = guardDays[name];
      const { tasks, trace } = explainPlan(x.snapshot, x.settings, x.time, [], x.agenda);
      expect([name, inRoom(tasks, trace.old!) <= trace.old!.limit + EPS]).toEqual([name, true]);
    }
  });

  // The review's three days themselves, as they stood on the engine they were found on (4b9d05f): progress, agenda and
  // time saved in `__fixtures__/e11-third-review.json` (trajectory-free: a simulation reaches other days on this engine).
  // There: Juz 'Amma at 5, day 146, pieces 1.393 with rescue 1.571 against 2.5 (older review 2.964, no run); two juz at
  // 12, seed 2, day 157, pieces 3.5 against 2.636; Juz 'Amma growing at 30, seed 1, day 12, a 0.111 tail shortened the
  // run and An-Naba 1-40 waited.
  const fixtureDays = (() => {
    type Row = [number, number, number, number, number];
    type Saved = { settings: PlanSettings; time: number; agenda: Agenda; rows: Row[] };
    const saved = JSON.parse(fs.readFileSync(`${process.cwd()}/src/lib/__fixtures__/e11-third-review.json`, 'utf8')) as Record<string, Saved>;
    return Object.fromEntries(
      Object.entries(saved).map(([name, x]) => {
        const snapshot = emptySnapshot();
        for (const [id, state, strength, reviewedAt, memorizedAt] of x.rows) {
          snapshot.state[id] = state;
          snapshot.strength[id] = strength;
          snapshot.reviewedAt[id] = reviewedAt;
          snapshot.memorizedAt[id] = memorizedAt;
        }
        return [name, { ...x, snapshot }];
      }),
    );
  })();

  test('the review\'s days as they stood: the pieces within older review\'s minutes, An-Naba read', () => {
    for (const name of ['juz-amma-5-day-146', 'two-juz-12-seed-2-day-157']) {
      const x = fixtureDays[name];
      const { tasks, trace } = explainPlan(x.snapshot, x.settings, x.time, [], x.agenda);
      expect([name, inRoom(tasks, trace.old!) <= trace.old!.limit + EPS]).toEqual([name, true]);
      expect([name, tasks.find((t) => t.kind === 'old')!.minutes! <= trace.old!.limit + trace.old!.runAllowance + EPS]).toEqual([name, true]);
    }
    const naba = fixtureDays['naba-growing-30-seed-1-day-12'];
    const nabaTasks = explainPlan(naba.snapshot, naba.settings, naba.time, [], naba.agenda).tasks;
    expect(nabaTasks.some((t) => t.kind === 'old' && t.ranges.some((r) => r.start <= 5673 && r.end >= 5712))).toBe(true);
  });

  test('a piece that finishes a tail spends its room: no later piece is read in it', () => {
    // Counted twice, the room went on to a later piece: Al-Ma'arij 27 and 37 after As-Saf 3–9, At-Takathur after Quraysh
    // to Al-Ma'un and Al-Falaq 1–5.
    for (const [name, pieces] of [
      ['three juz at 10, mixed, seed 1, day 60 (E8)', ['5166-5172']],
      ['two juz at 12, skips, seed 0, day 43 (E8)', ['6194-6204', '6226-6230']],
    ] as const) {
      const x = guardDays[name];
      const { tasks, trace } = explainPlan(x.snapshot, x.settings, x.time, [], x.agenda);
      expect(trace.old!.tailMinutes).toBeGreaterThan(0);
      expect(pieceOf(tasks.find((t) => t.kind === 'old')!, 'overdue').map((p) => span(p.ranges))).toEqual([...pieces]);
    }
  });

  test('an overloaded day finishes no tail: the pieces keep their quarter (H1; ten juz at 10 minutes)', () => {
    // Nothing late, nothing owed first: without the guard the piece would finish Al-Hadid's passage (3428) past the quarter.
    const { tasks, trace } = explainPlan(mixedStart(21, 30), { ...DEFAULT_SETTINGS, minutes: 10 }, NOW);
    const o = trace.old!;
    expect(o.overloaded).toBe(true);
    expect(inRoom(tasks, o)).toBeLessThanOrEqual(o.limit * OVERLOADED_PULL_SHARE + EPS);
    expect(pieceOf(tasks.find((t) => t.kind === 'old')!, 'overdue').map((p) => span(p.ranges))).toEqual(['3420-3427']);
  });

  test('an overloaded day finishes no tail past older review\'s minutes (H1)', () => {
    // Every juz at 5 to 20 minutes (plan-guards' H1 reciter): overloaded, the pieces keep their quarter and the run
    // reads passage by passage; no allowance is spent on a tail.
    for (const minutes of [5, 10, 15, 20]) {
      const parts = Array.from({ length: 30 }, (_, i) => ({ ranges: [juz(i + 1)], strength: (i + 1) % 7 === 0 ? 0.5 : 0.95, reviewedDaysAgo: (i + 1) % 9 }));
      const snapshot = snapshotOf(parts);
      const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes };
      expect(planStatus(snapshot, settings, NOW).overloaded).toBe(true);
      const { tasks, trace } = explainPlan(snapshot, settings, NOW);
      const old = tasks.find((t) => t.kind === 'old')!;
      expect(trace.old!.whole).toBe(false);
      expect(trace.old!.runAllowance).toBe(0);
      expect(old.minutes!).toBeLessThanOrEqual(trace.old!.limit + EPS);
    }
  });
});

describeLong('the tail rule across the Quran and budgets 5 to 90 (E11)', () => {
  const STARTS: [string, () => ReturnType<typeof mixedStart>][] = [
    ['Juz Amma', () => mixedStart(30, 30)],
    ['three juz', () => mixedStart(28, 30)],
    ['ten juz', () => mixedStart(21, 30)],
    ['growing from Juz Amma', () => spread(30, 30, 0.9, 20)],
    ['the whole Quran', () => mixedStart(1, 30)],
  ];
  const BUDGETS = [5, 10, 20, 30, 45, 60, 90];
  // E8 (the weak-stretch survey; the lead's approval of 2026-12-10 under the owner's E8 rule, where the engine before it
  // fails across seeds and E8 fails at fewer): growing from Juz 'Amma, older review over its limit on one day of E8's
  // single trajectory, 3.08 minutes against 2.07 (5 minutes, day 27; seeds 1-20: E8 over at 8, the engine before it at
  // 9). That day the run reads Al-A'la to its limit and an overdue piece beside it (Ad-Duhaa, repair) takes 1.01 minutes
  // past older review's limit, of new work's time, as late material paid first may (the day is 4.2 of its 5 minutes).
  // This assertion allows the limit, plus the run's allowance on a day read by whole surahs, only: narrower than that
  // rule. It is kept as it is. Pinned, never raised: a `test.failing` below states it, with a guard at what was
  // measured. Under a seed ensemble the assertion stays where it was.
  const OLD_PINNED = !ENSEMBLE_SEED;
  const oldOver: { minutes: number; day: number; old: number; limit: number }[] = [];
  let grown = false;
  test.each(STARTS)('%s: within the day\'s allowance, overloaded days spend none on older review, tails left are counted', (name, start) => {
    const tails: string[] = [];
    for (const minutes of BUDGETS) {
      const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes, goal: name.startsWith('growing') ? 'all' : 'keep' };
      let left = 0;
      simulate({
        start: start(),
        settings,
        days: 45,
        pattern: 'mixed',
        onDay: (d) => {
          const total = d.plan.reduce((s, t) => s + (t.minutes ?? 0), 0);
          if (!d.plan.some((t) => t.longAyah)) expect(total).toBeLessThanOrEqual(minutes + dayAllowance(minutes) + 1e-6);
          const { trace } = explainPlan(d.before, d.settings, d.time, [], d.agenda);
          const old = d.plan.find((t) => t.kind === 'old');
          if (!old || !trace.old) return;
          // Older review: within its limit, plus the run's allowance only on a day read by whole surahs (never overloaded);
          // rescue and the pieces within the limit (what late pieces took of new work's time aside: by design).
          if (OLD_PINNED && name === 'growing from Juz Amma') {
            const limit = trace.old.limit + (trace.old.whole ? trace.old.runAllowance : 0);
            if (old.minutes! > limit + 1e-6) oldOver.push({ minutes, day: d.day, old: old.minutes!, limit });
          } else {
            expect(old.minutes!).toBeLessThanOrEqual(trace.old.limit + (trace.old.whole ? trace.old.runAllowance : 0) + 1e-6);
          }
          const rescue = d.plan.find((t) => t.kind === 'rescue')?.minutes ?? 0;
          expect(rescue + trace.old.pulledMinutes - trace.old.leftoverMinutes - trace.old.spareMinutes).toBeLessThanOrEqual(trace.old.limit + 1e-6);
          // Tails left (one or two memorized ayahs of a passage not read today): reported, not asserted (E11 stays open).
          const named = new Set<number>();
          for (const t of d.plan) for (const r of t.ranges) for (let id = r.start; id <= r.end; id++) named.add(id);
          for (const r of old.ranges) {
            const p = passageRange(passageOfAyah(r.end));
            if (r.end === p.end || r.end >= TOTAL_AYAHS) continue;
            const rest: number[] = [];
            for (let id = r.end + 1; id <= p.end; id++) if (d.before.state[id] === AyahState.Memorized && !named.has(id)) rest.push(id);
            if (rest.length >= 1 && rest.length <= 2 && rest[0] === r.end + 1) left++;
          }
        },
      });
      tails.push(`${minutes} min: ${left}`);
    }
    if (name === 'growing from Juz Amma') grown = true;
    console.log(`${name}, tails left in 45 days: ${tails.join(', ')}`);
  }, 600000);
  // Read the runs above (tests run in order).
  (OLD_PINNED ? test.failing : test.skip)('E8: growing from Juz Amma, older review within its limit every day', () => {
    expect(grown).toBe(true);
    expect(oldOver).toEqual([]);
  });
  (OLD_PINNED ? test : test.skip)('E8: growing from Juz Amma, older review over its limit no more than measured (the pinned residual bounded)', () => {
    expect(grown).toBe(true);
    expect(oldOver.length).toBeLessThanOrEqual(1);
    for (const o of oldOver) expect([o.minutes, o.old <= 3.08]).toEqual([5, true]);
  });
});
