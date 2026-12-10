/**
 * Old review by whole surahs (plan.ts `walkWhole`, owner 2026-12-02): "why are we breaking up two surahs like
 * this? why would we not just do all of Al-Mulk in the review?" What these keep: a surah the run enters is read
 * through (its resting and lately recited passages with it); the day ends at a surah's end when the allowance
 * or the stop rule allows; a long surah is divided only at its passages and goes on the next day from where it
 * stopped; no stretch comes back day after day; everything memorized keeps being reviewed.
 */
import { juzRange, passageOfAyah, passageRange, surahOfAyah, surahRange, TOTAL_AYAHS } from '@/data/quran';
import { type Agenda, buildPlan, dayAllowance, DEFAULT_SETTINGS, deadlineDays, explainPlan, NO_AGENDA, type PlanSettings, type Task } from '@/lib/plan';
import { type Snapshot } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween } from '@/lib/strength';
import { NOW, type Part, snapshotOf } from '@/lib/testing';
import { asideMask, describeLong, mixedStart, type Pattern, type SimDay, simulate, spread } from '@/lib/testing-sim';

const MULK = surahRange(67);
const QALAM = surahRange(68);
/** Al-Mulk's two passages: 1–14 and 15–30. */
const MULK_2 = passageRange(passageOfAyah(MULK.start) + 1);
const KEEP: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 10, goal: 'keep' };

const oldOf = (plan: Task[]) => plan.find((t) => t.kind === 'old');
const idsOf = (ranges: { start: number; end: number }[]) => ranges.flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, i) => start + i));
const reads = (task: Task | undefined, range: { start: number; end: number }) => !!task && idsOf(task.ranges).some((id) => id >= range.start && id <= range.end);
const readsAll = (task: Task | undefined, range: { start: number; end: number }) => {
  if (!task) return false;
  const ids = new Set(idsOf(task.ranges));
  for (let id = range.start; id <= range.end; id++) if (!ids.has(id)) return false;
  return true;
};

/** The owner's case: Al-Mulk's halves last read on different days, Al-Qalam due, the walk at Al-Mulk 1, the rest of Juz 29 recited lately. */
function owners(mulkFirst: number, mulkSecond: number, qalam: number, strength = 0.95): { snapshot: Snapshot; agenda: Agenda } {
  const parts: Part[] = [
    { ranges: [{ start: MULK.start, end: MULK_2.start - 1 }], strength, reviewedDaysAgo: mulkFirst },
    { ranges: [MULK_2], strength, reviewedDaysAgo: mulkSecond },
    { ranges: [QALAM], strength: 0.9, reviewedDaysAgo: qalam },
    { ranges: [{ start: QALAM.end + 1, end: juzRange(29).end }], strength: 0.95, reviewedDaysAgo: 2 },
  ];
  return { snapshot: snapshotOf(parts), agenda: { ...NO_AGENDA, walk: MULK.start } };
}

