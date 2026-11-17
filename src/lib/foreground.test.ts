/** lib/foreground: only a real return from the background refreshes, and the clock moves only when it matters. */
import { cameBack, CLOCK_REFRESH_MS, clockStale } from '@/lib/foreground';
import { NOW } from '@/lib/testing';

describe('a return to the foreground', () => {
  test('a system sheet, alert or the notification shade closing is not a return', () => {
    expect(cameBack('inactive', 'active')).toBe(false);
    expect(cameBack('active', 'active')).toBe(false);
    expect(cameBack('active', 'inactive')).toBe(false);
  });

  test('coming back from the background is, and so is the first report', () => {
    expect(cameBack('background', 'active')).toBe(true);
    expect(cameBack(null, 'active')).toBe(true);
    expect(cameBack('unknown', 'active')).toBe(true);
    expect(cameBack('background', 'inactive')).toBe(false);
  });
});

describe('the clock moves only when it matters', () => {
  test('within a few minutes on the same day it stays', () => {
    expect(clockStale(NOW, NOW + 60_000)).toBe(false);
    expect(clockStale(NOW, NOW + CLOCK_REFRESH_MS - 1)).toBe(false);
  });

  test('after the refresh interval, on a new day, or when the clock went back, it moves', () => {
    expect(clockStale(NOW, NOW + CLOCK_REFRESH_MS)).toBe(true);
    const midnight = new Date(NOW);
    midnight.setHours(23, 59, 0, 0);
    expect(clockStale(midnight.getTime(), midnight.getTime() + 2 * 60_000)).toBe(true);
    expect(clockStale(NOW, NOW - 1000)).toBe(true);
  });
});
