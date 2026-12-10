import { passageOfAyah, passageRange, surahOfAyah, surahRange, surahs } from '@/data/quran';
import { afterDayWith } from '@/lib/forecast';
import { addGoal } from '@/lib/goals';
import { buildPlan, dayAllowance, DEFAULT_SETTINGS, explainPlan, isDueOn, NO_AGENDA, noorFor, type PlanSettings, rebuildPlan, type Task } from '@/lib/plan';
import { dayKey, shiftDay } from '@/lib/strength';
import { juz, NOW, type Part, snapshotOf } from '@/lib/testing';
import { backLine, groupPassages, type PassageWhy, rowReason, rowTiming, SHORT_WORDS, SUMMARY_WORDS, type Why, whyOf, whyTitle } from '@/lib/why';

const noonOf = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12).getTime();
};

const THREE_JUZ: Part[] = [
  { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 5 },
  { ranges: [juz(29)], strength: 0.85, reviewedDaysAgo: 12 },
  // Shaky but not yet late: juz 28 25 days unreviewed would now be paid first, ahead of new work.
  { ranges: [juz(28)], strength: 0.6, reviewedDaysAgo: 6 },
];

/** Every string and number in a reason, however deep. */
function leaves(value: unknown, strings: string[], numbers: number[]): void {
  if (typeof value === 'string') strings.push(value);
  else if (typeof value === 'number') numbers.push(value);
  else if (Array.isArray(value)) for (const v of value) leaves(v, strings, numbers);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) leaves(v, strings, numbers);
}

