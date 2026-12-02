import { READ_LOG } from '@/lib/khatm';
import {
  activeAt,
  addRange,
  beginSession,
  complete,
  discard,
  finalize,
  IDLE_MAX_MS,
  IDLE_MIN_MS,
  idleLimitMs,
  isIdle,
  loggedOf,
  NotSavedError,
  newSessionId,
  pause,
  rangesOf,
  reachTo,
  type ReadingSession,
  readSession,
  recover,
  resume,
  returned,
  sendPlan,
  sessionWriter,
  STALE_MS,
  startFinalizing,
  stillReading,
  suspend,
  toRead,
  toStop,
  touch,
} from './reading-session';

const mockStore = new Map<string, string>();
jest.mock('expo-sqlite/kv-store', () => ({
  __esModule: true,
  default: { getItemSync: (k: string) => mockStore.get(k) ?? null, setItemSync: (k: string, v: string) => void mockStore.set(k, v) },
}));

const T0 = 1_800_000_000_000;
const MIN = 60_000;
const IDLE = 10 * MIN;
const fresh = (over: Partial<Parameters<typeof beginSession>[0]> = {}) => beginSession({ id: 'abc', from: 100, end: 150, more: false, t: T0, idleMs: IDLE, ...over });

describe('active time', () => {
  it('counts only while running, not while paused', () => {
    let s = fresh();
    s = touch(s, T0 + 4 * MIN);
    expect(activeAt(s, T0 + 5 * MIN)).toBe(5 * MIN);
    s = pause(s, T0 + 5 * MIN);
    expect(s.status).toBe('paused');
    expect(activeAt(s, T0 + 30 * MIN)).toBe(5 * MIN);
    s = resume(s, T0 + 30 * MIN);
    expect(s.status).toBe('in-progress');
    expect(activeAt(s, T0 + 32 * MIN)).toBe(7 * MIN);
  });

  it('leaves out the background and counts again on a real return', () => {
    let s = fresh();
    s = suspend(s, T0 + 3 * MIN);
    expect(s).toMatchObject({ status: 'in-progress', away: true, runFrom: null });
    expect(activeAt(s, T0 + 60 * MIN)).toBe(3 * MIN);
    s = returned(s, T0 + 60 * MIN);
    expect(s.away).toBe(false);
    expect(activeAt(s, T0 + 61 * MIN)).toBe(4 * MIN);
    // A paused session stays paused through the background and a return.
    const p = returned(suspend(pause(s, T0 + 61 * MIN), T0 + 62 * MIN), T0 + 70 * MIN);
    expect(p.status).toBe('paused');
    expect(activeAt(p, T0 + 80 * MIN)).toBe(4 * MIN);
  });

  it('stops counting past the idle limit, and a touch starts a new run', () => {
    let s = fresh();
    expect(isIdle(s, T0 + IDLE - 1)).toBe(false);
    expect(isIdle(s, T0 + IDLE + 1)).toBe(true);
    expect(activeAt(s, T0 + 25 * MIN)).toBe(IDLE);
    s = touch(s, T0 + 25 * MIN);
    expect(activeAt(s, T0 + 25 * MIN)).toBe(IDLE);
    expect(activeAt(s, T0 + 27 * MIN)).toBe(IDLE + 2 * MIN);
    // Touches inside the limit keep it going.
    s = touch(s, T0 + 34 * MIN);
    expect(activeAt(s, T0 + 40 * MIN)).toBe(IDLE + 15 * MIN);
  });

  it('pausing or going to the background after an idle stretch banks only up to the limit', () => {
    expect(activeAt(pause(fresh(), T0 + 40 * MIN), T0 + 50 * MIN)).toBe(IDLE);
    expect(activeAt(suspend(fresh(), T0 + 40 * MIN), T0 + 50 * MIN)).toBe(IDLE);
  });

  it('counts time in the app’s own mushaf in full', () => {
    const s = stillReading(fresh(), T0 + 25 * MIN);
    expect(activeAt(s, T0 + 25 * MIN)).toBe(25 * MIN);
  });

  it('keeps wall-clock start and end apart from active time', () => {
    let s = pause(fresh(), T0 + 5 * MIN);
    s = reachTo(s, 120);
    const f = startFinalizing(s, T0 + 90 * MIN)!;
    expect(f).toMatchObject({ startedAt: T0, endedAt: T0 + 90 * MIN, banked: 5 * MIN });
  });

  it('sets the idle limit from the portion, within bounds', () => {
    expect(idleLimitMs(2)).toBe(IDLE_MIN_MS);
    expect(idleLimitMs(15)).toBe(30 * MIN);
    expect(idleLimitMs(90)).toBe(IDLE_MAX_MS);
    expect(idleLimitMs(Number.NaN)).toBe(IDLE_MIN_MS);
  });

  it('makes distinct ids', () => {
    expect(newSessionId()).not.toBe(newSessionId());
    expect(newSessionId(() => 0.5)).toMatch(/^[0-9a-z]{14}$/);
  });
});

