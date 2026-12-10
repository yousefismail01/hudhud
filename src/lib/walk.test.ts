/**
 * Simulations of the plan engine as the store runs it, day after day: the
 * day's budget, review as a walk in mushaf order, and every memorized ayah
 * reviewed by its deadline. One short run is in the default suite; the long
 * ones (the reviewer's cases: 180 to 365 days, absences, skips, partial days)
 * run with `npm run test:long`.
 */
import { passageOfAyah, passageRange, surahOfAyah, surahRange, TOTAL_AYAHS } from '@/data/quran';
import { markHeart } from '@/lib/heart';
import {
  type Agenda,
  dayAllowance,
  DEFAULT_SETTINGS,
  deadlineDays,
  explainPlan,
  isDueOn,
  NO_AGENDA,
  type PlanSettings,
  planStatus,
  RECENT_DAYS,
  type Task,
} from '@/lib/plan';
import { emptySnapshot, type Snapshot } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween, shiftDay } from '@/lib/strength';
import { NOW, snapshotOf } from '@/lib/testing';
import { ENSEMBLE_SEED } from '@/lib/testing-ensemble';
import { asideMask, deadlineLog, describeLong, mixedStart, type Pattern, type SimDay, simulate, spread, walkMaySkip } from '@/lib/testing-sim';

const WEEKDAYS = [false, true, true, true, true, true, false];
/**
 * Days past its deadline (firm 40, settled 60, standard and repair their
 * interval plus DEADLINE_SLACK_DAYS) an ayah may still be found unreviewed in
 * normal use: a rest weekend and a day.
 */
const TOLERANCE_DAYS = 3;
/**
 * The starting states are themselves behind (reviewed up to 45 days ago), so
 * deadlines are checked from the end of a first month, by which the backlog is cleared.
 */
const WARMUP_DAYS = 30;

const minutesOf = (tasks: Task[]) => tasks.reduce((sum, t) => sum + (t.minutes ?? 0), 0);
const idsOf = (ranges: { start: number; end: number }[]) => ranges.flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, i) => start + i));

type Report = {
  days: number;
  /** Days over the allowance whose excess is one ayah too long to divide. */
  longAyahDays: number;
  problems: string[];
  /** Most days past its deadline any memorized ayah was found unreviewed. */
  maxLate: number;
  /** Weakest settled passage (mean effective strength) taken into review. */
  settledLow: number;
};

type Case = {
  name: string;
  start: () => Snapshot;
  settings: PlanSettings;
  days: number;
  pattern: Pattern;
  away?: [number, number];
  agenda?: (start: Snapshot) => Agenda;
  /** One seed-ensemble variation (lib/testing-ensemble), named explicitly: a pin for what the ensemble found. */
  seed?: number;
};

