/**
 * One stretch shown as one thing: a whole surah is named as the surah, pieces
 * of old review that run on from each other are one piece, a rescue that runs
 * on from the walk is read with it, and no title names a surah twice or names
 * a surah it holds only part of. The scan at the end runs many reciters day by
 * day and checks everything a screen would show (`scanDay` in testing-split);
 * SCAN=1 prints what it found, by kind, with examples.
 */
import { hizbRange, juzRange, passageOfAyah, passageRange, quarterRange, surahRange } from '@/data/quran';
import { addAside } from '@/lib/agenda';
import { titleOf, titleOfRanges, spanTitle } from '@/lib/labels';
import { type Agenda, buildPlan, DEFAULT_SETTINGS, explainPlan, NO_AGENDA, type PlanSettings, readPlan } from '@/lib/plan';
import { emptySnapshot, type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState } from '@/lib/strength';
import { juz, memorizedRows, NOW, rowsFor, snapshotOf } from '@/lib/testing';
import { describeLong, mixedStart, type Pattern, simulate, spread } from '@/lib/testing-sim';
import { type Finding, scanDay, type SplitKind } from '@/lib/testing-split';
import { groupPassages, type PassageWhy, whyOf } from '@/lib/why';

const S = DEFAULT_SETTINGS;
const range = (surah: number, from: number, to: number) => ({ start: surahRange(surah).start + from - 1, end: surahRange(surah).start + to - 1 });

describe('titles name whole units as the unit', () => {
  test('whole surahs, one or several, are named, never by their ayahs', () => {
    expect(titleOf(surahRange(67))).toBe('Al-Mulk');
    expect(titleOf({ start: surahRange(67).start, end: surahRange(68).end })).toBe('Al-Mulk to Al-Qalam');
    // A whole quarter that is whole surahs reads as the surahs.
    expect(titleOf({ start: surahRange(78).start, end: surahRange(79).end })).toBe("An-Naba to An-Nazi'at");
    expect(titleOf(juzRange(30))).toBe('Juz 30');
    expect(titleOf(hizbRange(57))).toBe('Hizb 57');
    expect(titleOf(quarterRange(10))).toBe('Hizb 3, second quarter');
  });

  test('a surah given as its passages, in any order, is the surah', () => {
    const [a, b] = [passageOfAyah(surahRange(67).start), passageOfAyah(surahRange(67).end)];
    expect(a).not.toBe(b);
    expect(titleOfRanges([passageRange(b), passageRange(a)])).toBe('Al-Mulk');
    expect(titleOfRanges([range(67, 15, 30), range(67, 1, 14)])).toBe('Al-Mulk');
    expect(titleOfRanges([range(67, 1, 14), range(67, 15, 30), surahRange(68)])).toBe('Al-Mulk to Al-Qalam');
  });

  test('stretches apart are each named, the surah once, never "and 1 more"', () => {
    expect(titleOfRanges([range(113, 1, 2), surahRange(114)])).toBe('Al-Falaq 1–2 and An-Nas');
    expect(titleOfRanges([range(2, 40, 42), range(2, 8, 13)])).toBe('Al-Baqarah 8–13 and 40–42');
    expect(titleOfRanges([range(77, 1, 14), surahRange(78), range(79, 27, 46)])).toBe("Al-Mursalat 1–14, An-Naba and An-Nazi'at 27–46");
  });

  test('a stretch read in order: its ends when nothing is stepped over, its parts by name when something is', () => {
    expect(spanTitle([surahRange(104), surahRange(105)])).toBe('Al-Humazah to Al-Fil');
    // Al-Ma'un 1–5 stepped over (recited lately): never "Quraysh to Al-Ma'un 7", which reads as all of both.
    expect(spanTitle([surahRange(106), range(107, 6, 7)])).toBe("Quraysh and Al-Ma'un 6–7");
    // At-Tin 3–8 runs on into Al-'Alaq (one stretch); Al-Qadr and Al-Bayyinah are stepped over.
    expect(spanTitle([range(95, 3, 8), surahRange(96), surahRange(99)])).toBe('At-Tin 3 to Al-\'Alaq 19 and Az-Zalzalah');
    expect(spanTitle([range(67, 1, 10), range(67, 15, 30)])).toBe('Al-Mulk 1–10 and 15–30');
    // The owner's case: the round wraps to Al-Qalam and steps over what is not due.
    expect(spanTitle([range(68, 1, 33), range(69, 38, 52)])).toBe('Al-Qalam 1–33 and Al-Haqqah 38–52');
    // More parts than can be named: the ends, said to be in parts.
    expect(spanTitle([range(68, 1, 5), range(68, 20, 25), range(69, 1, 3), range(69, 38, 52)])).toBe('Al-Qalam 1 to Al-Haqqah 52, in parts');
  });
});

