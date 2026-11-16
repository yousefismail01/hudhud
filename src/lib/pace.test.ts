import { AYAH_LINES, type AyahRange, surahRange } from '@/data/quran';
import {
  addSample,
  DEFAULT_SPEEDS,
  estimate,
  NO_PACE,
  type PaceKind,
  type PaceSample,
  type PaceState,
  paceView,
  perLineText,
  readPace,
  sampleOf,
  SECONDS_PER_LINE,
  SHOWN_SECONDS_PER_LINE,
  speedOf,
  speedsFrom,
  SUFFICIENT_SAMPLES,
} from '@/lib/pace';
import { assumedCost, buildPlan, DEFAULT_SETTINGS, type PlanSettings, type Task } from '@/lib/plan';
import { emptySnapshot, withRows } from '@/lib/snapshot';
import { AyahState, type Confidence, DAY_MS } from '@/lib/strength';
import { juz, memorizedRows, NOW, rowsFor, snapshotOf } from '@/lib/testing';

const MULK = surahRange(67);
const linesOf = (r: AyahRange) => {
  let n = 0;
  for (let id = r.start; id <= r.end; id++) n += AYAH_LINES[id];
  return n;
};
const review: Task = { id: 'old', kind: 'old', title: 'Al-Mulk', subtitle: '', ranges: [MULK], noor: 40, minutes: 4, done: false };
const solidMulk = withRows(emptySnapshot(), memorizedRows({ ranges: [MULK], strength: 1, reviewedDaysAgo: 0 }));

/** A sample of `kind` whose pace is `ratio` times the assumption. */
function sample(kind: PaceKind, ratio: number, at: number, rating: Confidence = 'solid'): PaceSample {
  return { kind, lines: 10, assumed: 5, seconds: ratio * 5 * 60, rating, at };
}
const stateOf = (samples: PaceSample[], prior = DEFAULT_SPEEDS): PaceState => ({ prior, samples });
const many = (kind: PaceKind, ratio: number, n: number, from = 0) => Array.from({ length: n }, (_, i) => sample(kind, ratio, NOW + (from + i) * 1000));

describe('assumed cost', () => {
  it('is the plan assumptions, matching what Settings shows a line', () => {
    const r = assumedCost(review, solidMulk, NOW).review;
    expect((r.minutes / r.lines) * 60).toBeCloseTo(SHOWN_SECONDS_PER_LINE.review, 6);
    const fresh = assumedCost({ ...review, kind: 'new', id: 'new' }, emptySnapshot(), NOW).fresh;
    expect((fresh.minutes / fresh.lines) * 60).toBeCloseTo(SHOWN_SECONDS_PER_LINE.fresh, 6);
    const relearn = assumedCost({ ...review, kind: 'new', id: 'new', relearn: true }, emptySnapshot(), NOW).relearn;
    expect((relearn.minutes / relearn.lines) * 60).toBeCloseTo(SHOWN_SECONDS_PER_LINE.relearn, 6);
  });

  it('costs shaky material at twice the strong rate', () => {
    const shaky = withRows(emptySnapshot(), memorizedRows({ ranges: [MULK], strength: 0.4, reviewedDaysAgo: 0 }));
    expect(assumedCost(review, shaky, NOW).review.minutes).toBeCloseTo(2 * assumedCost(review, solidMulk, NOW).review.minutes, 6);
  });

  it('splits relearning from the new lines that follow it, and counts a long ayah by its part', () => {
    const first = { start: MULK.start, end: MULK.start + 9 };
    const rest = { start: MULK.start + 10, end: MULK.end };
    const task: Task = { ...review, id: 'new', kind: 'new', relearn: true, then: { title: '', ranges: [rest], minutes: 0 } };
    const cost = assumedCost(task, emptySnapshot(), NOW);
    expect(cost.relearn.lines).toBeCloseTo(linesOf(first), 6);
    expect(cost.fresh.lines).toBeCloseTo(linesOf(rest), 6);
    const part = assumedCost({ ...review, id: 'new', kind: 'new', ranges: [{ start: 282 + 7, end: 282 + 7 }], part: { ayah: 289, index: 1, of: 4 } }, emptySnapshot(), NOW);
    expect(part.fresh.lines).toBeCloseTo(AYAH_LINES[289] / 4, 6);
  });
});

