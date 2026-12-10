/**
 * The scheduling engine's confirmed defects (docs/quality/engine-audit/CLOSURE.md, E1–E33), pinned at the pure
 * engine level. Each test states the behaviour AFTER the fix and is marked `test.failing`: it passes today because
 * the assertion fails, for the defect's own reason (checked by running the file with ENGINE_DEFECTS_PLAIN=1, which
 * turns every pin into a plain test so its failure message can be read). When a fix lands the pin starts to fail:
 * make it a plain `test` (move it out of `pinned`) and close its CLOSURE.md row. Never weaken one to keep it failing.
 *
 * Store-level defects (E1, E20, E22, E23, E28–E33, and the store half of E19) are in src/state/engine-defects.test.tsx.
 * E2 lives in a screen (recite.tsx builds the playback span inline; no pure function to call) and is not pinned here.
 */
import { juzRange, passageOfAyah, passageRange, surahOfAyah, surahRange, surahs, TOTAL_AYAHS } from '@/data/quran';
import { settleAgenda, skipTask } from '@/lib/agenda';
import { addExtra } from '@/lib/extra';
import { forecast, weakSpots, withRecitation } from '@/lib/forecast';
import { retentionNow } from '@/lib/health';
import { SHORT_SURAHS } from '@/lib/heart';
import { ayahsCount, mergeRanges, spanTitle } from '@/lib/labels';
import {
  type Agenda,
  buildPlan,
  dayAllowance,
  daysPastDeadline,
  DEFAULT_SETTINGS,
  deadlineDays,
  explainPlan,
  FRESH_SHARE,
  isDueOn,
  NO_AGENDA,
  passageOutlook,
  type PlanSettings,
  type Task,
  withoutTailRule,
} from '@/lib/plan';
import { pausedOn } from '@/lib/pause';
import { rebuildDay } from '@/lib/rebuild';
import { applyRecitation } from '@/lib/recitation';
import { stopPoints, stoppedTask } from '@/lib/stopped';
import { emptySnapshot, type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween, type Confidence, DAY_MS, dayKey } from '@/lib/strength';
import { juz, NOW, snapshotOf } from '@/lib/testing';
import { auditScenario, idsOf } from '@/lib/testing-gen';
import { passagePastDeadline } from '@/lib/testing-metrics';
import { asideMask, describeLong, mixedStart, type Pattern, simulate, type SimDay, spread } from '@/lib/testing-sim';
import { rowReason, whyOf } from '@/lib/why';
import { mainTitle } from '@/ui/task-look';

// ui/task-look (E18) reaches expo-audio through ui/art; nothing here plays (jest hoists the mock above the imports).
jest.mock('expo-audio', () => ({ createAudioPlayer: jest.fn(), setAudioModeAsync: jest.fn() }));

/** A pinned defect: `test.failing` today; ENGINE_DEFECTS_PLAIN=1 runs it plainly to read why it fails. */
const pinned = process.env.ENGINE_DEFECTS_PLAIN ? test : test.failing;

const S = (n: number, a: number) => surahRange(n).start + a - 1;
const covers = (t: Task, id: number) => t.ranges.some((r) => r.start <= id && id <= r.end);
const recite = (snapshot: Snapshot, agenda: typeof NO_AGENDA, settings: PlanSettings, task: Task, rating: Confidence = 'solid', time = NOW) => {
  const rec = applyRecitation({ snapshot, task, rating, time, startedAt: 0, day: dayKey(time), settings, log: [] });
  return { snapshot: rec.after, agenda: withRecitation(agenda, { ...rec, time }), done: rec.doneTask };
};
const settled = (s: ReturnType<typeof auditScenario>) => settleAgenda(s.agenda, s.snapshot, s.settings, NOW).agenda;

/** Days saved trajectory-free in `__fixtures__/<file>`: the settings, time and agenda, and progress as runs of ayahs alike. */
type SavedDay = { settings: PlanSettings; time: number; agenda: Agenda; runs: [number, number, number, number, number, number][] };
const savedIn = (file: string) =>
  JSON.parse(jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string }>('fs').readFileSync(`${process.cwd()}/src/lib/__fixtures__/${file}`, 'utf8')) as Record<string, SavedDay>;
const restored = (day: SavedDay) => {
  const snapshot = emptySnapshot();
  for (const [first, last, state, strength, reviewedAt, memorizedAt] of day.runs)
    for (let id = first; id <= last; id++) {
      snapshot.state[id] = state;
      snapshot.strength[id] = strength;
      snapshot.reviewedAt[id] = reviewedAt;
      snapshot.memorizedAt[id] = memorizedAt;
    }
  return { ...day, snapshot };
};

// Simulated runs shared by the shape pins (E9–E11): growing from Juz 'Amma with mixed ratings, as shape.md's
// `growing-from-amma_30_mixed` (days 25 and 73 are the audit's D1 fixtures) and `_45_mixed` (day 132 is D2's).
const runs = new Map<string, SimDay[]>();
const growingDays = (minutes = 30, count = 80): SimDay[] => {
  const key = `${minutes}/${count}`;
  if (!runs.has(key)) {
    const days: SimDay[] = [];
    simulate({ start: spread(30, 30, 0.9, 20), settings: { ...DEFAULT_SETTINGS, minutes, goal: 'all' }, days: count, pattern: 'mixed', onDay: (d) => days.push(d) });
    runs.set(key, days);
  }
  return runs.get(key)!;
};
const lateOn = (d: SimDay, id: number) => {
  // Its own row: the stretch it is in when its passage is surveyed by stretches (plan E8).
  const o = d.at(id);
  return !!o && d.before.reviewedAt[id] > 0 && calendarDaysBetween(d.before.reviewedAt[id], d.time) > deadlineDays(o.tier, o.intervalDays);
};