describe('old review: what runs on is one piece', () => {
  const j = juzRange(30);
  const settings: PlanSettings = { ...S, minutes: 10, goal: 'keep' };

  test('late material just before the walk is read with it, and still said to be late', () => {
    const asr = surahRange(103);
    const snapshot = snapshotOf([
      { ranges: [{ start: j.start, end: asr.start - 1 }, { start: asr.end + 1, end: j.end }], strength: 0.9, reviewedDaysAgo: 20 },
      { ranges: [asr], strength: 0.9, reviewedDaysAgo: 45 },
    ]);
    const agenda: Agenda = { ...NO_AGENDA, walk: surahRange(104).start };
    const old = buildPlan(snapshot, settings, NOW, agenda).find((t) => t.kind === 'old')!;
    const run = old.pieces!.find((p) => p.role === 'run')!;
    // Before: "Al-Humazah 1 to Al-Falaq 3" and, apart, overdue "Al-'Asr".
    // The title names everything read, in reading order (E17, owner D-I): the run, then the piece pulled from before it.
    expect(old.title).toBe('Al-\'Asr 1 to Al-Falaq 3, then Al-Mutaffifin 1 to Al-Buruj 16');
    expect(run.ranges[0].start).toBe(asr.start);
    expect(run.joined).toEqual([{ role: 'overdue', ranges: [asr] }]);
    expect(old.overdue).toBe(true);
    // The walk goes on where the walk stopped, not where the late part ended.
    expect(old.resume).toBe(run.ranges[run.ranges.length - 1].end + 1);
    const why = whyOf(old, snapshot, settings, NOW, [], agenda);
    if (why.kind !== 'old') throw new Error('old');
    expect(why.overdue).toContainEqual({ title: 'Al-\'Asr', waitedDays: 45 });
    expect(why.passages.find((p) => p.passage === passageOfAyah(asr.start))!.chosen).toBe('overdue');
    // No two pieces run on from each other.
    for (const a of old.pieces!) for (const b of old.pieces!) if (a !== b) expect(a.ranges[a.ranges.length - 1].end + 1).not.toBe(b.ranges[0].start);
  });

  test('a rescue that runs into the walk is read with it, not as a task of its own', () => {
    const snapshot = snapshotOf([
      { ranges: [{ start: j.start, end: surahRange(102).end }], strength: 0.9, reviewedDaysAgo: 1 },
      { ranges: [juzRange(29), { start: surahRange(104).start, end: j.end }], strength: 0.9, reviewedDaysAgo: 20 },
      { ranges: [surahRange(103)], strength: 0.3, reviewedDaysAgo: 20 },
    ]);
    const agenda: Agenda = { ...NO_AGENDA, walk: surahRange(104).start };
    const plan = buildPlan(snapshot, settings, NOW, agenda);
    // Before: "Rescue: Al-'Asr" and "Old review: Al-Humazah to Al-Ikhlas".
    expect(plan.some((t) => t.kind === 'rescue')).toBe(false);
    const old = plan.find((t) => t.kind === 'old')!;
    // Every piece named (E17, owner D-I): the run with the rescue folded in, then the piece read after it.
    // Since E42b the minutes the run leaves go to material left out that is past its deadline (never on an overloaded
    // day): Al-Muzzammil 20, a passage of one ayah, read whole in them.
    expect(old.title).toBe('Al-\'Asr to Al-Ikhlas, then Al-Qalam 1 to Al-Haqqah 17 and Al-Muzzammil 20');
    expect(old.pieces![0].joined).toEqual([{ role: 'rescue', ranges: [surahRange(103)] }]);
    // The same minutes as before, now in old review: the day's budget is unchanged.
    expect(plan.reduce((m, t) => m + (t.minutes ?? 0), 0)).toBeLessThanOrEqual(settings.minutes + 3);
    const why = whyOf(old, snapshot, settings, NOW, [], agenda);
    if (why.kind !== 'old') throw new Error('old');
    expect(why.slipping).toEqual(['Al-\'Asr']);
    expect(why.passages.find((p) => p.passage === passageOfAyah(surahRange(103).start))!.chosen).toBe('rescue');
    expect(explainPlan(snapshot, settings, NOW, [], agenda).trace.old!.chosen.get(passageOfAyah(surahRange(103).start))).toBe('rescue');
  });

  test('a saved plan keeps what each piece joined, and drops it when damaged', () => {
    const piece = { role: 'run', title: 'Al-\'Asr to Al-Fil', ranges: [{ start: surahRange(103).start, end: surahRange(105).end }], minutes: 3 };
    const task = { id: 'old', kind: 'old', title: 'Al-\'Asr to Al-Fil', subtitle: '3 sections', ranges: piece.ranges, noor: 80, done: false };
    const kept = readPlan(JSON.stringify([{ ...task, pieces: [{ ...piece, joined: [{ role: 'overdue', ranges: [surahRange(103)] }] }] }]))!;
    expect(kept[0].pieces![0].joined).toEqual([{ role: 'overdue', ranges: [surahRange(103)] }]);
    const damaged = readPlan(JSON.stringify([{ ...task, pieces: [{ ...piece, joined: [{ role: 'nonsense', ranges: [{ start: 0, end: -1 }] }] }] }]))!;
    expect(damaged[0].pieces![0].joined).toBeUndefined();
  });
});

