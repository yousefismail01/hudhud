/**
 * Lighter days (lib/pause): the rule, the plan on a paused day and on the way
 * back, and the streak passing over paused days without counting them, with
 * the freezes' settlement still idempotent and path-independent.
 */
import { agendaRows, clearTodayOnly, readAgenda, setTodayOnly, settleAgenda, todayOnlyOffered } from '@/lib/agenda';
import { awayOf } from '@/lib/away';
import { isLocalKey } from '@/lib/backup';
import { extraChoices } from '@/lib/extra';
import { forecast, withRecitation } from '@/lib/forecast';
import { type FreezeState, MAX_FREEZES, NO_FREEZES, settleFreezes, settleRecitation, type Settled } from '@/lib/freeze';
import { longestStreak, streakFor } from '@/lib/game';
import {
  backFromPause,
  endPause,
  NO_PAUSE,
  type Pause,
  PAUSE_KEY,
  PAUSE_MAX_DAYS,
  pausedDays,
  pausedOn,
  pauseLengthLabel,
  pauseChangeLabel,
  pausePill,
  pauseMinutes,
  pauseStanding,
  pauseText,
  pauseValue,
  pauseView,
  readPause,
  startPause,
} from '@/lib/pause';
import { type Agenda, buildPlan, deadlineDays, DEFAULT_SETTINGS, FLOOR_RECENT_DAYS, NO_AGENDA, passageOutlook, type PlanSettings, planStatus, rebuildPlan, type Task } from '@/lib/plan';
import { applyRecitation } from '@/lib/recitation';
import { planReminders } from '@/lib/reminders';
import { emptySnapshot, type Snapshot } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween, dayKey, shiftDay } from '@/lib/strength';
import { NOW } from '@/lib/testing';
import { noonOf, simulate, spread } from '@/lib/testing-sim';

const S = DEFAULT_SETTINGS;
const TODAY = dayKey(NOW);
const ALL = [true, true, true, true, true, true, true];
const minutesOf = (tasks: Task[]) => tasks.reduce((sum, t) => sum + (t.minutes ?? 0), 0);
/**
 * Young passages at or past their own deadline, as `compose`'s `youngLate` reckons it: the oldest review among the
 * passage's memorized ayahs (the survey's `reviewedAt`; nothing is set aside here) against `deadlineDays` of its tier
 * and interval.
 */
const youngAtDeadline = (snapshot: Snapshot, settings: PlanSettings, time: number, agenda: Agenda) =>
  passageOutlook(snapshot, settings, time, agenda).filter((o) => {
    if (!o.young) return false;
    let oldest = 0;
    for (let id = o.range.start; id <= o.range.end; id++) {
      const at = snapshot.reviewedAt[id];
      if (snapshot.state[id] === AyahState.Memorized && at && (!oldest || at < oldest)) oldest = at;
    }
    return !!oldest && calendarDaysBetween(oldest, time) >= deadlineDays(o.tier, o.intervalDays);
  });

