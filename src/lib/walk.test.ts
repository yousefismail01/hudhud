/**
 * Long simulations of the plan engine: the day's budget, review in mushaf order
 * (the walk), and that nothing waits past its deadline. Each case runs 180 days
 * as the store would, reciting every pending task.
 */
import { passageOfAyah, surahRange, TOTAL_AYAHS } from '@/data/quran';
import { dayAllowance, DEFAULT_SETTINGS, deadlineDays, isDueOn, type PlanSettings, RECENT_DAYS, type ReviewTier, type Task } from '@/lib/plan';
import { emptySnapshot, type Snapshot } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween } from '@/lib/strength';
import { snapshotOf } from '@/lib/testing';
import { asideMask, type Pattern, type SimDay, simulate, spread, walkMaySkip } from '@/lib/testing-sim';

const DAYS = 180;
const WEEKDAYS = [false, true, true, true, true, true, false];
/**
 * How far past its deadline (40 days firm, 60 otherwise) an ayah may go
 * unreviewed: a week, for rest days and for days whose pulled-forward share
 * is already full.
 */
const SLACK_DAYS = 7;

const minutesOf = (tasks: Task[]) => tasks.reduce((sum, t) => sum + (t.minutes ?? 0), 0);
const idsOf = (ranges: { start: number; end: number }[]) => ranges.flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, i) => start + i));

const RECITERS: Record<string, () => Snapshot> = {
  nothing: () => emptySnapshot(),
  'three juz': () => spread(28, 30, 0.9, 10),
  'ten juz': () => spread(21, 30, 0.9, 20),
  '25 juz': () => spread(6, 30, 0.9, 29),
  'surahs 3 and 9': () => snapshotOf([{ ranges: [surahRange(9), surahRange(3)], strength: 0.9, reviewedDaysAgo: 5 }]),
};
const goalOf = (name: string): PlanSettings['goal'] => (name === '25 juz' || name === 'surahs 3 and 9' ? 'keep' : 'all');

type Report = {
  days: number;
  overBudget: number;
  /** Days over the allowance whose excess is one ayah too long to divide. */
  longAyahDays: number;
  problems: string[];
  maxLate: number;
};

/** Runs one case and checks every day. */
function check(name: string, settings: PlanSettings, pattern: Pattern): Report {
  let tiers = new Map<number, ReviewTier>();
  const report: Report = { days: 0, overBudget: 0, longAyahDays: 0, problems: [], maxLate: -Infinity };
  const problem = (d: SimDay, text: string) => {
    if (report.problems.length < 8) report.problems.push(`${name} ${pattern} day ${d.day}: ${text}`);
  };
  simulate({
    start: RECITERS[name](),
    settings,
    days: DAYS,
    pattern,
    onDay: (d) => {
      if (!d.plan.length) return;
      report.days++;
      const mask = asideMask(d.agenda, d.time);

      // A4: the day's minutes, within the budget and its allowance, unless one long ayah is why.
      const over = minutesOf(d.plan) - settings.minutes;
      if (over > 0.01) report.overBudget++;
      if (over > dayAllowance(settings.minutes) + 1e-9) {
        if (d.plan.some((t) => t.longAyah)) report.longAyahDays++;
        else problem(d, `${minutesOf(d.plan).toFixed(1)} minutes against ${settings.minutes}`);
      }

      for (const t of d.plan) {
        if (t.kind === 'new') continue;
        // No review range contains an ayah that is not memorized (or is set aside).
        for (const id of idsOf(t.ranges)) {
          if (d.before.state[id] !== AyahState.Memorized) problem(d, `${t.kind} names unmemorized ayah ${id}`);
          if (mask[id]) problem(d, `${t.kind} names set-aside ayah ${id}`);
        }
      }

      const old = d.plan.find((t) => t.kind === 'old');
      const run = old?.pieces?.find((p) => p.role === 'run');
      if (old && run) {
        const pulled = new Set(idsOf(old.pieces!.filter((p) => p.role !== 'run').flatMap((p) => p.ranges)));
        // Firm and settled passages are never taken before they are due.
        for (const id of idsOf(run.ranges)) {
          const o = d.outlook.get(passageOfAyah(id))!;
          if ((o.tier === 'firm' || o.tier === 'settled') && !isDueOn(o.dueDay, d.time)) problem(d, `resting passage ${o.passage} taken early`);
        }
        // The run is contiguous in mushaf order, apart from what the walk steps over.
        const ranges = run.ranges;
        for (let i = 1; i < ranges.length; i++) {
          if (ranges[i].start <= ranges[i - 1].end) problem(d, 'run out of mushaf order');
          for (let id = ranges[i - 1].end + 1; id < ranges[i].start; id++) {
            if (!walkMaySkip(d, id, pulled, mask)) {
              problem(d, `run leaves out ayah ${id} in its middle`);
              break;
            }
          }
        }
        // It follows on from where the last recited run stopped (wrapping after the last memorized passage).
        if (d.agenda.walk) {
          let id = d.agenda.walk;
          for (let n = 0; n <= TOTAL_AYAHS && id !== ranges[0].start; n++) {
            if (!walkMaySkip(d, id, pulled, mask)) {
              problem(d, `run starts at ${ranges[0].start}, not where yesterday's ended (${d.agenda.walk}); ${id} skipped`);
              break;
            }
            id = id >= TOTAL_AYAHS ? 1 : id + 1;
          }
        }
      }

      // Nothing memorized waits past its deadline plus the slack, unless set aside.
      const yesterday = tiers;
      tiers = new Map([...d.outlook.values()].map((o) => [o.passage, o.tier]));
      for (let id = 1; id <= TOTAL_AYAHS; id++) {
        if (d.before.state[id] !== AyahState.Memorized || mask[id] || !d.before.reviewedAt[id]) continue;
        const o = d.outlook.get(passageOfAyah(id));
        if (!o) continue;
        // A recent passage's deadline is a day for the ayahs memorized in it lately; older ayahs in it keep theirs.
        const fresh = d.before.memorizedAt[id] > 0 && calendarDaysBetween(d.before.memorizedAt[id], d.time) < RECENT_DAYS;
        // A passage can change tier on the day it is reached (part of it re-rated); the deadline it was
        // waiting under is yesterday's, so the more generous of the two applies.
        const tierDeadline = (tier: ReviewTier) => (tier === 'recent' && !fresh ? deadlineDays('standard') : deadlineDays(tier));
        const was = yesterday.get(o.passage);
        const deadline = Math.max(tierDeadline(o.tier), was ? tierDeadline(was) : 0);
        const late = calendarDaysBetween(d.before.reviewedAt[id], d.time) - deadline;
        report.maxLate = Math.max(report.maxLate, late);
        if (late > SLACK_DAYS) problem(d, `ayah ${id} (${o.tier}) unreviewed ${late} days past its deadline`);
      }
    },
  });
  return report;
}

