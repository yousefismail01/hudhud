/**
 * The focus dial (lib/focus), "Today only", "Do more" and guidance beside material known by heart
 * (lib/heart). The rules:
 * - By heart stays out of ordinary review under every focus, during a phased-in cycle, and from every
 *   safeguard that pulls material forward; only its yearly check reads it.
 * - The yearly check arrives on its day under every focus, and paying due repair first ("New first")
 *   does not push it out: the check is paid from the day's ordinary older review, the repair on top.
 * - A check is not floor material: on an "Only new today" day it waits, due, for tomorrow.
 * - "More review" never picks by-heart material other than a check that is due.
 * - Guidance does not count by-heart material as slipping.
 */
import { juzRange, passageOfAyah, surahRange } from '@/data/quran';
import { setTodayOnly, settleAgenda } from '@/lib/agenda';
import { addExtra } from '@/lib/extra';
import { FOCUSES, type Focus } from '@/lib/focus';
import { withRecitation } from '@/lib/forecast';
import { slipping } from '@/lib/guidance';
import type { HeartItem } from '@/lib/heart';
import { type Agenda, buildPlan, DEFAULT_SETTINGS, NO_AGENDA, passageOutlook, type PlanSettings, rebuildPlan, type Task } from '@/lib/plan';
import { applyRecitation } from '@/lib/recitation';
import { type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState, DAY_MS, dayKey } from '@/lib/strength';
import { NOW, rowsFor, snapshotOf } from '@/lib/testing';
import { noonOf, simulate } from '@/lib/testing-sim';

const idsOf = (ranges: { start: number; end: number }[]) => ranges.flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, i) => start + i));
const HEART_SURAHS = [103, 108, 112, 113, 114];
const heartIds = new Set(idsOf(HEART_SURAHS.map(surahRange)));

/** Juz 26–30 kept; five short surahs by heart since 420 days ago, last recited 400 days ago (their checks due). */
function start(shaky = false): { snapshot: Snapshot; agenda: Agenda } {
  let snapshot = snapshotOf([
    { ranges: [juzRange(26), juzRange(27), juzRange(28), juzRange(29), juzRange(30)], strength: 0.9, reviewedDaysAgo: 6 },
    ...(shaky ? [{ ranges: [surahRange(78), surahRange(79)], strength: 0.55, reviewedDaysAgo: 18 }] : []),
  ]);
  snapshot = withRows(snapshot, rowsFor(HEART_SURAHS.map(surahRange), { state: AyahState.Memorized, strength: 1, last_reviewed_at: NOW - 400 * DAY_MS, memorized_at: 0, updated_at: NOW }));
  const items: HeartItem[] = HEART_SURAHS.map((n) => ({ passage: passageOfAyah(surahRange(n).start), ranges: [surahRange(n)], at: NOW - 420 * DAY_MS }));
  return { snapshot, agenda: { ...NO_AGENDA, byHeart: { items, settledSince: {}, declined: {}, auto: {} } } };
}

/** By-heart ayahs a plan asks for outside a yearly check. */
function outsideChecks(plan: Task[]): number[] {
  const out: number[] = [];
  for (const t of plan) {
    if (t.kind === 'new') continue;
    const pieces = t.pieces?.length ? t.pieces : [{ role: 'run' as const, ranges: t.ranges, joined: [] }];
    for (const p of pieces) {
      if (p.role === 'check') continue;
      const checks = new Set(idsOf((p.joined ?? []).filter((j) => j.role === 'check').flatMap((j) => j.ranges)));
      for (const id of idsOf(p.ranges)) if (heartIds.has(id) && !checks.has(id)) out.push(id);
    }
  }
  return out;
}
const checkIdsIn = (plan: Task[]) =>
  plan.flatMap((t) => [
    ...(t.pieces ?? []).filter((p) => p.role === 'check').flatMap((p) => idsOf(p.ranges)),
    ...(t.pieces ?? []).flatMap((p) => (p.joined ?? []).filter((j) => j.role === 'check').flatMap((j) => idsOf(j.ranges))),
  ]);

