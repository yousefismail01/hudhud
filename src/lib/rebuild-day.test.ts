/**
 * The hard limit on a rebuilt day (lib/rebuild `fitLimit`, PLAN §7.3 and §7.8): pending work gives way in reverse
 * precedence, the walk's run from its end first (the walk resuming at the first ayah cut), then rescue; late material,
 * by-heart checks and assigned review are never cut.
 */
import { AYAH_LINES, surahRange } from '@/data/quran';
import { dayAllowance, DEFAULT_SETTINGS, NO_AGENDA, type Task, type TaskPiece } from '@/lib/plan';
import { fitLimit } from '@/lib/rebuild';
import { emptySnapshot } from '@/lib/snapshot';

const TODAY = '2026-12-03';
const lines = (start: number, end: number) => {
  let n = 0;
  for (let id = start; id <= end; id++) n += AYAH_LINES[id];
  return n;
};
const piece = (role: TaskPiece['role'], n: number): TaskPiece => ({ role, title: `S${n}`, ranges: [surahRange(n)], minutes: 0 });
const run = surahRange(67);
const pieces = [piece('run', 67), piece('overdue', 78), piece('check', 80), piece('assigned', 81)];
const allLines = pieces.reduce((m, p) => m + lines(p.ranges[0].start, p.ranges[0].end), 0);

/** Old review costing one minute a line, its run first. */
const old = (): Task => ({
  id: 'old',
  kind: 'old',
  title: 'Old',
  subtitle: '',
  ranges: pieces.flatMap((p) => p.ranges).sort((a, b) => a.start - b.start),
  pieces,
  resume: run.end + 1,
  overdue: true,
  catchUp: true,
  heartCheck: true,
  assigned: true,
  noor: 10,
  minutes: allLines,
  done: false,
});
const rescue = (minutes: number): Task => ({ id: 'rescue', kind: 'rescue', title: 'Rescue', subtitle: '', ranges: [surahRange(90)], noor: 2, minutes, done: false });
const recent = (minutes: number): Task => ({ id: 'recent', kind: 'recent', title: 'Recent', subtitle: '', ranges: [surahRange(112)], noor: 2, minutes, done: true, rating: 'solid' as Task['rating'] });
const settings = { ...DEFAULT_SETTINGS, minutes: Math.ceil(allLines) };
const LIMIT = settings.minutes + dayAllowance(settings.minutes);
const total = (ts: Task[]) => ts.reduce((m, t) => m + (t.minutes ?? 0), 0);

describe('fitLimit', () => {
  test('the run is cut from its end first; the walk resumes at the first ayah cut; rescue is untouched while that suffices', () => {
    const over = 4;
    const frozen = [recent(LIMIT - allLines - 2 + over)];
    const pending = [old(), rescue(2)];
    fitLimit(pending, frozen, settings, NO_AGENDA, TODAY, emptySnapshot());
    const cut = pending.find((t) => t.kind === 'old')!;
    expect(pending.find((t) => t.kind === 'rescue')?.minutes).toBe(2);
    const runLeft = cut.pieces!.find((p) => p.role === 'run')!;
    expect(runLeft.ranges[0].start).toBe(run.start);
    const lastKept = runLeft.ranges[runLeft.ranges.length - 1].end;
    expect(lastKept).toBeLessThan(run.end);
    expect(cut.resume).toBe(lastKept + 1);
    // Late, check and assigned pieces whole; their flags kept.
    for (const role of ['overdue', 'check', 'assigned'] as const) expect(cut.pieces!.find((p) => p.role === role)?.ranges).toEqual(pieces.find((p) => p.role === role)!.ranges);
    expect(cut).toMatchObject({ overdue: true, catchUp: true, heartCheck: true, assigned: true });
    expect(total([...frozen, ...pending])).toBeLessThanOrEqual(LIMIT + 1e-9);
  });

  test('the whole run goes before rescue; then rescue; late, check and assigned pieces stay even over the limit', () => {
    const frozen = [recent(LIMIT - 1)];
    const pending = [old(), rescue(3)];
    fitLimit(pending, frozen, settings, NO_AGENDA, TODAY, emptySnapshot());
    expect(pending.map((t) => t.kind)).toEqual(['old']);
    const cut = pending[0];
    expect(cut.pieces!.map((p) => p.role)).toEqual(['overdue', 'check', 'assigned']);
    // Nothing of the run recited: the walk resumes where the run began.
    expect(cut.resume).toBe(run.start);
    expect(cut).toMatchObject({ overdue: true, catchUp: true });
    expect(total([...frozen, ...pending])).toBeGreaterThan(LIMIT);
  });

  test('within the limit nothing changes', () => {
    const task = old();
    const pending = [task, rescue(1)];
    fitLimit(pending, [], { ...settings, minutes: 10 * settings.minutes }, NO_AGENDA, TODAY, emptySnapshot());
    expect(pending[0]).toBe(task);
    expect(pending).toHaveLength(2);
  });
});
