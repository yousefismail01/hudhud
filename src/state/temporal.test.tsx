/**
 * Time at the store: time-zone changes between recitations, the date line, clock-change days, midnight, a recitation
 * across midnight, and what each does to the plan, the log's day keys, the streak and the freezes. The real store over
 * a real SQLite (state/testing-store). The zone is changed as a phone changes it: TZ moves while the app
 * is in the background, and the store's own return to the foreground calls `resetDayCache` (CLAUDE.md, "Due is a
 * calendar day"). Every time here is built in UTC, so it means one instant whatever zone is set.
 */
import { DEFAULT_SETTINGS, type PlanSettings } from '@/lib/plan';
import type { KnownPart } from '@/lib/parts';
import { dayKey, resetDayCache } from '@/lib/strength';
import { closeStore, type Harness, mountStore, mustSave } from '@/state/testing-store';

/**
 * Jest gives each test file a copy of `process.env`, so setting TZ there changes nothing. The worker's own process is
 * reached through a function of the host's realm (`Buffer` is the host's); setting TZ on it is what a phone's change of
 * zone is to `Date`: every local conversion follows at once.
 */
const host = (globalThis as unknown as { Buffer: { constructor: FunctionConstructor } }).Buffer.constructor('return process')() as NodeJS.Process;
const HOME = host.env.TZ ?? 'America/New_York';
const setZone = (tz: string) => {
  host.env.TZ = tz;
};
const zone = (tz: string) => {
  setZone(tz);
  resetDayCache();
};
const utc = (y: number, m: number, d: number, h = 0, min = 0) => Date.UTC(y, m - 1, d, h, min);
const NO_AUTO_HEART = JSON.stringify({ items: [], settledSince: {}, declined: {}, auto: Object.fromEntries(Array.from({ length: 114 }, (_, i) => [i + 1, '2000-01-01'])) });
const GOAL: Partial<PlanSettings> = { goal: 'parts', goalJuz: [29, 30] };

let h: Harness;
let opened: Harness[] = [];
afterEach(async () => {
  for (const each of opened) await closeStore(each);
  opened = [];
  zone(HOME);
});

/** Set up on `time` (an instant), Juz 30 solid, reviewed three days before. */
async function setUp(time: number, settings: Partial<PlanSettings> = {}): Promise<Harness> {
  h = await mountStore(time);
  opened.push(h);
  h.corrupt('by_heart', NO_AUTO_HEART);
  await h.restart();
  const parts: KnownPart[] = [{ juz: [30], confidence: 'solid', reviewedAt: time - 3 * 86_400_000 }];
  await h.act((s) => s.finishOnboarding({ ...DEFAULT_SETTINGS, ...GOAL, ...settings }, parts));
  return h;
}

/** A flight: the app in the background, the clock at `time`, the phone in `tz`, then back to the foreground. */
async function fly(tz: string, time: number): Promise<void> {
  await h.background();
  h.setTime(time);
  setZone(tz);
  await h.foreground();
}

const logDays = () => h.rows<{ day: string }>('SELECT day FROM review_log ORDER BY id').map((r) => r.day);
const recite = async (id = 'old') => {
  return mustSave(await h.act((s) => s.completeTask(id, 'solid')));
};