describe('sampleOf', () => {
  const lines = linesOf(MULK);
  const of = (seconds: number | null, rating: Confidence = 'solid') => sampleOf({ task: review, snapshot: solidMulk, now: NOW, seconds, rating });

  it('records a plausible timed review', () => {
    const s = of(lines * 8)!;
    expect(s.kind).toBe('review');
    expect(s.lines).toBeCloseTo(lines, 6);
    expect(s.seconds / 60 / s.assumed).toBeCloseTo(8 / 6, 2);
  });

  it('gives nothing untimed or for a tap through', () => {
    expect(of(null)).toBeNull();
    expect(of(19)).toBeNull();
  });

  it('rejects a pace too fast to have been recited, or one left running', () => {
    expect(of(lines * (SECONDS_PER_LINE.review.min - 0.1))).toBeNull();
    expect(of(lines * SECONDS_PER_LINE.review.min)).not.toBeNull();
    expect(of(lines * SECONDS_PER_LINE.review.max)).not.toBeNull();
    expect(of(lines * (SECONDS_PER_LINE.review.max + 1))).toBeNull();
    // An hour on Al-Mulk: the phone lay open.
    expect(of(3600)).toBeNull();
  });

  it('judges new lines by the new-lines bounds', () => {
    const task: Task = { ...review, id: 'new', kind: 'new', ranges: [{ start: MULK.start, end: MULK.start + 4 }] };
    const l = linesOf(task.ranges[0]);
    const at = (s: number) => sampleOf({ task, snapshot: emptySnapshot(), now: NOW, seconds: s, rating: 'solid' });
    expect(at(l * 10)).toBeNull(); // 10 s a line: read, not memorized
    expect(at(l * 200)?.kind).toBe('fresh');
    expect(at(l * 1000)).toBeNull();
  });

  it('gives nothing for a review of material not memorized', () => {
    expect(sampleOf({ task: review, snapshot: emptySnapshot(), now: NOW, seconds: 300, rating: 'solid' })).toBeNull();
  });
});

describe('estimate', () => {
  it('is the prior with no samples', () => {
    expect(speedOf(NO_PACE)).toEqual({ review: 1, fresh: 1, relearn: 1 });
    expect(speedOf(stateOf([], { review: 1.4, fresh: 0.8, relearn: 0.8 }))).toEqual({ review: 1.4, fresh: 0.8, relearn: 0.8 });
    expect(estimate(NO_PACE).review.confidence).toBe(0);
  });

  it('blends towards the reciter by how many samples there are', () => {
    const at = (n: number) => estimate(stateOf(many('review', 2, n))).review;
    // A handful: still mostly the assumption.
    expect(at(3).speed).toBeCloseTo(Math.pow(2, 3 / SUFFICIENT_SAMPLES), 2);
    expect(at(3).speed).toBeLessThan(Math.SQRT2);
    expect(at(3).confidence).toBeCloseTo(3 / SUFFICIENT_SAMPLES, 6);
    for (let n = 1; n < SUFFICIENT_SAMPLES; n++) expect(at(n).speed).toBeLessThan(at(n + 1).speed);
    // Sufficient: the reciter's own figure.
    expect(at(SUFFICIENT_SAMPLES).speed).toBeCloseTo(2, 6);
    expect(at(SUFFICIENT_SAMPLES).confidence).toBe(1);
    expect(at(20).speed).toBeCloseTo(2, 6);
  });

  it('blends with the prior it was given, not the defaults', () => {
    const prior = { review: 1.5, fresh: 1, relearn: 1 };
    expect(estimate(stateOf(many('review', 1.5, 2), prior)).review.speed).toBeCloseTo(1.5, 6);
  });

  it('is not moved by one wild session', () => {
    const steady = many('review', 1.2, 9);
    const wild = [...steady, sample('review', 8, NOW + 99_000)];
    expect(estimate(stateOf(wild)).review.speed).toBeCloseTo(1.2, 6);
    const quick = [...steady, sample('review', 0.2, NOW + 99_000)];
    expect(estimate(stateOf(quick)).review.speed).toBeCloseTo(1.2, 6);
  });

  it('follows a real change of pace, newest first', () => {
    const changed = [...many('review', 2, 10), ...many('review', 1, 8, 10)];
    expect(estimate(stateOf(changed)).review.speed).toBeCloseTo(1, 6);
  });

  it('does not learn from "Forgot" that the reciter is fast, but does that they are slow', () => {
    const steady = many('fresh', 1.5, SUFFICIENT_SAMPLES);
    const fastForgot = [...steady, ...Array.from({ length: 6 }, (_, i) => sample('fresh', 0.4, NOW + (50 + i) * 1000, 'weak'))];
    expect(estimate(stateOf(fastForgot)).fresh.speed).toBeCloseTo(1.5, 6);
    expect(estimate(stateOf(fastForgot)).fresh.samples).toBe(SUFFICIENT_SAMPLES);
    const slowForgot = [...steady, ...Array.from({ length: 12 }, (_, i) => sample('fresh', 3, NOW + (50 + i) * 1000, 'weak'))];
    expect(estimate(stateOf(slowForgot)).fresh.speed).toBeGreaterThan(1.5);
    // Only fast "Forgot" samples: the prior stands.
    expect(estimate(stateOf(Array.from({ length: 5 }, (_, i) => sample('fresh', 0.3, NOW + i, 'weak')))).fresh.speed).toBe(1);
  });

  it('lets a kind with no data borrow the others at lower confidence', () => {
    const e = estimate(stateOf(many('review', 2, SUFFICIENT_SAMPLES)));
    expect(e.fresh.speed).toBeCloseTo(Math.SQRT2, 2);
    expect(e.fresh.confidence).toBeCloseTo(0.5, 6);
    expect(e.fresh.samples).toBe(0);
    // Its own data wins once it has enough.
    const own = estimate(stateOf([...many('review', 2, SUFFICIENT_SAMPLES), ...many('fresh', 0.8, SUFFICIENT_SAMPLES, 100)]));
    expect(own.fresh.speed).toBeCloseTo(0.8, 6);
    // A kind with a few samples of its own does not borrow: quick new lines leave review alone.
    const some = estimate(stateOf([...many('review', 1, 1), ...many('fresh', 0.2, SUFFICIENT_SAMPLES, 100)]));
    expect(some.review.speed).toBe(1);
  });

  it('keeps the multiplier within bounds whatever the data', () => {
    expect(estimate(stateOf(many('review', 100, 10))).review.speed).toBe(4);
    expect(estimate(stateOf(many('review', 0.01, 10))).review.speed).toBe(0.25);
  });
});

