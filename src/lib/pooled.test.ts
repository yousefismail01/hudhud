import { AYAH_LINES, passageOfAyah, passageRange, surahRange } from '@/data/quran';
import type { Task } from '@/lib/plan';
import {
  afterDeleted,
  afterSent,
  BATCH_MAX,
  batchesOf,
  EXAMPLE_RECORD,
  fetchDue,
  gapBucket,
  GAP_BUCKETS,
  isRecord,
  KEY_DAYS,
  NO_POOLED,
  OUTBOX_MAX,
  PACE_EDGES,
  paceBucket,
  paceSeconds,
  type PooledAggregate,
  type PooledCell,
  type PooledRecord,
  POOLED_K,
  pooledSpeeds,
  priorsInUse,
  priorsOf,
  queued,
  readAggregate,
  readPooled,
  recordsOf,
  recordText,
  RECORDS_PER_DAY,
  sendDue,
  SEND_EVERY_DAYS,
  STRENGTH_EDGES,
  strengthBucket,
  USE_POOLED_PRIORS,
  withConsent,
  withKeys,
} from '@/lib/pooled';
import { emptySnapshot, withRows } from '@/lib/snapshot';
import { AyahState, DAY_MS } from '@/lib/strength';
import { memorizedRows, NOW, rowsFor } from '@/lib/testing';

const fs = jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string }>('fs');
const SQL = fs.readFileSync(`${process.cwd()}/supabase/migrations/20261116300000_pooled_ratings.sql`, 'utf8');
const sqlNumber = (fn: string) => Number(new RegExp(`function public\\.${fn}\\(\\) returns int language sql immutable set search_path = '' as \\$\\$ select (\\d+) \\$\\$`).exec(SQL)?.[1]);

const MULK = surahRange(67);
const task = (over: Partial<Task> = {}): Task => ({ id: 'old', kind: 'old', title: 'Al-Mulk', subtitle: '', ranges: [MULK], noor: 40, minutes: 4, done: false, ...over });
const lines = (start: number, end: number) => {
  let n = 0;
  for (let id = start; id <= end; id++) n += AYAH_LINES[id];
  return n;
};
let keyN = 0;
const makeKey = () => (++keyN).toString(16).padStart(32, '0');

describe('the switch', () => {
  it('is off: pooled priors are collected, never used', () => {
    expect(USE_POOLED_PRIORS).toBe(false);
    const state = { ...NO_POOLED, on: true, aggregate: { asOf: null, k: 20, cells: [], pace: [] } };
    expect(priorsInUse(state)).toBeNull();
    expect(priorsInUse(state, true)).not.toBeNull();
  });

  it('nothing in the plan, the pace model or the store reads it', () => {
    for (const file of ['plan.ts', 'pace.ts', 'recitation.ts', 'agenda.ts', 'forecast.ts']) {
      expect(`${file}: ${fs.readFileSync(`${process.cwd()}/src/lib/${file}`, 'utf8').includes('pooled')}`).toBe(`${file}: false`);
    }
  });
});

describe('the server and the phone agree', () => {
  it('on its limits', () => {
    expect(sqlNumber('pooled_k')).toBe(POOLED_K);
    expect(sqlNumber('pooled_batch_max')).toBe(BATCH_MAX);
    expect(sqlNumber('pooled_records_per_day')).toBe(RECORDS_PER_DAY);
    expect(OUTBOX_MAX).toBeLessThanOrEqual(RECORDS_PER_DAY);
  });

  it('on the buckets’ ranges', () => {
    expect(SQL).toContain(`gap smallint check (gap between 0 and ${GAP_BUCKETS.length})`);
    expect(SQL).toContain(`strength smallint check (strength between 0 and ${STRENGTH_EDGES.length})`);
    expect(SQL).toContain(`pace smallint check (pace between 0 and ${PACE_EDGES.length})`);
  });

  it('on what a record is', () => {
    expect(isRecord(EXAMPLE_RECORD)).toBe(true);
    const bad: unknown[] = [
      null,
      [],
      { ...EXAMPLE_RECORD, at: NOW },
      { ...EXAMPLE_RECORD, user: 'x' },
      (({ pace: _p, ...rest }) => rest)(EXAMPLE_RECORD),
      { ...EXAMPLE_RECORD, passage: 0 },
      { ...EXAMPLE_RECORD, passage: 557 },
      { ...EXAMPLE_RECORD, passage: 1.5 },
      { ...EXAMPLE_RECORD, passage: '1' },
      { ...EXAMPLE_RECORD, kind: 'read' },
      { ...EXAMPLE_RECORD, rating: 'weak' },
      { ...EXAMPLE_RECORD, gap: 6 },
      { ...EXAMPLE_RECORD, strength: 5 },
      { ...EXAMPLE_RECORD, gap: null },
      { ...EXAMPLE_RECORD, kind: 'new' },
      { ...EXAMPLE_RECORD, pace: 19 },
      { ...EXAMPLE_RECORD, version: '1.0.3; drop' },
    ];
    for (const r of bad) expect(isRecord(r)).toBe(false);
    expect(isRecord({ ...EXAMPLE_RECORD, kind: 'new', gap: null, strength: null })).toBe(true);
  });

  it('the consent sheet shows a record as sent, every field', () => {
    expect(JSON.parse(recordText(EXAMPLE_RECORD))).toEqual(EXAMPLE_RECORD);
    expect(Object.keys(JSON.parse(recordText(EXAMPLE_RECORD)))).toEqual(['passage', 'kind', 'gap', 'strength', 'rating', 'pace', 'version']);
  });
});

