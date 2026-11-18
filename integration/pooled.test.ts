/**
 * Pooled ratings through the app's own calls (lib/pooled-api) and the phone's
 * own records (lib/pooled), against the real SQL through PostgREST: phones
 * send signed out, a signed-in token is refused, nothing raw comes back, a
 * cell shows only once 20 phones made it, and "Delete what I sent" takes back
 * one phone's rows and nobody else's.
 */
import { surahRange } from '@/data/quran';
import { EXAMPLE_RECORD, type PooledRecord, priorsOf, recordsOf } from '@/lib/pooled';
import { deletePooled, fetchPooled, type PooledClient, putPooled } from '@/lib/pooled-api';
import type { Task } from '@/lib/plan';
import { NOW, snapshotOf } from '@/lib/testing';

import { admin, clientFor, clientWith, ok } from './harness';
import { randomUUID } from './node';

/** Signed out, as state/pooled's own client always is. */
const phone = () => clientWith(null) as unknown as PooledClient;
let n = 0;
const key = () => `${(0x7000 + ++n).toString(16)}${randomUUID().replace(/-/g, '')}`.slice(0, 32);
const refresh = () => admin('select public.pooled_refresh()');

beforeAll(() => {
  admin('delete from public.pooled_ratings; delete from public.pooled_quota; delete from public.pooled_daily;');
});

it('the functions are the ones the app calls, signed-out writes only', () => {
  const rows = JSON.parse(
    admin(`select json_agg(json_build_object('name', proname, 'args', coalesce(proargnames, '{}'), 'anon', has_function_privilege('anon', oid, 'execute'), 'auth', has_function_privilege('authenticated', oid, 'execute')) order by proname)
      from pg_proc where pronamespace = 'public'::regnamespace and proname in ('put_pooled_ratings', 'delete_pooled_ratings', 'pooled_priors', 'pooled_refresh')`),
  );
  expect(rows).toEqual([
    { name: 'delete_pooled_ratings', args: ['p_installs'], anon: true, auth: false },
    { name: 'pooled_priors', args: [], anon: true, auth: true },
    { name: 'pooled_refresh', args: [], anon: false, auth: false },
    { name: 'put_pooled_ratings', args: ['p_install', 'p_records'], anon: true, auth: false },
  ]);
});

it('a real recitation’s records go up signed out; signed in they are refused', async () => {
  const mulk = surahRange(67);
  const task: Task = { id: 'old', kind: 'old', title: 'Al-Mulk', subtitle: '', ranges: [mulk], noor: 40, minutes: 4, done: false };
  const records = recordsOf({ task, snapshot: snapshotOf([{ ranges: [mulk], strength: 0.9, reviewedDaysAgo: 9 }]), now: NOW, seconds: 240, rating: 'shaky', version: '1.0.3' });
  expect(records.length).toBeGreaterThan(0);
  const mine = key();
  expect(ok(await putPooled(phone(), mine, records))).toBe('ok');
  const signedIn = clientFor(randomUUID()) as unknown as PooledClient;
  const refused = await putPooled(signedIn, key(), records);
  expect(refused.ok).toBe(false);
  expect(admin(`select count(*) from public.pooled_ratings`)).toBe(String(records.length));
  // Nothing raw is readable, signed out or in.
  for (const c of [clientWith(null), clientFor(randomUUID())]) {
    const read = await c.from('pooled_ratings').select('*');
    expect(read.error?.code).toBe('42501');
    const view = await c.from('pooled_cells').select('*');
    expect(view.error?.code).toBe('42501');
  }
  expect(ok(await deletePooled(phone(), [mine]))).toBe(records.length);
});

it('a cell shows once 20 phones made it, and the priors read it', async () => {
  const keys: string[] = [];
  const hard: PooledRecord = { ...EXAMPLE_RECORD, passage: 100, rating: 'forgot', pace: null };
  const easy: PooledRecord = { ...EXAMPLE_RECORD, passage: 101, rating: 'solid', pace: 4 };
  for (let i = 0; i < 20; i++) {
    const k = key();
    keys.push(k);
    expect(ok(await putPooled(phone(), k, i < 19 ? [hard, easy] : [easy]))).toBe('ok');
  }
  refresh();
  const agg = ok(await fetchPooled(phone()));
  expect(agg.k).toBe(20);
  // 19 phones for passage 100: hidden. 20 for 101: shown.
  expect(agg.cells).toEqual([[101, 'review', 2, 3, 20, 0, 0]]);
  expect(agg.pace).toEqual([['review', 4, 20]]);
  const priors = priorsOf(agg);
  expect(priors.reviewDifficulty[101]).toBeCloseTo(1);
  expect(priors.reviewDifficulty[100]).toBeNull();

  // One more phone and passage 100 shows, harder than 101.
  expect(ok(await putPooled(phone(), key(), [hard]))).toBe('ok');
  refresh();
  const after = priorsOf(ok(await fetchPooled(phone())));
  expect(after.reviewDifficulty[100]).toBeGreaterThan(1);
  expect(after.reviewDifficulty[101]).toBeLessThan(1);

  // One phone deletes what it sent: only its rows go, and 101 falls under k again.
  expect(ok(await deletePooled(phone(), [keys[19]]))).toBe(1);
  expect(admin(`select count(*) from public.pooled_ratings where passage = 101`)).toBe('19');
  refresh();
  expect(ok(await fetchPooled(phone())).cells.map((c) => c[0])).toEqual([100]);
});

it('the daily limit holds through the API', async () => {
  const k = key();
  const batch = Array.from({ length: 500 }, (_, i): PooledRecord => ({ ...EXAMPLE_RECORD, passage: 1 + i }));
  expect(ok(await putPooled(phone(), k, batch))).toBe('ok');
  expect(ok(await putPooled(phone(), k, batch))).toBe('ok');
  expect(ok(await putPooled(phone(), k, batch))).toBe('ok');
  expect(ok(await putPooled(phone(), k, [EXAMPLE_RECORD]))).toBe('limit');
  expect(ok(await putPooled(phone(), key(), [EXAMPLE_RECORD]))).toBe('ok');
});