describe('the rule', () => {
  test('a pause runs from today for its days, or to the cap when open', () => {
    const p = startPause(undefined, TODAY, 7)!;
    expect(p.periods).toEqual([{ from: TODAY, until: shiftDay(TODAY, 7) }]);
    expect(pausedOn(p, TODAY)).toBe(true);
    expect(pausedOn(p, shiftDay(TODAY, 6))).toBe(true);
    expect(pausedOn(p, shiftDay(TODAY, 7))).toBe(false);
    expect(pausedOn(p, shiftDay(TODAY, -1))).toBe(false);
    expect(pauseView(p, TODAY)).toEqual({ from: TODAY, until: shiftDay(TODAY, 7), lastDay: shiftDay(TODAY, 6), daysLeft: 7, open: false });
    const open = startPause(undefined, TODAY, null)!;
    expect(pauseView(open, TODAY)).toMatchObject({ daysLeft: PAUSE_MAX_DAYS, open: true });
    expect(startPause(undefined, TODAY, 0)).toBeNull();
    expect(startPause(undefined, TODAY, 22)).toBeNull();
    expect(startPause(undefined, TODAY, 2.5)).toBeNull();
  });

  test('ending early makes today ordinary and keeps the days before; a new pause replaces from today', () => {
    const p = startPause(undefined, TODAY, 14)!;
    const day5 = shiftDay(TODAY, 5);
    const ended = endPause(p, day5)!;
    expect(ended.periods).toEqual([{ from: TODAY, until: day5 }]);
    expect(pausedOn(ended, shiftDay(TODAY, 4))).toBe(true);
    expect(pausedOn(ended, day5)).toBe(false);
    expect(backFromPause(ended, day5)).toBe(true);
    expect(endPause(ended, day5)).toBeNull();
    // Ended the day it began: nothing is left of it.
    expect(endPause(p, TODAY)).toBe(NO_PAUSE);
    const again = startPause(p, day5, 3)!;
    expect(again.periods).toEqual([{ from: TODAY, until: day5 }, { from: day5, until: shiftDay(day5, 3) }]);
    expect(pausedDays(again).size).toBe(8);
  });

  test('a third of the minutes, at least five, never more than the usual', () => {
    expect([5, 10, 15, 30, 45, 60, 120].map(pauseMinutes)).toEqual([5, 5, 5, 10, 15, 20, 40]);
    expect(pauseMinutes(3)).toBe(3);
  });

  test('storage is read tolerantly, and travels with the agenda', () => {
    expect(readPause(null)).toBe(NO_PAUSE);
    expect(readPause('nonsense')).toBe(NO_PAUSE);
    expect(readPause('{"periods":7}')).toBe(NO_PAUSE);
    const text = JSON.stringify({
      periods: [
        { from: '2026-11-01', until: '2026-11-04' },
        { from: '2026-11-02', until: '2026-11-09' },
        { from: '2026-12-01', until: '2026-11-01' },
        { from: 'soon', until: '2026-11-09' },
        { from: '2027-01-01', until: '2028-01-01', open: true },
        null,
      ],
    });
    // The overlapping, the backward and the unreadable are dropped; a year-long one is held to the cap.
    expect(readPause(text).periods).toEqual([
      { from: '2026-11-01', until: '2026-11-04' },
      { from: '2027-01-01', until: shiftDay('2027-01-01', PAUSE_MAX_DAYS), open: true },
    ]);
    const p = startPause(undefined, TODAY, 7)!;
    expect(readPause(pauseText(p))).toEqual(p);
    const agenda: Agenda = { ...NO_AGENDA, pause: p };
    const rows = agendaRows(NO_AGENDA, agenda);
    expect(rows).toEqual([{ key: 'pause', value: pauseText(p) }]);
    expect(readAgenda(null, null, null, null, null, null, rows[0].value).pause).toEqual(p);
    // It is the reciter's, not the phone's: it travels in the backup and the export.
    expect(isLocalKey(PAUSE_KEY)).toBe(false);
    // A day's settlement keeps it, and a pause alone never rebuilds a saved plan by settling.
    const settled = settleAgenda(agenda, emptySnapshot(), S, NOW);
    expect(settled.agenda.pause).toEqual(p);
    expect(settled.changed).toBe(false);
  });
});

/** Runs a reciter with a 7-day pause set on day `at`; `recitePaused` false leaves the paused days unopened. */
function runWithPause(start: Snapshot, settings: PlanSettings, days: number, at: number, recitePaused: boolean) {
  const out = { plans: [] as { day: number; key: string; plan: Task[]; paused: boolean; before: Snapshot; agenda: Agenda; time: number }[], recited: new Set<string>(), pause: NO_PAUSE as Pause, snapshot: start };
  const done = simulate({
    start,
    settings,
    days,
    pattern: 'solid',
    away: recitePaused ? undefined : [at, 7],
    // Away from the first paused day: the pause is set the evening before the trip would be noticed, on its first day.
    agenda: recitePaused ? NO_AGENDA : { ...NO_AGENDA, pause: startPause(undefined, shiftDay(TODAY, at), 7)! },
    edit: (agenda, day, _snapshot, time) => (recitePaused && day === at ? { ...agenda, pause: startPause(agenda.pause, dayKey(time), 7)! } : agenda),
    onDay: (d) => {
      out.plans.push({ day: d.day, key: d.key, plan: d.plan, paused: pausedOn(d.agenda.pause, d.key), before: d.before, agenda: d.agenda, time: d.time });
      if (d.plan.length) out.recited.add(d.key);
    },
  });
  out.pause = done.agenda.pause ?? NO_PAUSE;
  out.snapshot = done.snapshot;
  return out;
}