describe('a change of time zone between recitations', () => {
  test('eastward across midnight (New York to Tokyo): a new day and plan, yesterday keeps its row, the streak goes on', async () => {
    zone('America/New_York');
    await setUp(utc(2026, 11, 16, 17)); // 12:00 in New York
    h.setTime(utc(2026, 11, 17, 1)); // 20:00 on the 16th in New York
    await recite();
    expect(logDays()).toEqual(['2026-11-16']);

    await fly('Asia/Tokyo', utc(2026, 11, 17, 2)); // 11:00 on the 17th in Tokyo
    expect(dayKey(h.store.now)).toBe('2026-11-17');
    expect(h.savedPlan('2026-11-17')).not.toBeNull();
    expect(h.store.plan.every((t) => !t.done)).toBe(true);
    // The row recited in New York keeps the day it was recited on.
    expect(logDays()).toEqual(['2026-11-16']);
    expect(h.store.log.map((r) => r.day)).toEqual(['2026-11-16']);
    expect(h.store.streak).toBe(1);
    expect((await recite()).streak).toBe(2);
    expect(logDays()).toEqual(['2026-11-16', '2026-11-17']);
    // A relaunch in Tokyo reads the same.
    await h.restart();
    expect(h.store.streak).toBe(2);
    expect(dayKey(h.store.now)).toBe('2026-11-17');
  });

  test('westward back over midnight (New York to Honolulu): the phone is on the day before again', async () => {
    zone('America/New_York');
    await setUp(utc(2026, 11, 16, 17));
    await recite(); // the 16th
    await h.advanceTo(utc(2026, 11, 17, 5, 30)); // 00:30 on the 17th in New York: midnight built the 17th
    expect(dayKey(h.store.now)).toBe('2026-11-17');
    await recite(); // the 17th
    expect(logDays()).toEqual(['2026-11-16', '2026-11-17']);

    await fly('Pacific/Honolulu', utc(2026, 11, 17, 6)); // 20:00 on the 16th in Honolulu
    // Today is the 16th again: its own saved plan is loaded, with what was recited on it done.
    expect(dayKey(h.store.now)).toBe('2026-11-16');
    expect(h.store.plan.find((t) => t.id === 'old')?.done).toBe(true);
    // Rows never move between days; a row for "tomorrow" is kept as it was.
    expect(logDays()).toEqual(['2026-11-16', '2026-11-17']);
    // FINDING: the streak counts back from today, so the row on the 17th is not seen until the 17th comes again.
    expect(h.store.streak).toBe(1);
    expect(h.store.freezes).toBe(0);
    await h.advanceTo(utc(2026, 11, 17, 10, 30)); // 00:30 on the 17th in Honolulu
    expect(dayKey(h.store.now)).toBe('2026-11-17');
    expect(h.store.streak).toBe(2);
    expect(logDays()).toEqual(['2026-11-16', '2026-11-17']);
  });

  test('back and forth over the day line keeps every row on its day, and a freeze is spent at most once', async () => {
    zone('America/New_York');
    await setUp(utc(2026, 11, 16, 17));
    // Seven days recited, the app left open: a freeze earned.
    for (let d = 0; d < 7; d++) {
      await h.advanceTo(utc(2026, 11, 16 + d, 17));
      await recite();
    }
    expect(h.store.freezes).toBe(1);
    const days = logDays();
    // The 23rd is missed. On the 24th the phone goes round the world, coming forward in each zone.
    // Every stop is on the 24th where it is (Tokyo at 23:30, Honolulu at 04:50).
    for (const [tz, minute] of [['America/New_York', 0], ['Asia/Tokyo', 30], ['Europe/London', 40], ['Pacific/Honolulu', 50], ['America/New_York', 70]] as const) {
      await fly(tz, utc(2026, 11, 24, 14, minute));
      expect(logDays()).toEqual(days);
      expect(h.store.freezes).toBe(0);
      expect([...h.store.frozenDays]).toEqual(['2026-11-23']);
      expect(h.json<{ held: number }>('freezes')?.held).toBe(0);
    }
    expect(h.store.streak).toBe(7);

    // Tokyo's midnight passes (the 25th there): the 24th is missed too, one freeze cannot cover two days.
    await fly('Asia/Tokyo', utc(2026, 11, 24, 15, 30));
    const tokyo = { freezes: h.store.freezes, frozen: [...h.store.frozenDays], streak: h.store.streak };
    // Back west to Honolulu, where it is the 24th again.
    await fly('Pacific/Honolulu', utc(2026, 11, 24, 15, 40));
    const back = { freezes: h.store.freezes, frozen: [...h.store.frozenDays], streak: h.store.streak, day: dayKey(h.store.now) };
    expect(tokyo).toEqual({ freezes: 1, frozen: [], streak: 0 });
    // FINDING: back on the 24th the settlement made on the 25th stands until something is recited: the streak shows 0 and
    // the freeze is not spent again, though settling on the 24th directly (above) kept it. The recitation re-settles it.
    expect(back).toEqual({ freezes: 1, frozen: [], streak: 0, day: '2026-11-24' });
    const result = await recite();
    expect({ streak: result.streak, freezes: h.store.freezes }).toEqual({ streak: 8, freezes: 0 });
    expect([...h.store.frozenDays]).toEqual(['2026-11-23']);
  });
});

