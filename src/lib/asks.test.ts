import { ASKED_BEFORE, type AskInput, type Asks, firstRecitedDay, heartNudge, HEART_NUDGE_DAYS, MAX_ASKS, newAsks, nextAsk, readAsks, sameTime, withAsked } from './asks';

const DAY1 = '2026-11-16';
const DAY2 = '2026-11-17';

const input = (over: Partial<AskInput> = {}): AskInput => ({
  asks: newAsks(DAY1),
  today: DAY1,
  firstDay: false,
  goal: false,
  reminders: { set: false, permission: 'undetermined' },
  account: { configured: true, signedIn: false },
  ...over,
});

/** Answers every question offered on one day, as the screens do, and lists them. */
function askedOn(start: Asks, today: string, over: Partial<AskInput> = {}): { asked: string[]; asks: Asks } {
  let asks = start;
  const asked: string[] = [];
  for (let i = 0; i < 10; i++) {
    // The streak goal is asked once per streak moment: after it, it is set or declined.
    const ask = nextAsk(input({ ...over, asks, today, goal: !!over.goal && !asked.includes('goal') }));
    if (!ask) break;
    asked.push(ask);
    asks = withAsked(asks, ask, today);
  }
  return { asked, asks };
}

describe('nextAsk', () => {
  it('asks the streak goal, then reminders, then the profile', () => {
    expect(nextAsk(input({ goal: true }))).toBe('goal');
    expect(nextAsk(input())).toBe('reminders');
    expect(nextAsk(input({ asks: { ...newAsks(DAY1), reminders: true } }))).toBe('account');
    expect(nextAsk(input({ asks: { ...newAsks(DAY1), reminders: true, account: true } }))).toBeNull();
  });

  it('asks at most two a day; the rest wait for the next day', () => {
    const first = askedOn(newAsks(DAY1), DAY1, { goal: true });
    expect(first.asked).toEqual(['goal', 'reminders']);
    expect(first.asked.length).toBeLessThanOrEqual(MAX_ASKS);
    // A second recitation the same day asks nothing more.
    expect(nextAsk(input({ asks: first.asks }))).toBeNull();
    const second = askedOn(first.asks, DAY2);
    expect(second.asked).toEqual(['account']);
    expect(askedOn(second.asks, '2026-11-18').asked).toEqual([]);
  });

  it('without a streak goal to ask, reminders and the profile share the first day', () => {
    expect(askedOn(newAsks(DAY1), DAY1).asked).toEqual(['reminders', 'account']);
  });

  it('asks reminders and the profile once, ever', () => {
    let asks = newAsks(DAY1);
    const seen: string[] = [];
    for (let d = 16; d < 30; d++) {
      const day = `2026-11-${d}`;
      const result = askedOn(asks, day);
      seen.push(...result.asked);
      asks = result.asks;
    }
    expect(seen).toEqual(['reminders', 'account']);
  });

  it('a streak goal declined comes back another day, and still counts toward the day', () => {
    const first = askedOn(newAsks(DAY1), DAY1, { goal: true });
    const second = askedOn(first.asks, DAY2, { goal: true });
    expect(second.asked).toEqual(['goal', 'account']);
  });

  it('never asks about reminders already set, on, or refused', () => {
    expect(nextAsk(input({ reminders: { set: true, permission: 'granted' }, account: { configured: false, signedIn: false } }))).toBeNull();
    expect(nextAsk(input({ reminders: { set: false, permission: 'denied' }, account: { configured: false, signedIn: false } }))).toBeNull();
    // Granted elsewhere but never set up here: still worth one question (no system prompt will show).
    expect(nextAsk(input({ reminders: { set: false, permission: 'granted' } }))).toBe('reminders');
    expect(nextAsk(input({ reminders: { set: false, permission: null } }))).toBe('reminders');
  });

  it('never offers a profile when signed in or when accounts are not configured', () => {
    const asks = { ...newAsks(DAY1), reminders: true };
    expect(nextAsk(input({ asks, account: { configured: true, signedIn: true } }))).toBeNull();
    expect(nextAsk(input({ asks, account: { configured: false, signedIn: false } }))).toBeNull();
  });

  it('asks a reciter set up before this existed nothing but the streak goal they always were', () => {
    const old = readAsks(null);
    expect(nextAsk(input({ asks: old }))).toBeNull();
    expect(nextAsk(input({ asks: old, goal: true }))).toBe('goal');
    expect(askedOn(old, DAY1, { goal: true }).asked).toEqual(['goal']);
  });
});

