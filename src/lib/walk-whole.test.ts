/**
 * The day's run by whole surahs (plan.ts `walkWhole`), on hand-made passages: one minute a line, every ayah memorized.
 * Follow-ups of E40's independent review (docs/quality/engine-audit/CLOSURE.md, E40): a surah owed only for a piece read
 * beside it is never read in half; a piece on material recited lately owes the walk nothing; the walk never stands still.
 */
import { AYAH_LINES, passageRange } from '@/data/quran';
import { buildPlan, DEFAULT_SETTINGS, joinSegments, NO_AGENDA, walkWhole } from '@/lib/plan';
import { juz, NOW, snapshotOf } from '@/lib/testing';

/** rest: firm, not due, due within the lap; std: standard (owed); taken: read in a piece of its own today (owed);
 * freshTaken: the same, its ayahs all recited lately (assigned review asks for it all the same). */
type Kind = 'rest' | 'std' | 'taken' | 'freshTaken';

function run(layout: Record<number, Kind>, start: number, limit: number, over: number) {
  const byNumber = new Map(
    Object.entries(layout).map(([n, kind]) => {
      const p = Number(n);
      const tier = kind === 'rest' ? 'firm' : 'standard';
      return [p, { passage: p, tier, kind, perLine: 1, interval: 20, dueDay: '2099-01-01', recent: false, young: false }];
    }),
  );
  const isTaken = (p: number) => layout[p] === 'taken' || layout[p] === 'freshTaken';
  const ids = (p: number, from: number) => {
    const { start: s, end } = passageRange(p);
    const out: number[] = [];
    for (let id = Math.max(s, from); id <= end; id++) out.push(id);
    return out;
  };
  const ayahsOf = (p: number, from: number) => (isTaken(p) ? [] : ids(p, from));
  type Info = { kind: Kind };
  const walk = walkWhole(
    byNumber as never,
    ayahsOf,
    ayahsOf,
    () => true,
    () => true,
    start,
    limit,
    over,
    ((p: Info) => p.kind === 'rest') as never,
    0,
    () => false,
    isTaken,
    (p) => layout[p] !== 'freshTaken',
  );
  return { passages: walk.takes.map((t) => t.passage), partial: walk.takes.map((t) => t.partial), resume: walk.resume, minutes: walk.minutes };
}

const linesOf = (p: number) => {
  const { start, end } = passageRange(p);
  let n = 0;
  for (let id = start; id <= end; id++) n += AYAH_LINES[id];
  return n;
};

// Fatir's last passage (380, 18 lines) is standard; Ya-Sin is 381-385 (14, 21, 20, 16.5, 18 lines).
const FATIR_LAST = passageRange(380).start;
const YASIN = passageRange(381).start;

test('fixture: the passages are the sizes the cases are built on', () => {
  expect([380, 381, 382, 383, 384].map((p) => Math.round(linesOf(p)))).toEqual([18, 14, 21, 20, 16]);
});

test('a surah owed only for a piece read beside it, that the day could hold but not after what the run took, is not read in half: the run ends before it', () => {
  // Ya-Sin 381-384 resting (71 lines), 385 read in an overdue piece: the surah is owed (E40). The run took 18 of 60
  // minutes (under half); Ya-Sin fits 60 + 15 alone but not after the 18.
  const r = run({ 380: 'std', 381: 'rest', 382: 'rest', 383: 'rest', 384: 'rest', 385: 'taken' }, FATIR_LAST, 60, 15);
  expect(r.passages).toEqual([380]);
  expect(r.resume).toBe(YASIN);
});

test('a surah owed only for a piece read beside it is still read through when it fits with the allowance (E40)', () => {
  const r = run({ 380: 'std', 381: 'rest', 382: 'rest', 383: 'rest', 384: 'rest', 385: 'taken' }, FATIR_LAST, 80, 10);
  expect(r.passages).toEqual([380, 381, 382, 383, 384]);
});