describe('wrong or lost credit, rebuilt plans (Phase 4)', () => {
  test('E4: a rebuild after the new lines keeps the recent review of the rest of the same passage (exact holdout)', () => {
    // Al-'Alaq 14–19 memorized 10 days ago; 1–13 not: new is Al-'Alaq 1–13, recent is 14–19 (oblig.md F2).
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 60, direction: 'end', focus: 'balanced' };
    const snapshot = snapshotOf([{ ranges: [{ start: 6120, end: 6125 }], strength: 0.89, reviewedDaysAgo: 1, learnedDaysAgo: 10 }]);
    const plan = buildPlan(snapshot, settings, NOW, NO_AGENDA);
    expect(plan.some((t) => t.kind === 'recent')).toBe(true);
    const fresh = plan.find((t) => t.kind === 'new')!;
    const r = recite(snapshot, NO_AGENDA, settings, fresh);
    const rebuilt = rebuildDay(r.snapshot, settings, NOW, plan.map((t) => (t === fresh ? r.done : t)), r.agenda, { snapshot, agenda: NO_AGENDA });
    expect(rebuilt.find((t) => t.kind === 'recent' && !t.done)?.ranges).toEqual([{ start: 6120, end: 6125 }]);
  });

  test('E4: skipping the new lines, then any rebuild, keeps recent review of the same passage (nothing was recited)', () => {
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 60, direction: 'end', focus: 'balanced' };
    const snapshot = snapshotOf([{ ranges: [{ start: 6120, end: 6125 }], strength: 0.89, reviewedDaysAgo: 1, learnedDaysAgo: 10 }]);
    const plan = buildPlan(snapshot, settings, NOW, NO_AGENDA);
    const skipped = skipTask(NO_AGENDA, plan, plan.find((t) => t.kind === 'new')!.id, NOW)!;
    const rebuilt = rebuildDay(snapshot, settings, NOW, skipped.plan, skipped.agenda);
    expect(rebuilt.some((t) => t.kind === 'recent')).toBe(true);
  });

  test('E4: a rebuild after new lines rated Forgot keeps the late old review of the same passage (audit seed 261)', () => {
    const s = auditScenario(261);
    const agenda = settled(s);
    const plan = buildPlan(s.snapshot, s.settings, NOW, agenda);
    expect(plan.some((t) => t.kind === 'old')).toBe(true);
    const fresh = plan.find((t) => t.kind === 'new')!;
    const r = recite(s.snapshot, agenda, s.settings, fresh, 'weak');
    const rebuilt = rebuildDay(r.snapshot, s.settings, NOW, plan.map((t) => (t === fresh ? r.done : t)), r.agenda, { snapshot: s.snapshot, agenda });
    expect(rebuilt.some((t) => t.kind === 'old' && !t.done)).toBe(true);
  });

  test('E5: rescue keeps its precedence after the old review is recited on a day with late material (audit seed 26)', () => {
    const s = auditScenario(26);
    const agenda = settled(s);
    const plan = buildPlan(s.snapshot, s.settings, NOW, agenda);
    const old = plan.find((t) => t.kind === 'old')!;
    const rescue = plan.find((t) => t.kind === 'rescue')!;
    expect(explainPlan(s.snapshot, s.settings, NOW, [], agenda).trace.old?.late).toBe(true);
    const r = recite(s.snapshot, agenda, s.settings, old);
    const rebuilt = rebuildDay(r.snapshot, s.settings, NOW, plan.map((t) => (t === old ? r.done : t)), r.agenda, { snapshot: s.snapshot, agenda });
    expect(rebuilt.find((t) => t.kind === 'rescue' && !t.done)?.ranges).toEqual(rescue.ranges);
  });

  test('E6: the walk never steps over a memorized, unrecited ayah of its run (a removed "Recite now" stretch)', () => {
    // Al-Mulk and Al-Qalam standard, last reviewed 25 days ago; walk at Al-Mulk 1 (oblig.md F5).
    const mulk = surahRange(67);
    const qalam = surahRange(68);
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30, goal: 'keep' };
    const snapshot = snapshotOf([{ ranges: [mulk, qalam], strength: 0.85, reviewedDaysAgo: 25 }]);
    const agenda = { ...NO_AGENDA, walk: mulk.start };
    const plan = buildPlan(snapshot, settings, NOW, agenda);
    const chosen: Task = { id: 'extra-1', kind: 'old', title: 'Al-Mulk 1–3', subtitle: '', ranges: [{ start: mulk.start, end: mulk.start + 2 }], noor: 80, done: false, unit: 'passage', extra: true, chosen: true };
    const withChosen = rebuildDay(snapshot, settings, NOW, [...plan, chosen], agenda);
    // The reciter removes the chosen stretch (since Phase 4 the store rebuilds the day without it), then recites the old review.
    const old = rebuildDay(snapshot, settings, NOW, withChosen.filter((t) => t.id !== 'extra-1'), agenda).find((t) => t.kind === 'old')!;
    const r = recite(snapshot, agenda, settings, old);
    const passed: number[] = [];
    for (let id = mulk.start; id < (r.agenda.walk ?? mulk.start); id++) if (r.snapshot.state[id] === AyahState.Memorized && r.snapshot.reviewedAt[id] < NOW) passed.push(id);
    expect(passed).toEqual([]);
  });

  // Audit seed 26 since E12 (2026-12-09): at seed 9 the run by whole surahs on the late day leaves Do more nothing of
  // today's recitation to offer, so the hold-out's mutation (the fresh build's review offered whole) passes there; it fails
  // at seed 2 (13 ayahs recited today offered again) and at seed 26 (7), kept beside it.
  test('E7: Do more review holds out what today\'s old review recited (audit seeds 9, 2 and 26)', () => {
    for (const seed of [9, 2, 26]) {
      const s = auditScenario(seed);
      let agenda = settled(s);
      let snapshot = s.snapshot;
      let plan = buildPlan(snapshot, s.settings, NOW, agenda);
      for (const t of plan) {
        const r = recite(snapshot, agenda, s.settings, t);
        snapshot = r.snapshot;
        agenda = r.agenda;
        plan = plan.map((x) => (x === t ? r.done : x));
      }
      const added = addExtra(snapshot, s.settings, NOW, plan, agenda, 'review')!;
      const recitedToday = new Set(plan.filter((t) => t.done).flatMap((t) => idsOf(t.ranges)));
      expect({ seed, again: idsOf(added.task.ranges).filter((id) => recitedToday.has(id)) }).toEqual({ seed, again: [] });
    }
  });

  test('E16 (resolved by restating the rule): FRESH_SHARE holds out recitations within its share in whole days, rounded down', () => {
    // Al-Mulk's first passage at repair (interval 3): ayahs recited yesterday are not held (floor(3 × 0.5) = 1 day: only
    // today's are), ayahs recited today are. The half day is not held: doing so broke the on-time and within-budget
    // runs (CLOSURE E16).
    const p = passageRange(496);
    const snapshot = snapshotOf([
      { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 4 },
      { ranges: [{ start: surahRange(67).start, end: surahRange(77).end }], strength: 0.9, reviewedDaysAgo: 2 },
      { ranges: [{ start: p.start, end: p.start + 6 }], strength: 0.55, reviewedDaysAgo: 1 },
      { ranges: [{ start: p.start + 7, end: p.end }], strength: 0.55, reviewedDaysAgo: 5 },
    ]);
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, goal: 'keep', minutes: 20 };
    const o = passageOutlook(snapshot, settings, NOW).find((x) => x.passage === 496)!;
    expect(Math.floor(o.intervalDays * FRESH_SHARE)).toBe(1);
    const plan = buildPlan(snapshot, settings, NOW, { ...NO_AGENDA, walk: surahRange(78).start });
    expect(plan.flatMap((t) => idsOf(t.ranges)).filter((id) => id >= p.start && id <= p.start + 6).length).toBeGreaterThan(0);
  });

  // E34 (new, found in Phase 0 while covering adv-plan §E5.2; not in CLOSURE.md yet): the morning plan has no rescue
  // (audit seed 14, 5 min, overloaded); once the old review is recited, a rebuild adds one, a single ayah. Stopped
  // part-way, that ayah is the stopped review's own unrecited tail (adv-plan B2, which the plan expected only after
  // Phase 4, already happens today). Funding and rescue's choice should come from the day basis (PLAN §7.1, S10).
  test('E34: a rebuild after the old review is stopped part-way never turns its unrecited tail into a same-day rescue (audit seed 14)', () => {
    const s = auditScenario(14);
    const agenda = settled(s);
    const plan = buildPlan(s.snapshot, s.settings, NOW, agenda);
    expect(plan.some((t) => t.kind === 'rescue')).toBe(false);
    const old = plan.find((t) => t.kind === 'old')!;
    const points = stopPoints(old);
    const cut = stoppedTask(old, points[Math.floor((points.length - 1) / 2)].upTo, s.snapshot)!;
    const tail = new Set(idsOf(old.ranges).filter((id) => !idsOf(cut.ranges).includes(id)));
    const r = recite(s.snapshot, agenda, s.settings, cut, 'shaky');
    const rebuilt = rebuildDay(r.snapshot, s.settings, NOW, plan.map((t) => (t === old ? r.done : t)), r.agenda, { snapshot: s.snapshot, agenda });
    expect(rebuilt.filter((t) => !t.done && t.kind === 'rescue').flatMap((t) => idsOf(t.ranges)).filter((id) => tail.has(id))).toEqual([]);
  });

  test('E34: a rebuild after the old review is recited adds no rescue the morning plan did not have (audit seed 14)', () => {
    const s = auditScenario(14);
    const agenda = settled(s);
    const plan = buildPlan(s.snapshot, s.settings, NOW, agenda);
    expect(plan.some((t) => t.kind === 'rescue')).toBe(false);
    const old = plan.find((t) => t.kind === 'old')!;
    const r = recite(s.snapshot, agenda, s.settings, old, 'shaky');
    const rebuilt = rebuildDay(r.snapshot, s.settings, NOW, plan.map((t) => (t === old ? r.done : t)), r.agenda, { snapshot: s.snapshot, agenda });
    expect(rebuilt.filter((t) => t.kind === 'rescue')).toEqual([]);
  });

  pinned('E27: Forgot material is rescued at every budget where rescue exists (Al-Balad at 5 and 6 minutes)', () => {
    const s = surahRange(90);
    const j29 = juzRange(29);
    const j30 = juzRange(30);
    const snapshot = snapshotOf([
      { ranges: [j29, { start: j30.start, end: s.start - 1 }, { start: s.end + 1, end: j30.end }], strength: 0.89, reviewedDaysAgo: 8, learnedDaysAgo: 400 },
      { ranges: [s], strength: 0.3, reviewedDaysAgo: 3, learnedDaysAgo: 400 },
    ]);
    const reaches = (minutes: number) => buildPlan(snapshot, { ...DEFAULT_SETTINGS, minutes, goal: 'keep', focus: 'balanced' }, NOW).some((t) => t.kind !== 'new' && covers(t, s.start));
    // Rescue exists at this inventory (7 minutes reaches Al-Balad); 5 and 6 must too.
    expect(reaches(7)).toBe(true);
    expect({ 5: reaches(5), 6: reaches(6) }).toEqual({ 5: true, 6: true });
  });
});

