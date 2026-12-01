/**
 * By heart (lib/heart): out of ordinary review, once a year a check, counted
 * as kept everywhere; the setup question, the suggestion, and reading it back.
 */
import { juzRange, passageOfAyah, passageRange, surahRange, TOTAL_AYAHS } from '@/data/quran';
import { emblemState, reconcileHolds } from '@/emblems/tiers';
import { agendaRows, readAgenda, settleAgenda } from '@/lib/agenda';
import { withRecitation } from '@/lib/forecast';
import {
  BY_HEART_CHECK_DAYS,
  BY_HEART_KEY,
  BY_HEART_SPREAD_DAYS,
  autoHeart,
  type ByHeart,
  checkDayOf,
  FATIHA_SETTLE_DAYS,
  declineHeart,
  HEART_PRESELECT,
  heartChoices,
  heartKnownBefore,
  heartMask,
  heartSuggestion,
  heartViews,
  markHeart,
  NO_HEART,
  readByHeart,
  settleHeart,
  SHORT_SURAHS,
  SUGGEST_SETTLED_DAYS,
  unmarkHeart,
  inHeartOrder,
} from '@/lib/heart';
import { juzCounts } from '@/lib/outline';
import { overview } from '@/lib/overview';
import {
  type Agenda,
  buildPlan,
  DEFAULT_SETTINGS,
  NO_AGENDA,
  passageOutlook,
  type PlanSettings,
  planStatus,
  summarizePlan,
  type Task,
} from '@/lib/plan';
import { applyRecitation } from '@/lib/recitation';
import { emptySnapshot, type Snapshot, summarize, withHeart, withRows } from '@/lib/snapshot';
import { AyahState, type Confidence, DAY_MS, dayKey, shiftDay } from '@/lib/strength';
import { memorizedRows, NOW, snapshotOf } from '@/lib/testing';
import { describeLong, mixedStart, noonOf, simulate } from '@/lib/testing-sim';
import { whyOf } from '@/lib/why';

const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30 };
const idsOf = (ranges: { start: number; end: number }[]) => ranges.flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, i) => start + i));

/** Every surah of Juz 30 known by heart, marked at `time`. */
function juz30ByHeart(snapshot: Snapshot, time = NOW): ByHeart {
  let h: ByHeart | undefined;
  for (let n = 78; n <= 114; n++) h = markHeart(h, { unit: 'surah', n }, snapshot, time) ?? h;
  return h!;
}

/** The short surahs of Juz 30 known by heart. */
function shortByHeart(snapshot: Snapshot, time = NOW): ByHeart {
  let h: ByHeart | undefined;
  for (const n of SHORT_SURAHS) h = markHeart(h, { unit: 'surah', n }, snapshot, time) ?? h;
  return h!;
}

const agendaWith = (byHeart: ByHeart): Agenda => ({ ...NO_AGENDA, byHeart });

/** Ayahs any task of the plan names outside a yearly check piece. */
function namedOutsideChecks(plan: Task[]): Set<number> {
  const out = new Set<number>();
  for (const t of plan) {
    const pieces = t.pieces?.length ? t.pieces : [{ role: 'run' as const, ranges: t.ranges, joined: [] }];
    for (const p of pieces) {
      if (p.role === 'check') continue;
      const joinedCheck = new Set(idsOf((p.joined ?? []).filter((j) => j.role === 'check').flatMap((j) => j.ranges)));
      for (const id of idsOf(p.ranges)) if (!joinedCheck.has(id)) out.add(id);
    }
  }
  return out;
}