describe('convergence to a reciter’s true pace', () => {
  /** A deterministic noise in [-1, 1]. */
  const noise = (i: number) => {
    const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
    return (x - Math.floor(x)) * 2 - 1;
  };

  for (const truth of [0.6, 1.8]) {
    it(`reaches a ${truth < 1 ? 'fast' : 'slow'} reciter (×${truth}) within 10% in 10 timed reviews, through noise and a wild session`, () => {
      const lines = linesOf(MULK);
      let state = NO_PACE;
      const errors: number[] = [];
      for (let day = 0; day < 10; day++) {
        // ±25% day to day; on day 4 the phone was left open (rejected), on day 6 a rushed session (kept, a wild sample).
        let seconds = truth * SHOWN_SECONDS_PER_LINE.review * lines * (1 + 0.25 * noise(day + truth * 10));
        if (day === 4) seconds = 3600;
        if (day === 6) seconds = truth * SHOWN_SECONDS_PER_LINE.review * lines * 0.6;
        const s = sampleOf({ task: review, snapshot: solidMulk, now: NOW + day * DAY_MS, seconds, rating: 'solid' });
        if (s) state = addSample(state, s);
        errors.push(Math.abs(speedOf(state).review / truth - 1));
      }
      expect(state.samples).toHaveLength(9);
      expect(errors[errors.length - 1]).toBeLessThan(0.1);
      // And it got there steadily: by the fifth session it is at least halfway.
      expect(errors[4]).toBeLessThan(Math.abs(truth - 1) / truth);
    });
  }
});

describe('readPace', () => {
  it('reads missing or unreadable as no samples, with the fallback prior', () => {
    const prior = { review: 1.3, fresh: 0.9, relearn: 0.9 };
    for (const text of [null, undefined, '', 'not json', '42', '[]', 'null', '{"samples":"x"}']) {
      expect(readPace(text, prior)).toEqual({ prior, samples: [] });
    }
  });

  it('drops damaged samples and bad prior values, keeps the rest', () => {
    const good = sample('review', 1.2, NOW);
    const text = JSON.stringify({
      prior: { review: 'fast', fresh: -1, relearn: 1.5 },
      samples: [good, { ...good, kind: 'page' }, { ...good, seconds: 'x' }, { ...good, assumed: 0 }, { ...good, rating: 'great' }, null, 7],
    });
    expect(readPace(text)).toEqual({ prior: { review: 1, fresh: 1, relearn: 1.5 }, samples: [good] });
  });

  it('round-trips, and stays bounded in size', () => {
    let state = NO_PACE;
    for (let i = 0; i < 200; i++) state = addSample(state, sample((['review', 'fresh', 'relearn'] as const)[i % 3], 1 + (i % 5) / 10, NOW + i));
    expect(state.samples.length).toBeLessThanOrEqual(72);
    expect(readPace(JSON.stringify(state))).toEqual(state);
    // The newest are the ones kept.
    expect(Math.max(...state.samples.map((s) => s.at))).toBe(NOW + 199);
    expect(JSON.stringify(state).length).toBeLessThan(8000);
  });
});