describe('reasons agree with what the engine did, over a simulated month', () => {
  const cases: [string, Part[], PlanSettings][] = [
    ['three juz, 45 minutes', THREE_JUZ, { ...DEFAULT_SETTINGS, minutes: 45 }],
    ['three juz, 20 minutes, slow', THREE_JUZ, { ...DEFAULT_SETTINGS, minutes: 20, speed: { review: 1.4, fresh: 1.3 } }],
    ['two juz kept, weak half', [{ ranges: [juz(1)], strength: 0.95, reviewedDaysAgo: 20 }, { ranges: [juz(2)], strength: 0.4, reviewedDaysAgo: 30 }], { ...DEFAULT_SETTINGS, minutes: 30 }],
  ];

  test.each(cases)('%s', (_name, parts, s) => {
    let snapshot = snapshotOf(parts);
    let agenda = NO_AGENDA;
    let key = dayKey(NOW);
    const kinds = new Set<string>();
    let resumed = 0;
    for (let day = 0; day < 30; day++) {
      const time = noonOf(key);
      const plan = buildPlan(snapshot, s, time, agenda);
      const { outlook, trace } = explainPlan(snapshot, s, time, [], agenda);
      for (const task of plan) {
        const why: Why = whyOf(task, snapshot, s, time, [], agenda);
        if (why.kind === 'old' && why.continuesFrom) resumed++;
        kinds.add(why.kind);
        expect(why.kind).toBe(task.kind);

        const strings: string[] = [];
        const numbers: number[] = [];
        leaves(why, strings, numbers);
        for (const n of numbers) expect(Number.isInteger(n)).toBe(true);
        for (const text of strings) {
          expect(text).not.toMatch(/tier|interval|factor/i);
          expect(text).not.toMatch(/\d\.\d/);
        }
        expect(why.summary.length).toBeGreaterThan(10);

        // Short enough for a card, and one short sentence for the sheet.
        expect(why.short.split(/\s+/).length).toBeLessThanOrEqual(SHORT_WORDS);
        expect(why.summary.split(/\s+/).length).toBeLessThanOrEqual(SUMMARY_WORDS);
        expect(why.summary.replace(/\.$/, '')).not.toMatch(/[.!?] /);

        if (why.kind === 'old') {
          // Ported for the walk: every passage is next in the walk, or pulled forward, as the engine built it,
          // and none is resting.
          for (const p of why.passages) {
            const o = outlook.get(p.passage)!;
            expect(['walk', 'overdue', 'returned']).toContain(p.chosen);
            // A firm or settled passage is taken only once due, or as the walk passes it when it falls due before the walk is back.
            // Or read through with its surah (plan.ts walkWhole), another passage of which is owed today.
            const owed = (n: number) => {
              const q = outlook.get(n)!;
              return (q.tier !== 'firm' && q.tier !== 'settled') || isDueOn(q.dueDay, time) || q.dueDay <= shiftDay(dayKey(time), trace.old?.lap ?? 0);
            };
            const surahOf = (n: number) => surahOfAyah(passageRange(n).start).n;
            if (o.tier === 'firm' || o.tier === 'settled') expect(owed(p.passage) || why.passages.some((q) => q.passage !== p.passage && surahOf(q.passage) === surahOf(p.passage) && owed(q.passage))).toBe(true);
            const piece = task.pieces!.find((x) => x.ranges.some((r) => r.start <= passageRange(p.passage).end && r.end >= passageRange(p.passage).start))!;
            // A part joined to the run for another reason (a late piece read on from it, E42b) keeps that reason.
            const joined = (piece.joined ?? []).find((j) => j.ranges.some((r) => r.start <= passageRange(p.passage).end && r.end >= passageRange(p.passage).start));
            expect(p.chosen).toBe(joined ? joined.role : piece.role === 'run' ? 'walk' : piece.role);
          }
          // Pieces are the engine's, the run first; a run that continues from yesterday says where.
          expect(why.pieces.map((x) => x.role)).toEqual(task.pieces!.map((x) => x.role));
          expect(why.pieces.flatMap((piece) => piece.passages).sort((x, y) => x - y)).toEqual(why.passages.map((p) => p.passage).sort((x, y) => x - y));
          // The rows follow the order recited (the pieces' own order, as "Picks up at …" reads it), never mushaf order.
          expect(why.passages.map((p) => p.passage)).toEqual([...new Set(task.pieces!.flatMap((piece) => piece.ranges.flatMap((r) => why.passages.map((p) => p.passage).filter((n) => passageRange(n).start <= r.end && passageRange(n).end >= r.start))))]);
          if (why.picksUpAt && why.passages.length) expect(why.passages[0].title.startsWith(why.picksUpAt.replace(/ \d+$/, ''))).toBe(true);
          // The first words say truly where it begins.
          if (why.newRound) expect(why.summary).toMatch(/^New round from /);
          else if (why.picksUpAt) expect(why.summary).toContain(why.picksUpAt);
          else if (why.continuesFrom) expect(why.summary).toContain(why.continuesFrom);
          if (why.pieces.some((x) => x.role === 'overdue') && !why.skippedTimes) expect(why.summary).toMatch(/brought forward|Brought forward|due or overdue/);
          // Within the day's older review (the trace's own limit) plus the allowance a surah may be finished in (walkWhole,
          // SCHEDULING_CONTRACTS §7: max(3 minutes, 10%), 4.5 at 45), on the unrounded figures (`why.minutes` and
          // `why.dayMinutes` are rounded for words); 1e-6 is floating point only. Was a flat 3 over the rounded figures,
          // under the allowance at 45 minutes; met only while no day finished a surah past 3 (a trajectory moved by E42 did).
          expect(task.minutes ?? 0).toBeLessThanOrEqual(trace.old!.limit + dayAllowance(s.minutes) + 1e-6);
        }
        if (why.kind === 'new') {
          expect(why.end).not.toBeNull();
          expect(why.summary).toMatch(/^(You knew this before|Halved while|Continues from|Begins|One long ayah)\b/);
        }
        if (why.kind === 'rescue') expect(why.summary).toMatch(/last recited/);
        if (task.skippedTimes) expect(why.skippedTimes).toBe(task.skippedTimes);
      }
      ({ snapshot, agenda } = afterDayWith(snapshot, s, plan, time, agenda));
      key = shiftDay(key, 1);
    }
    expect(kinds.has('old')).toBe(true);
    expect(resumed).toBeGreaterThan(10);
  });
});

describe('reading a day mid-way', () => {
  test('with one task done, the others are explained from the same rebuild', () => {
    const snapshot = snapshotOf(THREE_JUZ);
    const s = { ...DEFAULT_SETTINGS, minutes: 45 };
    const plan = buildPlan(snapshot, s, NOW);
    const today = plan.map((t) => (t.kind === 'old' ? { ...t, done: true, rating: 'solid' as const, earned: noorFor(t, 'solid') } : t));
    const pending = rebuildPlan(snapshot, s, NOW, today).find((t) => !t.done)!;
    const why = whyOf(pending, snapshot, s, NOW, today);
    expect(why.kind).toBe(pending.kind);
    if (why.kind === 'new') expect(why.end).not.toBeNull();
    // The completed task is still explained, from the facts as they stand.
    expect(whyOf(today.find((t) => t.done)!, snapshot, s, NOW, today).kind).toBe('old');
  });
});