describe('A4: a day never runs past its budget by more than max(3 minutes, 10%)', () => {
  const longDays: string[] = [];
  const cases: [string, number][] = [];
  for (const name of Object.keys(RECITERS)) for (const minutes of [5, 10, 15, 30, 45, 60]) cases.push([name, minutes]);

  test.each(cases)('%s at %i minutes, mixed ratings', (name, minutes) => {
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes, goal: goalOf(name) };
    const report = check(name, settings, 'mixed');
    expect(report.problems.filter((p) => /minutes against/.test(p))).toEqual([]);
    if (report.longAyahDays) longDays.push(`${name} at ${minutes}: ${report.longAyahDays} of ${report.days} days`);
  });

  afterAll(() => {
    // Days whose excess is one ayah too long to divide are allowed, and reported here.
    console.log(`Days over the allowance by one long ayah:\n${longDays.join('\n') || 'none'}`);
  });
});

describe('the walk over 180 days', () => {
  const cases: [string, string, PlanSettings][] = [
    ['nothing memorized, 15 minutes on weekdays', 'nothing', { ...DEFAULT_SETTINGS, minutes: 15, days: WEEKDAYS }],
    ['three juz at 30 minutes', 'three juz', { ...DEFAULT_SETTINGS, minutes: 30 }],
    ['ten juz at 45 minutes', 'ten juz', { ...DEFAULT_SETTINGS, minutes: 45 }],
    ['25 juz kept at 60 minutes', '25 juz', { ...DEFAULT_SETTINGS, minutes: 60, goal: 'keep' }],
    ['surahs 3 and 9 at 5 minutes', 'surahs 3 and 9', { ...DEFAULT_SETTINGS, minutes: 5, goal: 'keep' }],
    ['surahs 3 and 9 at 10 minutes', 'surahs 3 and 9', { ...DEFAULT_SETTINGS, minutes: 10, goal: 'keep' }],
  ];
  const all: [string, string, PlanSettings, Pattern][] = cases.flatMap(([label, name, s]) =>
    (['solid', 'mixed', 'skips'] as Pattern[]).map((p): [string, string, PlanSettings, Pattern] => [label, name, s, p]),
  );

  test.each(all)('%s (%s), %s ratings: in order, on time, within budget, only memorized ayahs', (_label, name, settings, pattern) => {
    const report = check(name, settings, pattern);
    // A reciter who skips a quarter of their tasks chooses to let material wait: the deadline is theirs to keep.
    const problems = pattern === 'skips' ? report.problems.filter((p) => !/past its deadline/.test(p)) : report.problems;
    expect(problems).toEqual([]);
  });
});