describe('new work', () => {
  test('relearning and the new lines after it in the same surah name the surah once', () => {
    const snapshot = withRows(snapshotOf([]), [
      ...memorizedRows({ ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 3 }),
      ...rowsFor([range(77, 1, 14)], { state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW }),
    ]);
    const task = buildPlan(snapshot, { ...S, minutes: 30 }, NOW).find((t) => t.kind === 'new')!;
    expect(task.relearn).toBe(true);
    expect(task.then?.title).toMatch(/^Al-Mursalat 15–\d+$/);
    // Before: "Al-Mursalat 1–14, then Al-Mursalat 15–18".
    expect(task.title).toBe(`Al-Mursalat 1–14, then ${task.then!.title.slice('Al-Mursalat '.length)}`);
  });

  test('a portion across surahs names a surah only begun by its ayah', () => {
    // Al-Falaq 1–4 known: the next lesson begins at Al-Falaq 5 and goes on into Al-Ikhlas.
    const snapshot = snapshotOf([{ ranges: [surahRange(114), range(113, 1, 4)], strength: 0.9, reviewedDaysAgo: 1, learnedDaysAgo: 1 }]);
    // Juz 'Amma from An-Nas (`ammaFrom: 'end'`), so the surah after Al-Falaq in the order is the one before it.
    const task = buildPlan(snapshot, { ...S, minutes: 20, ammaFrom: 'end' }, NOW).find((t) => t.kind === 'new')!;
    expect(task.ranges[0]).toEqual(range(113, 5, 5));
    // Before: "Al-Falaq to Al-Ikhlas", as if all of Al-Falaq were new.
    expect(task.title.startsWith('Al-Falaq 5 to ')).toBe(true);
    // From An-Naba forward (the default) the day goes on to An-Naba, apart in the mushaf: each stretch is named,
    // and Al-Falaq still by its ayah.
    const forward = buildPlan(snapshot, { ...S, minutes: 20 }, NOW).find((t) => t.kind === 'new')!;
    expect(forward.ranges[0]).toEqual(range(113, 5, 5));
    expect(forward.title).toMatch(/^Al-Falaq 5, then An-Naba 1–\d+$/);
  });
});

