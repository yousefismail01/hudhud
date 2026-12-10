/**
 * E8 and U4 (PLAN §7.9, owner's contract): a passage mixing weak and held ayahs (by what each ayah's own last
 * rating recorded) is surveyed as one record per stretch. The weak stretch has its own tier, interval, deadline and
 * rescue; the rest keeps its own classification and timing; coverage is exact; at most one piece of a passage a day.
 */
import { type AyahRange, juzOfAyah, passageOfAyah, passageRange, surahOfAyah, surahRange, TOTAL_AYAHS } from '@/data/quran';
import { restingWell, weakSpots, withRecitation } from '@/lib/forecast';
import { attentionIn, attentionOf, type Health, retentionNow, standingsOf } from '@/lib/health';
import { ayahHifz } from '@/lib/mushaf-hifz';
import { isShortSurah } from '@/lib/heart';
import {
  type Agenda,
  buildPlan,
  cycleOn,
  DEFAULT_SETTINGS,
  deadlineDays,
  isDueOn,
  NO_AGENDA,
  outlookAt,
  outlookByPassage,
  passageOutlook,
  type PassageOutlook,
  type PlanSettings,
  planStatus,
  REPAIR_BELOW,
  rowLate,
  settleGapsFor,
  type Task,
  withoutWeakStretches,
} from '@/lib/plan';
import { applyRecitation } from '@/lib/recitation';
import { type Snapshot, summarize, withRows } from '@/lib/snapshot';
import { AyahState, type AyahStateValue, calendarDaysBetween, type Confidence, confidenceOf, DAY_MS, dayKey, SETTLED_GAP_DAYS, SOFTENED_STRENGTH } from '@/lib/strength';
import { juz, NOW, snapshotOf } from '@/lib/testing';
import { mixedStart, type Pattern, simulate, spread } from '@/lib/testing-sim';
import { whyOf } from '@/lib/why';
import { passageNode } from '@/ui/nodes';
import { outlookLine } from '@/ui/outlook';

const KEEP: PlanSettings = { ...DEFAULT_SETTINGS, goal: 'keep', minutes: 30 };
// Al-Mulk's first passage: in a surah of two passages, so no short-surah rule (D-B) reads it whole.
const P = passageOfAyah(surahRange(67).start);
const R = passageRange(P);
const idsOf = (ranges: readonly { start: number; end: number }[]) => ranges.flatMap((r) => Array.from({ length: r.end - r.start + 1 }, (_, k) => r.start + k));
const rowsOf = (snapshot: Snapshot, p = P, settings = KEEP, now = NOW) => passageOutlook(snapshot, settings, now).filter((o) => o.passage === p);

/** Juz 29 and 30 held, reviewed three days ago, with passage P settled and last reviewed 20 days ago; `edit` rewrites some of P. */
function world(edit: { ids: number[]; strength: number; reviewedDaysAgo: number }[] = []): Snapshot {
  let s = snapshotOf([
    { ranges: [juz(29), juz(30)], strength: 0.9, reviewedDaysAgo: 3 },
    { ranges: [R], strength: 1, reviewedDaysAgo: 20 },
  ]);
  for (const e of edit) {
    s = withRows(
      s,
      e.ids.map((id) => ({ ayah_id: id, state: AyahState.Memorized, strength: e.strength, last_reviewed_at: NOW - e.reviewedDaysAgo * DAY_MS, memorized_at: 0, updated_at: NOW })),
    );
  }
  return s;
}

/** The rows of a passage partition its memorized ayahs exactly: sorted, disjoint, each ayah in one row, each row's ends memorized. */
function expectExact(snapshot: Snapshot, rows: PassageOutlook[], p = P) {
  const { start, end } = passageRange(p);
  const seen = new Set<number>();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i].range;
    if (i > 0) expect(r.start).toBeGreaterThan(rows[i - 1].range.end);
    expect(snapshot.state[r.start]).toBe(AyahState.Memorized);
    expect(snapshot.state[r.end]).toBe(AyahState.Memorized);
    for (let id = r.start; id <= r.end; id++) if (snapshot.state[id] === AyahState.Memorized) seen.add(id);
  }
  for (let id = start; id <= end; id++) expect(seen.has(id)).toBe(snapshot.state[id] === AyahState.Memorized);
}

describe('a weak stretch is its own record (E8)', () => {
  test('an isolated weak ayah: its own repair row; its neighbours keep their tier and due day', () => {
    const plain = rowsOf(world());
    expect(plain).toHaveLength(1);
    const mid = R.start + 5;
    const mixed = world([{ ids: [mid], strength: 0.3, reviewedDaysAgo: 1 }]);
    const rows = rowsOf(mixed);
    expect(rows.map((o) => [o.range.start, o.range.end])).toEqual([
      [R.start, mid - 1],
      [mid, mid],
      [mid + 1, R.end],
    ]);
    expect(rows[1].tier).toBe('repair');
    for (const o of [rows[0], rows[2]]) {
      expect(o.tier).toBe(plain[0].tier);
      expect(o.dueDay).toBe(plain[0].dueDay);
    }
    expectExact(mixed, rows);
  });

  test('several weak stretches in one passage: each its own row, the held ones as before', () => {
    const plain = rowsOf(world())[0];
    const a = [R.start + 2, R.start + 3];
    const b = [R.start + 9, R.start + 10, R.start + 11];
    const mixed = world([
      { ids: a, strength: 0.3, reviewedDaysAgo: 2 },
      { ids: b, strength: 0.6, reviewedDaysAgo: 4 },
    ]);
    const rows = rowsOf(mixed);
    expect(rows).toHaveLength(5);
    expect(rows.filter((o) => o.tier === 'repair').map((o) => [o.range.start, o.range.end])).toEqual([
      [a[0], a[1]],
      [b[0], b[2]],
    ]);
    for (const o of rows.filter((x) => x.tier !== 'repair')) {
      expect(o.tier).toBe(plain.tier);
      expect(o.dueDay).toBe(plain.dueDay);
    }
    expectExact(mixed, rows);
  });

  test('a softened head (U4): the head comes back sooner, the settled tail keeps its own deadline', () => {
    const plain = rowsOf(world())[0];
    const head = idsOf([{ start: R.start, end: R.start + 4 }]);
    const rows = rowsOf(world([{ ids: head, strength: SOFTENED_STRENGTH, reviewedDaysAgo: 0 }]));
    expect(rows).toHaveLength(2);
    expect(rows[0].tier).toBe('standard');
    expect(rows[0].intervalDays).toBeLessThan(rows[1].intervalDays);
    expect(rows[1].tier).toBe('settled');
    expect(rows[1].dueDay).toBe(plain.dueDay);
    // Tomorrow the tail is still within its own deadline.
    expect(calendarDaysBetween(NOW - 20 * DAY_MS, NOW + DAY_MS)).toBeLessThanOrEqual(deadlineDays(rows[1].tier, rows[1].intervalDays));
  });

  test('noncontiguous memorization: rows hold only memorized ayahs, every one once', () => {
    let s = world([{ ids: idsOf([{ start: R.end - 3, end: R.end }]), strength: 0.3, reviewedDaysAgo: 1 }]);
    // A gap of ayahs never memorized, inside the held part and just before the weak stretch.
    s = withRows(s, [R.start + 4, R.start + 5, R.end - 4].map((id) => ({ ayah_id: id, state: AyahState.NotStarted, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW })));
    const rows = rowsOf(s);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ tier: 'repair', range: { start: R.end - 3, end: R.end } });
    expectExact(s, rows);
  });

  test('a passage only reviewed in part, all of it rated alike, stays one record: no per-ayah strength is invented', () => {
    const s = world([{ ids: idsOf([{ start: R.start, end: R.start + 6 }]), strength: 1, reviewedDaysAgo: 1 }]);
    expect(rowsOf(s)).toHaveLength(1);
  });

  test('a long surah: a weak stretch of Al-Baqarah is its own row and the row holding an ayah is found by `outlookAt`', () => {
    const q = passageOfAyah(surahRange(2).start + 100);
    const r = passageRange(q);
    expect(isShortSurah(2)).toBe(false);
    const s = withRows(
      snapshotOf([{ ranges: [{ start: surahRange(2).start, end: surahRange(2).end }], strength: 0.95, reviewedDaysAgo: 10 }]),
      [r.start + 1, r.start + 2].map((id) => ({ ayah_id: id, state: AyahState.Memorized, strength: 0.3, last_reviewed_at: NOW - DAY_MS, memorized_at: 0, updated_at: NOW })),
    );
    const all = passageOutlook(s, KEEP, NOW);
    const rows = all.filter((o) => o.passage === q);
    expect(rows).toHaveLength(3);
    expect(outlookAt(all, r.start + 1)!.tier).toBe('repair');
    expect(outlookAt(all, r.start)!.tier).not.toBe('repair');
    expect(outlookAt(all, r.end)!.tier).not.toBe('repair');
    expect(outlookAt(all, TOTAL_AYAHS)).toBeUndefined();
  });
});