describe('the setup question', () => {
  test('short surahs are one-section surahs of at most a page: Al-Fatiha and most of Juz 30', () => {
    expect(SHORT_SURAHS[0]).toBe(1);
    expect(SHORT_SURAHS).toEqual(expect.arrayContaining([80, 81, 82, 84, 85, 86, 87, 88, 90, 103, 112, 113, 114]));
    // Longer than a page, or more than one section.
    for (const n of [2, 67, 78, 79, 83, 89]) expect(SHORT_SURAHS).not.toContain(n);
  });

  test('asked only of those who know a short surah; forgotten ones are not offered', () => {
    expect(heartChoices(snapshotOf([]))).toEqual([]);
    // Al-Baqara only: nothing short.
    expect(heartChoices(snapshotOf([{ ranges: [surahRange(2)], strength: 0.9, reviewedDaysAgo: 3 }]))).toEqual([]);
    const juz30 = snapshotOf([{ ranges: [juzRange(30)], strength: 0.9, reviewedDaysAgo: 3 }]);
    expect(heartChoices(juz30)).toEqual(SHORT_SURAHS.filter((n) => n >= 78));
    // Marked forgotten (to relearn): not offered.
    const forgot = withRows(juz30, idsOf([surahRange(112)]).map((id) => ({ ayah_id: id, state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW })));
    expect(heartChoices(forgot)).not.toContain(112);
    expect(HEART_PRESELECT).toEqual([1, 112, 113, 114]);
  });

  test('Today offers by heart only what was known before the app, never a surah learned here', () => {
    // Known from setup (memorized_at 0): Al-Ikhlaas. Learned in the app today: An-Naas.
    const row = (id: number, at: number) => ({ ayah_id: id, state: AyahState.Memorized, strength: 0.9, last_reviewed_at: NOW, memorized_at: at, updated_at: NOW });
    const s = withRows(emptySnapshot(), [...idsOf([surahRange(112)]).map((id) => row(id, 0)), ...idsOf([surahRange(114)]).map((id) => row(id, NOW))]);
    expect(heartChoices(s)).toEqual([112, 114]);
    expect(heartKnownBefore(s)).toEqual([112]);
    expect(heartKnownBefore(emptySnapshot())).toEqual([]);
  });

  test('marking a surah marks each passage, with only the ayahs memorized', () => {
    // Al-Mulk is two passages; only its first ten ayahs known.
    const mulk = surahRange(67);
    const s = snapshotOf([{ ranges: [{ start: mulk.start, end: mulk.start + 9 }], strength: 0.9, reviewedDaysAgo: 3 }]);
    const h = markHeart(undefined, { unit: 'surah', n: 67 }, s, NOW)!;
    expect(h.items).toHaveLength(1);
    expect(h.items[0].ranges).toEqual([{ start: mulk.start, end: mulk.start + 9 }]);
    expect(markHeart(undefined, { unit: 'surah', n: 2 }, s, NOW)).toBeNull();
    expect(markHeart(undefined, { unit: 'passage', n: 9999 }, s, NOW)).toBeNull();
  });
});

describe('out of ordinary review', () => {
  const start = mixedStart(28, 30);
  const heart = juz30ByHeart(start);
  const mask = heartMask(heart)!;

  test('by-heart material is in no task, and the minutes it took go to the rest', () => {
    const before = buildPlan(start, settings, NOW);
    const after = buildPlan(start, settings, NOW, agendaWith(heart));
    for (const id of namedOutsideChecks(after)) expect(mask[id]).toBe(0);
    expect(before.length).toBeGreaterThan(0);
    // Without it, Juz 30 is in ordinary review; with it, every passage of it is by heart.
    const juz30 = (o: { range: { start: number } }) => o.range.start >= juzRange(30).start;
    expect(passageOutlook(start, settings, NOW).filter(juz30).every((o) => !o.byHeart)).toBe(true);
    expect(passageOutlook(start, settings, NOW, agendaWith(heart)).filter(juz30).every((o) => o.byHeart)).toBe(true);
    // Fewer minutes needed to keep everything, and as much or more new work.
    const a = summarizePlan(start, settings, NOW);
    const b = summarizePlan(start, settings, NOW, agendaWith(heart));
    expect(b.reviewMinutes).toBeLessThan(a.reviewMinutes);
    expect(b.lines).toBeGreaterThanOrEqual(a.lines);
    expect(planStatus(start, settings, NOW, agendaWith(heart)).neededMinutes).toBeLessThanOrEqual(planStatus(start, settings, NOW).neededMinutes);
  });

  test('it still counts as kept, and emblems are as they were', () => {
    const shown = withHeart(start, mask);
    expect(overview(shown, NOW).sections).toBe(overview(start, NOW).sections);
    expect(overview(shown, NOW).pages).toBe(overview(start, NOW).pages);
    for (let j = 28; j <= 30; j++) expect(juzCounts(shown, j)).toEqual(juzCounts(start, j));
    const holds = reconcileHolds(start, {}, NOW) ?? {};
    expect(reconcileHolds(shown, holds, NOW)).toBeNull();
    for (let n = 78; n <= 114; n++) expect(emblemState(shown, holds, n, NOW).tier).toBe(emblemState(start, holds, n, NOW).tier);
  });

  test('shown as solid, never decaying, a year on', () => {
    const later = NOW + 300 * DAY_MS;
    const shown = withHeart(start, mask);
    expect(summarize(shown, surahRange(112), later).strength).toBeGreaterThanOrEqual(0.9);
    expect(summarize(start, surahRange(112), later).strength).toBeLessThan(0.75);
    // Its outlook is its check: by heart, never "needs repair".
    const o = passageOutlook(start, settings, later, agendaWith(heart)).find((p) => p.passage === passageOfAyah(surahRange(112).start))!;
    expect(o.byHeart).toBe(true);
    expect(o.tier).toBe('settled');
    expect(o.strength).toBeGreaterThanOrEqual(0.9);
  });
});

