/**
 * The estimate checks itself. Once a week the store records what the
 * projection said (`EstimateRecord`): the day, sections kept, how much is
 * memorized in 15-line units (`pages`, the projection's own unit: sections
 * come in whole steps, too coarse for four weeks), how much it projected four
 * weeks on (`inFour`), the finish it gave, and the rate it projected at. Four
 * weeks later the record taken then says what really came of it.
 *
 * - **Bias**: each matured pair (a record and the one taken 26–35 days after)
 *   gives the rate that would have been right: the rate used × actual gain /
 *   projected gain (new work's gain is in proportion to its rate). The bias is
 *   the geometric mean of the newest MATURED_USED of them, shrunk towards 1 by
 *   how many there are (n / (n + SHRINK)), and held to BIAS_MIN–BIAS_MAX: it
 *   corrects the estimate gently and never runs away. It multiplies the rate in
 *   the projection (lib/attendance `outlookOf`), never the day's plan.
 * - **Last month**: the newest matured pair in words ("Last month's estimate
 *   was 6 days early": the amount it promised by now was reached, or will be
 *   at the pace really kept, 6 days later).
 *
 * Saved as JSON in the `estimates` setting (no schema change; in the backup,
 * as every setting not the phone's own). Read tolerantly: anything damaged is
 * dropped, never thrown on.
 */
import { parseJson } from '@/lib/json';
import { calendarDaysBetween, dayKey, shiftDay } from '@/lib/strength';

export const ESTIMATES_KEY = 'estimates';
/** Records kept: enough for a few matured pairs. */
const KEEP = 12;
/** A record is taken at most this often. */
export const RECORD_EVERY_DAYS = 7;
/** A pair is compared at about four weeks: the later record must be this many days after. */
const MATURE_MIN = 26;
const MATURE_MAX = 35;
/** Below this projected gain (15-line units) a month says nothing about the rate. */
const MIN_GAIN = 0.5;
const MATURED_USED = 3;
const SHRINK = 2;
export const BIAS_MIN = 0.7;
export const BIAS_MAX = 1.3;

export type EstimateRecord = {
  day: string;
  sections: number;
  /** Memorized, in 15-line units. */
  pages: number;
  /** What the projection said `pages` would be four weeks on. */
  inFour: number;
  /** The projected finish day, or null (never at that budget, or nothing left). */
  finish: string | null;
  /** The bias the projection used then (its `rate`; attendance is measured apart): what a pair corrects. */
  rate: number;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function readEstimates(text: string | null | undefined): EstimateRecord[] {
  const raw = parseJson<unknown>(text ?? null, null);
  const out: EstimateRecord[] = [];
  for (const v of Array.isArray(raw) ? raw : []) {
    if (!v || typeof v !== 'object') continue;
    const r = v as Partial<EstimateRecord>;
    if (typeof r.day !== 'string' || !DAY.test(r.day) || !num(r.sections) || !num(r.pages) || !num(r.inFour) || !num(r.rate) || r.rate <= 0) continue;
    const finish = typeof r.finish === 'string' && DAY.test(r.finish) ? r.finish : null;
    out.push({ day: r.day, sections: Math.max(0, Math.round(r.sections)), pages: Math.max(0, r.pages), inFour: Math.max(0, r.inFour), finish, rate: r.rate });
  }
  out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  // One a day at most: the last read for a day wins.
  const byDay = new Map(out.map((r) => [r.day, r]));
  return [...byDay.values()].slice(-KEEP);
}

/** True when a record is due today: none yet, or the last RECORD_EVERY_DAYS or more days ago. */
export function recordDue(records: EstimateRecord[], today: string): boolean {
  const last = records[records.length - 1];
  return !last || (last.day < today && last.day <= shiftDay(today, -RECORD_EVERY_DAYS));
}

/** The records with `record` added (the oldest dropped past KEEP). */
export function withRecord(records: EstimateRecord[], record: EstimateRecord): EstimateRecord[] {
  return readEstimates(JSON.stringify([...records.filter((r) => r.day !== record.day), record]));
}

type Pair = { then: EstimateRecord; later: EstimateRecord; days: number; projected: number; actual: number };

/** Each record with the one taken about four weeks after it (the nearest to 28 days), oldest first. */
function pairs(records: EstimateRecord[]): Pair[] {
  const out: Pair[] = [];
  for (const then of records) {
    let best: EstimateRecord | null = null;
    let bestOff = Infinity;
    for (const later of records) {
      const days = daysApart(then.day, later.day);
      if (days < MATURE_MIN || days > MATURE_MAX) continue;
      if (Math.abs(days - 28) < bestOff) {
        best = later;
        bestOff = Math.abs(days - 28);
      }
    }
    if (!best) continue;
    const days = daysApart(then.day, best.day);
    // The projection's gain over four weeks, scaled to the days that really passed.
    const projected = ((then.inFour - then.pages) * days) / 28;
    out.push({ then, later: best, days, projected, actual: best.pages - then.pages });
  }
  return out;
}

const noon = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, 12).getTime();
};
const daysApart = (a: string, b: string) => calendarDaysBetween(noon(a), noon(b));

