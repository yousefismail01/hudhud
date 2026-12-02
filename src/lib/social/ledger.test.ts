import { shiftDay } from '@/lib/strength';

import {
  acknowledge,
  ACTIVITY_DAYS,
  forgetAcks,
  type Ledger,
  newLedger,
  observe,
  oldestDay,
  pendingDays,
  readLedger,
  reissue,
  UPLOAD_DAYS,
  uploadOf,
  valuesKey,
} from './ledger';
import type { Activity } from './summary';

const fs = jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string }>('fs');

const TODAY = '2026-12-02';
const NOW = Date.UTC(2026, 11, 2, 15);
const DEVICE = 'abcdef0123456789abcdef';
const OLDEST = oldestDay(TODAY);

const act = (day: string, noor: number, over: Partial<Activity> = {}): Activity => ({
  day,
  minutes: null,
  noor,
  sectionsNew: 0,
  readLines: 0,
  recited: noor > 0,
  ...over,
});

describe('the ledger', () => {
  it('covers the whole calendar month', () => {
    expect(ACTIVITY_DAYS).toBeGreaterThanOrEqual(31);
    expect(OLDEST).toBe(shiftDay(TODAY, -(ACTIVITY_DAYS - 1)));
  });

  it('a day first seen is dated by its newest entry, with a revision never below the clock', () => {
    const l = observe(newLedger(DEVICE), [{ activity: act(TODAY, 80, { minutes: 10 }), latestAt: NOW - 5000 }], NOW, OLDEST);
    expect(l.days[TODAY]).toEqual({ activity: act(TODAY, 80, { minutes: 10 }), changedAt: NOW - 5000, revision: NOW, acked: null });
    expect(l.revision).toBe(NOW);
    expect(pendingDays(l)).toEqual([TODAY]);
  });

  it('a day first seen before yesterday is held: not sent, kept through a new session, sent once it changes', () => {
    const tenBack = shiftDay(TODAY, -10);
    const yesterday = shiftDay(TODAY, -1);
    const l = observe(newLedger(DEVICE), [{ activity: act(tenBack, 50), latestAt: 1 }, { activity: act(yesterday, 30), latestAt: 2 }], NOW, OLDEST, yesterday);
    expect(l.days[tenBack]).toMatchObject({ held: true, acked: valuesKey(act(tenBack, 50)) });
    expect(pendingDays(l)).toEqual([yesterday]);
    expect(pendingDays(forgetAcks(l))).toEqual([yesterday]);
    const deleted = observe(l, [{ activity: act(tenBack, 20), latestAt: 1 }], NOW + 10, OLDEST, yesterday);
    expect(deleted.days[tenBack].held).toBeUndefined();
    expect(pendingDays(deleted)).toEqual([yesterday, tenBack]);
    expect(readLedger(JSON.stringify({ ...l, user: 'u' }), 'u', () => DEVICE).days[tenBack].held).toBe(true);
  });

  it('a day with nothing recited that this phone never sent is never sent', () => {
    const l = observe(newLedger(DEVICE), [{ activity: act(TODAY, 0, { minutes: 0 }), latestAt: null }], NOW, OLDEST);
    expect(l.days).toEqual({});
  });

  it('nothing changed: the same ledger', () => {
    const one = observe(newLedger(DEVICE), [{ activity: act(TODAY, 80), latestAt: NOW }], NOW, OLDEST);
    expect(observe(one, [{ activity: act(TODAY, 80), latestAt: NOW }], NOW + 10, OLDEST)).toBe(one);
  });

  it('a new entry dates the change by itself; a deletion by when it was seen', () => {
    const one = acknowledge(observe(newLedger(DEVICE), [{ activity: act(TODAY, 80), latestAt: NOW - 1000 }], NOW, OLDEST), TODAY);
    const more = observe(one, [{ activity: act(TODAY, 140), latestAt: NOW + 500 }], NOW + 2000, OLDEST);
    expect(more.days[TODAY]).toMatchObject({ changedAt: NOW + 500, acked: valuesKey(act(TODAY, 80)) });
    expect(more.days[TODAY].revision).toBeGreaterThan(one.days[TODAY].revision);
    expect(pendingDays(more)).toEqual([TODAY]);
    // The newest entry deleted: what is left is older than the last change, so the change is now.
    const less = observe(acknowledge(more, TODAY), [{ activity: act(TODAY, 80), latestAt: NOW - 1000 }], NOW + 9000, OLDEST);
    expect(less.days[TODAY]).toMatchObject({ changedAt: NOW + 9000 });
    // Everything deleted: nothing recited, still sent (to correct what was sent).
    const none = observe(acknowledge(less, TODAY), [{ activity: act(TODAY, 0, { minutes: 0 }), latestAt: null }], NOW + 9500, OLDEST);
    expect(none.days[TODAY].activity.recited).toBe(false);
    expect(pendingDays(none)).toEqual([TODAY]);
  });

  it('a change seen with the clock behind still moves forward', () => {
    const one = observe(newLedger(DEVICE), [{ activity: act(TODAY, 80), latestAt: NOW }], NOW, OLDEST);
    const back = observe(one, [{ activity: act(TODAY, 40), latestAt: NOW - 50 }], NOW - 100_000, OLDEST);
    expect(back.days[TODAY].changedAt).toBe(NOW + 1);
    expect(back.days[TODAY].revision).toBe(one.days[TODAY].revision + 1);
  });

  it('when today becomes yesterday its minutes are kept, and nothing is sent again', () => {
    const one = acknowledge(observe(newLedger(DEVICE), [{ activity: act(TODAY, 80, { minutes: 25 }), latestAt: NOW }], NOW, OLDEST), TODAY);
    const tomorrow = shiftDay(TODAY, 1);
    const next = observe(one, [{ activity: act(TODAY, 80, { minutes: null }), latestAt: NOW }], NOW + 86_400_000, oldestDay(tomorrow));
    expect(next).toBe(one);
    expect(pendingDays(next)).toEqual([]);
  });

  it('days that leave the window are forgotten', () => {
    const one = observe(newLedger(DEVICE), [{ activity: act(OLDEST, 10), latestAt: NOW }], NOW, OLDEST);
    expect(Object.keys(one.days)).toEqual([OLDEST]);
    const later = observe(one, [], NOW + 86_400_000, oldestDay(shiftDay(TODAY, 1)));
    expect(later.days).toEqual({});
  });

  it('pending days go newest first, at most what one upload takes', () => {
    let l: Ledger = newLedger(DEVICE);
    const days = Array.from({ length: 45 }, (_, i) => ({ activity: act(shiftDay(TODAY, -i), 10), latestAt: NOW }));
    l = observe(l, days, NOW, shiftDay(TODAY, -60));
    const pending = pendingDays(l);
    expect(pending).toHaveLength(UPLOAD_DAYS);
    expect(pending[0]).toBe(TODAY);
    expect(pending[1]).toBe(shiftDay(TODAY, -1));
  });

  it('acknowledged days are quiet until they change; forgetting sends each once more with its own revision', () => {
    const one = acknowledge(observe(newLedger(DEVICE), [{ activity: act(TODAY, 80), latestAt: NOW }], NOW, OLDEST), TODAY);
    expect(pendingDays(one)).toEqual([]);
    const again = forgetAcks(one);
    expect(pendingDays(again)).toEqual([TODAY]);
    expect(again.days[TODAY].revision).toBe(one.days[TODAY].revision);
  });

  it('reissue goes above every revision given out', () => {
    const one = observe(newLedger(DEVICE), [{ activity: act(TODAY, 80), latestAt: NOW }], NOW, OLDEST);
    const re = reissue(one, TODAY, NOW - 1);
    expect(re.days[TODAY].revision).toBe(one.revision + 1);
    expect(re.revision).toBe(one.revision + 1);
  });

  it('every field it sends is one put_activity reads', () => {
    const sql = fs.readFileSync(`${process.cwd()}/supabase/migrations/20261202100000_activity_devices.sql`, 'utf8');
    const one = observe(newLedger(DEVICE), [{ activity: act(TODAY, 80), latestAt: NOW }], NOW, OLDEST);
    for (const key of Object.keys(uploadOf(one.days[TODAY]))) expect(sql).toContain(`e ->> '${key}'`);
    expect(sql).toContain(`'^[A-Za-z0-9_-]{16,64}$'`);
    expect(sql).toContain('jsonb_array_length(p_days) > ' + UPLOAD_DAYS);
  });

  it('one day as put_activity takes it', () => {
    const one = observe(newLedger(DEVICE), [{ activity: act(TODAY, 80, { sectionsNew: 2, readLines: 15, minutes: 12 }), latestAt: NOW - 1.5 }], NOW, OLDEST);
    expect(uploadOf(one.days[TODAY])).toEqual({ day: TODAY, revision: NOW, changed_at: NOW - 2, minutes: 12, noor: 80, sections_new: 2, read_lines: 15, recited: true });
  });
});

