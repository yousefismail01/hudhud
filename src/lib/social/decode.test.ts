import { juzOfAyah, passageRange, TOTAL_PASSAGES } from '@/data/quran';
import { levelFor } from '@/lib/game';
import { NO_KHATM } from '@/lib/khatm';
import { DEFAULT_SETTINGS } from '@/lib/plan';
import { dayKey, shiftDay } from '@/lib/strength';
import { juz, NOW, snapshotOf } from '@/lib/testing';

import {
  currentJuz,
  currentPassage,
  juzPositions,
  passageStateOf,
  ranked,
  readCard,
  readFriendsView,
  readGroupView,
  readSharedPause,
  readSummary,
  slippingPassages,
  strengthOf,
  todayOf,
} from './decode';
import { buildSummary, packStates } from './summary';

const TODAY = dayKey(NOW);
const ID = '0b9f6f2e-2d4c-4c43-9c2b-1f3f0a0b8c11';
const CARD = { id: ID, display_name: 'Maryam', handle: 'maryam_h', avatar: 2 };

/** What social_summary() returns for a summary under `show` bits. */
function asServer(show: number) {
  const snapshot = snapshotOf([
    { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 1 },
    { ranges: [{ start: juz(29).start, end: passageRange(juzPassage(29) + 3).end }], strength: 0.9, reviewedDaysAgo: 1 },
  ]);
  const s = buildSummary({ snapshot, now: NOW, settings: DEFAULT_SETTINGS, plan: [], log: [], streak: 4, bestStreak: 10, noor: 1600, khatm: NO_KHATM, reading: null });
  const out: Record<string, unknown> = {
    day: s.day,
    noor: s.noor,
    level: 4,
    sections_kept: s.juzKept.reduce((a, b) => a + b, 0),
    juz_complete: 1,
    goal: s.goal,
    goal_juz: s.goalJuz,
    show,
  };
  if (show & 1) Object.assign(out, { juz_kept: s.juzKept, passages: s.passages });
  if (show & 2) Object.assign(out, { streak: s.streak, best_streak: s.bestStreak });
  if (show & 4) out.today = 'started';
  if (show & 8) out.today_minutes = 12;
  return out;
}

/** The first passage beginning in a juz. */
function juzPassage(j: number): number {
  for (let p = 1; p <= TOTAL_PASSAGES; p++) if (juzOfAyah(passageRange(p).start) === j) return p;
  return 0;
}

describe('a summary with things kept private', () => {
  it('reads with only a day and the bits', () => {
    const s = readSummary({ day: TODAY, show: 0 }, TODAY)!;
    expect(s).toEqual({ day: TODAY, show: 0, lastActive: null });
    expect(juzPositions(s)).toBeNull();
    expect(currentJuz(s)).toBeNull();
  });

  it('never takes a map without the totals that go with it', () => {
    const full = asServer(127);
    const { sections_kept: _kept, juz_complete: _complete, goal: _goal, ...rest } = full as Record<string, unknown>;
    const s = readSummary(rest, TODAY)!;
    expect(s.passages).toBeUndefined();
    expect(s.juzKept).toBeUndefined();
    expect(s.sectionsKept).toBeUndefined();
    expect(s.goal).toBeUndefined();
    expect(s.streak).toBe(4);
  });

  it('reads noor and level only when sent', () => {
    const { noor: _noor, level: _level, ...rest } = asServer(127) as Record<string, unknown>;
    const s = readSummary(rest, TODAY)!;
    expect(s.noor).toBeUndefined();
    expect(s.level).toBeUndefined();
    expect(s.sectionsKept).toBe(39 + 4);
  });

  it('accepts the seven bits and no more', () => {
    expect(readSummary({ day: TODAY, show: 127 }, TODAY)).not.toBeNull();
    expect(readSummary({ day: TODAY, show: 128 }, TODAY)).toBeNull();
  });
});

