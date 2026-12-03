import { AYAH_LINES, type AyahRange, juzRange, passageOfAyah, surahRange, TOTAL_AYAHS } from '@/data/quran';
import { withRecitation } from '@/lib/forecast';
import { titleOf } from '@/lib/labels';
import { NO_PACE, sampleOf } from '@/lib/pace';
import { buildPlan, DEFAULT_SETTINGS, NO_AGENDA, oldTitle, type PlanSettings, rebuildPlan, type Task, type TaskPiece } from '@/lib/plan';
import { partsOf } from '@/lib/rate-parts';
import { applyRecitation } from '@/lib/recitation';
import { withRows } from '@/lib/snapshot';
import { offersStop, STOP_WORDS, stopLabel, stoppedTask, stopPoints, stopSummary } from '@/lib/stopped';
import { AyahState, DAY_MS, dayKey } from '@/lib/strength';
import { NOW, snapshotOf } from '@/lib/testing';

const SETTINGS: PlanSettings = { ...DEFAULT_SETTINGS, goal: 'parts', goalJuz: [29, 30] };
/** Juz 30 held solid, last reviewed three days ago: a day of old review (four passages) and five new lines of Al-Mulk. */
const KNOWN = snapshotOf([{ ranges: [juzRange(30)], strength: 0.9, reviewedDaysAgo: 3 }]);
const PLAN = buildPlan(KNOWN, SETTINGS, NOW);
const OLD = PLAN.find((t) => t.id === 'old')!;
const NEW = PLAN.find((t) => t.id === 'new')!;

const MULK = surahRange(67);
const QALAM = surahRange(68);
const NAS = surahRange(114);
const FATIHA = surahRange(1);

const ids = (ranges: AyahRange[]) => ranges.flatMap((r) => Array.from({ length: r.end - r.start + 1 }, (_, i) => r.start + i));
const lines = (ranges: AyahRange[]) => ids(ranges).reduce((s, id) => s + AYAH_LINES[id], 0);
const piece = (role: TaskPiece['role'], ranges: AyahRange[], minutes: number, extra: Partial<TaskPiece> = {}): TaskPiece => ({ role, title: titleOf(ranges[0]), ranges, minutes, ...extra });
const oldTask = (pieces: TaskPiece[], extra: Partial<Task> = {}): Task => ({
  id: 'old',
  kind: 'old',
  title: 'x',
  subtitle: 'x',
  ranges: pieces.flatMap((p) => p.ranges),
  noor: 80,
  minutes: pieces.reduce((s, p) => s + p.minutes, 0),
  done: false,
  unit: 'passage',
  pieces,
  ...extra,
});

function recite(snapshot: typeof KNOWN, task: Task, time = NOW, seconds: number | null = null) {
  return applyRecitation({ snapshot, task, rating: 'solid', time, startedAt: 0, day: dayKey(time), settings: SETTINGS, log: [], seconds, pace: NO_PACE });
}

describe('stopPoints', () => {
  it('new work: after each ayah, in order, named by labels', () => {
    const points = stopPoints(NEW);
    expect(points.map((p) => p.upTo)).toEqual(ids(NEW.ranges));
    expect(points[0]).toEqual({ upTo: MULK.start, title: 'Al-Mulk 1', count: 1 });
    expect(stopLabel(NEW, points[2])).toBe('Up to Al-Mulk 3');
  });

  it('review: after each passage, the same passages "Which parts?" names', () => {
    const points = stopPoints(OLD);
    const parts = partsOf(OLD);
    expect(points.map((p) => p.title)).toEqual(parts.map((p) => p.title));
    expect(points.map((p) => p.upTo)).toEqual(parts.map((p) => p.ranges[p.ranges.length - 1].end));
    expect(points.map((p) => p.count)).toEqual(points.map((_, i) => i + 1));
    expect(stopLabel(OLD, points[0])).toBe(points[0].title);
  });

  it('old review in recitation order: a run that wraps reads the end of the mushaf first, then pieces pulled forward', () => {
    const task = oldTask([piece('run', [NAS, FATIHA], 3), piece('overdue', [MULK], 6)]);
    const points = stopPoints(task);
    expect(points[0]).toMatchObject({ upTo: NAS.end, title: 'An-Nas' });
    expect(points[1]).toMatchObject({ upTo: FATIHA.end, title: 'Al-Fatihah' });
    expect(passageOfAyah(points[2].upTo)).toBe(passageOfAyah(MULK.start));
    expect(points[points.length - 1].upTo).toBe(MULK.end);
  });
});

