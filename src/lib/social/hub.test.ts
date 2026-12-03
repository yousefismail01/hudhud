import { dayKey, shiftDay } from '@/lib/strength';
import { NOW } from '@/lib/testing';

import { type BoardRow, friendsBoard } from './board';
import { type Card, readFriendsView } from './decode';
import { PREVIEW_ME, previewFriends } from './fixtures';
import { boardPreview, circleOf, matchesPerson, NOOR_NOTE, overviewLine, PODIUM_FROM, podiumOf, standingNote, standingOf } from './hub';

const TODAY = dayKey(NOW);
const card = (n: number, name: string): Card => ({ id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, displayName: name, handle: name.toLowerCase(), avatar: 0 });
const row = (n: number, metric: number | null, you = false, rank: number | null = null): BoardRow => ({ profile: card(n, `P${n}`), you, rank, metric, text: String(metric) });

describe('the circle', () => {
  it('lists every friend once, those who recited today first, then by name', () => {
    const view = previewFriends(TODAY);
    const circle = circleOf(view, NOW);
    expect(circle).toHaveLength(view.friends.length);
    expect(new Set(circle.map((c) => c.profile.id)).size).toBe(view.friends.length);
    const firstQuiet = circle.findIndex((c) => c.recited !== true);
    expect(circle.slice(firstQuiet).some((c) => c.recited === true)).toBe(false);
    const recited = circle.filter((c) => c.recited).map((c) => c.profile.displayName);
    expect(recited).toEqual([...recited].sort((a, b) => a.localeCompare(b)));
  });

  it('never says "not today" of a friend who does not share it', () => {
    const khadija = circleOf(previewFriends(TODAY), NOW).find((c) => c.profile.displayName === 'Khadija')!;
    expect(khadija.recited).toBeNull();
  });

  it('is empty with no friends', () => {
    expect(circleOf(previewFriends(TODAY, 'noor_week', true), NOW)).toEqual([]);
  });
});

describe('the overview line', () => {
  it('says nothing on a quiet day, or with no friends', () => {
    expect(overviewLine(0, 0)).toBeNull();
    expect(overviewLine(8, 0)).toBeNull();
  });
  it('counts who recited, in plain words', () => {
    expect(overviewLine(1, 1)).toBe('Your friend recited today');
    expect(overviewLine(8, 3)).toBe('3 of 8 friends recited today');
    expect(overviewLine(4, 4)).toBe('All 4 friends recited today');
    expect(overviewLine(1200, 1000)).toBe('1,000 of 1,200 friends recited today');
  });
});

describe('searching friends', () => {
  it('matches name or handle, any case, with or without @', () => {
    const p = { ...card(1, 'Maryam Siddiqui'), handle: 'maryam_s' };
    expect(matchesPerson(p, '')).toBe(true);
    expect(matchesPerson(p, 'sidd')).toBe(true);
    expect(matchesPerson(p, '@MARYAM_')).toBe(true);
    expect(matchesPerson(p, 'yusuf')).toBe(false);
  });
});

