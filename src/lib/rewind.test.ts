import type { AyahRange } from '@/data/quran';
import { NO_KHATM, type KhatmState } from '@/lib/khatm';
import { ayahAfter, NO_PRIOR, type Prior } from '@/lib/recitation';
import {
  deletionCase,
  eventOfEdit,
  evidenceOfLog,
  evidenceOfUndo,
  recitedOf,
  eventOfUndo,
  DELETION_WORDS,
  type HistoryEvent,
  isNone,
  khatmBack,
  laterKhatmReading,
  priorsOf,
  readEditUndo,
  readKeptEdit,
  readingUndo,
  readUndo,
  rewind,
  runsOf,
  settingBack,
  shortStrength,
  type Undo,
} from '@/lib/rewind';
import { evidenceOf, writeEvidence } from '@/lib/memory-model';
import { emptySnapshot, withRows } from '@/lib/snapshot';
import { rowsFor } from '@/lib/testing';
import { AyahState, type AyahStateValue, type Confidence, DAY_MS, type SettleRun, settleGapIn } from '@/lib/strength';

const DAY = 86_400_000;
const START = new Date(2026, 0, 5, 12).getTime();
const IDS = 24;

/** A small deterministic generator (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Spec = { recite: { isNew: boolean; rating: Confidence; parts?: [number, number, Confidence][]; settle?: SettleRun[]; ranges: AyahRange[]; time: number } } | { edit: Map<number, Prior>; time: number };

function randomPrior(r: () => number, time: number): Prior {
  const x = r();
  if (x < 0.3) return NO_PRIOR;
  if (x < 0.4) return { state: AyahState.Memorizing, strength: 0, reviewedAt: 0, memorizedAt: 0 };
  if (x < 0.5) return { state: AyahState.NotStarted, strength: 0, reviewedAt: time - Math.floor(r() * 5) * DAY, memorizedAt: 0 };
  const strengths = [0.3, 0.6, 0.9, 0.95, 1];
  return { state: AyahState.Memorized, strength: Math.fround(strengths[Math.floor(r() * strengths.length)]), reviewedAt: time - Math.floor(r() * 40) * DAY, memorizedAt: time - Math.floor(r() * 400) * DAY };
}

function randomRange(r: () => number): AyahRange {
  const start = 1 + Math.floor(r() * IDS);
  const end = Math.min(IDS, start + Math.floor(r() * 8));
  return { start, end };
}

function scenario(seed: number, withParts = false) {
  const r = rng(seed);
  const initial = new Map<number, Prior>();
  for (let id = 1; id <= IDS; id++) initial.set(id, randomPrior(r, START));
  const specs: Spec[] = [];
  let time = START;
  const n = 4 + Math.floor(r() * 10);
  for (let i = 0; i < n; i++) {
    // Several a day, or days apart: spacing decides firm and settled.
    time += r() < 0.4 ? Math.floor(r() * 3 * 3_600_000) : Math.floor(1 + r() * 20) * DAY;
    if (r() < 0.2) {
      const edit = new Map<number, Prior>();
      const range = randomRange(r);
      const row = randomPrior(r, time);
      for (let id = range.start; id <= range.end; id++) edit.set(id, row);
      specs.push({ edit, time });
    } else {
      const ratings: Confidence[] = ['solid', 'solid', 'shaky', 'weak'];
      const ranges = [randomRange(r), ...(r() < 0.3 ? [randomRange(r)] : [])];
      const recite: Extract<Spec, { recite: unknown }>['recite'] = { isNew: r() < 0.4, rating: ratings[Math.floor(r() * ratings.length)], ranges, time };
      // Parts rated apart (lib/rate-parts): a stretch inside the ranges with a rating of its own.
      if (withParts && r() < 0.6) {
        const within = ranges[0];
        const start = within.start + Math.floor(r() * (within.end - within.start + 1));
        const end = Math.min(within.end, start + Math.floor(r() * 3));
        recite.parts = [[start, end, ratings[Math.floor(r() * ratings.length)]]];
      }
      // A settling gap kept with every other review (E21), from 5 to 13 days, on its first range: worked out from the
      // seed and the step, not drawn, so the histories are the same as before it was added.
      if (i % 2 === 0) recite.settle = [[ranges[0].start, ranges[0].end, 5 + ((seed + i) % 9)]];
      specs.push({ recite });
    }
  }
  return { initial, specs, r };
}

/** Applies the specs in order, keeping what each replaced, as the store does. */
function forward(initial: Map<number, Prior>, specs: Spec[]): { state: Map<number, Prior>; events: HistoryEvent[] } {
  const state = new Map(initial);
  const events: HistoryEvent[] = [];
  specs.forEach((spec, i) => {
    const before = new Map<number, Prior>();
    if ('edit' in spec) {
      for (const [id, row] of spec.edit) {
        before.set(id, state.get(id)!);
        state.set(id, { ...row, strength: Math.fround(row.strength) });
      }
      events.push({ seq: i + 1, before, edit: spec.edit });
      return;
    }
    const seen = new Set<number>();
    for (const range of spec.recite.ranges) {
      for (let id = range.start; id <= range.end; id++) {
        if (seen.has(id)) continue;
        seen.add(id);
        const rating = spec.recite.parts?.find(([a, b]) => a <= id && id <= b)?.[2] ?? spec.recite.rating;
        const next = ayahAfter(state.get(id)!, spec.recite.isNew, rating, spec.recite.time, settleGapIn(spec.recite.settle, id));
        if (!next) continue;
        before.set(id, state.get(id)!);
        // The snapshot keeps strength as a 32-bit float, and the next recitation reads that.
        state.set(id, { ...next, strength: Math.fround(next.strength) });
      }
    }
    events.push({ seq: i + 1, before, recite: spec.recite });
  });
  return { state, events };
}