describe('shape and continuity (Phase 5)', () => {
  test('E9: a fully memorized short surah is read whole or not at all in old review, unless part of it is late', () => {
    const cuts: string[] = [];
    for (const d of growingDays()) {
      const review = d.plan.filter((t) => t.kind !== 'new').flatMap((t) => idsOf(t.ranges));
      const read = new Set(review);
      for (const n of SHORT_SURAHS) {
        const r = surahRange(n);
        const all = idsOf([r]);
        if (!all.every((id) => d.before.state[id] === AyahState.Memorized)) continue;
        const inDay = all.filter((id) => read.has(id));
        if (inDay.length === 0 || inDay.length === all.length) continue;
        if (inDay.some((id) => lateOn(d, id))) continue;
        cuts.push(`day ${d.day} surah ${n}: ${inDay.length}/${all.length}`);
      }
    }
    expect(cuts).toEqual([]);
  });

  test('E10: one surah\'s pieces in a day are read in mushaf order (never later ayahs first)', () => {
    const reversed: string[] = [];
    for (const d of growingDays(45, 140)) {
      const old = d.plan.find((t) => t.kind === 'old');
      if (!old?.pieces) continue;
      const seen = new Map<number, number>();
      for (const p of old.pieces)
        for (const r of p.ranges) {
          const n = surahOfAyah(r.start).n;
          const last = seen.get(n);
          if (last !== undefined && r.start < last) reversed.push(`day ${d.day} surah ${n}: ${r.start} after ${last}`);
          seen.set(n, Math.max(last ?? 0, r.end));
        }
    }
    expect(reversed).toEqual([]);
  });

  test('E11: a passage is never left with a 1–2 ayah tail when finishing it fits the day\'s allowance', () => {
    const tails: string[] = [];
    for (const d of growingDays()) {
      const total = d.plan.reduce((n, t) => n + (t.minutes ?? 0), 0);
      const named = new Set(d.plan.flatMap((t) => idsOf(t.ranges)));
      const old = d.plan.find((t) => t.kind === 'old');
      if (!old) continue;
      for (const r of old.ranges) {
        const p = passageRange(passageOfAyah(r.end));
        const left = idsOf([{ start: r.end + 1, end: p.end }]);
        if (left.length < 1 || left.length > 2 || p.end === r.end) continue;
        if (!left.every((id) => d.before.state[id] === AyahState.Memorized && !named.has(id))) continue;
        // A minute is far more than two ayahs take; the tail fits when the day has that much allowance left.
        if (total + 1 <= d.settings.minutes + dayAllowance(d.settings.minutes)) tails.push(`day ${d.day}: ${r.start}-${r.end} leaves ${left.join(',')}`);
      }
    }
    expect(tails).toEqual([]);
  });

  test('E12: one late passage elsewhere does not switch the day\'s run off whole surahs (not overloaded)', () => {
    // Juz 30 standard and due; one passage of Al-Baqarah long past its deadline; 60 minutes is far more than review needs.
    const late = passageRange(passageOfAyah(S(2, 30)));
    const snapshot = snapshotOf([
      { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 12 },
      { ranges: [late], strength: 0.9, reviewedDaysAgo: 200 },
    ]);
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 60, goal: 'keep' };
    const o = passageOutlook(snapshot, settings, NOW).find((x) => x.passage === passageOfAyah(late.start))!;
    expect(calendarDaysBetween(snapshot.reviewedAt[late.start], NOW)).toBeGreaterThan(deadlineDays(o.tier, o.intervalDays));
    expect(explainPlan(snapshot, settings, NOW, [], NO_AGENDA).trace.old!.whole).toBe(true);
  });

  pinned('E13: resting passages of one surah share one due phase (neighbours come due together)', () => {
    // Juz 29 all settled-strength, every ayah reviewed on the same day: identical histories, one surah's passages apart.
    const snapshot = snapshotOf([{ ranges: [juz(29)], strength: 1, reviewedDaysAgo: 3 }]);
    const outlook = passageOutlook(snapshot, { ...DEFAULT_SETTINGS, minutes: 30, goal: 'keep' }, NOW);
    const apart: string[] = [];
    for (const n of [67, 68, 69, 71, 72, 73, 74, 75]) {
      const r = surahRange(n);
      const days = new Set(outlook.filter((o) => o.range.start >= r.start && o.range.end <= r.end && (o.tier === 'firm' || o.tier === 'settled')).map((o) => o.dueDay));
      if (days.size > 1) apart.push(`${surahs[n - 1].en}: ${[...days].join(', ')}`);
    }
    expect(apart).toEqual([]);
  });

  test('E14: young passages of one surah share one due phase (the recent task has no holes)', () => {
    // Al-Mulk learned over two days, three weeks ago (young): its two passages a day apart in their histories.
    const a = passageRange(passageOfAyah(surahRange(67).start));
    const b = passageRange(passageOfAyah(surahRange(67).end));
    const snapshot = snapshotOf([
      { ranges: [juz(30)], strength: 0.95, reviewedDaysAgo: 4 },
      { ranges: [a], strength: 0.9, reviewedDaysAgo: 2, learnedDaysAgo: 20 },
      { ranges: [b], strength: 0.9, reviewedDaysAgo: 1, learnedDaysAgo: 19 },
    ]);
    const outlook = passageOutlook(snapshot, { ...DEFAULT_SETTINGS, minutes: 30, goal: 'all' }, NOW).filter((o) => o.range.start >= a.start && o.range.end <= b.end);
    expect(outlook.map((o) => o.young)).toEqual([true, true]);
    expect(new Set(outlook.map((o) => o.dueDay)).size).toBe(1);
  });
});

describeLong('shape over a year (Phase 5, LONG)', () => {
  pinned(
    'E15: stretches per old-review task in month 12 are at most 1.25 × month 2 (5 juz at 30 min, mixed)',
    () => {
      const perMonth = new Map<number, { tasks: number; stretches: number }>();
      simulate({
        start: mixedStart(26, 30),
        settings: { ...DEFAULT_SETTINGS, minutes: 30 },
        days: 365,
        pattern: 'mixed',
        onDay: (d) => {
          const old = d.plan.find((t) => t.kind === 'old');
          if (!old) return;
          const m = Math.floor(d.day / 30.5) + 1;
          const e = perMonth.get(m) ?? { tasks: 0, stretches: 0 };
          perMonth.set(m, { tasks: e.tasks + 1, stretches: e.stretches + mergeRanges(old.ranges).length });
        },
      });
      const rate = (m: number) => perMonth.get(m)!.stretches / perMonth.get(m)!.tasks;
      expect(rate(12)).toBeLessThanOrEqual(1.25 * rate(2));
    },
    120_000,
  );
});

describe('retention (Phase 6)', () => {
  // E8 FIXED (PLAN §7.9): a passage mixing weak and held ayahs is surveyed by stretches, each with its own tier. The
  // original pin read the passage's one row (`.find(o => o.passage === P)`), the whole-passage assumption the fix
  // removes; it now reads the row holding the ayah checked (the owner's directive of 2026-12-03, §2, authorises
  // replacing assertions that encode the whole-passage assumption; CLOSURE E8).
  test('E8: the weakest stretch of a passage decides its tier (a third rated Forgot is not hidden by the mean)', () => {
    // 20 juz at 30 minutes; At-Takwir's passage 523: its first third rated Forgot yesterday (0.3), the rest settled (ret.md D3).
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, goal: 'keep', minutes: 30 };
    const P = 523;
    const r = passageRange(P);
    const third = r.start + Math.floor((r.end - r.start) / 3);
    const mixed = snapshotOf([
      { ranges: [...Array.from({ length: 19 }, (_, i) => juz(10 + i)), juz(30)], strength: 0.9, reviewedDaysAgo: 5 },
      { ranges: [{ start: r.start, end: third }], strength: 0.3, reviewedDaysAgo: 1 },
      { ranges: [{ start: third + 1, end: r.end }], strength: 1, reviewedDaysAgo: 1 },
    ]);
    // A third of the passage is at Forgot, far below the repair line: the passage is scheduled at least as repair.
    expect(passageOutlook(mixed, settings, NOW).find((o) => o.range.start <= r.start && r.start <= o.range.end)!.tier).toBe('repair');
  });

  // U4 CONFIRMED (joins E8): a settled passage's tail, reviewed 20 days ago (deadline 60), reads as late the day after
  // its first ten ayahs are rated Forgot: the passage drops to standard (deadline 14) and its age is the tail's.
  // E8's planned rule alone (the weakest stretch decides the tier) would make it repair, shorter still: the fix needs
  // the stale stretch judged by its own history.
  // U4 FIXED with E8: the tail is its own stretch, judged by its own history (the row holding r.end, as for E8).
  test('E8 (U4): rating the head of a settled passage Forgot does not make its untouched tail late the next day', () => {
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, goal: 'keep', minutes: 30 };
    const r = passageRange(523);
    const snap = snapshotOf([{ ranges: [juz(29), juz(30)], strength: 0.9, reviewedDaysAgo: 3 }, { ranges: [r], strength: 1, reviewedDaysAgo: 20 }]);
    const before = passageOutlook(snap, settings, NOW).find((o) => o.passage === 523)!;
    expect(calendarDaysBetween(snap.reviewedAt[r.end], NOW)).toBeLessThanOrEqual(deadlineDays(before.tier, before.intervalDays));
    const head: Task = { id: 'extra-1', kind: 'old', title: 'At-Takwir 1–10', subtitle: '', ranges: [{ start: r.start, end: r.start + 9 }], noor: 80, done: false, unit: 'passage', extra: true };
    const after = recite(snap, NO_AGENDA, settings, head, 'weak').snapshot;
    const tomorrow = NOW + DAY_MS;
    const o = passageOutlook(after, settings, tomorrow).find((x) => x.range.start <= r.end && r.end <= x.range.end)!;
    expect(calendarDaysBetween(after.reviewedAt[r.end], tomorrow)).toBeLessThanOrEqual(deadlineDays(o.tier, o.intervalDays));
  });

  // Fixed (E21, PLAN §7.9): the settling gap is the passage's shortest firm interval (lib/plan `settleGapDays`).
  test(
    'E21: a firm passage reviewed Solid on schedule (at least its interval after the last review) settles',
    () => {
      const settings: PlanSettings = { ...DEFAULT_SETTINGS, goal: 'keep', minutes: 30 };
      const stuck: string[] = [];
      let yesterday: SimDay | null = null;
      simulate({
        start: snapshotOf([{ ranges: [juz(28), juz(29), juz(30)], strength: 0.9, reviewedDaysAgo: 3 }]),
        settings,
        days: 150,
        pattern: 'solid',
        onDay: (d) => {
          const y = yesterday;
          yesterday = d;
          if (!y) return;
          for (const [p, o] of y.outlook) {
            if (o.tier !== 'firm') continue;
            const start = passageRange(p).start;
            if (!y.plan.some((t) => t.kind !== 'new' && covers(t, start))) continue;
            const gap = calendarDaysBetween(y.before.reviewedAt[start], y.time);
            if (gap < o.intervalDays) continue;
            const now = d.outlook.get(p);
            if (now && now.tier === 'firm') stuck.push(`day ${y.day} passage ${p}: gap ${gap} ≥ interval ${o.intervalDays}, still firm`);
          }
        },
      });
      expect(stuck).toEqual([]);
    },
    60_000,
  );
});