describe('the date line (Pago Pago, UTC-11, and Kiritimati, UTC+14)', () => {
  test('eastward over the line skips a calendar day: the skipped day is excused (travel), no freeze is spent', async () => {
    zone('Pacific/Pago_Pago');
    await setUp(utc(2026, 11, 16, 23)); // 12:00 on the 16th in Pago Pago
    for (let d = 0; d < 7; d++) {
      await h.advanceTo(utc(2026, 11, 16 + d, 23));
      await recite();
    }
    expect(h.store.freezes).toBe(1);
    expect(logDays().at(-1)).toBe('2026-11-22');
    // 23:30 on the 22nd in Pago Pago is 00:30 on the 24th in Kiritimati: the 23rd never happens on this phone.
    await fly('Pacific/Kiritimati', utc(2026, 11, 23, 10, 30));
    expect(dayKey(h.store.now)).toBe('2026-11-24');
    // The skipped 23rd is a date the flight took away (lib/travel, owner 2026-12-02): passed over, not missed, not recited.
    expect(h.store.travel).toEqual(['2026-11-23']);
    expect(h.json<string[]>('travel_days')).toEqual(['2026-11-23']);
    expect([...h.store.frozenDays]).toEqual([]);
    expect(h.store.freezes).toBe(1);
    expect(h.store.streak).toBe(7);
    expect((await recite()).streak).toBe(8);
    // A relaunch judges it the same way.
    await h.restart();
    expect(h.store.streak).toBe(8);
    expect(h.store.freezes).toBe(1);
  });

  test('eastward over the line with no freeze held: the streak goes on over the day the reciter never had', async () => {
    zone('Pacific/Pago_Pago');
    await setUp(utc(2026, 11, 16, 23));
    await recite();
    await h.advanceTo(utc(2026, 11, 17, 23));
    await recite();
    expect(h.store.streak).toBe(2);
    await fly('Pacific/Kiritimati', utc(2026, 11, 18, 10, 30)); // 00:30 on the 19th; the 18th is skipped
    expect(dayKey(h.store.now)).toBe('2026-11-19');
    expect(h.store.travel).toEqual(['2026-11-18']);
    expect(h.store.streak).toBe(2);
    expect((await recite()).streak).toBe(3);
    expect(logDays()).toEqual(['2026-11-16', '2026-11-17', '2026-11-19']);
  });

  test('westward over the line repeats a day: the plan of the repeated day is the one already worked, nothing is credited twice', async () => {
    zone('Pacific/Kiritimati');
    await setUp(utc(2026, 11, 16, 22)); // 12:00 on the 17th in Kiritimati
    await recite(); // the 17th
    expect(logDays()).toEqual(['2026-11-17']);
    await fly('Pacific/Pago_Pago', utc(2026, 11, 17, 2)); // 15:00 on the 16th in Pago Pago
    expect(dayKey(h.store.now)).toBe('2026-11-16');
    // The 16th had no plan: one is built for it.
    expect(h.savedPlan('2026-11-16')).not.toBeNull();
    expect(logDays()).toEqual(['2026-11-17']);
    // The 17th comes again a day later: its saved plan, with the old review done, not a second one.
    await h.advanceTo(utc(2026, 11, 17, 11, 30)); // 00:30 on the 17th in Pago Pago
    expect(dayKey(h.store.now)).toBe('2026-11-17');
    expect(h.store.plan.find((t) => t.id === 'old')?.done).toBe(true);
    expect(await h.act((s) => s.completeTask('old', 'solid'))).toEqual({ refused: 'already' });
    expect(logDays()).toEqual(['2026-11-17']);
  });
});

describe('clock-change days in New York', () => {
  test.each([
    ['spring forward, a 23-hour day', 3, 7, ['2026-03-08', '2026-03-09', '2026-03-10']],
    ['fall back, a 25-hour day', 10, 31, ['2026-11-01', '2026-11-02', '2026-11-03']],
  ] as const)('%s: midnight comes at local midnight, each new day is planned once, the streak counts calendar days', async (_name, month, day, next) => {
    zone('America/New_York');
    await setUp(new Date(2026, month - 1, day, 12).getTime());
    await recite();
    h.clearWrites();
    for (let i = 1; i <= 3; i++) {
      const midnight = new Date(2026, month - 1, day + i).getTime();
      await h.advanceTo(midnight + 60_000);
      expect(dayKey(h.store.now)).toBe(next[i - 1]);
      expect(new Date(h.store.now).getHours()).toBe(0);
      await recite();
    }
    expect(h.written(/INSERT INTO daily_plan/).filter((w) => w.params[1] && JSON.parse(w.params[1] as string).every((t: { done: boolean }) => !t.done)).map((w) => w.params[0])).toEqual([...next]);
    expect(logDays()).toEqual([dayKey(new Date(2026, month - 1, day, 12).getTime()), ...next]);
    expect(h.store.streak).toBe(4);
  });
});