describe('readSummary', () => {
  it('reads everything shown', () => {
    const s = readSummary(asServer(31), TODAY)!;
    expect(s.sectionsKept).toBe(39 + 4);
    expect(s.streak).toBe(4);
    expect(s.today).toBe('started');
    expect(s.todayMinutes).toBe(12);
    expect(s.passages).toHaveLength(TOTAL_PASSAGES);
    expect(s.level).toBe(4);
  });

  it('leaves hidden fields absent, not zero', () => {
    const s = readSummary(asServer(0), TODAY)!;
    expect(s.streak).toBeUndefined();
    expect(s.passages).toBeUndefined();
    expect(s.juzKept).toBeUndefined();
    expect(s.today).toBeUndefined();
    expect(juzPositions(s)).toBeNull();
    expect(passageStateOf(s, 1)).toBeNull();
    expect(currentJuz(s)).toBeNull();
  });

  it('refuses malformed or out-of-range data', () => {
    expect(readSummary(null, TODAY)).toBeNull();
    expect(readSummary({ ...asServer(31), day: 'today' }, TODAY)).toBeNull();
    expect(readSummary({ ...asServer(31), sections_kept: 9999 }, TODAY)).toBeNull();
    expect(readSummary({ ...asServer(31), noor: -1 }, TODAY)).toBeNull();
    // A bad optional field is dropped, the rest kept.
    const s = readSummary({ ...asServer(31), juz_kept: [99], passages: 'nope', streak: 'x' }, TODAY)!;
    expect(s.juzKept).toBeUndefined();
    expect(s.passages).toBeUndefined();
    expect(s.streak).toBeUndefined();
    expect(s.noor).toBe(1600);
  });

  it("does not report an old day's status as today's", () => {
    const s = readSummary(asServer(31), TODAY)!;
    expect(todayOf(s, NOW)).toBe('started');
    expect(todayOf({ ...s, day: shiftDay(TODAY, -3) }, NOW)).toBe('none');
    expect(todayOf({ ...s, today: undefined }, NOW)).toBeUndefined();
  });

  it('keeps a streak only from a summary sent yesterday or today, by the viewer’s date (D2)', () => {
    const on = (daysAgo: number) => readSummary({ ...asServer(31), day: shiftDay(TODAY, -daysAgo) }, TODAY)!;
    expect(on(0).streak).toBe(4);
    expect(on(1).streak).toBe(4);
    // Older: absent, never 0; the rest of what they share is still read.
    expect(on(2).streak).toBeUndefined();
    expect(on(3).streak).toBeUndefined();
    expect(on(3).bestStreak).toBe(10);
    expect(on(3).sectionsKept).toBe(39 + 4);
    // A summary dated after the viewer's today (a time zone ahead) is current.
    expect(readSummary({ ...asServer(31), day: shiftDay(TODAY, 1) }, TODAY)!.streak).toBe(4);
  });

  it('gives a friend the level the app gives (levelFor)', () => {
    for (const noor of [0, 499, 500, 1600, 99_999]) {
      expect(readSummary({ ...asServer(64), noor }, TODAY)!.level).toBe(levelFor(noor).level);
    }
  });
});

describe('drawing a friend', () => {
  it('gives each juz kept of total, and the passage they are learning', () => {
    const states = new Uint8Array(TOTAL_PASSAGES);
    const learning = juzPassage(29) + 5;
    states[learning - 1] = 1;
    const s = { ...readSummary(asServer(31), TODAY)!, passages: states };
    const positions = juzPositions(s)!;
    expect(positions[29]).toEqual({ juz: 30, kept: 39, total: 39, learning: 0, complete: true });
    expect(positions[28].kept).toBe(4);
    expect(positions[28].learning).toBe(1);
    expect(currentPassage(s)).toBe(learning);
    expect(currentJuz(s)).toBe(29);
    expect(passageStateOf(s, learning)).toBe('learning');
  });

  it('falls back to the least complete begun juz when nothing is being learnt', () => {
    expect(currentJuz(readSummary(asServer(31), TODAY)!)).toBe(29);
  });
});