describe('time (Phase 3)', () => {
  test('E3: a recitation stamped a year ahead, the clock then corrected: the material comes due within its interval', () => {
    const settings = { ...DEFAULT_SETTINGS, goal: 'keep' as const, minutes: 30 };
    const snap = snapshotOf([{ ranges: [juz(29), juz(30)], strength: 0.9, reviewedDaysAgo: 10 }]);
    const old = buildPlan(snap, settings, NOW).find((t) => t.id === 'old')!;
    const r = applyRecitation({ snapshot: snap, task: old, rating: 'solid', time: NOW + 365 * DAY_MS, startedAt: 0, day: dayKey(NOW), settings, log: [] });
    const id = old.ranges[0].start;
    // Day by day as the store runs it (the walk moving on): the stamped material is reviewed again within its deadline,
    // never held back for the year its stamp lies ahead.
    let first: number | null = null;
    simulate({ start: r.after, settings, days: 60, now: NOW + DAY_MS, pattern: 'solid', onDay: (d) => { if (first === null && d.plan.some((t) => covers(t, id))) first = d.day; } });
    expect(first).not.toBeNull();
    expect(first!).toBeLessThanOrEqual(40 + 7);
  });

  test('E19: the same day planned at 07:00 and at 22:00 gives the same plan', () => {
    // Juz 30 reviewed 43.1 days before 07:00 crosses the repair line during the day (ret.md C2).
    const t0 = new Date(2026, 10, 16, 7).getTime();
    const snapshot = snapshotOf([{ ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 43.1 }, { ranges: [juz(29)], strength: 0.9, reviewedDaysAgo: 5 }], t0);
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, goal: 'keep', minutes: 30 };
    const brief = (time: number) => buildPlan(snapshot, settings, time).map((t) => [t.id, t.ranges]);
    expect(brief(new Date(2026, 10, 16, 22).getTime())).toEqual(brief(t0));
  });
});

describe('names (Phase 1)', () => {
  test('E17: an old review\'s title names its whole coverage, pulled pieces included', () => {
    // Al-Ahzab and Ad-Dukhan memorized; Al-Ahzab 59–73 long unreviewed (late); the walk stands at Ad-Dukhan (ranges.md F3).
    const rows = snapshotOf([
      { ranges: [{ start: surahRange(33).start, end: S(33, 58) }], strength: 0.95, reviewedDaysAgo: 20 },
      { ranges: [{ start: S(33, 59), end: surahRange(33).end }], strength: 0.95, reviewedDaysAgo: 120 },
      { ranges: [surahRange(44)], strength: 0.95, reviewedDaysAgo: 30 },
    ]);
    // 20 minutes: the run divides Al-Ahzab at its passages and its late part is a piece of its own. At 30 (the case as
    // found) the run reads Al-Ahzab whole with its late part joined, one piece, since whole surahs hold on days with late
    // material (E12); its title is checked the same way.
    for (const minutes of [20, 30]) {
      const t = buildPlan(rows, { ...DEFAULT_SETTINGS, minutes }, NOW, { ...NO_AGENDA, walk: surahRange(44).start }).find((x) => x.kind === 'old')!;
      if (minutes === 20) expect(t.pieces!.length).toBeGreaterThan(1);
      // Every stretch it reads is named: a stretch beginning inside a surah has its first ayah's number in the title.
      const unnamed = mergeRanges(t.ranges)
        .map((r) => r.start - surahOfAyah(r.start).start + 1)
        .filter((ayah) => ayah > 1 && !new RegExp(`(^|[^0-9])${ayah}([^0-9]|$)`).test(t.title));
      expect({ minutes, title: t.title, unnamed }).toEqual({ minutes, title: t.title, unnamed: [] });
    }
  });

  test('E18: a relearning task\'s own name never includes the new lines after it (names from structure, not cut at ", then ")', () => {
    // Al-Mulk 1–3 forgotten (relearn), Al-Qari'ah 1–4 tried and forgotten (new lines after it) (ranges.md F1).
    const snapshot = withRows(emptySnapshot(), [
      ...idsOf([{ start: S(67, 1), end: S(67, 3) }]).map((id) => ({ ayah_id: id, state: AyahState.Memorizing, strength: 0.2, last_reviewed_at: NOW - 10 * DAY_MS, memorized_at: 0, updated_at: NOW })),
      ...idsOf([{ start: S(101, 1), end: S(101, 4) }]).map((id) => ({ ayah_id: id, state: AyahState.NotStarted, strength: 0, last_reviewed_at: NOW - DAY_MS, memorized_at: 0, updated_at: NOW })),
    ]);
    const t = buildPlan(snapshot, { ...DEFAULT_SETTINGS, direction: 'start', minutes: 60 }, NOW).find((x) => x.kind === 'new')!;
    expect(t.relearn).toBe(true);
    expect(t.then).toBeDefined();
    expect(mainTitle(t)).not.toContain('Al-Qari');
  });

  test('E26: spanTitle on overlapping input never claims an ayah it was not given (18:4 is not given)', () => {
    const s = surahRange(18).start;
    expect(spanTitle([{ start: s, end: s + 2 }, { start: s + 1, end: s + 1 }, { start: s + 4, end: s + 7 }])).not.toBe('Al-Kahf 1–8');
  });

  test('E26: ayahsCount counts each ayah once on overlapping input', () => {
    expect(ayahsCount([{ start: 1, end: 5 }, { start: 3, end: 7 }])).toBe('7 ayahs');
  });

  test('E26: range normalisation never passes a reversed or out-of-range range through', () => {
    const out = mergeRanges([{ start: 10, end: 5 }, { start: 0, end: 3 }, { start: 6230, end: 6240 }]);
    expect(out.every((r) => r.start >= 1 && r.end <= TOTAL_AYAHS && r.start <= r.end)).toBe(true);
  });
});

describe('cross-feature (Phase 7)', () => {
  test('E24: the forecast gives a reading-only reciter no hifz tasks on any day', () => {
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, goal: 'parts', goalJuz: [29, 30], minutes: 30, hifz: false };
    const s = snapshotOf([{ ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 4 }, { ranges: [juz(29)], strength: 0.7, reviewedDaysAgo: 12 }]);
    const days = forecast(s, settings, NOW, [], 7, NO_AGENDA);
    expect(days.map((d) => d.tasks.length)).toEqual(days.map(() => 0));
  });

  test('E25: one weakness rule: a section Weekly insights counts as needing attention is a weak spot, and the reverse', () => {
    // Al-Mulk recorded 0.70, reviewed yesterday; Juz 30 solid (xf.md K1).
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, goal: 'parts', goalJuz: [29, 30], minutes: 30 };
    const s = snapshotOf([{ ranges: [surahRange(67)], strength: 0.7, reviewedDaysAgo: 1 }, { ranges: [juz(30)], strength: 0.95, reviewedDaysAgo: 2 }]);
    const weak = weakSpots(s, settings, NOW, 20).some((w) => w.surah === 67);
    const attention = retentionNow(passageOutlook(s, settings, NOW, NO_AGENDA), NOW).surahs.find((x) => x.surah === 67)!.health === 'attention';
    expect({ weakSpot: weak, needsAttention: attention }).toEqual({ weakSpot: attention, needsAttention: attention });
  });
});