describe.each([
  ['a beginner, three weeks in', () => emptySnapshot(), { ...S, minutes: 30 } as PlanSettings, 21],
  ['ten juz known', () => spread(21, 30, 0.9, 12), { ...S, minutes: 45 } as PlanSettings, 10],
])('a 7-day pause mid-plan: %s', (_name, make, settings, at) => {
  const light = pauseMinutes(settings.minutes);

  test('each paused day is small: no new lines, the floor’s recent review and young material at its deadline, within the lighter minutes', () => {
    const r = runWithPause(make(), settings, at + 12, at, true);
    const paused = r.plans.filter((p) => p.paused);
    expect(paused.map((p) => p.day)).toEqual(Array.from({ length: 7 }, (_, i) => at + i));
    for (const p of paused) {
      expect([p.day, p.plan.some((t) => t.kind === 'new')]).toEqual([p.day, false]);
      // Review never runs over the day; one ayah too long to divide is the only excess (flagged).
      if (!p.plan.some((t) => t.longAyah)) expect([p.day, minutesOf(p.plan) <= light + 1e-6]).toEqual([p.day, true]);
      expect(minutesOf(p.plan)).toBeLessThan(settings.minutes * 0.75);
      // The recent review is the floor's lines, and young material at its own deadline, which waits no longer on any day.
      const recent = p.plan.find((t) => t.kind === 'recent');
      const young = youngAtDeadline(p.before, settings, p.time, p.agenda);
      const isYoung = (id: number) => young.some((o) => o.range.start <= id && id <= o.range.end);
      for (const range of recent?.ranges ?? []) {
        for (let id = range.start; id <= range.end; id++) if (!isYoung(id)) expect(calendarDaysBetween(p.before.memorizedAt[id], p.time)).toBeLessThanOrEqual(FLOOR_RECENT_DAYS);
      }
    }
    // The days around it are the usual ones, with new work.
    expect(r.plans.find((p) => p.day === at - 1)!.plan.some((t) => t.kind === 'new')).toBe(true);
    expect(minutesOf(r.plans.find((p) => p.day === at - 1)!.plan)).toBeGreaterThan(light);
  });

  test('nothing is frozen: due days and the status are what they would be without the pause', () => {
    const snapshot = runWithPause(make(), settings, at, at, true).snapshot;
    const time = noonOf(shiftDay(TODAY, at));
    const paused: Agenda = { ...NO_AGENDA, pause: startPause(undefined, shiftDay(TODAY, at), 7)! };
    expect(passageOutlook(snapshot, settings, time, paused)).toEqual(passageOutlook(snapshot, settings, time));
    expect(planStatus(snapshot, settings, time, paused)).toEqual(planStatus(snapshot, settings, time));
  });

  test('nothing recited for the seven days: the streak is unbroken, no paused day counts, and the return is the ordinary catch-up', () => {
    const r = runWithPause(make(), settings, at + 30, at, false);
    const paused = pausedDays(r.pause);
    expect(paused.size).toBe(7);
    for (const day of paused) expect(r.recited.has(day)).toBe(false);
    // The day back: the streak is the days recited before, not ended and not grown.
    const back = shiftDay(TODAY, at + 7);
    const before = new Set([...r.recited].filter((d) => d < back));
    expect(streakFor(before, noonOf(back), ALL, paused)).toBe(before.size);
    expect(streakFor(before, noonOf(back), ALL)).toBe(0);
    expect(longestStreak(r.recited, ALL, paused)).toBe(r.recited.size);
    // Freezes: none is spent on a paused day, and none earned by one.
    let freezes: FreezeState = { ...NO_FREEZES, held: 1, through: shiftDay(TODAY, -1) };
    freezes = settleFreezes(freezes, r.recited, ALL, shiftDay(TODAY, at + 29), paused).state;
    expect(freezes.frozen).toEqual([]);
    for (const day of paused) expect(freezes.milestones.includes(day)).toBe(false);
    // Today says so: days away, none of them missed.
    const backPlan = r.plans.find((p) => p.key === back)!;
    const away = awayOf(before, noonOf(back), ALL, backPlan.plan, paused)!;
    expect(away).toMatchObject({ missedDays: 0, pausedDays: 7 });
    expect(awayOf(before, noonOf(shiftDay(back, -1)), ALL, [], paused)).toBeNull();
    // The plan on the way back: within the budget every day, and whatever became late is cleared by the usual catch-up.
    const after = r.plans.filter((p) => p.key >= back);
    for (const p of after) if (!p.plan.some((t) => t.longAyah)) expect([p.day, minutesOf(p.plan) <= settings.minutes + Math.max(3, settings.minutes * 0.1) + 1e-6]).toEqual([p.day, true]);
    const behindOn = (offset: number) => {
      const p = r.plans.find((x) => x.day === at + 7 + offset)!;
      return planStatus(p.before, settings, p.time, p.agenda).behind;
    };
    // Documented behaviour: a week of nothing leaves some material late on the day back (more for the larger base);
    // review is paid first and it is within its deadlines again inside three weeks.
    expect(behindOn(0)).toBeGreaterThanOrEqual(0);
    expect(behindOn(21)).toBe(0);
    if (process.env.SCAN) console.log(_name, 'late on the day back and after 3, 7, 14 days:', [0, 3, 7, 14].map(behindOn), 'catch-up', backPlan.plan.find((t) => t.kind === 'old')?.catchUp ?? false);
  });
});

