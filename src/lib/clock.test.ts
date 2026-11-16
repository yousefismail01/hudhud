import { activeMs, clockState, clockText, heldClock, IDLE_CLOCK, pauseClock, spokenClock, startClock } from '@/lib/clock';

describe('the active clock', () => {
  it('counts only while running', () => {
    let c = IDLE_CLOCK;
    expect(clockState(c)).toBe('idle');
    expect(activeMs(c, 5000)).toBe(0);
    c = startClock(c, 1000);
    expect(clockState(c)).toBe('running');
    expect(activeMs(c, 61_000)).toBe(60_000);
    c = pauseClock(c, 61_000);
    expect(clockState(c)).toBe('paused');
    // Ten minutes paused (or with the app in the background) add nothing.
    expect(activeMs(c, 661_000)).toBe(60_000);
    c = startClock(c, 661_000);
    expect(activeMs(c, 691_000)).toBe(90_000);
    // The first start is kept: it decides the day.
    expect(c.started).toBe(1000);
  });

  it('ignores a second start or pause', () => {
    const running = startClock(IDLE_CLOCK, 1000);
    expect(startClock(running, 9000)).toBe(running);
    const paused = pauseClock(running, 2000);
    expect(pauseClock(paused, 9000)).toBe(paused);
  });

  it('never runs backwards when the clock is set back', () => {
    expect(activeMs(startClock(IDLE_CLOCK, 10_000), 5000)).toBe(0);
  });

  it('holds a Lock in session’s time, paused', () => {
    const held = heldClock(1000, 42_000);
    expect(clockState(held)).toBe('paused');
    expect(activeMs(held, 999_999)).toBe(42_000);
    expect(heldClock(1000, 0)).toBe(IDLE_CLOCK);
    expect(heldClock(0, 5000)).toBe(IDLE_CLOCK);
  });

  it('reads as minutes and seconds', () => {
    expect(clockText(0)).toBe('0:00');
    expect(clockText(247_900)).toBe('4:07');
    expect(spokenClock(61_000)).toBe('1 minute 1 second');
  });
});