describe('views', () => {
  it('reads the friends view, dropping malformed people', () => {
    const view = readFriendsView({
      sharing: true,
      board: 'streak',
      me: 3,
      friends: [{ profile: CARD, since: TODAY, summary: asServer(2), metric: 4 }, { profile: { id: 'x' } }],
      incoming: [{ profile: { ...CARD, handle: 'BAD HANDLE' } }],
      outgoing: [],
      blocked: [CARD],
    }, TODAY)!;
    expect(view.friends).toHaveLength(1);
    expect(view.friends[0].summary?.streak).toBe(4);
    expect(view.incoming).toHaveLength(0);
    expect(view.blocked[0].handle).toBe('maryam_h');
    expect(view.board).toBe('streak');
  });

  it('leaves a friend whose streak is not current off the Streak board, never as private (D2)', () => {
    const stale = { ...asServer(2), day: shiftDay(TODAY, -3) };
    const yesterday = { ...asServer(2), day: shiftDay(TODAY, -1) };
    const raw = (board: string) => ({
      sharing: true,
      board,
      me: 3,
      friends: [
        { profile: CARD, summary: stale, metric: 4 },
        { profile: { ...CARD, id: ID.replace('c11', 'c12'), handle: 'yusuf_a' }, summary: yesterday, metric: 4 },
      ],
    });
    const view = readFriendsView(raw('streak'), TODAY)!;
    expect(view.friends[0].summary?.streak).toBeUndefined();
    expect(view.friends[0].metric).toBe(0);
    expect(view.friends[1].summary?.streak).toBe(4);
    expect(view.friends[1].metric).toBe(4);
    // Other boards are counted by the server over their own dates: untouched.
    expect(readFriendsView(raw('days_week'), TODAY)!.friends[0].metric).toBe(4);
    // A figure kept private stays private.
    expect(readFriendsView({ ...raw('streak'), friends: [{ profile: CARD, summary: { ...stale, show: 0 }, metric: null }] }, TODAY)!.friends[0].metric).toBeNull();
  });

  it('does the same on a group’s Streak board', () => {
    const group = { id: ID, kind: 'group', name: 'Circle', emblem: 1, colour: 2, board: 'streak', peers_visible: true, joining_open: true };
    const members = [{ profile: CARD, role: 'member', joined_day: TODAY, summary: { ...asServer(2), day: shiftDay(TODAY, -3) }, metric: 9 }];
    const member = readGroupView({ group, role: 'member', sharing: true, members }, TODAY)!.members[0];
    expect(member.summary?.streak).toBeUndefined();
    expect(member.metric).toBe(0);
  });

  it('cleans names', () => {
    expect(readCard({ ...CARD, display_name: 'A\u0000B' })!.displayName).toBe('AB');
    expect(readCard({ ...CARD, display_name: 'x'.repeat(41) })!.displayName).toBe('');
  });

  it('ignores a photo the server still sends', () => {
    expect(readCard({ ...CARD, photo: 1794855549 })).toEqual(readCard(CARD));
    expect(readCard({ ...CARD, photo: 'https://evil.example/a.jpg' })).not.toHaveProperty('photo');
    const group = { id: ID, name: 'Circle', emblem: 1, colour: 2, board: 'days_week', peers_visible: true, joining_open: true };
    const members = [{ profile: { ...CARD, photo: 7 }, role: 'member', joined_day: TODAY }];
    expect(readGroupView({ group: { ...group, kind: 'group' }, role: 'member', sharing: true, members }, TODAY)!.members[0].profile).not.toHaveProperty('photo');
  });

  it('reads a class as a teacher sees it', () => {
    const strength = new Uint8Array(TOTAL_PASSAGES);
    strength[10] = 1;
    strength[11] = 3;
    const view = readGroupView({
      group: { id: ID, kind: 'class', name: 'Juz Amma', emblem: 1, colour: 2, board: 'days_week', peers_visible: false, joining_open: true, goal_juz: [30], goal_date: TODAY },
      role: 'owner',
      sharing: false,
      members: [
        { profile: CARD, role: 'member', joined_day: TODAY, summary: asServer(31), metric: 5, teacher: { strength: packStates(strength), days_7: 5, days_30: 20, minutes_7: 90, assigned: 3, done: 2, last_check: TODAY } },
      ],
      goal: { kind: 'juz', needed: 39, counted: 1, done: 1, kept: 39 },
    }, TODAY)!;
    expect(view.group.kind).toBe('class');
    expect(view.goal).toEqual({ kind: 'juz', needed: 39, counted: 1, done: 1, kept: 39 });
    const teacher = view.members[0].teacher!;
    expect(strengthOf(teacher, 11)).toBe('slipping');
    expect(strengthOf(teacher, 12)).toBe('solid');
    expect(slippingPassages(teacher)).toEqual([11]);
    expect(teacher.days7).toBe(5);
  });

  it('reads a student’s lighter days only when they are two real days in order, at most three weeks apart', () => {
    const view = (teacher: Record<string, unknown>) =>
      readGroupView({
        group: { id: ID, kind: 'class', name: 'Class', emblem: 0, colour: 0, board: 'streak', peers_visible: false, joining_open: true, created_day: TODAY },
        role: 'owner',
        sharing: false,
        members: [{ profile: CARD, role: 'member', joined_day: TODAY, summary: asServer(31), teacher: { days_7: 1, days_30: 1, minutes_7: 1, assigned: 0, done: 0, ...teacher } }],
        goal: null,
      }, TODAY)!.members[0].teacher!;
    expect(view({ pause_from: shiftDay(TODAY, -2), pause_until: shiftDay(TODAY, 5) }).pause).toEqual({ from: shiftDay(TODAY, -2), until: shiftDay(TODAY, 5) });
    // A server from before the migration sends neither: no pause, and the rest is read as ever.
    expect(view({})).toMatchObject({ pause: null, days7: 1 });
    expect(view({ pause_until: shiftDay(TODAY, 5) }).pause).toBeNull();
    expect(view({ pause_from: TODAY }).pause).toBeNull();
    expect(view({ pause_from: TODAY, pause_until: TODAY }).pause).toBeNull();
    expect(view({ pause_from: shiftDay(TODAY, 3), pause_until: TODAY }).pause).toBeNull();
    expect(view({ pause_from: TODAY, pause_until: shiftDay(TODAY, 22) }).pause).toBeNull();
    expect(view({ pause_from: TODAY, pause_until: shiftDay(TODAY, 21) }).pause).not.toBeNull();
    expect(view({ pause_from: '2026-13-40', pause_until: '2026-13-45' }).pause).toBeNull();
    expect(view({ pause_from: 20261116, pause_until: { day: TODAY } }).pause).toBeNull();
    expect(view({ pause_from: `${TODAY}T00:00:00Z`, pause_until: shiftDay(TODAY, 2) }).pause).toBeNull();
    expect(readSharedPause(TODAY, shiftDay(TODAY, 1))).toEqual({ from: TODAY, until: shiftDay(TODAY, 1) });
  });

  it('ranks a board, hidden figures last', () => {
    const out = ranked([{ metric: 3 }, { metric: null }, { metric: 9 }, { metric: 3 }]);
    expect(out.map((e) => [e.metric, e.rank])).toEqual([
      [9, 1],
      [3, 2],
      [3, 2],
      [null, null],
    ]);
  });
});
