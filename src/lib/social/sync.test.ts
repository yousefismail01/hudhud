import { NO_KHATM } from '@/lib/khatm';
import { DEFAULT_SETTINGS } from '@/lib/plan';
import { endPause, NO_PAUSE, startPause } from '@/lib/pause';
import { dayKey, shiftDay } from '@/lib/strength';
import { juz, NOW, snapshotOf } from '@/lib/testing';

import type { SocialClient } from './api';
import { type Ledger, newLedger, oldestDay } from './ledger';
import type { SummaryInput } from './summary';
import { NOTHING_SENT, type Sent, syncOnce } from './sync';

const TODAY = dayKey(NOW);

function input(over: Partial<SummaryInput> = {}): SummaryInput {
  return {
    snapshot: snapshotOf([{ ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 1 }]),
    now: NOW,
    settings: DEFAULT_SETTINGS,
    plan: [{ done: true, minutes: 10 }],
    log: [{ day: TODAY, kind: 'old', noor: 80 }],
    streak: 3,
    bestStreak: 3,
    noor: 500,
    khatm: NO_KHATM,
    reading: null,
    ...over,
  };
}

type Call = { fn: string; args?: Record<string, unknown> };

function client(answer: (fn: string, args?: Record<string, unknown>) => { data: unknown; error: unknown }) {
  const calls: Call[] = [];
  const c: SocialClient = {
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      return answer(fn, args);
    },
    from: () => {
      throw new Error('not used');
    },
  };
  return { c, calls };
}

const DEVICE = 'device0123456789abcdef';
const fresh = (): Ledger => newLedger(DEVICE, 'me');
type Day = { day: string; revision: number; changed_at: number; minutes: number | null; noor: number; sections_new: number; read_lines: number; recited: boolean };
const daysOf = (call: Call | undefined): Day[] => (call?.args?.p_days as Day[]) ?? [];

/** A server with put_activity: every day 'ok' unless `word` says otherwise; everything else 'ok'. */
function server(word: (day: Day) => string = () => 'ok', other: (fn: string) => unknown = () => 'ok', error: (fn: string) => unknown = () => null) {
  return client((fn, args) => {
    if (error(fn)) return { data: null, error: error(fn) };
    if (fn !== 'put_activity') return { data: other(fn), error: null };
    const days = Object.fromEntries((args?.p_days as Day[]).map((d) => [d.day, word(d)]));
    return { data: { status: 'ok', days }, error: null };
  });
}

/** Runs syncOnce, threading what was sent and the ledger. */
async function run(c: SocialClient, i: SummaryInput, prior: { sent: Sent; ledger: Ledger } = { sent: NOTHING_SENT, ledger: fresh() }) {
  return syncOnce(c, i, prior.sent, prior.ledger);
}

