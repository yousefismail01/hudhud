/**
 * The scheduling audit's shape and load simulations, run as a suite (LONG=1 only: `npm run test:shape`).
 *
 * Same fixtures and seeds as the audit's baselines (docs/quality/engine-audit/baseline-shape.md:
 * 8 profiles x budgets x patterns; baseline-load.md: 25 journeys of 365 days). It writes the
 * results as markdown to SHAPE_LOAD_OUT (default: the OS temp dir, never the repo) for comparison
 * with the baselines (results-current.md), and asserts only the guarantees load.md §6 established
 * (G1-G10, G14, G15) in the scopes it gives them. G11-G13 (whole short surahs, fragment growth,
 * titles) are measured and reported, not asserted.
 */
import { juzRange, passageRange, surahRange, TOTAL_PASSAGES } from '@/data/quran';
import type { DatedGoal } from '@/lib/goals';
import { DEFAULT_SETTINGS, keepingShort, NO_AGENDA, planStatus, type PlanSettings, type Task } from '@/lib/plan';
import { emptySnapshot, type Snapshot } from '@/lib/snapshot';
import { type Confidence, dayKey, shiftDay } from '@/lib/strength';
import { NOW, snapshotOf } from '@/lib/testing';
import { describeLong, hash, mixedStart } from '@/lib/testing-sim';
import { deadlineDays } from '@/lib/plan';
import { AyahState, calendarDaysBetween } from '@/lib/strength';
import { ENSEMBLE_SEED, recordFigure } from '@/lib/testing-ensemble';
import { diagnosticFigures, type Journey, measure, measureShape, type Metrics, SHAPE_PROFILES, type ShapeMetrics } from '@/lib/testing-metrics';
import { simulate, type SimDay } from '@/lib/testing-sim';


const rateWith = (solid: number, shaky: number, newWeak: number, salt = 0) => (task: Task, _s: Snapshot, _t: number, day: number, k: number): Confidence => {
  const h = hash(day * 7 + k + salt);
  if (task.kind === 'new' && !task.relearn) return h < newWeak ? 'weak' : 'solid';
  return h < solid ? 'solid' : h < shaky ? 'shaky' : 'weak';
};
const MIXED = rateWith(0.7, 0.9, 0.05);
const FORGETS = rateWith(0.5, 0.75, 0.15);
const S = (minutes: number, extra: Partial<PlanSettings> = {}): PlanSettings => ({ ...DEFAULT_SETTINGS, minutes, ...extra });
const WEEKDAYS = [false, true, true, true, true, true, false];
const D = dayKey(NOW);

function weak10(): Snapshot {
  const parts = [];
  for (let j = 21; j <= 30; j++) parts.push({ ranges: [juzRange(j)], strength: 0.55, reviewedDaysAgo: Math.round(hash(j) * 30) });
  return snapshotOf(parts);
}
function strong10(): Snapshot {
  const parts = [];
  for (let j = 21; j <= 30; j++) parts.push({ ranges: [juzRange(j)], strength: 1, reviewedDaysAgo: Math.round(hash(j * 3) * 50) });
  return snapshotOf(parts);
}
/** Every other passage of juz 21-30, and single ayahs from 30 further passages in juz 11-20. */
function scattered(): Snapshot {
  const a = juzRange(21).start;
  const b = juzRange(30).end;
  const ranges = [];
  for (let p = 1; p <= TOTAL_PASSAGES; p++) {
    const r = passageRange(p);
    if (r.start >= a && r.end <= b && p % 2 === 0) ranges.push(r);
  }
  const lo = juzRange(11).start;
  const hi = juzRange(20).end;
  let n = 0;
  for (let p = 1; p <= TOTAL_PASSAGES && n < 30; p++) {
    const r = passageRange(p);
    if (r.start >= lo && r.end <= hi && p % 3 === 0) {
      const mid = r.start + Math.floor((r.end - r.start) / 2);
      ranges.push({ start: mid, end: mid });
      n++;
    }
  }
  return snapshotOf([{ ranges, strength: 0.9, reviewedDaysAgo: 10 }]);
}
const tiny = () => snapshotOf([{ ranges: [{ start: surahRange(112).start, end: surahRange(112).start }, { start: surahRange(108).start, end: surahRange(108).start }, { start: surahRange(103).start, end: surahRange(103).start + 1 }], strength: 0.9, reviewedDaysAgo: 3 }]);
const tinyInLarge = () => snapshotOf([
  ...Array.from({ length: 9 }, (_, i) => ({ ranges: [juzRange(21 + i)], strength: [1, 0.95, 0.9, 0.7][i % 4], reviewedDaysAgo: Math.round(hash(i * 5) * 40) })),
  { ranges: [{ start: surahRange(108).start, end: surahRange(108).start }, { start: 262, end: 262 }], strength: 0.9, reviewedDaysAgo: 5 },
]);
const longSurahs = () => snapshotOf([{ ranges: [surahRange(2), surahRange(3), surahRange(4)], strength: 0.9, reviewedDaysAgo: 5 }]);

