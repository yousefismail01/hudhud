/**
 * The day's run by whole surahs (plan.ts `walkWhole`), on hand-made passages: one minute a line, every ayah memorized.
 * Follow-ups of E40's independent review (docs/quality/engine-audit/CLOSURE.md, E40): a surah owed only for a piece read
 * beside it is never read in half; a piece on material recited lately owes the walk nothing; the walk never stands still.
 */
import { AYAH_LINES, juzRange, passageOfAyah, passageRange, surahOfAyah, surahRange } from '@/data/quran';
import { buildPlan, DEFAULT_SETTINGS, explainPlan, joinSegments, NO_AGENDA, walkWhole } from '@/lib/plan';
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
] as const)('the walk never stands still: a resting first passage longer than the day, in a surah %s, is read whole within the allowance', (_name, layout) => {
  // Ten minutes and four of allowance: Ya-Sin's first passage (13.8 lines) is longer than the day. Waiting for a day
  // with room for it left the run empty and the walk where it stood, day after day until the passage fell due.
  const r = run(layout as Record<number, Kind>, YASIN, 10, 4);
  expect(r.passages).toEqual([381]);
  expect(r.partial).toEqual([false]);
  expect(r.minutes).toBeLessThanOrEqual(14);
  expect(r.resume).toBe(passageRange(381).end + 1);
});

// E43 (F3), independent review of the walk follow-ups: this case was asserted as `passages [] and resume at Ya-Sin` (the
// resting passage waits). That encoded a defect: 382 is owed today in the same surah, so the run stood empty, the walk
// stood still and the owed passage went unread (S4: an owed surah is never passed, the walk moves on), its minutes
// unused. Replacement contract: a resting passage longer than the day and its allowance is never divided; in a surah
// owed today it is stepped over to the owed passage (read as the day's first, divided by ayahs only because it is
// longer than the day); in a surah nothing of which is owed it waits (the calm day's no-divide intent, kept below).
test('a resting passage longer than the day and its allowance is never divided: in a surah owed today the run steps over it to the owed passage (E43)', () => {
  const r = run({ 381: 'rest', 382: 'std' }, YASIN, 10, 3);
  expect(r.passages).toEqual([382]);
  expect(r.passages).not.toContain(381);
  expect(r.minutes).toBeGreaterThan(0);
  expect(r.minutes).toBeLessThanOrEqual(10 + 1);
});

test('a resting passage longer than the day and its allowance, in a surah nothing of which is owed, waits: never divided', () => {
  const r = run({ 381: 'rest', 382: 'rest', 383: 'rest', 384: 'rest', 385: 'rest' }, YASIN, 10, 3);
  expect(r.passages).toEqual([]);
  expect(r.resume).toBe(YASIN);
});

test('boundary: a resting passage that fits the day and its allowance is read whole, the owed one after it not reached', () => {
  // 381 is 13.8 lines: within 10 + 4, read whole (da89049), and the run ends there.
  const r = run({ 381: 'rest', 382: 'std' }, YASIN, 10, 4);
  expect(r.passages).toEqual([381]);
  expect(r.partial).toEqual([false]);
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
    // Read as one stretch with the run. Since E43 the run itself begins at the first of them (they were a joined
    // 'overdue' part: uncuttable, and read in part beside the run on a short day); being late, the task says catching up.
    const old = plan.find((t) => t.kind === 'old')!;
    const run = old.pieces!.find((p) => p.role === 'run')!;
    expect(run.ranges[0].start).toBe(5218);
    expect(old.pieces!.filter((p) => p.ranges.some((r) => r.start <= 5224 && r.end >= 5218))).toHaveLength(1);
    expect(old.catchUp).toBe(true);
  }
});