/** Runs one case and checks every day it is opened. */
function check(c: Case): Report {
  const report: Report = { days: 0, longAyahDays: 0, problems: [], maxLate: -Infinity, settledLow: 1 };
  // Deadline problems come in runs (a late passage is many ayahs, day after day): the first 8 are kept. Every other
  // problem is kept, so a check that filters the deadline ones out sees all the rest (review fix: with one cap for
  // both, 8 deadline problems on one day hid every later day from the checks that read the others).
  let deadlineKept = 0;
  const problem = (d: SimDay, text: string) => {
    if (deadlineProblem(text) && deadlineKept++ >= 8) return;
    report.problems.push(`${c.name} ${c.pattern} day ${d.day}: ${text}`);
  };
  // Each ayah's deadline on each day so far: an ayah is judged by the most generous deadline its own outlook row
  // had since the ayah was last reviewed (a passage re-rated weak becomes "repair" at once). By ayah, so a passage
  // surveyed by stretches (plan E8) holds each ayah to its own stretch's deadline (`deadlineLog`).
  const deadlines = deadlineLog();
  const settings = c.settings;
  const start = c.start();
  simulate({
    start,
    settings,
    days: c.days,
    pattern: c.pattern,
    away: c.away,
    agenda: c.agenda?.(start),
    onDay: (d) => {
      deadlines.see(d);
      if (!d.plan.length) return;
      report.days++;
      const mask = asideMask(d.agenda, d.time);
      const { trace } = explainPlan(d.before, settings, d.time, [], d.agenda);
      const lapEnd = shiftDay(d.key, trace.old?.lap ?? 0);
      // E43's step-over is judged by the run's own minutes and allowance as the engine had them (whole surahs only).
      const stepOver = trace.old?.whole ? { limit: trace.old.runLimit, over: trace.old.runAllowance } : undefined;

      // A4: the day's minutes, within the budget and its allowance, unless one long ayah is why.
      const over = minutesOf(d.plan) - settings.minutes;
      if (over > dayAllowance(settings.minutes) + 1e-9) {
        if (d.plan.some((t) => t.longAyah)) report.longAyahDays++;
        else problem(d, `${minutesOf(d.plan).toFixed(1)} minutes against ${settings.minutes}`);
      }

      // Review names memorized, not set-aside ayahs only, and nothing twice in a day.
      const seenAyah = new Set<number>();
      const seenPassage = new Map<number, string>();
      for (const t of d.plan) {
        const pieces = t.pieces?.length ? t.pieces.map((p) => ({ tag: `${t.kind}:${p.role}`, ranges: p.ranges })) : [{ tag: t.kind, ranges: t.ranges }];
        for (const piece of pieces) {
          const passages = new Set<number>();
          for (const id of idsOf(piece.ranges)) {
            if (seenAyah.has(id)) problem(d, `ayah ${id} twice`);
            seenAyah.add(id);
            if (t.kind !== 'new' && d.before.state[id] !== AyahState.Memorized) problem(d, `${t.kind} names unmemorized ayah ${id}`);
            if (t.kind !== 'new' && mask[id]) problem(d, `${t.kind} names set-aside ayah ${id}`);
            passages.add(passageOfAyah(id));
          }
          for (const p of passages) {
            const before = seenPassage.get(p);
            if (before && t.kind !== 'new' && !before.startsWith('new') && !before.startsWith('recent')) problem(d, `passage ${p} in ${before} and ${piece.tag}`);
            seenPassage.set(p, piece.tag);
          }
        }
      }

      const old = d.plan.find((t) => t.kind === 'old');
      const run = old?.pieces?.find((p) => p.role === 'run');
      if (old && run) {
        // Material pulled forward: pieces of their own, and parts that ran on from the run and were read with it (`joined`).
        const joined = new Set(idsOf((run.joined ?? []).flatMap((j) => j.ranges)));
        const pulled = new Set([...idsOf(old.pieces!.filter((p) => p.role !== 'run').flatMap((p) => p.ranges)), ...joined]);
        for (const t of d.plan) if (t.kind === 'rescue') for (const id of idsOf(t.ranges)) pulled.add(id);
        // Firm and settled passages are taken only once due, or as the walk passes them when they fall due before it is back.
        // Or read through with its surah (plan.ts walkWhole): another passage of the surah in the run is owed.
        const resting = (n: number) => {
          const o = d.outlook.get(n)!;
          return (o.tier === 'firm' || o.tier === 'settled') && !isDueOn(o.dueDay, d.time) && o.dueDay > lapEnd;
        };
        const runPassages = new Set(idsOf(run.ranges).map(passageOfAyah));
        const surahOf = (n: number) => surahOfAyah(passageRange(n).start).n;
        const withSurah = (n: number) => [...runPassages].some((q) => q !== n && surahOf(q) === surahOf(n) && !resting(q));
        for (const id of idsOf(run.ranges)) {
          const o = d.outlook.get(passageOfAyah(id))!;
          if (resting(o.passage) && !withSurah(o.passage)) problem(d, `resting passage ${o.passage} taken early`);
          if (o.tier === 'settled' && d.day >= WARMUP_DAYS) report.settledLow = Math.min(report.settledLow, o.strength);
        }
        // The run reads in mushaf order, wrapping at most once past the end of what is memorized,
        // and leaves nothing out in its middle that the walk may not step over.
        // The walk's own part of its piece, in reading order: what was joined to it was pulled forward.
        const ranges: { start: number; end: number }[] = [];
        for (const r of run.ranges) {
          for (let id = r.start; id <= r.end; id++) {
            if (joined.has(id)) continue;
            const last = ranges[ranges.length - 1];
            if (last && last.end === id - 1) last.end = id;
            else ranges.push({ start: id, end: id });
          }
        }
        let wraps = 0;
        for (let i = 1; i < ranges.length; i++) {
          if (ranges[i].start <= ranges[i - 1].end) {
            wraps++;
            if (wraps > 1 || ranges[i].start >= ranges[0].start) problem(d, 'run out of mushaf order');
            for (let id = ranges[i - 1].end + 1; id <= TOTAL_AYAHS; id++) if (!walkMaySkip(d, id, pulled, mask, lapEnd)) problem(d, `run wraps before the end, leaving ${id}`);
            for (let id = 1; id < ranges[i].start; id++) if (!walkMaySkip(d, id, pulled, mask, lapEnd)) problem(d, `run wraps past ${id}`);
            continue;
          }
          for (let id = ranges[i - 1].end + 1; id < ranges[i].start; id++) {
            if (!walkMaySkip(d, id, pulled, mask, lapEnd)) {
              problem(d, `run leaves out ayah ${id} in its middle`);
              break;
            }
          }
        }
        // It follows on from where the last recited run stopped. Or a little before it in the same passage (E43): the ayahs
        // the walk passed there begin the run when they are due by their own last review (plan.ts `behind`: never
        // reviewed, of unknown age, or reviewed at least the passage's interval ago); the run reads on in order from the
        // first of them, the checks above holding the rest of it.
        const startsBehind = !!d.agenda.walk && ranges[0].start < d.agenda.walk && passageOfAyah(ranges[0].start) === passageOfAyah(d.agenda.walk);
        if (startsBehind) {
          const id = ranges[0].start;
          const at = d.before.reviewedAt[id];
          const due = !at || !!d.before.unknownAge?.[id] || calendarDaysBetween(at, d.time) >= d.at(id)!.intervalDays; // its own row (plan E8)
          if (!due) problem(d, `run starts at ${id}, before where the last ended (${d.agenda.walk}), though ${id} is not due by its own review`);
        } else if (d.agenda.walk) {
          let id = d.agenda.walk;
          for (let n = 0; n <= TOTAL_AYAHS && id !== ranges[0].start; n++) {
            // Before the run's first passage: where E43's step-over can be (judged by the run's exact limit and allowance).
            if (!walkMaySkip(d, id, pulled, mask, lapEnd, stepOver)) {
              problem(d, `run starts at ${ranges[0].start}, not where the last ended (${d.agenda.walk}); ${id} skipped`);
              break;
            }
            id = id >= TOTAL_AYAHS ? 1 : id + 1;
          }
        }
      }

      // Material needing repair is held to its own interval plus the slack, by the deadline check below.
      // Nothing memorized waits past its deadline, unless set aside.
      for (let id = 1; id <= TOTAL_AYAHS && d.day >= WARMUP_DAYS; id++) {
        if (d.before.state[id] !== AyahState.Memorized || mask[id] || !d.before.reviewedAt[id]) continue;
        // Its own row: the stretch it is in when its passage is surveyed by stretches (plan E8).
        const o = d.at(id);
        if (!o) continue;
        // A recent passage's deadline is a day for the ayahs memorized in it lately; older ayahs in it keep theirs.
        const fresh = d.before.memorizedAt[id] > 0 && calendarDaysBetween(d.before.memorizedAt[id], d.time) < RECENT_DAYS;
        if (o.tier === 'recent' && fresh) {
          const lateRecent = calendarDaysBetween(d.before.reviewedAt[id], d.time) - deadlineDays('recent');
          if (lateRecent > TOLERANCE_DAYS) problem(d, `ayah ${id} (recent) unreviewed ${lateRecent} days past its deadline`);
          continue;
        }
        const age = calendarDaysBetween(d.before.reviewedAt[id], d.time);
        let deadline = deadlineDays(o.tier === 'recent' ? 'standard' : o.tier, o.intervalDays);
        if (age - deadline > TOLERANCE_DAYS) {
          // Only for an ayah that looks late: the most generous deadline since its last review.
          deadline = deadlines.most(id, d.day - age, deadline);
        }
        const late = age - deadline;
        report.maxLate = Math.max(report.maxLate, late);
        if (late > TOLERANCE_DAYS) problem(d, `ayah ${id} (${o.tier}) unreviewed ${late} days past its deadline`);
      }
    },
  }, c.seed);
  return report;
}