describe('the first recited day', () => {
  it('asks nothing on the first day anything is recited, even after a streak moment', () => {
    expect(nextAsk(input({ firstDay: true }))).toBeNull();
    expect(nextAsk(input({ firstDay: true, goal: true }))).toBeNull();
    expect(askedOn(newAsks(DAY1), DAY1, { firstDay: true, goal: true }).asked).toEqual([]);
  });

  it('keeps every question for the next recited day, in the usual order', () => {
    const first = askedOn(newAsks(DAY1), DAY1, { firstDay: true });
    expect(first.asks).toEqual(newAsks(DAY1));
    expect(askedOn(first.asks, DAY2, { goal: true }).asked).toEqual(['goal', 'reminders']);
  });

  it('is the first day only while no recitation came before today', () => {
    expect(firstRecitedDay([], DAY1)).toBe(true);
    expect(firstRecitedDay([DAY1, DAY1], DAY1)).toBe(true);
    expect(firstRecitedDay([DAY1], DAY2)).toBe(false);
    expect(firstRecitedDay(['2026-11-20', DAY1], DAY2)).toBe(false);
  });
});

describe('readAsks', () => {
  it('reads a missing or damaged value as asked before', () => {
    for (const text of [null, '', '{not json', 'null', '7', '[]']) expect(readAsks(text)).toEqual(ASKED_BEFORE);
  });

  it('round-trips what setup wrote and what was answered', () => {
    const fresh = newAsks(DAY1);
    expect(readAsks(JSON.stringify(fresh))).toEqual(fresh);
    const later = withAsked(withAsked(fresh, 'reminders', DAY1), 'heart', DAY1);
    expect(readAsks(JSON.stringify(later))).toEqual(later);
  });

  it('takes only an explicit false as not asked', () => {
    expect(readAsks(JSON.stringify({ since: DAY1 }))).toEqual({ ...ASKED_BEFORE, since: DAY1 });
    expect(readAsks(JSON.stringify({ reminders: 'no', account: false, heart: 0, since: 'soon', day: 3, count: 5 }))).toEqual({
      ...ASKED_BEFORE,
      account: false,
    });
  });
});

describe('withAsked', () => {
  it('counts questions by day and starts again the next', () => {
    const a = withAsked(newAsks(DAY1), 'goal', DAY1);
    expect(a).toMatchObject({ day: DAY1, count: 1, reminders: false, account: false });
    const b = withAsked(a, 'reminders', DAY1);
    expect(b).toMatchObject({ day: DAY1, count: 2, reminders: true });
    expect(withAsked(b, 'account', DAY2)).toMatchObject({ day: DAY2, count: 1, account: true });
  });

  it('does not count the by-heart line as a question', () => {
    expect(withAsked(newAsks(DAY1), 'heart', DAY1)).toEqual({ ...newAsks(DAY1), heart: true });
  });
});

describe('heartNudge', () => {
  it('shows in the first week after setup, to someone with short surahs to mark', () => {
    const asks = newAsks(DAY1);
    expect(heartNudge(asks, DAY1, 4)).toBe(true);
    expect(heartNudge(asks, '2026-11-22', 4)).toBe(true);
    expect(heartNudge(asks, `2026-11-${16 + HEART_NUDGE_DAYS}`, 4)).toBe(false);
    expect(heartNudge(asks, DAY1, 0)).toBe(false);
  });

  it('is gone once taken or dismissed, and never shows to a reciter from before', () => {
    expect(heartNudge(withAsked(newAsks(DAY1), 'heart', DAY1), DAY1, 4)).toBe(false);
    expect(heartNudge(ASKED_BEFORE, DAY1, 4)).toBe(false);
  });
});

describe('sameTime', () => {
  it('is the time now on the quarter hour', () => {
    expect(sameTime(new Date(2026, 10, 16, 6, 37))).toEqual({ part: 'other', minutes: 6 * 60 + 30 });
    expect(sameTime(new Date(2026, 10, 16, 20, 53))).toEqual({ part: 'other', minutes: 21 * 60 });
    expect(sameTime(new Date(2026, 10, 16, 23, 58))).toEqual({ part: 'other', minutes: 0 });
  });
});