const key = (p: Prior) => (isNone(p) ? 'none' : `${p.state}/${p.strength}/${p.reviewedAt}/${p.memorizedAt}`);
const view = (state: Map<number, Prior>) => [...state].sort((a, b) => a[0] - b[0]).map(([id, p]) => `${id}:${key(p)}`);

/** The state after deleting event `seq` from `events`, applied to `state`, with the later events' kept rows updated. */
function remove(state: Map<number, Prior>, events: HistoryEvent[], seq: number) {
  const target = events.find((e) => e.seq === seq)!;
  const { priors, changed } = rewind(target, events.filter((e) => e.seq > seq));
  const next = new Map(state);
  for (const [id, p] of priors) next.set(id, p);
  const byseq = new Map(changed.map((e) => [e.seq, e]));
  return { state: next, events: events.filter((e) => e.seq !== seq).map((e) => byseq.get(e.seq) ?? e) };
}

describe('rewind', () => {
  it('deleting any entry gives exactly the history without it, ayah by ayah (300 random histories)', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const { initial, specs, r } = scenario(seed);
      const { state, events } = forward(initial, specs);
      const drop = Math.floor(r() * specs.length);
      const { state: after } = remove(state, events, drop + 1);
      const reference = forward(initial, specs.filter((_, i) => i !== drop)).state;
      expect([seed, ...view(after)]).toEqual([seed, ...view(reference)]);
    }
  });

  it('with parts rated apart, deleting any entry gives the history without it, each ayah by the rating it got (300 histories)', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const { initial, specs, r } = scenario(seed * 104_729, true);
      const { state, events } = forward(initial, specs);
      const drop = Math.floor(r() * specs.length);
      const { state: after } = remove(state, events, drop + 1);
      const reference = forward(initial, specs.filter((_, i) => i !== drop)).state;
      expect([seed, ...view(after)]).toEqual([seed, ...view(reference)]);
    }
  });

  it('keeps the parts in the undo, and reads them back as the replay needs them', () => {
    const undo: Undo = { p: { n: 0, r: 'solid', q: [[3, 5, 'weak']], b: [[1, 6, AyahState.Memorized, 0.9, START, START]] }, t: 'old' };
    const read = readUndo(JSON.stringify(undo));
    expect(read).toEqual(undo);
    expect(eventOfUndo(4, START + DAY, read!.p!)).toMatchObject({ recite: { rating: 'solid', parts: [[3, 5, 'weak']] } });
    expect(readUndo(JSON.stringify({ p: { ...undo.p, q: [[3, 5, 'great']] } }))).toBeNull();
  });

  it('a check kept beside the edits replays as the review it was', () => {
    const c = { c: { n: 0 as const, r: 'shaky' as const, b: [[1, 2, AyahState.Memorized, 0.9, START, START]] as [number, number, AyahStateValue, number, number, number][] } };
    const kept = readKeptEdit(JSON.stringify(c));
    expect(kept).toEqual(c);
    expect(eventOfEdit(7, kept!, START + DAY)).toMatchObject({ seq: 7, recite: { isNew: false, rating: 'shaky', ranges: [{ start: 1, end: 2 }], time: START + DAY } });
    expect(readKeptEdit(JSON.stringify({ a: [[1, 2]], b: [[1, 2]] }))).toEqual({ a: [[1, 2]], b: [[1, 2]] });
    expect(readKeptEdit(JSON.stringify({ c: { n: 2 } }))).toBeNull();
  });

  it('deleting two, one after the other, gives the history without both: the kept rows follow', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const { initial, specs, r } = scenario(seed * 7919);
      const { state, events } = forward(initial, specs);
      const first = Math.floor(r() * specs.length);
      let second = Math.floor(r() * specs.length);
      if (second === first) second = (first + 1) % specs.length;
      const once = remove(state, events, first + 1);
      const twice = remove(once.state, once.events, second + 1);
      const reference = forward(initial, specs.filter((_, i) => i !== first && i !== second)).state;
      expect([seed, ...view(twice.state)]).toEqual([seed, ...view(reference)]);
    }
  });

  it('settling (E21): each review settles by the gap kept with it, and a deletion replays the rest by theirs', () => {
    const id = 3;
    const initial = new Map<number, Prior>([[id, { state: AyahState.Memorized, strength: Math.fround(0.95), reviewedAt: START, memorizedAt: START - 200 * DAY }]]);
    const solid = (days: number, gap?: number): Spec => ({ recite: { isNew: false, rating: 'solid', ranges: [{ start: id, end: id }], time: START + days * DAY, ...(gap ? { settle: [[id, id, gap]] as SettleRun[] } : {}) } });
    const cases: [Spec[], number, number, number][] = [
      // [history, entry deleted (1-based), strength with it, strength without it]
      [[solid(12, 12), solid(20, 12)], 1, 1, 1], // the settling review deleted: the next, 20 days after START, settles in its place
      [[solid(12, 12), solid(15, 16)], 1, 1, 1], // the next kept 16 (capped at 14): 15 days after START still settles
      [[solid(12, 12), solid(13, 16)], 1, 1, 0.95], // 13 days, against its own 14: the replay does not settle it
      [[solid(5, 12), solid(13, 12)], 1, 0.95, 1], // the review too soon deleted: the next is 13 days after START, past its 12
      [[solid(12), solid(20)], 1, 0.95, 1], // no gap kept: 14 days, as before E21
      [[solid(12, 12), solid(13, 12)], 2, 1, 1], // a later review deleted: the settling one stands
      [[solid(6, 12), solid(11, 12)], 2, 0.95, 0.95], // nothing qualifies with or without it
    ];
    for (const [specs, drop, withIt, without] of cases) {
      const { state, events } = forward(initial, specs);
      expect(state.get(id)!.strength).toBeCloseTo(withIt, 6);
      const { state: after } = remove(state, events, drop);
      const reference = forward(initial, specs.filter((_, i) => i !== drop - 1)).state;
      expect(view(after)).toEqual(view(reference));
      expect(after.get(id)!.strength).toBeCloseTo(without, 6);
    }
  });

  it('settling gaps (E21): kept in the undo, read back, a damaged field dropped (14 days) and the entry kept', () => {
    const undo: Undo = { p: { n: 0, r: 'solid', s: [[3, 5, 12]], b: [[3, 5, AyahState.Memorized, 0.95, START, START]] }, t: 'old' };
    const read = readUndo(JSON.stringify(undo));
    expect(read).toEqual(undo);
    expect(eventOfUndo(4, START + DAY, read!.p!)).toMatchObject({ recite: { settle: [[3, 5, 12]] } });
    for (const s of [[[3, 5, 'x']], [[5, 3, 12]], [[3, 5, 14]], [[3, 5, 0]], 'x', [[0, 5, 12]]]) {
      const bad = readUndo(JSON.stringify({ ...undo, p: { ...undo.p, s } }));
      expect(bad?.p).toEqual({ n: 0, r: 'solid', b: undo.p!.b });
    }
    expect(readUndo(JSON.stringify({ ...undo, p: { ...undo.p, s: undefined } }))?.p?.s).toBeUndefined();
  });

  it('deleting the last entry puts back exactly what it replaced', () => {
    const before = new Map<number, Prior>([[5, { state: AyahState.Memorized, strength: Math.fround(0.6), reviewedAt: START - 3 * DAY, memorizedAt: START - 90 * DAY }]]);
    const event: HistoryEvent = { seq: 9, before, recite: { isNew: false, rating: 'solid', ranges: [{ start: 5, end: 5 }], time: START } };
    expect(rewind(event, []).priors.get(5)).toEqual(before.get(5));
  });

  it('keeps solid earned by spacing honest: a later review gap is measured from the review before the deleted one', () => {
    // Day 0 solid at 0.9, day 2 (deleted), day 7: without day 2 the gap is 7 days, so the page turns firm.
    const start: Prior = { state: AyahState.Memorized, strength: Math.fround(0.9), reviewedAt: START, memorizedAt: START - 100 * DAY };
    const specs: Spec[] = [
      { recite: { isNew: false, rating: 'solid', ranges: [{ start: 1, end: 1 }], time: START + 2 * DAY } },
      { recite: { isNew: false, rating: 'solid', ranges: [{ start: 1, end: 1 }], time: START + 7 * DAY } },
    ];
    const { state, events } = forward(new Map([[1, start]]), specs);
    expect(state.get(1)!.strength).toBe(Math.fround(0.95));
    const { state: after } = remove(state, events, 1);
    expect(after.get(1)!.strength).toBe(Math.fround(0.95));
    expect(after.get(1)!.reviewedAt).toBe(START + 7 * DAY);
  });
});