describe('checkpoints', () => {
  it('replaces the stop with a later choice and keeps stretches apart', () => {
    let s = reachTo(fresh(), 140);
    s = reachTo(s, 120);
    expect(rangesOf(s)).toEqual([{ start: 100, end: 120 }]);
    s = addRange(s, { start: 300, end: 310 });
    s = addRange(s, { start: 311, end: 320 });
    s = addRange(s, { start: 121, end: 125 });
    expect(rangesOf(s)).toEqual([
      { start: 100, end: 125 },
      { start: 300, end: 320 },
    ]);
  });

  it('shares the seconds by lines, adding up', () => {
    let s = pause(fresh(), T0 + 10 * MIN);
    s = addRange(reachTo(s, 110), { start: 2000, end: 2010 });
    const plan = sendPlan(s);
    expect(plan).toHaveLength(2);
    expect(plan[0].seconds! + plan[1].seconds!).toBeCloseTo(600, 6);
    expect(sendPlan(reachTo(fresh(), 110))[0].seconds).toBeNull();
  });

  it('steps between reading and the stop', () => {
    const s = toStop(fresh(), T0 + MIN);
    expect(s).toMatchObject({ status: 'paused', step: 'stop' });
    expect(toRead(s).step).toBe('read');
  });
});

describe('recovery', () => {
  const later = (s: ReadingSession, ms: number) => recover(s, s.savedAt + ms);

  it('offers an in-progress session to resume, closed at its last write', () => {
    const s = { ...fresh(), savedAt: T0 + 3 * MIN };
    const { session, offer } = later(s, 60 * MIN);
    expect(offer).toBe('resume');
    expect(session.status).toBe('paused');
    expect(activeAt(session, T0 + 500 * MIN)).toBe(3 * MIN);
  });

  it('offers a paused one, and one held in the background, to resume', () => {
    expect(later({ ...pause(fresh(), T0 + MIN), savedAt: T0 + MIN }, MIN).offer).toBe('resume');
    const away = { ...suspend(fresh(), T0 + 2 * MIN), savedAt: T0 + 2 * MIN };
    const r = later(away, 5 * MIN);
    expect(r.offer).toBe('resume');
    expect(r.session).toMatchObject({ status: 'paused', away: false, banked: 2 * MIN });
  });

  it('offers a stale session, or one left finalizing, to finish', () => {
    expect(later({ ...fresh(), savedAt: T0 + MIN }, STALE_MS + 1).offer).toBe('finish');
    const f = startFinalizing(reachTo(fresh(), 120), T0 + MIN)!;
    expect(later({ ...f, savedAt: T0 + MIN }, 1000).offer).toBe('finish');
  });

  it('offers nothing completed or discarded', () => {
    expect(later(discard(fresh(), T0 + MIN), MIN).offer).toBeNull();
    const done = complete({ ...startFinalizing(reachTo(fresh(), 120), T0)!, sent: 1 });
    expect(done.status).toBe('completed');
    expect(later(done, MIN).offer).toBeNull();
  });

  it('reads back what it wrote, and nothing damaged', () => {
    const s = addRange(reachTo(pause(fresh(), T0 + MIN), 120), { start: 400, end: 410 });
    expect(readSession(JSON.stringify(s))).toEqual(s);
    expect(readSession(null)).toBeNull();
    expect(readSession('nope')).toBeNull();
    expect(readSession(JSON.stringify({ ...s, status: 'lost' }))).toBeNull();
    expect(readSession(JSON.stringify({ ...s, reached: 99 }))).toBeNull();
    expect(readSession(JSON.stringify({ ...s, extra: [{ start: 5, end: 2 }] }))).toBeNull();
    expect(readSession(JSON.stringify({ ...s, v: 2 }))).toBeNull();
  });
});

