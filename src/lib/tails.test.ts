/**
 * The tail rule (E11; owner, 2026-12-08: kept, subject to its gates; `finishesTail` in plan.ts). A passage the walk would
 * leave with one or two ayahs is finished the same day when that fits the room the rule may use, and only then: the
 * run's own allowance (a run by whole surahs whose first passage is longer than the day), or, for a piece pulled forward,
 * a tenth of the budget taken from the run's minutes, while no other late passage waits and never on an overloaded day.
 *
 * The finished cases fail with `FINISH_TAILS` false, the deferred ones with their guard removed (the room check, the
 * late-waiting guard): the mutations recorded in CLOSURE E11. The overloaded case guards H1; removing the pieces'
 * overloaded guard changed no plan found (no overloaded day without late material produced a piece's tail).
 */
import { passageOfAyah, passageRange, surahRange, TOTAL_AYAHS } from '@/data/quran';
import { dayAllowance, DEFAULT_SETTINGS, explainPlan, type PlanSettings, planStatus, type Task } from '@/lib/plan';
import { AyahState } from '@/lib/strength';
import { juz, NOW, snapshotOf } from '@/lib/testing';
import { passagePastDeadline } from '@/lib/testing-metrics';
import { describeLong, mixedStart, simulate, spread } from '@/lib/testing-sim';

const EPS = 1e-9;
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

  // Review fix (2026-12-08): the guard read only the late passages outside the walk's reach, so a piece's tail, paid by
  // the run, could stop the run before a late passage it would have read (three juz at 5 minutes, back from three weeks
  // away, day 88: passages 553 and 554; ten juz at 15, day 83: 409; three juz at 5, partial days, day 82). On a day a
  // piece finishes a tail, no passage past its deadline is left out of the day.
  test('a tail is never finished while late material is left out of the day (the review\'s three days, their runs whole)', () => {
    const left: string[] = [];
    let tailDays = 0;
    for (const [fromJuz, minutes, pattern, away] of [
      [28, 5, 'mixed', true],
      [28, 5, 'partial', false],
      [21, 15, 'mixed', true],
    ] as const) {
      simulate({
        start: mixedStart(fromJuz, 30),
        settings: { ...DEFAULT_SETTINGS, minutes, goal: 'keep' },
        days: 90,
        pattern,
        away: away ? [30, 21] : undefined,
        onDay: (d) => {
          const { trace, tasks } = explainPlan(d.before, d.settings, d.time, [], d.agenda);
          if (!trace.old || trace.old.tailMinutes <= 0) return;
          tailDays++;
          const read = new Set<number>();
          for (const t of tasks) for (const r of t.ranges) for (let id = r.start; id <= r.end; id++) read.add(passageOfAyah(id));
          for (const [n, o] of d.outlook) if ((passagePastDeadline(o, d.before, d.time) ?? 0) > 0 && !read.has(n)) left.push(`juz ${fromJuz} at ${minutes}, day ${d.day}: passage ${n}`);
        },
      });
    }
    expect(left).toEqual([]);
    // The rule acts on these runs, so the check is not met by nothing.
    expect(tailDays).toBeGreaterThan(0);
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
          // Older review: within its limit, plus the run's allowance only on a day read by whole surahs (never overloaded).
          expect(old.minutes!).toBeLessThanOrEqual(trace.old.limit + (trace.old.whole ? trace.old.runAllowance : 0) + 1e-6);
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
