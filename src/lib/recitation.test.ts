import { surahRange } from '@/data/quran';
import type { LogRow } from '@/lib/db';
import { DEFAULT_SETTINGS, kindOfLog, noorFor, type PlanSettings, type Task, type TaskKind, tasksFromLog } from '@/lib/plan';
import { NO_PACE } from '@/lib/pace';
import { applyRecitation } from '@/lib/recitation';
import { emptySnapshot, type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween, type Confidence, CONFIDENCE_STRENGTH, dayKey, strengthAfter } from '@/lib/strength';
import { memorizedRows, NOW, rowsFor } from '@/lib/testing';

const RATINGS: Confidence[] = ['solid', 'shaky', 'weak'];
const KINDS: TaskKind[] = ['new', 'recent', 'old', 'rescue'];
const settings: PlanSettings = { ...DEFAULT_SETTINGS };
const DAY = dayKey(NOW);

// Al-Kawthar (108) and An-Nas (114) are short enough to reason about ayah by ayah.
const KAWTHAR = surahRange(108);
const NAS = surahRange(114);

function taskOf(kind: TaskKind, ranges: Task['ranges'], extra: Partial<Task> = {}): Task {
  return { id: kind, kind, title: `${kind} task`, subtitle: '', ranges, noor: 40, minutes: 10, done: false, ...extra };
}

function run(snapshot: Snapshot, task: Task, rating: Confidence, extra: { startedAt?: number; log?: LogRow[]; settings?: PlanSettings } = {}) {
  return applyRecitation({
    snapshot,
    task,
    rating,
    time: NOW,
    startedAt: extra.startedAt ?? 0,
    day: DAY,
    settings: extra.settings ?? settings,
    log: extra.log ?? [],
  });
}

/** Both ayahs of Al-Kawthar's first two memorized with a distinct strength and memorized_at. */
function known(strength = 0.5, memorizedAt = 12345): Snapshot {
  const ranges = [{ start: KAWTHAR.start, end: KAWTHAR.start + 1 }];
  return withRows(
    emptySnapshot(),
    rowsFor(ranges, { state: AyahState.Memorized, strength, last_reviewed_at: NOW - 1000, memorized_at: memorizedAt, updated_at: NOW - 1000 }),
  );
}