describe('the plan on a lighter day', () => {
  const settings: PlanSettings = { ...S, minutes: 45 };
  const snapshot = spread(21, 30, 0.9, 40);

  test('late material is still first, within the lighter minutes', () => {
    const agenda: Agenda = { ...NO_AGENDA, pause: startPause(undefined, TODAY, 3)! };
    const usual = buildPlan(snapshot, settings, NOW);
    const light = buildPlan(snapshot, settings, NOW, agenda);
    expect(light.some((t) => t.kind === 'new')).toBe(false);
    const old = light.find((t) => t.kind === 'old')!;
    expect(old.catchUp).toBe(true);
    expect(minutesOf(light)).toBeLessThanOrEqual(pauseMinutes(45) + 1e-6);
    expect(minutesOf(usual)).toBeGreaterThan(minutesOf(light) * 2);
    // Its run begins with the material that waited longest, as the usual day's does. (The run's first ayah, not the
    // task's lowest one: since E42b a late passage earlier in the mushaf may take minutes the run left over.)
    const runStart = (t: Task) => t.pieces!.find((p) => p.role === 'run')!.ranges[0].start;
    expect(runStart(old)).toBe(runStart(usual.find((t) => t.kind === 'old')!));
  });

  test('reminders: the daily one is worded for the lighter day, and there is no streak reminder for it', () => {
    const paused = pausedDays(startPause(undefined, shiftDay(TODAY, 1), 3)!);
    const base = { now: NOW, days: ALL, time: { part: 'evening' as const, minutes: 18 * 60 }, reminders: { on: true, streak: true }, today: [], recitedToday: true, streak: 9, minutes: 45 };
    const plain = planReminders(base);
    const light = planReminders({ ...base, paused: (day: string) => paused.has(day), lighterMinutes: pauseMinutes(45) });
    const tomorrow = shiftDay(TODAY, 1);
    expect(plain.some((r) => r.id === `reminder:streak:${tomorrow}`)).toBe(true);
    expect(light.some((r) => r.id === `reminder:streak:${tomorrow}`)).toBe(false);
    expect(light.find((r) => r.id === `reminder:daily:${tomorrow}`)).toMatchObject({ title: 'A lighter day', body: 'A lighter day, 15 min' });
    expect(light.find((r) => r.id === `reminder:daily:${shiftDay(TODAY, 4)}`)).toMatchObject({ title: 'Time to recite', body: 'Your plan is ready, 45 min' });
  });

  // Young material at its own deadline waits no longer, on any day (the young block, 9b5b302): a lighter day too. Its
  // recent review was the floor's lines only, so on lighter days a young passage at or past its deadline was never read
  // (ten juz at 30 with lighter days, seed 42: fourteen passage-days past the deadline over the first pause, none read),
  // though before the young block such material was older review, read first when late. Day 49 of that run, saved
  // trajectory-free from the engine before the fix (2cf06f8): Al-'Ankabut 14–22 two days past its deadline, 23–30 at it.
  test('young material at its own deadline is read on a lighter day, within the lighter minutes', () => {
    const fs = jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string }>('fs');
    type Saved = { settings: PlanSettings; time: number; agenda: Agenda; runs: [number, number, number, number, number, number][] };
    const day = (JSON.parse(fs.readFileSync(`${process.cwd()}/src/lib/__fixtures__/young-lighter-day.json`, 'utf8')) as Record<string, Saved>)['ten-juz-30-lighter-seed-42-day-49'];
    const snapshot = emptySnapshot();
    for (const [first, last, state, strength, reviewedAt, memorizedAt] of day.runs)
      for (let id = first; id <= last; id++) {
        snapshot.state[id] = state;
        snapshot.strength[id] = strength;
        snapshot.reviewedAt[id] = reviewedAt;
        snapshot.memorizedAt[id] = memorizedAt;
      }
    expect(pausedOn(day.agenda.pause, dayKey(day.time))).toBe(true);
    const young = passageOutlook(snapshot, day.settings, day.time, day.agenda).filter((o) => o.young);
    const due = youngAtDeadline(snapshot, day.settings, day.time, day.agenda);
    // Al-'Ankabut 14–22 (repair, every 3 days: deadline 10) last read 12 days ago; 23–30 (standard) 10 days ago.
    expect(due.map((o) => [o.range.start, o.range.end, calendarDaysBetween(snapshot.reviewedAt[o.range.start], day.time), deadlineDays(o.tier, o.intervalDays)])).toEqual([
      [3354, 3362, 12, 10],
      [3363, 3370, 10, 10],
    ]);
    const plan = buildPlan(snapshot, day.settings, day.time, day.agenda);
    const recent = plan.find((t) => t.kind === 'recent');
    const read = (id: number) => !!recent?.ranges.some((r) => r.start <= id && id <= r.end);
    for (const o of due) for (let id = o.range.start; id <= o.range.end; id++) expect([id, read(id)]).toEqual([id, true]);
    // Young material short of its deadline stays out of the lighter day, as does every line outside the floor.
    for (const o of young.filter((x) => !due.some((d) => d.passage === x.passage))) for (let id = o.range.start; id <= o.range.end; id++) expect([id, read(id)]).toEqual([id, false]);
    expect(plan.some((t) => t.kind === 'new')).toBe(false);
    expect(minutesOf(plan)).toBeLessThanOrEqual(pauseMinutes(day.settings.minutes) + 1e-6);
  });
});