describe('a recitation across midnight (lib/recitation resolveRecitationDay)', () => {
  test('begun at 23:58 and finished after midnight built the new day: credited to the day it began, the new day untouched', async () => {
    zone('America/New_York');
    await setUp(utc(2026, 11, 16, 17));
    const began = utc(2026, 11, 17, 4, 58); // 23:58 on the 16th
    await h.advanceTo(utc(2026, 11, 17, 5, 2)); // 00:02 on the 17th
    expect(dayKey(h.store.now)).toBe('2026-11-17');
    expect(await h.act((s) => s.completeTask('old', 'solid', began, 240))).not.toBeNull();
    expect(logDays()).toEqual(['2026-11-16']);
    expect(h.savedPlan('2026-11-16')!.find((t) => t.id === 'old')?.done).toBe(true);
    expect(h.store.plan.find((t) => t.id === 'old')?.done).toBe(false);
    expect(h.savedPlan('2026-11-17')!.every((t) => !t.done)).toBe(true);
  });

  test('a screen left open two days: credited to today, never to a settled day', async () => {
    zone('America/New_York');
    await setUp(utc(2026, 11, 16, 17));
    const began = utc(2026, 11, 16, 18);
    await h.advanceTo(utc(2026, 11, 18, 17));
    expect(await h.act((s) => s.completeTask('old', 'solid', began, 240))).not.toBeNull();
    expect(logDays()).toEqual(['2026-11-18']);
  });

  test('a zone change during a recitation: the day it began is read in the zone the phone is in when it is saved', async () => {
    zone('America/New_York');
    await setUp(utc(2026, 11, 16, 17));
    const began = utc(2026, 11, 17, 3); // 22:00 on the 16th in New York; 12:00 on the 17th in Tokyo
    await fly('Asia/Tokyo', utc(2026, 11, 17, 3, 20));
    expect(dayKey(h.store.now)).toBe('2026-11-17');
    expect(await h.act((s) => s.completeTask('old', 'solid', began, 600))).not.toBeNull();
    // Began "today" in Tokyo: the 17th, not the New York day it began on.
    expect(logDays()).toEqual(['2026-11-17']);
    expect(h.savedPlan('2026-11-16')!.find((t) => t.id === 'old')?.done).toBe(false);
  });
});

describe('the clock set by hand (lib/travel)', () => {
  test('set forward in the same zone: the dates jumped are lived days, missed as usual (no travel excuse)', async () => {
    zone('America/New_York');
    await setUp(utc(2026, 11, 16, 17));
    await recite();
    await h.advanceTo(utc(2026, 11, 17, 17));
    await recite();
    expect(h.store.streak).toBe(2);
    await h.background();
    h.setTime(utc(2026, 11, 19, 17)); // two days on, same offset
    await h.foreground();
    expect(h.store.travel).toEqual([]);
    expect(h.store.streak).toBe(0);
  });

  test('set back: a recitation is credited to the day the phone had reached, never a missed day before it', async () => {
    zone('America/New_York');
    await setUp(utc(2026, 11, 16, 17));
    await recite(); // the 16th
    await h.advanceTo(utc(2026, 11, 18, 17)); // the 17th missed; the phone reaches the 18th
    expect(h.store.streak).toBe(0);
    await h.background();
    h.setTime(utc(2026, 11, 17, 17)); // the clock set back a day
    await h.foreground();
    expect(dayKey(h.store.now)).toBe('2026-11-17');
    await recite();
    // Not the 17th: the day the phone had already reached.
    expect(logDays()).toEqual(['2026-11-16', '2026-11-18']);
    // And Today does not offer the same task again.
    expect(h.store.plan.find((t) => t.id === 'old')?.done).toBe(true);
    expect(await h.act((s) => s.completeTask('old', 'solid'))).toEqual({ refused: 'already' });
  });

  test('a small step back (the clock synchronising) changes nothing', async () => {
    zone('America/New_York');
    await setUp(utc(2026, 11, 16, 17));
    await h.background();
    h.setTime(utc(2026, 11, 16, 16, 40)); // twenty minutes back
    await h.foreground();
    await recite();
    expect(logDays()).toEqual(['2026-11-16']);
    expect(h.store.travel).toEqual([]);
  });
});

describe('daylight saving (New York, 2026-11-01 back an hour)', () => {
  test('the clock change excuses nothing and keeps one plan for the day', async () => {
    zone('America/New_York');
    await setUp(utc(2026, 10, 31, 16));
    await recite();
    await h.advanceTo(utc(2026, 11, 1, 16));
    await recite();
    expect(h.store.travel).toEqual([]);
    expect(h.store.streak).toBe(2);
    expect(logDays()).toEqual(['2026-10-31', '2026-11-01']);
  });
});