describe('speedsFrom', () => {
  it('takes an existing reciter’s speeds as the prior, relearning following new lines', () => {
    expect(speedsFrom({ review: 1.4, fresh: 0.7 })).toEqual({ review: 1.4, fresh: 0.7, relearn: 0.7 });
    expect(speedsFrom({ review: 1.4, fresh: 0.7, relearn: 1.1 })).toEqual({ review: 1.4, fresh: 0.7, relearn: 1.1 });
    expect(speedsFrom({ review: Number.NaN, fresh: 0 })).toEqual(DEFAULT_SPEEDS);
  });
});

describe('paceView', () => {
  it('shows each kind a line, "about" until it has enough of its own samples', () => {
    const empty = paceView(NO_PACE);
    expect(empty.atDefaults).toBe(true);
    expect(empty.review.sure).toBe(false);
    expect(perLineText(empty.review.secondsPerLine)).toBe('6 sec');
    expect(perLineText(empty.fresh.secondsPerLine)).toBe('4 min');
    expect(perLineText(empty.relearn.secondsPerLine)).toBe('2 min');
    const learned = paceView(stateOf(many('review', 1.5, SUFFICIENT_SAMPLES)));
    expect(learned.review.sure).toBe(true);
    expect(perLineText(learned.review.secondsPerLine)).toBe('9 sec');
    expect(learned.atDefaults).toBe(false);
    expect(paceView(stateOf([], { review: 1.2, fresh: 1, relearn: 1 })).atDefaults).toBe(false);
  });

  it('writes a line’s time short', () => {
    expect(perLineText(0.2)).toBe('1 sec');
    expect(perLineText(59)).toBe('59 sec');
    expect(perLineText(60)).toBe('1 min');
    expect(perLineText(150)).toBe('2.5 min');
    expect(perLineText(13 * 60)).toBe('13 min');
  });
});

describe('plan costs follow the pace model', () => {
  const at = (state: PaceState, base: PlanSettings = DEFAULT_SETTINGS): PlanSettings => ({ ...base, speed: speedOf(state) });
  const known = snapshotOf([{ ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 3 }]);
  const minutesOf = (tasks: Task[], kind: Task['kind']) => tasks.filter((t) => t.kind === kind).reduce((sum, t) => sum + (t.minutes ?? 0), 0);
  const newLines = (tasks: Task[]) => tasks.filter((t) => t.kind === 'new').reduce((sum, t) => sum + t.ranges.reduce((s, r) => s + linesOf(r), 0), 0);

  it('builds exactly the default plan with no samples', () => {
    expect(buildPlan(known, at(NO_PACE), NOW)).toEqual(buildPlan(known, DEFAULT_SETTINGS, NOW));
  });

  it('gives a slow reviewer more review minutes and leaves less for new lines', () => {
    const slow = stateOf(many('review', 2, SUFFICIENT_SAMPLES));
    const base = buildPlan(known, DEFAULT_SETTINGS, NOW);
    const plan = buildPlan(known, at(slow), NOW);
    expect(minutesOf(plan, 'old') + minutesOf(plan, 'recent')).toBeGreaterThanOrEqual(minutesOf(base, 'old') + minutesOf(base, 'recent'));
    expect(newLines(plan)).toBeLessThan(newLines(base));
  });

  it('sizes new lines by the new-lines pace, and relearning by its own', () => {
    const fast = stateOf(many('fresh', 0.5, SUFFICIENT_SAMPLES));
    expect(newLines(buildPlan(emptySnapshot(), at(fast), NOW))).toBeGreaterThan(newLines(buildPlan(emptySnapshot(), DEFAULT_SETTINGS, NOW)));
    const forgotten = withRows(
      emptySnapshot(),
      rowsFor([juz(30)], { state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW }),
    );
    const slowRelearn = stateOf(many('relearn', 2, SUFFICIENT_SAMPLES));
    const relearnLines = (s: PlanSettings) => newLines(buildPlan(forgotten, s, NOW).filter((t) => t.relearn));
    expect(relearnLines(at(slowRelearn))).toBeLessThan(relearnLines(DEFAULT_SETTINGS));
  });
});
