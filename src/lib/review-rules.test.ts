/**
 * The rules added after the long review: damaged saved state never stops a
 * plan, the walk wraps within a day, late review is paid before new work, an
 * overloaded budget says so, a set-aside holds a minimum stay, and an ayah
 * longer than a day's new work is spread over days.
 */
import { juzRange, surahRange, TOTAL_AYAHS } from '@/data/quran';
import { addAside, ASIDE_MIN_DAYS, asideWarning, readAgenda, settleAgenda } from '@/lib/agenda';
import { afterDayWith, forecast, withRecitation } from '@/lib/forecast';
import { type Agenda, buildPlan, DEFAULT_SETTINGS, NO_AGENDA, type PlanSettings, planStatus, readPlan, rebuildPlan, type Task } from '@/lib/plan';
import { applyRecitation } from '@/lib/recitation';
import { type Snapshot } from '@/lib/snapshot';
import { AyahState, DAY_MS, dayKey, shiftDay } from '@/lib/strength';
import { juz, NOW, snapshotOf } from '@/lib/testing';
import { hash, noonOf, spread } from '@/lib/testing-sim';

const dayAt = (n: number) => noonOf(shiftDay(dayKey(NOW), n));
const minutesOf = (tasks: Task[]) => tasks.reduce((s, t) => s + (t.minutes ?? 0), 0);

describe('damaged saved state never stops a plan', () => {
  const snapshot = spread(28, 30, 0.9, 10);
  const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30 };
  const today = dayKey(NOW);

  test('the reported crash: a skipped task whose ranges hold null', () => {
    const skips = JSON.stringify({ day: today, tasks: [{ kind: 'old', ranges: [{ start: 'a' }, null] }], days: {} });
    const agenda = readAgenda(null, skips, null);
    expect(agenda.skipped.tasks).toEqual([]);
    expect(() => buildPlan(snapshot, settings, NOW, agenda)).not.toThrow();
    expect(buildPlan(snapshot, settings, NOW, agenda).length).toBeGreaterThan(0);
  });

  test('fuzz: random garbage in every key never throws and leaves a usable plan', () => {
    const atoms: unknown[] = [null, 0, -1, 1.5, 7000, 'x', '', true, [], {}, [null], { start: 'a' }, { start: 5, end: 2 }, { start: 1, end: 99999 }, today, '2026-13-40', NaN];
    const pick = (n: number) => atoms[Math.floor(hash(n) * atoms.length)];
    const task = (n: number) => ({
      id: pick(n),
      kind: [pick(n + 1), 'old', 'new', 'rescue', 'recent'][Math.floor(hash(n + 2) * 5)],
      title: pick(n + 3),
      ranges: [pick(n + 4), { start: 1, end: 7 }, pick(n + 5)].slice(0, Math.floor(hash(n + 6) * 4)),
      minutes: pick(n + 7),
      done: pick(n + 8),
      pieces: [{ role: pick(n + 9), ranges: [pick(n + 10)] }],
      part: { ayah: pick(n + 11), index: pick(n + 12), of: pick(n + 13) },
    });
    for (let n = 0; n < 300; n++) {
      const walk = JSON.stringify(pick(n * 17));
      const skips = n % 3 === 0 ? '{bad' : JSON.stringify({ day: n % 2 ? today : pick(n), tasks: [task(n), task(n + 50), pick(n + 99)], days: { old: [pick(n), today], new: pick(n + 1), x: [today] } });
      const aside = JSON.stringify({
        asides: [{ id: pick(n), unit: ['surah', 'juz', 'nope'][n % 3], n: pick(n + 2), purpose: ['review', 'memorize', 'x'][n % 3], from: pick(n + 3), until: pick(n + 4) }, pick(n + 5)],
        returned: [{ id: 'a', unit: 'juz', n: 30, purpose: 'review', from: today, day: pick(n + 6), reason: pick(n + 7) }],
      });
      const long = JSON.stringify({ ayah: pick(n + 8), parts: pick(n + 9), done: pick(n + 10) });
      let agenda: Agenda = NO_AGENDA;
      expect(() => {
        agenda = readAgenda(walk, skips, aside, long);
      }).not.toThrow();
      const plan = (() => {
        const settled = settleAgenda(agenda, snapshot, settings, NOW).agenda;
        const built = buildPlan(snapshot, settings, NOW, settled);
        // And as a saved plan read back with damaged tasks mixed in.
        const saved = readPlan(JSON.stringify([...built, task(n + 200), pick(n + 201)])) ?? [];
        rebuildPlan(snapshot, settings, NOW, saved, settled);
        forecast(snapshot, settings, NOW, built, 2, settled);
        // Usable: something to recite, unless a well-formed skip or aside read from the garbage took it away.
        if (!settled.skipped.tasks.length && !settled.asides.length) expect(built.length).toBeGreaterThan(0);
        return built;
      })();
      for (const t of plan) for (const r of t.ranges) expect(r.start >= 1 && r.end <= TOTAL_AYAHS && r.start <= r.end).toBe(true);
    }
  });

  test('a saved plan read back keeps its valid tasks and drops the rest', () => {
    const built = buildPlan(snapshot, settings, NOW);
    expect(readPlan(JSON.stringify(built))).toEqual(built);
    expect(readPlan(JSON.stringify([null, { kind: 'old', ranges: [null] }, ...built]))).toEqual(built);
    expect(readPlan('{bad')).toBeNull();
    expect(readPlan(JSON.stringify({ a: 1 }))).toBeNull();
  });
});