describe('the stretch is attended, the rest is not made urgent (PLAN §7.9 property)', () => {
  // Every 23rd passage of juz 21–30 in a surah of more than one passage, with at least 8 ayahs: its first, middle or last
  // quarter (at most 25 %) rated Forgot today. 20 juz held at 30 minutes.
  const cases: [number, 'head' | 'middle' | 'tail'][] = [];
  const where = ['head', 'middle', 'tail'] as const;
  for (let p = passageOfAyah(juz(21).start), k = 0; p <= passageOfAyah(TOTAL_AYAHS); p += 23, k++) {
    const r = passageRange(p);
    if (r.end - r.start + 1 >= 8 && !isShortSurah(surahOfAyah(r.start).n)) cases.push([p, where[k % 3]]);
  }

  test.each(cases)('passage %i, %s rated Forgot: pieces read the stretch and its context only; the rest keeps its due day', (p, at) => {
    const r = passageRange(p);
    const n = r.end - r.start + 1;
    const len = Math.max(1, Math.floor(n / 4));
    const first = at === 'head' ? r.start : at === 'tail' ? r.end - len + 1 : r.start + Math.floor((n - len) / 2);
    const stretch = { start: first, end: first + len - 1 };
    const start = snapshotOf([
      { ranges: Array.from({ length: 10 }, (_, i) => juz(21 + i)), strength: 0.9, reviewedDaysAgo: 4 },
      { ranges: [r], strength: 1, reviewedDaysAgo: 20 },
    ]);
    const before = rowsOf(start, p)[0];
    const task: Task = { id: 'extra-1', kind: 'old', title: 'x', subtitle: '', ranges: [stretch], noor: 80, done: false, unit: 'passage', extra: true };
    const rec = applyRecitation({ snapshot: start, task, rating: 'weak', time: NOW, startedAt: 0, day: dayKey(NOW), settings: KEEP, log: [] });
    const after = rec.after;
    const agenda = withRecitation(NO_AGENDA, { ...rec, time: NOW });
    const rows = rowsOf(after, p);
    const weak = rows.find((o) => o.range.start === stretch.start && o.range.end === stretch.end)!;
    expect(weak.tier).toBe('repair');
    // The rest keeps its tier, and its timing runs from its own last review (20 days ago), never the stretch's. Its due
    // day is unchanged whenever the day's cycle is (a Forgot adds load, and every interval follows the cycle: not this rule's).
    const sameCycle = cycleOn(after, KEEP, NOW) === cycleOn(start, KEEP, NOW);
    for (const o of rows.filter((x) => x !== weak)) {
      expect(o.tier).toBe(before.tier);
      expect(calendarDaysBetween(NOW - 20 * DAY_MS, o.dueAt)).toBe(o.intervalDays);
      if (sameCycle) expect(o.dueDay).toBe(before.dueDay);
    }
    const context = new Set([...idsOf([stretch]), stretch.start - 1, stretch.end + 1]);
    let read: number | null = null;
    simulate({
      start: after,
      agenda,
      settings: KEEP,
      now: NOW + DAY_MS,
      days: deadlineDays(weak.tier, weak.intervalDays) + 1,
      pattern: 'solid',
      onDay: (d) => {
        // Until the stretch is read, the rest of the passage is never brought forward in a piece of its own.
        if (read !== null) return;
        for (const t of d.plan) {
          if (t.kind === 'new') continue;
          const pieces = t.pieces?.length ? t.pieces.flatMap((x) => [...(x.role === 'run' ? [] : [x.ranges]), ...(x.joined ?? []).map((j) => j.ranges)]) : t.kind === 'rescue' ? [t.ranges] : [];
          for (const id of idsOf(pieces.flat())) if (passageOfAyah(id) === p) expect(context.has(id)).toBe(true);
          if (t.ranges.some((x) => x.start <= stretch.end && stretch.start <= x.end)) read = d.day;
        }
      },
    });
    // The stretch is read no later than its own deadline asks.
    expect(read).not.toBeNull();
  });
});

describe('over months of mixed ratings', () => {
  test('repeated Forgot on one stretch: the stretch is repair and read within its deadline; its neighbours never become repair', () => {
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, goal: 'keep', minutes: 30 };
    const stretch = { start: R.start + 3, end: R.start + 5 };
    const hits = (t: Task) => t.ranges.some((x) => x.start <= stretch.end && stretch.start <= x.end);
    const rate = (t: Task): Confidence => (hits(t) ? 'weak' : 'solid');
    let lastRead = NOW;
    // Persistent rescue: the stretch slipping again and again is rescued, and the walk goes on around it.
    let rescued = 0;
    const walks = new Set<number | null>();
    // Ayahs rated Forgot with the stretch (a task reading on past it is rated as one): those are weak by their own rating.
    const ratedWeak = new Set<number>();
    simulate({
      start: world([{ ids: idsOf([stretch]), strength: 0.3, reviewedDaysAgo: 0 }]),
      settings,
      days: 120,
      pattern: 'solid',
      rate: (t) => rate(t),
      recited: (t, rating) => {
        if (rating === 'weak') for (const id of idsOf(t.ranges)) ratedWeak.add(id);
      },
      onDay: (d) => {
        const own = d.at(stretch.start)!;
        expect(own.tier).toBe('repair');
        for (const id of [R.start, R.end]) if (!ratedWeak.has(id)) expect(d.at(id)!.tier).not.toBe('repair');
        expect(calendarDaysBetween(lastRead, d.time)).toBeLessThanOrEqual(deadlineDays(own.tier, own.intervalDays));
        if (d.plan.some((t) => t.kind !== 'new' && hits(t))) lastRead = d.time;
        if (d.plan.some((t) => t.kind === 'rescue' && hits(t))) rescued++;
        walks.add(d.agenda.walk);
      },
    });
    expect(rescued).toBeGreaterThanOrEqual(10);
    expect(walks.size).toBeGreaterThanOrEqual(20);
  });

  test('ten juz at 30 minutes, 150 days of mixed ratings: no ayah twice, no passage in two pieces, every review on memorized ayahs', () => {
    let splitDays = 0;
    simulate({
      start: mixedStart(21, 30),
      settings: { ...DEFAULT_SETTINGS, minutes: 30 },
      days: 150,
      pattern: 'mixed',
      onDay: (d) => {
        if (d.rows.length > d.outlook.size) splitDays++;
        const seen = new Set<number>();
        const pieceOf = new Map<number, string>();
        for (const t of d.plan) {
          if (t.kind === 'new') continue;
          const pieces = t.pieces?.length ? t.pieces.map((x, i) => ({ tag: `${t.kind}${i}`, ranges: x.ranges })) : [{ tag: t.kind, ranges: t.ranges }];
          for (const piece of pieces) {
            for (const id of idsOf(piece.ranges)) {
              expect(seen.has(id)).toBe(false);
              seen.add(id);
              expect(d.before.state[id]).toBe(AyahState.Memorized);
              const p = passageOfAyah(id);
              const was = pieceOf.get(p);
              if (was && !was.startsWith('recent') && !piece.tag.startsWith('recent')) expect(was).toBe(piece.tag);
              pieceOf.set(p, piece.tag);
            }
          }
        }
      },
    });
    // The case exercises passages surveyed by stretches.
    expect(splitDays).toBeGreaterThan(50);
  });
});

