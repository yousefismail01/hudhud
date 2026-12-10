/**
 * Properties of the scheduling engine that HOLD today (engine audit Phase 0, docs/quality/engine-audit/PLAN.md §8–9),
 * over generated inventories across all 114 surahs (lib/testing-gen). A failure here is a regression, not a pin.
 *
 * - Fresh plans (one build at the start of a day): valid ranges, review over memorized ayahs only, new over
 *   not-memorized only, no ayah in two tasks, the budget's hard limit (one indivisible long ayah aside), the same
 *   plan from the same inputs at the same instant, inputs never mutated.
 * - The range helpers the engine names and counts with, against a bitset model over 1..6236. Helpers with the latent
 *   E26 edge cases (overlapping or invalid input) are checked here only on valid, sorted input; E26 is pinned in
 *   lib/engine-defects.
 * - The pure scenarios of adv-plan.md §E5 (items 1–4 and 8) and the suspicions settled at this level (U3, U4).
 *
 * `npm test` draws a few hundred cases (about a second); LONG=1 draws many more.
 */
import { thePrint } from '@/data/mushafs';
import {
  type AyahRange,
  hizbRange,
  juzRange,
  manzilRange,
  pageRange,
  passageOfAyah,
  passageRange,
  quarterRange,
  surahRange,
  TOTAL_AYAHS,
  TOTAL_HIZB,
  TOTAL_JUZ,
  TOTAL_MANZILS,
  TOTAL_PAGES,
  TOTAL_PASSAGES,
  TOTAL_QUARTERS,
} from '@/data/quran';
import { settleAgenda } from '@/lib/agenda';
import { withRecitation } from '@/lib/forecast';
import { heartMask, markHeart, SHORT_SURAHS } from '@/lib/heart';
import { rangesWithout } from '@/lib/khatm';
import { ayahsCount, mergeRanges } from '@/lib/labels';
import { coverOf, pagesCompletedList, pagesTouchedList } from '@/lib/pages';
import { type Agenda, buildPlan, dayAllowance, DEFAULT_SETTINGS, deadlineDays, explainPlan, type PlanSettings, rebuildPlan, type Task } from '@/lib/plan';
import { applyRecitation } from '@/lib/recitation';
import { type Snapshot, withRows } from '@/lib/snapshot';
import { stopPoints, stoppedTask } from '@/lib/stopped';
import { AyahState, calendarDaysBetween, type Confidence, DAY_MS, dayKey, resetDayCache } from '@/lib/strength';
import { juz, NOW, snapshotOf } from '@/lib/testing';
import { auditScenario, coverageOf, genCase, genRawRanges, idsOf, SHAPES, xorshift } from '@/lib/testing-gen';
import { mixedStart, simulate } from '@/lib/testing-sim';

const LONG = !!process.env.LONG;
const CASES = LONG ? 3000 : 260;
const MODEL_SEEDS = LONG ? 3000 : 300;

const EPS = 1e-6;
const isReview = (t: Task) => t.kind !== 'new';
const limitOf = (minutes: number) => minutes + dayAllowance(minutes);

/** Every violation of the fresh-plan invariants in one plan. */
function freshViolations(plan: readonly Task[], snapshot: Snapshot, settings: PlanSettings): string[] {
  const out: string[] = [];
  for (const t of plan) {
    for (const r of t.ranges) {
      if (!Number.isInteger(r.start) || !Number.isInteger(r.end) || r.start < 1 || r.end > TOTAL_AYAHS || r.start > r.end) out.push(`${t.id} invalid range ${JSON.stringify(r)}`);
    }
    for (const id of idsOf(t.ranges)) {
      const memorized = snapshot.state[id] === AyahState.Memorized;
      if (isReview(t) && !memorized) out.push(`${t.id} reviews unmemorized ${id}`);
      if (!isReview(t) && memorized) out.push(`${t.id} learns memorized ${id}`);
    }
  }
  for (const [id, tasks] of coverageOf(plan)) if (tasks.length > 1) out.push(`ayah ${id} in ${tasks.join(' and ')}`);
  const total = plan.reduce((n, t) => n + (t.minutes ?? 0), 0);
  if (total > limitOf(settings.minutes) + EPS && !plan.some((t) => t.longAyah || t.part)) out.push(`planned ${total.toFixed(2)} > ${limitOf(settings.minutes).toFixed(2)}`);
  return out;
}