const deadlineProblem = (p: string) => /past its deadline/.test(p);

test('three juz at 30 minutes for 75 days, mixed ratings: in order, on time, within budget, only memorized ayahs', () => {
  const report = check({ name: 'three juz', start: () => mixedStart(28, 30), settings: { ...DEFAULT_SETTINGS, minutes: 30 }, days: 75, pattern: 'mixed' });
  expect(report.problems).toEqual([]);
  expect(report.days).toBe(75);
});

test('a third of three juz by heart, 180 days at 20 minutes: what is left is walked in order, on time and within budget', () => {
  // Juz 30 (a third of what is memorized) known by heart from the first day: it is masked like
  // set-aside review in these checks, so any task naming it, any late ayah outside it, and any day
  // over the ceiling is a problem. No yearly check falls inside 180 days.
  const byHeart = (start: Snapshot): Agenda => {
    let h = markHeart(undefined, { unit: 'surah', n: 78 }, start, NOW)!;
    for (let n = 79; n <= 114; n++) h = markHeart(h, { unit: 'surah', n }, start, NOW)!;
    return { ...NO_AGENDA, byHeart: h };
  };
  const report = check({ name: 'three juz, juz 30 by heart', start: () => mixedStart(28, 30), settings: { ...DEFAULT_SETTINGS, minutes: 20 }, days: 180, pattern: 'mixed', agenda: byHeart });
  expect(report.problems).toEqual([]);
  expect(report.days).toBe(180);
});

