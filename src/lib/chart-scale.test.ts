/** The value axis and date labels of Weekly insights' chart (lib/chart-scale). */
import { labelledBars, MAX_STEPS, niceScale } from '@/lib/chart-scale';

describe('niceScale', () => {
  test.each([
    [7, 8, [0, 2, 4, 6, 8]],
    [23, 30, [0, 10, 20, 30]],
    [4, 4, [0, 1, 2, 3, 4]],
    [1, 1, [0, 1]],
    [3, 3, [0, 1, 2, 3]],
    [100, 100, [0, 50, 100]],
    [140, 150, [0, 50, 100, 150]],
    [1822, 2000, [0, 500, 1000, 1500, 2000]],
  ])('%p reads up to %p', (max, top, ticks) => {
    expect(niceScale(max)).toEqual({ top, ticks });
  });

  test('nothing at all still draws an axis', () => {
    expect(niceScale(0)).toEqual({ top: 2, ticks: [0, 1, 2] });
  });

  test('fractions (page equivalents) get round fractional steps', () => {
    expect(niceScale(3.4)).toEqual({ top: 4, ticks: [0, 1, 2, 3, 4] });
    expect(niceScale(0.7)).toEqual({ top: 0.8, ticks: [0, 0.2, 0.4, 0.6, 0.8] });
  });

  test('never more than MAX_STEPS steps, always covering the largest value', () => {
    for (let max = 0.1; max < 5000; max = max * 1.37 + 0.3) {
      const { top, ticks } = niceScale(max);
      expect(top).toBeGreaterThanOrEqual(max);
      expect(ticks.length - 1).toBeLessThanOrEqual(MAX_STEPS);
      expect(ticks[ticks.length - 1]).toBe(top);
    }
  });
});

describe('labelledBars', () => {
  test('every bar when there is room; else every n-th from the last', () => {
    expect(labelledBars(10, 50, 44).every).toBe(1);
    const thin = labelledBars(10, 30, 44);
    expect(thin.every).toBe(2);
    expect([...Array(10).keys()].filter(thin.shown)).toEqual([1, 3, 5, 7, 9]);
  });
});
