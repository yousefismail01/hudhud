/**
 * Lighter days (lib/pause): the rule, the plan on a paused day and on the way
 * back, and the streak passing over paused days without counting them, with
 * the freezes' settlement still idempotent and path-independent.
 */
import { agendaRows, readAgenda, settleAgenda } from '@/lib/agenda';
import { awayOf } from '@/lib/away';
import { type FreezeState, MAX_FREEZES, NO_FREEZES, settleFreezes, settleRecitation, type Settled } from '@/lib/freeze';
import { longestStreak, streakFor } from '@/lib/game';
import {
  backFromPause,
  endPause,
  NO_PAUSE,
  type Pause,
  PAUSE_MAX_DAYS,
  pausedDays,
  pausedOn,
  pauseMinutes,
  pauseText,
  pauseView,
  readPause,
  startPause,
} from '@/lib/pause';
import { type Agenda, buildPlan, DEFAULT_SETTINGS, FLOOR_RECENT_DAYS, NO_AGENDA, passageOutlook, type PlanSettings, planStatus, type Task } from '@/lib/plan';
import { planReminders } from '@/lib/reminders';
import { emptySnapshot, type Snapshot } from '@/lib/snapshot';
import { calendarDaysBetween, dayKey, shiftDay } from '@/lib/strength';
import { NOW } from '@/lib/testing';
import { noonOf, simulate, spread } from '@/lib/testing-sim';

const S = DEFAULT_SETTINGS;
const TODAY = dayKey(NOW);
const ALL = [true, true, true, true, true, true, true];
const minutesOf = (tasks: Task[]) => tasks.reduce((sum, t) => sum + (t.minutes ?? 0), 0);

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

  test('each paused day is small: no new lines, the floor’s recent review, within the lighter minutes', () => {
    const r = runWithPause(make(), settings, at + 12, at, true);
    const paused = r.plans.filter((p) => p.paused);
    expect(paused.map((p) => p.day)).toEqual(Array.from({ length: 7 }, (_, i) => at + i));
    for (const p of paused) {
      expect([p.day, p.plan.some((t) => t.kind === 'new')]).toEqual([p.day, false]);
      // Review never runs over the day; one ayah too long to divide is the only excess (flagged).
      if (!p.plan.some((t) => t.longAyah)) expect([p.day, minutesOf(p.plan) <= light + 1e-6]).toEqual([p.day, true]);
      expect(minutesOf(p.plan)).toBeLessThan(settings.minutes * 0.75);
      const recent = p.plan.find((t) => t.kind === 'recent');
      for (const range of recent?.ranges ?? []) {
        for (let id = range.start; id <= range.end; id++) expect(calendarDaysBetween(p.before.memorizedAt[id], p.time)).toBeLessThanOrEqual(FLOOR_RECENT_DAYS);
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
    // It begins with the material that waited longest, as the usual day does.
    expect(old.ranges[0].start).toBe(usual.find((t) => t.kind === 'old')!.ranges[0].start);
  });

  test('reminders: the daily one is worded for the lighter day, and there is no streak reminder for it', () => {
    const paused = pausedDays(startPause(undefined, shiftDay(TODAY, 1), 3)!);
    const base = { now: NOW, days: ALL, time: { part: 'evening' as const, minutes: 18 * 60 }, reminders: { on: true, streak: true }, today: [], recitedToday: true, streak: 9, minutes: 45 };
    const plain = planReminders(base);
    const light = planReminders({ ...base, paused: (day: string) => paused.has(day), lighterMinutes: pauseMinutes(45) });
    const tomorrow = shiftDay(TODAY, 1);
    expect(plain.some((r) => r.id === `reminder:streak:${tomorrow}`)).toBe(true);
    expect(light.some((r) => r.id === `reminder:streak:${tomorrow}`)).toBe(false);
    expect(light.find((r) => r.id === `reminder:daily:${tomorrow}`)).toMatchObject({ title: 'A lighter day', body: 'A lighter day · 15 min' });
    expect(light.find((r) => r.id === `reminder:daily:${shiftDay(TODAY, 4)}`)).toMatchObject({ title: 'Time to recite', body: 'Your plan is ready · 45 min' });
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