describe('runs', () => {
  it('writes strength as the shortest decimal of the same 32-bit float, and reads it back as that float', () => {
    for (const x of [0.9, 0.95, 1, 0.6, 0.3, 0.123456789, 0.8999999761581421]) {
      const short = shortStrength(Math.fround(x));
      expect(Math.fround(short)).toBe(Math.fround(x));
      expect(String(short).length).toBeLessThanOrEqual(11);
    }
    expect(shortStrength(Math.fround(0.9))).toBe(0.9);
    const m = new Map<number, Prior>([[3, { state: AyahState.Memorized, strength: Math.fround(0.95), reviewedAt: 5, memorizedAt: 1 }]]);
    expect(priorsOf(runsOf(m)).get(3)!.strength).toBe(Math.fround(0.95));
  });

  it('round-trips, alike neighbours in one run and no row in two numbers', () => {
    const m = new Map<number, Prior>();
    const row: Prior = { state: AyahState.Memorized as AyahStateValue, strength: Math.fround(0.9), reviewedAt: START, memorizedAt: START - DAY };
    for (let id = 10; id <= 20; id++) m.set(id, row);
    for (let id = 21; id <= 25; id++) m.set(id, NO_PRIOR);
    m.set(40, { ...row, strength: Math.fround(0.6) });
    const runs = runsOf(m);
    expect(runs).toEqual([
      [10, 20, 2, 0.9, START, START - DAY],
      [21, 25],
      [40, 40, 2, 0.6, START, START - DAY],
    ]);
    expect([...priorsOf(runs)].map(([id, p]) => [id, key(p)])).toEqual([...m].map(([id, p]) => [id, key(p)]));
  });

  it('reads what it wrote and refuses damage', () => {
    const undo: Undo = { p: { n: 0, r: 'shaky', g: [[1, 9]], b: [[1, 7, 2, 0.9, START, 0]] }, t: 'old', w: [12, 40], m: ['g1'] };
    expect(readUndo(JSON.stringify(undo))).toEqual(undo);
    expect(readUndo('{')).toBeNull();
    expect(readUndo(JSON.stringify({ p: { n: 2, r: 'solid', g: [], b: [] } }))).toBeNull();
    expect(readUndo(JSON.stringify({ p: { n: 0, r: 'solid', g: [[1, 2]], b: [[3, 1]] } }))).toBeNull();
    expect(readEditUndo(JSON.stringify({ a: [[1, 2]], b: [[1, 2, 2, 0.6, 1, 1]] }))).toEqual({ a: [[1, 2]], b: [[1, 2, 2, 0.6, 1, 1]] });
    expect(readEditUndo('null')).toBeNull();
  });
});