describe('applyRecitation rows', () => {
  for (const kind of KINDS) {
    for (const rating of RATINGS) {
      it(`${kind} task rated ${rating}`, () => {
        const snapshot = known();
        const task = taskOf(kind, [{ start: KAWTHAR.start, end: KAWTHAR.start + 2 }]); // two known, one unknown
        const out = run(snapshot, task, rating);
        const byId = new Map(out.rows.map((r) => [r.ayah_id, r]));

        for (const id of [KAWTHAR.start, KAWTHAR.start + 1]) {
          const row = byId.get(id)!;
          expect(row.state).toBe(AyahState.Memorized);
          expect(row.strength).toBeCloseTo(strengthAfter(snapshot.strength[id], rating, calendarDaysBetween(snapshot.reviewedAt[id], NOW)), 6);
          expect(row.memorized_at).toBe(12345);
          expect(row.last_reviewed_at).toBe(NOW);
          expect(row.updated_at).toBe(NOW);
        }
        const third = byId.get(KAWTHAR.start + 2);
        if (kind === 'new') {
          expect(out.rows).toHaveLength(3);
          // Rated Forgot, the new ayah is not memorized: it is still new, with the try kept.
          expect(third).toEqual(
            rating === 'weak'
              ? { ayah_id: KAWTHAR.start + 2, state: AyahState.NotStarted, strength: 0, last_reviewed_at: NOW, memorized_at: 0, updated_at: NOW }
              : {
                  ayah_id: KAWTHAR.start + 2,
                  state: AyahState.Memorized,
                  strength: CONFIDENCE_STRENGTH[rating],
                  last_reviewed_at: NOW,
                  memorized_at: NOW,
                  updated_at: NOW,
                },
          );
        } else {
          expect(out.rows).toHaveLength(2);
          expect(third).toBeUndefined();
        }

        const earned = noorFor(task, rating);
        expect(out.entry).toEqual({ day: DAY, kind, title: task.title, rating, noor: earned, at: NOW });
        expect(out.doneTask).toEqual({ ...task, done: true, rating, earned });
        // The after-snapshot carries the rows and the input is untouched.
        for (const row of out.rows) {
          expect(out.after.strength[row.ayah_id]).toBeCloseTo(row.strength, 6);
          expect(out.after.state[row.ayah_id]).toBe(row.state);
        }
        expect(snapshot.state[KAWTHAR.start + 2]).toBe(AyahState.NotStarted);
      });
    }
  }

  it('solid review raises a known ayah, shaky and weak reset it to the rating strength', () => {
    const snapshot = known(0.5);
    const task = taskOf('old', [{ start: KAWTHAR.start, end: KAWTHAR.start }]);
    expect(run(snapshot, task, 'solid').rows[0].strength).toBeCloseTo(0.87, 5);
    expect(run(snapshot, task, 'shaky').rows[0].strength).toBeCloseTo(0.6, 5);
    expect(run(snapshot, task, 'weak').rows[0].strength).toBeCloseTo(0.3, 5);
  });

  it('review tasks skip ayahs that are not memorized', () => {
    const snapshot = withRows(emptySnapshot(), [
      { ayah_id: KAWTHAR.start, state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: 1 },
    ]);
    for (const kind of ['recent', 'old', 'rescue'] as const) {
      const out = run(snapshot, taskOf(kind, [KAWTHAR]), 'solid');
      expect(out.rows).toEqual([]);
    }
  });

  it('a new task marks every ayah Memorized when rated solid or shaky, including Memorizing ones', () => {
    const snapshot = withRows(emptySnapshot(), [
      { ayah_id: KAWTHAR.start, state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: 1 },
    ]);
    for (const rating of ['solid', 'shaky'] as const) {
      const out = run(snapshot, taskOf('new', [KAWTHAR]), rating);
      expect(out.rows).toHaveLength(KAWTHAR.end - KAWTHAR.start + 1);
      expect(out.rows.every((r) => r.state === AyahState.Memorized && r.strength === CONFIDENCE_STRENGTH[rating] && r.memorized_at === NOW)).toBe(true);
    }
  });

  it('new lines rated Forgot are not memorized: never learned, they stay new, with the try kept', () => {
    // Before: they were filed Memorizing, the state of material once known and forgotten, so the
    // next day called a beginner's first lesson "relearning" ("You knew this before").
    const out = run(emptySnapshot(), taskOf('new', [KAWTHAR]), 'weak');
    expect(out.rows).toHaveLength(KAWTHAR.end - KAWTHAR.start + 1);
    expect(out.rows.every((r) => r.state === AyahState.NotStarted && r.strength === 0 && r.memorized_at === 0 && r.last_reviewed_at === NOW)).toBe(true);
    expect(out.entry.noor).toBeGreaterThan(0);
  });

  it('relearning is logged as relearn, so History tells it from new lines, and reads back as new work', () => {
    // Before: the log row said 'new', and History showed a relearning as new lines.
    const snapshot = withRows(emptySnapshot(), rowsFor([KAWTHAR], { state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: 1 }));
    const out = run(snapshot, { ...taskOf('new', [KAWTHAR]), relearn: true }, 'solid');
    expect(out.entry.kind).toBe('relearn');
    expect(run(emptySnapshot(), taskOf('new', [KAWTHAR]), 'solid').entry.kind).toBe('new');
    expect(kindOfLog('relearn')).toBe('new');
    expect(kindOfLog('old')).toBe('old');
    expect(kindOfLog('nonsense')).toBeNull();
    const [back] = tasksFromLog([out.entry]);
    expect(back).toMatchObject({ kind: 'new', id: 'new', relearn: true, done: true });
  });

  it('relearning rated Forgot still waits to be relearned: it was known once', () => {
    const snapshot = withRows(emptySnapshot(), rowsFor([KAWTHAR], { state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: 1 }));
    const out = run(snapshot, { ...taskOf('new', [KAWTHAR]), relearn: true }, 'weak');
    expect(out.rows.every((r) => r.state === AyahState.Memorizing && r.last_reviewed_at === 0)).toBe(true);
  });

  it('overlapping ranges produce one row per ayah', () => {
    const task = taskOf('new', [KAWTHAR, KAWTHAR]);
    expect(run(emptySnapshot(), task, 'solid').rows).toHaveLength(KAWTHAR.end - KAWTHAR.start + 1);
  });
});