const goals: DatedGoal[] = [
  { id: 'g1', target: { unit: 'juz', n: 27 }, by: shiftDay(D, 30), from: D },
  { id: 'g2', target: { unit: 'juz', n: 26 }, by: shiftDay(D, 60), from: D },
];

const JOURNEYS: Journey[] = [
  { name: 'J1 beginner, nothing, 10 min', start: () => emptySnapshot(), settings: S(10), days: 365, rate: MIXED },
  { name: 'J1b beginner, nothing, 20 min weekdays', start: () => emptySnapshot(), settings: S(20, { days: WEEKDAYS }), days: 365, rate: MIXED },
  { name: 'J2 steady, 5 juz, 30 min', start: () => mixedStart(26, 30), settings: S(30), days: 365, rate: MIXED },
  { name: 'J3 irregular (35% missed), 5 juz, 30', start: () => mixedStart(26, 30), settings: S(30), days: 365, rate: MIXED, attend: (d) => hash(d * 13 + 5) >= 0.35 },
  { name: 'J4 several ajza, 10 juz, 45', start: () => mixedStart(21, 30), settings: S(45), days: 365, rate: MIXED },
  { name: 'J5 whole Quran keep, 60', start: () => mixedStart(1, 30), settings: S(60, { goal: 'keep' }), days: 365, rate: MIXED },
  { name: 'J6 strengthening only, 3 juz keep, 20', start: () => mixedStart(28, 30), settings: S(20, { goal: 'keep' }), days: 365, rate: MIXED },
  { name: 'J7 extensive weak, 10 juz @0.55, 30, forgets', start: weak10, settings: S(30), days: 365, rate: FORGETS },
  { name: 'J8 strong, 10 juz settled, 20 keep, solid', start: strong10, settings: S(20, { goal: 'keep' }), days: 365, pattern: 'solid' },
  { name: 'J9a away 30 (d60), 10 juz, 30', start: () => mixedStart(21, 30), settings: S(30), days: 365, rate: MIXED, away: [60, 30] },
  { name: 'J9b away 90 (d60), 10 juz, 30', start: () => mixedStart(21, 30), settings: S(30), days: 365, rate: MIXED, away: [60, 90] },
  { name: 'J10 10 juz at 10 min', start: () => mixedStart(21, 30), settings: S(10), days: 365, rate: MIXED },
  {
    name: 'J11 changes every 10d (15/45/20/60, days)', start: () => mixedStart(26, 30), settings: S(30), days: 365, rate: MIXED,
    settingsOn: (d) => S([15, 45, 20, 60][Math.floor(d / 10) % 4], Math.floor(d / 21) % 2 ? { days: WEEKDAYS } : {}),
  },
  { name: 'J12 partial (first task only), 5 juz, 30', start: () => mixedStart(26, 30), settings: S(30), days: 365, pattern: 'partial' },
  { name: 'J12b skips (25%), 5 juz, 30', start: () => mixedStart(26, 30), settings: S(30), days: 365, pattern: 'skips' },
  { name: 'J14 ambitious goals, 3 juz, 15', start: () => mixedStart(28, 30), settings: S(15), days: 365, rate: MIXED, agenda: () => ({ ...NO_AGENDA, goals }) },
  { name: 'J15 backlog (15 min to d120) then 60', start: () => mixedStart(21, 30), settings: S(15), settingsOn: (d) => S(d < 120 ? 15 : 60), days: 365, rate: MIXED },
  { name: 'J16 scattered passages + single ayahs, keep 20', start: scattered, settings: S(20, { goal: 'keep' }), days: 365, rate: MIXED },
  { name: 'J17 tiny pieces only, keep 5', start: tiny, settings: S(5, { goal: 'keep' }), days: 365, pattern: 'solid' },
  { name: 'J18 long surahs 2-4, keep 20', start: longSurahs, settings: S(20, { goal: 'keep' }), days: 365, rate: MIXED },
  { name: 'J19 tiny piece in a large inventory (9 juz + 108:1, 2:255)', start: tinyInLarge, settings: S(25, { goal: 'keep' }), days: 365, rate: MIXED, watch: [surahRange(108).start, 262] },
  { name: 'J20 whole Quran keep, 20', start: () => mixedStart(1, 30), settings: S(20, { goal: 'keep' }), days: 365, rate: MIXED, steadyFrom: 120 },
  { name: 'J21 whole Quran keep, 10 (min)', start: () => mixedStart(1, 30), settings: S(10, { goal: 'keep' }), days: 365, rate: MIXED, steadyFrom: 120 },
  { name: 'J22 beginner, nothing, 90 min', start: () => emptySnapshot(), settings: S(90), days: 365, rate: MIXED },
  { name: 'J23 15 juz at 20, goal all (keep short)', start: () => mixedStart(16, 30), settings: S(20), days: 365, rate: MIXED, steadyFrom: 120 },
];

