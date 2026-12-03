/**
 * `npm run bench`: what a long ayah's last part and a part's deletion read from a several-year history (E32 review S3).
 * Before, every undo row was read and parsed (`loadLater(db, 0)`); now the history is read back a page at a time only
 * to where the attempt began (lib/long-ayah `attemptBefore` over db `loadKeptBefore`). Prints both; asserts only the
 * pages read (time is machine-dependent).
 */
import { loadKeptBefore, loadLater, migrate } from '@/lib/db';
import { ATTEMPT_PAGE, attemptBefore, type KeptEntry } from '@/lib/long-ayah';
import { readKeptEdit, readUndo } from '@/lib/rewind';
import { createTestDb } from '@/lib/testing-db';

const { performance: hr } = jest.requireActual<{ performance: { now: () => number } }>('perf_hooks');
const A = 289;

test('a long ayah reads its attempt, not the whole history: 4 years of entries', async () => {
  const { db, raw } = createTestDb();
  await migrate(db);
  // About three recitations a day for four years, each keeping a review's rows (a few dozen ayahs), then the long
  // ayah's attempt: graduated once, reset by an edit, and 8 parts of a new attempt.
  const add = raw.prepare('INSERT INTO review_log (day, kind, title, rating, noor, at, seq, undo) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const review = (n: number) => JSON.stringify({ p: { n: 0, r: 'solid', b: Array.from({ length: 30 }, (_, i) => [5000 + ((n + i) % 1000), 5000 + ((n + i) % 1000), 2, 0.9, n * 1000, 1]) }, t: 'old', w: [n, n + 30] });
  let seq = 0;
  raw.exec('BEGIN');
  for (let n = 0; n < 4 * 365 * 3; n++) add.run('2026-01-01', 'old', 'x', 'solid', 10, n, ++seq, review(n));
  add.run('2026-01-01', 'new', 'x', 'solid', 10, seq, ++seq, JSON.stringify({ p: { n: 1, r: 'solid', b: [[A, A]] }, l: [{ ayah: A, parts: 6, done: 5 }, null] }));
  raw.prepare('INSERT INTO progress_edits (seq, at, data) VALUES (?, ?, ?)').run(++seq, seq, JSON.stringify({ a: [[A, A]], b: [[A, A, 2, 0.9, 1, 1]] }));
  for (let i = 1; i <= 8; i++) {
    add.run('2026-01-01', 'new', 'x', 'solid', 10, seq, ++seq, JSON.stringify({ p: { n: 1, r: 'solid', b: [], g: [[A, A]] }, l: [i > 1 ? { ayah: A, parts: 9, done: i - 1 } : null, { ayah: A, parts: 9, done: i }] }));
    add.run('2026-01-01', 'old', 'x', 'solid', 10, seq, ++seq, review(seq));
  }
  raw.exec('COMMIT');

  let t0 = hr.now();
  const all = await loadLater(db, 0);
  for (const l of all.logs) readUndo(l.undo);
  for (const e of all.edits) readKeptEdit(e.data);
  const whole = hr.now() - t0;

  let pages = 0;
  t0 = hr.now();
  const got = await attemptBefore(
    async (before, limit) => {
      pages++;
      return (await loadKeptBefore(db, Math.min(before, Number.MAX_SAFE_INTEGER), limit)).map((r): KeptEntry => (r.edit ? { seq: r.seq, edit: readKeptEdit(r.data) } : { seq: r.seq, id: r.id ?? undefined, undo: readUndo(r.data) }));
    },
    Infinity,
    A,
  );
  const bounded = hr.now() - t0;
  console.log(`long ayah, ${seq} entries: whole history ${whole.toFixed(1)} ms (${all.logs.length + all.edits.length} rows); attempt ${bounded.toFixed(2)} ms (${got.length} rows, ${pages} page)`);
  expect(got.length).toBe(17);
  expect(pages).toBe(Math.ceil(17 / ATTEMPT_PAGE));
});