describe('the yearly check', () => {
  const start = snapshotOf([{ ranges: [juzRange(30)], strength: 1, reviewedDaysAgo: 10 }, { ranges: [juzRange(29)], strength: 0.9, reviewedDaysAgo: 5 }]);
  const heart = shortByHeart(start);

  test('a year from marking, nudged so passages marked together come on different days', () => {
    const days = heart.items.map((i) => checkDayOf(i, start));
    for (const d of days) {
      expect(d >= shiftDay(dayKey(NOW), BY_HEART_CHECK_DAYS - BY_HEART_SPREAD_DAYS)).toBe(true);
      expect(d <= shiftDay(dayKey(NOW), BY_HEART_CHECK_DAYS + BY_HEART_SPREAD_DAYS)).toBe(true);
    }
    expect(new Set(days).size).toBeGreaterThan(heart.items.length / 2);
  });

  // Al-Ikhlas alone, so its check is the only one due on its day.
  const one = markHeart(undefined, { unit: 'surah', n: 112 }, start, NOW)!;

  test('comes on its day as part of old review, flagged, and Why says so', () => {
    const heart = one;
    const item = heart.items[0];
    const due = checkDayOf(item, start);
    const dayBefore = noonOf(shiftDay(due, -1));
    const onDay = noonOf(due);
    // Before its day it is nowhere, even with all of the rest reviewed long ago.
    expect(namedOutsideChecks(buildPlan(start, settings, dayBefore, agendaWith(heart))).has(surahRange(112).start)).toBe(false);
    const plan = buildPlan(start, settings, onDay, agendaWith(heart));
    const old = plan.find((t) => t.kind === 'old')!;
    expect(old.heartCheck).toBe(true);
    const checked = idsOf(old.pieces!.flatMap((p) => (p.role === 'check' ? p.ranges : (p.joined ?? []).filter((j) => j.role === 'check').flatMap((j) => j.ranges))));
    expect(checked).toEqual(expect.arrayContaining(idsOf([surahRange(112)])));
    // Nothing by heart outside its check.
    for (const id of namedOutsideChecks(plan)) expect(heartMask(heart)![id]).toBe(0);
    const why = whyOf(old, start, settings, onDay, plan, agendaWith(heart));
    expect(why.short).toBe('Yearly check');
    expect(why.kind === 'old' && why.checks.length).toBeGreaterThan(0);
    expect(why.summary.split(/\s+/).length).toBeLessThanOrEqual(12);
  });

  const reciteCheck = (rating: Confidence) => {
    const heart = one;
    const item = heart.items[0];
    const onDay = noonOf(checkDayOf(item, start));
    const plan = buildPlan(start, settings, onDay, agendaWith(heart));
    const old = plan.find((t) => t.kind === 'old')!;
    const done = applyRecitation({ snapshot: start, task: old, rating, time: onDay, startedAt: 0, day: dayKey(onDay), settings, log: [] });
    return { item, onDay, after: done.after, agenda: withRecitation(agendaWith(heart), { ...done, time: onDay }) };
  };

  test('Solid: it rests another year', () => {
    const { item, onDay, after, agenda } = reciteCheck('solid');
    const still = agenda.byHeart!.items.find((i) => i.passage === item.passage)!;
    expect(still).toBeDefined();
    const next = checkDayOf(still, after);
    expect(next >= shiftDay(dayKey(onDay), BY_HEART_CHECK_DAYS - BY_HEART_SPREAD_DAYS)).toBe(true);
    // The next day it is in no task at all.
    const tomorrow = buildPlan(after, settings, noonOf(shiftDay(dayKey(onDay), 1)), agenda);
    const ikhlas = new Set(idsOf([surahRange(112)]));
    expect(tomorrow.some((t) => idsOf(t.ranges).some((id) => ikhlas.has(id)))).toBe(false);
  });

  test.each<[Confidence, number]>([
    // Settled material rated Shaky is softened, 0.89 (lib/strength, M4); by heart still ends, on the rating.
    ['shaky', 0.89],
    ['weak', 0.3],
  ])('%s: it leaves by heart, back in ordinary review at the strength the rating gives', (rating, strength) => {
    const { item, after, agenda } = reciteCheck(rating);
    expect(agenda.byHeart!.items.some((i) => i.passage === item.passage)).toBe(false);
    expect(after.strength[surahRange(112).start]).toBeCloseTo(strength, 5);
    const o = passageOutlook(after, settings, NOW + 400 * DAY_MS, agenda).find((p) => p.passage === item.passage)!;
    expect(o.byHeart).toBeUndefined();
    // Named in one line by the store (heartViews of what left).
    expect(heartViews({ ...NO_HEART, items: [item] }, after)[0].title).toBe('Al-Ikhlaas');
  });
});