test('late material is paid first up to the whole day: a day that holds new work for it leaves no late passage out that its free minutes could read', () => {
  // Ten juz reviewed up to 45 days ago, 30 minutes. On the first days back the first late piece read
  // on through due material after it, used the minutes found for late material, and left other
  // late passages out with 9 of 30 minutes unplanned and new work held (reciters.test).
  const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30 };
  const problems: string[] = [];
  let held = 0;
  simulate({
    start: mixedStart(21, 30),
    settings,
    days: 14,
    pattern: 'mixed',
    onDay: (d) => {
      const old = d.plan.find((t) => t.kind === 'old');
      if (!old?.holdsNew) return;
      held++;
      const free = settings.minutes - minutesOf(d.plan);
      const read = new Set(d.plan.flatMap((t) => idsOf(t.ranges)));
      // Every row: each stretch of a passage surveyed by stretches (plan E8) is late or not on its own.
      for (const o of d.rows) {
        if (o.tier === 'recent') continue;
        const ids = idsOf([o.range]).filter((id) => d.before.state[id] === AyahState.Memorized && !read.has(id));
        if (!ids.length) continue;
        const oldest = Math.min(...ids.map((id) => d.before.reviewedAt[id]));
        if (calendarDaysBetween(oldest, d.time) <= deadlineDays(o.tier, o.intervalDays)) continue;
        // Its first ayah costs a few minutes at most (3 a line, the shaky pace): a day with more free could have begun it.
        if (free > 3 + 1e-9) problems.push(`day ${d.day}: passage ${o.passage} late, ${free.toFixed(1)} of ${settings.minutes} minutes free, new work held`);
      }
    },
  });
  expect(held).toBeGreaterThan(0);
  expect(problems).toEqual([]);
});