describe('offersStop', () => {
  it('only with more than one place to stop, never on a long ayah’s day or a task already done', () => {
    expect(offersStop(NEW)).toBe(true);
    expect(offersStop(OLD)).toBe(true);
    expect(offersStop({ ...NEW, ranges: [{ start: MULK.start, end: MULK.start }] })).toBe(false);
    expect(offersStop({ ...OLD, kind: 'rescue', pieces: undefined, ranges: [NAS] })).toBe(false);
    expect(offersStop({ ...NEW, part: { ayah: MULK.start, index: 1, of: 3 } })).toBe(false);
    expect(offersStop({ ...NEW, done: true })).toBe(false);
  });
});

describe('stoppedTask', () => {
  it('is the task itself at its last stop point, and null where no one can stop', () => {
    expect(stoppedTask(NEW, MULK.start + 4)).toBe(NEW);
    expect(stoppedTask(NEW, MULK.start + 9)).toBeNull();
    expect(stoppedTask(OLD, OLD.ranges[0].start)).toBeNull(); // inside a passage, not after it
    const part = { ...NEW, ranges: [{ start: MULK.start, end: MULK.start }], part: { ayah: MULK.start, index: 1, of: 3 } };
    expect(stoppedTask(part, MULK.start)).toBeNull();
  });

  it('new lines: the ayahs before the stop, renamed and costed for that much', () => {
    const t = stoppedTask(NEW, MULK.start + 1)!;
    expect(t).toMatchObject({ id: 'new', kind: 'new', ranges: [{ start: MULK.start, end: MULK.start + 1 }], title: 'Al-Mulk 1–2', subtitle: '2 ayahs', done: false });
    const share = lines(t.ranges) / lines(NEW.ranges);
    expect(t.minutes).toBeCloseTo(NEW.minutes! * share, 9);
    expect(t.noor).toBe(Math.round(NEW.noor * share));
    expect(stopSummary(NEW, MULK.start + 1)).toBe('Counts 2 of 5 ayahs');
    // Never mutated.
    expect(NEW.ranges).toEqual([{ start: MULK.start, end: MULK.start + 4 }]);
  });

  it('noor never rounds to nothing', () => {
    const t = stoppedTask({ ...NEW, noor: 1 }, MULK.start)!;
    expect(t.noor).toBe(1);
  });

  it('old review stopped inside the run: the walk resumes at the ayah after the stop', () => {
    const points = stopPoints(OLD);
    const stop = points[1];
    const t = stoppedTask(OLD, stop.upTo)!;
    expect(t.ranges).toEqual([{ start: OLD.ranges[0].start, end: stop.upTo }]);
    expect(t.pieces).toHaveLength(1);
    expect(t.pieces![0]).toMatchObject({ role: 'run', ranges: t.ranges, title: t.title });
    expect(t.pieces![0].continues).toBeUndefined();
    expect(t.title).toBe('An-Naba');
    expect(t.subtitle).toBe('2 sections');
    expect(t.resume).toBe(stop.upTo + 1);
    expect(t.minutes).toBeCloseTo((OLD.minutes! * lines(t.ranges)) / lines(OLD.ranges), 9);
    expect(stopSummary(OLD, stop.upTo)).toBe(`Counts 2 of ${points.length} sections`);
    // The run's walk position follows the trimmed task.
    expect(recite(KNOWN, t).walk).toBe(stop.upTo + 1);
  });

  it('old review whose run is done, stopped in a piece pulled forward: the run kept whole, the walk as planned', () => {
    const task = oldTask([piece('run', [NAS], 2), piece('overdue', [MULK], 6), piece('returned', [QALAM], 6, { reason: 'time' })], {
      resume: 5000,
      overdue: true,
      returnedEarly: [{ title: 'Al-Qalam', reason: 'time' }],
    });
    const stop = stopPoints(task).find((p) => passageOfAyah(p.upTo) === passageOfAyah(MULK.start))!;
    const t = stoppedTask(task, stop.upTo)!;
    expect(t.resume).toBe(5000);
    expect(t.pieces!.map((p) => p.role)).toEqual(['run', 'overdue']);
    expect(t.pieces![0]).toBe(task.pieces![0]);
    expect(t.pieces![1].ranges).toEqual([{ start: MULK.start, end: stop.upTo }]);
    expect(t.pieces![1].minutes).toBeCloseTo((6 * lines(t.pieces![1].ranges)) / lines([MULK]), 9);
    // Named from every piece kept, in reading order (E17).
    expect(t.title).toBe(oldTitle(t.pieces!));
    expect(t.overdue).toBe(true);
    // Al-Qalam was not reached: not said to be back early.
    expect(t.returnedEarly).toBeUndefined();
  });

  it('a run that wraps, stopped at the end of the mushaf: the walk goes on from the beginning', () => {
    const task = oldTask([piece('run', [NAS, FATIHA], 3)], { resume: FATIHA.end + 1 });
    const t = stoppedTask(task, NAS.end)!;
    expect(t.ranges).toEqual([NAS]);
    expect(t.resume).toBe(NAS.end + 1 > TOTAL_AYAHS ? 1 : NAS.end + 1);
    expect(t.resume).toBe(1);
  });

  it('a piece that went on into the next section is cut whole at a passage: it no longer continues', () => {
    const task = oldTask([piece('run', [{ start: MULK.start, end: MULK.end + 3 }], 8, { continues: true })], { resume: MULK.end + 4 });
    const first = stopPoints(task)[0];
    const t = stoppedTask(task, first.upTo)!;
    expect(t.pieces![0].continues).toBeUndefined();
    expect(t.resume).toBe(first.upTo + 1);
    // Its last stop is the whole task, part-way and all.
    expect(stoppedTask(task, MULK.end + 3)).toBe(task);
  });

  it('recent review: the passages before the stop, named once', () => {
    const recent: Task = { id: 'recent', kind: 'recent', title: 'Al-Mulk', subtitle: '2 sections', ranges: [MULK], noor: 40, minutes: 6, done: false, unit: 'passage' };
    const points = stopPoints(recent);
    expect(points.length).toBeGreaterThan(1);
    const t = stoppedTask(recent, points[0].upTo)!;
    expect(t.ranges).toEqual([{ start: MULK.start, end: points[0].upTo }]);
    expect(t.title).toBe(points[0].title);
    expect(t.subtitle).toBe('1 section');
    expect(t.resume).toBeUndefined();
  });

  describe('relearning with new lines after it (`then`)', () => {
    const relearn = { start: MULK.start, end: MULK.start + 3 };
    const fresh = { start: MULK.start + 4, end: MULK.start + 6 };
    const task: Task = {
      id: 'new',
      kind: 'new',
      title: 'Al-Mulk 1–4, then 5–7',
      subtitle: '7 ayahs',
      ranges: [relearn, fresh],
      noor: 60,
      minutes: 20,
      done: false,
      unit: 'passage',
      relearn: true,
      then: { title: 'Al-Mulk 5–7', ranges: [fresh], minutes: 6 },
    };

    it('stopped in the relearning: no new lines after it', () => {
      const t = stoppedTask(task, MULK.start + 1)!;
      expect(t.then).toBeUndefined();
      expect(t).toMatchObject({ ranges: [{ start: MULK.start, end: MULK.start + 1 }], title: 'Al-Mulk 1–2', subtitle: '2 ayahs', relearn: true });
    });

    it('stopped in the new lines: both, named as the plan names them', () => {
      const t = stoppedTask(task, MULK.start + 4)!;
      expect(t.ranges).toEqual([relearn, { start: MULK.start + 4, end: MULK.start + 4 }]);
      expect(t.then).toEqual({ title: 'Al-Mulk 5', ranges: [{ start: MULK.start + 4, end: MULK.start + 4 }], minutes: (6 * lines([{ start: MULK.start + 4, end: MULK.start + 4 }])) / lines([fresh]) });
      expect(t.title).toBe('Al-Mulk 1–4, then 5');
      expect(t.subtitle).toBe('5 ayahs');
    });
  });

  it('trying again: said only while lines tried before are in what was done', () => {
    const tried = withRows(KNOWN, [{ ayah_id: MULK.start + 3, state: AyahState.NotStarted, strength: 0, last_reviewed_at: NOW - DAY_MS, memorized_at: 0, updated_at: NOW - DAY_MS }]);
    const task = { ...NEW, retry: true };
    expect(stoppedTask(task, MULK.start + 1, tried)!.retry).toBeUndefined();
    expect(stoppedTask(task, MULK.start + 3, tried)!.retry).toBe(true);
    // Without a snapshot the flag is kept as it was.
    expect(stoppedTask(task, MULK.start + 1)!.retry).toBe(true);
  });
});

