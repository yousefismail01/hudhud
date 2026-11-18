/**
 * The attendance-aware estimate against what really happens: a reciter who
 * recites 4 of their 7 active days, run day by day as the store runs the plan
 * (`simulate`) for 120 days. The estimate made on day 30 (from the 30 days'
 * recited days, `attendanceOf`) of how much more is memorized by day 120 must
 * land much closer to the simulated amount than the every-day estimate did.
 */
import { attendanceOf } from '@/lib/attendance';
import { overview } from '@/lib/overview';
import { DEFAULT_SETTINGS, EVERY_DAY, projectCurve, type PlanSettings } from '@/lib/plan';
import { type Snapshot } from '@/lib/snapshot';
import { DAY_MS } from '@/lib/strength';
import { NOW, snapshotOf } from '@/lib/testing';
import { simulate, spread } from '@/lib/testing-sim';

/** The projected amount `weeks` from now, between the weekly figures. */
const at = (trace: number[], weeks: number) => {
  const w = Math.min(trace.length - 1, Math.floor(weeks));
  const next = trace[Math.min(trace.length - 1, w + 1)];
  return trace[w] + (next - trace[w]) * (weeks - w);
};

const FOUR_OF_SEVEN = (i: number) => [0, 2, 4, 5].includes(i % 7);

function run(start: Snapshot, minutes: number) {
  const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes };
  const recited = new Set<string>();
  const first = simulate({ start, settings, days: 30, pattern: 'mixed', attend: FOUR_OF_SEVEN, onRecited: (k) => recited.add(k) });
  const t30 = NOW + 30 * DAY_MS;
  const attendance = attendanceOf(recited, settings.days, t30);
  const before = overview(first.snapshot, t30).pages;
  const old = projectCurve(first.snapshot, settings, t30, first.agenda, EVERY_DAY).pages;
  const aware = projectCurve(first.snapshot, settings, t30, first.agenda, { attendance: attendance.share, rate: 1 }).pages;
  const rest = simulate({ start: first.snapshot, agenda: first.agenda, settings, days: 90, pattern: 'mixed', now: t30, attend: (i) => FOUR_OF_SEVEN(i + 30) });
  const actual = overview(rest.snapshot, t30 + 90 * DAY_MS).pages - before;
  const weeks = 90 / 7;
  return { attendance, actual, old: at(old, weeks) - old[0], aware: at(aware, weeks) - aware[0] };
}

describe('the estimate at real attendance (4 of 7 days, 120 days)', () => {
  const cases: [string, Snapshot, number][] = [
    ['a beginner, 20 min', snapshotOf([]), 20],
    ['5 juz, 30 min', spread(26, 30, 0.9, 20), 30],
    ['10 juz, 40 min', spread(21, 30, 0.9, 25), 40],
  ];
  it.each(cases)('%s: day 30’s estimate of days 30–120 lands much closer', (name, start, minutes) => {
    const r = run(start, minutes);
    // 16 of the 28 days counted were recited (4 of 7).
    expect(r.attendance.recited / r.attendance.days).toBeCloseTo(4 / 7, 5);
    const oldError = Math.abs(r.old - r.actual);
    const awareError = Math.abs(r.aware - r.actual);
    // Reported in the commit: pages (15-line units) gained over the 90 days.
    console.log(`${name}: actual ${r.actual.toFixed(1)} · every-day estimate ${r.old.toFixed(1)} · attendance-aware ${r.aware.toFixed(1)}`);
    expect(awareError).toBeLessThan(oldError / 2);
    // It still errs on the side it always did (the plan's own catch-up costs more than the projection assumes): the self-check's work.
    expect(r.aware).toBeLessThan(r.old);
  });
});