describe('workload (E45)', () => {
  // The E42 merge's independent review (2026-12-09) found a day's review past the budget on 15 of 12,150 days of the
  // merged engine (40 on pre-E42 d313aca): Juz 'Amma, two and three juz at 5, 8 and 10 minutes, mixed, skips and
  // partial, seeds 0 to 2, 150 days, days with a long ayah left out. Every such day is overloaded, with a late
  // older-review task beside rescue. These two runs hold six of them: Juz 'Amma at 5, partial, seed 2, days 17, 18,
  // 21, 22 and 23; three juz at 10, mixed, seed 2, day 23. Since the weak-stretch survey (E8, 2026-12-09) the two runs
  // reach other days and pass, a shift of trajectory more than a fix: on the six days as they stood (saved below) E8
  // planned four past the budget still (two within it, by its per-stretch rescue and pieces). The cause (sixth review of
  // E8): rescue's share is of the day's older review with the minutes found for late material, so it spent some of them,
  // and the pieces' room (and the run's late minutes) still held all of those minutes, past what rescue left. Capped at
  // `afterRescue`, the six days are within the budget: E45 fixed, its pin a plain test.
  test("E45: a day's review (old, recent and rescue) stays within the budget (Juz 'Amma at 5, three juz at 10)", () => {
    const over: string[] = [];
    const runs: [string, Snapshot, number, Pattern][] = [
      ["Juz 'Amma", mixedStart(30, 30), 5, 'partial'],
      ['three juz', mixedStart(28, 30), 10, 'mixed'],
    ];
    for (const [name, start, minutes, pattern] of runs) {
      simulate(
        {
          start,
          settings: { ...DEFAULT_SETTINGS, minutes, goal: 'all' },
          days: 24,
          pattern,
          onDay: (d) => {
            if (d.plan.some((t) => t.longAyah)) return;
            const review = d.plan.filter((t) => t.kind === 'old' || t.kind === 'recent' || t.kind === 'rescue').reduce((m, t) => m + (t.minutes ?? 0), 0);
            if (review > minutes + 1e-6) over.push(`${name} at ${minutes}, day ${d.day}: review ${review.toFixed(2)} min`);
          },
        },
        2,
      );
    }
    expect(over).toEqual([]);
  });

  // The six days as the engine before E8 (2cf06f8) reached them, saved trajectory-free in
  // `__fixtures__/e45-over-budget.json` with the review it planned on each (the measured residual).
  const fs = jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string }>('fs');
  type Saved = { settings: PlanSettings; time: number; agenda: Agenda; review: number; runs: [number, number, number, number, number, number][] };
  const saved = Object.entries(JSON.parse(fs.readFileSync(`${process.cwd()}/src/lib/__fixtures__/e45-over-budget.json`, 'utf8')) as Record<string, Saved>).map(
    ([name, x]) => {
      const snapshot = emptySnapshot();
      for (const [first, last, state, strength, reviewedAt, memorizedAt] of x.runs)
        for (let id = first; id <= last; id++) {
          snapshot.state[id] = state;
          snapshot.strength[id] = strength;
          snapshot.reviewedAt[id] = reviewedAt;
          snapshot.memorizedAt[id] = memorizedAt;
        }
      return { name, ...x, snapshot };
    },
  );
  const reviewOn = (d: (typeof saved)[number]) =>
    buildPlan(d.snapshot, d.settings, d.time, d.agenda).filter((t) => t.kind === 'old' || t.kind === 'recent' || t.kind === 'rescue').reduce((m, t) => m + (t.minutes ?? 0), 0);
  test('E45: the six saved days, review no more than measured (the pinned residual bounded)', () => {
    expect(saved.map((d) => d.name).sort()).toEqual([
      'juz-amma-5-partial-seed-2-day-17', 'juz-amma-5-partial-seed-2-day-18', 'juz-amma-5-partial-seed-2-day-21',
      'juz-amma-5-partial-seed-2-day-22', 'juz-amma-5-partial-seed-2-day-23', 'three-juz-10-mixed-seed-2-day-23',
    ]);
    for (const d of saved) expect([d.name, reviewOn(d) <= d.review + 1e-9]).toEqual([d.name, true]);
  });
  test("E45: on the six saved days, a day's review stays within the budget", () => {
    expect(saved.filter((d) => reviewOn(d) > d.settings.minutes + 1e-6).map((d) => d.name)).toEqual([]);
  });

  // The sixth independent review of E8 (2026-12-10) found the same on a state of the engine before E8: its config 182
  // (`mixed(28)`, 8 minutes, lighter days of 7 from day 28, mixed, seed 60), day 94, saved trajectory-free in
  // `__fixtures__/rescue-spends-late-minutes.json`. Rescue (3.28) took part of the minutes found for late material and
  // the late pieces still had all of them: review 8.036 of 8 on 12aadbe (older review 3.49 past the 6.73 minutes rescue
  // shared with it).
  const [[repro, day]] = Object.entries(JSON.parse(fs.readFileSync(`${process.cwd()}/src/lib/__fixtures__/rescue-spends-late-minutes.json`, 'utf8')) as Record<string, Saved>);
  test('the review’s day: late pieces beside rescue stay within what rescue left, and review within the budget', () => {
    const snapshot = emptySnapshot();
    for (const [first, last, state, strength, reviewedAt, memorizedAt] of day.runs)
      for (let id = first; id <= last; id++) {
        snapshot.state[id] = state;
        snapshot.strength[id] = strength;
        snapshot.reviewedAt[id] = reviewedAt;
        snapshot.memorizedAt[id] = memorizedAt;
      }
    const { tasks, trace } = explainPlan(snapshot, day.settings, day.time, [], day.agenda);
    const minutesOf = (kind: Task['kind']) => tasks.filter((t) => t.kind === kind).reduce((m, t) => m + (t.minutes ?? 0), 0);
    // The premise: late material paid first, read in pieces beside rescue, none of it from new work's time.
    expect([repro, trace.old!.late, trace.old!.runLimit, trace.old!.spareMinutes]).toEqual(['mixed-28-8-lighter-seed-60-day-94', true, 0, 0]);
    expect(minutesOf('rescue')).toBeGreaterThan(0);
    expect(trace.old!.pulledMinutes).toBeGreaterThan(0);
    expect(minutesOf('old') + minutesOf('rescue')).toBeLessThanOrEqual(trace.old!.limit + 1e-6);
    expect(minutesOf('old') + minutesOf('recent') + minutesOf('rescue')).toBeLessThanOrEqual(day.settings.minutes + 1e-6);
  });

  // The delta review of E8 (2026-12-10) found a day over the budget on E8's own runs: three juz at 8 minutes, partial,
  // seed 10, day 132, saved trajectory-free from 95a3dce in `__fixtures__/e8-first-ayah-pace.json`. The third piece, for
  // a settled stretch (5512-5526), began at the repair stretch before it in its passage (5496-5511). Its room was found
  // for ayah 5496 at the settled stretch's pace, and the walk, which prices a passage's ayahs at the passage's pace, read
  // 5496 alone at that dearer one: review 8.008 of 8. A piece's first ayah is priced as the walk prices it.
  const [[sibling, first]] = Object.entries(JSON.parse(fs.readFileSync(`${process.cwd()}/src/lib/__fixtures__/e8-first-ayah-pace.json`, 'utf8')) as Record<string, Saved>);
  test('a piece beginning at a sibling of another pace: its first ayah priced as the walk prices it, review within the budget', () => {
    const snapshot = emptySnapshot();
    for (const [start, last, state, strength, reviewedAt, memorizedAt] of first.runs)
      for (let id = start; id <= last; id++) {
        snapshot.state[id] = state;
        snapshot.strength[id] = strength;
        snapshot.reviewedAt[id] = reviewedAt;
        snapshot.memorizedAt[id] = memorizedAt;
      }
    // The premise: ayah 5496 heads a repair stretch, a settled stretch after it in its passage; late material paid first.
    const rows = passageOutlook(snapshot, first.settings, first.time, first.agenda).filter((o) => o.passage === passageOfAyah(5496));
    expect(rows.map((o) => [o.range.start, o.range.end, o.tier])).toEqual([
      [5496, 5511, 'repair'],
      [5512, 5526, 'settled'],
    ]);
    const { tasks, trace } = explainPlan(snapshot, first.settings, first.time, [], first.agenda);
    expect([sibling, trace.old!.late]).toEqual(['three-juz-8-partial-seed-10-day-132', true]);
    const minutesOf = (kind: Task['kind']) => tasks.filter((t) => t.kind === kind).reduce((m, t) => m + (t.minutes ?? 0), 0);
    expect(minutesOf('old') + minutesOf('rescue')).toBeLessThanOrEqual(trace.old!.limit + 1e-6);
    expect(minutesOf('old') + minutesOf('recent') + minutesOf('rescue')).toBeLessThanOrEqual(first.settings.minutes + 1e-6);
  });
});

describe("the tail rule's cost (E11, S3)", () => {
  // The E42 merge's independent review (2026-12-09, finding S3): on 16 of 583 days where a piece finished a tail, the
  // same day planned without the rule had more new work, so the tail was paid in part from new work's time, against the
  // owner's terms for the rule (2026-12-08: the ordinary run pays for it). Three such days, saved trajectory-free in
  // `__fixtures__/e11-s3-new-work.json`: first on the merged engine (ba19be4), then again on the weak-stretch engine
  // (E8, 2026-12-09), on which the earlier three finish no tail: three juz at 20, mixed, seed 1, day 99 (new work 7.5
  // minutes, 15 without the rule); two juz at 15, skips, seed 2, day 155 (3.75, 7.5); growing from Juz 'Amma at 30,
  // mixed, seed 0, day 113 (8.57, 17.14). Found by re-planning every day of 210 runs (five starts, budgets 5 to 30,
  // mixed and skips, seeds 0 to 2, 160 days) with and without the rule: 20 such days, the same under both sibling rules.
  const fs = jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string }>('fs');
  type Row = [number, number, number, number, number];
  type Saved = { settings: PlanSettings; time: number; agenda: Agenda; rows: Row[] };
  const days = Object.entries(JSON.parse(fs.readFileSync(`${process.cwd()}/src/lib/__fixtures__/e11-s3-new-work.json`, 'utf8')) as Record<string, Saved>).map(
    ([name, x]) => {
      const snapshot = emptySnapshot();
      for (const [id, state, strength, reviewedAt, memorizedAt] of x.rows) {
        snapshot.state[id] = state;
        snapshot.strength[id] = strength;
        snapshot.reviewedAt[id] = reviewedAt;
        snapshot.memorizedAt[id] = memorizedAt;
      }
      return { name, ...x, snapshot };
    },
  );
  const minutesOf = (tasks: Task[], kinds: string[]) => tasks.filter((t) => kinds.includes(t.kind)).reduce((m, t) => m + (t.minutes ?? 0), 0);

  // The premise, kept plain: on each saved day the rule finishes a tail. When it stops (an engine change moves these
  // days), the pin below says nothing and the days are saved again from a run where the rule acts.
  test('E11 S3: the tail rule finishes a tail on each saved day', () => {
    expect(days.map((d) => d.name).sort()).toEqual(['growing-30-seed-0-day-113', 'three-juz-20-seed-1-day-99', 'two-juz-15-skips-seed-2-day-155']);
    for (const d of days) expect([d.name, explainPlan(d.snapshot, d.settings, d.time, [], d.agenda).trace.old!.tailMinutes > 0]).toEqual([d.name, true]);
  });

  pinned('E11 S3: a tail takes nothing from new work, and the run pays for it (each saved day against itself without the rule)', () => {
    const paid: string[] = [];
    for (const d of days) {
      const withRule = buildPlan(d.snapshot, d.settings, d.time, d.agenda);
      const without = withoutTailRule(() => buildPlan(d.snapshot, d.settings, d.time, d.agenda));
      const [newWith, newWithout] = [minutesOf(withRule, ['new']), minutesOf(without, ['new'])];
      const [reviewWith, reviewWithout] = [minutesOf(withRule, ['old', 'rescue']), minutesOf(without, ['old', 'rescue'])];
      if (newWith < newWithout - 1e-9) paid.push(`${d.name}: new work ${newWith.toFixed(2)} min, ${newWithout.toFixed(2)} without the rule`);
      if (reviewWith > reviewWithout + 1e-9) paid.push(`${d.name}: older review and rescue ${reviewWith.toFixed(2)} min, ${reviewWithout.toFixed(2)} without the rule`);
    }
    expect(paid).toEqual([]);
  });
});