describe('beside progress', () => {
  const khatm = (position: number, completed = 0): KhatmState => ({ current: { started: '2026-11-01', position, pace: { by: 'amount', unit: 'juz', count: 1 }, today: null }, completed, lastFinished: null });

  it('unreads in the khatm what the session alone read', () => {
    const undo = readingUndo(khatm(100), 100, khatm(300))!;
    expect(undo).toEqual({ s: '2026-11-01', f: 100, t: 300, c: 0 });
    expect(khatmBack(khatm(300), undo)?.current?.position).toBe(100);
    // A later session read on from it: what it read stays read, and only this one's ayahs are unread.
    expect(khatmBack(khatm(500), undo)?.current).toMatchObject({ position: 100, read: [{ start: 1, end: 99 }, { start: 300, end: 499 }] });
    // A later session read the same ayahs again: nothing changes.
    expect(khatmBack(khatm(500), undo, [{ start: 100, end: 299 }])).toBeNull();
    expect(khatmBack(khatm(500), undo, [{ start: 150, end: 299 }])?.current).toMatchObject({ position: 100, read: [{ start: 1, end: 99 }, { start: 150, end: 499 }] });
    // It finished the khatm: reading it again from where it began.
    const done: KhatmState = { current: null, completed: 1, lastFinished: '2026-11-17' };
    const finished = readingUndo(khatm(6000), 6000, done)!;
    expect(finished.b).toEqual(khatm(6000));
    expect(khatmBack(done, finished)).toEqual(khatm(6000));
    // The next one was started since: it stays.
    expect(khatmBack({ ...khatm(1, 1), current: { ...khatm(1).current!, started: '2026-11-18' } }, finished)).toBeNull();
    expect(readUndo(JSON.stringify({ k: undo }))).toEqual({ k: undo });
  });

  it('out of order: a session keeps what it added, and deleting it unreads only that', () => {
    const at = (read: { start: number; end: number }[]): KhatmState => ({ current: { started: '2026-11-01', position: 1, read, pace: { by: 'amount', unit: 'juz', count: 1 }, today: null }, completed: 0, lastFinished: null });
    // Juz 30 read first (ayahs 5673–6236), then a stretch overlapping it.
    const after = at([{ start: 5600, end: 6236 }]);
    const undo = readingUndo(at([{ start: 5673, end: 6236 }]), 5600, after, [{ start: 5600, end: 5672 }])!;
    expect(undo.a).toEqual([[5600, 5672]]);
    expect(readUndo(JSON.stringify({ k: undo }))).toEqual({ k: undo });
    expect(khatmBack(after, undo)?.current?.read).toEqual([{ start: 5673, end: 6236 }]);
    // A session that read nothing new: deleting it changes nothing in the khatm.
    expect(khatmBack(after, readingUndo(after, 6000, after, [])!)).toBeNull();
    // A later session of the same khatm read part of it again: that part stays read.
    const later = [{ undo: { k: { ...undo, a: [] }, r: { g: [[5650, 5680]] as [number, number][], a: 0, e: 1, s: null, k: true } } }];
    expect(laterKhatmReading(undo, later)).toEqual([{ start: 5650, end: 5680 }]);
    expect(deletionCase({ kind: 'read' }, { k: undo }, after, later)).toBe('reading');
    expect(khatmBack(after, undo, laterKhatmReading(undo, later))?.current?.read).toEqual([{ start: 5650, end: 6236 }]);
    // A malformed list of what it added is not a reading's undo.
    expect(readUndo(JSON.stringify({ k: { ...undo, a: [[9, 3]] } }))?.k).toBeUndefined();
  });

  it('a setting goes back only while it is what the entry left', () => {
    expect(settingBack([10, 40], 40, false)).toBe(10);
    expect(settingBack([10, 40], 55, false)).toBe(55);
    expect(settingBack([10, 40], 40, true)).toBe(40);
  });

  it('says in its confirmation what will happen, and nothing else', () => {
    expect(deletionCase({ kind: 'old' }, { p: { n: 0, r: 'solid', g: [], b: [] } }, NO_KHATM)).toBe('exact');
    expect(deletionCase({ kind: 'old' }, null, NO_KHATM)).toBe('older');
    expect(deletionCase({ kind: 'read' }, { k: readingUndo(khatm(1), 1, khatm(20))! }, khatm(20))).toBe('reading');
    // Read on from since: what it read is still unread again.
    expect(deletionCase({ kind: 'read' }, { k: readingUndo(khatm(1), 1, khatm(20))! }, khatm(90))).toBe('reading');
    // Another khatm now: it stays.
    expect(deletionCase({ kind: 'read' }, { k: readingUndo(khatm(1), 1, khatm(20))! }, { ...khatm(90), completed: 1 })).toBe('reading-stays');
    expect(deletionCase({ kind: 'read' }, null, khatm(90))).toBe('reading-stays');
    expect(deletionCase({ kind: 'read' }, {}, khatm(90))).toBe('plain');
    expect(DELETION_WORDS.older).toMatch(/progress for it stays/);
  });
});