describe('rescue is for the stretch (PLAN §7.9: repair timing and rescue apply to the stretch)', () => {
  const B = surahRange(2);
  /** Al-Baqarah held and resting, its first 41 ayahs due (the run's day), and one passage's head due and its last three ayahs slipping. */
  function baqarah(at: number) {
    const q = passageOfAyah(B.start + at);
    const r = passageRange(q);
    const tail = idsOf([{ start: r.end - 2, end: r.end }]);
    let s = snapshotOf([{ ranges: [B], strength: 0.95, reviewedDaysAgo: 10 }]);
    const set = (ids: number[], strength: number, ago: number) =>
      (s = withRows(s, ids.map((id) => ({ ayah_id: id, state: AyahState.Memorized, strength, last_reviewed_at: NOW - ago * DAY_MS, memorized_at: 0, updated_at: NOW }))));
    set(idsOf([{ start: B.start, end: B.start + 40 }]), 0.95, 45);
    set(idsOf([{ start: r.start, end: r.end - 3 }]), 0.95, 45);
    set(tail, 0.2, 9);
    return { s, r, tail, agenda: { ...NO_AGENDA, walk: B.start } };
  }

  test('a slipping stretch behind a due sibling: the rescue holds the whole stretch, the sibling only when the share holds both', () => {
    const { s, r, tail, agenda } = baqarah(200);
    const rows = passageOutlook(s, KEEP, NOW).filter((o) => o.passage === passageOfAyah(r.start));
    expect(rows.map((o) => o.tier)).toEqual(['firm', 'repair']);
    // 5 minutes: the share cannot hold the head and the stretch; the rescue begins at the stretch (before the fix it spent
    // the share on the head, at the stretch's pace, and left the stretch unread).
    const small = buildPlan(s, { ...KEEP, minutes: 5 }, NOW, agenda).find((t) => t.kind === 'rescue')!;
    expect(small.ranges).toEqual([{ start: tail[0], end: tail[2] }]);
    // 8 minutes: both fit, so the passage is read once, the head with the stretch.
    const wide = buildPlan(s, { ...KEEP, minutes: 8 }, NOW, agenda).find((t) => t.kind === 'rescue')!;
    expect(wide.ranges).toEqual([{ start: r.start, end: r.end }]);
  });

  test('the stretch is never cut for a sibling ahead of it: a share holding the stretch reads all of it', () => {
    // A passage whose head and stretch together pass the share, the stretch alone within it.
    const { s, tail, agenda } = baqarah(100);
    const rescue = buildPlan(s, { ...KEEP, minutes: 5 }, NOW, agenda).find((t) => t.kind === 'rescue')!;
    expect(idsOf(rescue.ranges)).toEqual(expect.arrayContaining(tail));
  });

  // Saved day (trajectory-free, `__fixtures__/e8-rescue-day.json`): Juz 'Amma at 8 with skips, seed 2, day 20, as it stood
  // on e42a. At-Takwir 26-29 is a slipping stretch 4 days past its deadline, the rest of the surah due. Each ayah is costed at
  // its own stretch's pace, so the whole short surah fits the rescue share and is read whole (D-B); costed at the weak
  // stretch's pace (the port before the fix) the rescue read At-Takwir 1-17 and left the stretch.
  test('a short surah with a slipping stretch, saved day: rescued whole when the surah fits the share, each ayah at its own pace', () => {
    const fs = jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string }>('fs');
    type Run = [number, number, AyahStateValue, number, number, number];
    const x = Object.values(JSON.parse(fs.readFileSync(`${process.cwd()}/src/lib/__fixtures__/e8-rescue-day.json`, 'utf8')) as Record<string, { settings: PlanSettings; time: number; agenda: Parameters<typeof buildPlan>[3]; runs: Run[] }>)[0];
    let s = snapshotOf([]);
    s = withRows(s, x.runs.flatMap(([first, last, state, strength, reviewedAt, memorizedAt]) => Array.from({ length: last - first + 1 }, (_, k) => ({ ayah_id: first + k, state, strength, last_reviewed_at: reviewedAt, memorized_at: memorizedAt, updated_at: x.time }))));
    const takwir = surahRange(81);
    expect(isShortSurah(81)).toBe(true);
    const rows = passageOutlook(s, x.settings, x.time, x.agenda).filter((o) => o.passage === passageOfAyah(takwir.start));
    expect(rows.map((o) => [o.range.start - takwir.start + 1, o.range.end - takwir.start + 1, o.tier])).toEqual([[1, 25, 'standard'], [26, 29, 'repair']]);
    const rescue = buildPlan(s, x.settings, x.time, x.agenda).find((t) => t.kind === 'rescue')!;
    expect(rescue.ranges).toEqual([{ start: takwir.start, end: takwir.end }]);
  });

  test('a short surah with a slipping stretch: read with the surah when the surah fits the share, else the stretch alone (D-B)', () => {
    // At-Takwir 26-29 slipping, rated two days ago; the rest of Juz 'Amma reviewed three days ago; the walk at Al-Balad.
    const takwir = surahRange(81);
    const stretch = idsOf([{ start: takwir.start + 25, end: takwir.end }]);
    const s = withRows(
      snapshotOf([{ ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 3 }]),
      stretch.map((id) => ({ ayah_id: id, state: AyahState.Memorized, strength: 0.2, last_reviewed_at: NOW - 2 * DAY_MS, memorized_at: 0, updated_at: NOW })),
    );
    const agenda = { ...NO_AGENDA, walk: surahRange(90).start };
    const whole = buildPlan(s, { ...KEEP, minutes: 15 }, NOW, agenda).find((t) => t.kind === 'rescue')!;
    expect(whole.ranges).toEqual([{ start: takwir.start, end: takwir.end }]);
    const alone = buildPlan(s, { ...KEEP, minutes: 5 }, NOW, agenda).find((t) => t.kind === 'rescue')!;
    expect(alone.ranges).toEqual([{ start: stretch[0], end: stretch[stretch.length - 1] }]);
  });
});

describe('workload and history follow the stretches (directive §2)', () => {
  // Juz 21 to 30 held at 0.95, reviewed ten days ago; in every passage of more than 7 ayahs, its last quarter rated
  // Forgot yesterday.
  const held = () => snapshotOf([{ ranges: Array.from({ length: 10 }, (_, i) => juz(21 + i)), strength: 0.95, reviewedDaysAgo: 10 }]);
  const weakened = () => {
    const rows = [];
    for (let p = passageOfAyah(juz(21).start); p <= passageOfAyah(TOTAL_AYAHS); p++) {
      const r = passageRange(p);
      if (r.end - r.start + 1 < 8) continue;
      for (let id = r.end - Math.floor((r.end - r.start + 1) / 4) + 1; id <= r.end; id++)
        rows.push({ ayah_id: id, state: AyahState.Memorized, strength: 0.3, last_reviewed_at: NOW - DAY_MS, memorized_at: 0, updated_at: NOW });
    }
    return withRows(held(), rows);
  };
  const five: PlanSettings = { ...DEFAULT_SETTINGS, goal: 'keep', minutes: 5 };

  test('the minutes needed and the share needing repair count each weak stretch (a passage mean hid them), and adopting the minutes clears overloaded', () => {
    const before = planStatus(held(), five, NOW);
    const s = weakened();
    const after = planStatus(s, five, NOW);
    expect(after.neededMinutes).toBeGreaterThan(before.neededMinutes);
    expect(after.repairPercent).toBeGreaterThan(0);
    // The engine without stretches, on the same state: the mean hides every stretch.
    const hidden = withoutWeakStretches(() => planStatus(withRows(s, []), five, NOW));
    expect([hidden.neededMinutes, hidden.repairPercent]).toEqual([before.neededMinutes, 0]);
    const adopted = planStatus(withRows(s, []), { ...five, minutes: after.neededMinutes }, NOW);
    expect(adopted.overloaded).toBe(false);
  });

  test('planning by stretches reads the recorded history and writes none of it', () => {
    const s = weakened();
    const copy = [Float32Array.from(s.strength), Float64Array.from(s.reviewedAt), Float64Array.from(s.memorizedAt), Uint8Array.from(s.state)];
    buildPlan(s, five, NOW);
    passageOutlook(s, five, NOW);
    planStatus(s, five, NOW);
    expect([Float32Array.from(s.strength), Float64Array.from(s.reviewedAt), Float64Array.from(s.memorizedAt), Uint8Array.from(s.state)]).toEqual(copy);
  });
});

