import type { Task } from '@/lib/plan';
import {
  DAY_PARTS,
  diffReminders,
  planReminders,
  readReminders,
  readTimeOfDay,
  REMINDER_PREFIX,
  REMINDERS_OFF,
  type ReminderInput,
  signatureOf,
  stepTime,
  streakTime,
  todayLine,
  WINDOW_DAYS,
} from '@/lib/reminders';

const task = (kind: Task['kind'], extra: Partial<Task> = {}): Task => ({
  id: kind,
  kind,
  title: kind,
  subtitle: '',
  ranges: [{ start: 10, end: 14 }],
  noor: 10,
  minutes: 10,
  done: false,
  unit: 'passage',
  ...extra,
});

// Monday 16 November 2026, 8 am in New York (tests run with TZ=America/New_York).
const MONDAY_8AM = new Date(2026, 10, 16, 8, 0).getTime();
const EVERY_DAY = [true, true, true, true, true, true, true];
const base: ReminderInput = {
  now: MONDAY_8AM,
  days: EVERY_DAY,
  time: { part: 'evening', minutes: 20 * 60 },
  reminders: { on: true, streak: true },
  today: [task('old'), task('new')],
  recitedToday: false,
  streak: 5,
  minutes: 30,
};
const local = (ms: number) => {
  const d = new Date(ms);
  return { day: d.getDate(), weekday: d.getDay(), hour: d.getHours(), minute: d.getMinutes() };
};

describe('reading what was saved', () => {
  it('reads a time of day and fills a missing clock from the part', () => {
    expect(readTimeOfDay({ part: 'fajr', minutes: 345 })).toEqual({ part: 'fajr', minutes: 345 });
    expect(readTimeOfDay({ part: 'midday' })).toEqual({ part: 'midday', minutes: DAY_PARTS.midday.minutes });
    expect(readTimeOfDay({ part: 'other', minutes: 5000 })).toEqual({ part: 'other', minutes: 1439 });
  });

  it('drops what it cannot read', () => {
    for (const bad of [null, undefined, 'fajr', 3, {}, { part: 'dawn', minutes: 300 }, { part: 4 }]) expect(readTimeOfDay(bad)).toBeNull();
  });

  it('keeps reminders off unless they were turned on', () => {
    expect(readReminders(undefined)).toEqual(REMINDERS_OFF);
    expect(readReminders('yes')).toEqual(REMINDERS_OFF);
    expect(readReminders({ on: 'true' })).toEqual({ on: false, streak: true });
    expect(readReminders({ on: true, streak: false })).toEqual({ on: true, streak: false });
  });
});

describe('the clock', () => {
  it('steps by quarter hours and wraps round midnight', () => {
    expect(stepTime(6 * 60 + 30, 15)).toBe(6 * 60 + 45);
    expect(stepTime(0, -15)).toBe(23 * 60 + 45);
    expect(stepTime(23 * 60 + 45, 15)).toBe(0);
    expect(stepTime(6 * 60 + 37, 0)).toBe(6 * 60 + 30);
  });

  it('puts the streak reminder in the evening, after the daily one, never late at night', () => {
    expect(streakTime(6 * 60 + 30)).toBe(21 * 60);
    expect(streakTime(20 * 60)).toBe(22 * 60);
    expect(streakTime(21 * 60)).toBe(23 * 60);
    expect(streakTime(22 * 60)).toBeNull();
  });
});