describe('the memory model reads its evidence from the undo data (one record)', () => {
  const NOW = Date.UTC(2026, 5, 1, 12);
  const mulk = { start: 5242, end: 5271 };
  const before = withRows(emptySnapshot(), [
    ...rowsFor([{ start: 5242, end: 5256 }], { state: AyahState.Memorized, strength: 0.9, last_reviewed_at: NOW - 12 * DAY_MS, memorized_at: 1, updated_at: 1 }),
    ...rowsFor([{ start: 5257, end: 5271 }], { state: AyahState.Memorized, strength: 0.6, last_reviewed_at: NOW - 3 * DAY_MS, memorized_at: 1, updated_at: 1 }),
  ]);
  const rowsOf = (ranges: AyahRange[]) => rowsFor(ranges, { state: AyahState.Memorized, strength: 0.9, last_reviewed_at: NOW, memorized_at: 1, updated_at: NOW });

  test('a review gives what evidenceOf gave as it happened', () => {
    const p = recitedOf({ kind: 'old', ranges: [mulk] }, 'shaky', null, rowsOf([mulk]), before);
    expect(evidenceOfUndo(NOW, p)).toEqual([evidenceOf(before, [mulk], 'shaky', NOW)]);
    expect(evidenceOfLog([{ at: NOW, undo: JSON.stringify({ p }) }])).toEqual([evidenceOf(before, [mulk], 'shaky', NOW)]);
  });

  test('parts rated apart are their own evidence; new lines teach nothing', () => {
    const part = { start: 5257, end: 5271 };
    const p = recitedOf({ kind: 'old', ranges: [mulk] }, 'solid', [{ ranges: [part], rating: 'weak' }], rowsOf([mulk]), before);
    const got = evidenceOfUndo(NOW, p);
    expect(got.map((e) => e.rating).sort()).toEqual(['solid', 'weak']);
    expect(got.find((e) => e.rating === 'weak')).toEqual(evidenceOf(before, [part], 'weak', NOW));
    expect(evidenceOfUndo(NOW, recitedOf({ kind: 'new', ranges: [mulk] }, 'solid', null, rowsOf([mulk]), before))).toEqual([]);
  });

  test('rows without undo data fall back to the retired memory_log setting', () => {
    const old = evidenceOf(before, [mulk], 'solid', NOW - DAY_MS)!;
    const p = recitedOf({ kind: 'old', ranges: [mulk] }, 'shaky', null, rowsOf([mulk]), before);
    const legacy = writeEvidence([old, { ...old, at: NOW }]);
    // The entry at NOW keeps undo data, so its legacy copy is not counted twice.
    expect(evidenceOfLog([{ at: NOW, undo: JSON.stringify({ p }) }], legacy)).toEqual([old, evidenceOf(before, [mulk], 'shaky', NOW)]);
    expect(evidenceOfLog([], 'not json')).toEqual([]);
  });
});