// E40 (S4), found by the seed ensemble at seed 55: on day 68 the walk stood at the end of Al-Ahzab (resting, passed
// with its surah); Saba's first passage was due repair, read in an overdue piece of its own, and the run, finding
// nothing else of Saba due, passed the rest of it (resting passages due within the lap) and began in Fatir. A
// passage owed today in a piece of its own leaves its surah owed: the run reads the rest of it beside the piece.
test('E40: a surah whose owed passage is read in a piece of its own is not passed by the walk (seed 55, ten juz at 30, weak+steady)', () => {
  const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30, direction: 'juz', motives: ['weak', 'steady'] };
  const report = check({ name: 'ten juz', start: () => mixedStart(21, 30), settings, days: 70, pattern: 'mixed', seed: 55 });
  expect(report.problems.filter((p) => !deadlineProblem(p))).toEqual([]);
});

// E41 (S2), found by the seed ensemble at seed 432: on day 175 At-Talaq's first passage (repair) was due in an overdue
// piece, which its minutes cut after ayah 2; ayah 3 was recited lately, and the run, starting in that passage, read
// ayahs 4 to 12. The two did not meet (joinSegments joined only pieces that touch), so the passage was in two pieces.
// A piece and the run going on later in the same passage are one stretch.
test('E41: a passage an overdue piece cuts short and the run goes on with is one piece (seed 432, three juz at 10, weak+steady)', () => {
  const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 10, direction: 'juz', motives: ['weak', 'steady'] };
  const report = check({ name: 'three juz', start: () => mixedStart(28, 30), settings, days: 176, pattern: 'mixed', seed: 432 });
  expect(report.problems.filter((p) => !deadlineProblem(p))).toEqual([]);
});

// E42a, found by the seed ensemble at seed 505 (validation-501): the lap was estimated from every minute of older review
// (13 days at a wrap) while overdue pieces took half of them, so a firm passage of Al-Ma'idah resting at the wrap was
// stepped over, the walk took 24 days to come back, and it was read at 46 days against its 40-day deadline.
// Pinned again 2026-12-08 (E42 review): it passed on e42 only through the unconstrained tail rule's trajectory. With no
// tail rule, or the tail rule held to the owner's constraints (no tail while another late passage waits), the second pull
// pass alone leaves the passage 4 days late on day 44: E42a is not fixed at this seed (CLOSURE E42a). A `test.failing`
// stating the behaviour after the fix, never weakened; it starts failing (passing) when E42a is fixed and becomes plain.
// Plain since E12 and the weak-stretch survey (E8), each by a change of trajectory, not a fix of E42a. E12 (2026-12-10,
// whole surahs on a late day): the plans first differ on day 4, the first late day walked by whole surahs; on day 43 the
// late pieces read Al-Ma'idah 645-703, the firm passage in them 3 days past its deadline (base 2cf06f8: day 44, 4 days).
// E8 (2026-12-09): on the base engine's own states from the passage's last read to day 44, E8 does not read it either;
// its run reaches other days. E42a's cause (the walk's overhead not budgeted) is unchanged; the bound beside it stays.
describe('E42a: a passage stepped over at a wrap is back within its deadline when pieces slow the walk (seed 505, 25 juz kept at 60)', () => {
  let report: Report | null = null;
  const run = () => (report ??= check({ name: '25 juz kept at 60', start: () => mixedStart(6, 30), settings: { ...DEFAULT_SETTINGS, minutes: 60, goal: 'keep' }, days: 60, pattern: 'mixed', seed: 505 }));
  // Plain: nothing else is wrong that day (order, nothing twice, budget, memorized only), and the residual is bounded at
  // the 4 days measured, so the pin below cannot hide a worse case. (Every problem but the deadline ones is kept, on every day.)
  test('no other problem, and at most 4 days past the deadline (the pinned residual bounded)', () => {
    expect(run().problems.filter((p) => !deadlineProblem(p))).toEqual([]);
    expect(run().maxLate).toBeLessThanOrEqual(4);
  });
  // The lateness itself (pinned until E12 and E8; see above).
  test('every passage back within its deadline', () => {
    expect(run().problems.filter((p) => deadlineProblem(p))).toEqual([]);
  });
});