/** G5 (load.md probe3): days with a non-relearn new task while a past-deadline ayah is left out of the plan. */
function catchUpViolations(start: () => Snapshot, settings: PlanSettings, days: number, attend?: (d: number) => boolean) {
  const ids = (rs: readonly { start: number; end: number }[]) => rs.flatMap((r) => Array.from({ length: r.end - r.start + 1 }, (_, i) => r.start + i));
  let newDays = 0;
  let violations = 0;
  simulate({
    start: start(),
    settings,
    days,
    pattern: 'mixed',
    rate: MIXED,
    attend,
    onDay: (d: SimDay) => {
      if (!d.plan.length) return;
      const inPlan = new Set(d.plan.flatMap((t) => ids(t.ranges)));
      let lateOut = 0;
      for (const o of d.rows) {
        if (o.tier === 'recent' || o.byHeart || !o.dueDay) continue;
        const age = calendarDaysBetween(o.dueAt, d.time) + o.intervalDays;
        const deadline = deadlineDays(o.tier, o.intervalDays);
        if (age <= deadline) continue;
        const memo = ids([o.range]).filter((id) => d.before.state[id] === AyahState.Memorized);
        if (memo.some((id) => !inPlan.has(id) && calendarDaysBetween(d.before.reviewedAt[id], d.time) > deadline)) lateOut++;
      }
      const hasNew = d.plan.some((t) => t.kind === 'new' && !t.relearn);
      if (hasNew) newDays++;
      if (hasNew && lateOut) violations++;
    },
  });
  return { newDays, violations };
}