/** The rate correction the records support: 1 with none matured, else within BIAS_MIN–BIAS_MAX. */
export function biasOf(records: EstimateRecord[]): number {
  const usable = pairs(records).filter((p) => p.projected >= MIN_GAIN);
  const used = usable.slice(-MATURED_USED);
  if (!used.length) return 1;
  const logs = used.map((p) => Math.log(clamp((p.then.rate * Math.max(0, p.actual)) / p.projected)));
  const mean = logs.reduce((s, v) => s + v, 0) / logs.length;
  const shrink = used.length / (used.length + SHRINK);
  return Math.round(clamp(Math.exp(mean * shrink)) * 1000) / 1000;
}

const clamp = (n: number) => Math.min(BIAS_MAX, Math.max(BIAS_MIN, n));

/**
 * How the newest matured estimate did: days early (positive: it promised
 * sooner than came) or late (negative), or null when there is none to judge
 * or nothing was projected. `days` is null when nothing was gained at all.
 */
export type LastMonth = { days: number | null; checkedOn: string };

export function lastMonth(records: EstimateRecord[]): LastMonth | null {
  const usable = pairs(records).filter((p) => p.projected >= MIN_GAIN);
  const p = usable[usable.length - 1];
  if (!p) return null;
  if (p.actual <= 0) return { days: null, checkedOn: p.later.day };
  // At the pace really kept, the promised amount took (or will take) this many days, not `p.days`.
  const took = (p.days * p.projected) / p.actual;
  return { days: Math.max(-99, Math.min(99, Math.round(took - p.days))), checkedOn: p.later.day };
}

/** "Last month's estimate was 6 days early" / "… 3 days late" / "… on time" / "… early: nothing new was kept". */
export function lastMonthLine(month: LastMonth): string {
  if (month.days === null) return 'Last month’s estimate was early: nothing new was kept';
  const n = Math.abs(month.days);
  if (n < 2) return 'Last month’s estimate was on time';
  return `Last month’s estimate was ${n} days ${month.days > 0 ? 'early' : 'late'}`;
}

/** Today's record, from the projection's weekly amounts (`trace`, from now). */
export function recordOf(now: number, sections: number, pages: number, trace: number[], finishAt: number | null, rate: number): EstimateRecord {
  const four = trace.length > 4 ? trace[4] : trace[trace.length - 1] ?? trace[0] ?? 0;
  const gain = trace.length ? four - trace[0] : 0;
  return { day: dayKey(now), sections, pages, inFour: pages + Math.max(0, gain), finish: finishAt === null ? null : dayKey(finishAt), rate };
}