describe('what follows, with no new rules', () => {
  const tomorrow = NOW + DAY_MS;

  it('new lines not done stay new, and are the first new lines tomorrow', () => {
    const t = stoppedTask(NEW, MULK.start + 1)!;
    const done = recite(KNOWN, t);
    expect(done.after.state[MULK.start]).toBe(AyahState.Memorized);
    expect(done.after.state[MULK.start + 1]).toBe(AyahState.Memorized);
    for (let id = MULK.start + 2; id <= MULK.start + 4; id++) expect(done.after.state[id]).toBe(AyahState.NotStarted);
    expect(done.doneTask).toMatchObject({ done: true, ranges: t.ranges, title: 'Al-Mulk 1–2' });
    const next = buildPlan(done.after, SETTINGS, tomorrow).find((x) => x.kind === 'new')!;
    expect(next.ranges[0].start).toBe(MULK.start + 2);
  });

  it('today: a rebuild keeps the trimmed task done and builds no second new task', () => {
    const t = stoppedTask(NEW, MULK.start + 1)!;
    const done = recite(KNOWN, t);
    const plan = PLAN.map((x) => (x.id === 'new' ? done.doneTask : x));
    const rebuilt = rebuildPlan(done.after, SETTINGS, NOW + 60_000, plan, NO_AGENDA);
    expect(rebuilt.filter((x) => x.kind === 'new')).toEqual([done.doneTask]);
  });

  it('old review stopped part-way: the rest is not reviewed, and the walk goes on from the stop tomorrow', () => {
    const stop = stopPoints(OLD)[1];
    const t = stoppedTask(OLD, stop.upTo)!;
    const done = recite(KNOWN, t);
    // The passages after the stop were not reviewed.
    for (let id = stop.upTo + 1; id <= OLD.ranges[0].end; id++) expect(done.after.reviewedAt[id]).toBe(KNOWN.reviewedAt[id]);
    expect(done.after.reviewedAt[stop.upTo]).toBe(NOW);
    const agenda = withRecitation(NO_AGENDA, { ...done, time: NOW });
    expect(agenda.walk).toBe(stop.upTo + 1);
    const next = buildPlan(done.after, SETTINGS, tomorrow, agenda).find((x) => x.kind === 'old')!;
    expect(next.pieces![0].ranges[0].start).toBe(stop.upTo + 1);
  });

  it('a timed partial recitation is a sample of what was done', () => {
    const t = stoppedTask(NEW, MULK.start + 1)!;
    const whole = sampleOf({ task: NEW, snapshot: KNOWN, now: NOW, seconds: 600, rating: 'solid' });
    const part = sampleOf({ task: t, snapshot: KNOWN, now: NOW, seconds: 600, rating: 'solid' });
    expect(part).not.toBeNull();
    expect(part!.lines).toBeCloseTo(lines(t.ranges), 9);
    expect(part!.lines).toBeLessThan(whole!.lines);
    expect(recite(KNOWN, t, NOW, 240).sample?.lines).toBeCloseTo(lines(t.ranges), 9);
  });

  it('noor is what the trimmed task earns', () => {
    const t = stoppedTask(OLD, stopPoints(OLD)[0].upTo)!;
    expect(recite(KNOWN, t).entry.noor).toBe(t.noor);
    expect(t.noor).toBeLessThan(OLD.noor);
  });
});

describe('words', () => {
  it('are short and plain', () => {
    expect(STOP_WORDS.ask).toBe('Stopped early?');
    for (const w of Object.values(STOP_WORDS)) expect(w.split(' ').length).toBeLessThanOrEqual(4);
    expect(stopSummary(OLD, stopPoints(OLD)[0].upTo)).toBe(`Counts 1 of ${stopPoints(OLD).length} sections`);
    expect(stopSummary(NEW, 99)).toBeNull();
  });
});
