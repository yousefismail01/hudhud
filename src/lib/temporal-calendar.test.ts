/**
 * Weeks, months and reminders across time zones and clock changes: lib/calendar (Monday-first weeks) and lib/reminders'
 * pure scheduling. The zone is changed on the worker's own process (Jest gives a test file a copy of `process.env`,
 * where TZ does nothing); the host's `Function` is reached through `Buffer`, which is the host's.
 */
import { columnOf, monthGrid, sameWeek, weekDaysOf, weekEndOf, weekStartOf } from '@/lib/calendar';
import { diffReminders, planReminders, type ReminderInput, signatureOf } from '@/lib/reminders';
import { dayKey, nextMidnight, resetDayCache, shiftDay, weekdayOf } from '@/lib/strength';

const host = (globalThis as unknown as { Buffer: { constructor: FunctionConstructor } }).Buffer.constructor('return process')() as NodeJS.Process;
const HOME = host.env.TZ ?? 'America/New_York';
const zone = (tz: string) => {
  host.env.TZ = tz;
  resetDayCache();
};
afterEach(() => zone(HOME));

const ZONES = ['America/New_York', 'Asia/Tokyo', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Australia/Lord_Howe', 'Asia/Kathmandu'];

describe('Monday-first weeks and months, in every zone', () => {
  test.each(ZONES)('%s: weeks over month and year ends and clock-change days are seven consecutive keys', (tz) => {
    zone(tz);
    expect(weekStartOf('2026-11-30')).toBe('2026-11-30'); // a Monday
    expect(weekEndOf('2026-11-30')).toBe('2026-12-06');
    expect(weekStartOf('2026-11-29')).toBe('2026-11-23'); // a Sunday ends its week
    expect(columnOf('2026-11-29')).toBe(6);
    expect(weekDaysOf('2027-01-01')).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
    expect(weekDaysOf('2026-03-08')).toEqual(['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07', '2026-03-08']);
    expect(weekDaysOf('2026-11-01')).toEqual(['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01']);
    expect(sameWeek('2026-02-28', '2026-03-01')).toBe(true);
    expect(sameWeek('2026-03-01', '2026-03-02')).toBe(false);
    const march = monthGrid('2026-03-01', '2026-03-31');
    expect(march.length % 7).toBe(0);
    expect([march[0], march.at(-1)]).toEqual(['2026-02-23', '2026-04-05']);
    expect(march.every((d, i) => i === 0 || d === shiftDay(march[i - 1], 1))).toBe(true);
    expect(march.filter((_, i) => i % 7 === 0).every((d) => weekdayOf(d) === 1)).toBe(true);
    // Leap day and its week.
    expect(weekDaysOf('2028-02-29')[0]).toBe('2028-02-28');
  });

  test('the same keys give the same weeks whatever the zone (keys are calendar days, never instants)', () => {
    const answers = ZONES.map((tz) => {
      zone(tz);
      return [weekStartOf('2026-12-02'), monthGrid('2026-12-01', '2026-12-31').join(), shiftDay('2026-03-07', 2), shiftDay('2026-10-31', 2)];
    });
    expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1);
  });

  test('clock-change days in New York: midnight to midnight is 23 and 25 hours, and the key moves by one day', () => {
    zone('America/New_York');
    const spring = new Date(2026, 2, 8).getTime();
    expect((nextMidnight(spring) - spring) / 3_600_000).toBe(23);
    const fall = new Date(2026, 10, 1).getTime();
    expect((nextMidnight(fall) - fall) / 3_600_000).toBe(25);
    expect(dayKey(nextMidnight(spring))).toBe('2026-03-09');
    expect(dayKey(nextMidnight(fall) - 1)).toBe('2026-11-01');
  });

  test('the day cache follows a change of zone only once reset (CLAUDE.md: the store resets on return and at midnight)', () => {
    zone('America/New_York');
    const t = Date.UTC(2026, 10, 17, 3); // 22:00 on the 16th in New York, 12:00 on the 17th in Tokyo
    expect(dayKey(t)).toBe('2026-11-16');
    host.env.TZ = 'Asia/Tokyo';
    // Not reset: the cached New York day is still answered.
    expect(dayKey(t)).toBe('2026-11-16');
    resetDayCache();
    expect(dayKey(t)).toBe('2026-11-17');
  });
});

