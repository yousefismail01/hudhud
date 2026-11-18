import { isLocalKey } from '@/lib/backup';
import {
  BIAS_MAX,
  BIAS_MIN,
  biasOf,
  type EstimateRecord,
  ESTIMATES_KEY,
  lastMonth,
  lastMonthLine,
  readEstimates,
  recordDue,
  recordOf,
  withRecord,
} from '@/lib/selfcheck';
import { dayKey, shiftDay } from '@/lib/strength';
import { NOW } from '@/lib/testing';

const TODAY = dayKey(NOW);
const rec = (daysAgo: number, pages: number, inFour: number, rate = 1): EstimateRecord => ({
  day: shiftDay(TODAY, -daysAgo),
  sections: Math.round(pages),
  pages,
  inFour,
  finish: null,
  rate,
});

describe('the records', () => {
  it('read tolerantly: damaged entries dropped, one a day, the newest twelve', () => {
    expect(readEstimates(null)).toEqual([]);
    expect(readEstimates('not json')).toEqual([]);
    expect(readEstimates('{"a":1}')).toEqual([]);
    const ok = rec(0, 10, 12);
    const text = JSON.stringify([{ day: 'x' }, { ...ok, rate: 0 }, ok, { ...ok, pages: 11 }, null, 5]);
    expect(readEstimates(text)).toEqual([{ ...ok, pages: 11 }]);
    const many = Array.from({ length: 20 }, (_, i) => rec(140 - i * 7, i, i + 1));
    const kept = readEstimates(JSON.stringify(many));
    expect(kept).toHaveLength(12);
    expect(kept[11].day).toBe(many[19].day);
  });

  it('are taken at most weekly', () => {
    expect(recordDue([], TODAY)).toBe(true);
    expect(recordDue([rec(3, 1, 2)], TODAY)).toBe(false);
    expect(recordDue([rec(7, 1, 2)], TODAY)).toBe(true);
    expect(recordDue([rec(0, 1, 2)], TODAY)).toBe(false);
  });

  it('travel in the backup (the setting is not the phone’s own)', () => {
    expect(isLocalKey(ESTIMATES_KEY)).toBe(false);
  });

  it('record four weeks of the projection’s weekly amounts', () => {
    const r = recordOf(NOW, 40, 20, [18, 19, 20, 21, 22, 23], NOW + 100 * 86400000, 1.1);
    expect(r).toEqual({ day: TODAY, sections: 40, pages: 20, inFour: 24, finish: dayKey(NOW + 100 * 86400000), rate: 1.1 });
    expect(withRecord([rec(7, 1, 2)], r)).toHaveLength(2);
  });
});

describe('the bias', () => {
  it('is 1 until a pair has matured', () => {
    expect(biasOf([])).toBe(1);
    expect(biasOf([rec(14, 10, 14), rec(0, 11, 15)])).toBe(1);
  });

  it('corrects towards what happened, gently, within its bounds', () => {
    // Promised 4 pages in four weeks, 2 came: the right rate was half; shrunk with one pair (1/3 of the way in log).
    const half = biasOf([rec(28, 10, 14), rec(0, 12, 16)]);
    expect(half).toBeLessThan(1);
    expect(half).toBeGreaterThan(0.7);
    expect(half).toBeCloseTo(Math.exp(Math.log(0.7) / 3), 2);
    // Doing better than promised raises it.
    expect(biasOf([rec(28, 10, 12), rec(0, 13, 15)])).toBeGreaterThan(1);
    // Never past the bounds, whatever the records say.
    const wild = [rec(84, 0, 10, 0.7), rec(56, 0.1, 10, 0.7), rec(28, 0.2, 10, 0.7), rec(0, 0.2, 10, 0.7)];
    expect(biasOf(wild)).toBeGreaterThanOrEqual(BIAS_MIN);
    const fast = [rec(84, 0, 1, 1.3), rec(56, 10, 11, 1.3), rec(28, 20, 21, 1.3), rec(0, 30, 31, 1.3)];
    expect(biasOf(fast)).toBeLessThanOrEqual(BIAS_MAX);
  });

  it('learns nothing from a month that promised nothing', () => {
    expect(biasOf([rec(28, 10, 10.1), rec(0, 10, 10.1)])).toBe(1);
  });
});

describe('last month’s estimate', () => {
  it('says how many days early or late it was', () => {
    // Promised 4 pages by now, 2 came: at that pace the 4 take 56 days, 28 late.
    const early = lastMonth([rec(28, 10, 14), rec(0, 12, 16)])!;
    expect(early.days).toBe(28);
    expect(lastMonthLine(early)).toBe('Last month’s estimate was 28 days early');
    const late = lastMonth([rec(28, 10, 14), rec(0, 15, 19)])!;
    expect(late.days).toBe(-6);
    expect(lastMonthLine(late)).toBe('Last month’s estimate was 6 days late');
    expect(lastMonthLine(lastMonth([rec(28, 10, 14), rec(0, 14, 18)])!)).toBe('Last month’s estimate was on time');
    expect(lastMonthLine(lastMonth([rec(28, 10, 14), rec(0, 10, 14)])!)).toBe('Last month’s estimate was early: nothing new was kept');
    expect(lastMonth([rec(7, 10, 14), rec(0, 10, 14)])).toBeNull();
  });
});