describe('by heart under every focus', () => {
  test.each(FOCUSES)('%s: out of ordinary review for 40 days, and listed only as by heart', (focus) => {
    const { snapshot, agenda } = start();
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30, focus };
    simulate({
      start: snapshot,
      agenda,
      settings,
      days: 40,
      pattern: 'solid',
      onDay: (d) => {
        expect(outsideChecks(d.plan)).toEqual([]);
        for (const o of d.outlook.values()) if (HEART_SURAHS.some((n) => passageOfAyah(surahRange(n).start) === o.passage) && d.agenda.byHeart?.items.some((i) => i.passage === o.passage)) expect(o.byHeart).toBe(true);
      },
    });
  });

  test('during a phased-in cycle too, and with the resting-pull safeguard on', () => {
    const { snapshot, agenda } = start();
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30, focus: 'keep', cycleFrom: { cycle: 38, day: dayKey(NOW) } };
    simulate({ start: snapshot, agenda, settings, days: 30, pattern: 'solid', onDay: (d) => expect(outsideChecks(d.plan)).toEqual([]) });
  });

  test.each(['new', 'keep', 'balanced'] as Focus[])('%s: the yearly check arrives on its day', (focus) => {
    const { snapshot, agenda } = start();
    const plan = buildPlan(snapshot, { ...DEFAULT_SETTINGS, minutes: 30, focus }, NOW, agenda);
    expect(plan.find((t) => t.kind === 'old')?.heartCheck).toBe(true);
    expect(checkIdsIn(plan).length).toBeGreaterThan(0);
  });

  test('New first: due repair paid first does not push the check out', () => {
    const { snapshot, agenda } = start(true);
    // A tight day, so the walk alone would not reach the repair and the floor pays it first.
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 15, focus: 'new' };
    const plan = buildPlan(snapshot, settings, NOW, agenda);
    const old = plan.find((t) => t.kind === 'old')!;
    expect(old.repairFirst).toBe(true);
    expect(old.heartCheck).toBe(true);
    // And the repair is not held back by the check either: An-Naba is begun today.
    expect(idsOf(old.ranges)).toContain(surahRange(78).start);
  });
});

describe('a check is not floor material', () => {
  test('on an "Only new today" day it waits; the next day it is asked for', () => {
    const { snapshot, agenda } = start();
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30, focus: 'new' };
    const plan = buildPlan(snapshot, settings, NOW, agenda);
    expect(checkIdsIn(plan).length).toBeGreaterThan(0);
    const set = setTodayOnly(agenda, plan, 'new', NOW)!;
    const today = rebuildPlan(snapshot, settings, NOW, set.plan, set.agenda);
    expect(checkIdsIn(today)).toEqual([]);
    expect(outsideChecks(today)).toEqual([]);
    const tomorrow = noonOf(dayKey(NOW + DAY_MS));
    const next = buildPlan(snapshot, settings, tomorrow, settleAgenda(set.agenda, snapshot, settings, tomorrow).agenda);
    expect(checkIdsIn(next).length).toBeGreaterThan(0);
  });
});

describe('"More review" and by heart', () => {
  test('an extra never asks for by-heart material except a check still due', () => {
    for (const focus of FOCUSES) {
      const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30, focus };
      let { snapshot, agenda } = start();
      const plan = buildPlan(snapshot, settings, NOW, agenda).map((task) => {
        const done = applyRecitation({ snapshot, task, rating: 'solid', time: NOW, startedAt: 0, day: dayKey(NOW), settings, log: [] });
        snapshot = done.after;
        agenda = withRecitation(agenda, done);
        return done.doneTask;
      });
      const added = addExtra(snapshot, settings, NOW, plan, agenda, 'review');
      if (!added) continue;
      expect(outsideChecks([added.task])).toEqual([]);
      // What a check asks for is only what is still due: not ayahs recited today.
      for (const id of checkIdsIn([added.task])) expect(snapshot.reviewedAt[id]).toBeLessThan(NOW - DAY_MS);
    }
  });
});

describe('guidance and by heart', () => {
  test('by-heart material is not counted as slipping, however long since it was recited', () => {
    const { snapshot, agenda } = start();
    // Recorded as low as a check that went badly would leave it, but still marked: it is not reviewed and not counted.
    const low = withRows(snapshot, rowsFor(HEART_SURAHS.map(surahRange), { state: AyahState.Memorized, strength: 0.6, last_reviewed_at: NOW - 3 * DAY_MS, memorized_at: 0, updated_at: NOW }));
    expect(slipping(low, NOW).slipped).toBe(HEART_SURAHS.length);
    expect(slipping(low, NOW, agenda.byHeart!.items)).toMatchObject({ slipped: 0, weak: 0 });
  });

  test('a passage that just left by heart counts once, as one passage, like any other', () => {
    const { snapshot } = start();
    const after = withRows(snapshot, rowsFor([surahRange(112)], { state: AyahState.Memorized, strength: 0.6, last_reviewed_at: NOW - DAY_MS, memorized_at: 0, updated_at: NOW }));
    expect(slipping(after, NOW, []).slipped).toBe(1);
    // And never again from its passage outlook: it is an ordinary passage now.
    expect(passageOutlook(after, DEFAULT_SETTINGS, NOW).find((o) => o.passage === passageOfAyah(surahRange(112).start))?.byHeart).toBeUndefined();
  });
});