// The freezes' settlement with paused days: idempotent, the same nightly or in one pass, and never rewriting a settled day.

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const settled = ({ held, frozen, milestones, through }: FreezeState): Settled => ({ held, frozen, milestones, through });

describe('freezes with paused days, over many random histories', () => {
  test('settling night by night as the pause is set and ended equals one pass at the end; paused days are never frozen', () => {
    const random = rng(41);
    let spared = 0;
    for (let trial = 0; trial < 2000; trial++) {
      const restful = random() < 0.4;
      const active = Array.from({ length: 7 }, () => !restful || random() < 0.7);
      const length = 12 + Math.floor(random() * 40);
      const density = 0.55 + random() * 0.4;
      const recite = Array.from({ length }, () => random() < density);
      const start = shiftDay('2026-01-05', Math.floor(random() * 330));
      const held = Math.floor(random() * (MAX_FREEZES + 1));
      // One or two pauses, each set on its first day, some ended early, some recited on.
      const setOn = [Math.floor(random() * length), Math.floor(random() * length)].sort((a, b) => a - b).slice(0, random() < 0.5 ? 1 : 2);
      const lengths = setOn.map(() => [3, 7, 14, null][Math.floor(random() * 4)] as number | null);
      const endOn = setOn.map((s) => (random() < 0.4 ? s + 1 + Math.floor(random() * 5) : -1));

      const begin: FreezeState = { ...NO_FREEZES, held, through: shiftDay(start, -1) };
      let nightly = begin;
      let pause: Pause = NO_PAUSE;
      const recited = new Set<string>();
      for (let i = 0; i < length; i++) {
        const day = shiftDay(start, i);
        // Midnight: yesterday is settled with what is known now.
        nightly = settleFreezes(nightly, recited, active, day, pausedDays(pause)).state;
        const again = settleFreezes(nightly, recited, active, day, pausedDays(pause));
        expect(again.changed).toBe(false);
        // During the day: a pause set, or ended, then perhaps a recitation.
        const k = setOn.indexOf(i);
        if (k >= 0) pause = startPause(pause, day, lengths[k])!;
        const e = endOn.indexOf(i);
        if (e >= 0) pause = endPause(pause, day) ?? pause;
        if (recite[i]) {
          recited.add(day);
          nightly = settleRecitation(nightly, recited, active, day, day, pausedDays(pause)).state;
        }
      }
      const last = shiftDay(start, length + 2);
      const paused = pausedDays(pause);
      nightly = settleFreezes(nightly, recited, active, last, paused).state;
      const once = settleFreezes(begin, recited, active, last, paused).state;
      expect(settled(nightly)).toEqual(settled(once));
      for (const day of once.frozen) expect(paused.has(day)).toBe(false);
      for (const day of once.milestones) expect(recited.has(day)).toBe(true);
      // The streak the screens show passes over paused and frozen days alike, counting neither.
      const passed = new Set([...paused, ...once.frozen]);
      const shown = streakFor(recited, noonOf(last), active, passed);
      expect(shown).toBeLessThanOrEqual(recited.size);
      if ([...paused].some((d) => !recited.has(d) && active[new Date(noonOf(d)).getDay()])) spared++;
    }
    expect(spared).toBeGreaterThan(1200);
  });

  test('a pause never costs or earns: the same history with its paused days made rest days settles alike', () => {
    const random = rng(97);
    for (let trial = 0; trial < 500; trial++) {
      const length = 20 + Math.floor(random() * 30);
      const start = shiftDay('2026-02-02', Math.floor(random() * 200));
      const from = 3 + Math.floor(random() * 10);
      const pause = startPause(undefined, shiftDay(start, from), 7)!;
      const paused = pausedDays(pause);
      const recited = new Set<string>();
      for (let i = 0; i < length; i++) if (random() < 0.8 && !paused.has(shiftDay(start, i))) recited.add(shiftDay(start, i));
      const begin: FreezeState = { ...NO_FREEZES, held: Math.floor(random() * 3), through: shiftDay(start, -1) };
      const last = shiftDay(start, length);
      const withPause = settleFreezes(begin, recited, ALL, last, paused).state;
      // The same days with the paused week cut out of the calendar entirely.
      const squeeze = (day: string) => (day < pause.periods[0].from ? day : shiftDay(day, -7));
      const cut = settleFreezes(begin, new Set([...recited].map(squeeze)), ALL, squeeze(last)).state;
      expect(withPause.held).toBe(cut.held);
      expect(withPause.frozen.map(squeeze)).toEqual(cut.frozen);
      expect(withPause.milestones.map(squeeze)).toEqual(cut.milestones);
    }
  });
});