describe('the Why sheet lists a surah held alike once', () => {
  const why = (passage: number, over: Partial<PassageWhy> = {}): PassageWhy => ({
    passage,
    title: titleOf(passageRange(passage)),
    lastRecitedDays: 12,
    comesRoundDays: 10,
    held: 'steady',
    overdueDays: 0,
    dueInDays: 0,
    confidence: 'solid',
    chosen: 'walk',
    ...over,
  });
  const mulk = [passageOfAyah(surahRange(67).start), passageOfAyah(surahRange(67).end)];

  test('neighbours of one surah alike are one row under its name, their intervals as a span', () => {
    const rows = groupPassages([why(mulk[0]), why(mulk[1], { comesRoundDays: 11 })]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ title: 'Al-Mulk', passages: mulk, comesRoundDays: 10, comesRoundMax: 11 });
  });

  test('a row names as much of its passages as the task reads, never the bare surah for part of it', () => {
    const read = { start: surahRange(67).start + 5, end: passageRange(mulk[0]).end };
    const rows = groupPassages([why(mulk[0], { title: titleOf(read), read: [read] }), why(mulk[1])]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ title: 'Al-Mulk 6–30', passages: mulk });
  });

  test('passages held differently, or in another surah, stay apart', () => {
    expect(groupPassages([why(mulk[0]), why(mulk[1], { confidence: 'shaky' })])).toHaveLength(2);
    expect(groupPassages([why(mulk[0]), why(mulk[1], { lastRecitedDays: 3 })])).toHaveLength(2);
    expect(groupPassages([why(mulk[1]), why(mulk[1] + 1)])).toHaveLength(2);
  });
});

// The scan: many reciters, every day, everything a screen shows.

type Case = { name: string; start: () => Snapshot; settings: PlanSettings; pattern: Pattern; away?: [number, number]; edit?: (agenda: Agenda, day: number, snapshot: Snapshot, time: number) => Agenda };

function cases(budgets: number[]): Case[] {
  const out: Case[] = [];
  for (const minutes of budgets) {
    out.push({ name: `nothing ${minutes}`, start: () => emptySnapshot(), settings: { ...S, minutes }, pattern: 'mixed' });
    out.push({ name: `nothing from the start ${minutes}`, start: () => emptySnapshot(), settings: { ...S, minutes, direction: 'start' }, pattern: 'mixed' });
    out.push({ name: `juz 30 ${minutes}`, start: () => mixedStart(30, 30), settings: { ...S, minutes }, pattern: 'skips' });
    out.push({ name: `juz 28-30, away 9 days ${minutes}`, start: () => mixedStart(28, 30), settings: { ...S, minutes }, pattern: 'mixed', away: [40, 9] });
    out.push({ name: `juz 21-30 ${minutes}`, start: () => mixedStart(21, 30), settings: { ...S, minutes }, pattern: 'mixed' });
    out.push({ name: `juz 6-30 kept ${minutes}`, start: () => mixedStart(6, 30), settings: { ...S, minutes, goal: 'keep' }, pattern: 'skips' });
    out.push({ name: `juz 1-2 from the start ${minutes}`, start: () => spread(1, 2, 0.8, 20), settings: { ...S, minutes, direction: 'start' }, pattern: 'mixed' });
    out.push({
      name: `slipping surahs ${minutes}`,
      start: () =>
        snapshotOf([
          { ranges: [surahRange(67), surahRange(36)], strength: 0.4, reviewedDaysAgo: 30 },
          { ranges: [surahRange(78), surahRange(18)], strength: 0.9, reviewedDaysAgo: 10 },
        ]),
      settings: { ...S, minutes },
      pattern: 'mixed',
    });
    out.push({
      name: `forgot part of Al-Mursalat ${minutes}`,
      start: () =>
        withRows(snapshotOf([]), [
          ...memorizedRows({ ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 3 }),
          ...rowsFor([range(77, 1, 14)], { state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW }),
        ]),
      settings: { ...S, minutes },
      pattern: 'mixed',
    });
    const kept: PlanSettings = { ...S, minutes, goal: 'keep' };
    out.push({
      name: `surahs set aside ${minutes}`,
      start: () => mixedStart(26, 30),
      settings: kept,
      pattern: 'mixed',
      edit: (agenda, day, snapshot, time) => {
        if (day % 20 !== 3) return agenda;
        const n = [67, 68, 56, 55, 75, 69][Math.floor(day / 20) % 6];
        return addAside(agenda, { unit: 'surah', n }, 'review', day % 40 === 3 ? null : 14, snapshot, kept, time) ?? agenda;
      },
    });
  }
  return out;
}

