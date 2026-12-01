/**
 * How the reciter really goes, for the estimates (finish dates, goals' landing
 * days, the minutes a target needs) and, through the share alone, the day's
 * plan: the store sets `Agenda.attendance` to `share` as it plans the day, and
 * lib/plan `scheduleOf` finds the cycle for the days really recited (audit M2).
 * The window and the self-check's bias stay with the estimates.
 *
 * Attendance is the share of active days actually recited over the last
 * ATTENDANCE_WINDOW_DAYS (28) calendar days, today left out (it is not over).
 * Rest days are not counted (a recitation on one is a bonus, never a share above
 * 1), nor lighter days (lib/pause: the reciter said the day would be small), nor
 * days before the first recitation (nobody can miss a day before they began).
 * A frozen day is a missed day here: the freeze keeps the streak, but nothing was
 * recited. With little history the share is blended towards 1 the way the pace
 * model blends towards its prior (lib/pace): `n / ATTENDANCE_FIRM_DAYS` of the
 * reciter's own share, the rest "every day", so a first missed day does not
 * halve the estimate. From ATTENDANCE_FIRM_DAYS (14) counted days it is the
 * reciter's own figure, and the estimate is said to be firm (lib/shown).
 *
 * The window (`outlookOf`): about the 20th and 80th percentile of the rate new
 * work is learned at, from two uncertainties taken as independent in log space:
 * attendance (the binomial spread of the share over the days counted, widened
 * while there are few) and pace (the spread of the timed new-line samples,
 * lib/pace, or a prior spread while there are few). The point estimate also
 * carries the self-check's bias (lib/selfcheck). Three projections in all: the
 * point and the two ends, never a Monte Carlo.
 */
import type { Outlook, Pace } from '@/lib/plan';
import { type PaceState, SUFFICIENT_SAMPLES } from '@/lib/pace';
import { dayKey, shiftDay } from '@/lib/strength';

/** Calendar days looked back over. Four weeks: long enough to hold a habit, short enough to follow a change. */
export const ATTENDANCE_WINDOW_DAYS = 28;
/** Counted active days from which the share is the reciter's own (and the estimate firm). */
export const ATTENDANCE_FIRM_DAYS = 14;
/**
 * The share never goes below this. Below it the reciter is away rather than
 * missing days, and the plan's answer to an absence is the catch-up on return
 * (lib/away), not a finish date ten times further off.
 */
export const ATTENDANCE_MIN = 0.2;
/** z for the 20th and 80th percentile. */
const Z = 0.84;
/** Spread of the share before there is history (log): every day to about four days in five. */
const PRIOR_ATTENDANCE_SPREAD = 0.2;
/** Even a steady habit drifts: the share's spread is never taken below this. */
const MIN_ATTENDANCE_SPREAD = 0.05;
/** Spread of the new-line pace before it is timed (log): the assumption may be a quarter off either way. */
const PRIOR_PACE_SPREAD = 0.25;
const MIN_PACE_SPREAD = 0.05;

export type Attendance = {
  /** The share the estimates use: blended towards 1 while there is little history, never below ATTENDANCE_MIN. */
  share: number;
  /** Active days counted in the window (0 to 28). */
  days: number;
  /** Of them, recited. */
  recited: number;
  /** Counted days enough that the share is the reciter's own. */
  firm: boolean;
};

const NONE: ReadonlySet<string> = new Set();

/**
 * The share of active days recited lately. `recitedDays`: local days with a
 * recitation of any kind (as the streak reads them); `weekDays`: settings.days;
 * `skip`: lighter days (lib/pause `pausedDays`), left out like rest days.
 */
export function attendanceOf(recitedDays: ReadonlySet<string>, weekDays: boolean[], now: number, skip: ReadonlySet<string> = NONE): Attendance {
  const today = dayKey(now);
  let first: string | null = null;
  for (const d of recitedDays) if (d < today && (first === null || d < first)) first = d;
  let days = 0;
  let recited = 0;
  if (first !== null) {
    for (let back = 1; back <= ATTENDANCE_WINDOW_DAYS; back++) {
      const day = shiftDay(today, -back);
      if (day < first) break;
      if (skip.has(day) || !isActive(weekDays, day)) continue;
      days++;
      if (recitedDays.has(day)) recited++;
    }
  }
  const c = Math.min(1, days / ATTENDANCE_FIRM_DAYS);
  const own = days ? recited / days : 1;
  const share = Math.max(ATTENDANCE_MIN, c * own + (1 - c));
  return { share, days, recited, firm: days >= ATTENDANCE_FIRM_DAYS };
}

function isActive(weekDays: boolean[], day: string): boolean {
  const [y, m, d] = day.split('-').map(Number);
  return weekDays[new Date(y, m - 1, d, 12).getDay()] !== false;
}

/** Spread (log) of the share: binomial over the days counted, the prior's while they are few. */
function attendanceSpread(a: Attendance): number {
  const c = Math.min(1, a.days / ATTENDANCE_FIRM_DAYS);
  const p = a.share;
  const binomial = a.days ? Math.sqrt((p * (1 - p)) / a.days) / p : 0;
  return c * Math.max(MIN_ATTENDANCE_SPREAD, binomial) + (1 - c) * PRIOR_ATTENDANCE_SPREAD;
}

/** Spread (log) of the new-line pace: the timed new and relearned lines' own spread over √n, the prior's while they are few. */
export function paceSpread(pace: PaceState): number {
  const logs = pace.samples.filter((s) => (s.kind === 'fresh' || s.kind === 'relearn') && s.rating !== 'weak').map((s) => Math.log(s.seconds / 60 / s.assumed));
  const n = logs.length;
  const c = Math.min(1, n / SUFFICIENT_SAMPLES);
  if (n < 2) return PRIOR_PACE_SPREAD;
  const mean = logs.reduce((s, v) => s + v, 0) / n;
  const sd = Math.sqrt(logs.reduce((s, v) => s + (v - mean) * (v - mean), 0) / (n - 1));
  return c * Math.max(MIN_PACE_SPREAD, sd / Math.sqrt(n)) + (1 - c) * PRIOR_PACE_SPREAD;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * The estimates' inputs: the likely pace (attendance, and the self-check's
 * `bias` on the rate) and a faster and a slower one. The ±0.84σ of the log
 * rate is shared between attendance and pace by their variances, so the two
 * ends are one percentile, not two multiplied; attendance is never above 1.
 * Rounded, so a store can keep the same object while nothing moved.
 */
export function outlookOf(a: Attendance, spreadOfPace: number, bias = 1): Outlook {
  const sa = attendanceSpread(a);
  const sp = spreadOfPace;
  const total = Math.sqrt(sa * sa + sp * sp);
  const point: Pace = { attendance: round3(a.share), rate: round3(bias) };
  if (total <= 0) return { point, early: point, late: point, firm: a.firm };
  const shiftA = (Z * sa * sa) / total;
  const shiftP = (Z * sp * sp) / total;
  const at = (sign: 1 | -1): Pace => ({
    attendance: round3(Math.min(1, Math.max(ATTENDANCE_MIN, a.share * Math.exp(sign * shiftA)))),
    rate: round3(bias * Math.exp(sign * shiftP)),
  });
  return { point, early: at(1), late: at(-1), firm: a.firm };
}

const NO_HISTORY: Attendance = { share: 1, days: 0, recited: 0, firm: false };

/** A reciter with no history yet (setup's summary): every active day, the window from the priors alone. */
export function newOutlook(): Outlook {
  return outlookOf(NO_HISTORY, PRIOR_PACE_SPREAD, 1);
}