describe('a surah is read whole or not at all', () => {
  it('Al-Mulk 1–14 due, 15–30 recited three days ago: all of Al-Mulk, never half', () => {
    // Standard material (0.9) is always the walk's: Al-Mulk 1–14 is owed, so the run reads the surah through.
    const { snapshot, agenda } = owners(9, 3, 4, 0.9);
    const old = oldOf(buildPlan(snapshot, KEEP, NOW, agenda));
    expect(readsAll(old, MULK)).toBe(true);
  });

  it('Al-Mulk resting at firm and not due, Al-Qalam due: Al-Qalam whole, Al-Mulk not in half', () => {
    for (const [first, second] of [
      [9, 3],
      [12, 12],
      [9, 9],
    ]) {
      const { snapshot, agenda } = owners(first, second, 4);
      const old = oldOf(buildPlan(snapshot, KEEP, NOW, agenda));
      expect(readsAll(old, QALAM)).toBe(true);
      expect(reads(old, MULK) ? readsAll(old, MULK) : true).toBe(true);
    }
  });

  it('the day ends at a surah’s end within the allowance: Al-Mulk to Al-Ma’arij, not Al-Ma’arij 28', () => {
    // A few juz solid: the run used to end inside Al-Ma'arij; the allowance finishes it.
    const snapshot = snapshotOf([{ ranges: [juzRange(29), juzRange(30)], strength: 0.9, reviewedDaysAgo: 8 }]);
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30, goal: 'keep' };
    const plan = buildPlan(snapshot, settings, NOW, { ...NO_AGENDA, walk: MULK.start });
    const old = oldOf(plan)!;
    const { trace } = explainPlan(snapshot, settings, NOW, [], { ...NO_AGENDA, walk: MULK.start });
    expect(trace.old!.whole).toBe(true);
    const last = old.ranges[old.ranges.length - 1].end;
    expect(surahRange(surahOfAyah(last).n).end).toBe(last);
    expect(old.minutes!).toBeLessThanOrEqual(trace.old!.limit + dayAllowance(settings.minutes) + 1e-9);
    expect(plan.reduce((m, t) => m + (t.minutes ?? 0), 0)).toBeLessThanOrEqual(settings.minutes + dayAllowance(settings.minutes) + 1e-9);
  });

  it('a long surah is divided only at its passages and goes on from there the next day', () => {
    // Al-Baqarah alone, all of it due, ten minutes a day.
    const snapshot = snapshotOf([{ ranges: [surahRange(2)], strength: 0.9, reviewedDaysAgo: 8 }]);
    const settings: PlanSettings = { ...KEEP, minutes: 10 };
    const plan = buildPlan(snapshot, settings, NOW, { ...NO_AGENDA, walk: surahRange(2).start });
    expect(explainPlan(snapshot, settings, NOW, [], { ...NO_AGENDA, walk: surahRange(2).start }).trace.old!.whole).toBe(true);
    const old = oldOf(plan)!;
    const end = old.ranges[old.ranges.length - 1].end;
    expect(passageRange(passageOfAyah(end)).end).toBe(end);
    expect(old.resume).toBe(end + 1);
    // The next day goes on from there.
    const next = oldOf(buildPlan(snapshot, settings, NOW, { ...NO_AGENDA, walk: old.resume! }))!;
    expect(next.ranges[0].start).toBe(end + 1);
  });
});

/** Per day of a run: how the old review's run begins and ends, and whether a stretch came back. */
function watch(start: () => Snapshot, settings: PlanSettings, pattern: Pattern, days: number) {
  const problems: string[] = [];
  let wholeDays = 0;
  let surahEnds = 0;
  let ends = 0;
  const lastReviewed = new Map<number, number>();
  const recent: string[] = [];
  let recentDay = -1;
  let maxGapOver = -Infinity;
  const problem = (d: SimDay, text: string) => {
    if (problems.length < 8) problems.push(`day ${d.day}: ${text}`);
  };
  simulate({
    start: start(),
    settings,
    days,
    pattern,
    onDay: (d) => {
      const old = oldOf(d.plan);
      const run = old?.pieces?.find((p) => p.role === 'run');
      const { trace } = explainPlan(d.before, d.settings, d.time, [], d.agenda);
      const mask = asideMask(d.agenda, d.time);
      // Old review's own: memorized, not set aside or by heart, not recent or young (the recent task's).
      const memorizedOld = (id: number) => {
        if (id < 1 || id > TOTAL_AYAHS || d.before.state[id] !== AyahState.Memorized || mask[id]) return false;
        const o = d.at(id);
        return !!o && o.tier !== 'recent' && !o.young;
      };
      if (run && trace.old?.whole) {
        wholeDays++;
        // The walk's own part of the run: what was pulled forward and joined to it is its own piece (`joined`).
        const joined = new Set(idsOf((run.joined ?? []).flatMap((j) => j.ranges)));
        const own: { start: number; end: number }[] = [];
        for (const id of idsOf(run.ranges)) {
          if (joined.has(id)) continue;
          const last = own[own.length - 1];
          if (last && last.end === id - 1) last.end = id;
          else own.push({ start: id, end: id });
        }
        if (!own.length) return;
        // Inside a surah only at a passage's end, unless the day's first passage is longer than the day and its allowance.
        const last = own[own.length - 1].end;
        const surahEnd = surahRange(surahOfAyah(last).n).end;
        ends++;
        if (last === surahEnd || !memorizedOld(last + 1)) surahEnds++;
        else if (passageRange(passageOfAyah(last)).end !== last && !(own.length === 1 && passageOfAyah(own[0].start) === passageOfAyah(last))) problem(d, `run ends inside a passage at ${last}`);
        // Inside the run, a surah is never left in part for the next one: the run passes on from a surah only at its
        // end (what is left of it is read elsewhere today, or not memorized, or set aside).
        for (const r of own.slice(0, -1)) {
          const s = surahOfAyah(r.end).n;
          const end = surahRange(s).end;
          if (r.end === end || !memorizedOld(r.end + 1)) continue;
          const elsewhere = joined.has(r.end + 1) || d.plan.some((t) => idsOf(t.kind === 'old' ? t.pieces!.filter((p) => p !== run).flatMap((p) => p.ranges) : t.ranges).includes(r.end + 1));
          if (!elsewhere) problem(d, `surah ${s} left at ${r.end} inside the run`);
        }
        // No stretch comes back day after day (an earlier attempt read Al-Qalam 34–52 every day).
        const key = JSON.stringify(own);
        // (Material rated below Solid yesterday is due again soon: repair comes back by its own short interval.)
        const repair = own.some((r) => d.rows.some((o) => o.passage === passageOfAyah(r.start) && o.tier === 'repair' && o.range.start <= r.end && r.start <= o.range.end));
        if (recent[recent.length - 1] === key && recentDay === d.day - 1 && !repair) problem(d, `the same run as the day before: ${old!.title}`);
        recent.push(key);
        // A day whose old review was skipped is planned again the next day, as it should be: not counted.
        recentDay = d.skipped.some((t) => t.kind === 'old') ? -1 : d.day;
      }
      // Coverage: from day 60, no memorized ayah waits longer than the longest deadline (settled: 60) and a week.
      for (let id = 1; id <= TOTAL_AYAHS; id++) {
        if (!memorizedOld(id) || !d.before.reviewedAt[id]) continue;
        lastReviewed.set(id, d.before.reviewedAt[id]);
        if (d.day >= 60) maxGapOver = Math.max(maxGapOver, calendarDaysBetween(d.before.reviewedAt[id], d.time) - deadlineDays('settled'));
      }
    },
  });
  return { problems, wholeDays, surahEnds, ends, maxGapOver };
}

