/**
 * The tail rule (E11; owner, 2026-12-08: kept, subject to its gates; `finishesTail` in plan.ts). A passage the walk would
 * leave with one or two ayahs is finished the same day when that fits the room the rule may use, and only then: the
 * run's own allowance (a run by whole surahs whose first passage is longer than the day), or, for a piece pulled forward,
 * what the run can give up (a tenth of the budget at most, the pieces' room counted once), while nothing owed first
 * waits anywhere in older review (past or at its deadline, repair due) and never on an overloaded day.
 *
 * Each guard has a case that fails without it (CLOSURE E11 records the mutations): `FINISH_TAILS` false fails the
 * finished cases; the room check, the deferred ones; the owed-first guard (or the earlier late-only one), the An-Naba,
 * Juz 'Amma and generated cases; the over-room cap, the Al-Baqarah 289 case; counting a tail piece's room twice, the two
 * Juz 'Amma days with a second piece read in it; the overloaded guard, ten juz at 10 minutes.
 */
import { passageOfAyah, passageRange, surahRange, TOTAL_AYAHS } from '@/data/quran';
import { type Agenda, dayAllowance, DEFAULT_SETTINGS, explainPlan, isDueOn, NO_AGENDA, OVERLOADED_PULL_SHARE, type PlanSettings, planStatus, type Task } from '@/lib/plan';
import { emptySnapshot, type Snapshot } from '@/lib/snapshot';
import { AyahState } from '@/lib/strength';
import { juz, NOW, snapshotOf } from '@/lib/testing';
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
    const left: number[] = [];
    for (const [n, o] of d.outlook) {
      if (o.tier === 'recent' || o.young || read.has(n)) continue;
      const past = passagePastDeadline(o, d.before, d.time);
      if ((past !== null && past >= 0) || (o.tier === 'repair' && isDueOn(o.dueDay, d.time))) left.push(n);
    }
    return left;
  };
  const dayOf = (start: () => Snapshot, settings: PlanSettings, pattern: Pattern, seed: number, day: number): SimDay => {
    let found: SimDay | null = null;
    simulate({ start: start(), settings, days: day + 1, pattern, onDay: (d) => { if (d.day === day) found = d; } }, seed);
    return found!;
  };

  test('a tail never delays what is owed first: due repair in the run\'s reach, a later piece owed first', () => {
    // Each passage is repair due today and read today; under the late-only guard a tail is finished instead and it is not
    // (in the run's reach: ten juz at 15, day 140, Al-Ma'idah's passage 387; two juz at 12 with skips, day 88, passage 549.
    // A later piece: Juz 'Amma at 5, day 146, Al-Kafirun's passage 552; ten juz at 15, day 39, passage 389).
    for (const [start, minutes, pattern, seed, day, ayah] of [
      [() => mixedStart(21, 30), 15, 'mixed', 0, 140, 3810],
      [() => mixedStart(29, 30), 12, 'skips', 1, 88, 6198],
      [() => mixedStart(30, 30), 5, 'mixed', 0, 146, 6214],
      [() => mixedStart(21, 30), 15, 'mixed', 0, 39, 3902],
    ] as const) {
      const d = dayOf(start, { ...DEFAULT_SETTINGS, minutes, goal: 'all' }, pattern, seed, day);
      const o = d.outlook.get(passageOfAyah(ayah))!;
      expect([day, o.tier, isDueOn(o.dueDay, d.time)]).toEqual([day, 'repair', true]);
      const { tasks } = explainPlan(d.before, d.settings, d.time, [], d.agenda);
      expect([day, tasks.some((t) => t.ranges.some((r) => r.start <= ayah && r.end >= ayah))]).toEqual([day, true]);
    }
    // A generated reciter at 20 minutes: Al-Baqarah 79 (its passage owed first) keeps its piece.
    const g = genCase(1181);
    const gTasks = explainPlan(g.snapshot, { ...g.settings, minutes: 20 }, NOW, [], g.agenda).tasks;
    expect(gTasks.some((t) => t.kind === 'old' && t.ranges.some((r) => r.start <= 79 && r.end >= 79))).toBe(true);
  });

  test('on a day a piece finishes a tail, nothing owed first is left out of the day (three runs the rule acts on)', () => {
    const left: string[] = [];
    let tailDays = 0;
    for (const [name, start, minutes, pattern, seed, days] of [
      ['Juz Amma at 8, skips', () => mixedStart(30, 30), 8, 'skips', 0, 60],
      ['Juz Amma at 10', () => mixedStart(30, 30), 10, 'mixed', 0, 80],
      ['ten juz at 15', () => mixedStart(21, 30), 15, 'mixed', 1, 40],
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
    // Counted twice, the room went on to a second piece reading the first ayahs of another passage.
    for (const [minutes, pattern, day, pieces] of [
      [10, 'mixed', 69, ['6222-6225']],
      [8, 'skips', 41, ['6177-6179', '6205-6207']],
    ] as const) {
      const d = dayOf(() => mixedStart(30, 30), { ...DEFAULT_SETTINGS, minutes, goal: 'all' }, pattern, 0, day);
      const { tasks, trace } = explainPlan(d.before, d.settings, d.time, [], d.agenda);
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
          expect(old.minutes!).toBeLessThanOrEqual(trace.old.limit + (trace.old.whole ? trace.old.runAllowance : 0) + 1e-6);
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
    console.log(`${name}, tails left in 45 days: ${tails.join(', ')}`);
  }, 600000);
});