const fs = jest.requireActual<{ writeFileSync: (p: string, t: string) => void; mkdirSync: (p: string, o: { recursive: boolean }) => void }>('fs');
const os = jest.requireActual<{ tmpdir: () => string }>('os');
const OUT = process.env.SHAPE_LOAD_OUT ?? `${os.tmpdir()}/hudhud-shape-load`;
const SHAPE_COLS: [string, string][] = [
  ['oldD', 'oldDays'], ['oMin', 'meanOldMin'], ['old<1m', 'tinyOld'], ['pcs', 'meanPieces'], ['pcsMax', 'maxPieces'], ['rngs', 'meanRanges'],
  ['allWhole%', 'wholeSurahDaysPct'], ['walkMode%', 'passageModePct'], ['splitFits', 'surahPartialFits'], ['shortCut', 'shortSplit'],
  ['surah2pcs', 'sameSurahMultiPiece'], ['reversed', 'reversedPieces'], ['1ayahPc', 'oneAyahPieces'], ['tails', 'tails'], ['rescCut', 'rescuePrefix'],
  ['lateAyahDays45+', 'lateAD45'], ['maxLate45+', 'lateX45'], ['maxAge', 'maxAge'], ['rep<3d', 'repOldOld'], ['early%', 'earlyPct'],
  ['shortJust', 'shortJustified'], ['shortUnnec', 'shortUnnecessary'],
  ['uDaysR', 'unitDaysResting'], ['uSplitR', 'unitSplitResting'], ['uEpR', 'unitEpisodesResting'], ['uDaysA', 'unitDaysAll'], ['uSplitA', 'unitSplitAll'],
  ['oldReps', 'oldReps'], ['gapRatio', 'meanGapRatio'],
];
const month = (m: Metrics, i: number) => (m.rangesByMonth[i] === undefined || Number.isNaN(m.rangesByMonth[i]) ? '–' : +m.rangesByMonth[i].toFixed(2));
const loadRow = (m: Metrics) =>
  [
    m.name, m.minutes, `${m.memorizedStartLines}→${m.memorizedEndLines}`, m.avgUse.toFixed(2), m.overAllowanceDays, m.cov30.toFixed(2), m.cov90.toFixed(2),
    m.starved90, m.maxGapSteady, m.maxLateSteady, m.lateAyahDaysSteady, `${m.latePassagesPeak}@${m.latePassagesPeakDay} / ${m.latePassagesEnd}`, Math.round(m.newLines),
    `${m.newWhileKeepShort}/${m.keepShortSamples}, ${m.newWhileBehind}/${m.behindSamples}`, `${m.recentReviewsMin}/${m.recentReviewsMedian}`,
    `${m.youngReviewsMedian} (${m.youngUnder3}/${m.learnedAyahs})`, Number.isFinite(m.graduationLateMax) ? m.graduationLateMax : '–', `${m.rescueDays}/${m.rescuedPassages}/${m.rescueMaxRepeat}`,
    `${month(m, 0)}→${month(m, 11)} (m2 ${month(m, 1)})`, `${m.tinyRanges} in ${m.tinyRangeTasks}`, `${m.shortCutDays}/${m.shortCutSurahs}`, m.dribblePassages,
    `${m.overloadedSamples}/${m.statusSamples}`,
  ].join('|');
const LOAD_HEADER = 'journey|min|lines start→end|use|over-allow days|cov30|cov90|starved90|maxGap|maxLate|late-ayah-days >3|late passages peak@day / end|new lines|new on keep-short/behind samples|recent rev min/med|young rev med (<3)|grad. late max|rescue days/passages/max|ranges per old task m1→m12 (m2)|tiny ranges|short-surah cuts days/surahs|dribble|overloaded samples';

// Scopes from load.md §6. Feasible: budget at or above the needed minutes at the start, daily or near-daily, solid, mixed
// or skips (J15 starts at 15 min under a 10-juz backlog, so it is not).
const FEASIBLE = ['J1 ', 'J1b ', 'J2 ', 'J4 ', 'J6 ', 'J8 ', 'J14 ', 'J16 ', 'J17 ', 'J18 ', 'J19 ', 'J22 '];
const DAILY_LEARNING = ['J1 ', 'J2 ', 'J4 ', 'J7 ', 'J14 ', 'J15 ', 'J22 '];
const CAPACITY_SHORT = ['J20 ', 'J21 '];
const OVERLOADED = ['J10 ', 'J20 ', 'J21 '];
const is = (m: Metrics, set: string[]) => set.some((p) => m.name.startsWith(p));
/**
 * E8 (the weak-stretch survey; the lead's approval of 2026-12-10 under the owner's E8 rule, where the engine before it
 * fails across seeds and E8 fails at fewer): J19's watched ayahs read 1 day late at most on E8's single trajectory
 * against G10's 0 (seeds 1-60: E8 late at 1, e42a-advice at 4, pre-e42 at 3). Pinned at the bound, never raised: a
 * `test.failing` below, with a guard at what was measured. Under a seed ensemble G10 is asserted as before (the gate
 * reads it).
 */
const G10_PINNED: number | null = ENSEMBLE_SEED ? null : 1;