describeLong('A4: a day never runs past its budget by more than max(3 minutes, 10%)', () => {
  const RECITERS: Record<string, () => Snapshot> = {
    nothing: () => emptySnapshot(),
    'three juz': () => spread(28, 30, 0.9, 10),
    'ten juz': () => spread(21, 30, 0.9, 20),
    '25 juz': () => spread(6, 30, 0.9, 29),
    'surahs 3 and 9': () => snapshotOf([{ ranges: [surahRange(9), surahRange(3)], strength: 0.9, reviewedDaysAgo: 5 }]),
    'juz 1 and 2': () => mixedStart(1, 2),
  };
  const keep = (name: string) => name === '25 juz' || name === 'surahs 3 and 9';
  const longDays: string[] = [];
  const cases: [string, number][] = [];
  for (const name of Object.keys(RECITERS)) for (const minutes of [5, 10, 15, 30, 45, 60]) cases.push([name, minutes]);

  test.each(cases)('%s at %i minutes, mixed ratings', (name, minutes) => {
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes, goal: keep(name) ? 'keep' : 'all', direction: name === 'juz 1 and 2' ? 'start' : 'end' };
    const report = check({ name, start: RECITERS[name], settings, days: 180, pattern: 'mixed' });
    expect(report.problems.filter((p) => !deadlineProblem(p))).toEqual([]);
    if (report.longAyahDays) longDays.push(`${name} at ${minutes}: ${report.longAyahDays} of ${report.days} days`);
  });

  afterAll(() => {
    // Days whose excess is one ayah too long to divide are allowed, and reported here.
    console.log(`Days over the allowance by one long ayah:\n${longDays.join('\n') || 'none'}`);
  });
});

describeLong('the reviewer’s cases over a year', () => {
  const CASES: { name: string; start: () => Snapshot; settings: PlanSettings }[] = [
    { name: 'nothing, 15 minutes on weekdays', start: () => emptySnapshot(), settings: { ...DEFAULT_SETTINGS, minutes: 15, days: WEEKDAYS } },
    { name: 'three juz at 30', start: () => mixedStart(28, 30), settings: { ...DEFAULT_SETTINGS, minutes: 30 } },
    { name: 'ten juz at 45', start: () => mixedStart(21, 30), settings: { ...DEFAULT_SETTINGS, minutes: 45 } },
    { name: '25 juz kept at 60', start: () => mixedStart(6, 30), settings: { ...DEFAULT_SETTINGS, minutes: 60, goal: 'keep' } },
    { name: 'surahs 3 and 9 kept at 10', start: () => snapshotOf([{ ranges: [surahRange(9), surahRange(3)], strength: 0.9, reviewedDaysAgo: 5 }]), settings: { ...DEFAULT_SETTINGS, minutes: 10, goal: 'keep' } },
  ];
  const results: string[] = [];
  const all: [string, Pattern][] = CASES.flatMap((c) => (['solid', 'mixed', 'skips', 'partial'] as Pattern[]).map((p): [string, Pattern] => [c.name, p]));

  test.each(all)('%s, %s: in order, nothing twice, within budget; in normal use on time', (name, pattern) => {
    const c = CASES.find((x) => x.name === name)!;
    const report = check({ ...c, days: 365, pattern });
    results.push(`${name} ${pattern}: most days late ${report.maxLate}, settled reviewed at ${report.settledLow.toFixed(2)} or more`);
    // Skipping or reciting only part of each day is the reciter's choice to let material wait.
    const normal = pattern === 'solid' || pattern === 'mixed';
    expect(report.problems.filter((p) => normal || !deadlineProblem(p))).toEqual([]);
    if (normal) expect(report.settledLow).toBeGreaterThanOrEqual(0.75);
  });

  test.each(CASES.flatMap((c) => [7, 21, 42].map((w): [string, number] => [c.name, w])))('%s, away %i days: back in order and on budget', (name, weeks) => {
    const c = CASES.find((x) => x.name === name)!;
    const report = check({ ...c, days: 365, pattern: 'mixed', away: [60, weeks] });
    results.push(`${name} away ${weeks}: most days late ${report.maxLate}`);
    expect(report.problems.filter((p) => !deadlineProblem(p))).toEqual([]);
  });

  test('the whole Quran kept at 30 minutes is overloaded, and says so every day with the minutes it needs', () => {
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30, goal: 'keep' };
    const report = { days: 0, flagged: 0, needed: 0 };
    simulate({
      start: mixedStart(1, 30),
      settings,
      days: 120,
      pattern: 'mixed',
      onDay: (d) => {
        report.days++;
        const status = planStatus(d.before, settings, d.time, d.agenda);
        if (status.overloaded && status.neededMinutes > settings.minutes) report.flagged++;
        report.needed = Math.max(report.needed, status.neededMinutes);
      },
    });
    results.push(`whole Quran kept at 30: overloaded on ${report.flagged} of ${report.days} days, needs up to ${report.needed} minutes`);
    expect(report.flagged).toBe(report.days);
  });

  afterAll(() => console.log(results.join('\n')));
});