describe('applyRecitation newEmblems', () => {
  it('lists a surah when this recitation fills its last gap', () => {
    const snapshot = withRows(emptySnapshot(), memorizedRows({ ranges: [{ start: NAS.start, end: NAS.end - 1 }], strength: 0.9, reviewedDaysAgo: 1 }));
    const out = run(snapshot, taskOf('new', [{ start: NAS.end, end: NAS.end }]), 'solid');
    expect(out.newEmblems).toEqual([114]);
  });

  it('lists a surah completed from nothing by one new task', () => {
    expect(run(emptySnapshot(), taskOf('new', [KAWTHAR]), 'shaky').newEmblems).toEqual([108]);
    // Forgotten lines are not memorized, so they earn no emblem yet.
    expect(run(emptySnapshot(), taskOf('new', [KAWTHAR]), 'weak').newEmblems).toEqual([]);
  });

  it('does not list a surah that was already complete', () => {
    const snapshot = withRows(emptySnapshot(), memorizedRows({ ranges: [NAS], strength: 0.9, reviewedDaysAgo: 1 }));
    expect(run(snapshot, taskOf('old', [NAS]), 'solid').newEmblems).toEqual([]);
  });

  it('does not list a surah that is still incomplete', () => {
    const out = run(emptySnapshot(), taskOf('new', [{ start: NAS.start, end: NAS.end - 1 }]), 'solid');
    expect(out.newEmblems).toEqual([]);
  });
});

describe('applyRecitation pace samples', () => {
  // Al-Mulk: about two and a half pages, long enough for a plausible timed review.
  const MULK = surahRange(67);
  const task = taskOf('old', [MULK], { minutes: 4 });
  const snapshot = withRows(emptySnapshot(), memorizedRows({ ranges: [MULK], strength: 0.9, reviewedDaysAgo: 1 }));
  const timed = (seconds: number | null, over: Partial<Parameters<typeof applyRecitation>[0]> = {}) =>
    applyRecitation({ snapshot, task, rating: 'solid', time: NOW, startedAt: NOW - 600_000, day: DAY, settings, log: [], seconds, pace: NO_PACE, ...over });

  it('gives no sample when the reciter did not time it, whenever it began', () => {
    const out = timed(null);
    expect(out.sample).toBeNull();
    expect(out.pace).toBeNull();
    expect(out.tunedSettings).toBeNull();
  });

  it('gives no sample under 20 seconds, or without a pace model', () => {
    expect(timed(19).sample).toBeNull();
    expect(timed(300, { pace: null }).sample).toBeNull();
  });

  it('records a timed review as a review sample and moves the review speed most', () => {
    const out = timed(600);
    expect(out.sample).toMatchObject({ kind: 'review', seconds: 600, rating: 'solid', at: NOW });
    expect(out.pace!.samples).toHaveLength(1);
    const { speed } = out.tunedSettings!;
    expect(speed.review).toBeGreaterThan(1);
    // New lines only borrow from review, at lower weight.
    expect(speed.fresh).toBeGreaterThanOrEqual(1);
    expect(speed.fresh).toBeLessThan(speed.review);
    expect(out.tunedSettings!.minutes).toBe(settings.minutes);
  });

  it('records new lines as a new-lines sample', () => {
    const out = applyRecitation({ snapshot: emptySnapshot(), task: taskOf('new', [{ start: MULK.start, end: MULK.start + 4 }]), rating: 'solid', time: NOW, startedAt: 0, day: DAY, settings, log: [], seconds: 3000, pace: NO_PACE });
    expect(out.sample?.kind).toBe('fresh');
    expect(out.tunedSettings!.speed.fresh).toBeGreaterThan(1);
  });

  it('does not mutate the settings it was given', () => {
    const before = JSON.stringify(settings);
    timed(600);
    expect(JSON.stringify(settings)).toBe(before);
  });
});