describe("today's line", () => {
  it('says what is waiting in a few words, with the minutes', () => {
    expect(todayLine([task('old', { minutes: 12 }), task('new', { minutes: 8 })])).toBe('Old review and 5 new ayahs · 20 min');
    expect(todayLine([task('old'), task('recent'), task('new', { ranges: [{ start: 1, end: 1 }] })])).toBe('Review and 1 new ayah · 30 min');
    expect(todayLine([task('recent'), task('rescue')])).toBe('Recent review and a weak spot · 20 min');
    expect(todayLine([task('new', { relearn: true })])).toBe('Relearning · 10 min');
    expect(todayLine([task('new', { part: { ayah: 282, index: 2, of: 4 } })])).toBe('Part of a long ayah · 10 min');
  });

  it('leaves out what is done, and is null when all of it is', () => {
    expect(todayLine([task('old', { done: true }), task('new')])).toBe('5 new ayahs · 10 min');
    expect(todayLine([task('old', { done: true }), task('new', { done: true })])).toBeNull();
    expect(todayLine([])).toBeNull();
  });

  it('never reminds of an optional extra ("Do more"), and after "Today only" names only what is left', () => {
    expect(todayLine([task('old', { done: true }), task('new', { done: true }), task('new', { id: 'extra-1', extra: true })])).toBeNull();
    expect(todayLine([task('old', { done: true }), task('old', { id: 'extra-1', extra: true }), task('new')])).toBe('5 new ayahs · 10 min');
    // "Only review today": new work was skipped out of the plan, so the line is review alone.
    expect(todayLine([task('old'), task('recent')])).toBe('Review · 20 min');
  });
});

describe('reading in the reminder', () => {
  it("adds what is left of today's reading beside hifz, with its minutes", () => {
    expect(todayLine([task('old', { minutes: 12 })], { minutes: 25 })).toBe('Old review and reading · 37 min');
    expect(todayLine([task('old', { done: true })], { minutes: 25 })).toBe("Today's reading · 25 min");
  });

  it('reminds a reading-only reciter of the portion, and not once it is read', () => {
    expect(todayLine([], { minutes: 25 })).toBe("Today's reading · 25 min");
    expect(todayLine([], null)).toBeNull();
    const pending = planReminders({ ...base, today: [], reading: { minutes: 25 }, readingOnly: true });
    const daily = pending.filter((r) => r.kind === 'daily');
    expect(daily[0].body).toBe("Today's reading · 25 min");
    expect(daily[1].body).toBe("Today's reading is ready");
    const read = planReminders({ ...base, today: [], reading: null, readingOnly: true, recitedToday: true });
    expect(read.filter((r) => r.kind === 'daily').every((r) => local(r.at).day !== 16)).toBe(true);
  });
});