describe('Why speaks for the stretch it is about', () => {
  test('a rescued weak stretch is explained by its own record: slipping, recited when it was', () => {
    const stretch = idsOf([{ start: R.start + 4, end: R.start + 7 }]);
    const s = world([{ ids: stretch, strength: 0.2, reviewedDaysAgo: 9 }]);
    const plan = buildPlan(s, KEEP, NOW);
    const task = plan.find((t) => t.ranges.some((x) => x.start <= stretch[0] && stretch[0] <= x.end) && t.kind !== 'new');
    expect(task).toBeDefined();
    const why = whyOf(task!, s, KEEP, NOW);
    const passage = why.kind === 'rescue' ? why.passage : why.kind === 'old' ? why.passages.find((x) => x.passage === P)! : null;
    expect(passage).not.toBeNull();
    expect(passage!.held).toBe('needs repair');
    expect(passage!.lastRecitedDays).toBe(9);
    // The rest of the passage, last recited 20 days ago and settled, is not what the reason speaks of.
    expect(rowsOf(s).find((o) => o.range.start === R.start)!.strength).toBeGreaterThanOrEqual(REPAIR_BELOW);
  });
});

describe('a stretch rated up again leaves the rest its own tier and timing (sixth review of E8)', () => {
  // Al-Mulk 1–14 settled, last reviewed 20 days ago (`world`). Part of it rated Forgot (or Shaky, on firm material), then
  // Solid the next day: 0.87 (or 0.9), held again but standard by what it recorded. As one record the passage took the
  // rest's review (22 days ago) with a tier from the mean (standard and 7 days for 9 ayahs of 14, firm and 40 for 5): the
  // rest late, or nearer its deadline, by a record never its own (the review's repro: ayahs 10–14 late, Why "due 15 days
  // ago"). Held bands last reviewed on different days are a record each (`stretchesOf`).
  const recite = (snapshot: Snapshot, agenda: Agenda, part: AyahRange, rating: Confidence, time: number) => {
    const task: Task = { id: 'extra-1', kind: 'old', title: 'x', subtitle: '', ranges: [part], noor: 80, done: false, unit: 'passage', extra: true };
    const rec = applyRecitation({ snapshot, task, rating, time, startedAt: 0, day: dayKey(time), settings: KEEP, log: [] });
    return { snapshot: rec.after, agenda: withRecitation(agenda, { ...rec, time }) };
  };
  const cases: [string, AyahRange, Confidence][] = [
    ['Forgot on ayahs 1–9, then Solid', { start: R.start, end: R.start + 8 }, 'weak'],
    ['Forgot on ayahs 1–5, then Solid', { start: R.start, end: R.start + 4 }, 'weak'],
    ['Shaky on ayahs 1–9, firm, then Solid', { start: R.start, end: R.start + 8 }, 'shaky'],
    ['Forgot on ayahs 6–14, then Solid', { start: R.start + 5, end: R.end }, 'weak'],
  ];
  test.each(cases)('%s: unread, the rest keeps its own settled row for 40 days; followed, no ayah of the passage is ever past its own row’s deadline', (_name, part, first) => {
    let { snapshot, agenda } = recite(world(), NO_AGENDA, part, first, NOW);
    ({ snapshot, agenda } = recite(snapshot, agenda, part, 'solid', NOW + DAY_MS));
    const rest = idsOf([R]).filter((id) => id < part.start || id > part.end);
    // Unread: the rest is its own row, settled, due its own interval after its own review, late only past its own deadline
    // (60 days: day 40 of this is its 60th).
    for (let day = 2; day <= 40; day++) {
      const t = NOW + day * DAY_MS;
      const rows = rowsOf(snapshot, P, KEEP, t);
      for (const id of rest) {
        const o = outlookAt(rows, id)!;
        expect([day, id, o.tier, o.range.start > part.end || o.range.end < part.start]).toEqual([day, id, 'settled', true]);
        expect(calendarDaysBetween(NOW - 20 * DAY_MS, o.dueAt)).toBe(o.intervalDays);
        expect(attentionIn(o, t)).toBeNull();
      }
    }
    // Followed, every task recited Solid, for 40 days: each ayah of the passage within its own row's deadline every day.
    simulate({
      start: snapshot,
      agenda,
      settings: KEEP,
      now: NOW + 2 * DAY_MS,
      days: 40,
      pattern: 'solid',
      onDay: (d) => {
        for (let id = R.start; id <= R.end; id++) {
          const o = d.at(id)!;
          const age = calendarDaysBetween(d.before.reviewedAt[id], d.time);
          expect([d.day, id, age <= deadlineDays(o.tier === 'recent' ? 'standard' : o.tier, o.intervalDays)]).toEqual([d.day, id, true]);
        }
      },
    });
  });

  test('held bands are one record only when read together', () => {
    // Ayahs 1–9 at 0.87 and 10–14 settled, all last reviewed 3 days ago: one row, its tier from the mean.
    const s = world([
      { ids: idsOf([{ start: R.start, end: R.start + 8 }]), strength: 0.87, reviewedDaysAgo: 3 },
      { ids: idsOf([{ start: R.start + 9, end: R.end }]), strength: 1, reviewedDaysAgo: 3 },
    ]);
    expect(rowsOf(s).map((o) => [o.range, o.tier])).toEqual([[R, 'standard']]);
    // The settled part reviewed longest ago (20 days), the standard part 3 days ago: one record would time the settled
    // part by its own old review at the mean's standard tier, due and soon late. A row each.
    const apart = world([{ ids: idsOf([{ start: R.start, end: R.start + 8 }]), strength: 0.87, reviewedDaysAgo: 3 }]);
    expect(rowsOf(apart).map((o) => o.tier)).toEqual(['standard', 'settled']);
    // The other way round (part of a passage read lately and rated up, the rest read earlier at a weaker band): one
    // record would time the newer settled part by the standard part's older review. A row each, each from its own review.
    const read = world([
      { ids: idsOf([{ start: R.start, end: R.start + 8 }]), strength: 1, reviewedDaysAgo: 3 },
      { ids: idsOf([{ start: R.start + 9, end: R.end }]), strength: 0.87, reviewedDaysAgo: 20 },
    ]);
    expect(rowsOf(read).map((o) => [o.range.end, o.tier, calendarDaysBetween(NOW - (o.tier === 'settled' ? 3 : 20) * DAY_MS, o.dueAt) - o.intervalDays])).toEqual([
      [R.start + 8, 'settled', 0],
      [R.end, 'standard', 0],
    ]);
  });

  test('bands read together long ago are not joined again when a neighbour becomes a stretch of its own (delta review of E8)', () => {
    // Al-Mulk 1–3 at 0.9 last reviewed 50 days ago, 4–8 at 0.9 and 9–14 settled 41 days ago. 1–3 rated Shaky: 4–14, last
    // reviewed on one day, were joined again and judged by their mean (firm, 40 days) from 41 days ago, so 9–14 was late
    // at 42 days of its 60 and the walk read it. Bands are one record only when read together on the passage's latest
    // review day: here 1–3's, today.
    const start = snapshotOf([
      { ranges: [juz(29), juz(30)], strength: 0.9, reviewedDaysAgo: 3 },
      { ranges: [{ start: R.start, end: R.start + 2 }], strength: 0.9, reviewedDaysAgo: 50 },
      { ranges: [{ start: R.start + 3, end: R.start + 7 }], strength: 0.9, reviewedDaysAgo: 41 },
      { ranges: [{ start: R.start + 8, end: R.end }], strength: 1, reviewedDaysAgo: 41 },
    ]);
    const { snapshot, agenda } = recite(start, NO_AGENDA, { start: R.start, end: R.start + 2 }, 'shaky', NOW);
    const at = (s: Snapshot, t: number) => rowsOf(s, P, KEEP, t).map((o) => [o.range.start - R.start + 1, o.range.end - R.start + 1, o.tier]);
    expect(at(snapshot, NOW + DAY_MS)).toEqual([
      [1, 3, 'repair'],
      [4, 8, 'standard'],
      [9, 14, 'settled'],
    ]);
    // Unread, 9–14 keeps its own settled row from its own review, late only past its own deadline (day 19 is its 60th).
    const settled = { start: R.start + 8, end: R.end };
    for (let day = 1; day <= 20; day++) {
      const t = NOW + day * DAY_MS;
      const o = outlookAt(rowsOf(snapshot, P, KEEP, t), settled.start)!;
      expect([day, o.range, o.tier, calendarDaysBetween(NOW - 41 * DAY_MS, o.dueAt) - o.intervalDays, rowLate(o, t)]).toEqual([day, settled, 'settled', 0, day > 19]);
    }
    // Read together the next day, 4–14 are one record again from that day; 1–3, read apart, its own.
    const after = recite(snapshot, agenda, { start: R.start + 3, end: R.end }, 'solid', NOW + DAY_MS).snapshot;
    const rows = rowsOf(after, P, KEEP, NOW + 2 * DAY_MS);
    expect(rows.map((o) => [o.range.start - R.start + 1, o.range.end - R.start + 1])).toEqual([
      [1, 3],
      [4, 14],
    ]);
    expect(calendarDaysBetween(NOW + DAY_MS, rows[1].dueAt)).toBe(rows[1].intervalDays);
  });
});