/** What must never be seen. The rest (a surah learned over days beside its recent review, and the like) is by design. */
const NEVER: SplitKind[] = ['pieces-contiguous', 'and-more', 'whole-surah-digits', 'unit-unnamed', 'relearn-then', 'name-for-part'];

function scan(list: Case[], days: number) {
  const counts = new Map<string, number>();
  const examples = new Map<string, string[]>();
  let planned = 0;
  const add = (f: Finding, where: string) => {
    counts.set(f.kind, (counts.get(f.kind) ?? 0) + 1);
    const seen = examples.get(f.kind) ?? [];
    if (seen.length < 4) seen.push(`${where}: ${f.text}`);
    examples.set(f.kind, seen);
  };
  for (const c of list) {
    simulate({
      start: c.start(),
      settings: c.settings,
      days,
      pattern: c.pattern,
      away: c.away,
      edit: c.edit,
      onDay: (d) => {
        if (!d.plan.length) return;
        planned++;
        for (const f of scanDay(d.plan, d.before)) add(f, `${c.name}, day ${d.day}`);
        // A rescue never runs on from (or into) the walk's run: it would have been read with it.
        const run = d.plan.find((t) => t.kind === 'old')?.pieces?.find((p) => p.role === 'run');
        const rescue = d.plan.find((t) => t.kind === 'rescue');
        if (run && rescue) {
          const touch = run.ranges.some((r) => rescue.ranges.some((x) => r.end + 1 === x.start || x.end + 1 === r.start));
          if (touch) add({ kind: 'pieces-contiguous', text: `run "${run.title}" + rescue "${rescue.title}"` }, `${c.name}, day ${d.day}`);
        }
      },
    });
  }
  if (process.env.SCAN) {
    const lines = [`${planned} days planned`];
    for (const [k, n] of [...counts.entries()].sort((a, b) => b[1] - a[1])) lines.push(`${k}: ${n}`, ...(examples.get(k) ?? []).map((e) => `   ${e}`));
    console.log(lines.join('\n'));
  }
  return { counts, examples, planned };
}

test('a month of plans for many reciters: no stretch shown as two, no surah named for part of it', () => {
  const { counts, examples, planned } = scan(cases([10, 30]), 30);
  expect(planned).toBeGreaterThan(500);
  for (const kind of NEVER) expect([kind, counts.get(kind) ?? 0, examples.get(kind) ?? []]).toEqual([kind, 0, []]);
});

describeLong('long scan', () => {
  test('120 days, budgets 10 to 60: no stretch shown as two, no surah named for part of it', () => {
    const { counts, examples } = scan(cases([10, 20, 30, 45, 60]), 120);
    for (const kind of NEVER) expect([kind, counts.get(kind) ?? 0, examples.get(kind) ?? []]).toEqual([kind, 0, []]);
  });
});