describe('reading it back', () => {
  const make = () => 'fedcba9876543210fedcba';

  it('round-trips', () => {
    const one = observe(newLedger(DEVICE, 'u1'), [{ activity: act(TODAY, 80), latestAt: NOW }], NOW, OLDEST);
    expect(readLedger(JSON.stringify(one), 'u1', make)).toEqual(one);
  });

  it('nothing stored, or damaged: a new phone id', () => {
    for (const text of [null, '', '{', '[]', JSON.stringify({ v: 2, device: DEVICE, revision: 1, days: {} }), JSON.stringify({ v: 1, device: 'short', revision: 1, days: {} })]) {
      expect(readLedger(text, 'u1', make)).toEqual(newLedger('fedcba9876543210fedcba', 'u1'));
    }
  });

  it('another account keeps the phone id and its revisions, but no days', () => {
    const one = observe(newLedger(DEVICE, 'u1'), [{ activity: act(TODAY, 80), latestAt: NOW }], NOW, OLDEST);
    const other = readLedger(JSON.stringify(one), 'u2', make);
    expect(other).toEqual({ v: 1, device: DEVICE, revision: one.revision, user: 'u2', days: {} });
  });

  it('a damaged day is dropped, the rest kept', () => {
    const one = observe(newLedger(DEVICE, 'u1'), [{ activity: act(TODAY, 80), latestAt: NOW }], NOW, OLDEST);
    const raw = JSON.parse(JSON.stringify(one));
    raw.days['2026-12-01'] = { activity: { day: '2026-12-01', noor: -1 }, changedAt: 1, revision: 1, acked: null };
    raw.days['nonsense'] = raw.days[TODAY];
    raw.days['2026-11-30'] = { ...raw.days[TODAY] };
    expect(Object.keys(readLedger(JSON.stringify(raw), 'u1', make).days)).toEqual([TODAY]);
  });
});
