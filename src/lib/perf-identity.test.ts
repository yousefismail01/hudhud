/**
 * Speed-ups may not change a single answer. This test runs the engine's public
 * functions over a spread of reciters (nothing memorized to all thirty juz,
 * every focus and goal, rest days, targets, asides, dated goals, by heart, a
 * day half recited) and compares a fingerprint of each output with the one
 * recorded from the code before any of the performance work (commit d2ab61d):
 * `__fixtures__/perf-identity.json`. A fingerprint is a hash of the output's
 * JSON, so the smallest difference in any task, figure or trace fails it.
 *
 * Re-record only for a deliberate change of behaviour: `WRITE_IDENTITY=1 npm test -- perf-identity`.
 */
import { juzRange, surahRange } from '@/data/quran';
import { addAside } from '@/lib/agenda';
import { extraChoices } from '@/lib/extra';
import { forecast, restingWell, weakSpots } from '@/lib/forecast';
import { addGoal } from '@/lib/goals';
import { markHeart } from '@/lib/heart';
import { draw, PERF_NOW, reciterSnapshot } from '@/lib/perf-fixtures';
import {
  type Agenda,
  buildPlan,
  DEFAULT_SETTINGS,
  explainPlan,
  finishWindow,
  focusOffered,
  NO_AGENDA,
  type Outlook,
  passageOutlook,
  planStatus,
  type PlanSettings,
  projectCurve,
  rebuildPlan,
  sessionNew,
  summarizePlan,
} from '@/lib/plan';
import { type Snapshot, withRows } from '@/lib/snapshot';
import { DAY_MS, dayKey, shiftDay } from '@/lib/strength';
import { whyOf } from '@/lib/why';

const fs = jest.requireActual<{
  readFileSync: (path: string, encoding: 'utf8') => string;
  writeFileSync: (path: string, text: string) => void;
  existsSync: (path: string) => boolean;
}>('fs');
const FILE = `${process.cwd()}/src/lib/__fixtures__/perf-identity.json`;

type Case = { name: string; snapshot: Snapshot; settings: PlanSettings; agenda: Agenda; now: number };

function cases(): Case[] {
  const out: Case[] = [];
  const now = PERF_NOW;
  const today = dayKey(now);
  const juzCounts = [0, 1, 2, 4, 7, 10, 15, 20, 25, 29, 30];
  const minutes = [10, 20, 30, 45, 60, 90];
  const focuses = [undefined, 'new', 'balanced', 'keep'] as const;
  let i = 0;
  for (const juz of juzCounts) {
    const snapshot = reciterSnapshot(juz, now - Math.floor(draw(juz) * 5) * DAY_MS);
    for (const m of minutes) {
      i++;
      const focus = focuses[i % focuses.length];
      const settings: PlanSettings = {
        ...DEFAULT_SETTINGS,
        minutes: m,
        ...(focus ? { focus } : {}),
        direction: i % 3 === 0 ? 'start' : 'end',
        goal: i % 7 === 0 ? 'parts' : i % 11 === 0 ? 'keep' : 'all',
        goalJuz: i % 7 === 0 ? [1, 2, 28] : [],
        days: i % 4 === 0 ? [true, true, true, true, true, false, true] : i % 5 === 0 ? [false, true, true, false, true, true, true] : DEFAULT_SETTINGS.days,
        targetAt: i % 6 === 0 ? new Date(2029, 0, 1).getTime() : 0,
        motives: i % 8 === 0 ? ['weak'] : i % 9 === 0 ? ['steady'] : [],
      };
      let agenda: Agenda = NO_AGENDA;
      if (i % 5 === 1 && juz >= 2) agenda = addAside(agenda, { unit: 'juz', n: 30 }, 'review', 14, snapshot, settings, now - 4 * DAY_MS) ?? agenda;
      if (i % 4 === 2) {
        const goals = addGoal(undefined, { unit: 'surah', n: 18 }, shiftDay(today, 60), snapshot, today);
        const more = goals && addGoal(goals, { unit: 'amount', of: 'juz', count: 2 }, shiftDay(today, 400), snapshot, today);
        if (more) agenda = { ...agenda, goals: more };
      }
      if (i % 3 === 1 && juz >= 1) {
        const heart = markHeart(undefined, { unit: 'surah', n: 112 }, snapshot, now - 40 * DAY_MS);
        if (heart) agenda = { ...agenda, byHeart: heart };
      }
      if (i % 5 === 3) agenda = { ...agenda, walk: juz ? juzRange(31 - Math.max(1, Math.ceil(juz / 2))).start : null };
      out.push({ name: `${juz} juz, ${m} min, #${i}`, snapshot, settings, agenda, now: now + (i % 3) * 3600000 });
    }
  }
  // Three juz with Al-Mulk forgotten (relearning first) and a gap in Juz 28.
  const partial = reciterSnapshot(3);
  const mulk = surahRange(67);
  for (let id = mulk.start; id <= mulk.end; id++) partial.state[id] = 1;
  const gap = juzRange(28).start;
  for (let id = gap; id < gap + 40; id++) partial.state[id] = 0;
  out.push({ name: 'three juz, Al-Mulk forgotten, 25 min', snapshot: partial, settings: { ...DEFAULT_SETTINGS, minutes: 25 }, agenda: NO_AGENDA, now });
  return out;
}