const copyArrays = (s: Snapshot) => ({ state: Array.from(s.state), strength: Array.from(s.strength), reviewedAt: Array.from(s.reviewedAt), memorizedAt: Array.from(s.memorizedAt) });
function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !ArrayBuffer.isView(o) && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o as object)) deepFreeze(v);
  }
  return o;
}
const canon = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v as object).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => [k, canon((v as Record<string, unknown>)[k])])) : v;

describe('fresh plans over generated inventories', () => {
  test(`Q1, S2, S5: valid ranges, review over memorized only, new over not-memorized only, no ayah twice, within the hard limit (${CASES} cases)`, () => {
    const failures: string[] = [];
    const shapes = new Map<string, number>();
    for (let seed = 1; seed <= CASES; seed++) {
      const c = genCase(seed);
      const agenda = settleAgenda(c.agenda, c.snapshot, c.settings, NOW).agenda;
      const plan = buildPlan(c.snapshot, c.settings, NOW, agenda);
      if (plan.length) shapes.set(c.shape, (shapes.get(c.shape) ?? 0) + 1);
      const v = freshViolations(plan, c.snapshot, c.settings);
      if (v.length) failures.push(`${c.desc}: ${v.slice(0, 3).join('; ')}`);
    }
    expect(failures).toEqual([]);
    // Every inventory shape built a plan at least once (the generator reaches what PLAN §9 lists).
    expect(SHAPES.filter((s) => s !== 'none' && !shapes.has(s))).toEqual([]);
  });

  test('every surah alone, whole and in part (front, back, middle with a gap), at 5, 20 and 90 minutes', () => {
    const failures: string[] = [];
    for (let n = 1; n <= 114; n++) {
      const s = surahRange(n);
      const len = s.end - s.start + 1;
      const third = Math.max(1, Math.floor(len / 3));
      const shapes: AyahRange[][] = [[s], [{ start: s.start, end: s.start + third - 1 }], [{ start: s.end - third + 1, end: s.end }]];
      if (len >= 6) shapes.push([{ start: s.start, end: s.start + third - 1 }, { start: s.end - third + 1, end: s.end }]);
      for (const [k, ranges] of shapes.entries()) {
        const snapshot = snapshotOf([{ ranges, strength: [0.4, 0.7, 0.9, 1][(n + k) % 4], reviewedDaysAgo: (n * 7 + k * 13) % 50 }]);
        for (const minutes of [5, 20, 90]) {
          const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes, goal: k % 2 ? 'keep' : 'all' };
          const v = freshViolations(buildPlan(snapshot, settings, NOW), snapshot, settings);
          if (v.length) failures.push(`surah ${n} shape ${k} at ${minutes}: ${v.slice(0, 2).join('; ')}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  test('S1 at one instant: buildPlan gives the same plan from the same inputs (day cache reset, snapshot copied)', () => {
    for (let seed = 1; seed <= Math.min(CASES, 120); seed++) {
      const c = genCase(seed);
      const first = buildPlan(c.snapshot, c.settings, NOW, c.agenda);
      resetDayCache();
      const again = buildPlan(withRows(c.snapshot, []), { ...c.settings }, NOW, { ...c.agenda });
      expect(canon(again)).toEqual(canon(first));
    }
  });

  test('buildPlan, rebuildPlan and explainPlan never mutate their inputs', () => {
    for (let seed = 1; seed <= Math.min(CASES, 80); seed++) {
      const c = genCase(seed);
      const settings = deepFreeze({ ...c.settings, days: [...c.settings.days] });
      const agenda = deepFreeze(JSON.parse(JSON.stringify(c.agenda)) as Agenda);
      const before = copyArrays(c.snapshot);
      const plan = deepFreeze(buildPlan(c.snapshot, settings, NOW, agenda));
      rebuildPlan(c.snapshot, settings, NOW, plan, agenda);
      explainPlan(c.snapshot, settings, NOW, plan, agenda);
      expect(copyArrays(c.snapshot)).toEqual(before);
    }
  });
});

describe('range helpers against a bitset model over 1..6236', () => {
  const cover = (rs: readonly AyahRange[]) => {
    const c = new Uint8Array(TOTAL_AYAHS + 2);
    for (const r of rs) for (let i = Math.max(1, r.start); i <= Math.min(TOTAL_AYAHS, r.end); i++) c[i] = 1;
    return c;
  };
  const runsOf = (c: Uint8Array): AyahRange[] => {
    const out: AyahRange[] = [];
    for (let i = 1; i <= TOTAL_AYAHS; i++)
      if (c[i] && !c[i - 1]) {
        let j = i;
        while (c[j + 1]) j++;
        out.push({ start: i, end: j });
      }
    return out;
  };
  const count = (c: Uint8Array) => c.reduce((n, x) => n + x, 0);
  const gen = (seed: number) => genRawRanges(xorshift(seed * 40503 + 7), hizbRange, quarterRange);

  test('every division covers 1..6236 once, in order, with no gap or overlap', () => {
    const divisions: [string, number, (n: number) => AyahRange][] = [
      ['surah', 114, surahRange],
      ['juz', TOTAL_JUZ, juzRange],
      ['hizb', TOTAL_HIZB, hizbRange],
      ['quarter', TOTAL_QUARTERS, quarterRange],
      ['passage', TOTAL_PASSAGES, passageRange],
      ['manzil', TOTAL_MANZILS, manzilRange],
      ['page', TOTAL_PAGES, pageRange],
    ];
    for (const [name, n, rangeOf] of divisions) {
      let next = 1;
      for (let i = 1; i <= n; i++) {
        const r = rangeOf(i);
        expect({ name, i, start: r.start }).toEqual({ name, i, start: next });
        expect(r.end).toBeGreaterThanOrEqual(r.start);
        next = r.end + 1;
      }
      expect({ name, end: next - 1 }).toEqual({ name, end: TOTAL_AYAHS });
    }
    // A passage (ruku') never crosses a surah.
    for (let p = 1; p <= TOTAL_PASSAGES; p++) expect(passageOfAyah(passageRange(p).end)).toBe(p);
  });

  test(`mergeRanges and coverOf: the model's runs (sorted, disjoint, non-adjacent), input untouched (${MODEL_SEEDS} inputs)`, () => {
    for (let seed = 1; seed <= MODEL_SEEDS; seed++) {
      const input = gen(seed);
      const frozen = JSON.stringify(input);
      const want = runsOf(cover(input));
      expect(mergeRanges(input)).toEqual(want);
      expect(coverOf(input)).toEqual(want);
      expect(JSON.stringify(input)).toBe(frozen);
    }
  });

  test('rangesWithout: the model subtraction', () => {
    for (let seed = 1; seed <= MODEL_SEEDS; seed++) {
      const a = gen(seed);
      const b = gen(seed + 100_000);
      const want = cover(a);
      const cb = cover(b);
      for (let x = 1; x <= TOTAL_AYAHS; x++) if (cb[x]) want[x] = 0;
      expect(rangesWithout(a, b)).toEqual(runsOf(want));
    }
  });

  test('ayahsCount on valid, sorted, disjoint input counts each ayah once (overlapping input: E26)', () => {
    for (let seed = 1; seed <= MODEL_SEEDS; seed++) {
      const canonical = runsOf(cover(gen(seed)));
      expect(Number(ayahsCount(canonical).split(' ')[0])).toBe(count(cover(canonical)));
    }
  });

  test('pages touched and completed in the reader\'s print: the model', () => {
    const layout = thePrint().layout!;
    for (let seed = 1; seed <= Math.min(MODEL_SEEDS, 150); seed++) {
      const input = gen(seed);
      const c = cover(input);
      const touched = new Set<number>();
      for (let x = 1; x <= TOTAL_AYAHS; x++) if (c[x]) touched.add(layout.pageOfAyah(x));
      expect(pagesTouchedList(input)).toEqual([...touched].sort((a, b) => a - b));
      const done: number[] = [];
      for (let pg = 1; pg <= layout.totalPages; pg++) {
        const r = layout.pageRange(pg);
        let all = true;
        for (let x = r.start; x <= r.end && all; x++) if (!c[x]) all = false;
        if (all) done.push(pg);
      }
      expect(pagesCompletedList(input)).toEqual(done);
    }
  });
});

const reciteIn = (snapshot: Snapshot, agenda: Agenda, settings: PlanSettings, task: Task, rating: Confidence = 'solid', time = NOW) => {
  const rec = applyRecitation({ snapshot, task, rating, time, startedAt: 0, day: dayKey(time), settings, log: [] });
  return { snapshot: rec.after, agenda: withRecitation(agenda, { ...rec, time }), done: rec.doneTask };
};

describe('adv-plan.md §E5: the missing Phase 0 scenarios (pure)', () => {
  // §E5.1 (a late day, old recited first, then rescue) is E5, pinned in lib/engine-defects (audit seed 26).
  // §E5.5–7 and §E5.9 run through the store: src/state/engine-defects.test.tsx.

  // §E5.2 (the old review stopped halfway in a slipping passage, then a rebuild) does NOT hold today: the unrecited
  // tail comes back the same day as a one-ayah rescue. A new defect, E34, pinned in lib/engine-defects.

  test('§E5.2 (where it holds): stopping the old review part-way, then rebuilding, keeps every fresh-plan invariant', () => {
    let checked = 0;
    for (let seed = 1; seed <= 300 && checked < 40; seed++) {
      const s = auditScenario(seed);
      const agenda = settleAgenda(s.agenda, s.snapshot, s.settings, NOW).agenda;
      const plan = buildPlan(s.snapshot, s.settings, NOW, agenda);
      const old = plan.find((t) => t.kind === 'old');
      if (!old) continue;
      const points = stopPoints(old);
      if (points.length < 2) continue;
      const cut = stoppedTask(old, points[Math.floor((points.length - 1) / 2)].upTo, s.snapshot);
      if (!cut || cut === old) continue;
      checked++;
      const r = reciteIn(s.snapshot, agenda, s.settings, cut, 'shaky');
      const rebuilt = rebuildPlan(r.snapshot, s.settings, NOW, plan.map((t) => (t === old ? r.done : t)), r.agenda);
      // Credit stayed inside the stop; the walk moved to the stop; no pending task names a recited ayah or an unmemorized one.
      expect(idsOf(r.done.ranges).every((id) => idsOf(cut.ranges).includes(id))).toBe(true);
      const recited = new Set(idsOf(cut.ranges));
      for (const t of rebuilt.filter((x) => !x.done)) {
        for (const id of idsOf(t.ranges)) {
          expect({ seed, id, recited: recited.has(id) }).toEqual({ seed, id, recited: false });
          if (isReview(t)) expect(r.snapshot.state[id]).toBe(AyahState.Memorized);
        }
      }
    }
    expect(checked).toBeGreaterThan(10);
  });

  test('§E5.3: on whole-surah days, a rebuild after a recitation names no ayah recited today in a pending task', () => {
    let wholeDays = 0;
    for (let seed = 1; seed <= 400 && wholeDays < 20; seed++) {
      const s = auditScenario(seed);
      let agenda = settleAgenda(s.agenda, s.snapshot, s.settings, NOW).agenda;
      let snapshot = s.snapshot;
      let plan = buildPlan(snapshot, s.settings, NOW, agenda);
      if (!explainPlan(snapshot, s.settings, NOW, [], agenda).trace.old?.whole) continue;
      wholeDays++;
      for (let k = 0; k < 4; k++) {
        const task = plan.find((t) => !t.done);
        if (!task) break;
        const r = reciteIn(snapshot, agenda, s.settings, task, (['solid', 'shaky', 'weak'] as const)[(seed + k) % 3]);
        snapshot = r.snapshot;
        agenda = r.agenda;
        plan = rebuildPlan(snapshot, s.settings, NOW, plan.map((t) => (t.id === task.id ? r.done : t)), agenda);
        const recited = new Set(plan.filter((t) => t.done).flatMap((t) => idsOf(t.ranges)));
        const again = plan.filter((t) => !t.done).flatMap((t) => idsOf(t.ranges)).filter((id) => recited.has(id));
        expect({ seed, k, again }).toEqual({ seed, k, again: [] });
      }
    }
    expect(wholeDays).toBeGreaterThanOrEqual(5);
  });

  test('§E5.4: a weak surah of Juz 30 (Al-Fajr; Al-Balad and At-Tariq, short) at 8 and 10 minutes is rescued (5–6 minutes: E27)', () => {
    expect(SHORT_SURAHS).toEqual(expect.arrayContaining([90, 86]));
    for (const n of [89, 90, 86]) {
      const s = surahRange(n);
      const j29 = juzRange(29);
      const j30 = juzRange(30);
      const snapshot = snapshotOf([
        { ranges: [j29, { start: j30.start, end: s.start - 1 }, { start: s.end + 1, end: j30.end }], strength: 0.89, reviewedDaysAgo: 8, learnedDaysAgo: 400 },
        { ranges: [s], strength: 0.3, reviewedDaysAgo: 3, learnedDaysAgo: 400 },
      ]);
      for (const minutes of [8, 10]) {
        const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes, goal: 'keep', focus: 'balanced' };
        const plan = buildPlan(snapshot, settings, NOW);
        const reached = plan.filter((t) => t.kind !== 'new').flatMap((t) => idsOf(t.ranges)).filter((id) => id >= s.start && id <= s.end);
        expect({ n, minutes, reached: reached.length > 0 }).toEqual({ n, minutes, reached: true });
        expect(freshViolations(plan, snapshot, settings)).toEqual([]);
      }
    }
  });

  test('§E5.8: by-heart checks that come due inside rebuild sequences: no overlap, no by-heart ayah outside its check', () => {
    let checks = 0;
    const heartSurahs = [112, 113, 114];
    for (let seed = 1; seed <= 150; seed++) {
      const s = auditScenario(seed);
      // Al-Ikhlas, Al-Falaq and An-Nas held solid, last recited 420 days ago and marked by heart 410 days ago:
      // their yearly checks are due today (lib/heart `checkDayOf`), inside whatever else the scenario holds.
      const held = withRows(
        s.snapshot,
        heartSurahs.flatMap((n) => idsOf([surahRange(n)]).map((id) => ({ ayah_id: id, state: AyahState.Memorized, strength: 1, last_reviewed_at: NOW - 420 * DAY_MS, memorized_at: 0, updated_at: NOW }))),
      );
      let byHeart = undefined as Agenda['byHeart'];
      for (const n of heartSurahs) byHeart = markHeart(byHeart, { unit: 'surah', n }, held, NOW - 410 * DAY_MS) ?? byHeart;
      if (!byHeart) continue;
      let agenda = settleAgenda({ ...s.agenda, byHeart }, held, s.settings, NOW).agenda;
      let snapshot = held;
      let plan = buildPlan(snapshot, s.settings, NOW, agenda);
      const heart = heartMask(agenda.byHeart);
      if (plan.some((t) => (t.pieces ?? []).some((p) => p.role === 'check'))) checks++;
      for (let k = 0; k < 5; k++) {
        const task = plan.find((t) => !t.done);
        if (!task) break;
        const r = reciteIn(snapshot, agenda, s.settings, task, (['solid', 'solid', 'shaky', 'weak'] as const)[(seed * 7 + k * 3) % 4]);
        snapshot = r.snapshot;
        agenda = r.agenda;
        plan = rebuildPlan(snapshot, s.settings, NOW, plan.map((t) => (t.id === task.id ? r.done : t)), agenda);
        for (const [id, tasks] of coverageOf(plan)) expect({ seed, id, tasks: tasks.length }).toEqual({ seed, id, tasks: 1 });
        const nowHeart = heartMask(agenda.byHeart) ?? heart;
        for (const t of plan) {
          if (t.done || !isReview(t)) continue;
          for (const id of idsOf(t.ranges)) {
            expect(snapshot.state[id]).toBe(AyahState.Memorized);
            if (nowHeart?.[id] && !(t.pieces ?? []).some((p) => p.role === 'check' && idsOf(p.ranges).includes(id))) throw new Error(`seed ${seed}: by-heart ayah ${id} in ${t.id} outside a check`);
          }
        }
      }
    }
    expect(checks).toBeGreaterThan(5);
  });
});

describe('suspicions settled at the engine level (Phase 0)', () => {
  // j29-30, keep, 10 minutes with skips for 142 days (shape.md S3), then 5 minutes: the walk stands at 67:15. From day
  // 142 on, Al-Mulk 15–30 is read, and read within its deadline; if the run ends before it is read, it is still within
  // its deadline on the last day (seeded variations: E42a).
  const u3 = (seed?: number) => {
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 10, goal: 'keep' };
    const r = passageRange(497);
    let firstDay: { tier: string; age: number; interval: number; walk: number | null; inPlan: boolean } | null = null;
    let readAt: { age: number; deadline: number } | null = null;
    let last: { age: number; deadline: number } | null = null;
    simulate({
      start: mixedStart(29, 30),
      settings,
      days: 200,
      pattern: 'skips',
      settingsOn: (i) => (i >= 142 ? { ...settings, minutes: 5 } : settings),
      onDay: (d) => {
        if (d.day < 142 || readAt) return;
        const o = d.outlook.get(497)!;
        const age = calendarDaysBetween(d.before.reviewedAt[r.start], d.time);
        const inPlan = d.plan.some((t) => t.ranges.some((x) => x.start <= r.end && x.end >= r.start));
        if (d.day === 142) firstDay = { tier: o.tier, age, interval: o.intervalDays, walk: d.agenda.walk, inPlan };
        last = { age, deadline: deadlineDays(o.tier, o.intervalDays) };
        if (inPlan) readAt = { age, deadline: deadlineDays(o.tier, o.intervalDays) };
      },
    }, seed);
    return { firstDay, readAt: readAt as { age: number; deadline: number } | null, last: last as { age: number; deadline: number } | null };
  };
  // U3 single trajectory (seed 0): E8 moves it onto E42a's mechanism, read at 62 days against 60 (base: 18); pinned under
  // the owner's E8 rule of 2026-12-03, judged on the ensemble (seeds 1-60: late at 5 of the 59 seeds where it is read and
  // unread at 1, against 7 of 58 and 2 on e42a-advice and 5 of 58 and 2 on pre-e42). The assertion below is unchanged, a
  // `test.failing` until E42a is fixed; the guard beside it bounds the residual.
  test('U3 at seed 0: read from day 142 on, at most 62 days after its last reading (the pinned residual bounded)', () => {
    const { firstDay, readAt } = u3();
    expect(firstDay).not.toBeNull();
    expect(readAt).not.toBeNull();
    expect(readAt!.age).toBeLessThanOrEqual(62);
  });
  test.failing('U3 DISPROVEN: at 5 minutes the run steps over Al-Mulk 15–30 because it is firm and resting; it is read before its deadline', () => {
    const { firstDay, readAt } = u3();
    // Phase 0 found day 142 with the walk at Al-Mulk 15, a resting firm passage not yet due, stepped over (CLOSURE U3).
    // Since E27 (rescue no longer waits half a long cycle) the run's history differs, and that day may read it at once;
    // either way the property that disproved U3 must hold: from day 142 on, it is read within its deadline.
    expect(firstDay).not.toBeNull();
    // Stepping over a resting passage keeps its due day and deadline (PLAN §7.2): it is read again within its deadline.
    expect(readAt).not.toBeNull();
    expect(readAt!.age).toBeLessThanOrEqual(readAt!.deadline);
  });
  // E42a, found by the seed ensemble (seeds 40 and 47): stepped over at a wrap against a lap estimated from every
  // minute of older review, while pieces and rescue took part of them and skipped days slowed the walk, Al-Mulk 15–30
  // went unread to day 199, past its deadline (age 66 against 60 at seed 47).
  // Pinned again (2026-12-09, the third review's tail guard): these seeds passed only while the tail rule acted on their
  // trajectories (they fail with no tail rule, as on base); held to "nothing owed first waits", it no longer does there,
  // and both read as on base (61 against 60, 66 against 60). E42a is not fixed: a `test.failing` stating the behaviour
  // after the fix, with the residual bounded beside it so the pin cannot hide a worse case.
  // Plain since the weak-stretch survey (E8, 2026-12-09), by a shift of trajectory, not a fix of E42a: on the base
  // engine's own states from Al-Mulk 15–30's last read to the day it went late, E8 does not read it either; E8's runs
  // reach other days (read at 34 and 59 days against 60). The bounds stay beside them.
  const U3_MEASURED: Record<number, number> = { 40: 61, 47: 66 };
  test.each([40, 47])('E42a: U3 at seed %i: no later than measured (the pinned residual bounded)', (seed) => {
    const { readAt, last } = u3(seed);
    expect((readAt ?? last!).age).toBeLessThanOrEqual(U3_MEASURED[seed]);
  });
  test.each([40, 47])('E42a: U3 at seed %i: never past its deadline unread', (seed) => {
    const { readAt, last } = u3(seed);
    const at = readAt ?? last!;
    expect(at.age).toBeLessThanOrEqual(at.deadline);
  });
});

describe('fresh plans along simulated years (LONG)', () => {
  (LONG ? test : test.skip)('Q1, S2, S5 on every simulated day of several journeys', () => {
    const journeys: [Snapshot, PlanSettings][] = [
      [mixedStart(26, 30), { ...DEFAULT_SETTINGS, minutes: 30 }],
      [mixedStart(1, 30), { ...DEFAULT_SETTINGS, minutes: 45, goal: 'keep' }],
      [snapshotOf([{ ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 3 }]), { ...DEFAULT_SETTINGS, minutes: 10 }],
    ];
    for (const [start, settings] of journeys) {
      simulate({
        start,
        settings,
        days: 365,
        pattern: 'mixed',
        onDay: (d) => expect({ day: d.day, v: freshViolations(d.plan, d.before, d.settings) }).toEqual({ day: d.day, v: [] }),
      });
    }
  }, 300_000);
});