describe('it drops out by itself', () => {
  const start = snapshotOf([{ ranges: [juzRange(30)], strength: 0.9, reviewedDaysAgo: 3 }]);
  const heart = shortByHeart(start);
  const ikhlas = passageOfAyah(surahRange(112).start);

  test('reviewed by choice and rated Shaky: out', () => {
    const task: Task = { id: 'old', kind: 'old', title: 'Al-Ikhlaas', subtitle: '', ranges: [surahRange(112)], noor: 80, done: false };
    const time = NOW + DAY_MS;
    const done = applyRecitation({ snapshot: start, task, rating: 'shaky', time, startedAt: 0, day: dayKey(time), settings, log: [] });
    const agenda = withRecitation(agendaWith(heart), { ...done, time });
    expect(agenda.byHeart!.items.some((i) => i.passage === ikhlas)).toBe(false);
    // Solid by choice keeps it, and counts as its check.
    const solid = applyRecitation({ snapshot: start, task, rating: 'solid', time, startedAt: 0, day: dayKey(time), settings, log: [] });
    expect(withRecitation(agendaWith(heart), { ...solid, time }).byHeart!.items.some((i) => i.passage === ikhlas)).toBe(true);
  });

  test('settled by heart rated Shaky: out, though the strength stays softened, 0.89 (M4)', () => {
    const settled = snapshotOf([{ ranges: [juzRange(30)], strength: 1, reviewedDaysAgo: 3 }]);
    const h = shortByHeart(settled);
    const task: Task = { id: 'old', kind: 'old', title: 'Al-Ikhlaas', subtitle: '', ranges: [surahRange(112)], noor: 80, done: false };
    const time = NOW + DAY_MS;
    const done = applyRecitation({ snapshot: settled, task, rating: 'shaky', time, startedAt: 0, day: dayKey(time), settings, log: [] });
    expect(done.after.strength[surahRange(112).start]).toBeCloseTo(0.89);
    expect(done.belowSolid).toEqual([surahRange(112)]);
    expect(withRecitation(agendaWith(h), { ...done, time }).byHeart!.items.some((i) => i.passage === ikhlas)).toBe(false);
    // Solid keeps it.
    const solid = applyRecitation({ snapshot: settled, task, rating: 'solid', time, startedAt: 0, day: dayKey(time), settings, log: [] });
    expect(solid.belowSolid).toEqual([]);
    expect(withRecitation(agendaWith(h), { ...solid, time }).byHeart!.items.some((i) => i.passage === ikhlas)).toBe(true);
  });

  test('an edit that lowers it, or unmarks it, takes it out when the agenda settles, and the plan is rebuilt', () => {
    const time = NOW + DAY_MS;
    const lowered = withRows(start, memorizedRows({ ranges: [surahRange(112)], strength: 0.6, reviewedDaysAgo: 0 }, time));
    const settled = settleAgenda(agendaWith(heart), lowered, settings, time);
    expect(settled.agenda.byHeart!.items.some((i) => i.passage === ikhlas)).toBe(false);
    expect(settled.replan).toBe(true);
    const gone = withRows(start, idsOf([surahRange(113)]).map((id) => ({ ayah_id: id, state: AyahState.NotStarted, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: time })));
    expect(settleAgenda(agendaWith(heart), gone, settings, time).agenda.byHeart!.items.some((i) => i.passage === passageOfAyah(surahRange(113).start))).toBe(false);
    // Held: nothing changes, and a settled saved plan stands.
    const same = settleAgenda(agendaWith(heart), start, settings, time);
    expect(same.agenda.byHeart!.items).toEqual(heart.items);
  });

  test('marking what was already shaky holds until a rating after it', () => {
    const shaky = snapshotOf([{ ranges: [surahRange(112)], strength: 0.6, reviewedDaysAgo: 3 }]);
    const h = markHeart(undefined, { unit: 'surah', n: 112 }, shaky, NOW)!;
    expect(settleHeart(h, shaky, NOW + DAY_MS).left).toEqual([]);
  });

  test('returned by hand', () => {
    expect(unmarkHeart(heart, [ikhlas])!.items.some((i) => i.passage === ikhlas)).toBe(false);
    expect(unmarkHeart(heart, [1])).toBeNull();
  });
});