describe('a merge never makes an ayah late (strict, day by day: sixth review of E8)', () => {
  // `deadlineLog` (testing-sim) judges each ayah by the most generous deadline it has had since its last review, which
  // hid a stretch merging back into a record that made the rest late. Here every ayah not read since yesterday whose row
  // grew since yesterday (its record merged with another) is held, that day, to its new row's deadline: never late by it
  // unless it was late by yesterday's own. Weak and softened stretches carved into one passage in four or five (a head,
  // middle or tail of 15 to 75 %), then mixed ratings: stretches rated up again merge back (the review's grid, configs 0,
  // 4 and 11, where the survey before held bands made 22 ayahs late that way).
  function carve(base: Snapshot, every: number): Snapshot {
    const rows: { ayah_id: number; state: AyahStateValue; strength: number; last_reviewed_at: number; memorized_at: number; updated_at: number }[] = [];
    for (let p = 1, k = 0; p <= passageOfAyah(TOTAL_AYAHS); p++) {
      const { start, end } = passageRange(p);
      const len = end - start + 1;
      if (base.state[start] !== AyahState.Memorized || base.state[end] !== AyahState.Memorized || len < 3 || k++ % every !== 0) continue;
      const n = Math.max(1, Math.floor(len * (0.15 + ((p * 13) % 61) / 100)));
      const first = p % 3 === 0 ? start : p % 3 === 1 ? end - n + 1 : start + Math.floor((len - n) / 2);
      const strength = [0.3, 0.6, 0.6, SOFTENED_STRENGTH][p % 4];
      const ago = 1 + ((p * 11) % 25);
      for (let id = first; id < first + n; id++)
        rows.push({ ayah_id: id, state: AyahState.Memorized, strength, last_reviewed_at: NOW - ago * DAY_MS, memorized_at: base.memorizedAt[id], updated_at: NOW });
    }
    return withRows(base, rows);
  }
  const threeDays = [true, true, true, false, false, false, false].map((on, d) => on || d === new Date(NOW).getDay());
  const runs: [string, () => Snapshot, PlanSettings, Pattern, number][] = [
    ['juz 11 to 30 spread, carved, 45 minutes on 3 days, Keep first, mixed', () => carve(spread(11, 30, 1, 41), 4), { ...DEFAULT_SETTINGS, minutes: 45, days: threeDays, focus: 'keep' }, 'mixed', 0],
    ['juz 21 to 30, carved, 45 minutes on 3 days, solid', () => carve(mixedStart(21, 30), 5), { ...DEFAULT_SETTINGS, minutes: 45, days: threeDays }, 'solid', 4],
    ['the whole Quran, carved, 45 minutes, keeping, mixed', () => carve(mixedStart(1, 30), 5), { ...DEFAULT_SETTINGS, minutes: 45, goal: 'keep' }, 'mixed', 11],
  ];
  test.each(runs)('%s, 150 days', (_name, start, settings, pattern, seed) => {
    const late: string[] = [];
    let grew = 0;
    let prev: { rows: PassageOutlook[]; reviewedAt: Float64Array } | null = null;
    simulate(
      {
        start: start(),
        settings,
        days: 150,
        pattern,
        onDay: (d) => {
          if (prev) {
            for (const o of d.rows) {
              if (o.byHeart || o.young || o.tier === 'recent') continue;
              for (let id = o.range.start; id <= o.range.end; id++) {
                if (d.before.state[id] !== AyahState.Memorized || d.before.reviewedAt[id] !== prev.reviewedAt[id]) continue;
                const y = outlookAt(prev.rows, id);
                if (!y || y.byHeart || (y.range.start <= o.range.start && o.range.end <= y.range.end)) continue;
                grew++;
                const age = calendarDaysBetween(d.before.reviewedAt[id], d.time);
                if (age > deadlineDays(o.tier, o.intervalDays) && age <= deadlineDays(y.tier === 'recent' ? 'standard' : y.tier, y.intervalDays))
                  late.push(`day ${d.day}, ayah ${id}: ${age} days; row ${o.range.start}-${o.range.end} ${o.tier}/${o.intervalDays}, yesterday ${y.range.start}-${y.range.end} ${y.tier}/${y.intervalDays}`);
              }
            }
          }
          prev = { rows: d.rows, reviewedAt: d.before.reviewedAt };
        },
      },
      seed,
    );
    expect(late).toEqual([]);
    // The run exercises records growing again.
    expect(grew).toBeGreaterThan(0);
  });
});