// E43 (F1, F2), independent review of the walk follow-ups. Passage 26 (2:204-217); the walk stands at 210.
const idsIn = (rs: { start: number; end: number }[]) => rs.flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, k) => start + k));
describe('ayahs the walk passed in its first passage are the walk\'s own (E43)', () => {
  // F1: due, not late (interval 14, reviewed 15-35 days ago at 0.97): they were joined as 'overdue', so the task was
  // marked Overdue (coral) and Today advised late review first, though nothing was late.
  test.each([15, 20, 25])('due but not late (reviewed %i days ago): read by the run in order, never marked overdue', (age) => {
    const snapshot = snapshotOf([
      { ranges: [{ start: 204, end: 217 }], strength: 0.97, reviewedDaysAgo: age },
      { ranges: [{ start: 218, end: 260 }], strength: 0.95, reviewedDaysAgo: 5 },
    ]);
    const plan = buildPlan(snapshot, { ...DEFAULT_SETTINGS, minutes: 20, goal: 'keep' }, NOW, { ...NO_AGENDA, walk: 210 });
    const old = plan.find((t) => t.kind === 'old')!;
    expect(old.overdue).toBeFalsy();
    expect(old.pieces!.map((p) => p.role)).toEqual(['run']);
    expect(old.pieces![0].joined ?? []).toEqual([]);
    expect(old.pieces![0].ranges[0]).toEqual({ start: 204, end: 217 });
  });
  // F2: overloaded (Juz 3 70 days late), passage 26 due: an overdue piece 204-207, the run 210 alone, 208-209 left: the
  // passage in two pieces, and older review 3.0 at 3 minutes (4.3 at 4) where the walk standing at 204 gives 2.6 (3.9).
  test.each([3, 4, 6])('overloaded at %i minutes: the passage is one piece, read from its first waiting ayah, review as with the walk at 204', (minutes) => {
    const snapshot = snapshotOf([
      { ranges: [juzRange(3)], strength: 0.9, reviewedDaysAgo: 70 },
      { ranges: [juzRange(4), juzRange(5)], strength: 0.9, reviewedDaysAgo: 3 },
      { ranges: [{ start: 204, end: 209 }], strength: 0.9, reviewedDaysAgo: 31 },
      { ranges: [{ start: 210, end: 217 }], strength: 0.9, reviewedDaysAgo: 31 },
    ]);
    const settings = { ...DEFAULT_SETTINGS, minutes, days: [true, true, true, true, true, true, true] };
    const at = (walk: number) => buildPlan(snapshot, settings, NOW, { ...NO_AGENDA, walk }).find((t) => t.kind === 'old')!;
    const old = at(210);
    const of26 = old.pieces!.filter((p) => p.ranges.some((r) => r.start <= 217 && r.end >= 204));
    expect(of26).toHaveLength(1);
    const read = idsIn(of26[0].ranges).filter((id) => id >= 204 && id <= 217);
    // In order from 204, no hole.
    expect(read).toEqual(Array.from({ length: read.length }, (_, k) => 204 + k));
    expect(old.minutes!).toBeLessThanOrEqual(minutes + 1e-9);
    expect(old.minutes!).toBeCloseTo(at(204).minutes!, 6);
  });
});

describe('whole surahs on a day with late material (E12, WHOLE_WITH_LATE)', () => {
  // Juz 30 recited 3 days ago; juz 28 and 27 weak and long unreviewed (late), 20 minutes. Late pieces take most of older
  // review; the run by whole surahs would end at Adh-Dhariyat's end, short of where passage by passage stops (At-Tur 26),
  // and the minutes it left would read two more late passages out of the rotation's order (the first form of E12 did:
  // over a year the rotation slowed and settled material came round later). It costs the walk, so the run stays passage by
  // passage.
  test('stays passage by passage when whole surahs would stop the walk short', () => {
    const snapshot = snapshotOf([
      { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 3 },
      { ranges: [juz(28)], strength: 0.3, reviewedDaysAgo: 40 },
      { ranges: [juz(27)], strength: 0.3, reviewedDaysAgo: 60 },
    ]);
    const settings = { ...DEFAULT_SETTINGS, minutes: 20 };
    const { tasks, trace } = explainPlan(snapshot, settings, NOW);
    expect(trace.old!.late).toBe(true);
    expect(trace.old!.whole).toBe(false);
    expect(tasks.find((t) => t.kind === 'old')!.resume).toBe(surahRange(52).start + 26);
  });

  // Juz 30 standard and due; one passage of Al-Baqarah long past its deadline; 60 minutes: the late passage is a piece, and
  // the run by whole surahs reads at least as far as passage by passage and every late passage it would: whole surahs.
  test('reads whole surahs when that costs the walk nothing and pays the late material first', () => {
    const late = passageRange(passageOfAyah(surahRange(2).start + 29));
    const snapshot = snapshotOf([
      { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 12 },
      { ranges: [late], strength: 0.9, reviewedDaysAgo: 200 },
    ]);
    const { tasks, trace } = explainPlan(snapshot, { ...DEFAULT_SETTINGS, minutes: 60, goal: 'keep' }, NOW);
    expect(trace.old!.whole).toBe(true);
    const old = tasks.find((t) => t.kind === 'old')!;
    expect(old.ranges.some((r) => r.start <= late.start && late.end <= r.end)).toBe(true);
    // Every stretch the run reads begins and ends at a surah's bounds (no surah read in part); the late piece joined to it
    // is Al-Baqarah's passage itself.
    for (const r of old.pieces!.filter((p) => p.role === 'run').flatMap((p) => p.ranges).filter((r) => r.end < late.start || r.start > late.end)) {
      expect([r.start, surahRange(surahOfAyah(r.start).n).start]).toEqual([r.start, r.start]);
      expect([r.end, surahRange(surahOfAyah(r.end).n).end]).toEqual([r.end, r.end]);
    }
  });
});