/** Figures reported beside the asserted ones over seed ensembles (`recordFigure`), never asserted. */
const LOAD_FIGURES: (keyof Metrics)[] = [
  'maxLateSteady', 'lateAyahDaysSteady', 'maxGapSteady', 'avgUse', 'cov90', 'graduationLateMax', 'oldRangesAvg', 'oldPiecesAvg', 'tinyRanges', 'shortCutDays',
  'holeAyahs', 'dribblePassages', 'rescueDays', 'newLines', 'latePassagesPeak',
];
function reportLoad(m: Metrics) {
  for (const k of LOAD_FIGURES) if (typeof m[k] === 'number' && Number.isFinite(m[k])) recordFigure(k, m[k] as number);
  if (m.review) for (const [name, value] of diagnosticFigures(m.review)) recordFigure(`review.${name}`, value);
}
function reportShape(s: ShapeMetrics) {
  for (const [k, v] of Object.entries(s)) if (typeof v === 'number' && Number.isFinite(v)) recordFigure(k, v);
}

describeLong('shape and load against the audit baselines', () => {
  const shape: ShapeMetrics[] = [];
  const load: Metrics[] = [];
  const g5: string[] = [];
  const g10Pinned: Metrics[] = [];
  const started = Date.now();
  afterAll(() => {
    fs.mkdirSync(OUT, { recursive: true });
    const lines = [
      `# Shape and load results (${new Date().toISOString().slice(0, 10)}, ${((Date.now() - started) / 1000).toFixed(0)} s)`,
      '',
      '## Shape (baseline-shape.md columns, plus shortJust / shortUnnec: the PLAN §7.4 reference)',
      '',
      `|profile|min|pat|${SHAPE_COLS.map(([h]) => h).join('|')}|`,
      `|${['-', '-', '-', ...SHAPE_COLS.map(() => '-')].join('|')}|`,
      ...shape.map((s) => `|${s.profile}|${s.minutes}|${s.pattern}|${SHAPE_COLS.map(([, k]) => s[k]).join('|')}|`),
      '',
      '## Load (baseline-load.md columns)',
      '',
      `|${LOAD_HEADER}|`,
      `|${LOAD_HEADER.split('|').map(() => '-').join('|')}|`,
      ...load.map((m) => `|${loadRow(m)}|`),
      '',
      '## G5 (catch-up rule)',
      '',
      ...g5,
      '',
    ];
    fs.writeFileSync(`${OUT}/shape-load.md`, lines.join('\n'));
    fs.writeFileSync(`${OUT}/shape-load.json`, JSON.stringify({ shape, load }, null, 1));
  });

  for (const p of SHAPE_PROFILES)
    for (const minutes of p.minutes)
      for (const pattern of p.patterns)
        test(`shape: ${p.name} ${minutes} ${pattern}`, () => {
          const metrics = measureShape(p, minutes, pattern).metrics;
          shape.push(metrics);
          reportShape(metrics);
        }, 600000);

  // E46 at the single trajectory (2026-12-10, the sixth review's finding 4: new work is held only for late ayahs left
  // unread): J12b reads young material (Al-Jathiyah 27–37) on day 153 one day past its deadline, against the bound of 0
  // (b26dc5e: 0, at the bound). A change of trajectory: the plans first differ on day 83, where the run reads Ash-Shuraa
  // 10–19's three late ayahs and new work is no longer held; recent review is skipped on days 145–148 and 152. Over seeds
  // 1-60 the row keeps b26dc5e's median -1, p90 1 and max 2 and fails at the same 8 seeds (472dc69: median 0, p90 1,
  // max 4, 14 seeds); G9 and G3 are no worse (6 and 2 failing seeds against 7 and 3). The owner's rule for a pin at the
  // single trajectory: the median and p90 over the seeds meet the bound and are no worse than the head's, or, where the
  // head already fails the bound over the seeds (here its p90, 1), are no worse than the head's. Pinned (E39's pattern),
  // the residual bounded beside it; under the seed ensembles the assertion is unchanged.
  const PINNED_J12B_G8 = !ENSEMBLE_SEED;
  let pinnedJ12bG8: number | null = null;
  // E8 on the integration at the single trajectory (2026-12-10, the lead's approval under the owner's rule): J7 reads
  // Al-Ahzab 41–52, a repair stretch, in overdue pieces on days 240–244, the last 5 days past its deadline against the
  // bound of 4 (4 with E12's whole surahs on a late day switched off). Over seeds 1-60 the head (3b101c5) fails the bound
  // too (median 3, p90 5, 7 failing seeds; here 4, 5 and 11), and the statistical gate, the policy where the base fails a
  // bound, finds the row no worse. Pinned (E39's pattern), the residual bounded beside it; under the seed ensembles the
  // assertion is unchanged.
  const PINNED_J7 = !ENSEMBLE_SEED;
  let pinnedJ7: number | null = null;
  for (const j of JOURNEYS)
    test(`load: ${j.name}`, () => {
      const m = measure(j);
      load.push(m);
      reportLoad(m);
      expect(m.overAllowanceDays).toBe(0); // G1
      if (!is(m, CAPACITY_SHORT)) {
        expect(m.cov90).toBe(1); // G2
        expect(m.starved90).toBe(0);
      }
      if (is(m, ['J12b '])) {
        // Feasible with skips (load.md §6): G3, G8 and G9 apply. Its G4 (no late ayah-days) failed at the audit
        // baseline already (69), so it is measured, not asserted.
        expect(m.maxGapSteady).toBeLessThanOrEqual(67); // G3
        if (m.learnedAyahs) {
          // G9 on the single trajectory was pinned for E8 at 4 days (the lead's approval of 2026-12-10: a pulled piece
          // stopped inside As-Saffat 139-182, rated Shaky, its tail reached 4 days late); since held bands read apart
          // are a record each (sixth review of E8) the trajectory meets the bound, so it is asserted again.
          expect(m.graduationLateMax).toBeLessThanOrEqual(3); // G9
          if (PINNED_J12B_G8) {
            pinnedJ12bG8 = m.maxLateByTier.young ?? -Infinity;
          } else {
            expect(m.maxLateByTier.young ?? -Infinity).toBeLessThanOrEqual(0); // G8
          }
        }
      }
      if (is(m, FEASIBLE)) {
        expect(m.maxGapSteady).toBeLessThanOrEqual(67); // G3
        expect(m.maxLateSteady).toBeLessThanOrEqual(3); // G4
        expect(m.lateAyahDaysSteady).toBe(0);
        if (m.learnedAyahs) {
          expect(m.graduationLateMax).toBeLessThanOrEqual(3); // G9
          expect(m.maxLateByTier.young ?? -Infinity).toBeLessThanOrEqual(0); // G8
        }
      }
      expect(m.newWhileKeepShort).toBe(0); // G6
      if (is(m, DAILY_LEARNING) && m.learnedAyahs) expect(m.recentShort).toBe(0); // G7: each learned ayah against its own active days (load.md §6)
      if (G10_PINNED !== null && m.name.startsWith('J19 ')) g10Pinned.push(m);
      else {
        if (m.name.startsWith('J19 ')) expect(m.watchLateMax).toBeLessThanOrEqual(0); // G10
      }
      if (m.name.startsWith('J7 ')) {
        expect(m.cov90).toBe(1); // G14
        if (PINNED_J7) pinnedJ7 = m.maxLateSteady;
        else expect(m.maxLateSteady).toBeLessThanOrEqual(4);
      }
      if (is(m, OVERLOADED) && m.maxLateSteady > 3) expect(m.overloadedSamples).toBe(m.statusSamples); // G15
    }, 600000);
  // Read the J12b case measured above (tests run in order).
  (PINNED_J12B_G8 ? test : test.skip)('E46: J12b at the single trajectory: young material at most 1 day past its deadline (the pinned residual bounded)', () => {
    expect(pinnedJ12bG8).not.toBeNull();
    expect(pinnedJ12bG8!).toBeLessThanOrEqual(1);
  });
  (PINNED_J12B_G8 ? test.failing : test.skip)('E46: J12b at the single trajectory: young material never past its deadline (G8)', () => {
    expect(pinnedJ12bG8!).toBeLessThanOrEqual(0);
  });
  // Read the J7 case measured above (tests run in order).
  (PINNED_J7 ? test : test.skip)('E8: J7 at the single trajectory: older review at most 5 days past its deadline (the pinned residual bounded)', () => {
    expect(pinnedJ7).not.toBeNull();
    expect(pinnedJ7!).toBeLessThanOrEqual(5);
  });
  (PINNED_J7 ? test.failing : test.skip)('E8: J7 at the single trajectory: at most 4 days past its deadline', () => {
    expect(pinnedJ7!).toBeLessThanOrEqual(4);
  });

  // Read J19 as measured above (tests run in order).
  (G10_PINNED === null ? test.skip : test.failing)('E8: J19, the watched ayahs never late (G10)', () => {
    expect(g10Pinned).toHaveLength(1);
    for (const m of g10Pinned) expect(m.watchLateMax).toBeLessThanOrEqual(0);
  });
  (G10_PINNED === null ? test.skip : test)('E8: J19, the watched ayahs no later than measured (the pinned residual bounded)', () => {
    expect(g10Pinned).toHaveLength(1);
    for (const m of g10Pinned) expect(m.watchLateMax).toBeLessThanOrEqual(G10_PINNED!);
  });

  const G5: [string, () => Snapshot, number, ((d: number) => boolean) | undefined][] = [
    ['J2 5juz@30', () => mixedStart(26, 30), 30, undefined],
    ['J4 10juz@45', () => mixedStart(21, 30), 45, undefined],
    ['J3 5juz@30 irregular', () => mixedStart(26, 30), 30, (d) => hash(d * 13 + 5) >= 0.35],
  ];
  for (const [name, start, minutes, attend] of G5)
    test(`G5 catch-up: ${name}`, () => {
      const r = catchUpViolations(start, { ...DEFAULT_SETTINGS, minutes }, 365, attend);
      g5.push(`- ${name}: ${r.violations} of ${r.newDays} new-work days left a late ayah out`);
      expect(r.violations).toBe(0);
    }, 600000);

  // E42c, found by the seed ensemble (J11, 16 of 60 seeds; seed 18 on day 364): G6 held only on the plan's split, while
  // the day sized new work from its actual review, so a day whose run stopped short gave the rest to new lines while
  // keeping fell short. Owner, 2026-12-04: no new lines while keeping falls short (relearning, the floor, unaffected).
  // Every day here, not every 7th.
  test('E42c: no new lines while keeping falls short (J11, seed 18, every day)', () => {
    const j = JOURNEYS.find((x) => x.name.startsWith('J11 '))!;
    const bad: string[] = [];
    let samples = 0;
    simulate({
      start: j.start(), settings: j.settings, settingsOn: j.settingsOn, days: j.days, rate: j.rate, pattern: 'mixed',
      onDay: (d) => {
        if (!d.plan.length) return;
        const st = planStatus(d.before, d.settings, d.time, d.agenda);
        if (st.behind > 0 || !keepingShort(d.before, d.settings, d.time, d.agenda)) return;
        samples++;
        const fresh = d.plan.find((t) => t.kind === 'new' && !t.relearn);
        if (fresh) bad.push(`day ${d.day}: ${fresh.title} (${(fresh.minutes ?? 0).toFixed(1)} min)`);
      },
    }, 18);
    expect(samples).toBeGreaterThan(0);
    expect(bad).toEqual([]);
  }, 600000);

  // E37 (review of Phase 5, 2026-12-03): the whole-short-surah rule (9c0f765, E9) made three journeys later than the
  // audit baseline: J5 (whole Quran, 60 min) maxLate 4 → 6, late ayah-days 13 → 373; J12 3 → 8, 0 → 74; J15 3 → 5,
  // 0 → 196. Pinned at the baseline until fixed; never raised. Reads the journeys measured above (tests run in order).
  test.failing('E37: J5, J12 and J15 are no later than the audit baseline', () => {
    const base: Record<string, [number, number]> = { 'J5 ': [4, 13], 'J12 ': [3, 0], 'J15 ': [3, 0] };
    const seen = load.filter((m) => is(m, Object.keys(base)));
    expect(seen).toHaveLength(3);
    for (const m of seen) {
      const [late, days] = base[Object.keys(base).find((k) => m.name.startsWith(k))!];
      expect([m.name, m.maxLateSteady <= late, m.lateAyahDaysSteady <= days]).toEqual([m.name, true, true]);
    }
  });
});