describe('the walk wraps within the day', () => {
  test('near the end of what is memorized, it goes on from the first passage and never takes one twice', () => {
    const s: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30, goal: 'keep' };
    const snapshot = snapshotOf([{ ranges: [juzRange(1), juzRange(30)], strength: 0.9, reviewedDaysAgo: 25 }]);
    const plan = buildPlan(snapshot, s, NOW, { ...NO_AGENDA, walk: juzRange(30).end - 10 });
    const old = plan.find((t) => t.kind === 'old')!;
    const run = old.pieces!.find((p) => p.role === 'run')!;
    // Before: 2.2 of 30 minutes, the last eleven ayahs. Now the day's older minutes are used.
    expect(old.minutes!).toBeGreaterThan(10);
    expect(run.ranges[0].start).toBe(juzRange(30).end - 10);
    expect(run.ranges[1].start).toBe(1);
    expect(run.title).toMatch(/, then /);
    const ids = old.ranges.flatMap((r) => Array.from({ length: r.end - r.start + 1 }, (_, i) => r.start + i));
    expect(new Set(ids).size).toBe(ids.length);
    // Tomorrow it continues from where the wrapped run stopped.
    expect(old.resume).toBeGreaterThan(1);
    expect(old.resume!).toBeLessThan(juzRange(30).start);
  });
});

describe('late review is paid before new work', () => {
  test('a juz past its deadline takes the day’s new-work minutes until it is reviewed', () => {
    const s: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30 };
    // Juz 30 fine; juz 29 standard and 45 days unreviewed, far past its interval.
    const late = snapshotOf([
      { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 2 },
      { ranges: [juz(29)], strength: 0.9, reviewedDaysAgo: 45 },
    ]);
    const fine = snapshotOf([
      { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 2 },
      { ranges: [juz(29)], strength: 0.9, reviewedDaysAgo: 3 },
    ]);
    const lateNew = buildPlan(late, s, NOW, { ...NO_AGENDA, walk: juzRange(30).start }).find((t) => t.kind === 'new')?.minutes ?? 0;
    const fineNew = buildPlan(fine, s, NOW, { ...NO_AGENDA, walk: juzRange(30).start }).find((t) => t.kind === 'new')?.minutes ?? 0;
    expect(planStatus(late, s, NOW).behind).toBeGreaterThan(0);
    expect(lateNew).toBeLessThan(2);
    expect(fineNew).toBeGreaterThan(10);
    // And the day still fits its budget.
    expect(minutesOf(buildPlan(late, s, NOW))).toBeLessThanOrEqual(s.minutes + 3);
  });
});

describe('an overloaded budget says so', () => {
  test('the whole Quran kept at 30 minutes: overloaded, with the minutes that would keep it', () => {
    const s: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30, goal: 'keep' };
    const all = spread(1, 30, 0.7, 20);
    const status = planStatus(all, s, NOW);
    expect(status.overloaded).toBe(true);
    expect(status.neededMinutes).toBeGreaterThan(30);
    // At those minutes it is no longer overloaded.
    expect(planStatus(all, { ...s, minutes: status.neededMinutes }, NOW).overloaded).toBe(false);
    // Three juz at 30 is not.
    expect(planStatus(spread(28, 30, 0.9, 10), s, NOW).overloaded).toBe(false);
  });
});