describe('over a run of the plan', () => {
  it('three juz at 20 minutes for 150 days, mixed: whole surahs, no stretch twice, everything reviewed', () => {
    const r = watch(() => spread(28, 30, 0.9, 10), { ...DEFAULT_SETTINGS, minutes: 20 }, 'mixed', 150);
    expect(r.problems).toEqual([]);
    expect(r.wholeDays).toBeGreaterThan(60);
    expect(r.surahEnds / r.ends).toBeGreaterThan(0.8);
    expect(r.maxGapOver).toBeLessThanOrEqual(7);
  });
});

describeLong('whole surahs over a year', () => {
  const RECITERS: Record<string, () => Snapshot> = {
    nothing: () => snapshotOf([]),
    'three juz': () => spread(28, 30, 0.9, 10),
    'ten juz': () => mixedStart(21, 30),
    'surahs 2 and 3': () => snapshotOf([{ ranges: [surahRange(2), surahRange(3)], strength: 0.9, reviewedDaysAgo: 5 }]),
  };
  const cases: [string, number, Pattern][] = [];
  for (const name of Object.keys(RECITERS)) for (const minutes of [10, 20, 45]) for (const pattern of ['solid', 'mixed', 'skips'] as Pattern[]) cases.push([name, minutes, pattern]);
  const figures: string[] = [];
  afterAll(() => console.log(`Whole-surah runs ending at a surah's end:\n${figures.join('\n')}`));
  it.each(cases)('%s at %i minutes, %s: whole surahs, no stretch twice, everything reviewed', (name, minutes, pattern) => {
    const goal = name === 'surahs 2 and 3' ? 'keep' : 'all';
    const r = watch(RECITERS[name], { ...DEFAULT_SETTINGS, minutes, goal }, pattern, 365);
    figures.push(`${name} at ${minutes}, ${pattern}: ${r.surahEnds} of ${r.ends} whole-surah days end at a surah's end; most days past 60 unreviewed ${r.maxGapOver}`);
    expect(r.problems).toEqual([]);
    // Everything reviewed within the longest deadline and a week, where the passage-by-passage walk managed it: with
    // a quarter of tasks skipped, or ten juz on ten minutes (overloaded, so whole surahs are mostly off), it did not
    // either (measured on it: ten juz at 10 minutes 11, 13 and 36 days past; at 20 skipping 12; surahs 2 and 3 at 10
    // skipping 14), and the figures above are what to compare.
    if (pattern !== 'skips' && !(name === 'ten juz' && minutes === 10)) expect(r.maxGapOver).toBeLessThanOrEqual(7);
  });
});