describe('E32: a long ayah part writes nothing in a replay (PLAN §7.7)', () => {
  test('a part entry after a deleted edit leaves the ayah as the edit found it; a graduation left out with the target is not applied', () => {
    const A = 300;
    // seq 1: an edit marked A memorized; seq 2: a part of A (new lines, no row written: `b` empty, `g` the ayah).
    const edit = eventOfEdit(1, { a: [[A, A, AyahState.Memorized, 0.9, 1000, 1000]], b: [[A, A]] });
    const part = eventOfUndo(2, 2000, { n: 1, r: 'solid', g: [[A, A]], b: [] });
    expect(rewind(edit, [part]).priors.get(A)).toEqual(NO_PRIOR);
    // seq 3: the last part graduated A; left out with the deleted part (seq 2), the replay starts from what it replaced.
    const last = eventOfUndo(3, 3000, { n: 1, r: 'solid', b: [[A, A]] });
    const review = eventOfUndo(4, 3000 + 2 * DAY, { n: 0, r: 'solid', b: [[A, A, AyahState.Memorized, 1, 3000, 3000]] });
    const out = rewind(part, [last, review], new Set([3]));
    expect(out.priors.get(A)).toEqual(NO_PRIOR);
    // The later review would not have written A: its kept row goes.
    expect(out.changed.find((e) => e.seq === 4)?.before.has(A)).toBe(false);
  });
});