describe('finalizing', () => {
  type R = { range: [number, number] };
  const ready = () => addRange(reachTo(pause(fresh(), T0 + 6 * MIN), 120), { start: 300, end: 310 });
  const deps = (over: Partial<Parameters<typeof finalize<R>>[1]> = {}) => {
    const saved: ReadingSession[] = [];
    const sent: [number, number][] = [];
    return {
      saved,
      sent,
      deps: {
        now: () => T0 + 7 * MIN,
        save: (s: ReadingSession) => void saved.push(s),
        logged: jest.fn(async () => []),
        send: jest.fn(async (range: { start: number; end: number }) => {
          sent.push([range.start, range.end]);
          return { range: [range.start, range.end] as [number, number] };
        }),
        ...over,
      },
    };
  };

  it('writes finalizing before the first send, then each send, then completed', async () => {
    const { saved, sent, deps: d } = deps();
    const order: string[] = [];
    d.save = (s) => {
      saved.push(s);
      order.push(`save:${s.status}:${s.sent}`);
    };
    const send = d.send;
    d.send = jest.fn(async (range, a, sec) => {
      order.push(`send:${range.end}`);
      return send(range, a, sec);
    });
    const out = await finalize(ready(), d);
    expect(order).toEqual(['save:finalizing:0', 'send:120', 'save:finalizing:1', 'send:310', 'save:finalizing:2', 'save:completed:2']);
    expect(sent).toEqual([
      [100, 120],
      [300, 310],
    ]);
    expect(out!.session.status).toBe('completed');
    expect(out!.results).toHaveLength(2);
    // Every call carries the session's own start, so the log can be checked for it.
    expect((d.send as jest.Mock).mock.calls.every((c) => c[1] === T0)).toBe(true);
    // Never reads the log on a first save.
    expect(d.logged).not.toHaveBeenCalled();
  });

  it('never saves a completed or discarded session again, nor one with nothing read', async () => {
    const { deps: d } = deps();
    const out = await finalize(ready(), d);
    expect(await finalize(out!.session, d)).toBeNull();
    expect(await finalize(discard(ready(), T0), d)).toBeNull();
    expect(await finalize(pause(fresh(), T0 + MIN), d)).toBeNull();
    expect(d.send).toHaveBeenCalledTimes(2);
  });

  it('refuses a second save of the same session while the first runs', async () => {
    let release: () => void = () => {};
    const { deps: d } = deps();
    const send = d.send;
    d.send = jest.fn(async (...args: Parameters<typeof send>) => {
      await new Promise<void>((r) => (release = r));
      return send(...args);
    });
    const s = reachTo(pause(fresh(), T0 + MIN), 120);
    const first = finalize(s, d);
    expect(await finalize(s, d)).toBeNull();
    release();
    expect((await first)!.session.status).toBe('completed');
    expect(d.send).toHaveBeenCalledTimes(1);
  });

  it('after a crash between a commit and its write, finds the row in the log and does not send it again', async () => {
    // The first range was committed, then the app ended before `sent` was written: stored as finalizing, sent 0.
    const left = { ...startFinalizing(ready(), T0 + 7 * MIN)!, savedAt: T0 + 7 * MIN };
    const rows = [
      { kind: READ_LOG, undo: JSON.stringify({ r: { g: [[100, 120]], a: T0, e: T0 + 7 * MIN, s: 360, k: true } }) },
      // Another reading of the same stretch, begun at another time: not this session's.
      { kind: READ_LOG, undo: JSON.stringify({ r: { g: [[300, 310]], a: T0 - 1, e: T0, s: null, k: false } }) },
      { kind: 'new', undo: null },
      { kind: READ_LOG, undo: '{damaged' },
    ];
    const { session, offer } = recover(left, T0 + 8 * MIN);
    expect(offer).toBe('finish');
    const { sent, deps: d } = deps({ logged: jest.fn(async () => rows) });
    const out = await finalize(session, d);
    expect(sent).toEqual([[300, 310]]);
    expect(out!.session).toMatchObject({ status: 'completed', sent: 2 });
    expect(out!.results).toHaveLength(1);
  });

  it('a failed commit leaves it finalizing with what was sent, and a retry sends only the rest', async () => {
    const { saved, deps: d } = deps();
    let calls = 0;
    const send = d.send;
    d.send = jest.fn(async (...args: Parameters<typeof send>) => {
      calls += 1;
      if (calls === 2) throw new Error('database is locked');
      return send(...args);
    });
    let error: unknown;
    try {
      await finalize(ready(), d);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(NotSavedError);
    const held = (error as NotSavedError).session;
    expect(held).toMatchObject({ status: 'finalizing', sent: 1 });
    expect(saved.at(-1)).toMatchObject({ status: 'finalizing', sent: 1 });
    // The retry checks the log (nothing there for the second range) and sends only it.
    const out = await finalize(held, d);
    expect(d.logged).toHaveBeenCalledTimes(1);
    expect(out!.session.status).toBe('completed');
    expect((d.send as jest.Mock).mock.calls.map((c) => c[0].end)).toEqual([120, 310, 310]);
  });

  it('treats a busy store (null) as not saved', async () => {
    const { deps: d } = deps({ send: jest.fn(async () => null) });
    await expect(finalize(reachTo(fresh(), 120), d)).rejects.toBeInstanceOf(NotSavedError);
  });

  it('matches log rows by the session’s start and each range’s end', () => {
    const s = ready();
    const rows = [{ kind: READ_LOG, undo: JSON.stringify({ k: {}, r: { g: [[300, 310]], a: T0, e: 1, s: null, k: false } }) }];
    expect([...loggedOf(s, rows)]).toEqual([1]);
    expect([...loggedOf(s, [])]).toEqual([]);
  });
});

describe('discarding', () => {
  it('ends a live session, and nothing after it changes it', () => {
    const d = discard(reachTo(fresh(), 120), T0 + 3 * MIN);
    expect(d).toMatchObject({ status: 'discarded', endedAt: T0 + 3 * MIN, banked: 3 * MIN });
    expect(resume(d, T0 + 4 * MIN)).toBe(d);
    expect(touch(d, T0 + 4 * MIN)).toBe(d);
    expect(reachTo(d, 130)).toBe(d);
    expect(startFinalizing(d, T0)).toBeNull();
  });
});

describe('the writer', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('writes at most once a window, the last state trailing; force writes at once', () => {
    let t = 0;
    const writes: [string, number][] = [];
    const w = sessionWriter((s, at) => void writes.push([s.id, at]), 5000, () => t);
    w.save({ ...fresh(), id: 'a' });
    t = 1000;
    w.save({ ...fresh(), id: 'b' });
    t = 2000;
    w.save({ ...fresh(), id: 'c' });
    expect(writes).toEqual([['a', 0]]);
    t = 5000;
    jest.advanceTimersByTime(5000);
    expect(writes).toEqual([
      ['a', 0],
      ['c', 5000],
    ]);
    t = 6000;
    w.save({ ...fresh(), id: 'd' }, true);
    expect(writes.at(-1)).toEqual(['d', 6000]);
    t = 7000;
    w.save({ ...fresh(), id: 'e' });
    w.cancel();
    jest.advanceTimersByTime(10_000);
    expect(writes.at(-1)).toEqual(['d', 6000]);
  });
});