test('examples from the three-juz reciter', () => {
  const snapshot = snapshotOf(THREE_JUZ);
  const s = { ...DEFAULT_SETTINGS, minutes: 45 };
  const plan = buildPlan(snapshot, s, NOW);
  const old = whyOf(plan.find((t) => t.kind === 'old')!, snapshot, s, NOW);
  const fresh = whyOf(plan.find((t) => t.kind === 'new')!, snapshot, s, NOW);
  // No walk recited yet: it starts with what has waited longest; juz 28 needs repair, so some comes forward too.
  expect(old.summary).toBe('Sections due or overdue for review.');
  // The page already says "Old review": no second label that says the same.
  expect(old.short).toBe('');
  // A third of what is memorized needs repair, so new work is halved: that is the reason given.
  expect(fresh.summary).toBe('Halved while 32% of what you know needs repair.');
  expect(fresh.short).toBe('Halved for repair');
  // Juz 27 from its first surah (Adh-Dhariyat begins in Juz 26, so it is placed there).
  if (fresh.kind === 'new') expect(fresh.begins).toBe('At-Tur');
});

test('the second day of the walk continues from where the first ended', () => {
  const snapshot = snapshotOf(THREE_JUZ);
  const s = { ...DEFAULT_SETTINGS, minutes: 45 };
  const first = buildPlan(snapshot, s, NOW);
  const { snapshot: next, agenda } = afterDayWith(snapshot, s, first, NOW, NO_AGENDA);
  const tomorrow = noonOf(shiftDay(dayKey(NOW), 1));
  const old = buildPlan(next, s, tomorrow, agenda).find((t) => t.kind === 'old')!;
  const why = whyOf(old, next, s, tomorrow, [], agenda);
  expect(why.kind).toBe('old');
  if (why.kind !== 'old') return;
  expect(why.continuesFrom).not.toBeNull();
  expect(why.summary).toMatch(new RegExp(`^Continues after ${why.continuesFrom}, (where your last review stopped|plus sections brought forward)\\.$`));
  expect(why.short).toMatch(/^Continues \S+$/);
});

test('a kind skipped three days running says so', () => {
  const snapshot = snapshotOf(THREE_JUZ);
  const s = { ...DEFAULT_SETTINGS, minutes: 45 };
  const days = [1, 2, 3].map((n) => shiftDay(dayKey(NOW), -n));
  const agenda = { ...NO_AGENDA, skipDays: { new: days } };
  const fresh = buildPlan(snapshot, s, NOW, agenda).find((t) => t.kind === 'new')!;
  expect(fresh.skippedTimes).toBe(3);
  const why = whyOf(fresh, snapshot, s, NOW, [], agenda);
  expect(why.short).toBe('Skipped 3 times');
  expect(why.summary.split(/\s+/).length).toBeLessThanOrEqual(SUMMARY_WORDS);
});

