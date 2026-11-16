import type { LogRow } from '@/lib/db';
import { buildPlan, DEFAULT_SETTINGS, rebuildPlan, tasksFromLog } from '@/lib/plan';
import { applyRecitation, resolveRecitationDay } from '@/lib/recitation';
import { emptySnapshot } from '@/lib/snapshot';
import { dayKey, nextMidnight } from '@/lib/strength';
import { juz, NOW, snapshotOf } from '@/lib/testing';

const local = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();

describe('nextMidnight', () => {
  it('ordinary day', () => expect(nextMidnight(local(2026, 5, 10, 14, 30))).toBe(local(2026, 5, 11)));
  it('exactly at midnight gives the following one', () => expect(nextMidnight(local(2026, 5, 10))).toBe(local(2026, 5, 11)));
  it('spring forward (8 March 2026) is a 23-hour day', () => {
    const next = nextMidnight(local(2026, 3, 8, 0, 30));
    expect(next).toBe(local(2026, 3, 9));
    expect(next - local(2026, 3, 8)).toBe(23 * 3600_000);
  });
  it('fall back (1 November 2026) is a 25-hour day', () => {
    const next = nextMidnight(local(2026, 11, 1, 12));
    expect(next).toBe(local(2026, 11, 2));
    expect(next - local(2026, 11, 1)).toBe(25 * 3600_000);
  });
  it('month end', () => expect(nextMidnight(local(2026, 1, 31, 23, 59))).toBe(local(2026, 2, 1)));
  it('year end', () => expect(nextMidnight(local(2026, 12, 31, 23, 59))).toBe(local(2027, 1, 1)));
});

describe('resolveRecitationDay', () => {
  const planDay = '2026-05-10';
  it('started today with today in memory', () =>
    expect(resolveRecitationDay({ startedAt: local(2026, 5, 10, 9), time: local(2026, 5, 10, 10), planDay })).toEqual({ day: planDay, inMemory: true }));
  it('started before midnight, finished after, plan already rolled over', () =>
    expect(resolveRecitationDay({ startedAt: local(2026, 5, 10, 23, 58), time: local(2026, 5, 11, 0, 2), planDay: '2026-05-11' })).toEqual({ day: planDay, inMemory: false }));
  it('started before midnight, plan still the start day', () =>
    expect(resolveRecitationDay({ startedAt: local(2026, 5, 10, 23, 58), time: local(2026, 5, 11, 0, 2), planDay })).toEqual({ day: planDay, inMemory: true }));
  it('unknown start uses the finish time', () =>
    expect(resolveRecitationDay({ startedAt: 0, time: local(2026, 5, 11, 8), planDay })).toEqual({ day: '2026-05-11', inMemory: false }));
  it('no plan in memory', () => expect(resolveRecitationDay({ startedAt: 0, time: NOW, planDay: null }).inMemory).toBe(false));
  it('a recitation begun two or more days ago counts for today', () => {
    expect(resolveRecitationDay({ startedAt: local(2026, 5, 9, 23, 58), time: local(2026, 5, 11, 0, 2), planDay: null }).day).toBe('2026-05-11');
    expect(resolveRecitationDay({ startedAt: local(2026, 5, 1, 9), time: local(2026, 5, 11, 8), planDay: null }).day).toBe('2026-05-11');
  });
  it('a start after now (the clock set back) counts for today', () =>
    expect(resolveRecitationDay({ startedAt: local(2026, 5, 12, 9), time: local(2026, 5, 11, 8), planDay: null }).day).toBe('2026-05-11'));
  it('yesterday across a clock change still counts for yesterday', () =>
    expect(resolveRecitationDay({ startedAt: local(2026, 3, 7, 23, 50), time: local(2026, 3, 8, 3, 10), planDay: null }).day).toBe('2026-03-07'));
});

describe('applyRecitation across midnight', () => {
  it('logs under the start day while `at` is the real time', () => {
    const startedAt = local(2026, 5, 10, 23, 58);
    const time = local(2026, 5, 11, 0, 2);
    const task = { id: 'old', kind: 'old' as const, title: 't', subtitle: '', ranges: [{ start: 1, end: 7 }], noor: 80, minutes: 1, done: false };
    const { day } = resolveRecitationDay({ startedAt, time, planDay: null });
    const out = applyRecitation({ snapshot: emptySnapshot(), task, rating: 'solid', time, startedAt, day, settings: DEFAULT_SETTINGS, log: [] });
    expect(out.entry.day).toBe('2026-05-10');
    expect(out.entry.at).toBe(time);
    expect(dayKey(out.entry.at)).toBe('2026-05-11');
  });
});

describe('tasksFromLog', () => {
  const row = (kind: string, noor = 50, extra: Partial<LogRow> = {}): LogRow => ({ day: dayKey(NOW), kind, title: `${kind} title`, rating: 'shaky', noor, at: NOW, ...extra });

  it('builds one completed task per kind with empty ranges', () => {
    const tasks = tasksFromLog([row('recent', 30), row('old', 70)]);
    expect(tasks.map((t) => t.id)).toEqual(['old', 'recent']);
    expect(tasks[0]).toMatchObject({ kind: 'old', title: 'old title', rating: 'shaky', earned: 70, done: true, ranges: [] });
  });
  it('yields one task for a kind logged twice, and the second as an extra (lib/extra) under its own id', () => {
    const tasks = tasksFromLog([row('old', 70), row('old', 10)]);
    expect(tasks.filter((t) => !t.extra)).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ id: 'old', earned: 70 });
    expect(tasks[1]).toMatchObject({ id: 'extra-1', kind: 'old', extra: true, done: true, earned: 10 });
  });
  it('ignores unknown kinds', () => expect(tasksFromLog([row('mystery')])).toEqual([]));
  it('is empty for no rows', () => expect(tasksFromLog([])).toEqual([]));

  it('rebuildPlan does not build the kinds that were completed', () => {
    const snapshot = snapshotOf([
      { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 3 },
      { ranges: [juz(29)], strength: 0.3, reviewedDaysAgo: 40 },
    ]);
    const fresh = buildPlan(snapshot, DEFAULT_SETTINGS, NOW);
    const kinds = [...new Set(fresh.map((t) => t.kind))];
    expect(kinds.length).toBeGreaterThan(0);
    const rebuilt = rebuildPlan(snapshot, DEFAULT_SETTINGS, NOW, tasksFromLog(kinds.map((k) => row(k))));
    // Ported: the log keeps no minutes, so the rebuilt day's time is counted afresh and a kind that had no
    // room before (new work, behind late review) may now be built. What must hold: no completed kind again.
    for (const kind of kinds) expect(rebuilt.filter((t) => t.kind === kind)).toEqual([expect.objectContaining({ done: true, ranges: [] })]);
  });
});