describe('the words', () => {
  // NOW is Monday 16 November 2026.
  test('the row, the line and the sheet say when it ends, never a date the plan does not keep', () => {
    expect(pauseValue(null, TODAY)).toBe('Off');
    const week = pauseView(startPause(undefined, TODAY, 7)!, TODAY)!;
    expect(week.lastDay).toBe('2026-11-22');
    expect(pauseValue(week, TODAY)).toBe('Until Sun');
    expect(pausePill(week, TODAY)).toBe('Lighter until Sun');
    expect(pauseChangeLabel(3)).toBe('3 days from today');
    expect(pauseChangeLabel(null)).toBe('Until I end it');
    expect(pauseStanding(week, TODAY)).toBe('Until Sunday, 7 days left');
    // Its last day, and the day before.
    const three = startPause(undefined, TODAY, 3)!;
    expect(pausePill(pauseView(three, shiftDay(TODAY, 1))!, shiftDay(TODAY, 1))).toBe('Lighter until tomorrow');
    // A new length while one runs is counted from today: the days before stay paused.
    const longer = startPause(three, shiftDay(TODAY, 1), 7)!;
    expect(pauseView(longer, shiftDay(TODAY, 1))!.daysLeft).toBe(7);
    expect(pausedDays(longer).has(TODAY)).toBe(true);
    expect(pauseStanding(pauseView(three, shiftDay(TODAY, 1))!, shiftDay(TODAY, 1))).toBe('Until tomorrow, 2 days left');
    expect(pauseValue(pauseView(three, shiftDay(TODAY, 2))!, shiftDay(TODAY, 2))).toBe('Until today');
    expect(pauseStanding(pauseView(three, shiftDay(TODAY, 2))!, shiftDay(TODAY, 2))).toBe('Last day today');
    expect(pauseView(three, shiftDay(TODAY, 3))).toBeNull();
    // Past a week it is a date; an open one says the day it ends by itself.
    const open = pauseView(startPause(undefined, TODAY, null)!, TODAY)!;
    expect(pauseValue(open, TODAY)).toMatch(/^Until 6 Dec|^Until Dec 6/);
    expect(pauseStanding(open, TODAY)).toMatch(/21 days left$/);
    expect([3, 7, 14, null].map(pauseLengthLabel)).toEqual(['3 days', '7 days', '14 days', 'Until I end it']);
  });
});