describe('the suggestion', () => {
  const ikhlas = surahRange(112);
  /** Al-Ikhlas and Al-Falaq settled on day 0, recited Solid again on `again` (days after), the rest of Juz 30 standard. */
  const settledOn = (again: number | null, time = NOW) => {
    const base = snapshotOf([{ ranges: [juzRange(30)], strength: 0.9, reviewedDaysAgo: 0 }], time);
    const settledRows = memorizedRows({ ranges: [ikhlas, surahRange(113)], strength: 1, reviewedDaysAgo: 0 }, time);
    const s = withRows(base, settledRows);
    if (again === null) return s;
    return withRows(s, memorizedRows({ ranges: [ikhlas], strength: 1, reviewedDaysAgo: 0 }, time + again * DAY_MS));
  };

  test('fires once a short surah has held settled for six months and been recited since; one at a time', () => {
    const s = settledOn(60);
    const started = settleHeart(NO_HEART, s, NOW).heart!;
    expect(started.settledSince[112]).toBe(dayKey(NOW));
    expect(heartSuggestion(started, s, NOW + (SUGGEST_SETTLED_DAYS - 1) * DAY_MS)).toBeNull();
    const later = NOW + (SUGGEST_SETTLED_DAYS + 1) * DAY_MS;
    const kept = settleHeart(started, s, later).heart!;
    expect(kept.settledSince[112]).toBe(dayKey(NOW));
    const offer = heartSuggestion(kept, s, later)!;
    // Al-Falaq was never recited again after it settled: only Al-Ikhlas is offered.
    expect(offer).toEqual({ surah: 112, title: 'Al-Ikhlaas', months: 6 });
    // Accepted: by heart, and no longer offered.
    const accepted = markHeart(kept, { unit: 'surah', n: 112 }, s, later)!;
    expect(heartSuggestion(accepted, s, later)).toBeNull();
  });

  test('the clock starts as the agenda settles, with nothing by heart yet, and does not rebuild a saved plan', () => {
    const s = settledOn(60);
    const settled = settleAgenda(NO_AGENDA, s, settings, NOW);
    expect(settled.agenda.byHeart?.settledSince[112]).toBe(dayKey(NOW));
    expect(settled.changed).toBe(true);
    expect(settled.replan).toBe(false);
    // Nothing settled: the agenda is left exactly as it was.
    expect(settleAgenda(NO_AGENDA, snapshotOf([{ ranges: [juzRange(30)], strength: 0.9, reviewedDaysAgo: 0 }]), settings, NOW).agenda).toBe(NO_AGENDA);
  });

  test('not when settled but never recited again', () => {
    const s = settledOn(null);
    const h = settleHeart(NO_HEART, s, NOW).heart!;
    expect(heartSuggestion(h, s, NOW + 200 * DAY_MS)).toBeNull();
  });

  test('a decline keeps it away for a year', () => {
    const s = settledOn(60);
    const later = NOW + 200 * DAY_MS;
    const h = settleHeart(settleHeart(NO_HEART, s, NOW).heart!, s, later).heart!;
    const declined = declineHeart(h, 112, later);
    expect(heartSuggestion(declined, s, later)).toBeNull();
    expect(heartSuggestion(declined, s, later + 300 * DAY_MS)).toBeNull();
  });

  test('a Shaky recitation resets the clock', () => {
    const s = settledOn(60);
    const h = settleHeart(NO_HEART, s, NOW).heart!;
    const shaky = withRows(s, memorizedRows({ ranges: [ikhlas], strength: 0.6, reviewedDaysAgo: 0 }, NOW + 100 * DAY_MS));
    const reset = settleHeart(h, shaky, NOW + 100 * DAY_MS).heart!;
    expect(reset.settledSince[112]).toBeUndefined();
    expect(heartSuggestion(reset, shaky, NOW + 200 * DAY_MS)).toBeNull();
  });
});