describe('the board standing', () => {
  it('leaves zeros off, counts the private, and always keeps the viewer', () => {
    const standing = standingOf(friendsBoard(previewFriends(TODAY, 'streak'), PREVIEW_ME));
    const names = standing.ranked.map((r) => (r.you ? 'me' : r.profile.displayName));
    expect(names).not.toContain('Omar'); // a streak of 0
    expect(names).not.toContain('Aisha'); // private
    expect(names).toContain('me');
    expect(standing.ranked.every((r) => r.metric !== null && (r.metric > 0 || r.you))).toBe(true);
    expect(standing.hidden).toBe(2);
    expect(standing.youPrivate).toBe(false);
    expect(standingNote(standing)).toBe('2 friends keep this private');
  });

  it('ranks a streak only when it is current: a summary three days old is off the board, yesterday’s is on (D2)', () => {
    const view = previewFriends(TODAY, 'streak');
    const raw = (daysAgo: number) => ({
      sharing: true,
      board: 'streak',
      me: 9,
      friends: [{ profile: { id: view.friends[0].profile.id, display_name: 'Sara', handle: 'sara_q', avatar: 0 }, summary: { day: shiftDay(TODAY, -daysAgo), show: 2, streak: 12, best_streak: 12 }, metric: 12 }],
    });
    const standing = (daysAgo: number) => standingOf(friendsBoard(readFriendsView(raw(daysAgo), TODAY)!, PREVIEW_ME));
    expect(standing(1).ranked.map((r) => r.profile.displayName)).toContain('Sara');
    const old = standing(3);
    expect(old.ranked.map((r) => r.profile.displayName)).not.toContain('Sara');
    expect(old.hidden).toBe(0); // not counted as keeping it private
  });

  it('ranks in order, ties sharing a place', () => {
    const { ranked } = standingOf(friendsBoard(previewFriends(TODAY, 'noor_week'), PREVIEW_ME));
    for (let i = 1; i < ranked.length; i++) expect(ranked[i - 1].metric!).toBeGreaterThanOrEqual(ranked[i].metric!);
    const tied = ranked.filter((r) => r.metric === 310);
    expect(tied).toHaveLength(2);
    expect(new Set(tied.map((r) => r.rank)).size).toBe(1);
  });

  it('gives the viewer at zero no rank, and says when the viewer keeps it private', () => {
    const atZero = standingOf([row(1, 5, false, 1), row(2, 0, true, 2)]);
    expect(atZero.ranked.map((r) => r.rank)).toEqual([1, null]);
    const hidden = standingOf([row(1, 5, false, 1), row(2, null, true)]);
    expect(hidden.youPrivate).toBe(true);
    expect(hidden.hidden).toBe(0);
    expect(hidden.ranked).toHaveLength(1);
    expect(standingNote(hidden)).toBeNull();
    expect(standingNote(standingOf([row(1, null)]))).toBe('1 friend keeps this private');
    expect(standingNote(standingOf([row(1, null), row(2, null)]), 'member')).toBe('2 members keep this private');
  });
});

describe('the board preview', () => {
  const ranked = Array.from({ length: 9 }, (_, i) => row(i + 1, 100 - i, i === 7, i + 1));
  it('shows the top, and the viewer apart when below it', () => {
    const preview = boardPreview(standingOf(ranked), 5);
    expect(preview.rows.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5, 8]);
    expect(preview.youApart).toBe(true);
    expect(preview.more).toBe(3);
  });
  it('keeps the viewer in place when in the top', () => {
    const preview = boardPreview(standingOf(ranked), 8);
    expect(preview.youApart).toBe(false);
    expect(preview.rows).toHaveLength(8);
    expect(preview.more).toBe(1);
  });
  it('handles a board of one', () => {
    expect(boardPreview(standingOf([row(1, 3, true, 1)]))).toEqual({ rows: [expect.objectContaining({ you: true })], youApart: false, more: 0 });
  });
});

describe('the podium', () => {
  it('is drawn only from enough people', () => {
    const few = standingOf(Array.from({ length: PODIUM_FROM - 1 }, (_, i) => row(i + 1, 50 - i, false, i + 1)));
    expect(podiumOf(few).podium).toEqual([]);
    expect(podiumOf(few).rest).toHaveLength(PODIUM_FROM - 1);
    const many = standingOf(Array.from({ length: PODIUM_FROM + 2 }, (_, i) => row(i + 1, 50 - i, false, i + 1)));
    const { podium, rest } = podiumOf(many);
    expect(podium.map((r) => r.rank)).toEqual([1, 2, 3]);
    expect(rest).toHaveLength(PODIUM_FROM - 1);
  });
});

describe('noor', () => {
  it('is said to be an app score, never reward', () => {
    expect(NOOR_NOTE).toMatch(/not reward/);
  });
});
