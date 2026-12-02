import type { LogRow } from '@/lib/db';
import { weekEndOf, weekStartOf } from '@/lib/calendar';
import { dayKey, shiftDay } from '@/lib/strength';

export type Span = 'week' | 'month' | 'all';
/** A stretch of days, by day key, inclusive. `label` names it for a header. */
export type Period = { start: string; end: string; label: string };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The week (Monday to Sunday, lib/calendar) or month containing `key`, or everything. */
export function periodOf(span: Span, key: string): Period {
  if (span === 'all') return { start: '0000-01-01', end: '9999-12-31', label: 'All time' };
  if (span === 'week') {
    const start = weekStartOf(key);
    const end = weekEndOf(key);
    const short = (k: string) => `${MONTHS[Number(k.slice(5, 7)) - 1].slice(0, 3)} ${Number(k.slice(8))}`;
    return { start, end, label: `${short(start)} – ${short(end)}` };
  }
  const [year, month] = key.split('-').map(Number);
  const last = dayKey(new Date(year, month, 0, 12).getTime());
  return { start: `${key.slice(0, 8)}01`, end: last, label: MONTHS[month - 1] };
}

/** The same span one step earlier or later. */
export function stepPeriod(span: Span, key: string, by: -1 | 1): string {
  if (span === 'week') return shiftDay(key, 7 * by);
  if (span === 'month') {
    const [year, month] = key.split('-').map(Number);
    return dayKey(new Date(year, month - 1 + by, 1, 12).getTime());
  }
  return key;
}

export function rowsIn(log: LogRow[], period: Period): LogRow[] {
  return log.filter((row) => row.day >= period.start && row.day <= period.end);
}

/** How many rows fall under each value of a field, largest first. */
export function countBy(rows: LogRow[], field: 'kind' | 'rating'): { key: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row[field], (counts.get(row[field]) ?? 0) + 1);
  return [...counts].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count);
}

/** A `day` or `week` link parameter as a day key, only when it is a real calendar day (YYYY-MM-DD); anything else is ignored. */
export function realDay(value: string | string[] | undefined): string | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d, 12);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? value : undefined;
}