describe('by heart by itself', () => {
  const row = (id: number, at: number, strength = 0.9) => ({ ayah_id: id, state: AyahState.Memorized, strength, last_reviewed_at: NOW, memorized_at: at, updated_at: NOW });
  const rows = (n: number, at: number, strength = 0.9) => idsOf([surahRange(n)]).map((id) => row(id, at, strength));
  const surahsOf = (h: ByHeart) => [...new Set(h.items.map((i) => SHORT_SURAHS.find((n) => surahRange(n).start <= i.ranges[0].start && i.ranges[0].start <= surahRange(n).end)))];

  test('Al-Fatiha and the short surahs known before the app, never one learned here or known weakly', () => {
    // Known: Al-Fatiha, Al-Ikhlaas, Al-Falaq (rusty: Shaky). Learned here today: An-Naas.
    const s = withRows(emptySnapshot(), [...rows(1, 0), ...rows(112, 0), ...rows(113, 0, 0.6), ...rows(114, NOW)]);
    const result = autoHeart(undefined, s, NOW)!;
    expect(result.added).toEqual([1, 112]);
    expect(surahsOf(result.heart)).toEqual([1, 112]);
    expect(Object.keys(result.heart.auto).map(Number)).toEqual([1, 112]);
    // Already done: nothing more.
    expect(autoHeart(result.heart, s, NOW + DAY_MS)).toBeNull();
    expect(autoHeart(undefined, emptySnapshot(), NOW)).toBeNull();
  });

  test('Al-Fatiha learned in the app, a week after it was memorized', () => {
    const s = withRows(emptySnapshot(), rows(1, NOW));
    expect(autoHeart(undefined, s, NOW + (FATIHA_SETTLE_DAYS - 1) * DAY_MS)).toBeNull();
    expect(autoHeart(undefined, s, NOW + FATIHA_SETTLE_DAYS * DAY_MS)?.added).toEqual([1]);
  });

  test('once only: returned to review (by hand or a rating), it stays there; marked by hand is recorded too', () => {
    const s = withRows(emptySnapshot(), [...rows(112, 0), ...rows(113, 0)]);
    const first = autoHeart(undefined, s, NOW)!.heart;
    const back = unmarkHeart(first, [passageOfAyah(surahRange(112).start)])!;
    expect(autoHeart(back, s, NOW + DAY_MS)).toBeNull();
    // Marked by hand, then let go before the step saw it auto: recorded as it is seen, never added back.
    const byHand = markHeart({ ...NO_HEART, auto: { 112: '2026-01-01' } }, { unit: 'surah', n: 113 }, s, NOW)!;
    const seen = autoHeart(byHand, s, NOW)!;
    expect(seen.added).toEqual([]);
    expect(seen.heart.auto[113]).toBeDefined();
    expect(autoHeart(unmarkHeart(seen.heart, [passageOfAyah(surahRange(113).start)])!, s, NOW + DAY_MS)).toBeNull();
  });

  test('a declined suggestion is respected', () => {
    const s = withRows(emptySnapshot(), rows(112, 0));
    expect(autoHeart(declineHeart(undefined, 112, NOW), s, NOW)).toBeNull();
  });
});