describe('a set-aside holds a minimum stay', () => {
  const s: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30, goal: 'keep' };
  const snapshot = snapshotOf([
    { ranges: [juzRange(30)], strength: 0.9, reviewedDaysAgo: 3 },
    { ranges: [surahRange(2)], strength: 0.6, reviewedDaysAgo: 10 },
  ]);

  test('slipping material set aside is warned of, holds the minimum stay, then may come back early', () => {
    expect(asideWarning(snapshot, s, NOW, { unit: 'surah', n: 2 })).toBe('weak');
    expect(asideWarning(snapshot, s, NOW, { unit: 'juz', n: 30 })).toBeNull();
    expect(asideWarning(snapshot, s, NOW, { unit: 'surah', n: 2 }, 'memorize')).toBeNull();
    const agenda = addAside(NO_AGENDA, { unit: 'surah', n: 2 }, 'review', 14, snapshot, s, NOW)!;
    for (let n = 0; n < ASIDE_MIN_DAYS; n++) expect(settleAgenda(agenda, snapshot, s, dayAt(n)).returned).toEqual([]);
    const back = settleAgenda(agenda, snapshot, s, dayAt(ASIDE_MIN_DAYS));
    expect(back.returned.map((r) => [r.day, r.reason])).toEqual([[shiftDay(dayKey(NOW), ASIDE_MIN_DAYS), 'weak']]);
  });
});

describe('an ayah longer than a day’s new work is spread over days', () => {
  // Al-Baqarah 282 next to learn at 10 minutes: before, one day asked 60 minutes for it.
  const id = surahRange(2).start + 281;
  const s: PlanSettings = { ...DEFAULT_SETTINGS, direction: 'start', goal: 'parts', goalJuz: [3], minutes: 10 };
  const start = snapshotOf([{ ranges: [{ start: juz(3).start, end: id - 1 }], strength: 0.95, reviewedDaysAgo: 1 }]);

  test('one continuing task, each day the day’s minutes, memorized only on the last', () => {
    let snapshot: Snapshot = start;
    let agenda: Agenda = NO_AGENDA;
    let parts = 0;
    for (let n = 0; n < 40; n++) {
      const time = dayAt(n);
      agenda = settleAgenda(agenda, snapshot, s, time).agenda;
      const plan = buildPlan(snapshot, s, time, agenda);
      const fresh = plan.find((t) => t.kind === 'new');
      expect(minutesOf(plan)).toBeLessThanOrEqual(s.minutes + 3);
      if (fresh?.part) {
        parts = fresh.part.of;
        expect(fresh.ranges).toEqual([{ start: id, end: id }]);
        expect(fresh.title).toBe(`Al-Baqarah 282, day ${fresh.part.index} of ${fresh.part.of}`);
        expect(fresh.longAyah).toBeUndefined();
      }
      const before = snapshot.state[id];
      for (const task of plan) {
        const done = applyRecitation({ snapshot, task, rating: 'solid', time, startedAt: 0, day: dayKey(time), settings: s, log: [] });
        snapshot = done.after;
        agenda = withRecitation(agenda, done);
      }
      if (fresh?.part && fresh.part.index < fresh.part.of) {
        expect(before).toBe(AyahState.NotStarted);
        expect(snapshot.state[id]).toBe(AyahState.NotStarted);
        expect(agenda.longAyah).toEqual({ ayah: id, parts: fresh.part.of, done: fresh.part.index });
      }
      if (fresh?.part && fresh.part.index === fresh.part.of) {
        expect(snapshot.state[id]).toBe(AyahState.Memorized);
        expect(agenda.longAyah).toBeNull();
        break;
      }
    }
    expect(parts).toBeGreaterThan(2);
    expect(snapshot.state[id]).toBe(AyahState.Memorized);
  });

  test('a day skipped keeps the count; the forecast shows the days ahead as they will be', () => {
    const agenda: Agenda = { ...NO_AGENDA, longAyah: { ayah: id, parts: 4, done: 2 } };
    const plan = buildPlan(start, s, NOW, agenda);
    // Day 3 next; what is left is sized to today's minutes, so it may take a day more than first thought.
    const part = plan.find((t) => t.kind === 'new')!.part!;
    expect(part.index).toBe(3);
    expect(part.of).toBeGreaterThanOrEqual(4);
    const days = forecast(start, s, NOW, plan, part.of - 1, agenda);
    for (let i = 1; i < part.of - 2; i++) expect(days[i].tasks.find((t) => t.kind === 'new')!.part!.index).toBe(3 + i);
    expect(afterDayWith(start, s, plan, NOW, agenda).agenda.longAyah).toEqual({ ayah: id, parts: part.of, done: 3 });
    // Each part asks no more than about the day's new minutes.
    expect(minutesOf(plan)).toBeLessThanOrEqual(s.minutes + 3);
  });

  test('memorized some other way (marked on the Juz screen), it is dropped', () => {
    const agenda: Agenda = { ...NO_AGENDA, longAyah: { ayah: id, parts: 4, done: 2 } };
    const marked = snapshotOf([{ ranges: [{ start: juz(3).start, end: id }], strength: 0.9, reviewedDaysAgo: 0 }]);
    expect(settleAgenda(agenda, marked, s, NOW + DAY_MS).agenda.longAyah).toBeNull();
  });
});