describe('the row that speaks for a passage is one needing attention (sixth review of E8)', () => {
  // Ayahs 1–5 softened (0.89), last reviewed 14 days ago: past their deadline. Ayahs 6–14 settled, last reviewed 55 days
  // ago: due before them, within theirs. The passage needs attention; by the row due first, the juz path said Settled and
  // Week ahead listed the section as resting well beside Needs attention.
  const s = world([
    { ids: idsOf([{ start: R.start, end: R.start + 4 }]), strength: SOFTENED_STRENGTH, reviewedDaysAgo: 14 },
    { ids: idsOf([{ start: R.start + 5, end: R.end }]), strength: 1, reviewedDaysAgo: 55 },
  ]);
  const rows = passageOutlook(s, KEEP, NOW);
  const [head, rest] = rows.filter((o) => o.passage === P);

  test('the late stretch represents its passage: attention, the juz path, Resting well and Why agree', () => {
    expect([attentionIn(head, NOW), attentionIn(rest, NOW)]).toEqual(['late', null]);
    expect(rest.dueDay < head.dueDay).toBe(true);
    const by = outlookByPassage(rows, NOW).get(P)!;
    expect(by).toBe(head);
    expect(attentionOf(s, KEEP, NOW).get(P)).toBe('late');
    expect(passageNode(s, P, NOW, standingsOf(rows, NOW).get(P))).toBe('slipping');
    expect(weakSpots(s, KEEP, NOW, 50).some((w) => w.range.start <= R.end && R.start <= w.range.end)).toBe(true);
    expect(restingWell(s, KEEP, NOW, 50).some((w) => w.range.start <= R.end && R.start <= w.range.end)).toBe(false);
    const task: Task = { id: 'old', kind: 'old', title: 'x', subtitle: '', ranges: [R], noor: 80, done: false, unit: 'passage' };
    const why = whyOf(task, s, KEEP, NOW, [], NO_AGENDA);
    // Why names the late stretch: its tier and its own last recitation, not the settled rest's.
    expect(why.kind === 'old' ? why.passages.find((x) => x.passage === P) : null).toMatchObject({ held: 'steady', lastRecitedDays: 14 });
  });

  test('a firm or settled section past its deadline is under Needs attention, never Resting well too', () => {
    const late = world([{ ids: idsOf([R]), strength: 1, reviewedDaysAgo: 61 }]);
    const [o] = rowsOf(late);
    expect([o.tier, attentionIn(o, NOW)]).toEqual(['settled', 'late']);
    expect(restingWell(late, KEEP, NOW, 50).some((w) => w.range.start <= R.end && R.start <= w.range.end)).toBe(false);
  });
});
describe('around a stretch: young material, by heart, relearning, a retry, a long ayah (sixth review of E8)', () => {
  // Ayahs 1–5 standard (0.87) reviewed 4 days ago, 6–14 settled reviewed 40 days ago: held bands reviewed apart.
  const bands = (s: Snapshot) =>
    withRows(
      s,
      idsOf([{ start: R.start, end: R.start + 4 }]).map((id) => ({ ayah_id: id, state: AyahState.Memorized, strength: 0.87, last_reviewed_at: NOW - 4 * DAY_MS, memorized_at: s.memorizedAt[id], updated_at: NOW })),
    );
  const settledFor = (days: number, learnedDaysAgo = 0) =>
    snapshotOf([
      { ranges: [juz(29), juz(30)], strength: 0.9, reviewedDaysAgo: 3 },
      { ranges: [R], strength: 1, reviewedDaysAgo: days, ...(learnedDaysAgo ? { learnedDaysAgo } : {}) },
    ]);

  test('the bands alone make a row each', () => {
    expect(rowsOf(bands(settledFor(40))).map((o) => [o.range, o.tier])).toEqual([
      [{ start: R.start, end: R.start + 4 }, 'standard'],
      [{ start: R.start + 5, end: R.end }, 'settled'],
    ]);
  });

  test('young material stays one row whatever its bands (the recent task brings it back within days)', () => {
    const s = bands(settledFor(40, 20));
    const rows = rowsOf(s);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ young: true, range: R });
  });

  test('known by heart: one row, its yearly check; no stretch is surveyed, nothing needs attention', () => {
    const s = bands(settledFor(40));
    const agenda: Agenda = { ...NO_AGENDA, byHeart: { items: [{ passage: P, ranges: [R], at: NOW - 100 * DAY_MS }], settledSince: {}, declined: {}, auto: {} } };
    const rows = passageOutlook(s, KEEP, NOW, agenda).filter((o) => o.passage === P);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ byHeart: true, range: R });
    expect(attentionIn(rows[0], NOW)).toBeNull();
    for (const t of buildPlan(s, KEEP, NOW, agenda)) if (t.kind !== 'old' || !t.pieces?.some((p) => p.role === 'check')) for (const id of idsOf(t.ranges)) expect([t.kind, id >= R.start && id <= R.end]).toEqual([t.kind, false]);
  });

  test('relearning and a retry inside the passage: rows hold memorized ayahs only, review never names the others, new work takes them', () => {
    // Ayahs 3–4 marked forgotten (Memorizing: relearning); ayah 8 never memorized, tried and rated Forgot (a retry).
    let s = bands(settledFor(40));
    s = withRows(s, [
      ...[R.start + 2, R.start + 3].map((id) => ({ ayah_id: id, state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW })),
      { ayah_id: R.start + 7, state: AyahState.NotStarted, strength: 0, last_reviewed_at: NOW - DAY_MS, memorized_at: 0, updated_at: NOW },
    ]);
    const rows = rowsOf(s);
    expectExact(s, rows);
    expect(rows.map((o) => o.tier)).toEqual(['standard', 'settled']);
    const settings: PlanSettings = { ...DEFAULT_SETTINGS, goal: 'all', minutes: 30 };
    const plan = buildPlan(s, settings, NOW);
    for (const t of plan) {
      for (const id of idsOf(t.ranges)) {
        if (t.kind === 'new') expect([id, s.state[id]]).not.toEqual([id, AyahState.Memorized]);
        else expect([t.kind, id, s.state[id]]).toEqual([t.kind, id, AyahState.Memorized]);
      }
    }
    const fresh = plan.find((t) => t.kind === 'new');
    expect(fresh && idsOf(fresh.ranges).includes(R.start + 2)).toBe(true);
  });

  test('a long ayah weak alone: read by one task with at most an ayah of its passage each side, within the budget; the rest keeps its row', () => {
    // Al-Baqarah 282, the longest ayah (15 lines), rated Forgot six days ago; its passage otherwise settled, read 20 days
    // ago.
    const long = surahRange(2).start + 281;
    const p = passageOfAyah(long);
    const pr = passageRange(p);
    const s = withRows(
      snapshotOf([
        { ranges: [juz(29), juz(30)], strength: 0.9, reviewedDaysAgo: 3 },
        { ranges: [pr], strength: 1, reviewedDaysAgo: 20 },
      ]),
      [{ ayah_id: long, state: AyahState.Memorized, strength: 0.3, last_reviewed_at: NOW - 6 * DAY_MS, memorized_at: 0, updated_at: NOW }],
    );
    const rows = rowsOf(s, p);
    const own = outlookAt(rows, long)!;
    expect([own.range, own.tier]).toEqual([{ start: long, end: long }, 'repair']);
    for (const o of rows) if (o !== own) expect(o.tier).toBe('settled');
    for (const minutes of [5, 10, 20]) {
      const settings: PlanSettings = { ...KEEP, minutes };
      const plan = buildPlan(s, settings, NOW);
      const reading = plan.filter((t) => t.kind !== 'new' && idsOf(t.ranges).includes(long));
      expect([minutes, reading.length]).toEqual([minutes, 1]);
      // Read with no more of its passage than one ayah each side.
      const ofPassage = reading.flatMap((t) => idsOf(t.ranges)).filter((id) => id >= pr.start && id <= pr.end);
      expect([minutes, ofPassage.every((id) => Math.abs(id - long) <= 1)]).toEqual([minutes, true]);
      const review = plan.filter((t) => t.kind !== 'new').reduce((m, t) => m + (t.minutes ?? 0), 0);
      expect([minutes, review <= minutes + 1e-6]).toEqual([minutes, true]);
    }
  });
});

describe('readers keyed by passage get the row that speaks for it', () => {
  // A held head due before a slipping tail: the passage's one row is the slipping one, an ayah's row is its own.
  const tail = idsOf([{ start: R.end - 2, end: R.end }]);
  const s = world([{ ids: tail, strength: 0.3, reviewedDaysAgo: 0 }]);
  const rows = passageOutlook(s, KEEP, NOW);

  test('outlookByPassage: a stretch needing repair represents its passage, so attention and the juz path say slipping', () => {
    const mine = rows.filter((o) => o.passage === P);
    expect(mine.map((o) => o.tier)).toEqual(['settled', 'repair']);
    const by = outlookByPassage(rows, NOW);
    expect(by.get(P)!.tier).toBe('repair');
    expect(attentionIn(by.get(P)!, NOW)).toBe('slipping');
    expect(passageNode(s, P, NOW, standingsOf(rows, NOW).get(P))).toBe('slipping');
    expect(attentionOf(s, KEEP, NOW).get(P)).toBe('slipping');
  });

  test('ayahHifz reads the ayah’s own row: the held head does not need attention, the tail does', () => {
    expect(ayahHifz(s, R.start, NOW, rows, []).line).not.toBe('Needs attention');
    expect(ayahHifz(s, R.end, NOW, rows, []).line).toBe('Needs attention');
  });

  test('ayahHifz takes its tone from the ayah’s own row, never the passage’s mean (sixth review of E8)', () => {
    // Ayahs 6–14 forgotten today: the passage's mean is shaky; the settled head is held well.
    const weakTail = world([{ ids: idsOf([{ start: R.start + 5, end: R.end }]), strength: 0.3, reviewedDaysAgo: 0 }]);
    const all = passageOutlook(weakTail, KEEP, NOW);
    expect(confidenceOf(summarize(weakTail, R, NOW).strength)).toBe('shaky');
    // The passage as one section needs attention (its tail): the juz path's node.
    expect(passageNode(weakTail, P, NOW, standingsOf(all, NOW).get(P))).toBe('slipping');
    expect(ayahHifz(weakTail, R.start, NOW, all, []).tone).toBe('emerald');
    expect(ayahHifz(weakTail, R.end, NOW, all, [])).toMatchObject({ line: 'Needs attention', tone: 'coral' });
  });

  test('retentionNow counts the passage once, as needing attention', () => {
    const one = retentionNow(rows.filter((o) => o.passage === P), NOW);
    expect(one.sections).toEqual({ strong: 0, developing: 0, attention: 1 });
  });
});