describe("late pieces read from new work's time stay within it", () => {
  // A late passage that does not fit the minutes found for late material is read from new work's time (`spare`), but
  // the walk takes a first ayah past its limit (a piece reads at least one), so with little of that time left the piece
  // passed it and review the budget: perf-identity's "10 juz, 45 min, #34", its eight-day forecast at 2026-11-20, review
  // 45.205 of 45. The day, saved trajectory-free from that forecast in `__fixtures__/late-from-spare.json`; saved again
  // at 2026-11-18 of the same forecast once held bands read apart were a record each (sixth review of E8), where the
  // guard left no late piece on 2026-11-20: on 2026-11-18 without the guard, review 45.022 of 45.
  const fs = jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string }>('fs');
  type Saved = { settings: PlanSettings; time: number; agenda: Agenda; runs: [number, number, number, number, number, number][] };
  const [[name, saved]] = Object.entries(JSON.parse(fs.readFileSync(`${process.cwd()}/src/lib/__fixtures__/late-from-spare.json`, 'utf8')) as Record<string, Saved>);
  const snapshot = emptySnapshot();
  for (const [first, last, state, strength, reviewedAt, memorizedAt] of saved.runs)
    for (let id = first; id <= last; id++) {
      snapshot.state[id] = state;
      snapshot.strength[id] = strength;
      snapshot.reviewedAt[id] = reviewedAt;
      snapshot.memorizedAt[id] = memorizedAt;
    }

  // The premise: late pieces read from new work's time on the saved day, not a lighter one. When an engine change moves
  // the day, the test below says nothing and the day is saved again.
  test('late pieces read from new work’s time on the saved day', () => {
    expect([name, saved.agenda.pause ?? null]).toEqual(['ten-juz-45-forecast-2026-11-18', null]);
    expect(explainPlan(snapshot, saved.settings, saved.time, [], saved.agenda).trace.old!.spareMinutes).toBeGreaterThan(0);
  });

  test("review stays within the day's budget", () => {
    const tasks = buildPlan(snapshot, saved.settings, saved.time, saved.agenda);
    const review = tasks.filter((t) => t.kind === 'old' || t.kind === 'recent' || t.kind === 'rescue').reduce((m, t) => m + (t.minutes ?? 0), 0);
    expect(review).toBeLessThanOrEqual(saved.settings.minutes + 1e-6);
  });
});

describe('late material the run stops short of is read in the minutes left unused (E46)', () => {
  // E46: late material inside the first pass's reach is neither late material to pay first (`pastDue`) nor a pull
  // candidate, since the walk would read it; when rescue and the pieces leave the run too little to read it, it waits,
  // new work is held for it, and the day's minutes go unused. Two days saved trajectory-free in
  // `__fixtures__/e46-unused.json`, from ten juz at 30 (`mixedStart(21, 30)`), mixed, lighter days of 14 from day 40 and
  // 7 from day 100, goals and by heart settled as the reciters' run does; neither is a lighter day. Each names the late
  // passage the run stopped inside:
  // - seed 3, day 91, saved on 2cf06f8 with the lighter-day fix (E50): the run read Qaf 1 to Adh-Dhariyat 18 and left
  //   Adh-Dhariyat 19–23 (passage 455), 38 days since their last review: 24.58 of 30 minutes planned, new work held.
  // - seed 29, day 148, saved on the weak-stretch engine (E8, with E50), where the lighter-days row failed: the run
  //   stopped at Al-Hujurat 6, inside Al-Hujurat 1–10 (passage 450), whose last ayah was 40 days since its review against
  //   a deadline of 39: 21.44 of 30 minutes planned, new work held. On 2cf06f8 with E50 the same state stops at
  //   Al-Hujurat 7: 28.31 of 30, new work held.
  // (E46's own saved days on branch e46, `e46-in-reach.json`, leave no such minutes on either engine: the rule reads
  // nothing there.)
  const saved = savedIn('e46-unused.json');
  const named: Record<string, number> = { 'ten-juz-30-lighter-seed-3-day-91': 455, 'ten-juz-30-lighter-seed-29-day-148': 450 };
  const days = Object.entries(named).map(([name, passage]) => ({ name, passage, ...restored(saved[name]) }));
  type Day = (typeof days)[number];
  // Each late passage's ayahs past the deadline by their own last review, and how many of them today's tasks read.
  const lateRead = (d: Day, tasks: Task[]) =>
    passageOutlook(d.snapshot, d.settings, d.time, d.agenda)
      .filter((o) => (passagePastDeadline(o, d.snapshot, d.time) ?? 0) > 0)
      .map((o) => {
        let late = 0;
        let read = 0;
        for (let id = o.range.start; id <= o.range.end; id++) {
          const at = d.snapshot.reviewedAt[id];
          if (d.snapshot.state[id] !== AyahState.Memorized || !at || daysPastDeadline(o.tier, o.intervalDays, at, d.time) <= 0) continue;
          late++;
          if (tasks.some((t) => covers(t, id))) read++;
        }
        return { passage: o.passage, late, read };
      });

  // The premise: the passage named is past its deadline on an ordinary day. When an engine change moves a day, the test
  // below says nothing for it and the day is saved again.
  test.each(days.map((d) => [d.name, d] as const))('premise (%s): the passage named is past its deadline, not on a lighter day', (_, d) => {
    expect(pausedOn(d.agenda.pause, dayKey(d.time))).toBe(false);
    expect(lateRead(d, buildPlan(d.snapshot, d.settings, d.time, d.agenda)).map((x) => x.passage)).toContain(d.passage);
  });

  test.each(days.map((d) => [d.name, d] as const))('%s: read whole in the minutes left unused, review within the budget, new work not held for it', (_, d) => {
    const tasks = buildPlan(d.snapshot, d.settings, d.time, d.agenda);
    expect(lateRead(d, tasks).filter((x) => x.read < x.late)).toEqual([]);
    const review = tasks.filter((t) => t.kind === 'old' || t.kind === 'recent' || t.kind === 'rescue').reduce((m, t) => m + (t.minutes ?? 0), 0);
    expect(review).toBeLessThanOrEqual(d.settings.minutes + 1e-6);
    expect(tasks.some((t) => t.holdsNew)).toBe(false);
    // No idle minutes while late material waits (the reciters' rule: the day planned to its minutes less the allowance).
    expect(tasks.reduce((m, t) => m + (t.minutes ?? 0), 0)).toBeGreaterThanOrEqual(d.settings.minutes - dayAllowance(d.settings.minutes));
    // One stretch: the rest of the passage is read on from where the run stopped, in the run's piece.
    const { start, end } = passageRange(d.passage);
    expect(tasks.find((t) => t.kind === 'old')!.pieces!.filter((p) => p.ranges.some((r) => r.start <= end && r.end >= start)).length).toBe(1);
  });

  // The fifth review's follow-up A (2026-12-10). Of a passage the run read in part, what follows where the run stopped is
  // judged late on its own ayahs, each by its own last review. Judged by its passage, it was read whenever the passage was
  // late: 4 of 100 such reads held no late ayah and were read as late material, which `fitLimit` never cuts. Two days
  // saved trajectory-free in `__fixtures__/e46-remainder-not-late.json`, from ten juz at 30 with the same lighter days (no
  // goals), where the rule read such a rest; neither is a lighter day. Found again on the engine surveying by stretches (E8
  // on E12, 2026-12-10), where the first two left the rule nothing (Al-Hashr's late stretch read whole, Sad 27–40 not
  // late): each new day fails under this rule's mutation (the rest judged by its passage) and under Fix 4's (new work held
  // for a late passage not read whole), below.
  // - seed 3, day 124: the run read Ar-Rum 11–15 (3420–3424, the first a day past its deadline), the rule Ar-Rum 16–19
  //   (3425–3428), at their deadline and not past it;
  // - seed 41, day 122: the run read Al-Jinn 1–16 (5448–5463, 1–15 a day past their deadline of 60 days), the rule Al-Jinn
  //   17–19 (5464–5466), at it.
  const rests = savedIn('e46-remainder-not-late.json');
  const restOf: Record<string, [number, number]> = { 'ten-juz-30-lighter-seed-3-day-124': [350, 3425], 'ten-juz-30-lighter-seed-41-day-122': [506, 5464] };
  const restDays = Object.entries(restOf).map(([name, [passage, from]]) => ({ name, passage, from, ...restored(rests[name]) }));
  test.each(restDays.map((d) => [d.name, d] as const))('premise (%s): the passage is late, the run reads it in part, and none of what follows is late', (_, d) => {
    expect(pausedOn(d.agenda.pause, dayKey(d.time))).toBe(false);
    const o = passageOutlook(d.snapshot, d.settings, d.time, d.agenda).find((x) => x.passage === d.passage)!;
    expect(passagePastDeadline(o, d.snapshot, d.time)).toBeGreaterThan(0);
    expect(covers(buildPlan(d.snapshot, d.settings, d.time, d.agenda).find((t) => t.kind === 'old')!, d.from - 1)).toBe(true);
    for (let id = d.from; id <= passageRange(d.passage).end; id++) {
      expect(d.snapshot.state[id]).toBe(AyahState.Memorized);
      expect(daysPastDeadline(o.tier, o.intervalDays, d.snapshot.reviewedAt[id], d.time)).toBeLessThanOrEqual(0);
    }
  });
  test.each(restDays.map((d) => [d.name, d] as const))("%s: what follows the run's stop waits", (_, d) => {
    const tasks = buildPlan(d.snapshot, d.settings, d.time, d.agenda);
    for (let id = d.from; id <= passageRange(d.passage).end; id++) expect([id, tasks.filter((t) => covers(t, id)).map((t) => t.kind)]).toEqual([id, []]);
  });
  // New work is held for late ayahs left unread, not for a late passage read in part (sixth review, 2026-12-10): on both
  // days every late ayah is read, and judged by the passage, the one the run read in part held new work (Today: "New
  // waits"; Why: "Wait until review is caught up").
  test.each(restDays.map((d) => [d.name, d] as const))('%s: every late ayah is read, and new work is not held', (_, d) => {
    const tasks = buildPlan(d.snapshot, d.settings, d.time, d.agenda);
    expect(lateRead(d, tasks).filter((x) => x.read < x.late)).toEqual([]);
    expect(tasks.filter((t) => t.holdsNew).map((t) => t.kind)).toEqual([]);
  });
  // A rest so read keeps its own reason in the piece (`joined`: read as late material), and its passage the round's: the
  // rule's reason in place of the round's made Why say "Brought forward: it needs repair" of Adh-Dhariyat 1–23 on seed 3,
  // day 91, though the round read 18 of its 23 ayahs (the rule read Adh-Dhariyat 19–23).
  test("ten-juz-30-lighter-seed-3-day-91: the passage keeps the round's reason, and the rest its own in the piece", () => {
    const d = days.find((x) => x.name === 'ten-juz-30-lighter-seed-3-day-91')!;
    const old = buildPlan(d.snapshot, d.settings, d.time, d.agenda).find((t) => t.kind === 'old')!;
    const { start, end } = passageRange(d.passage);
    const run = old.pieces!.find((p) => p.role === 'run')!;
    expect(run.joined?.filter((j) => j.ranges.some((r) => r.start <= end && r.end >= start)).map((j) => [j.role, j.ranges])).toEqual([['overdue', [{ start: 4694, end: 4698 }]]]);
    const why = whyOf(old, d.snapshot, d.settings, d.time, [], d.agenda);
    const row = why.kind === 'old' ? why.passages.find((p) => p.passage === d.passage) : undefined;
    expect(row && rowReason(row, 'old')).toBe('Next in your review round');
  });
});

