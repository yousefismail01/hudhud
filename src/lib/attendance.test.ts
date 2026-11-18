import { ATTENDANCE_FIRM_DAYS, ATTENDANCE_MIN, attendanceOf, newOutlook, outlookOf, paceSpread } from '@/lib/attendance';
import { NO_PACE, type PaceState } from '@/lib/pace';
import { dayKey, shiftDay } from '@/lib/strength';
import { NOW } from '@/lib/testing';

const EVERY = [true, true, true, true, true, true, true];
const TODAY = dayKey(NOW);
/** The last `n` days before today, as recited days. */
const lastDays = (n: number, keep: (back: number) => boolean = () => true) => {
  const out = new Set<string>();
  for (let back = 1; back <= n; back++) if (keep(back)) out.add(shiftDay(TODAY, -back));
  return out;
};

describe('attendanceOf', () => {
  it('is every day with no history, and not firm', () => {
    expect(attendanceOf(new Set(), EVERY, NOW)).toEqual({ share: 1, days: 0, recited: 0, firm: false });
  });

  it('counts the last 28 days, not today, not days before the first recitation', () => {
    const a = attendanceOf(lastDays(40, (b) => b % 2 === 0), EVERY, NOW);
    expect(a.days).toBe(28);
    expect(a.recited).toBe(14);
    expect(a.share).toBeCloseTo(0.5);
    expect(a.firm).toBe(true);
    // Today recited changes nothing: it is not over.
    expect(attendanceOf(new Set([...lastDays(40, (b) => b % 2 === 0), TODAY]), EVERY, NOW)).toEqual(a);
    // Began 10 days ago: only those count.
    const late = attendanceOf(lastDays(10), EVERY, NOW);
    expect(late.days).toBe(10);
    expect(late.share).toBe(1);
  });

  it('leaves out rest days and lighter days, and never counts a rest-day recitation above 1', () => {
    const weekdays = [false, true, true, true, true, true, false];
    const all = lastDays(28);
    const a = attendanceOf(all, weekdays, NOW);
    expect(a.days).toBe(20);
    expect(a.share).toBe(1);
    const paused = new Set([shiftDay(TODAY, -1), shiftDay(TODAY, -2), shiftDay(TODAY, -3)]);
    const missedThen = new Set([...all].filter((d) => !paused.has(d)));
    const b = attendanceOf(missedThen, EVERY, NOW, paused);
    expect(b.days).toBe(25);
    expect(b.share).toBe(1);
  });

  it('blends towards 1 with little history, as the pace model does', () => {
    // Recited 2 of the last 7: own share 2/7, half weight at 7 of 14 days.
    const first = shiftDay(TODAY, -7);
    const recited = new Set([first, shiftDay(TODAY, -3)]);
    const a = attendanceOf(recited, EVERY, NOW);
    expect(a.days).toBe(7);
    expect(a.share).toBeCloseTo(0.5 * (2 / 7) + 0.5, 6);
    expect(a.firm).toBe(false);
    expect(ATTENDANCE_FIRM_DAYS).toBe(14);
  });

  it('never falls below the floor', () => {
    const one = new Set([shiftDay(TODAY, -28)]);
    expect(attendanceOf(one, EVERY, NOW).share).toBe(ATTENDANCE_MIN);
  });
});

describe('outlookOf', () => {
  it('puts the point between the ends, attendance never above 1', () => {
    for (const share of [0.2, 0.45, 0.7, 0.95, 1]) {
      for (const days of [0, 5, 14, 28]) {
        for (const spread of [0, 0.05, 0.25]) {
          const o = outlookOf({ share, days, recited: Math.round(share * days), firm: days >= 14 }, spread, 1.1);
          const rate = (p: { attendance: number; rate: number }) => p.attendance * p.rate;
          expect(rate(o.early)).toBeGreaterThanOrEqual(rate(o.point) - 1e-9);
          expect(rate(o.late)).toBeLessThanOrEqual(rate(o.point) + 1e-9);
          for (const p of [o.point, o.early, o.late]) expect(p.attendance).toBeLessThanOrEqual(1);
          expect(o.point.rate).toBe(1.1);
        }
      }
    }
  });

  it('is wider with less history', () => {
    const width = (days: number) => {
      const o = outlookOf({ share: 0.7, days, recited: Math.round(0.7 * days), firm: days >= 14 }, 0.1);
      return o.early.attendance * o.early.rate - o.late.attendance * o.late.rate;
    };
    expect(width(3)).toBeGreaterThan(width(28));
  });

  it('starts a new reciter at every day, with a window from the priors', () => {
    const o = newOutlook();
    expect(o.point).toEqual({ attendance: 1, rate: 1 });
    expect(o.firm).toBe(false);
    expect(o.late.attendance * o.late.rate).toBeLessThan(0.85);
    expect(o.early.rate).toBeGreaterThan(1);
  });
});

describe('paceSpread', () => {
  const sample = (ratio: number, at: number) => ({ kind: 'fresh' as const, lines: 2, seconds: Math.round(ratio * 8 * 60), assumed: 8, rating: 'solid' as const, at });
  it('is the prior without samples, and narrows as steady samples come', () => {
    expect(paceSpread(NO_PACE)).toBe(0.25);
    const steady: PaceState = { prior: NO_PACE.prior, samples: Array.from({ length: 12 }, (_, i) => sample(1 + (i % 2) * 0.05, i + 1)) };
    expect(paceSpread(steady)).toBeLessThan(0.1);
    const wild: PaceState = { prior: NO_PACE.prior, samples: Array.from({ length: 12 }, (_, i) => sample(i % 2 ? 2 : 0.5, i + 1)) };
    expect(paceSpread(wild)).toBeGreaterThan(paceSpread(steady));
  });
});