describe('the day around a pause, as the store runs it', () => {
  const settings: PlanSettings = { ...S, minutes: 45 };
  const light = pauseMinutes(45);
  const make = () => spread(21, 30, 0.9, 12);
  const paused = (from = TODAY, days: number | null = 7): Agenda => ({ ...NO_AGENDA, pause: startPause(undefined, from, days)! });
  /** Recites every pending task solid at `time`, as the store does. */
  function recite(snapshot: Snapshot, agenda: Agenda, plan: Task[], time = NOW) {
    const out = plan.map((task) => {
      if (task.done) return task;
      const done = applyRecitation({ snapshot, task, rating: 'solid', time, startedAt: 0, day: dayKey(time), settings, log: [] });
      snapshot = done.after;
      agenda = withRecitation(agenda, done);
      return done.doneTask;
    });
    return { snapshot, agenda, plan: out };
  }

  test('set before anything is recited: today is rebuilt small; ended, it is the usual day again', () => {
    const snapshot = make();
    const usual = buildPlan(snapshot, settings, NOW);
    expect(usual.some((t) => t.kind === 'new')).toBe(true);
    const lighter = rebuildPlan(snapshot, settings, NOW, usual, paused());
    expect(lighter).toEqual(buildPlan(snapshot, settings, NOW, paused()));
    expect(lighter.some((t) => t.kind === 'new')).toBe(false);
    expect(minutesOf(lighter)).toBeLessThanOrEqual(light + 1e-6);
    const ended: Agenda = { ...NO_AGENDA, pause: endPause(paused().pause, TODAY)! };
    expect(rebuildPlan(snapshot, settings, NOW, lighter, ended)).toEqual(usual);
  });

  test('set after the day is recited: what was recited stays, and nothing more is asked', () => {
    const snapshot = make();
    const done = recite(snapshot, NO_AGENDA, buildPlan(snapshot, settings, NOW));
    const after = rebuildPlan(done.snapshot, settings, NOW, done.plan, { ...done.agenda, pause: paused().pause });
    expect(after).toEqual(done.plan);
    // Set with one task recited: the rest is cut to what a lighter day has left, never below what is done.
    const first = buildPlan(snapshot, settings, NOW);
    const one = recite(snapshot, NO_AGENDA, first.slice(0, 1));
    const rest = rebuildPlan(one.snapshot, settings, NOW, [...one.plan, ...first.slice(1)], { ...one.agenda, pause: paused().pause });
    expect(rest.filter((t) => t.done)).toEqual(one.plan);
    expect(rest.some((t) => !t.done && t.kind === 'new')).toBe(false);
    expect(minutesOf(rest.filter((t) => !t.done))).toBeLessThanOrEqual(Math.max(0, light - minutesOf(one.plan)) + 1e-6);
  });

  test('"Do more" on a lighter day: review sized as a lighter day, and new lines only when asked for', () => {
    const snapshot = make();
    const agenda = paused();
    const done = recite(snapshot, agenda, buildPlan(snapshot, settings, NOW, agenda));
    expect(done.plan.length).toBeGreaterThan(0);
    const choices = extraChoices(done.snapshot, settings, NOW, done.plan, done.agenda);
    // The lighter day itself plans no new lines, but memorizing is never refused when asked for.
    expect(done.plan.some((t) => t.kind === 'new')).toBe(false);
    expect(choices.new?.kind).toBe('new');
    expect(choices.review).not.toBeNull();
    expect(choices.review!.minutes ?? 0).toBeLessThanOrEqual(light + 1e-6);
    // The same day without the pause offers new lines too.
    const plain = recite(snapshot, NO_AGENDA, buildPlan(snapshot, settings, NOW));
    expect(extraChoices(plain.snapshot, settings, NOW, plain.plan, plain.agenda).new).not.toBeNull();
  });

  test('"Today only" is never offered on a lighter day, and one set earlier is taken back so the day is not left empty', () => {
    const snapshot = make();
    const usual = buildPlan(snapshot, settings, NOW);
    const only = setTodayOnly(NO_AGENDA, usual, 'new', NOW)!;
    // Left as it is, "Only new lines" on a day with no new lines keeps old review out too.
    const kept = rebuildPlan(snapshot, settings, NOW, only.plan, { ...only.agenda, pause: paused().pause });
    expect(kept.some((t) => t.kind === 'old' || t.kind === 'new')).toBe(false);
    // What the store does: the choice is cleared, then the pause set.
    const cleared: Agenda = { ...clearTodayOnly(only.agenda, NOW)!, pause: paused().pause };
    const lighter = rebuildPlan(snapshot, settings, NOW, only.plan, cleared);
    expect(lighter.some((t) => t.kind === 'old')).toBe(true);
    expect(lighter).toEqual(buildPlan(snapshot, settings, NOW, paused()));
    expect(todayOnlyOffered(cleared, lighter, NOW)).toBe(false);
  });

  test('the week ahead: each lighter day is marked and small, and the day after is the usual one', () => {
    const snapshot = make();
    const agenda = paused(TODAY, 3);
    const days = forecast(snapshot, settings, NOW, buildPlan(snapshot, settings, NOW, agenda), 6, agenda);
    expect(days.map((d) => d.lighter === true)).toEqual([true, true, true, false, false, false]);
    for (const d of days.slice(0, 3)) {
      expect(d.tasks.some((t) => t.kind === 'new')).toBe(false);
      if (!d.tasks.some((t) => t.longAyah)) expect(d.minutes).toBeLessThanOrEqual(light + 1e-6);
    }
    expect(days[3].minutes).toBeGreaterThan(light);
    // Without a pause no day is marked.
    expect(forecast(snapshot, settings, NOW, buildPlan(snapshot, settings, NOW), 3).some((d) => d.lighter)).toBe(false);
  });

  test('past periods are kept for good: years on, the best streak still holds over the paused week', () => {
    const agenda = paused(TODAY, 7);
    const later = noonOf(shiftDay(TODAY, 1200));
    const settled = settleAgenda(agenda, emptySnapshot(), S, later);
    expect(settled.agenda.pause).toEqual(agenda.pause);
    expect(readAgenda(null, null, null, null, null, null, agendaRows(NO_AGENDA, settled.agenda).find((r) => r.key === 'pause')!.value).pause).toEqual(agenda.pause);
    const recited = new Set([shiftDay(TODAY, -2), shiftDay(TODAY, -1), shiftDay(TODAY, 7), shiftDay(TODAY, 8)]);
    expect(longestStreak(recited, ALL, pausedDays(settled.agenda.pause))).toBe(4);
    expect(longestStreak(recited, ALL)).toBe(2);
  });
});