/**
 * The motives' and the focus's long comparisons run in the default order ('juz') and again in 'end', the
 * order they were first calibrated in. (Under 'juz' the three-juz reciter at 10 minutes was once late 4 to
 * 7 days with a motive or a focus to the plain plan's 3: rescue and pieces pulled ahead took the walk's
 * minutes while it stood before material it had in reach, which no one counted as late. lib/plan keepFor.)
 */
const ORDERS: PlanSettings['direction'][] = ['juz', 'end'];

describeLong('motives (lib/motives) keep every guarantee', () => {
  const MOTIVE_SETS = [['weak'], ['steady'], ['weak', 'steady']];
  const RECITERS: Record<string, () => Snapshot> = {
    nothing: () => emptySnapshot(),
    'three juz': () => mixedStart(28, 30),
    'ten juz': () => mixedStart(21, 30),
  };
  const cases: [string, string, number, PlanSettings['direction']][] = [];
  for (const direction of ORDERS) for (const motives of MOTIVE_SETS) for (const name of Object.keys(RECITERS)) for (const minutes of [10, 30, 45]) cases.push([motives.join('+'), name, minutes, direction]);

  const plain = new Map<string, Report>();
  const results: string[] = [];
  // E42a at the single trajectory (2026-12-09, the third review's tail guard): "steady", ten juz at 30, reads Fatir's
  // first passage (settled; Saba's last ayahs with it) on day 54 at 64 days against 60, four days late against the
  // tolerance of three, in both orders. Read on day -10, it was due on day 47; the pull lookahead reckoned the walk would
  // come in time (its pace from every minute of older review while the pieces took part of them) and the walk reached it
  // on day 54: E42a's cause. The previous engine read it on day 53 (three days). Base meets this case at seed 0 and fails
  // the bound at seeds 4, 32, 34, 38 and 51 (the E42 engine at 1 and 46). Pinned at the single trajectory (E39's
  // pattern), the residual bounded beside it; under the seed ensembles the assertion is unchanged.
  // Plain since the weak-stretch survey (E8, 2026-12-09), by a shift of trajectory, not a fix of E42a: at seed 0 it is 3
  // days late at most in both orders, as without the motive; over seeds 1-60 the bound still fails at 6 and 7 seeds in
  // the two orders (e42a-advice: 6 and 6; pre-e42: 5 and 5). The bound beside it stays.
  const PINNED_STEADY = !ENSEMBLE_SEED;
  const pinnedSteady: [string, Report, Report][] = [];
  test.each(cases)('%s, %s at %i minutes for 180 days, mixed, order %s: in order, within budget, no later than without', (motives, name, minutes, direction) => {
    const key = `${name} ${minutes} ${direction}`;
    const base: PlanSettings = { ...DEFAULT_SETTINGS, direction };
    if (!plain.has(key)) plain.set(key, check({ name, start: RECITERS[name], settings: { ...base, minutes }, days: 180, pattern: 'mixed' }));
    const without = plain.get(key)!;
    const settings: PlanSettings = { ...base, minutes, motives: motives.split('+') };
    const report = check({ name, start: RECITERS[name], settings, days: 180, pattern: 'mixed' });
    results.push(`${motives}, ${key}: most days late ${report.maxLate} (without ${without.maxLate})`);
    expect(report.problems.filter((p) => !deadlineProblem(p))).toEqual([]);
    if (PINNED_STEADY && motives === 'steady' && name === 'ten juz' && minutes === 30) {
      pinnedSteady.push([direction!, report, without]);
    } else {
      expect(report.maxLate).toBeLessThanOrEqual(Math.max(TOLERANCE_DAYS, without.maxLate));
    }
  });
  // Read the cases measured above (tests run in order).
  (PINNED_STEADY ? test : test.skip)('E42a: "steady", ten juz at 30, at the single trajectory: measured in both orders, at most 4 days late (the pinned residual bounded)', () => {
    expect(pinnedSteady.map(([direction]) => direction).sort()).toEqual(['end', 'juz']);
    for (const [, report] of pinnedSteady) expect(report.maxLate).toBeLessThanOrEqual(4);
  });
  (PINNED_STEADY ? test : test.skip)('E42a: "steady", ten juz at 30, at the single trajectory: no later than without', () => {
    for (const [, report, without] of pinnedSteady) expect(report.maxLate).toBeLessThanOrEqual(Math.max(TOLERANCE_DAYS, without.maxLate));
  });
  afterAll(() => console.log(results.join('\n')));
});