test("a piece on material recited lately owes the walk nothing: its surah's resting passages spend no allowance", () => {
  // The same day, the piece over ayahs all recited lately (assigned review): the surah is resting only, so it is passed
  // whole for a day it is due, not read on the allowance.
  const r = run({ 380: 'std', 381: 'rest', 382: 'rest', 383: 'rest', 384: 'rest', 385: 'freshTaken' }, FATIR_LAST, 80, 10);
  expect(r.passages).toEqual([380]);
  expect(r.minutes).toBeLessThanOrEqual(80);
});

test.each([
  ['nothing of which is owed', { 381: 'rest', 382: 'rest', 383: 'rest', 384: 'rest', 385: 'rest', 386: 'std' }],
  ['owed today (S4: never passed)', { 381: 'rest', 382: 'std', 383: 'rest' }],
] as const)('the walk never stands still: a resting first passage longer than the day, in a surah %s, is divided by the ayahs that fit', (_name, layout) => {
  // Ten minutes: Ya-Sin's first passage (14 lines) is longer than the day. Waiting for a day with room for all of it
  // left the run empty and the walk where it stood, day after day until the passage fell due.
  const r = run(layout as Record<number, Kind>, YASIN, 10, 3);
  expect(r.passages).toEqual([381]);
  expect(r.partial).toEqual([true]);
  expect(r.minutes).toBeLessThanOrEqual(10);
  expect(r.resume).toBeGreaterThan(YASIN);
  expect(r.resume).toBeLessThanOrEqual(passageRange(381).end);
});

test('a day without room for one ayah of a resting passage reads none of it (never the forced ayah)', () => {
  const r = run({ 381: 'rest', 382: 'std' }, YASIN, 0.01, 0);
  expect(r.passages).toEqual([]);
  expect(r.resume).toBe(YASIN);
});

// E41 review follow-up: a piece and the run later in the same passage were joined over any gap no other piece held,
// though the gap may hold ayahs still waiting (not recited lately): one stretch then claimed to read them.
describe('joinSegments over a gap inside a passage', () => {
  // At-Talaq's first passage (5218-5224): an overdue piece of ayahs 1-2, the run from ayah 4.
  const piece = [{ take: { passage: 492, ids: [5218, 5219], minutes: 1, partial: true }, role: 'overdue' }];
  const runOn = [{ take: { passage: 492, ids: [5221, 5222, 5223, 5224], minutes: 2, partial: false }, role: 'run' }];
  const join = (rests: (id: number) => boolean) => joinSegments([runOn, piece] as never, rests) as unknown[];
  test('joined when the ayah between them is recited lately (E41)', () => {
    expect(join((id) => id === 5220)).toHaveLength(1);
  });
  test('kept apart when the ayah between them still waits', () => {
    expect(join(() => false)).toHaveLength(2);
  });
});

// E41 review follow-up: the walk standing at At-Talaq 4, ayahs 1-3 late repair (40 days, strength 0.3): the run read
// from ayah 4 on, nothing pulled 1-3 (the passage counted as in the walk's reach and wholly read), so late material waited.
test('late ayahs before where the walk stands in its first passage are read the same day, with the run', () => {
  const snapshot = snapshotOf([
    { ranges: [juz(28)], strength: 0.9, reviewedDaysAgo: 10 },
    { ranges: [{ start: 5218, end: 5220 }], strength: 0.3, reviewedDaysAgo: 40 },
  ]);
  for (const minutes of [10, 30]) {
    const plan = buildPlan(snapshot, { ...DEFAULT_SETTINGS, minutes, goal: 'keep' }, NOW, { ...NO_AGENDA, walk: 5221 });
    const read = new Set(plan.filter((t) => t.kind !== 'new').flatMap((t) => t.ranges.flatMap((r) => Array.from({ length: r.end - r.start + 1 }, (_, k) => r.start + k))));
    expect([5218, 5219, 5220].filter((id) => !read.has(id))).toEqual([]);
    // Read as one stretch with the run, the walk's own part still beginning where it stands.
    const run = plan.find((t) => t.kind === 'old')!.pieces!.find((p) => p.role === 'run')!;
    expect(run.joined?.find((j) => j.role === 'overdue')?.ranges).toEqual([{ start: 5218, end: 5220 }]);
  }
});