describe("a rescue of a passage the run reads on in is read in the run's piece (E51)", () => {
  // E51 (the fifth review, 2026-12-10; on 2cf06f8 too): passage by passage, the run read on through the passage a rescue
  // took part of, so the passage was read in pieces around the rescue, against "no passage is in two pieces in a day"
  // (by whole surahs the run ends at it); three of 54,000 days of the review's grid. Ending the run at the rescued passage
  // (bf59a4a) kept the passage whole but left the minutes after it unused while late material waited (the sixth review:
  // 43 of the day's 674 late ayahs read in place of 63, 3.56 minutes of 5 in place of 4.99): the run reads on, and the
  // rescue is read in its piece. The review's day (Juz 26 to 30, seed 4, day 146) left the rule nothing to judge on the
  // engine surveying by stretches (E8 on E12, 2026-12-10); found again in the same family and saved trajectory-free in
  // `__fixtures__/e51-rescue-in-run.json` (Juz 21 to 30 at full strength, `spread(21, 30, 1, 56)`, 5 minutes, every day,
  // keep, partial, seed 0; day 159): the walk stands at Al-Infitar 13 and the rescue reads Al-Inshiqaq 1–5 (5885–5889),
  // a passage of 25 ayahs. With the rescue a piece of its own the run read on to Al-Inshiqaq 17 around it, the passage in
  // two pieces, and 65 of the day's 1,475 late ayahs; ending the run at it (bf59a4a) read 53, on 3.63 minutes of 5.
  const d = restored(savedIn('e51-rescue-in-run.json')['spread-21-30-5-min-every-day-keep-partial-seed-0-day-159']);
  const rescuedIn = surahRange(84);
  const rescued = (tasks: Task[]) => [
    ...tasks.filter((t) => t.kind === 'rescue').flatMap((t) => t.ranges),
    ...(tasks.find((t) => t.kind === 'old')?.pieces ?? []).flatMap((p) => (p.joined ?? []).filter((j) => j.role === 'rescue').flatMap((j) => j.ranges)),
  ];
  // Each passage read today in more than one piece: old review's pieces and a rescue of its own.
  const inPieces = (tasks: Task[]) => {
    const count = new Map<number, number>();
    const pieces = [...(tasks.find((t) => t.kind === 'old')?.pieces ?? []).map((p) => p.ranges), ...tasks.filter((t) => t.kind === 'rescue').map((t) => t.ranges)];
    for (const ranges of pieces) for (const p of new Set(idsOf(ranges).map(passageOfAyah))) count.set(p, (count.get(p) ?? 0) + 1);
    return [...count].filter(([, n]) => n > 1).map(([p]) => p);
  };
  test('premise: the rescue reads Al-Inshiqaq 1–5, the walk stands before Al-Inshiqaq, and the rest of it waits', () => {
    const tasks = buildPlan(d.snapshot, d.settings, d.time, d.agenda);
    expect(rescued(tasks)).toEqual([{ start: rescuedIn.start, end: rescuedIn.start + 4 }]);
    expect(passageRange(passageOfAyah(rescuedIn.start))).toEqual(rescuedIn);
    expect(d.agenda.walk).toBe(S(82, 13));
    expect(d.snapshot.state[rescuedIn.start + 5]).toBe(AyahState.Memorized);
  });
  test('every passage is in one piece of the day', () => {
    expect(inPieces(buildPlan(d.snapshot, d.settings, d.time, d.agenda))).toEqual([]);
  });
  // The day's late ayahs (memorized, past their deadline: the review's measure) and those of them review reads today.
  const lateRead = (tasks: Task[]) => {
    const read = new Set(idsOf(tasks.filter((t) => t.kind !== 'new').flatMap((t) => t.ranges)));
    const mask = asideMask(d.agenda, d.time);
    let total = 0;
    let inPlan = 0;
    for (const o of passageOutlook(d.snapshot, d.settings, d.time, d.agenda)) {
      if (o.tier === 'recent' || o.byHeart) continue;
      for (const id of idsOf([o.range])) {
        const at = d.snapshot.reviewedAt[id];
        if (d.snapshot.state[id] !== AyahState.Memorized || mask[id] || !at || daysPastDeadline(o.tier, o.intervalDays, at, d.time) <= 0) continue;
        total++;
        if (read.has(id)) inPlan++;
      }
    }
    return { total, read: inPlan };
  };
  test("the run reads on past the rescue, which joins its piece: late material read as before bf59a4a, review within the budget", () => {
    const tasks = buildPlan(d.snapshot, d.settings, d.time, d.agenda);
    const old = tasks.find((t) => t.kind === 'old')!;
    const run = old.pieces!.find((p) => p.role === 'run')!;
    expect(run.joined?.filter((j) => j.role === 'rescue').map((j) => j.ranges)).toEqual([[{ start: rescuedIn.start, end: rescuedIn.start + 4 }]]);
    expect(run.ranges.some((r) => r.start <= rescuedIn.start + 5 && rescuedIn.start + 5 <= r.end)).toBe(true);
    expect(lateRead(tasks)).toEqual({ total: 1475, read: expect.any(Number) });
    // What the run reading on read with the rescue a piece of its own (measured on this day, the fold reverted).
    expect(lateRead(tasks).read).toBeGreaterThanOrEqual(65);
    expect(tasks.filter((t) => t.kind !== 'new').reduce((m, t) => m + (t.minutes ?? 0), 0)).toBeLessThanOrEqual(d.settings.minutes + 1e-9);
  });
});