describe('reminders across a change of zone and clock changes (lib/reminders)', () => {
  const input = (now: number, minutes = 6 * 60 + 30): ReminderInput => ({
    now,
    days: [true, true, true, true, true, true, true],
    time: { part: 'fajr', minutes },
    reminders: { on: true, streak: true },
    today: [],
    recitedToday: true,
    streak: 3,
    minutes: 20,
  });
  const local = (r: { at: number }) => {
    const d = new Date(r.at);
    return `${dayKey(r.at)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  test('after flying east the window is rebuilt at the chosen local time in the new zone, ids by its local days', () => {
    zone('America/New_York');
    const now = Date.UTC(2026, 10, 17, 1); // 20:00 on the 16th in New York
    const ny = planReminders(input(now));
    expect(ny.filter((r) => r.kind === 'daily').map(local)).toEqual(['2026-11-17 06:30', '2026-11-18 06:30', '2026-11-19 06:30', '2026-11-20 06:30', '2026-11-21 06:30', '2026-11-22 06:30']);
    zone('Asia/Tokyo'); // 10:00 on the 17th
    const tokyo = planReminders(input(now));
    expect(tokyo.filter((r) => r.kind === 'daily').map(local)).toEqual(['2026-11-18 06:30', '2026-11-19 06:30', '2026-11-20 06:30', '2026-11-21 06:30', '2026-11-22 06:30', '2026-11-23 06:30']);
    // Rescheduling: every New York reminder whose instant moved is cancelled and scheduled again; none is doubled.
    const scheduled = ny.map((r) => ({ id: r.id, signature: signatureOf(r) }));
    const diff = diffReminders(scheduled, tokyo);
    const wantedIds = new Set(tokyo.map((r) => r.id));
    expect(diff.schedule.map((r) => r.id).sort()).toEqual([...wantedIds].sort());
    for (const s of scheduled) expect(diff.cancel.includes(s.id) || !wantedIds.has(s.id) || diff.schedule.some((r) => r.id === s.id)).toBe(true);
    // Applying the diff leaves exactly what is wanted, and a second pass changes nothing.
    const after = [...scheduled.filter((s) => !diff.cancel.includes(s.id)), ...diff.schedule.map((r) => ({ id: r.id, signature: signatureOf(r) }))];
    expect(after.map((s) => s.id).sort()).toEqual(tokyo.map((r) => r.id).sort());
    expect(diffReminders(after, tokyo)).toEqual({ cancel: [], schedule: [] });
  });

  test('FINDING: a reminder already scheduled is not moved by a change of zone until the app reschedules', () => {
    // planReminders gives instants: a reminder made in New York for 06:30 fires at 06:30 New York time wherever the
    // phone is, until a launch, foreground or midnight runs the reschedule (state/reminders). Asserted here as the rule.
    zone('America/New_York');
    const now = Date.UTC(2026, 10, 17, 1);
    const [first] = planReminders(input(now)).filter((r) => r.kind === 'daily');
    zone('Asia/Tokyo');
    expect(local(first)).toBe('2026-11-17 20:30');
  });

  test('spring forward: 06:30 is 06:30 local; a time in the missing hour (02:30) becomes 03:30', () => {
    zone('America/New_York');
    const now = new Date(2026, 2, 7, 12).getTime();
    expect(planReminders(input(now)).filter((r) => r.kind === 'daily').slice(0, 2).map(local)).toEqual(['2026-03-08 06:30', '2026-03-09 06:30']);
    const missing = planReminders(input(now, 2 * 60 + 30)).filter((r) => r.kind === 'daily');
    // FINDING (benign): the JS Date rule moves a nonexistent local time forward by the hour.
    expect(missing.slice(0, 2).map(local)).toEqual(['2026-03-08 03:30', '2026-03-09 02:30']);
  });

  test('fall back: 01:30 happens twice; one reminder that day, at the first', () => {
    zone('America/New_York');
    const now = new Date(2026, 9, 31, 12).getTime();
    const daily = planReminders(input(now, 90)).filter((r) => r.kind === 'daily');
    expect(daily.filter((r) => dayKey(r.at) === '2026-11-01')).toHaveLength(1);
    const sunday = daily.find((r) => dayKey(r.at) === '2026-11-01')!;
    // The first 01:30 (EDT, UTC-4).
    expect(new Date(sunday.at).toISOString()).toBe('2026-11-01T05:30:00.000Z');
    expect(new Set(daily.map((r) => r.id)).size).toBe(daily.length);
  });

  test('over the date line (Pago Pago to Kiritimati) the window starts on the new local day, ids never repeat', () => {
    zone('Pacific/Pago_Pago');
    const now = Date.UTC(2026, 10, 23, 10, 30); // 23:30 on the 22nd
    const before = planReminders(input(now));
    zone('Pacific/Kiritimati'); // 00:30 on the 24th
    const after = planReminders(input(now));
    // The 24th is today there, worded from today's plan (empty here: no reminder); the window runs from the 25th.
    expect(after.filter((r) => r.kind === 'daily').map(local)[0]).toBe('2026-11-25 06:30');
    expect(after.filter((r) => r.kind === 'streak').map(local)[0]).toBe('2026-11-25 21:00');
    expect(new Set(after.map((r) => r.id)).size).toBe(after.length);
    expect(before.some((r) => r.id.endsWith('2026-11-23'))).toBe(true);
    expect(after.some((r) => r.id.endsWith('2026-11-23'))).toBe(false);
  });
});
