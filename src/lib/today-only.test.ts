/** "Today only" (lib/agenda): only new work or only review today, on the skip machinery, the floor kept. */
import { juzRange, surahRange } from '@/data/quran';
import { agendaRows, clearTodayOnly, readAgenda, settleAgenda, setTodayOnly, todayOnlyOffered } from '@/lib/agenda';
import { buildPlan, DEFAULT_SETTINGS, NO_AGENDA, type PlanSettings, rebuildPlan, type Task } from '@/lib/plan';
import { DAY_MS, dayKey } from '@/lib/strength';
import { NOW, snapshotOf } from '@/lib/testing';
import { noonOf } from '@/lib/testing-sim';
import { whyOf } from '@/lib/why';

const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30 };
const idsOf = (ranges: { start: number; end: number }[]) => ranges.flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, i) => start + i));
const kinds = (plan: Task[]) => plan.map((t) => t.kind);
/** Juz 30 held; Al-Mursalaat learned yesterday, Al-Insaan nine days ago (both in the recent block). */
const snapshot = () =>
  snapshotOf([
    { ranges: [juzRange(30)], strength: 0.9, reviewedDaysAgo: 8 },
    { ranges: [surahRange(77)], strength: 0.9, reviewedDaysAgo: 1, learnedDaysAgo: 1 },
    { ranges: [surahRange(76)], strength: 0.9, reviewedDaysAgo: 1, learnedDaysAgo: 9 },
  ]);

test('the day has every kind to choose between', () => {
  const plan = buildPlan(snapshot(), settings, NOW);
  expect(kinds(plan)).toEqual(['old', 'recent', 'new']);
  expect(todayOnlyOffered(NO_AGENDA, plan, NOW)).toBe(true);
  // Nothing to choose between with only one kind pending.
  expect(todayOnlyOffered(NO_AGENDA, plan.filter((t) => t.kind === 'new'), NOW)).toBe(false);
});

describe('only new today', () => {
  const s = snapshot();
  const plan = buildPlan(s, settings, NOW);
  const set = setTodayOnly(NO_AGENDA, plan, 'new', NOW)!;
  const rebuilt = rebuildPlan(s, settings, NOW, set.plan, set.agenda);

  test('older review is skipped, as "Not today" skips it', () => {
    expect(set.agenda.only).toEqual({ day: dayKey(NOW), keep: 'new', kinds: ['old'] });
    expect(set.agenda.skipped.tasks.map((t) => t.kind)).toEqual(['old']);
    expect(set.agenda.skipDays.old).toEqual([dayKey(NOW)]);
    expect(kinds(rebuilt)).toEqual(['recent', 'new']);
  });

  test('the floor stays: yesterday’s lines are still reviewed, and the reason says so', () => {
    const recent = rebuilt.find((t) => t.kind === 'recent')!;
    expect(recent.floor).toBe(true);
    const asked = new Set(idsOf(recent.ranges));
    for (const id of idsOf([surahRange(77)])) expect(asked.has(id)).toBe(true);
    // Learned nine days ago: the plan's, not the floor's; it waits for tomorrow.
    for (const id of idsOf([surahRange(76)])) expect(asked.has(id)).toBe(false);
    expect(whyOf(recent, s, settings, NOW, rebuilt, set.agenda).short).toBe('Yesterday’s lines');
  });

  test('new work is not resized by it: what was dropped counts as spent, as a skip’s minutes do', () => {
    expect(rebuilt.find((t) => t.kind === 'new')!.ranges).toEqual(plan.find((t) => t.kind === 'new')!.ranges);
  });

  test('a rebuild later in the day does not bring older review back', () => {
    const again = rebuildPlan(s, settings, NOW + 3_600_000, rebuilt, set.agenda);
    expect(kinds(again)).toEqual(['recent', 'new']);
  });

  test('undone today: everything comes back as it was', () => {
    const undone = clearTodayOnly(set.agenda, NOW)!;
    expect(undone.only).toBeNull();
    expect(undone.skipped.tasks).toEqual([]);
    expect(undone.skipDays.old ?? []).toEqual([]);
    expect(rebuildPlan(s, settings, NOW, rebuilt, undone)).toEqual(plan);
  });

  test('cleared at midnight: tomorrow is a whole day again', () => {
    const tomorrow = noonOf(dayKey(NOW + DAY_MS));
    const settled = settleAgenda(set.agenda, s, settings, tomorrow).agenda;
    expect(settled.only).toBeUndefined();
    expect(buildPlan(s, settings, tomorrow, settled).some((t) => t.kind === 'old')).toBe(true);
    expect(clearTodayOnly(set.agenda, tomorrow)).toBeNull();
  });

  test('saved with today’s skips and read back', () => {
    const rows = agendaRows(NO_AGENDA, set.agenda);
    const get = (key: string) => rows.find((r) => r.key === key)?.value ?? null;
    expect(readAgenda(get('review_walk'), get('skips'), get('set_aside'), get('long_ayah')).only).toEqual(set.agenda.only);
    // Damaged, it reads as none.
    expect(readAgenda(null, JSON.stringify({ day: dayKey(NOW), tasks: [], days: {}, only: { day: 'x', keep: 'all' } }), null).only).toBeUndefined();
  });

  test('not set twice in a day', () => {
    expect(setTodayOnly(set.agenda, rebuilt, 'review', NOW)).toBeNull();
  });
});

describe('only review today', () => {
  test('new work is skipped; review stays whole', () => {
    const s = snapshot();
    const plan = buildPlan(s, settings, NOW);
    const set = setTodayOnly(NO_AGENDA, plan, 'review', NOW)!;
    const rebuilt = rebuildPlan(s, settings, NOW, set.plan, set.agenda);
    expect(kinds(rebuilt)).toEqual(['old', 'recent']);
    expect(rebuilt.filter((t) => t.kind !== 'new')).toEqual(plan.filter((t) => t.kind !== 'new'));
    expect(set.agenda.skipped.tasks.map((t) => t.kind)).toEqual(['new']);
  });
});