describe('settling gaps follow each stretch (E21 with E8)', () => {
  test('settleGapsFor gives a firm stretch its own interval and nothing to the weak stretch beside it', () => {
    const head = idsOf([{ start: R.start, end: R.start + 3 }]);
    const s = withRows(
      snapshotOf([
        { ranges: [juz(29), juz(30)], strength: 0.9, reviewedDaysAgo: 3 },
        { ranges: [R], strength: 0.95, reviewedDaysAgo: 5 },
      ]),
      head.map((id) => ({ ayah_id: id, state: AyahState.Memorized, strength: 0.3, last_reviewed_at: NOW - DAY_MS, memorized_at: 0, updated_at: NOW })),
    );
    const rows = rowsOf(s);
    expect(rows.map((o) => o.tier)).toEqual(['repair', 'firm']);
    const runs = settleGapsFor(s, KEEP, NOW, NO_AGENDA, [R]);
    const firm = rows[1];
    if (firm.intervalDays < SETTLED_GAP_DAYS) expect(runs).toEqual([[firm.range.start, firm.range.end, firm.intervalDays]]);
    else expect(runs).toEqual([]);
    for (const [a] of runs) expect(a).toBeGreaterThan(head[head.length - 1]);
  });
});

describe('a passage reads as its weakest stretch and comes back with its first (review of 6b410ee and its device check)', () => {
  const S = (n: number, a: number) => surahRange(n).start + a - 1;
  /** A day saved trajectory-free in `__fixtures__/<file>`, as engine-defects' `restored` reads it. */
  const saved = (file: string) => {
    const fs = jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string }>('fs');
    type Run = [number, number, AyahStateValue, number, number, number];
    const [x] = Object.values(JSON.parse(fs.readFileSync(`${process.cwd()}/src/lib/__fixtures__/${file}`, 'utf8')) as Record<string, { settings: PlanSettings; time: number; agenda: Agenda; runs: Run[] }>);
    const rows = x.runs.flatMap(([first, last, state, strength, reviewedAt, memorizedAt]) =>
      Array.from({ length: last - first + 1 }, (_, k) => ({ ayah_id: first + k, state, strength, last_reviewed_at: reviewedAt, memorized_at: memorizedAt, updated_at: x.time })),
    );
    return { ...x, snapshot: withRows(snapshotOf([]), rows) };
  };

  // Saved day (`__fixtures__/e8-passage-readers.json`): mixed from Juz 1, 8 minutes every day, all of it and New first,
  // partial ratings, seed 0, day 50. An-Nisa 172-174 and 176 firm, 175 standard: by its row due first (a firm one) Week
  // ahead listed the section as Resting well and Juz 6 drew it settled, while Weekly insights counted it Developing.
  test('a section with a stretch still Developing is not Resting well, not settled on the juz path, and Developing in Weekly insights', () => {
    const d = saved('e8-passage-readers.json');
    const p = passageOfAyah(S(4, 172));
    expect(passageRange(p)).toEqual({ start: S(4, 172), end: S(4, 176) });
    const rows = passageOutlook(d.snapshot, d.settings, d.time, d.agenda);
    const mine = rows.filter((o) => o.passage === p);
    expect(mine.map((o) => [o.range.start - S(4, 1) + 1, o.range.end - S(4, 1) + 1, o.tier])).toEqual([
      [172, 174, 'firm'],
      [175, 175, 'standard'],
      [176, 176, 'firm'],
    ]);
    expect(outlookByPassage(rows, d.time).get(p)).toBe(mine[0]);
    expect(retentionNow(mine, d.time).sections).toEqual({ strong: 0, developing: 1, attention: 0 });
    const standing = standingsOf(rows, d.time).get(p)!;
    expect([standing.health, standing.resting, standing.why]).toEqual(['developing', null, null]);
    expect(restingWell(d.snapshot, d.settings, d.time, 1000, d.agenda).some((w) => w.first <= p && p <= w.last)).toBe(false);
    expect(['solid', 'shaky']).toContain(passageNode(d.snapshot, p, d.time, standing));
    // It comes back when its first stretch does.
    expect(standing.due).toBe(mine[0]);
  });

  // The device check (2026-12-10): Juz 30, Al-Mulk and Al-Qalam held, last recited 15 days ago; An-Naba 1-10 logged as
  // Forgot today, Al-Mulk 6-14 rated Shaky today.
  const SETTINGS: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30 };
  const checked = () => {
    const rated = (start: number, end: number, strength: number) =>
      idsOf([{ start, end }]).map((id) => ({ ayah_id: id, state: AyahState.Memorized, strength, last_reviewed_at: NOW, memorized_at: 0, updated_at: NOW }));
    const held = snapshotOf([{ ranges: [juz(30), surahRange(67), surahRange(68)], strength: 0.9, reviewedDaysAgo: 15 }]);
    return withRows(held, [...rated(S(78, 1), S(78, 10), 0.3), ...rated(S(67, 6), S(67, 14), 0.6)]);
  };

  test('the juz dock says a section is due when a stretch of it is late, not when its slipping stretch comes back (F1)', () => {
    const s = checked();
    const naba = passageOfAyah(S(78, 1));
    const rows = passageOutlook(s, SETTINGS, NOW);
    const [forgot, rest] = rows.filter((o) => o.passage === naba);
    expect([forgot.range, forgot.tier, rest.range, rest.tier]).toEqual([{ start: S(78, 1), end: S(78, 10) }, 'repair', { start: S(78, 11), end: S(78, 30) }, 'standard']);
    expect([isDueOn(forgot.dueDay, NOW), rowLate(rest, NOW)]).toEqual([false, true]);
    const plan = buildPlan(s, SETTINGS, NOW);
    expect(ayahHifz(s, S(78, 20), NOW, rows, plan).line).toBe("In today's old review");
    // Attention stays with the stretch needing repair (`rowFirst`, `attentionOf`): the section is slipping.
    expect(outlookByPassage(rows, NOW).get(naba)).toBe(forgot);
    const standing = standingsOf(rows, NOW).get(naba)!;
    expect([standing.why, attentionOf(s, SETTINGS, NOW).get(naba), passageNode(s, naba, NOW, standing)]).toEqual(['slipping', 'slipping', 'slipping']);
    // The date is its row due first's: due now. By the slipping row the dock said when that row comes back.
    expect(standing.due).toBe(rest);
    expect(outlookLine(standing.due, NOW)).toBe('Steady. Due for review now.');
    expect(outlookLine(forgot, NOW)).toMatch(/^Needs repair\. Back around /);
  });

  test('Needs attention words a section by its weakest stretch, never by a mean that holds it up (F2)', () => {
    const s = checked();
    const naba = passageOfAyah(S(78, 1));
    const mulk = passageOfAyah(S(67, 1));
    const spots = weakSpots(s, SETTINGS, NOW, 50);
    // An-Naba 1-30 holds as shaky on its mean; its stretch 1-10, logged as Forgot, is slipping: Slipping.
    expect(confidenceOf(summarize(s, passageRange(naba), NOW).strength)).toBe('shaky');
    expect(spots.find((w) => w.first === naba)?.need).toBe('weak');
    // Al-Mulk 1-14's weakest stretch (6-14) was rated Shaky and holds as shaky: Shaky.
    expect(spots.find((w) => w.first === mulk)?.need).toBe('shaky');
    // Weekly insights counts a slipping section in each.
    const surahs = retentionNow(passageOutlook(s, SETTINGS, NOW), NOW).surahs.filter((x) => x.surah === 67 || x.surah === 78);
    expect(surahs.map((x) => [x.surah, x.slipping])).toEqual([
      [67, 1],
      [78, 1],
    ]);
  });

  test('Weekly insights opens a surah at the juz its weakest section begins in, whatever of the section is memorized', () => {
    // Al-Ankabut 45-51 begins in Juz 20 (Juz 21 begins at its ayah 46). With 45 not memorized, 46-48 slipping and 49-51
    // held, the section is surveyed by stretches and its first row begins in Juz 21.
    const p = passageOfAyah(S(29, 46));
    expect(passageRange(p)).toEqual({ start: S(29, 45), end: S(29, 51) });
    expect([juzOfAyah(S(29, 45)), juzOfAyah(S(29, 46))]).toEqual([20, 21]);
    const s = snapshotOf([
      { ranges: [{ start: S(29, 46), end: S(29, 48) }], strength: 0.3, reviewedDaysAgo: 1 },
      { ranges: [{ start: S(29, 49), end: S(29, 51) }], strength: 0.9, reviewedDaysAgo: 1 },
    ]);
    const rows = passageOutlook(s, KEEP, NOW);
    expect(rows.map((o) => [o.range.start, o.tier])).toEqual([
      [S(29, 46), 'repair'],
      [S(29, 49), 'standard'],
    ]);
    expect(retentionNow(rows, NOW).surahs).toMatchObject([{ surah: 29, health: 'attention', juz: 20 }]);
  });

  test('what is made without stretches is never served to an ordinary read of the same snapshot, nor the reverse', () => {
    const tail = idsOf([{ start: R.end - 2, end: R.end }]);
    const s = world([{ ids: tail, strength: 0.3, reviewedDaysAgo: 0 }]);
    expect(withoutWeakStretches(() => rowsOf(s))).toHaveLength(1);
    expect(rowsOf(s).map((o) => o.tier)).toEqual(['settled', 'repair']);
    const t = world([{ ids: tail, strength: 0.3, reviewedDaysAgo: 0 }]);
    expect(rowsOf(t)).toHaveLength(2);
    expect(withoutWeakStretches(() => rowsOf(t))).toHaveLength(1);
    // Every engine answer made inside the hook stays inside it: the status read after it is a fresh snapshot's.
    const u = world([{ ids: tail, strength: 0.3, reviewedDaysAgo: 0 }]);
    const inside = withoutWeakStretches(() => JSON.stringify(planStatus(u, KEEP, NOW)));
    expect(JSON.stringify(planStatus(u, KEEP, NOW))).toBe(JSON.stringify(planStatus(withRows(u, []), KEEP, NOW)));
    expect(inside).toBe(withoutWeakStretches(() => JSON.stringify(planStatus(withRows(u, []), KEEP, NOW))));
  });

  // Over sampled days of four reciters (dev seeds 0-3), every passage with outlook rows: the passage-level readers
  // against retentionNow's own reading of it (its rows alone), and that against its weakest row.
  test('over sampled days, Resting well, the juz path, its dock and Needs attention read a passage as Weekly insights counts it', () => {
    const RANK: Record<Health, number> = { strong: 0, developing: 1, attention: 2 };
    const rowHealth = (r: PassageOutlook, now: number): Health =>
      r.byHeart ? 'strong' : r.tier === 'repair' || rowLate(r, now) ? 'attention' : r.tier === 'firm' || r.tier === 'settled' ? 'strong' : 'developing';
    const NODE_HEALTH: Partial<Record<string, Health>> = { slipping: 'attention', settled: 'strong', solid: 'developing', shaky: 'developing' };
    const reciters: { start: () => Snapshot; settings: PlanSettings; pattern: Pattern; days: number; seed: number }[] = [
      { start: () => mixedStart(1, 30), settings: { ...DEFAULT_SETTINGS, minutes: 8, focus: 'new' }, pattern: 'partial', days: 60, seed: 0 },
      { start: () => mixedStart(21, 30), settings: { ...DEFAULT_SETTINGS, minutes: 15 }, pattern: 'mixed', days: 90, seed: 1 },
      { start: () => spread(26, 30, 1, 56), settings: { ...DEFAULT_SETTINGS, minutes: 10, goal: 'keep' }, pattern: 'partial', days: 90, seed: 2 },
      { start: () => mixedStart(26, 30), settings: { ...DEFAULT_SETTINGS, minutes: 5 }, pattern: 'skips', days: 90, seed: 3 },
    ];
    const bad: string[] = [];
    // The cases the readers of one row got wrong, so the sample is known to hold them.
    const seen = { restingByFirst: 0, dueByFirst: 0, weakUnderMean: 0 };
    for (const c of reciters) {
      simulate(
        {
          start: c.start(),
          settings: c.settings,
          days: c.days,
          pattern: c.pattern,
          onDay: (d) => {
            if (d.day % 3) return;
            const s = withRows(d.before, []);
            const at = `seed ${c.seed} day ${d.day}`;
            const rows = passageOutlook(s, d.settings, d.time, d.agenda);
            const byPassage = new Map<number, PassageOutlook[]>();
            for (const r of rows) byPassage.set(r.passage, [...(byPassage.get(r.passage) ?? []), r]);
            const standings = standingsOf(rows, d.time);
            const first = outlookByPassage(rows, d.time);
            const health = new Map<number, Health>();
            for (const [p, mine] of byPassage) {
              const counted = retentionNow(mine, d.time).sections;
              const h = (Object.keys(counted) as Health[]).find((k) => counted[k] === 1)!;
              health.set(p, h);
              if (h !== mine.map((r) => rowHealth(r, d.time)).reduce((a, b) => (RANK[b] > RANK[a] ? b : a))) bad.push(`${at}: retention of ${p}`);
              // The dock: back when its row due first is; due now when any row is.
              const standing = standings.get(p)!;
              const earliest = mine.reduce((a, r) => (r.dueDay < a ? r.dueDay : a), '￿');
              if (standing.due.dueDay !== earliest || isDueOn(standing.due.dueDay, d.time) !== mine.some((r) => isDueOn(r.dueDay, d.time))) bad.push(`${at}: dock of ${p}`);
              if (first.get(p)!.dueDay !== earliest) seen.dueByFirst++;
              // The juz path: its health is retentionNow's; settled or solid only when every row holds solid.
              const node = passageNode(s, p, d.time, standing);
              const nodeHealth = NODE_HEALTH[node];
              if (nodeHealth && nodeHealth !== h) bad.push(`${at}: node of ${p} ${node} for ${h}`);
              const held = (r: PassageOutlook) => confidenceOf(summarize(s, r.range, d.time).strength);
              if ((node === 'solid' || node === 'settled') && !standing.byHeart && mine.some((r) => held(r) !== 'solid')) bad.push(`${at}: tone of ${p}`);
              const f = first.get(p)!;
              if (h === 'developing' && !f.byHeart && (f.tier === 'firm' || f.tier === 'settled') && !attentionIn(f, d.time)) seen.restingByFirst++;
              if (attentionIn(f, d.time) === 'slipping' && mine.some((r) => held(r) === 'weak') && confidenceOf(summarize(s, passageRange(p), d.time).strength) !== 'weak') seen.weakUnderMean++;
            }
            // Resting well: never a section Weekly insights counts Developing or Needs attention; back on its row due first's day.
            for (const run of restingWell(s, d.settings, d.time, 1e9, d.agenda)) {
              let earliest = '￿';
              for (let p = run.first; p <= run.last; p++) {
                if (health.get(p) !== 'strong' || standings.get(p)!.byHeart) bad.push(`${at}: resting ${p} ${health.get(p)}`);
                for (const r of byPassage.get(p)!) if (r.dueDay < earliest) earliest = r.dueDay;
              }
              if (run.dueDay !== earliest) bad.push(`${at}: resting run ${run.first} back ${run.dueDay} for ${earliest}`);
            }
            // Needs attention: late as `attentionOf` says; slipping words never from a stronger row than the weakest.
            const attention = attentionOf(s, d.settings, d.time, d.agenda);
            for (const spot of weakSpots(s, d.settings, d.time, 1e9, d.agenda))
              for (let p = spot.first; p <= spot.last; p++) {
                const why = attention.get(p);
                if ((spot.need === 'late') !== (why === 'late')) bad.push(`${at}: need of ${p}`);
                const weakest = byPassage.get(p)!.some((r) => confidenceOf(summarize(s, r.range, d.time).strength) === 'weak');
                if (why === 'slipping' && weakest && spot.need !== 'weak') bad.push(`${at}: word of ${p} ${spot.need}`);
              }
          },
        },
        c.seed,
      );
    }
    expect(bad.slice(0, 10)).toEqual([]);
    expect(seen.restingByFirst).toBeGreaterThan(0);
    expect(seen.dueByFirst).toBeGreaterThan(0);
    expect(seen.weakUnderMean).toBeGreaterThan(0);
  });
});
