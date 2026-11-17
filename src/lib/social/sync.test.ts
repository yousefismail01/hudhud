import { NO_KHATM } from '@/lib/khatm';
import { DEFAULT_SETTINGS } from '@/lib/plan';
import { endPause, NO_PAUSE, startPause } from '@/lib/pause';
import { dayKey, shiftDay } from '@/lib/strength';
import { juz, NOW, snapshotOf } from '@/lib/testing';

import type { SocialClient } from './api';
import type { SummaryInput } from './summary';
import { NOTHING_SENT, syncOnce } from './sync';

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

function client(answer: (fn: string) => { data: unknown; error: unknown }) {
  const calls: { fn: string; args?: Record<string, unknown> }[] = [];
  const c: SocialClient = {
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      return answer(fn);
    },
    from: () => {
      throw new Error('not used');
    },
  };
  return { c, calls };
}

describe('syncOnce', () => {
  it('sends the summary and the recited days, then nothing while unchanged', async () => {
    const { c, calls } = client(() => ({ data: 'ok', error: null }));
    const first = await syncOnce(c, input(), NOTHING_SENT);
    expect(first.outcome).toBe('done');
    expect(calls.map((x) => x.fn)).toEqual(['put_summary', 'record_activity']);
    expect(calls[1].args).toMatchObject({ p_day: TODAY, p_minutes: 10, p_noor: 80, p_recited: true });
    const again = await syncOnce(c, input(), first.sent);
    expect(again.outcome).toBe('done');
    expect(calls).toHaveLength(2);
    // A new recitation changes the activity and the summary.
    await syncOnce(c, input({ noor: 580, log: [...input().log, { day: TODAY, kind: 'new', noor: 60 }] }), again.sent);
    expect(calls.map((x) => x.fn)).toEqual(['put_summary', 'record_activity', 'put_summary', 'record_activity']);
  });

  it('retries when offline and remembers nothing it did not send', async () => {
    const { c } = client(() => ({ data: null, error: { message: 'Network request failed' } }));
    const result = await syncOnce(c, input(), NOTHING_SENT);
    expect(result.outcome).toBe('retry');
    expect(result.sent).toEqual(NOTHING_SENT);
  });

  it('stops when the server says sharing is off', async () => {
    const { c, calls } = client(() => ({ data: 'sharing_off', error: null }));
    const result = await syncOnce(c, input(), NOTHING_SENT);
    expect(result.outcome).toBe('stop');
    expect(calls).toHaveLength(1);
  });

  it('keeps the summary as sent when only the activity failed', async () => {
    const { c } = client((fn) => (fn === 'put_summary' ? { data: 'ok', error: null } : { data: null, error: { message: 'Failed to fetch' } }));
    const result = await syncOnce(c, input(), NOTHING_SENT);
    expect(result.outcome).toBe('retry');
    expect(result.sent.summary).not.toBeNull();
    expect(result.sent.activity).toEqual({});
  });

  it('an earlier day the server refuses does not stop today going up, and is not asked again', async () => {
    // The first evening of sharing west of Greenwich: the phone's yesterday is before the server's "sharing began".
    const yesterday = shiftDay(TODAY, -1);
    const { c, calls } = client((fn) => ({ data: fn === 'record_activity' && calls.at(-1)?.args?.p_day === yesterday ? 'bad_day' : 'ok', error: null }));
    const two = input({ log: [{ day: yesterday, kind: 'old', noor: 40 }, { day: TODAY, kind: 'old', noor: 80 }] });
    const first = await syncOnce(c, two, NOTHING_SENT);
    expect(first.outcome).toBe('done');
    expect(calls.map((x) => [x.fn, x.args?.p_day])).toEqual([['put_summary', TODAY], ['record_activity', yesterday], ['record_activity', TODAY]]);
    const again = await syncOnce(c, two, first.sent);
    expect(again.outcome).toBe('done');
    expect(calls).toHaveLength(3);
  });

  it('today refused as a bad day (the phone’s clock is wrong) still stops', async () => {
    const { c } = client((fn) => ({ data: fn === 'record_activity' ? 'bad_day' : 'ok', error: null }));
    expect((await syncOnce(c, input(), NOTHING_SENT)).outcome).toBe('stop');
  });

  describe('a student’s lighter days', () => {
    const pause = startPause(NO_PAUSE, TODAY, 7)!;
    const names = (calls: { fn: string }[]) => calls.map((x) => x.fn);

    it('are never sent by someone who is not a student', async () => {
      const { c, calls } = client(() => ({ data: 'ok', error: null }));
      const result = await syncOnce(c, input({ pause }), NOTHING_SENT);
      expect(names(calls)).toEqual(['put_summary', 'record_activity']);
      expect(result.sent.pause).toBeUndefined();
    });

    it('go up last from a student, once, and again only when they change', async () => {
      const { c, calls } = client(() => ({ data: 'ok', error: null }));
      const first = await syncOnce(c, input({ pause, forTeacher: true }), NOTHING_SENT);
      expect(first.outcome).toBe('done');
      expect(names(calls)).toEqual(['put_summary', 'record_activity', 'put_pause']);
      expect(calls[2].args).toEqual({ p_from: TODAY, p_until: shiftDay(TODAY, 7) });
      // The summary's own arguments carry nothing of it.
      expect(JSON.stringify(calls[0].args)).not.toContain(shiftDay(TODAY, 7));
      const again = await syncOnce(c, input({ pause, forTeacher: true }), first.sent);
      expect(calls).toHaveLength(3);
      // Ended the day it began: cleared on the server.
      await syncOnce(c, input({ pause: endPause(pause, TODAY)!, forTeacher: true }), again.sent);
      expect(calls.at(-1)).toEqual({ fn: 'put_pause', args: { p_from: null, p_until: null } });
    });

    it('a student with none still clears once (a pause ended on another phone), then is quiet', async () => {
      const { c, calls } = client(() => ({ data: 'ok', error: null }));
      const first = await syncOnce(c, input({ forTeacher: true }), NOTHING_SENT);
      expect(calls.at(-1)).toEqual({ fn: 'put_pause', args: { p_from: null, p_until: null } });
      await syncOnce(c, input({ forTeacher: true }), first.sent);
      expect(calls.filter((x) => x.fn === 'put_pause')).toHaveLength(1);
    });

    it('a server from before the migration is not a failure: everything else went up, and it is not asked again', async () => {
      const missing = { code: 'PGRST202', message: 'Could not find the function public.put_pause(p_from, p_until) in the schema cache' };
      const { c, calls } = client((fn) => (fn === 'put_pause' ? { data: null, error: missing } : { data: 'ok', error: null }));
      const first = await syncOnce(c, input({ pause, forTeacher: true }), NOTHING_SENT);
      expect(first.outcome).toBe('done');
      expect(first.sent.summary).not.toBeNull();
      expect(Object.keys(first.sent.activity)).toEqual([TODAY]);
      const again = await syncOnce(c, input({ pause, forTeacher: true }), first.sent);
      expect(again.outcome).toBe('done');
      expect(calls.filter((x) => x.fn === 'put_pause')).toHaveLength(1);
      // A new session (or sharing turned on again) asks once more, so the migration is picked up when it is applied.
      await syncOnce(c, input({ pause, forTeacher: true }), NOTHING_SENT);
      expect(calls.filter((x) => x.fn === 'put_pause')).toHaveLength(2);
    });

    it('refused or not kept: let go, never the uploader stopped', async () => {
      for (const answer of ['bad', 'none']) {
        const { c, calls } = client((fn) => ({ data: fn === 'put_pause' ? answer : 'ok', error: null }));
        const first = await syncOnce(c, input({ pause, forTeacher: true }), NOTHING_SENT);
        expect(first.outcome).toBe('done');
        await syncOnce(c, input({ pause, forTeacher: true }), first.sent);
        expect(calls.filter((x) => x.fn === 'put_pause')).toHaveLength(1);
      }
    });

    it('offline: tried again, with the summary and the days kept as sent', async () => {
      const { c, calls } = client((fn) => (fn === 'put_pause' ? { data: null, error: { message: 'Network request failed' } } : { data: 'ok', error: null }));
      const first = await syncOnce(c, input({ pause, forTeacher: true }), NOTHING_SENT);
      expect(first.outcome).toBe('retry');
      expect(first.sent.pause).toBeUndefined();
      const again = await syncOnce(c, input({ pause, forTeacher: true }), first.sent);
      expect(again.outcome).toBe('retry');
      expect(names(calls)).toEqual(['put_summary', 'record_activity', 'put_pause', 'put_pause']);
    });

    it('sharing turned off elsewhere stops the uploader, as for the summary', async () => {
      const { c } = client((fn) => ({ data: fn === 'put_pause' ? 'sharing_off' : 'ok', error: null }));
      expect((await syncOnce(c, input({ pause, forTeacher: true }), NOTHING_SENT)).outcome).toBe('stop');
    });
  });
});