/** 53-bit FNV-1a of a string, as hex: two 32-bit lanes. */
function hash(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x5bd1e995;
  for (let k = 0; k < text.length; k++) {
    const c = text.charCodeAt(k);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0') + `:${text.length}`;
}

const json = (value: unknown) =>
  JSON.stringify(value, (_k, v) => (v instanceof Map ? [...v.entries()] : ArrayBuffer.isView(v) ? Array.from(v as unknown as number[]) : v === undefined ? null : v));

/** A reciter who recites about three days in five, a little slower than assumed: the estimates' own inputs (lib/attendance). */
const LATELY: Outlook = { point: { attendance: 0.6, rate: 0.9 }, early: { attendance: 0.72, rate: 1 }, late: { attendance: 0.5, rate: 0.8 }, firm: true };

function fingerprints(c: Case): Record<string, string> {
  const { snapshot, settings, agenda, now } = c;
  const plan = buildPlan(snapshot, settings, now, agenda);
  const done = plan.map((t, k) => (k === 0 ? { ...t, done: true, rating: 'solid' as const } : t));
  const all = plan.map((t) => ({ ...t, done: true, rating: 'solid' as const }));
  const out: Record<string, unknown> = {
    buildPlan: plan,
    rebuildPlan: rebuildPlan(snapshot, settings, now, done, agenda),
    planStatus: planStatus(snapshot, settings, now, agenda),
    summarizePlan: summarizePlan(snapshot, settings, now, agenda),
    projectCurve: projectCurve(snapshot, settings, now, agenda),
    focusOffered: focusOffered(snapshot, settings, now, agenda),
    forecast8: forecast(snapshot, settings, now, plan, 8, agenda),
    forecast2: forecast(snapshot, settings, now, done, 2, agenda),
    explainPlan: explainPlan(snapshot, settings, now, done, agenda),
    whyOf: done.map((t) => whyOf(t, snapshot, settings, now, done, agenda)),
    extraChoices: extraChoices(snapshot, settings, now, all, agenda),
    passageOutlook: passageOutlook(snapshot, settings, now, agenda),
    sessionNew: sessionNew(snapshot, settings, now, agenda, plan),
    weakSpots: weakSpots(snapshot, settings, now, 5, agenda),
    restingWell: restingWell(snapshot, settings, now, 5, agenda),
    // Recorded when the estimates learned attendance: every key above is unchanged by it.
    planStatusLately: planStatus(snapshot, settings, now, agenda, LATELY),
    finishWindowLately: finishWindow(snapshot, settings, now, agenda, LATELY),
  };
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, hash(json(v))]));
}

describe('the engine answers exactly as before the speed-ups', () => {
  const all = cases();
  const recorded: Record<string, Record<string, string>> = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {};
  const fresh: Record<string, Record<string, string>> = {};

  afterAll(() => {
    if (process.env.WRITE_IDENTITY) {
      fs.writeFileSync(FILE, JSON.stringify(fresh, null, 1) + '\n');
    }
  });

  it.each(all.map((c) => [c.name, c] as const))('%s', (name, c) => {
    fresh[name] = fingerprints(c);
    if (process.env.WRITE_IDENTITY) return;
    expect(fresh[name]).toEqual(recorded[name]);
  });

  it('gives from its memos exactly what it works out afresh', () => {
    for (const c of all.filter((_, k) => k % 3 === 0)) {
      const plan = buildPlan(c.snapshot, c.settings, c.now, c.agenda);
      // Warm: the longest first, then shorter ones read from it; and Why for every card.
      const long = json(forecast(c.snapshot, c.settings, c.now, plan, 8, c.agenda));
      const short = [2, 7, 1].map((n) => json(forecast(c.snapshot, c.settings, c.now, plan, n, c.agenda)));
      const why = plan.map((t) => json(whyOf(t, c.snapshot, c.settings, c.now, plan, c.agenda)));
      const status = json(planStatus(c.snapshot, c.settings, c.now, c.agenda));
      const summary = json(summarizePlan(c.snapshot, c.settings, c.now, c.agenda));
      // Cold: a copy of the snapshot is a new object, so nothing is remembered for it.
      const copy = withRows(c.snapshot, []);
      expect(long).toBe(json(forecast(copy, c.settings, c.now, plan, 8, c.agenda)));
      [2, 7, 1].forEach((n, k) => expect(short[k]).toBe(json(forecast(withRows(c.snapshot, []), c.settings, c.now, plan, n, c.agenda))));
      plan.forEach((t, k) => expect(why[k]).toBe(json(whyOf(t, withRows(c.snapshot, []), c.settings, c.now, plan, c.agenda))));
      expect(status).toBe(json(planStatus(withRows(c.snapshot, []), c.settings, c.now, c.agenda)));
      expect(summary).toBe(json(summarizePlan(withRows(c.snapshot, []), c.settings, c.now, c.agenda)));
    }
  });

  it('covers every case it records', () => {
    if (process.env.WRITE_IDENTITY) return;
    expect(Object.keys(recorded).sort()).toEqual(all.map((c) => c.name).sort());
  });
});
