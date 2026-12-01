/**
 * How a projected date is said: a window, not a false-precise day (lib/plan
 * `finishWindow`). Weeks when it is near, months when far, years when very far;
 * one date only when the window is narrow. Pure; tests beside it.
 */
import type { Window } from '@/lib/plan';
import { DAY_MS } from '@/lib/strength';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = MONTHS.map((m) => m.slice(0, 3));

/** Within this many days the window is said in weeks. */
const WEEKS_UNDER_DAYS = 56;
/** A window at most this wide, under NARROW_WITHIN_DAYS away, is said as one date. */
const NARROW_DAYS = 10;
const NARROW_WITHIN_DAYS = 120;
/** Wider than this many months, the window is said in years. */
const YEARS_FROM_MONTHS = 18;
/** "At your recent pace · Every day" is said only when the two are at least this far apart. */
const CONTRAST_DAYS = 21;

const daysFrom = (now: number, at: number) => Math.max(0, Math.round((at - now) / DAY_MS));
const monthIndex = (at: number) => {
  const d = new Date(at);
  return d.getFullYear() * 12 + d.getMonth();
};
const monthYear = (at: number) => `${MONTHS[new Date(at).getMonth()]} ${new Date(at).getFullYear()}`;
const dayMonth = (at: number) => `${new Date(at).getDate()} ${SHORT[new Date(at).getMonth()]}`;

function weeksWord(days: number): string {
  const w = Math.max(1, Math.round(days / 7));
  return w === 1 ? '1 week' : `${w} weeks`;
}

/** One moment, short: "4 weeks", "May 2027", "2029". For "At your recent pace: May 2027". */
export function momentWord(at: number, now: number): string {
  const days = daysFrom(now, at);
  if (days < WEEKS_UNDER_DAYS) return days < 4 ? 'this week' : weeksWord(days);
  return monthYear(at);
}

/**
 * The window in words: "In 3–5 weeks", "Around 12 Mar", "Around May 2027",
 * "Around March–May 2027", "Around Dec 2027–Feb 2028", "Around 2029–2031",
 * "May 2027 or later" (the slower end never arrives at this budget). Null when
 * there is no point estimate (never at this budget): the caller says so.
 */
export function windowWords(w: Window, now: number): string | null {
  if (w.point === null) return null;
  const early = w.early ?? w.point;
  if (w.late === null) return `${momentWord(early, now) === 'this week' ? 'This week' : capital(momentWord(early, now))} or later`;
  const late = w.late;
  const dEarly = daysFrom(now, early);
  const dLate = daysFrom(now, late);
  const dPoint = daysFrom(now, w.point);
  if (late - early <= NARROW_DAYS * DAY_MS && dPoint < NARROW_WITHIN_DAYS) return `Around ${dayMonth(w.point)}`;
  if (dPoint < WEEKS_UNDER_DAYS) {
    const a = Math.max(1, Math.round(dEarly / 7));
    const b = Math.max(a, Math.round(dLate / 7));
    return a === b ? `In about ${weeksWord(dPoint)}` : `In ${a}–${b} weeks`;
  }
  const mEarly = monthIndex(early);
  const mLate = monthIndex(late);
  if (mLate - mEarly > YEARS_FROM_MONTHS) {
    const yEarly = new Date(early).getFullYear();
    const yLate = new Date(late).getFullYear();
    return yEarly === yLate ? `Around ${yEarly}` : `Around ${yEarly}–${yLate}`;
  }
  if (mEarly === mLate) return `Around ${monthYear(early)}`;
  const yEarly = new Date(early).getFullYear();
  const yLate = new Date(late).getFullYear();
  if (yEarly === yLate) return `Around ${MONTHS[new Date(early).getMonth()]}–${MONTHS[new Date(late).getMonth()]} ${yLate}`;
  return `Around ${SHORT[new Date(early).getMonth()]} ${yEarly}–${SHORT[new Date(late).getMonth()]} ${yLate}`;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * "At your recent pace: May 2027 · Every day: March 2027", only when reciting
 * every active day would land meaningfully sooner (CONTRAST_DAYS and a
 * different word); else null.
 */
export function contrastLine(w: Window, now: number): string | null {
  if (w.point === null || w.everyDay === null) return null;
  if (w.point - w.everyDay < CONTRAST_DAYS * DAY_MS) return null;
  const recent = momentWord(w.point, now);
  const every = momentWord(w.everyDay, now);
  if (recent === every) return null;
  return `At your recent pace: ${recent}. Reciting every day: ${every}.`;
}

/** Said beside an estimate that rests on less than a couple of weeks of history (lib/shown `estimateFirm`). */
export const FIRMS_UP = 'Estimate firms up after a couple of weeks';

/**
 * What an estimate rests on, for the ⓘ beside it (Your plan): attendance lately,
 * then how last month's estimate did (lib/selfcheck), each one short line.
 */
export function aboutLines(attendance: { days: number; recited: number; firm: boolean }, month: string | null): string[] {
  const lines: string[] = [];
  if (attendance.days === 0) lines.push('It assumes every active day for now.');
  else lines.push(`You recited ${attendance.recited} of your last ${attendance.days} active days.`);
  if (!attendance.firm) lines.push(`${FIRMS_UP}.`);
  lines.push(month ? `${month}.` : 'It checks itself after four weeks.');
  return lines;
}

/**
 * The Week ahead's workload line, from `reviewOutlook`: whether review alone stays inside the day's minutes
 * over the coming year while new lines are learned, and if not, from about when it would not. Null when
 * there is nothing to say (nothing being learned, so review is what it is today).
 */
export function workloadLine(outlook: { weeks: readonly number[]; strainWeek: number | null }, minutes: number, now: number): string | null {
  if (!outlook.weeks.length) return null;
  if (outlook.strainWeek === 0) return `Review alone already needs more than ${minutes} min a day.`;
  if (outlook.strainWeek !== null) {
    const when = momentWord(now + outlook.strainWeek * 7 * DAY_MS, now);
    return `${/week/.test(when) ? `In about ${when}` : `From ${when}`}, review alone may need more than ${minutes} min a day.`;
  }
  return outlook.weeks.length >= 52 ? `Review stays within your ${minutes} min for the next year.` : `Review stays within your ${minutes} min while you learn.`;
}