describe('buckets', () => {
  it('gap edges sit on the firm and settled gaps', () => {
    expect([0, 1, 2, 4, 5, 13, 14, 29, 30, 59, 60, 400].map(gapBucket)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  });
  it('strength edges sit on the plan’s lines', () => {
    expect([0, 0.44, 0.45, 0.64, 0.65, 0.79, 0.8, 0.92, 0.93, 1].map(strengthBucket)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });
  it('pace buckets cover 0 to beyond the slowest pace the model keeps, and each middle falls in its bucket', () => {
    expect(paceBucket(0.5)).toBe(0);
    expect(paceBucket(900)).toBe(PACE_EDGES.length);
    for (let b = 0; b <= PACE_EDGES.length; b++) expect(paceBucket(paceSeconds(b))).toBe(b);
  });
});

describe('records from a recitation', () => {
  const solidMulk = withRows(emptySnapshot(), memorizedRows({ ranges: [MULK], strength: 0.9, reviewedDaysAgo: 6 }));
  const mulkPassages = [...new Set(Array.from({ length: MULK.end - MULK.start + 1 }, (_, i) => passageOfAyah(MULK.start + i)))];

  it('one per passage, review, the gap and the strength from before, and nothing else', () => {
    const out = recordsOf({ task: task(), snapshot: solidMulk, now: NOW, seconds: null, rating: 'shaky', version: '1.0.3' });
    expect(out.map((r) => r.passage)).toEqual(mulkPassages);
    for (const r of out) {
      expect(r).toEqual({ passage: r.passage, kind: 'review', gap: 2, strength: 3, rating: 'shaky', pace: null, version: '1.0.3' });
      expect(isRecord(r)).toBe(true);
    }
  });

  it('a timed recitation carries its pace once, as seconds a line', () => {
    const seconds = lines(MULK.start, MULK.end) * 10;
    const out = recordsOf({ task: task(), snapshot: solidMulk, now: NOW, seconds, rating: 'solid', version: '1.0.3' });
    expect(out.filter((r) => r.pace !== null)).toHaveLength(1);
    expect(out[0].pace).toBe(paceBucket(10));
  });

  it('an implausible time carries none (the pace model’s own bounds)', () => {
    const out = recordsOf({ task: task(), snapshot: solidMulk, now: NOW, seconds: 25 * 60 * 60, rating: 'solid', version: '1.0.3' });
    expect(out.every((r) => r.pace === null)).toBe(true);
  });

  it('new lines are new, with no gap or strength; forgotten material is relearning', () => {
    const p = passageRange(1);
    const fresh = recordsOf({ task: task({ id: 'new', kind: 'new', ranges: [p] }), snapshot: emptySnapshot(), now: NOW, seconds: null, rating: 'weak', version: '1.0.3' });
    expect(fresh).toEqual([{ passage: 1, kind: 'new', gap: null, strength: null, rating: 'forgot', pace: null, version: '1.0.3' }]);
    const forgotten = withRows(emptySnapshot(), rowsFor([p], { state: AyahState.Memorizing, strength: 0.3, last_reviewed_at: NOW - 40 * DAY_MS, memorized_at: 0, updated_at: NOW }));
    const relearn = recordsOf({ task: task({ id: 'new', kind: 'new', relearn: true, ranges: [p] }), snapshot: forgotten, now: NOW, seconds: null, rating: 'solid', version: '1.0.3' });
    expect(relearn).toEqual([{ passage: 1, kind: 'relearn', gap: 4, strength: 0, rating: 'solid', pace: null, version: '1.0.3' }]);
  });

  it('a passage whose last recitation is unknown, a long ayah’s part, or a bad version gives nothing', () => {
    const unknown = withRows(emptySnapshot(), memorizedRows({ ranges: [MULK], strength: 0.9, reviewedDaysAgo: 0 }).map((r) => ({ ...r, last_reviewed_at: 0 })));
    expect(recordsOf({ task: task(), snapshot: unknown, now: NOW, seconds: null, rating: 'solid', version: '1.0.3' })).toEqual([]);
    expect(recordsOf({ task: task({ part: { ayah: 282, index: 1, of: 3 } }), snapshot: solidMulk, now: NOW, seconds: null, rating: 'solid', version: '1.0.3' })).toEqual([]);
    expect(recordsOf({ task: task(), snapshot: solidMulk, now: NOW, seconds: null, rating: 'solid', version: 'dev build' })).toEqual([]);
  });

  it('no record says anything finer than its buckets', () => {
    const out = recordsOf({ task: task(), snapshot: solidMulk, now: NOW, seconds: 300, rating: 'solid', version: '1.0.3' });
    const text = JSON.stringify(out);
    expect(text).not.toContain(String(NOW).slice(0, 6));
    expect(text).not.toContain('Al-Mulk');
  });
});

describe('the queue on the phone', () => {
  const on = () => withKeys(withConsent(NO_POOLED, true), NOW, makeKey);
  const rec = (passage: number): PooledRecord => ({ ...EXAMPLE_RECORD, passage });

  it('is off by default and queues nothing while off', () => {
    expect(readPooled(null).on).toBe(false);
    expect(readPooled({ on: 'yes' }).on).toBe(false);
    expect(queued(NO_POOLED, [rec(1)], NOW).outbox).toEqual([]);
  });

  it('turning off empties it; turning on starts from nothing', () => {
    const full = queued(on(), [rec(1), rec(2)], NOW);
    expect(full.outbox).toHaveLength(2);
    const off = withConsent(full, false);
    expect(off.outbox).toEqual([]);
    expect(off.queuedSince).toBeNull();
    expect(sendDue(off, NOW + 30 * DAY_MS)).toBe(false);
    expect(withConsent(off, true).outbox).toEqual([]);
  });

  it('sends a week after the first was queued, in batches the server takes', () => {
    let s = queued(on(), [rec(1)], NOW);
    s = queued(s, [rec(2)], NOW + 3 * DAY_MS);
    expect(sendDue(s, NOW + (SEND_EVERY_DAYS - 1) * DAY_MS)).toBe(false);
    expect(sendDue(s, NOW + SEND_EVERY_DAYS * DAY_MS)).toBe(true);
    const big = Array.from({ length: 2400 }, (_, i) => rec(1 + (i % 556)));
    const batches = batchesOf(big);
    expect(batches.map((b) => b.length)).toEqual([1000, 500]);
    const after = afterSent({ ...s, outbox: big }, 1500, NOW);
    expect(after.outbox).toHaveLength(900);
    expect(sendDue(after, NOW + DAY_MS)).toBe(true);
    expect(afterSent(s, 2, NOW).queuedSince).toBeNull();
  });

  it('keeps at most OUTBOX_MAX, the newest', () => {
    const s = queued(on(), Array.from({ length: OUTBOX_MAX + 10 }, (_, i) => rec(1 + (i % 556))), NOW);
    expect(s.outbox).toHaveLength(OUTBOX_MAX);
  });

  it('a new key each year, last year’s kept for deleting, none older', () => {
    const s = on();
    expect(s.keys).toHaveLength(1);
    expect(withKeys(s, NOW + DAY_MS, makeKey)).toBe(s);
    const second = withKeys(s, NOW + KEY_DAYS * DAY_MS, makeKey);
    expect(second.keys).toHaveLength(2);
    expect(second.keys[1]).toBe(s.keys[0]);
    const third = withKeys(second, NOW + 2 * KEY_DAYS * DAY_MS, makeKey);
    expect(third.keys).toHaveLength(2);
    expect(third.keys.map((k) => k.key)).not.toContain(s.keys[0].key);
    for (const k of third.keys) expect(k.key).toMatch(/^[0-9a-f]{32}$/);
  });

  it('after deleting: nothing queued, and only a fresh key', () => {
    const s = afterDeleted(queued(on(), [rec(1)], NOW), NOW, makeKey);
    expect(s.outbox).toEqual([]);
    expect(s.keys).toHaveLength(1);
  });

  it('fetches the aggregate weekly, and only while on', () => {
    expect(fetchDue(NO_POOLED, NOW)).toBe(false);
    expect(fetchDue(on(), NOW)).toBe(true);
    expect(fetchDue({ ...on(), fetchedAt: NOW }, NOW + 6 * DAY_MS)).toBe(false);
    expect(fetchDue({ ...on(), fetchedAt: NOW }, NOW + 7 * DAY_MS)).toBe(true);
  });

  it('reads what it wrote, and drops what is damaged', () => {
    const s = queued(on(), [rec(1), rec(2)], NOW);
    expect(readPooled(JSON.parse(JSON.stringify(s)))).toEqual(s);
    const damaged = readPooled({ ...JSON.parse(JSON.stringify(s)), outbox: [rec(1), { passage: 'x' }], keys: [{ key: 'short', made: NOW }] });
    expect(damaged.outbox).toEqual([rec(1)]);
    expect(damaged.keys).toEqual([]);
  });
});

describe('priors from the aggregate', () => {
  const cell = (p: number, solid: number, shaky: number, forgot: number, gap = 2, strength = 3): PooledCell => [p, 'review', gap, strength, solid, shaky, forgot];

  it('a passage forgotten more often than others at the same gap and strength is harder; thin data stays near typical', () => {
    const agg: PooledAggregate = {
      asOf: '2026-11-16',
      k: 20,
      cells: [cell(1, 80, 10, 10), cell(2, 95, 5, 0), cell(3, 95, 5, 0), cell(4, 18, 1, 1, 4, 1), cell(5, 2, 0, 0)],
      pace: [],
    };
    const p = priorsOf(agg);
    expect(p.reviewDifficulty[1]).toBeGreaterThan(1.5);
    expect(p.reviewDifficulty[2]).toBeLessThan(1);
    expect(p.reviewDifficulty[4]).toBeCloseTo(1, 5);
    expect(Math.abs((p.reviewDifficulty[5] ?? 0) - 1)).toBeLessThan(0.1);
    expect(p.reviewDifficulty[6]).toBeNull();
    expect(p.reviewDifficulty).toHaveLength(557);
    for (const m of p.reviewDifficulty) if (m !== null) expect(m >= 0.5 && m <= 2).toBe(true);
    expect(p.recall).toEqual([
      { gap: 2, strength: 3, solid: 272, shaky: 20, forgot: 10 },
      { gap: 4, strength: 1, solid: 18, shaky: 1, forgot: 1 },
    ]);
  });

  it('pace: the median bucket per kind, as the pace model’s prior over its own assumptions', () => {
    const agg: PooledAggregate = { asOf: null, k: 20, cells: [], pace: [['review', 4, 30], ['review', 5, 40], ['new', 17, 25]] };
    const p = priorsOf(agg);
    expect(p.pace.review?.secondsPerLine).toBeCloseTo(paceSeconds(5));
    expect(p.pace.review?.recitations).toBe(70);
    expect(p.pace.fresh?.secondsPerLine).toBeCloseTo(paceSeconds(17));
    expect(p.pace.relearn).toBeNull();
    const speeds = pooledSpeeds(p);
    expect(Object.keys(speeds).sort()).toEqual(['fresh', 'review']);
    expect(speeds.review).toBeCloseTo(paceSeconds(5) / 6);
  });

  it('the server’s answer is checked cell by cell', () => {
    expect(readAggregate(null)).toBeNull();
    expect(readAggregate({ cells: 'x', pace: [] })).toBeNull();
    const read = readAggregate({ k: 20, asOf: 'x', cells: [[1, 'review', 2, 3, 1, 2, 3], [0, 'review', 2, 3, 1, 2, 3], [1, 'nope', 2, 3, 1, 1, 1], [1, 'new', null, null, 1, 1, 1]], pace: [['review', 3, 9], ['review', 40, 9]] });
    expect(read?.cells).toEqual([[1, 'review', 2, 3, 1, 2, 3], [1, 'new', null, null, 1, 1, 1]]);
    expect(read?.pace).toEqual([['review', 3, 9]]);
  });
});