describe('syncOnce', () => {
  it('sends the summary and the recited days in one call, then nothing while unchanged', async () => {
    const { c, calls } = server();
    const first = await run(c, input());
    expect(first.outcome).toBe('done');
    expect(calls.map((x) => x.fn)).toEqual(['put_summary', 'put_activity']);
    expect(calls[1].args?.p_device).toBe(DEVICE);
    expect(daysOf(calls[1])).toEqual([expect.objectContaining({ day: TODAY, minutes: 10, noor: 80, recited: true })]);
    const again = await run(c, input(), first);
    expect(again.outcome).toBe('done');
    expect(calls).toHaveLength(2);
    // A new recitation changes the activity and the summary: a higher revision.
    await run(c, input({ noor: 580, log: [...input().log, { day: TODAY, kind: 'new', noor: 60 }] }), again);
    expect(calls.map((x) => x.fn)).toEqual(['put_summary', 'put_activity', 'put_summary', 'put_activity']);
    expect(daysOf(calls[3])[0].revision).toBeGreaterThan(daysOf(calls[1])[0].revision);
  });

  it('a deleted entry lowers a day already sent, and a day emptied goes up as nothing recited', async () => {
    const yesterday = shiftDay(TODAY, -1);
    const two = input({ log: [{ day: yesterday, kind: 'old', noor: 40, at: NOW - 86_400_000 }, { day: yesterday, kind: 'new', noor: 30, at: NOW - 86_000_000 }, { day: TODAY, kind: 'old', noor: 80, at: NOW - 1000 }] });
    const { c, calls } = server();
    const first = await run(c, two);
    expect(daysOf(calls[1]).map((d) => [d.day, d.noor])).toEqual([[TODAY, 80], [yesterday, 70]]);
    const sentAt = daysOf(calls[1]).find((d) => d.day === yesterday)!;
    expect(sentAt.changed_at).toBe(NOW - 86_000_000);
    // Yesterday's new lines deleted: only yesterday goes again, lower, dated when the deletion was seen.
    const later = NOW + 60_000;
    const after = await run(c, { ...two, now: later, log: two.log.filter((r) => r.kind !== 'new') }, first);
    expect(after.outcome).toBe('done');
    expect(daysOf(calls.at(-1))).toEqual([expect.objectContaining({ day: yesterday, noor: 40, recited: true, minutes: null, changed_at: later })]);
    // Everything of yesterday deleted: nothing recited, with no figures.
    await run(c, { ...two, now: later + 1, log: two.log.filter((r) => r.day === TODAY) }, after);
    expect(daysOf(calls.at(-1))).toEqual([expect.objectContaining({ day: yesterday, noor: 0, sections_new: 0, read_lines: 0, minutes: 0, recited: false })]);
  });

  it('an older day of the month is corrected when it changes, and a day older than the window never goes', async () => {
    const tenBack = shiftDay(TODAY, -10);
    const old = shiftDay(oldestDay(TODAY), -1);
    const log = [{ day: old, kind: 'old', noor: 20 }, { day: tenBack, kind: 'old', noor: 40 }, { day: tenBack, kind: 'new', noor: 30 }, { day: TODAY, kind: 'old', noor: 80 }];
    const { c, calls } = server();
    // First seen now, ten days back is the server's already (the old uploader never sent it): only today goes.
    const first = await run(c, input({ log }));
    expect(daysOf(calls[1]).map((d) => d.day)).toEqual([TODAY]);
    // An entry of that day deleted: the correction goes up, dated when it was seen.
    const later = NOW + 5000;
    await run(c, { ...input({ log: log.filter((r) => r.kind !== 'new') }), now: later }, first);
    expect(daysOf(calls.at(-1))).toEqual([expect.objectContaining({ day: tenBack, noor: 40, changed_at: later })]);
  });

  it('days recorded while offline go up later, the day before yesterday included', async () => {
    const twoBack = shiftDay(TODAY, -2);
    const offline = client(() => ({ data: null, error: { message: 'Network request failed' } }));
    // Recited two days ago with no network: worked out (and dated) then.
    const then = await run(offline.c, { ...input({ log: [{ day: twoBack, kind: 'old', noor: 40, at: NOW - 2 * 86_400_000 }] }), now: NOW - 2 * 86_400_000 });
    expect(then.outcome).toBe('retry');
    const { c, calls } = server();
    await run(c, input({ log: [{ day: twoBack, kind: 'old', noor: 40, at: NOW - 2 * 86_400_000 }, { day: TODAY, kind: 'old', noor: 80 }] }), then);
    expect(daysOf(calls[1]).map((d) => d.day)).toEqual([TODAY, twoBack]);
  });

  it('retries when offline, remembering the change so it is dated when it happened', async () => {
    const { c } = client(() => ({ data: null, error: { message: 'Network request failed' } }));
    const result = await run(c, input());
    expect(result.outcome).toBe('retry');
    expect(result.sent).toEqual(NOTHING_SENT);
    expect(result.ledger.days[TODAY]).toMatchObject({ acked: null });
    // Back online an hour later: the same revision and change time go up (a retry is idempotent on the server).
    const { c: online, calls } = server();
    await run(online, { ...input(), now: NOW + 3_600_000 }, result);
    expect(daysOf(calls[1])[0]).toMatchObject({ revision: result.ledger.days[TODAY].revision, changed_at: result.ledger.days[TODAY].changedAt });
  });

  it('stops when the server says sharing is off', async () => {
    const { c, calls } = client(() => ({ data: 'sharing_off', error: null }));
    const result = await run(c, input());
    expect(result.outcome).toBe('stop');
    expect(calls).toHaveLength(1);
    const days = client((fn) => ({ data: fn === 'put_activity' ? { status: 'sharing_off' } : 'ok', error: null }));
    expect((await run(days.c, input())).outcome).toBe('stop');
  });

  it('keeps the summary as sent when only the activity failed', async () => {
    const { c } = client((fn) => (fn === 'put_summary' ? { data: 'ok', error: null } : { data: null, error: { message: 'Failed to fetch' } }));
    const result = await run(c, input());
    expect(result.outcome).toBe('retry');
    expect(result.sent.summary).not.toBeNull();
    expect(result.ledger.days[TODAY].acked).toBeNull();
  });

  it('an earlier day the server refuses does not stop today going up, and is not asked again', async () => {
    // The first evening of sharing west of Greenwich: the phone's yesterday is before the server's "sharing began".
    const yesterday = shiftDay(TODAY, -1);
    const { c, calls } = server((d) => (d.day === yesterday ? 'bad_day' : 'ok'));
    const two = input({ log: [{ day: yesterday, kind: 'old', noor: 40 }, { day: TODAY, kind: 'old', noor: 80 }] });
    const first = await run(c, two);
    expect(first.outcome).toBe('done');
    expect(daysOf(calls[1]).map((d) => d.day)).toEqual([TODAY, yesterday]);
    const again = await run(c, two, first);
    expect(again.outcome).toBe('done');
    expect(calls).toHaveLength(2);
  });

  it('today refused as a bad day (the phone’s clock is wrong) still stops', async () => {
    const { c } = server(() => 'bad_day');
    expect((await run(c, input())).outcome).toBe('stop');
  });

  it('stale (a copy of this phone holds a newer revision): goes again above it', async () => {
    let first = true;
    const { c, calls } = server(() => (first ? ((first = false), 'stale') : 'ok'));
    const once = await run(c, input());
    expect(once.outcome).toBe('retry');
    const twice = await run(c, input(), once);
    expect(twice.outcome).toBe('done');
    expect(daysOf(calls.at(-1))[0].revision).toBeGreaterThan(daysOf(calls[1])[0].revision);
  });

  it('a server from before put_activity: today and yesterday the old way, once each', async () => {
    const missing = { code: 'PGRST202', message: 'Could not find the function public.put_activity' };
    const { c, calls } = client((fn) => (fn === 'put_activity' ? { data: null, error: missing } : { data: 'ok', error: null }));
    const yesterday = shiftDay(TODAY, -1);
    const two = input({ log: [{ day: shiftDay(TODAY, -5), kind: 'old', noor: 10 }, { day: yesterday, kind: 'old', noor: 40 }, { day: TODAY, kind: 'old', noor: 80 }] });
    const first = await run(c, two);
    expect(first.outcome).toBe('done');
    expect(calls.map((x) => [x.fn, x.args?.p_day])).toEqual([['put_summary', TODAY], ['put_activity', undefined], ['record_activity', yesterday], ['record_activity', TODAY]]);
    // Not acknowledged: once the server has the migration, every day goes up the new way.
    expect(first.ledger.days[TODAY].acked).toBeNull();
    expect(first.ledger.days[yesterday].acked).toBeNull();
    await run(c, two, first);
    expect(calls.filter((x) => x.fn === 'record_activity')).toHaveLength(2);
  });

  describe('a student’s lighter days', () => {
    const pause = startPause(NO_PAUSE, TODAY, 7)!;
    const names = (calls: { fn: string }[]) => calls.map((x) => x.fn);

    it('are never sent by someone who is not a student', async () => {
      const { c, calls } = server();
      const result = await run(c, input({ pause }));
      expect(names(calls)).toEqual(['put_summary', 'put_activity']);
      expect(result.sent.pause).toBeUndefined();
    });

    it('go up last from a student, once, and again only when they change', async () => {
      const { c, calls } = server();
      const first = await run(c, input({ pause, forTeacher: true }));
      expect(first.outcome).toBe('done');
      expect(names(calls)).toEqual(['put_summary', 'put_activity', 'put_pause']);
      expect(calls[2].args).toEqual({ p_from: TODAY, p_until: shiftDay(TODAY, 7) });
      // The summary's own arguments carry nothing of it.
      expect(JSON.stringify(calls[0].args)).not.toContain(shiftDay(TODAY, 7));
      const again = await run(c, input({ pause, forTeacher: true }), first);
      expect(calls).toHaveLength(3);
      // Ended the day it began: cleared on the server.
      await run(c, input({ pause: endPause(pause, TODAY)!, forTeacher: true }), again);
      expect(calls.at(-1)).toEqual({ fn: 'put_pause', args: { p_from: null, p_until: null } });
    });

    it('a student with none still clears once (a pause ended on another phone), then is quiet', async () => {
      const { c, calls } = server();
      const first = await run(c, input({ forTeacher: true }));
      expect(calls.at(-1)).toEqual({ fn: 'put_pause', args: { p_from: null, p_until: null } });
      await run(c, input({ forTeacher: true }), first);
      expect(calls.filter((x) => x.fn === 'put_pause')).toHaveLength(1);
    });

    it('a server from before the migration is not a failure: everything else went up, and it is not asked again', async () => {
      const missing = { code: 'PGRST202', message: 'Could not find the function public.put_pause(p_from, p_until) in the schema cache' };
      const { c, calls } = server(undefined, (fn) => (fn === 'put_pause' ? null : 'ok'), (fn) => (fn === 'put_pause' ? missing : null));
      const first = await run(c, input({ pause, forTeacher: true }));
      expect(first.outcome).toBe('done');
      expect(first.sent.summary).not.toBeNull();
      expect(first.ledger.days[TODAY].acked).not.toBeNull();
      const again = await run(c, input({ pause, forTeacher: true }), first);
      expect(again.outcome).toBe('done');
      expect(calls.filter((x) => x.fn === 'put_pause')).toHaveLength(1);
      // A new session (or sharing turned on again) asks once more, so the migration is picked up when it is applied.
      await run(c, input({ pause, forTeacher: true }));
      expect(calls.filter((x) => x.fn === 'put_pause')).toHaveLength(2);
    });

    it('refused or not kept: let go, never the uploader stopped', async () => {
      for (const answer of ['bad', 'none']) {
        const { c, calls } = server(undefined, (fn) => (fn === 'put_pause' ? answer : 'ok'));
        const first = await run(c, input({ pause, forTeacher: true }));
        expect(first.outcome).toBe('done');
        await run(c, input({ pause, forTeacher: true }), first);
        expect(calls.filter((x) => x.fn === 'put_pause')).toHaveLength(1);
      }
    });

    it('offline: tried again, with the summary and the days kept as sent', async () => {
      const { c, calls } = server(undefined, (fn) => (fn === 'put_pause' ? null : 'ok'), (fn) => (fn === 'put_pause' ? { message: 'Network request failed' } : null));
      const first = await run(c, input({ pause, forTeacher: true }));
      expect(first.outcome).toBe('retry');
      expect(first.sent.pause).toBeUndefined();
      const again = await run(c, input({ pause, forTeacher: true }), first);
      expect(again.outcome).toBe('retry');
      expect(names(calls)).toEqual(['put_summary', 'put_activity', 'put_pause', 'put_pause']);
    });

    it('sharing turned off elsewhere stops the uploader, as for the summary', async () => {
      const { c } = server(undefined, (fn) => (fn === 'put_pause' ? 'sharing_off' : 'ok'));
      expect((await run(c, input({ pause, forTeacher: true }))).outcome).toBe('stop');
    });
  });
});