describe('the old-review reason says truly where the run begins', () => {
  const keep = { ...DEFAULT_SETTINGS, minutes: 20, goal: 'keep' as const };
  const oldWhy = (parts: Part[], walk: number) => {
    const snapshot = snapshotOf(parts);
    const agenda = { ...NO_AGENDA, walk };
    const task = buildPlan(snapshot, keep, NOW, agenda).find((t) => t.kind === 'old')!;
    const why = whyOf(task, snapshot, keep, NOW, [], agenda);
    if (why.kind !== 'old') throw new Error('not old');
    expect(why.summary.split(/\s+/).length).toBeLessThanOrEqual(SUMMARY_WORDS);
    expect(why.short.split(/\s+/).length).toBeLessThanOrEqual(SHORT_WORDS);
    return { task, why };
  };

  test('after stepping over resting material: where it picks up, not the ayah before it', () => {
    // Juz 29 just recited and settled (resting); the walk stood at its start; juz 30 is due.
    const { task, why } = oldWhy(
      [
        { ranges: [juz(29)], strength: 1, reviewedDaysAgo: 1 },
        { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 10 },
      ],
      juz(29).start,
    );
    expect(task.pieces![0].ranges[0].start).toBe(juz(30).start);
    expect(why.picksUpAt).toBe('An-Naba 1');
    expect(why.summary).toBe('Picks up at An-Naba 1, next due after your last stop.');
    expect(why.short).toBe('Continues An-Naba');
  });

  test('with nothing left after the saved position: a new round from the start', () => {
    const { why } = oldWhy(
      [
        { ranges: [juz(1)], strength: 0.9, reviewedDaysAgo: 10 },
        { ranges: [juz(30)], strength: 1, reviewedDaysAgo: 1 },
      ],
      juz(30).start + 10,
    );
    expect(why.newRound).toBe(true);
    expect(why.summary).toBe('New round from Al-Fatihah 1, after a full round.');
    expect(why.short).toBe('Starts a new round');
  });

  test('a piece brought forward is mentioned beside the run', () => {
    const { task, why } = oldWhy(
      [
        { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 8 },
        { ranges: [juz(1)], strength: 0.9, reviewedDaysAgo: 50 },
      ],
      juz(30).start,
    );
    expect(task.pieces!.map((p) => p.role)).toEqual(['run', 'overdue']);
    expect(why.pulledMinutes).toBeGreaterThan(0);
    expect(why.summary).toBe(`Continues after ${why.continuesFrom}, plus sections brought forward.`);
  });

  // E41 review follow-up: with no trace (a recited task) the run's first range was taken as where it began, though a
  // late part joined to it comes first, and the saved walk (moved past the recitation) as where it stood before: Why
  // said "New round" of a plain day's review.
  test('a recited review never claims a new round from the walk it moved', () => {
    const snapshot = snapshotOf([
      { ranges: [juz(28)], strength: 0.9, reviewedDaysAgo: 10 },
      { ranges: [{ start: 5218, end: 5220 }], strength: 0.3, reviewedDaysAgo: 40 },
    ]);
    const agenda = { ...NO_AGENDA, walk: 5221 };
    const task = buildPlan(snapshot, keep, NOW, agenda).find((t) => t.kind === 'old')!;
    const live = whyOf(task, snapshot, keep, NOW, [], agenda);
    if (live.kind !== 'old') throw new Error('not old');
    expect(live.newRound).toBe(false);
    const done = { ...task, done: true, rating: 'solid' as const, earned: noorFor(task, 'solid') };
    const why = whyOf(done, snapshot, keep, NOW, [done], { ...agenda, walk: task.resume! });
    if (why.kind !== 'old') throw new Error('not old');
    expect(why.newRound).toBe(false);
    expect(why.short).not.toBe('Starts a new round');
    expect(why.summary).not.toMatch(/^New round/);
    // A plain run, recited: the saved walk now stands past it.
    const { task: plain } = oldWhy([{ ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 12 }], juz(30).start);
    const recited = { ...plain, done: true, rating: 'solid' as const, earned: noorFor(plain, 'solid') };
    const after = whyOf(recited, snapshotOf([{ ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 12 }]), keep, NOW, [recited], { ...NO_AGENDA, walk: plain.resume! });
    if (after.kind !== 'old') throw new Error('not old');
    expect(plain.resume!).toBeGreaterThan(juz(30).start);
    expect(after.newRound).toBe(false);
    expect(after.summary).not.toMatch(/^New round/);
  });

  test('every surah name keeps the lines within their word limits', () => {
    // The longest English surah name, in words, in each long sentence shape of lib/why.ts (keep these in step with it).
    const longest = Math.max(...surahs.map((s) => s.en.split(/\s+/).length));
    expect(`New round from ${'x '.repeat(longest)}1, plus sections brought forward.`.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(SUMMARY_WORDS);
    // The longest: "Picks up at Ali 'Imran 200, next due after your last stop." is exactly twelve (with "the next due" it was 13).
    expect(`Picks up at ${'x '.repeat(longest)}1, next due after your last stop.`.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(SUMMARY_WORDS);
    expect(`Continues ${'x '.repeat(longest)}`.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(SHORT_WORDS);
  });
});

describe('when a review piece comes back, and why', () => {
  it('says the interval and the spacing rule behind it in one line', () => {
    expect(backLine({ held: 'settled', comesRoundDays: 52 })).toBe('Back in 52 days: held solid twice, 5+ and 12+ days apart');
    expect(backLine({ held: 'firm', comesRoundDays: 30 })).toBe('Back in 30 days: held solid 5+ days apart');
    expect(backLine({ held: 'steady', comesRoundDays: 9, comesRoundMax: 11 })).toBe('Back in 9–11 days: steady');
    expect(backLine({ held: 'needs repair', comesRoundDays: 6 })).toBe('Back in 6 days: slipping, so sooner');
    expect(backLine({ held: 'newly learned', comesRoundDays: 1 })).toBe('Back tomorrow: newly learned, so daily');
    expect(backLine({ held: 'by heart', comesRoundDays: 365 })).toBe('Back in about a year: known by heart');
  });

  it('reads the interval whyOf gives each passage of old review', () => {
    const snapshot = snapshotOf([{ ranges: [juz(30)], strength: 0.95, reviewedDaysAgo: 40 }]);
    const plan = buildPlan(snapshot, DEFAULT_SETTINGS, NOW);
    const old = plan.find((t) => t.kind === 'old');
    if (!old) return;
    const why = whyOf(old, snapshot, DEFAULT_SETTINGS, NOW, plan);
    if (why.kind !== 'old') throw new Error('old');
    for (const p of why.passages) expect(backLine(p)).toContain(`${p.comesRoundDays}`);
  });
});

describe('new lines that serve a dated goal say so', () => {
  const snapshot = snapshotOf(THREE_JUZ);
  const s = { ...DEFAULT_SETTINGS, minutes: 45 };
  const today = dayKey(NOW);
  const goals = addGoal(addGoal([], { unit: 'surah', n: 18 }, shiftDay(today, 40), snapshot, today)!, { unit: 'amount', of: 'juz', count: 2 }, shiftDay(today, 200), snapshot, today)!;
  const agenda = { ...NO_AGENDA, goals };
  const plan = buildPlan(snapshot, s, NOW, agenda);
  const fresh = plan.find((t) => t.kind === 'new')!;

  test('the card’s words name the goal, within the length rules, and the reasons list every goal served', () => {
    const why = whyOf(fresh, snapshot, s, NOW, plan, agenda);
    expect(why.short).toBe('For Al-Kahf');
    expect(why.short.split(/\s+/).length).toBeLessThanOrEqual(SHORT_WORDS);
    expect(why.summary.split(/\s+/).length).toBeLessThanOrEqual(SUMMARY_WORDS);
    expect(why.summary).toMatch(/^Part of your goal, Al-Kahf by /);
    expect(why.kind === 'new' && why.goals.map((g) => g.title)).toEqual(['Al-Kahf', '2 more juz']);
  });

  test('without goals the words are as they were, and review never names a goal', () => {
    const plain = buildPlan(snapshot, s, NOW);
    const why = whyOf(plain.find((t) => t.kind === 'new')!, snapshot, s, NOW, plain);
    expect(why.kind === 'new' && why.goals).toEqual([]);
    expect(why.short).not.toMatch(/^For /);
    for (const task of plan.filter((t) => t.kind !== 'new')) expect(JSON.stringify(whyOf(task, snapshot, s, NOW, plan, agenda))).not.toContain('Al-Kahf');
  });

  test('an amount goal alone is said as what the lines count toward', () => {
    const only = { ...NO_AGENDA, goals: addGoal([], { unit: 'amount', of: 'juz', count: 2 }, shiftDay(today, 200), snapshot, today)! };
    const p = buildPlan(snapshot, s, NOW, only);
    const why = whyOf(p.find((t) => t.kind === 'new')!, snapshot, s, NOW, p, only);
    expect(why.short).toBe('For 2 more juz');
    expect(why.summary).toMatch(/^Counts toward 2 more juz by /);
  });
});

describe('the Why sheet in words (title, a section\u2019s reason, its timing)', () => {
  it('titles the sheet for the task', () => {
    expect(whyTitle({ kind: 'old' })).toBe('Why this review?');
    expect(whyTitle({ kind: 'recent' })).toBe('Why this review?');
    expect(whyTitle({ kind: 'rescue' })).toBe('Why this rescue?');
    expect(whyTitle({ kind: 'new' })).toBe('Why this memorization?');
    expect(whyTitle({ kind: 'new', relearn: true })).toBe('Why this relearning?');
  });

  const p = { chosen: 'walk' as const, held: 'steady' as const, overdueDays: 0, comesRoundDays: 9 };
  it('says why a section is here only as the engine chose it', () => {
    expect(rowReason(p, 'old')).toBe('Next in your review round');
    expect(rowReason({ ...p, chosen: 'overdue', held: 'needs repair' }, 'old')).toBe('Brought forward: it needs repair');
    expect(rowReason({ ...p, chosen: 'overdue', overdueDays: 3 }, 'old')).toBe('Brought forward: it is past due');
    expect(rowReason({ ...p, chosen: 'overdue' }, 'old')).toBe('Brought forward: the round would reach it too late');
    expect(rowReason({ ...p, chosen: 'check' }, 'old')).toBe('Known by heart: its yearly check');
    // No reason from the engine: none is made up.
    expect(rowReason({ ...p, chosen: null }, 'old')).toBeNull();
    expect(rowReason({ ...p, chosen: 'due' }, 'old')).toBeNull();
    expect(rowReason({ ...p, chosen: null, held: 'newly learned' }, 'recent')).toBe('Newly learned: reviewed daily');
    expect(rowReason({ ...p, chosen: null, comesRoundDays: 3 }, 'recent')).toBe('Reviewed every 3 days for now');
  });

  const t = { lastRecitedDays: 17, overdueDays: 0, dueInDays: 0, held: 'steady' as const };
  it('says when it was last recited and how it stands against its due day, never as days late', () => {
    expect(rowTiming(t)).toBe('Recited 17 days ago · due today');
    expect(rowTiming({ ...t, overdueDays: 3 })).toBe('Recited 17 days ago · due 3 days ago');
    expect(rowTiming({ ...t, overdueDays: 1 })).toBe('Recited 17 days ago · due yesterday');
    expect(rowTiming({ ...t, lastRecitedDays: 1, dueInDays: 4 })).toBe('Recited yesterday · due in 4 days');
    expect(rowTiming({ ...t, lastRecitedDays: null })).toBe('Not recited here yet · due today');
    expect(rowTiming({ ...t, held: 'by heart' })).toBe('Recited 17 days ago · checked once a year');
    // Several sections in one row need not share a due day: only "past due" is said of it, never a figure (CLAUDE.md: a row of several sections claims no figure).
    expect(rowTiming({ ...t, overdueDays: 3, passages: [1, 2] })).toBe('Recited 17 days ago · past due');
    expect(rowTiming({ ...t, passages: [1, 2] })).toBe('Recited 17 days ago');
  });

  it('a grouped row claims no figure; due today and due later are never one row', () => {
    const mulk = passageOfAyah(surahRange(67).start);
    const base: PassageWhy = { passage: mulk, title: '', lastRecitedDays: 20, comesRoundDays: 14, held: 'steady', overdueDays: 4, dueInDays: 0, confidence: 'solid', chosen: 'walk' };
    const rows = groupPassages([base, { ...base, passage: mulk + 1, overdueDays: 6 }]);
    expect(rows).toHaveLength(1);
    expect(rowTiming(rows[0])).toBe('Recited 20 days ago · past due');
    expect(groupPassages([{ ...base, overdueDays: 0 }, { ...base, passage: mulk + 1, overdueDays: 0, dueInDays: 2 }])).toHaveLength(2);
  });

  it('a row names what the task reads of its sections, never the whole surah for part of it', () => {
    // An old review reading An-Naba 11-40 (its first ten ayahs recited earlier today): the rows say 11-30 and 31-40, one
    // row An-Naba 11-40; never "An-Naba", which means all of it (the device check of 6b410ee; so on 3b101c5 as well).
    const naba = surahRange(78);
    const snapshot = snapshotOf([{ ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 15 }]);
    const task: Task = { id: 'old', kind: 'old', title: 'x', subtitle: '', ranges: [{ start: naba.start + 10, end: naba.end }], noor: 80, done: false };
    const why = whyOf(task, snapshot, { ...DEFAULT_SETTINGS, minutes: 30 }, NOW, [], NO_AGENDA);
    if (why.kind !== 'old') throw new Error(why.kind);
    expect(why.passages.map((p) => p.title)).toEqual(['An-Naba 11–30', 'An-Naba 31–40']);
    expect(groupPassages(why.passages).map((g) => g.title)).toEqual(['An-Naba 11–40']);
    // A section read whole keeps its name.
    const whole = whyOf({ ...task, ranges: [naba] }, snapshot, { ...DEFAULT_SETTINGS, minutes: 30 }, NOW, [], NO_AGENDA);
    expect(whole.kind === 'old' ? groupPassages(whole.passages).map((g) => g.title) : null).toEqual(['An-Naba']);
  });

});
