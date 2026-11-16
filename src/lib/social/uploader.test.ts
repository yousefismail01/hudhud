import { createUploader, type Outcome, type Timers } from './uploader';

/** Timers we move by hand. */
function fakeTimers() {
  let clock = 0;
  let seq = 0;
  const pending = new Map<number, { at: number; fn: () => void }>();
  const timers: Timers = {
    set: (fn, ms) => {
      pending.set(++seq, { at: clock + ms, fn });
      return seq;
    },
    clear: (h) => void pending.delete(h as number),
  };
  async function advance(ms: number) {
    const until = clock + ms;
    for (;;) {
      const next = [...pending.entries()].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      pending.delete(next[0]);
      clock = next[1].at;
      next[1].fn();
      await flushPromises();
    }
    clock = until;
  }
  return { timers, advance, pending };
}

const flushPromises = () => new Promise<void>((resolve) => setImmediate(() => resolve()));

function runner(outcomes: Outcome[]) {
  let calls = 0;
  const run = jest.fn(async () => {
    calls++;
    return outcomes[Math.min(calls - 1, outcomes.length - 1)];
  });
  return run;
}

describe('the uploader', () => {
  it('waits for things to settle, then uploads once', async () => {
    const t = fakeTimers();
    const run = runner(['done']);
    const up = createUploader(run, { delayMs: 1000, timers: t.timers });
    up.poke();
    await t.advance(500);
    up.poke();
    await t.advance(900);
    expect(run).not.toHaveBeenCalled();
    await t.advance(200);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('uploads at once on flush', async () => {
    const t = fakeTimers();
    const run = runner(['done']);
    const up = createUploader(run, { delayMs: 1000, timers: t.timers });
    up.poke();
    up.flush();
    await flushPromises();
    expect(run).toHaveBeenCalledTimes(1);
    await t.advance(5000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('retries offline failures with growing waits, then settles', async () => {
    const t = fakeTimers();
    const run = runner(['retry', 'retry', 'done']);
    const up = createUploader(run, { delayMs: 10, retryMs: [100, 1000], timers: t.timers });
    up.flush();
    await flushPromises();
    expect(run).toHaveBeenCalledTimes(1);
    await t.advance(99);
    expect(run).toHaveBeenCalledTimes(1);
    await t.advance(1);
    expect(run).toHaveBeenCalledTimes(2);
    await t.advance(999);
    expect(run).toHaveBeenCalledTimes(2);
    await t.advance(1);
    expect(run).toHaveBeenCalledTimes(3);
    await t.advance(100000);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('treats a throw as offline', async () => {
    const t = fakeTimers();
    const run = jest.fn(async (): Promise<Outcome> => {
      throw new Error('network');
    });
    const up = createUploader(run, { retryMs: [50], timers: t.timers });
    up.flush();
    await flushPromises();
    await t.advance(50);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('runs one upload at a time, and goes again if something changed meanwhile', async () => {
    const t = fakeTimers();
    let release: () => void = () => {};
    const run = jest.fn(
      () =>
        new Promise<Outcome>((resolve) => {
          release = () => resolve('done');
        }),
    );
    const up = createUploader(run, { delayMs: 10, timers: t.timers });
    up.flush();
    up.flush();
    up.poke();
    expect(run).toHaveBeenCalledTimes(1);
    release();
    await flushPromises();
    await t.advance(10);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('does nothing once stopped, until started', async () => {
    const t = fakeTimers();
    const run = runner(['retry']);
    const up = createUploader(run, { delayMs: 10, retryMs: [10], timers: t.timers });
    up.poke();
    up.stop();
    up.flush();
    await t.advance(1000);
    expect(run).not.toHaveBeenCalled();
    expect(t.pending.size).toBe(0);
    up.start();
    up.flush();
    await flushPromises();
    expect(run).toHaveBeenCalledTimes(1);
    up.stop();
    await t.advance(1000);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