describeLong('the focus dial (lib/focus) keeps every guarantee', () => {
  const RECITERS: Record<string, () => Snapshot> = {
    nothing: () => emptySnapshot(),
    'three juz': () => mixedStart(28, 30),
    'ten juz': () => mixedStart(21, 30),
  };
  const cases: [string, string, number, PlanSettings['direction']][] = [];
  for (const direction of ORDERS) for (const focus of ['new', 'keep']) for (const name of Object.keys(RECITERS)) for (const minutes of [10, 30, 45, 60]) cases.push([focus, name, minutes, direction]);

  const plain = new Map<string, Report>();
  const results: string[] = [];
  test.each(cases)('%s, %s at %i minutes for 180 days, mixed, order %s: in order, within budget, on time as the plain plan is', (focus, name, minutes, direction) => {
    const key = `${name} ${minutes} ${direction}`;
    const base: PlanSettings = { ...DEFAULT_SETTINGS, direction };
    if (!plain.has(key)) plain.set(key, check({ name, start: RECITERS[name], settings: { ...base, minutes }, days: 180, pattern: 'mixed' }));
    const without = plain.get(key)!;
    const settings: PlanSettings = { ...base, minutes, focus: focus as 'new' | 'keep' };
    const report = check({ name, start: RECITERS[name], settings, days: 180, pattern: 'mixed' });
    results.push(`${focus}, ${key}: most days late ${report.maxLate} (balanced ${without.maxLate})`);
    // Budget, order, nothing twice, only memorized ayahs: always. Deadlines (each focus's own): no later than the plain plan's.
    expect(report.problems.filter((p) => !deadlineProblem(p))).toEqual([]);
    // Where the minutes cannot keep everything even on the plain plan (ten juz at 10 minutes, overloaded and
    // said so every day), no plan meets the deadlines: there, within a week of the plain plan.
    const hopeless = without.maxLate > 2 * TOLERANCE_DAYS;
    expect(report.maxLate).toBeLessThanOrEqual(hopeless ? without.maxLate + 7 : Math.max(TOLERANCE_DAYS, without.maxLate));
  });
  afterAll(() => console.log(results.join('\n')));
});