describe('planning reminders', () => {
  it('plans nothing while reminders are off', () => {
    expect(planReminders({ ...base, reminders: { on: false, streak: true } })).toEqual([]);
  });

  it("reminds daily at the chosen time across the window, worded from today's plan today", () => {
    const daily = planReminders({ ...base, reminders: { on: true, streak: false } });
    expect(daily).toHaveLength(WINDOW_DAYS);
    expect(daily.map((r) => local(r.at).day)).toEqual([16, 17, 18, 19, 20, 21, 22]);
    for (const r of daily) expect(local(r.at)).toMatchObject({ hour: 20, minute: 0 });
    expect(daily[0]).toMatchObject({ id: `${REMINDER_PREFIX}daily:2026-11-16`, title: 'Time to recite', body: 'Old review and 5 new ayahs · 20 min' });
    expect(daily[1].body).toBe('Your plan is ready · 30 min');
    expect(new Set(daily.map((r) => r.id)).size).toBe(daily.length);
  });

  it('skips rest days', () => {
    // Fridays (5) and Saturdays (6) off.
    const days = [true, true, true, true, true, false, false];
    const daily = planReminders({ ...base, days, reminders: { on: true, streak: false } });
    expect(daily.map((r) => local(r.at).weekday)).toEqual([1, 2, 3, 4, 0]);
  });

  it('plans nothing for today once its tasks are all done, or once its time has passed', () => {
    const done = planReminders({ ...base, today: [task('old', { done: true })], recitedToday: true, reminders: { on: true, streak: false } });
    expect(done[0].id).toBe(`${REMINDER_PREFIX}daily:2026-11-17`);
    const late = planReminders({ ...base, now: new Date(2026, 10, 16, 20, 30).getTime(), reminders: { on: true, streak: false } });
    expect(late[0].id).toBe(`${REMINDER_PREFIX}daily:2026-11-17`);
  });

  it('plans nothing for today when nothing is pending (all skipped, or nothing due)', () => {
    expect(planReminders({ ...base, today: [], reminders: { on: true, streak: false } })[0].id).toBe(`${REMINDER_PREFIX}daily:2026-11-17`);
  });

  it('protects a streak in the evening only while nothing is recited', () => {
    const all = planReminders(base);
    const streak = all.filter((r) => r.kind === 'streak');
    expect(streak).toHaveLength(1);
    expect(streak[0]).toMatchObject({ id: `${REMINDER_PREFIX}streak:2026-11-16`, title: 'Keep your 5-day streak' });
    expect(local(streak[0].at)).toMatchObject({ day: 16, hour: 22, minute: 0 });
    // In time order.
    expect(all.map((r) => r.at)).toEqual([...all.map((r) => r.at)].sort((a, b) => a - b));
  });

  it("moves the streak reminder to tomorrow once today is recited, and leaves it out when there is no streak", () => {
    const recited = planReminders({ ...base, recitedToday: true, streak: 6 }).filter((r) => r.kind === 'streak');
    expect(recited.map((r) => r.id)).toEqual([`${REMINDER_PREFIX}streak:2026-11-17`]);
    expect(recited[0].title).toBe('Keep your 6-day streak');
    expect(planReminders({ ...base, streak: 0 }).filter((r) => r.kind === 'streak')).toEqual([]);
    expect(planReminders({ ...base, reminders: { on: true, streak: false } }).filter((r) => r.kind === 'streak')).toEqual([]);
  });

  it('keeps a streak reminder for tomorrow after a rest day today', () => {
    const days = [true, false, true, true, true, true, true]; // Monday off
    const streak = planReminders({ ...base, days }).filter((r) => r.kind === 'streak');
    expect(streak.map((r) => r.id)).toEqual([`${REMINDER_PREFIX}streak:2026-11-17`]);
  });

  it('stays far below the 64 notifications iOS keeps', () => {
    expect(planReminders({ ...base, recitedToday: true }).length).toBeLessThanOrEqual(2 * WINDOW_DAYS);
  });
});

describe('scheduling the difference', () => {
  const wanted = planReminders(base);
  const scheduled = (list = wanted) => list.map((r) => ({ id: r.id, signature: signatureOf(r) }));

  it('schedules everything the first time', () => {
    expect(diffReminders([], wanted)).toEqual({ cancel: [], schedule: wanted });
  });

  it('changes nothing when run again', () => {
    expect(diffReminders(scheduled(), wanted)).toEqual({ cancel: [], schedule: [] });
  });

  it('replaces only what changed, and cancels what is no longer wanted', () => {
    const after = planReminders({ ...base, today: [task('old', { done: true }), task('new')], recitedToday: true });
    const { cancel, schedule } = diffReminders(scheduled(), after);
    // Today's line changed and today's streak reminder is no longer wanted; tomorrow's streak reminder is new.
    expect(cancel.sort()).toEqual([`${REMINDER_PREFIX}daily:2026-11-16`, `${REMINDER_PREFIX}streak:2026-11-16`].sort());
    expect(schedule.map((r) => r.id).sort()).toEqual([`${REMINDER_PREFIX}daily:2026-11-16`, `${REMINDER_PREFIX}streak:2026-11-17`].sort());
  });

  it('cancels all of ours when reminders go off, and never touches anything else', () => {
    const others = [{ id: 'someone-else', signature: null }, ...scheduled()];
    const { cancel, schedule } = diffReminders(others, []);
    expect(cancel).toHaveLength(wanted.length);
    expect(cancel).not.toContain('someone-else');
    expect(schedule).toEqual([]);
  });

  it('clears a duplicated id and schedules it once', () => {
    const twice = [...scheduled(), ...scheduled().slice(0, 1)];
    const { cancel, schedule } = diffReminders(twice, wanted);
    expect(cancel).toEqual([wanted[0].id]);
    expect(schedule).toEqual([wanted[0]]);
  });
});