describe('reading it back', () => {
  test('tolerant: anything malformed is dropped, the rest kept', () => {
    expect(readByHeart(null)).toEqual(NO_HEART);
    expect(readByHeart('{bad')).toEqual(NO_HEART);
    expect(readByHeart('[1,2]')).toEqual(NO_HEART);
    const p = passageOfAyah(surahRange(112).start);
    const good = { passage: p, ranges: [surahRange(112)], at: NOW };
    const text = JSON.stringify({
      items: [good, { passage: 0, ranges: [], at: NOW }, { passage: p + 1, ranges: [{ start: 1, end: 7 }], at: NOW }, { passage: p, ranges: [surahRange(112)], at: NOW }, 'x', { passage: 3, ranges: [passageRange(3)], at: -1 }],
      settledSince: { 112: '2026-01-01', 0: '2026-01-01', 113: 'soon' },
      declined: 'nope',
    });
    expect(readByHeart(text)).toEqual({ items: [good], settledSince: { 112: '2026-01-01' }, declined: {}, auto: {} });
  });

  test('saved with the agenda, read back the same; an agenda without it reads as before', () => {
    const start = snapshotOf([{ ranges: [juzRange(30)], strength: 0.9, reviewedDaysAgo: 3 }]);
    const after = agendaWith(shortByHeart(start));
    const rows = agendaRows(NO_AGENDA, after);
    const row = rows.find((r) => r.key === BY_HEART_KEY)!;
    expect(readAgenda(null, null, null, null, row.value).byHeart).toEqual(after.byHeart);
    expect(readAgenda(null, null, null, null)).toEqual(NO_AGENDA);
    expect(agendaRows(NO_AGENDA, NO_AGENDA)).toEqual([]);
  });

  test('the list groups a surah’s passages into one row', () => {
    const s = snapshotOf([{ ranges: [surahRange(67)], strength: 0.9, reviewedDaysAgo: 3 }]);
    const h = markHeart(undefined, { unit: 'surah', n: 67 }, s, NOW)!;
    expect(h.items.length).toBe(2);
    const views = heartViews(h, s);
    expect(views).toHaveLength(1);
    expect(views[0].title).toBe('Al-Mulk');
    expect(views[0].passages).toEqual(h.items.map((i) => i.passage));
  });
});

describeLong('400 days with checks coming round', () => {
  test.each<'solid' | 'expected'>(['solid', 'expected'])('%s: by heart only in its checks, each checked once in its window, within budget', (pattern) => {
    const start = snapshotOf([
      { ranges: [juzRange(30)], strength: 1, reviewedDaysAgo: 10 },
      { ranges: [juzRange(29), juzRange(28)], strength: 0.9, reviewedDaysAgo: 7 },
    ]);
    const heart = shortByHeart(start);
    const mask = heartMask(heart)!;
    const checkedOn = new Map<number, number[]>();
    const problems: string[] = [];
    const s: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 25 };
    const end = simulate({
      start,
      settings: s,
      days: 400,
      pattern,
      agenda: agendaWith(heart),
      onDay: (d) => {
        const minutes = d.plan.reduce((m, t) => m + (t.minutes ?? 0), 0);
        if (minutes > s.minutes + Math.max(3, s.minutes * 0.1) + 1e-9 && !d.plan.some((t) => t.longAyah)) problems.push(`day ${d.day}: ${minutes.toFixed(1)} minutes`);
        const held = heartMask(d.agenda.byHeart) ?? new Uint8Array(TOTAL_AYAHS + 2);
        for (const id of namedOutsideChecks(d.plan)) if (held[id]) problems.push(`day ${d.day}: by-heart ayah ${id} outside a check`);
        for (const t of d.plan) {
          for (const p of t.pieces ?? []) {
            const ranges = p.role === 'check' ? p.ranges : (p.joined ?? []).filter((j) => j.role === 'check').flatMap((j) => j.ranges);
            for (const n of new Set(idsOf(ranges).map(passageOfAyah))) checkedOn.set(n, [...(checkedOn.get(n) ?? []), d.day]);
          }
        }
      },
    });
    expect(problems.slice(0, 5)).toEqual([]);
    // Every by-heart passage came up within its window (a year, nudged, plus a few days to fit), once.
    for (const item of heart.items) {
      const days = checkedOn.get(item.passage) ?? [];
      expect(days.length).toBeGreaterThanOrEqual(1);
      expect(days.length).toBeLessThanOrEqual(2);
      expect(days[0]).toBeGreaterThanOrEqual(BY_HEART_CHECK_DAYS - BY_HEART_SPREAD_DAYS - 10);
      expect(days[0]).toBeLessThanOrEqual(BY_HEART_CHECK_DAYS + BY_HEART_SPREAD_DAYS + 7);
    }
    // Rated as planned, all of it is still by heart, resting another year.
    expect(end.agenda.byHeart!.items.map((i) => i.passage)).toEqual(heart.items.map((i) => i.passage));
    expect(mask.length).toBe(TOTAL_AYAHS + 2);
  });
});

describe('the order short surahs are listed in', () => {
  test('Al-Fatiha first, then from An-Naas backwards', () => {
    expect(inHeartOrder([78, 1, 112, 113, 114, 103])).toEqual([1, 114, 113, 112, 103, 78]);
  });
});
