import type { LogRow } from '@/lib/db';
import { dayKey, shiftDay, weekdayOf } from '@/lib/strength';

export type Span = 'week' | 'month' | 'all';
/** A stretch of days, by day key, inclusive. `label` names it for a header. */
export type Period = { start: string; end: string; label: string };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The week (Sunday first) or month containing `key`, or everything. */
export function periodOf(span: Span, key: string): Period {
  if (span === 'all') return { start: '0000-01-01', end: '9999-12-31', label: 'All time' };
  if (span === 'week') {
    const start = shiftDay(key, -weekdayOf(key));
    const end = shiftDay(start, 6);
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