describe("E12's choice counts what E46 reads after each run (sixth review, finding 1)", () => {
  // The sixth independent review (2026-12-10): E12 chose whole surahs when the late passages the run and the second pull
  // pass read were at least those passage by passage would, not counting what E46 reads after the run. The review's day
  // (`genCase(115)`, day 28) is refused first by the allowance (finding 3), so it no longer bore on this rule. The case
  // left: whole surahs spending no more of the allowance, yet more of the budget's own minutes, so that E46 has too few.
  // Built by hand, one record per passage (so the survey by stretches reads it as the passage survey does: the same plans
  // on 3b101c5 and with E8): passage by passage the run reads Al-Ma'idah 109 to Al-An'am 30 and E46 then reads Yusuf
  // 30–35, 109 days past its deadline (23.2 of 25 minutes); by whole surahs the run also read Al-An'am 31–41, settled and
  // not due, within its limit, and left E46 too few minutes, so Yusuf 30–35 waited, new work was held and 22.58 minutes
  // were planned.
  const part = (n: number, from: number, to: number, strength: number, reviewedDaysAgo: number) => ({ ranges: [{ start: S(n, from), end: S(n, to) }], strength, reviewedDaysAgo });
  const snapshot = snapshotOf([
    part(5, 109, 115, 0.6, 81),
    part(5, 116, 120, 0.6, 4),
    part(6, 1, 10, 0.8, 40),
    part(6, 11, 20, 0.9, 64),
    part(6, 21, 30, 0.6, 29),
    part(6, 31, 41, 1, 20),
    part(12, 30, 35, 0.5, 120),
    part(39, 53, 63, 0.5, 54),
  ]);
  const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 25, speed: { ...DEFAULT_SETTINGS.speed, review: 1.06 } };
  const agenda: Agenda = { ...NO_AGENDA, walk: S(6, 1) };
  const late = { start: S(12, 30), end: S(12, 35) };
  const resting = { start: S(6, 31), end: S(6, 41) };
  test("premise: Yusuf 30–35 is one passage past its deadline, Al-An'am 31–41 one not due, and the walk stands at Al-An'am 1", () => {
    expect(passageRange(passageOfAyah(late.start))).toEqual(late);
    expect(passageRange(passageOfAyah(resting.start))).toEqual(resting);
    const outlook = passageOutlook(snapshot, settings, NOW, agenda);
    const o = outlook.find((x) => x.passage === passageOfAyah(late.start))!;
    const oldest = Math.min(...idsOf([late]).map((id) => snapshot.reviewedAt[id]));
    expect(daysPastDeadline(o.tier, o.intervalDays, oldest, NOW)).toBe(109);
    expect(isDueOn(outlook.find((x) => x.passage === passageOfAyah(resting.start))!.dueDay, NOW)).toBe(false);
    expect(agenda.walk).toBe(S(6, 1));
  });
  test('the late passage is read after the run passage by passage, and new work is not held', () => {
    const { tasks, trace } = explainPlan(snapshot, settings, NOW, [], agenda);
    const old = tasks.find((t) => t.kind === 'old')!;
    expect(old.ranges.some((r) => r.start <= late.start && late.end <= r.end)).toBe(true);
    expect(old.holdsNew).toBeUndefined();
    expect(trace.old!.whole).toBe(false);
  });
});

describe('on a day with late material, whole surahs spend no more of the allowance than passage by passage (sixth review, finding 3)', () => {
  // The sixth independent review (2026-12-10): on a day with late material E12 chose whole surahs whose run read past
  // its limit, on the day's allowance, passages not due, and that allowance is new work's (`surahOver`): relearning was
  // dropped on 3 days of the review's grid. On the engine surveying by stretches (E8 on E12, 2026-12-10) the review's
  // day (`genCase(154)`, day 87) plans no relearning by either run (older review 4.67 minutes, all in pieces pulled
  // forward, and rescue 3.6), so the rule has nothing to judge there. Found again in the same family and saved
  // trajectory-free in `__fixtures__/e12-allowance.json` (a generated inventory, testing-gen `genCase(4)`, medium, its
  // 30 minutes set to 10, simulated at seed 4 with the partial pattern; day 71): passage by passage the run reads Yusuf
  // 101 alone, the one stretch of Yusuf 94–104 due (0.19 minutes), and Al-Bayyinah 4–6 is relearned (7.5 minutes); by
  // whole surahs the run read Yusuf 96–111 on 3 minutes of the allowance, Yusuf 105–111 settled and not due among them,
  // and relearning lost Al-Bayyinah 6 (5 minutes).
  const d = restored(savedIn('e12-allowance.json')['gen-4-medium-10-min-day-71']);
  const notDue = { start: S(12, 105), end: S(12, 111) };
  const reads = (t: Task, r: { start: number; end: number }) => t.ranges.some((x) => x.start <= r.end && x.end >= r.start);
  test('premise: material is past its deadline, Al-Bayyinah 4–6 is being relearned, and Yusuf 105–111 is not due', () => {
    const outlook = passageOutlook(d.snapshot, d.settings, d.time, d.agenda);
    expect(outlook.some((o) => (passagePastDeadline(o, d.snapshot, d.time) ?? 0) > 0)).toBe(true);
    for (let a = 4; a <= 6; a++) expect([d.snapshot.state[S(98, a)], d.snapshot.strength[S(98, a)]]).toEqual([AyahState.Memorizing, expect.any(Number)]);
    const o = outlook.find((x) => x.passage === passageOfAyah(notDue.start))!;
    expect(o.range.start <= notDue.start && notDue.end <= o.range.end).toBe(true);
    expect(isDueOn(o.dueDay, d.time)).toBe(false);
  });
  test('Al-Bayyinah 4–6 is relearned, and review reads nothing not due on the allowance', () => {
    const { tasks, trace } = explainPlan(d.snapshot, d.settings, d.time, [], d.agenda);
    expect(tasks.find((t) => t.kind === 'new' && t.relearn)?.ranges).toEqual([{ start: S(98, 4), end: S(98, 6) }]);
    expect(tasks.filter((t) => t.kind !== 'new' && reads(t, notDue)).map((t) => t.kind)).toEqual([]);
    expect(trace.old!.whole).toBe(false);
  });
});

describe('a piece pulled forward finishes its due passage when the day has the minutes (E52)', () => {
  // E52 (2026-12-10, found measuring E8's J15 residual; open, the rule not designed yet): a piece pulled forward stops
  // inside a due passage at its own room (its share of older review; a room under one ayah reads the first ayah alone;
  // no tail allowance while repair or past-due minutes are held), and E46 never finishes a passage pulled today, so the
  // rest of the passage waits while older review and the day leave minutes unused. After the fix: the piece reads its
  // passage's due remainder that day, within the budget. Evidence: J15, seeds 1-10, owed remainders left with the
  // minutes to read them in 84 of 489 cases on 6b410ee and 71 of 471 on 3b101c5 (pre-existing, not E8's). Saved
  // trajectory-free in `__fixtures__/e52-pulled-remainder.json` (J15 at 15 minutes, seed 2, day 30; the same plan on
  // 3b101c5): old review is the day's only task; its piece reads Al-Saff 10 alone of Al-Saff 10–14, repair and 40 days
  // past due; Al-Saff 11–14 cost 1.33 minutes at the walk's price, and older review and the day each leave 2.18 unused.
  const d = restored(savedIn('e52-pulled-remainder.json')['j15-seed-2-day-30']);
  const passage = { start: S(61, 10), end: S(61, 14) };
  test('premise: old review alone, its piece reads Al-Saff 10 of a repair passage past due, and the day leaves minutes', () => {
    expect(passageRange(passageOfAyah(passage.start))).toEqual(passage);
    const { tasks } = explainPlan(d.snapshot, d.settings, d.time, [], d.agenda);
    expect(tasks.map((t) => t.kind)).toEqual(['old']);
    expect(tasks[0].ranges).toContainEqual({ start: S(61, 10), end: S(61, 10) });
    for (let id = S(61, 11); id <= passage.end; id++) expect(covers(tasks[0], id)).toBe(false);
    const o = passageOutlook(d.snapshot, d.settings, d.time, d.agenda).find((x) => x.range.start <= passage.start && passage.start <= x.range.end)!;
    expect([o.tier, o.dueDay, calendarDaysBetween(o.dueAt, d.time)]).toEqual(['repair', '2026-11-06', 40]);
    expect(d.settings.minutes - (tasks[0].minutes ?? 0)).toBeGreaterThan(2.1);
  });
  pinned('the piece reads Al-Saff 11–14 too, within the budget', () => {
    const { tasks } = explainPlan(d.snapshot, d.settings, d.time, [], d.agenda);
    const old = tasks.find((t) => t.kind === 'old')!;
    for (let id = passage.start; id <= passage.end; id++) expect(covers(old, id)).toBe(true);
    expect(tasks.reduce((m, t) => m + (t.minutes ?? 0), 0)).toBeLessThanOrEqual(d.settings.minutes + 1e-9);
  });
});

describe('a run that comes round to where it began has read a full lap (sixth review, finding 5)', () => {
  // The sixth independent review (2026-12-10): E12's choice measured how far each run got round as the distance from
  // where it began to where it stopped, so a run passage by passage that came round to where it began read as having gone
  // nowhere, and whole surahs, which stopped short of it, were taken. One day saved trajectory-free in
  // `__fixtures__/e12-full-lap.json` (a generated inventory, testing-gen `genCase(350)`, mixed, 20 minutes, simulated at
  // seed 49; day 1): passage by passage the run reads round from Ar-Rum 28 to Ar-Rum 27, Ar-Rum 11–27 (in repair, due in
  // two days) last; by whole surahs it stopped at Al-Mu'minun 105, and Ar-Rum 11–27 waited.
  const d = restored(savedIn('e12-full-lap.json')['gen-350-mixed-20-min-day-1']);
  const waited = { start: S(30, 11), end: S(30, 27) };
  test('premise: the walk stands at Ar-Rum 28, Ar-Rum 11–27 is two passages in repair, and material is past its deadline', () => {
    expect(d.agenda.walk).toBe(S(30, 28));
    const outlook = passageOutlook(d.snapshot, d.settings, d.time, d.agenda);
    expect(outlook.filter((o) => o.range.start >= waited.start && o.range.end <= waited.end).map((o) => [o.range.end - o.range.start + 1, o.tier])).toEqual([
      [9, 'repair'],
      [8, 'repair'],
    ]);
    expect(outlook.some((o) => (passagePastDeadline(o, d.snapshot, d.time) ?? 0) > 0)).toBe(true);
  });
  test('the run is passage by passage, round the full lap: Ar-Rum 11–27 is read', () => {
    const { tasks, trace } = explainPlan(d.snapshot, d.settings, d.time, [], d.agenda);
    expect(trace.old!.whole).toBe(false);
    expect(tasks.find((t) => t.kind === 'old')!.ranges.some((r) => r.start <= waited.start && waited.end <= r.end)).toBe(true);
  });
});
