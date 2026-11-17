/**
 * The day cache in lib/strength answers exactly what the plain conversion does:
 * `dayKey`, `calendarDaysBetween` and `shiftDay` are compared with the code they
 * had before the cache, over many times, around both clock changes of the year
 * (tests run in America/New_York), at the edges of days and in any order.
 */
import { calendarDaysBetween, DAY_MS, dayKey, resetDayCache, shiftDay } from '@/lib/strength';

// The implementations as they were before the cache.
function refDayKey(time: number): string {
  const d = new Date(time);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}
function refNoon(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day, 12);
}
function refBetween(from: number, to: number): number {
  if (!from) return 0;
  return Math.round((refNoon(refDayKey(to)).getTime() - refNoon(refDayKey(from)).getTime()) / DAY_MS);
}
function refShift(key: string, days: number): string {
  const date = refNoon(key);
  date.setDate(date.getDate() + days);
  return refDayKey(date.getTime());
}

/** A fixed pseudo-random sequence. */
function rng(seed: number) {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 2 ** 32;
  };
}

// Times around midnights and the 2026 clock changes (8 March, 1 November), and spread over decades.
function times(): number[] {
  const out: number[] = [0, 1, -1, NaN, 8.64e15, -8.64e15, 253402300800000, -62135596800000];
  for (const [y, m, d] of [[2026, 2, 8], [2026, 10, 1], [2026, 10, 16], [2025, 11, 31], [2028, 1, 29]]) {
    const base = new Date(y, m, d).getTime();
    for (let h = -30; h <= 30; h++) for (const off of [0, 1, -1, 1800000, 59 * 60000]) out.push(base + h * 3600000 + off);
  }
  const r = rng(7);
  for (let i = 0; i < 20000; i++) out.push(Math.floor(r() * 4e12));
  return out;
}

describe('the day cache', () => {
  beforeEach(() => resetDayCache());

  it('gives every day key the plain conversion gives', () => {
    for (const t of times()) expect(dayKey(t)).toBe(refDayKey(t));
    // Again from a warm cache, in reverse order.
    for (const t of times().reverse()) expect(dayKey(t)).toBe(refDayKey(t));
  });

  it('counts calendar days between any two times as before', () => {
    const all = times();
    const r = rng(11);
    for (let i = 0; i < 40000; i++) {
      const a = all[Math.floor(r() * all.length)];
      const b = all[Math.floor(r() * all.length)];
      expect(calendarDaysBetween(a, b)).toBe(refBetween(a, b));
    }
  });

  it('moves days as before, cached or not', () => {
    const r = rng(3);
    for (let i = 0; i < 3000; i++) {
      const key = refDayKey(Math.floor(r() * 4e12));
      const days = Math.floor(r() * 800) - 400;
      expect(shiftDay(key, days)).toBe(refShift(key, days));
      expect(shiftDay(key, days)).toBe(refShift(key, days));
    }
    for (const key of ['2026-03-07', '2026-03-08', '2026-10-31', '2026-11-01', '2024-02-29', '999-01-01'])
      for (let d = -3; d <= 3; d++) expect(shiftDay(key, d)).toBe(refShift(key, d));
  });

  it('stays right past its size limit', () => {
    for (let i = 0; i < 10000; i++) {
      const t = i * 3600000 * 7 + 12345;
      expect(dayKey(t)).toBe(refDayKey(t));
    }
  });
});
